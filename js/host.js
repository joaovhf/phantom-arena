// Servidor da partida. Roda no aparelho anfitrião (ou localmente no modo solo).
// Autoridade única sobre vida, munição, acertos, pontuação e bots: os clientes só enviam pose e intenções.
import { WEAPONS } from './sim/weapons.js';
import { createMatch } from './sim/match.js';
export const EMPTY_MAP = { v: 1, name: 'Espaço aberto', walls: [], boxes: [], bounds: null };
/* jogador contra jogador sem bots não precisa de espaço em comum: cada câmera reconhece as pessoas */
export const isFree = c => ['ffa', 'team', 'infection'].includes(c.mode) && !(c.bots > 0);
export const TEAM_MODES = new Set(['team']);
const STEP = 1 / 30, MAX_PLAYERS = 8, ALIGN_TOL = 0.2; // m: desvio máximo no ponto de conferência C
const r3 = (_, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
const slim = o => JSON.parse(JSON.stringify(o, r3));
const str = (s, n) => String(s ?? '').replace(/[<>&"'\u0000-\u001f]/g, '').trim().slice(0, n);
const num = v => typeof v === 'number' && isFinite(v);
const vec = (a, n) => Array.isArray(a) && a.length === n && a.every(num);
const okId = v => typeof v === 'string' && /^[\w-]{1,32}$/.test(v) ? v : undefined;

const gun = v => typeof v === 'string' && Object.hasOwn(WEAPONS, v) ? v : undefined;
function cleanLoadout(l) {
  const o = { primary: gun(l?.primary), secondary: gun(l?.secondary), gloves: okId(l?.gloves), uniform: okId(l?.uniform), char: okId(l?.char), face: okId(l?.face), custom: {} };
  for (const [w, c] of Object.entries(l?.custom || {}).slice(0, 12)) if (Object.hasOwn(WEAPONS, w)) {
    o.custom[w] = {}; for (const k of ['optic', 'grip', 'mag', 'finish']) if (okId(c?.[k])) o.custom[w][k] = c[k];
  }
  return o;
}
function cleanInput(m) {
  if (!m || typeof m !== 'object') return null;
  switch (m.t) {
    case 'pose': return vec(m.p, 3) && vec(m.q, 4) && m.p.every(v => Math.abs(v) < 100) ? { t: 'pose', p: m.p, q: m.q } : null;
    case 'fire': return vec(m.o, 3) && vec(m.d, 3) && num(m.seq) ? { t: 'fire', seq: m.seq, o: m.o, d: m.d, ads: !!m.ads, ts: num(m.ts) ? m.ts : undefined, hits: Array.isArray(m.hits) ? m.hits.slice(0, 12).filter(h => h && okId(h.id)).map(h => ({ id: h.id, h: h.h === true, d: num(h.d) ? h.d : 3 })) : undefined } : null;
    case 'reload': return { t: 'reload' };
    case 'switch': return { t: 'switch', slot: m.slot ? 1 : 0 };
    case 'pause': return { t: 'pause', on: !!m.on, why: str(m.why, 24) };
  }
  return null;
}

export class HostServer {
  constructor({ net = null, cfg }) {
    this.net = net; this.cfg = { mode: 'survival', difficulty: 2, timeLimit: 300, ...cfg };
    this.roster = new Map(); this.byNet = new Map(); this.map = null; this.match = null; this.phase = 'lobby';
    this.ref = null; this.acc = 0; this.snapAcc = 0; this.evN = 0; this.nextId = 1; this.onLocal = () => { };
    if (net) {
      net.onMessage = (nid, m) => this._net(nid, m);
      net.onLeave = nid => this._left(nid);
    }
  }
  /* ligação do próprio anfitrião, mesmo protocolo dos convidados */
  local() {
    return {
      send: m => this._msg('local', m), set onMessage(f) { this._f = f; },
      _deliver(m) { this._f?.(m); }, rtt: 0, via: 'Local', close() { },
      _bind(h) { h.onLocal = m => this._deliver(m); return this; },
    }._bind(this);
  }
  _to(p, m, rel = true) { if (p.netId === 'local') this.onLocal(slim(m)); else if (p.conn) this.net?.send(p.netId, slim(m), rel); }
  _all(m, rel = true) { const s = slim(m); for (const p of this.roster.values()) if (p.netId === 'local') this.onLocal(s); else if (p.conn) this.net?.send(p.netId, s, rel); }
  _net(nid, m) { try { this._msg(nid, m); } catch (e) { console.warn('mensagem inválida', e); } }
  _msg(nid, m) {
    if (!m || typeof m !== 'object') return;
    if (m.k === 'hello') return this._hello(nid, m);
    const p = this.roster.get(this.byNet.get(nid)); if (!p) return;
    if (m.k === 'in') { const i = cleanInput(m.m); if (i && this.match) this.match.input(p.id, i); return; }
    if (m.k === 'me') {
      const now = performance.now(); if (now - (p.meT || -1e4) > 1000) { p.meT = now; p.meN = 0; } if (++p.meN > 20) return;
      if (m.team === 'A' || m.team === 'B') if (this.phase === 'lobby') p.team = m.team;
      if (m.loadout && this.phase !== 'live') p.loadout = cleanLoadout(m.loadout);
      if (m.calib) { this._calib(p, m.calib); if (!p.calib?.ok) p.ready = false; }
      if (typeof m.ready === 'boolean' && this.phase !== 'live') p.ready = m.ready && !!p.calib?.ok;
      return this.lobby();
    }
    if (m.k === 'look') { // cores da roupa vistas por outro aparelho: 32 números, nenhuma imagem
      const now = performance.now(); if (now - (p.lkT || -1e4) < 150) return; p.lkT = now; const q = this.roster.get(m.id); if (q && q !== p && vec(m.look, 32) && m.look.every(v => v >= 0 && v <= 1)) { const B = q.lookBy ||= new Map(); B.set(p.id, [...(m.first ? [] : B.get(p.id) || []), m.look].slice(-4)); q.looks = [...B.values()].flat().slice(-8); this.lobby(); } return;
    }
    if (m.k === 'bye') { this._left(nid, true); }
  }
  /* o anfitrião define a referência; cada convidado só vale se mediu o mesmo ponto C no mesmo lugar */
  _calib(p, c) {
    const v = c && { ok: !!c.ok, dist: num(c.dist) ? c.dist : null, method: str(c.method, 12), kind: str(c.kind, 8), c: vec(c.c, 2) ? c.c : null, ref: c.ref | 0 };
    if (!v) { p.calib = null; return; }
    if (v.method === 'free') { v.ok = v.ok && !!this.cfg.free; p.calib = v; return; } if (this.cfg.free) v.ok = false;
    if (p.netId === 'local') { if (v.ok) { v.ref = (this.ref?.ref || 0) + 1; this.ref = v; } } else if (v.ok) this._check(v);
    p.calib = v; if (p.netId === 'local' && v.ok) for (const q of this.roster.values()) if (q !== p && q.calib?.ok) this._check(q.calib);
  }
  _check(v) {
    const R = this.ref; v.err = R?.c && v.c ? Math.hypot(v.c[0] - R.c[0], v.c[1] - R.c[1]) : null;
    if (!R || v.ref !== R.ref || (v.method === 'sim') !== (R.method === 'sim') || (R.c && !(v.err <= ALIGN_TOL))) v.ok = false;
  }
  _hello(nid, m) {
    const token = str(m.token, 40); if (token.length < 8) return;
    const cur = this.roster.get(this.byNet.get(nid)); if (cur && cur.token !== token) return; // uma conexão, um jogador
    let p = [...this.roster.values()].find(x => x.token === token);
    if (p) { // reconexão: mesmo jogador, vida e pontuação preservadas
      if (p.netId !== nid) { this.byNet.delete(p.netId); if (p.netId !== 'local') this.net?.drop(p.netId); }
      const back = p.netId !== nid || !p.conn; p.netId = nid; p.conn = true; this.byNet.set(nid, p.id); if (back) this.match?.setConnected(p.id, true);
    } else {
      if (this.roster.size >= MAX_PLAYERS) return this.net?.send(nid, { k: 'full' });
      const a = [...this.roster.values()].filter(x => x.team === 'A').length;
      p = { id: 'p' + this.nextId++, token, netId: nid, conn: true, name: str(m.name, 16) || 'Operador', level: Math.min(99, Math.max(1, m.level | 0)), loadout: cleanLoadout(m.loadout), team: a * 2 > this.roster.size ? 'B' : 'A', calib: null };
      this.roster.set(p.id, p); this.byNet.set(nid, p.id);
      if (this.match && this.phase === 'live') this.match.addPlayer(this._mp(p));
    }
    if (nid !== 'local') { this._calib(p, m.calib || null); if (!p.calib?.ok) p.ready = false; } // página recarregada volta sem alinhamento
    this._to(p, { k: 'welcome', id: p.id, cfg: this.cfg, map: this.map, phase: this.phase, ref: this.ref, result: this.phase === 'ended' ? this.last : undefined });
    this.lobby();
  }
  _mp(p) { return { id: p.id, name: p.name, team: TEAM_MODES.has(this.cfg.mode) ? p.team : null, loadout: p.loadout }; }
  _left(nid, final) {
    const p = this.roster.get(this.byNet.get(nid)); if (!p) return;
    this.byNet.delete(nid);
    if (this.phase === 'lobby' || final) { this.roster.delete(p.id); this.match?.removePlayer(p.id); } else { p.conn = false; this.match?.setConnected(p.id, false); }
    this.lobby();
  }
  lobby() {
    this._all({ k: 'lobby', phase: this.phase, cfg: this.cfg, ref: this.ref, hasMap: !!this.map, players: [...this.roster.values()].map(p => ({ id: p.id, name: p.name, level: p.level, team: p.team, conn: p.conn, calib: p.calib, gun: p.loadout.primary, uni: p.loadout.uniform, chr: p.loadout.char, ready: p.netId === 'local' ? !!p.calib?.ok : !!p.ready && !!p.calib?.ok, looks: p.looks?.map(l => l.map(v => Math.round(v * 100) / 100)), host: p.netId === 'local' })) });
  }
  setCfg(c) { if (this.phase === 'live') return; Object.assign(this.cfg, c); this.lobby(); }
  setMap(map) { this.map = slim(map); this._all({ k: 'map', map: this.map }); this.lobby(); }
  /* reconhecimento automático: melhora o mapa a qualquer momento, inclusive durante a partida */
  updateMap(map) { const m = slim(map); if (this.match && this.phase === 'live' && !this.match.setMap(m)) return false; this.map = m; this._all({ k: 'map', map: m }); return true; }
  /* só o dono da sala inicia, e só com todos prontos. Devolve o motivo quando ainda não dá. */
  blocked(skip = false) {
    const on = [...this.roster.values()].filter(p => p.conn), w = on.filter(p => !p.calib?.ok || (p.netId !== 'local' && !p.ready)); if (this.phase === 'live') return 'A partida já começou.';
    if (this.cfg.free && on.length < 2) return 'Falta alguém entrar na sala.'; if (w.length) return 'Falta ficar pronto: ' + w.map(p => p.name).join(', ');
    const u = on.filter(p => !p.looks?.length); if (this.cfg.free && u.length && !(skip && on.length === 2)) return 'Falta mostrar para a câmera: ' + u.map(p => p.name).join(', '); return null;
  }
  tryStart(skip = false) { const b = this.blocked(skip); if (!b) this.start(); return b; }
  start() {
    if (this.phase === 'live') return;
    const map = this.map || EMPTY_MAP;
    this.match = createMatch({ map, ...this.cfg, seed: this.cfg.seed ?? crypto.getRandomValues(new Uint32Array(1))[0] });
    for (const p of this.roster.values()) this.match.addPlayer(this._mp(p));
    for (const p of this.roster.values()) if (!p.conn) this.match.setConnected(p.id, false);
    this.phase = 'live'; this.acc = this.snapAcc = 0;
    this._all({ k: 'start', cfg: this.cfg, map });
    this.match.start(); this.lobby();
  }
  update(dt) {
    if (this.phase !== 'live') return;
    this.acc += Math.min(dt, 0.25);
    const t0 = performance.now();
    while (this.acc >= STEP) { this.match.step(STEP); this.acc -= STEP; this.snapAcc += STEP; if (performance.now() - t0 > 30) { this.acc = 0; break; } }
    const ev = this.match.drainEvents();
    if (ev.length) this._all({ k: 'e', n: ++this.evN, ev });
    if (this.snapAcc >= (this.net?.relayInUse ? 1 / 10 : 1 / 15)) { this.snapAcc = 0; this._all({ k: 's', s: this.match.snapshot() }, false); }
    if (this.match.snapshot().phase === 'ended') this.finish();
  }
  finish() {
    if (this.phase !== 'live') return;
    this.phase = 'ended';
    this._all({ k: 's', s: this.match.snapshot() }); this.last = this.match.result(); this._all({ k: 'result', r: this.last });
  }
  /* posição do anfitrião para quem ainda vai se alinhar encostando o celular no dele */
  beacon(o) { for (const p of this.roster.values()) if (p.netId !== 'local' && p.conn && !p.calib?.ok) this._to(p, { k: 'hp', p: o.p, q: o.q }, false); }
  away(on) { this._all({ k: 'away', on }); } // anfitrião em segundo plano: a partida fica parada
  toLobby() { this.phase = 'lobby'; this.match = null; for (const p of this.roster.values()) p.ready = false; for (const p of [...this.roster.values()]) if (!p.conn) this.roster.delete(p.id); this._all({ k: 'relobby' }); this.lobby(); }
  close() { this._all({ k: 'closed' }); setTimeout(() => this.net?.close(), 250); }
}
