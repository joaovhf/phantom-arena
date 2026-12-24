// Jogador contra jogador sem alinhamento: cada celular reconhece as pessoas na própria câmera.
// As caixas ficam guardadas na direção em que foram vistas; o giroscópio as mantém no lugar entre uma leitura e outra.
import * as THREE from 'three';
const LAG = 70, clamp = (v, a, b) => Math.max(a, Math.min(b, v)); // ms: atraso do vídeo em relação ao giroscópio; tempo que uma pessoa vale sem nova leitura
const V = new THREE.Vector3(), V2 = new THREE.Vector3(), Q = new THREE.Quaternion(), Qi = new THREE.Quaternion(), P = new THREE.Vector3(), S1 = new THREE.Vector3();
/** semelhança entre duas roupas, 0 a 1 */
export function same(a, b) { let s = 0, x = 0, y = 0; for (let i = 0; i < 32; i++) { s += Math.sqrt(a[i] * b[i]); x += a[i]; y += b[i]; } return s / Math.sqrt(x * y || 1); }
const YES = .78, STAY = .69; // mesma roupa em outra luz ou distância: 0,80 a 0,98; outra pessoa: quase sempre abaixo de 0,75
const like = (p, l) => Math.max(...p.looks.map(x => same(x, l)), ...(p.extra || []).map(x => same(x, l)));
/** quem é quem: associa pessoas vistas a jogadores, sem repetir jogador. Quem não se parece com nenhum jogador registrado não joga. */
export function assign(tracks, people) {
  const L = []; for (const t of tracks) { t.was = t.id; t.id = null; t.sure = false; t.best = 0; for (const p of people) if (p.looks?.length && t.look) { const s = like(p, t.look); t.best = Math.max(t.best, s); L.push([s + (t.was === p.id ? .02 : 0), t, p, s]); } }
  if (people.length === 1 && !people[0].looks?.length) { const t = [...tracks].sort((a, b) => b.area - a.area)[0]; if (t) { t.id = people[0].id; t.sure = true; } return; } // roupa não registrada: vale a pessoa maior na imagem
  L.sort((a, b) => b[0] - a[0]); const used = new Set(); for (const [s, t, p, r] of L) if (r > (t.was === p.id ? STAY : YES) && !t.id && !used.has(p.id)) { const alt = Math.max(0, ...L.filter(x => x[1] === t && x[2] !== p && !used.has(x[2].id)).map(x => x[0])); t.id = p.id; t.sure = s - alt > .035; used.add(p.id); }
}
export class PersonVision {
  constructor(session) { this.s = session; this.tracks = []; this.hist = []; this.n = 0; this.ok = false; this.ms = 0; this.last = -1e9; this.keep = 480; this.people = []; this.tid = 1; this.dead = false; this.err = null; this.late = 0; this.bad = 0; }
  /** carrega o detector: em worker quando dá, senão na própria página */
  async load() {
    try {
      const w = this.w = new Worker(new URL('./person-worker.js', import.meta.url), { type: 'module' });
      await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('tempo')), 60000); w.onerror = e => { clearTimeout(t); no(new Error(e.message || 'worker')); }; w.onmessage = ({ data: m }) => { clearTimeout(t); m.ready ? ok() : no(new Error(m.error)); }; });
      w.onmessage = ({ data: m }) => { this.ms = m.ms || this.ms; if (m.error) this.fail(m.error); else this.take(m.out, this.job); this.job = null; }; w.onerror = () => { this.job = null; };
    } catch (e) { console.warn('detector no worker:', e.message); this.w?.terminate(); this.w = null; if (this.dead) return; const M = await import('./person-worker.js'); this.det = await M.createDetector(); this.M = M; }
    this.ok = !this.dead;
  }
  fail(e) { if (!this.err) console.warn('detector:', e); this.err = e; if (this.ok && ++this.bad > 6) this.revive(); }
  poseAt(t, q) { const H = this.hist; let i = H.length - 1; while (i > 0 && H[i].t > t) i--; const a = H[i], b = H[Math.min(i + 1, H.length - 1)]; if (!a) return q.copy(this.s.camera.quaternion); return q.copy(a.q).slerp(b.q, b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 0); }
  /** o que olhar agora: imagem inteira, centro ou só em volta da mira. De longe a pessoa fica pequena demais na imagem inteira e escapa */
  next() { const k = this.turn = ((this.turn || 0) + 1) % 4; if (k % 2 === 0) return 0; return k === 3 && !this.tracks.some(t => t.id && t.crop && t.s > .55) ? .6 : 1; }
  /** o detector parou de responder ou só devolve erro: abre outro, sem parar a partida */
  async revive() {
    if (this.reviving || this.dead) return; this.reviving = true; this.ok = false; this.revived = (this.revived || 0) + 1; console.warn('detector reiniciado'); try { this.w?.terminate(); this.det?.close?.(); } catch { /* já encerrado */ } this.w = this.det = null; this.job = null; this.bad = 0; this.jt = this.gap = 0;
    try { await this.load(); } catch (e) { this.fail(e.message); setTimeout(() => { this.reviving = false; this.revive(); }, 3000); return; } this.reviving = false;
  }
  /** a cada quadro */
  update(now = performance.now()) {
    const c = this.s.camera; this.hist.push({ t: now, q: c.quaternion.clone() }); if (this.hist.length > 60) this.hist.shift();
    this.tracks = this.tracks.filter(t => now - t.t < this.keep); if (!this.ok || now - this.last < (this.det ? Math.max(160, this.ms * 2) : 70)) return;
    if (this.job) { if (now - this.job.t > 4000) { this.job = null; if (++this.late > 1) { this.late = 0; this.revive(); return; } } else return; }
    const crop = this.next(now), f = this.s.grabFrame(crop ? 320 : 384, crop); if (!f) return; this.last = now; const j = { crop: f.crop || 0, t: now, w: f.width, h: f.height, f: f.fx, q: this.poseAt(now - LAG, new THREE.Quaternion()) };
    if (this.w) { this.job = j; this.w.postMessage({ id: ++this.n, buf: f.data.buffer, w: f.width, h: f.height }, [f.data.buffer]); }
    else { const t = performance.now(); try { this.take(this.M.detect(this.det, new ImageData(f.data, f.width, f.height)), j); } catch (e) { this.fail(e.message); } this.ms = performance.now() - t; this.n++; }
  }
  take(out, j) {
    if (!j || this.dead) return; this.seen = (this.seen || 0) + 1; this.err = null; this.late = this.bad = 0; if (this.jt) this.gap = (this.gap || 120) * .7 + Math.min(700, j.t - this.jt) * .3; this.jt = j.t; this.keep = clamp(Math.max((this.gap || 120) * 4, (this.ms || 0) * 3.5), 560, 1500); const now = j.t, free = new Set(this.tracks), L = out.map(d => { const [x0, y0, x1, y1] = d.b; return { d, r: [(x0 - j.w / 2) / j.f, (y0 - j.h / 2) / j.f, (x1 - j.w / 2) / j.f, (y1 - j.h / 2) / j.f], cut: y1 > j.h * .975, top: y0 < j.h * .02, side: j.crop && (x0 < j.w * .05 || x1 > j.w * .95 || (j.crop < 1 && (y0 < j.h * .04 || y1 > j.h * .96 || y1 - y0 > j.h * .8))) }; }).filter(o => o.r[3] - o.r[1] > .06).sort((a, b) => b.d.s - a.d.s);
    const lim = j.w / 2 / j.f, inside = t => { if (!j.crop) return true; const p = V2.copy(t.c).applyQuaternion(Qi.copy(j.q).invert()); return p.z < -.1 && Math.abs(p.x / p.z) + (t.r[2] - t.r[0]) * .5 < lim * .95 && (j.crop === 1 || Math.abs(p.y / p.z) + t.h * .5 < lim * .95); }; // só conta como ausente quem caberia no recorte
    for (const o of L) {
      const r = o.r, c = V.set((r[0] + r[2]) / 2, -(r[1] + r[3]) / 2, -1).applyQuaternion(j.q).normalize().clone(), h = r[3] - r[1]; let best = null, bd = .35;
      for (const t of free) { const a = t.c.angleTo(c), k = a / Math.max(.18, Math.min(.6, h)) + Math.abs(Math.log(h / t.h)) * .25; if (a < .4 && k < bd * 2.4 && (!best || k < best.k)) best = { t, k }; }
      let t = best?.t; if (o.side) { // cortada pela borda do recorte: prova que está ali, mas não serve para medir
        for (const q of this.tracks) if (q.c.angleTo(c) < Math.max(.12, (q.r[2] - q.r[0]) * .7)) { free.delete(q); q.miss = 0; } continue; }
      if (t) free.delete(t); else { if (o.d.s < .42) continue; this.tracks.push(t = { k: 'v' + this.tid++, n: 0, t0: now, votes: new Map() }); }
      const dt = (now - t.t) / 1000; if (t.n && dt > 0) { V2.copy(c).sub(t.c).multiplyScalar(1 / dt); t.v.lerp(V2, .5).clampLength(0, 1.2); } else t.v = new THREE.Vector3();
      const w = r[2] - r[0], full = !o.cut && !o.top && h > w * 1.6, di = clamp(full ? 1.68 / h : .56 / Math.max(.04, Math.min(w, h)), .5, 20);
      t.dist = t.n ? t.dist + (di - t.dist) * .4 : di; t.look = t.look ? t.look.map((v, i) => v + (o.d.look[i] - v) * .25) : o.d.look; Object.assign(t, { r, q: j.q, f: j.f, c, h, t: now, s: o.d.s, area: w * h, cut: o.cut, top: o.top, miss: 0, crop: j.crop }); t.n++;
    }
    for (const t of free) if (inside(t)) t.miss = (t.miss || 0) + (j.crop ? 1.5 : t.crop ? .6 : 1); this.tracks = this.tracks.filter(t => !(t.miss > 2)); // três leituras sem a pessoa: saiu da imagem ou está atrás de algo
    this.name();
  }
  setPeople(L) { const old = new Map(this.people.map(p => [p.id, p])); this.people = L.map(p => ({ ...p, extra: JSON.stringify(old.get(p.id)?.looks) === JSON.stringify(p.looks) ? old.get(p.id)?.extra : undefined })); this.name(); }
  name() { // decide quem é, com voto ao longo do tempo para o nome não piscar
    const L = this.tracks.filter(t => performance.now() - t.t < this.keep); assign(L, this.people); if (this.people.length === 1 && !this.people[0].looks?.length) return; const ids = new Set(this.people.map(p => p.id));
    for (const t of L) { for (const [k, v] of t.votes) ids.has(k) ? t.votes.set(k, v * (t.id ? .85 : .72)) : t.votes.delete(k); if (t.id) t.votes.set(t.id, (t.votes.get(t.id) || 0) + (t.sure ? 1 : .35)); }
    const used = new Set(); for (const t of [...L].sort((a, b) => Math.max(0, ...b.votes.values()) - Math.max(0, ...a.votes.values()))) { const e = [...t.votes].filter(x => !used.has(x[0])).sort((a, b) => b[1] - a[1]), k = e[0]; t.id = k?.[1] > .3 ? k[0] : null; t.sure = !!k && k[1] > 1.4 * (e[1]?.[1] || 0); if (t.id) used.add(t.id); }
    // a luz muda ao longo da partida: guarda outras aparências de quem já foi reconhecido com folga pela roupa registrada
    for (const t of L) if (t.id && t.sure && t.n > 12 && t.best > .82 && t.best < .93 && !t.cut) { const p = this.people.find(x => x.id === t.id); if (p?.looks?.length && Math.max(...p.looks.map(x => same(x, t.look))) > .80 && (p.extra?.length || 0) < 4) (p.extra ||= []).push([...t.look]); }
  }
  /** direção de tiro (espaço da câmera agora) contra as pessoas vistas: {t,id,head,dist} ou null */
  hit(dirWorld, now = performance.now()) {
    const cam = this.poseAt(now, Qi).clone(), vis = this.poseAt(now - LAG, Q); // o que está na tela é o vídeo, um pouco atrasado
    const d0 = V.copy(dirWorld).applyQuaternion(cam.invert()).applyQuaternion(vis).clone(); let best = null;
    for (const t of this.tracks) {
      if (now - t.t > this.keep) continue; const age = clamp((now - LAG - (t.t - LAG)) / 1000, 0, .3), d = V2.copy(d0).addScaledVector(t.v, -age).applyQuaternion(Qi.copy(t.q).invert()); if (d.z > -.1) continue;
      const x = d.x / -d.z, y = -d.y / -d.z, r = t.r, cx = (r[0] + r[2]) / 2, hw = Math.max(.02, (r[2] - r[0]) * .43) + .012, hd = .27 / t.dist; if (Math.abs(x - cx) > hw || y < r[1] - .015 || y > r[3] + .015) continue;
      const head = !t.top && y < r[1] + hd && Math.abs(x - cx) < Math.max(.018, .16 / t.dist); if (!best || t.dist < best.dist) best = { t, id: t.id, head, dist: t.dist };
    }
    return best;
  }
  /** ponto acima da cabeça, no espaço da arena, já corrigido pelo atraso do vídeo */
  place(t, now = performance.now()) {
    const c = this.s.camera, age = clamp((now - t.t) / 1000, 0, .3), dir = (x, y) => new THREE.Vector3(x, -y, -1).applyQuaternion(t.q).addScaledVector(t.v, age).normalize().applyQuaternion(this.poseAt(now - LAG, Q).clone().invert()).applyQuaternion(c.quaternion);
    this.s.arenaRoot.updateWorldMatrix(true, false); const at = (x, y) => { const d = dir(x, y), k = t.dist; return this.s.toArena(P.copy(c.position).addScaledVector(d, k)).toArray(); }, r = t.r, x = (r[0] + r[2]) / 2;
    return { head: at(x, r[1]), chest: at(x, Math.min(r[1] + .5 / t.dist, (r[1] + r[3]) / 2 + .1)) };
  }
  /** pessoa mais perto do centro da tela, para registrar a roupa */
  center() { const d = new THREE.Vector3(0, 0, -1).applyQuaternion(this.s.camera.quaternion); let b = null, a = .35; for (const t of this.tracks) { const k = t.c.angleTo(d); if (k < a && t.n > 2) { a = k; b = t; } } return b; }
  dispose() { this.dead = true; this.ok = false; this.w?.terminate(); this.det?.close?.(); this.w = this.det = null; this.tracks = []; }
}
