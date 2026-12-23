// Servidor da partida. Roda no aparelho anfitrião (ou localmente no modo solo).
// Autoridade única sobre vida, munição, acertos, pontuação e bots: os clientes só enviam pose e intenções.
import { createMatch } from './sim/match.js';
export const EMPTY_MAP = { v: 1, name: 'Espaço aberto', walls: [], boxes: [], bounds: null };
export const TEAM_MODES = new Set(['team']);
const STEP = 1 / 30, MAX_PLAYERS = 8;
const r3 = (_, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v;
const slim = o => JSON.parse(JSON.stringify(o, r3));
const str = (s, n) => String(s ?? '').replace(/[<>&"'\u0000-\u001f]/g, '').trim().slice(0, n);
const num = v => typeof v === 'number' && isFinite(v);
const vec = (a, n) => Array.isArray(a) && a.length === n && a.every(num);
const okId = v => typeof v === 'string' && /^[\w-]{1,32}$/.test(v) ? v : undefined;

function cleanLoadout(l) {
  const o = { primary: okId(l?.primary), secondary: okId(l?.secondary), gloves: okId(l?.gloves), uniform: okId(l?.uniform), custom: {} };
  for (const [w, c] of Object.entries(l?.custom || {}).slice(0, 12)) if (okId(w)) {
    o.custom[w] = {}; for (const k of ['optic', 'grip', 'mag', 'finish']) if (okId(c?.[k])) o.custom[w][k] = c[k];
  }
  return o;
}
function cleanInput(m) {
  if (!m || typeof m !== 'object') return null;
  switch (m.t) {
    case 'pose': return vec(m.p, 3) && vec(m.q, 4) && m.p.every(v => Math.abs(v) < 100) ? { t: 'pose', p: m.p, q: m.q } : null;
    case 'fire': return vec(m.o, 3) && vec(m.d, 3) && num(m.seq) ? { t: 'fire', seq: m.seq, o: m.o, d: m.d, ads: !!m.ads, ts: num(m.ts) ? m.ts : undefined } : null;
    case 'reload': return { t: 'reload' };
    case 'switch': return { t: 'switch', slot: m.slot ? 1 : 0 };
    case 'pause': return { t: 'pause', on: !!m.on, why: str(m.why, 24) };
  }
  return null;
}

export class HostServer {
  constructor({ net = null, cfg }) {
    this.net = net; this.cfg = { mode: 'survival', difficulty: 2, timeLimit: 300, scoreLimit: 0, ...cfg };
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
      if (m.team === 'A' || m.team === 'B') if (this.phase === 'lobby') p.team = m.team;
      if (m.loadout && this.phase === 'lobby') p.loadout = cleanLoadout(m.loadout);
      if (m.calib) p.calib = { ok: !!m.calib.ok, dist: num(m.calib.dist) ? m.calib.dist : null, method: str(m.calib.method, 12), kind: str(m.calib.kind, 8) };
      if (nid === 'local' && p.calib?.ok) this.ref = p.calib;
      return this.lobby();
    }
    if (m.k === 'bye') { this._left(nid, true); }
  }
  _hello(nid, m) {
    const token = str(m.token, 40); if (token.length < 8) return;
    let p = [...this.roster.values()].find(x => x.token === token);
    if (p) { // reconexão: mesmo jogador, vida e pontuação preservadas
      if (p.netId !== nid) { this.byNet.delete(p.netId); if (p.netId !== 'local') this.net?.drop(p.netId); }
      p.netId = nid; p.conn = true; this.byNet.set(nid, p.id); this.match?.setConnected(p.id, true);
    } else {
      if (this.roster.size >= MAX_PLAYERS) return this.net?.send(nid, { k: 'full' });
      const a = [...this.roster.values()].filter(x => x.team === 'A').length;
      p = { id: 'p' + this.nextId++, token, netId: nid, conn: true, name: str(m.name, 16) || 'Operador', level: Math.min(99, Math.max(1, m.level | 0)), loadout: cleanLoadout(m.loadout), team: a * 2 > this.roster.size ? 'B' : 'A', calib: null };
      this.roster.set(p.id, p); this.byNet.set(nid, p.id);
      if (this.match && this.phase === 'live') this.match.addPlayer(this._mp(p));
    }
    this._to(p, { k: 'welcome', id: p.id, cfg: this.cfg, map: this.map, phase: this.phase, ref: this.ref });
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
    this._all({ k: 'lobby', phase: this.phase, cfg: this.cfg, ref: this.ref, hasMap: !!this.map, players: [...this.roster.values()].map(p => ({ id: p.id, name: p.name, level: p.level, team: p.team, conn: p.conn, calib: p.calib, host: p.netId === 'local' })) });
  }
  setCfg(c) { if (this.phase === 'live') return; Object.assign(this.cfg, c); this.lobby(); }
  setMap(map) { this.map = slim(map); this._all({ k: 'map', map: this.map }); this.lobby(); }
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
    this._all({ k: 's', s: this.match.snapshot() }); this._all({ k: 'result', r: this.match.result() });
  }
  toLobby() { this.phase = 'lobby'; this.match = null; for (const p of [...this.roster.values()]) if (!p.conn) this.roster.delete(p.id); this._all({ k: 'relobby' }); this.lobby(); }
  close() { this._all({ k: 'closed' }); setTimeout(() => this.net?.close(), 250); }
}
