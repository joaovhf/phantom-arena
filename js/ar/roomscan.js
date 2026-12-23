// Reconhecimento automático do ambiente: pontos 3D soltos -> paredes, vãos e móveis. JS puro (roda em Node).
// Coordenadas da arena: metros, piso em y=0.
const CELL = 0.1, YB = 0.2, r3 = v => Math.round(v * 1000) / 1000, hyp = Math.hypot;
export class RoomScan {
  /** sparse: nuvem esparsa e ruidosa (SLAM). Denso: profundidade ou planos medidos pelo aparelho. */
  constructor({ sparse = false, height = 2.6 } = {}) { this.sparse = sparse; this.height = height; this.vox = new Map(); this.ids = new Map(); this.path = []; this.n = 0; this.nid = 0; this.cur = null; }
  add(x, y, z, w = 1) {
    if (!(y > .12 && y < 2.7) || hyp(x, z) > 14) return; const k = (Math.floor(x / .08) + 512) * 1048576 + (Math.floor(z / .08) + 512) * 1024 + Math.floor(y / .1);
    const v = this.vox.get(k); if (v) { if (v[3] < 40) { v[0] += x * w; v[1] += y * w; v[2] += z * w; v[3] += w; this.n++; } } else { if (this.vox.size > 60000) this.vox.clear(); this.vox.set(k, [x * w, y * w, z * w, w]); this.n++; }
  }
  /** ponto com identidade: a posição é corrigida pelo rastreador a cada quadro */
  addId(id, x, y, z) { if (!(y > .12 && y < 2.7) || hyp(x, z) > 9) return; const o = this.ids.get(id); if (o) { o[0] += (x - o[0]) * .3; o[1] += (y - o[1]) * .3; o[2] += (z - o[2]) * .3; o[3]++; } else { if (this.ids.size > 9000) this.ids.delete(this.ids.keys().next().value); this.ids.set(id, [x, y, z, 1]); } this.n++; }
  walk(x, z) { const l = this.path.at(-1); if (!l || hyp(l[0] - x, l[1] - z) > .15) { this.path.push([x, z]); if (this.path.length > 400) this.path.shift(); } }
  points() { const out = []; for (const v of this.vox.values()) if (v[3] >= 2) out.push([v[0] / v[3], v[1] / v[3], v[2] / v[3]]); for (const v of this.ids.values()) if (v[3] >= 3) out.push(v); return out; }
  _columns(P) { const C = new Map(); for (const p of P) { const i = Math.floor(p[0] / CELL), j = Math.floor(p[2] / CELL), k = i * 4096 + j; let c = C.get(k); if (!c) C.set(k, c = { i, j, x: 0, z: 0, n: 0, b: 0, y0: 9, y1: 0, ys: [] }); c.x += p[0]; c.z += p[2]; c.n++; c.b |= 1 << Math.min(13, p[1] / YB | 0); c.y0 = Math.min(c.y0, p[1]); c.y1 = Math.max(c.y1, p[1]); c.ys.push(p[1]); } const L = [...C.values()]; for (const c of L) { c.x /= c.n; c.z /= c.n; let q = c.b, s = 0; while (q) { s += q & 1; q >>= 1; } c.w = Math.min(7, s); } return L; }
  /** @returns {walls,boxes} */
  solve() {
    const S = this.sparse, tol = S ? .13 : .085, gap = S ? 1.5 : .62, minL = S ? 1.0 : .7, minW = S ? 9 : 22, RHO = .1, walls = [];
    let C = this._columns(this.points()), main = null; const all = C;
    for (let it = 0; it < 14 && C.length > 5; it++) {
      const H = new Map(); let best = null, bv = 0; const angs = []; // após a primeira parede, só direções em esquadro (com folga)
      if (main === null) for (let a = 0; a < 180; a += 3) angs.push(a * Math.PI / 180); else for (const q of [0, Math.PI / 2]) for (let d = -2; d <= 2; d++) angs.push(main + q + d * .035); if (main !== null && it > 5) for (let a = 0; a < 180; a += 6) angs.push(a * Math.PI / 180);
      angs.forEach((a, ai) => { const nx = -Math.sin(a), nz = Math.cos(a); for (const c of C) { if (c.w < (S ? 1 : 2)) continue; const r = Math.round((c.x * nx + c.z * nz) / RHO); for (const q of [r - 1, r, r + 1]) { const k = ai * 4096 + q + 2048, v = (H.get(k) || 0) + c.w * (q === r ? 1 : .5); H.set(k, v); if (v > bv) { bv = v; best = [a, q * RHO]; } } } });
      if (!best || bv < minW) break; let [a, rho] = best;
      const near = (t) => C.filter(c => Math.abs(-Math.sin(a) * c.x + Math.cos(a) * c.z - rho) < t);
      for (let k = 0; k < 3; k++) { const I = near(tol * (k ? 1 : 1.6)); if (I.length < 4) break; let W = 0, mx = 0, mz = 0, xx = 0, xz = 0, zz = 0; for (const c of I) { W += c.w; mx += c.x * c.w; mz += c.z * c.w; } mx /= W; mz /= W; for (const c of I) { const x = c.x - mx, z = c.z - mz; xx += x * x * c.w; xz += x * z * c.w; zz += z * z * c.w; }
        let t = .5 * Math.atan2(2 * xz, xx - zz); if (main !== null) { const m = main + Math.round((t - main) / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(t - m) < .16) t = m; } a = t; rho = -Math.sin(a) * mx + Math.cos(a) * mz; }
      const ux = Math.cos(a), uz = Math.sin(a), I = near(tol).map(c => ({ c, s: c.x * ux + c.z * uz })).sort((p, q) => p.s - q.s), segs = []; let g = [];
      for (const e of I) { if (g.length && e.s - g.at(-1).s > gap) { segs.push(g); g = []; } g.push(e); } if (g.length) segs.push(g); let ok = false;
      for (const q of segs) {
        const s0 = q[0].s, s1 = q.at(-1).s, L = s1 - s0; let w = 0, y1 = 0, y0 = 9, hi = 0; for (const { c } of q) { w += c.w; y1 = Math.max(y1, c.y1); y0 = Math.min(y0, c.y0); if (c.y1 > 1.45) hi++; }
        if (L < minL || w < minW * .7 || y1 < 1.45 || y1 - y0 < .8 || hi < (S ? 3 : q.length * .3) || w / L < (S ? 5 : 14)) continue;
        const P = s => [r3(ux * s - Math.sin(a) * rho), r3(uz * s + Math.cos(a) * rho)], A = P(s0 - .04), B = P(s1 + .04); if (this._crossed(A, B)) continue;
        walls.push({ a: A, b: B, h: this.height, t: .1, doors: [] }); ok = true; if (main === null) main = a;
      }
      const rm = new Set(near(ok ? tol * 1.7 : tol)); C = C.filter(c => !rm.has(c));
    }
    this._corners(walls); return { walls, boxes: this._boxes(all, walls, main || 0) };
  }
  _crossed(a, b) { const f = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); for (let i = 1; i < this.path.length; i++) { const p = this.path[i - 1], q = this.path[i]; if (f(a, b, p) * f(a, b, q) < 0 && f(p, q, a) * f(p, q, b) < 0) return true; } return false; } // ninguém atravessa parede
  _corners(W) { for (const w of W) for (const v of W) { if (w === v) continue; const a = [w.b[0] - w.a[0], w.b[1] - w.a[1]], b = [v.b[0] - v.a[0], v.b[1] - v.a[1]], k = a[0] * b[1] - a[1] * b[0]; if (Math.abs(k) < .6 * hyp(...a) * hyp(...b)) continue; const t = ((v.a[0] - w.a[0]) * b[1] - (v.a[1] - w.a[1]) * b[0]) / k, x = [r3(w.a[0] + a[0] * t), r3(w.a[1] + a[1] * t)], lim = this.sparse ? .9 : .5; const ew = ['a', 'b'].find(e => hyp(w[e][0] - x[0], w[e][1] - x[1]) < lim), ev = ['a', 'b'].find(e => hyp(v[e][0] - x[0], v[e][1] - x[1]) < lim); if (ew && ev) { w[ew] = x; v[ev] = [...x]; } } }
  _boxes(all, walls, ang) {
    const S = this.sparse, far = (x, z) => walls.every(w => { const ux = w.b[0] - w.a[0], uz = w.b[1] - w.a[1], L = hyp(ux, uz), s = Math.max(0, Math.min(1, ((x - w.a[0]) * ux + (z - w.a[1]) * uz) / L / L)); return hyp(x - w.a[0] - ux * s, z - w.a[1] - uz * s) > (S ? .3 : .16); });
    const L = all.filter(c => c.y0 < 1.2 && c.y1 > .3 && far(c.x, c.z)), G = new Map(L.map(c => [c.i * 4096 + c.j, c])), out = [], R = S ? 3 : 2;
    for (const c of L) { if (c.v) continue; const q = [c], I = []; c.v = 1; while (q.length) { const e = q.pop(); I.push(e); for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) { const o = G.get((e.i + i) * 4096 + e.j + j); if (o && !o.v) { o.v = 1; q.push(o); } } }
      if (I.length < (S ? 7 : 5)) continue; const ux = Math.cos(ang), uz = Math.sin(ang), us = I.map(e => e.x * ux + e.z * uz).sort((p, r) => p - r), vs = I.map(e => -e.x * uz + e.z * ux).sort((p, r) => p - r), cut = (A, f) => A[Math.min(A.length - 1, Math.floor(A.length * f))], t = S ? .1 : .03;
      let u0 = cut(us, t), u1 = cut(us, 1 - t), v0 = cut(vs, t), v1 = cut(vs, 1 - t); const ys = I.flatMap(e => e.ys).sort((p, r) => p - r), h = Math.min(2.1, cut(ys, .93)); if (h < .35 || Math.max(u1 - u0, v1 - v0) < .3) continue;
      if (u1 - u0 > 3.2 || v1 - v0 > 3.2 || (u1 - u0) * (v1 - v0) > 5) continue; const eye = this.path.at(-1) || [0, 0], eu = eye[0] * ux + eye[1] * uz, ev = -eye[0] * uz + eye[1] * ux, D = .35; // só a frente é vista: completa a profundidade para trás
      if (u1 - u0 < D) (u0 + u1) / 2 > eu ? u1 = u0 + D : u0 = u1 - D; if (v1 - v0 < D) (v0 + v1) / 2 > ev ? v1 = v0 + D : v0 = v1 - D;
      const u = (u0 + u1) / 2, v = (v0 + v1) / 2, b = { x: r3(u * ux - v * uz), z: r3(u * uz + v * ux), yaw: r3(-ang), w: r3(u1 - u0), d: r3(v1 - v0), h: r3(h), kind: h < 1 ? 'mesa' : h < 1.5 ? 'movel' : 'armario' }; if (Math.abs(eu - u) < b.w / 2 + .3 && Math.abs(ev - v) < b.d / 2 + .3) continue; out.push(b);
    }
    for (const c of all) delete c.v; return out.sort((p, q) => q.w * q.d - p.w * p.d).slice(0, 10);
  }
  /** Mapa novo se algo mudou de verdade; senão null. Peças que já existiam mantêm o identificador. */
  update() {
    if (this.n < 40 || this.n === this._last) return null; this._last = this.n; const m = this.solve(), old = this.cur, near = (p, q) => hyp(p[0] - q[0], p[1] - q[1]); let ch = !old || old.walls.length !== m.walls.length || old.boxes.length !== m.boxes.length;
    for (const w of m.walls) { const o = old?.walls.find(o => Math.min(near(o.a, w.a) + near(o.b, w.b), near(o.a, w.b) + near(o.b, w.a)) < .8); if (o) { w.id = o.id; if (Math.min(Math.max(near(o.a, w.a), near(o.b, w.b)), Math.max(near(o.a, w.b), near(o.b, w.a))) > .15) ch = true; } else { w.id = 'w' + ++this.nid; ch = true; } }
    for (const b of m.boxes) { const o = old?.boxes.find(o => hyp(o.x - b.x, o.z - b.z) < .4); if (o) { b.id = o.id; if (hyp(o.x - b.x, o.z - b.z) > .15 || Math.abs(o.w - b.w) + Math.abs(o.d - b.d) + Math.abs(o.h - b.h) > .3) ch = true; } else { b.id = 'b' + ++this.nid; ch = true; } }
    if (!ch) return null; return (this.cur = { v: 1, name: 'Reconhecido automaticamente', walls: m.walls, boxes: m.boxes, bounds: null });
  }
}
/** Liga o reconhecedor à sessão de RA. onMap(map) quando o ambiente conhecido muda. */
export class AutoRoom {
  constructor(session, THREE) { this.s = session; this.T = THREE; this.dense = !!(session.caps.depth || session.caps.planes); this.ok = this.dense || session.kind === 'slam'; this.scan = new RoomScan({ sparse: !this.dense }); this.every = 1200; this.t = this.tm = this.tp = 0; this.onMap = () => { }; if (this.ok) this._off = session.addTicker(() => this.tick()); }
  tick() {
    const s = this.s, now = performance.now(); if (!s.hasArena || s.state === 'lost' || s.state === 'init' || now - this.t < 160) return; this.t = now;
    const inv = (this.inv ||= new this.T.Matrix4()).copy(s.arenaRoot.matrixWorld).invert(), v = this.v ||= new this.T.Vector3(), p = s.playerPose().p; this.scan.walk(p[0], p[2]);
    const D = s.depthPass; if (D?.active && D.info) { // profundidade medida: amostra uma grade da tela
      const { w, h, m } = D.info, a = D.tex.image.data, P = s.camera.projectionMatrix.elements, z = s.zoom || 1; void z;
      for (let i = 0; i < 24; i++) for (let j = 0; j < 14; j++) { const nx = (i + Math.random()) / 24, ny = (j + Math.random()) / 14, u = m[0] * nx + m[4] * ny + m[12], q = m[1] * nx + m[5] * ny + m[13], X = Math.floor(u * w), Y = Math.floor(q * h); if (X < 1 || Y < 1 || X >= w - 1 || Y >= h - 1) continue; const k = Y * w + X, d = a[k]; if (!(d > .35 && d < 5.5) || Math.abs(a[k - 1] - a[k + 1]) > .12 * d || Math.abs(a[k - w] - a[k + w]) > .2 * d) continue; v.set((nx * 2 - 1 + P[8]) * d / P[0], (1 - ny * 2 + P[9]) * d / P[5], -d).applyMatrix4(s.camera.matrixWorld).applyMatrix4(inv); this.scan.add(v.x, v.y, v.z); }
    }
    if (s.caps.planes && now - this.tp > 900) { this.tp = now; for (const q of s.detectedPlanes()) this.plane(q); }
    if (!this.dense) for (const q of s.worldPoints()) { v.fromArray(q.p).applyMatrix4(inv); if (hyp(v.x - p[0], v.z - p[2]) < 7) this.scan.addId(q.id, v.x, v.y, v.z); }
    if (now - this.tm > this.every) { this.tm = now; const m = this.scan.update(); if (m) this.onMap(m); }
  }
  plane(q) { // plano detectado pelo sistema: amostrado como pontos
    const P = q.polygon; if (P.length < 3 || /ceiling|floor|window|art|screen/.test(q.label)) return; const ys = P.map(p => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (q.orientation === 'vertical') { let a = P[0], b = P[1], m = 0; for (const p of P) for (const r of P) { const d = hyp(p[0] - r[0], p[2] - r[2]); if (d > m) { m = d; a = p; b = r; } } if (m < .5) return; for (let s = 0; s <= m; s += .1) for (let y = Math.max(.15, y0); y < y1; y += .2) this.scan.add(a[0] + (b[0] - a[0]) * s / m, y, a[2] + (b[2] - a[2]) * s / m, 2); }
    else if (y0 > .25 && y1 < 1.4) { const c = P.reduce((s, p) => [s[0] + p[0] / P.length, s[1] + p[2] / P.length], [0, 0]); for (const p of P) for (let k = .1; k <= 1; k += .1) this.scan.add(c[0] + (p[0] - c[0]) * k, (y0 + y1) / 2, c[1] + (p[2] - c[1]) * k, 2); }
  }
  dispose() { this._off?.(); this.onMap = () => { }; }
}
