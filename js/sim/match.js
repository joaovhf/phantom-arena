// Host-authoritative match: players, combat validation, hit registration, modes, waves, scoring.
import { makeRng } from './rng.js';
import { World, NAV_RADIUS } from './world.js';
import { WEAPONS, ATTACHMENTS, resolveWeapon, falloffMul } from './weapons.js';
import { Bot, CLASSES, DIFFICULTY, wrap, yawTo } from './bots.js';
export { WEAPONS, ATTACHMENTS, resolveWeapon, DIFFICULTY, CLASSES };

export const MODES = ['ffa', 'team', 'survival', 'coop', 'boss', 'objective', 'defense', 'infection'];
const DEFAULTS = { // timeLimit s, scoreLimit
  ffa: [300, 15], team: [300, 25], survival: [1200, 0], coop: [600, 0], boss: [480, 0], objective: [360, 60], defense: [300, 5], infection: [240, 0],
};
const HISTORY = 0.4, PAUSE_BUDGET = 120, RECONNECT = 60, STALE = 4, RPM_TOL = 0.25, PAUSE_DELAY = 0.7, JUMP_LOCK = 0.5, ORIGIN_TOL = 0.6;
const HP = 100, ARMOR = 50, ARMOR_DELAY = 4, ARMOR_RATE = 22, RESPAWN = 5, SPAWN_SHIELD = 2, PVP_MUL = 0.8, HEADSTART = 8;
// duelo pela câmera: a mira encontra a pessoa com facilidade, então cada tiro tira menos vida (2 a 3 s de fogo certeiro para abater)
const DUEL = { pistol: 9, assault: 6.5, smg: 5, carbine: 9.5, shotgun: 5.6, sniper: 52, lmg: 6.5 }, DUEL_HEAD = 1.5, DUEL_COUNT = 5;
const hyp = Math.hypot, r3 = (v) => Math.round(v * 1000) / 1000, v3 = (a) => [r3(a[0]), r3(a[1]), r3(a[2])];
const fin = (a, n) => Array.isArray(a) && a.length >= n && a.slice(0, n).every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1000);

// ---- geometry helpers ---------------------------------------------------------
// Ray vs capsule (segment a-b, radius r). Returns entry distance or -1. miss distance in out.d
const out = { d: 0 };
function rayCapsule(o, d, ax, ay, az, bx, by, bz, r) {
  const ux = bx - ax, uy = by - ay, uz = bz - az, wx = o[0] - ax, wy = o[1] - ay, wz = o[2] - az;
  const b = d[0] * ux + d[1] * uy + d[2] * uz, c = ux * ux + uy * uy + uz * uz, dd = d[0] * wx + d[1] * wy + d[2] * wz, e = ux * wx + uy * wy + uz * wz, D = c - b * b;
  let s = D > 1e-9 ? (e - b * dd) / D : 0; s = s < 0 ? 0 : s > 1 ? 1 : s; // param on segment
  let t = d[0] * (ax + ux * s - o[0]) + d[1] * (ay + uy * s - o[1]) + d[2] * (az + uz * s - o[2]); if (t < 0) t = 0;
  if (c > 0) { s = ((o[0] + d[0] * t - ax) * ux + (o[1] + d[1] * t - ay) * uy + (o[2] + d[2] * t - az) * uz) / c; s = s < 0 ? 0 : s > 1 ? 1 : s; }
  const cx = ax + ux * s, cy = ay + uy * s, cz = az + uz * s;
  t = Math.max(0, d[0] * (cx - o[0]) + d[1] * (cy - o[1]) + d[2] * (cz - o[2]));
  const m = hyp(o[0] + d[0] * t - cx, o[1] + d[1] * t - cy, o[2] + d[2] * t - cz);
  out.d = m; out.p = [cx, cy, cz];
  return m <= r ? Math.max(0, t - Math.sqrt(Math.max(0, r * r - m * m))) : -1;
}
export function botShape(s, k = 1) { // s:{x,z,yaw,crouch,lean}
  const rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw), c = s.crouch, l = s.lean;
  const pel = (0.95 - 0.42 * c) * k, sh = (1.4 - 0.48 * c) * k;
  return { head: [s.x + rx * l * 0.28, (1.64 - 0.5 * c) * k, s.z + rz * l * 0.28], sh: [s.x + rx * l * 0.2, sh, s.z + rz * l * 0.2], pel: [s.x, pel, s.z], foot: [s.x, 0.12, s.z] };
}
function rayBot(o, d, s, k, pad) {
  const B = botShape(s, k), H = B.head, S = B.sh, P = B.pel, F = B.foot;
  const h = rayCapsule(o, d, H[0], H[1], H[2], H[0], H[1] + 0.02, H[2], 0.135 * k);
  const t = rayCapsule(o, d, P[0], P[1], P[2], S[0], S[1], S[2], 0.21 * k);
  if (h >= 0 && (t < 0 || h <= t + 0.12)) return { t: h, part: 'head' };
  if (t >= 0) return { t, part: 'body' };
  const g = rayCapsule(o, d, F[0], F[1], F[2], P[0], P[1], P[2], 0.16 * k);
  if (g >= 0) return { t: g, part: 'legs' };
  if (pad > 0) { const q = rayCapsule(o, d, F[0], F[1], F[2], S[0], S[1], S[2], 0.21 * k + pad); if (q >= 0) return { t: q, part: 'body', pad: out.p }; }
  return null;
}
function rayPerson(o, d, b, pad) { // b:{x,z,hx,hy,hz}
  const h = rayCapsule(o, d, b.hx, b.hy, b.hz, b.hx, b.hy + 0.02, b.hz, 0.14 + pad * 0.4), top = Math.max(0.3, b.hy - 0.38);
  const t = rayCapsule(o, d, b.x, 0.22, b.z, b.x, top, b.z, 0.25 + pad);
  if (h >= 0 && (t < 0 || h <= t + 0.12)) return { t: h, part: 'head' };
  return t >= 0 ? { t, part: 'body', pad: pad > 0 ? out.p : null } : null;
}
function quatForward(q) { const [x, y, z, w] = q; return [-2 * (x * z + w * y), -2 * (y * z - w * x), -(1 - 2 * (x * x + y * y))]; }

export function createMatch(opts) { return new Match(opts); }

export class Match {
  constructor({ map, mode = 'survival', difficulty = 2, seed = 1, timeLimit, scoreLimit, bots, free } = {}) {
    this.world = new World(map);
    this.mode = MODES.includes(mode) ? mode : 'survival';
    this.difficulty = Math.max(0, Math.min(4, difficulty | 0)); this.D = DIFFICULTY[this.difficulty];
    this.seed = seed | 0; this.rng = makeRng(this.seed + 11);
    const [tl, sl] = DEFAULTS[this.mode]; this.timeLimit = timeLimit ?? tl; this.scoreLimit = scoreLimit ?? sl; this.botFill = bots | 0; this.free = !!free;
    this.pve = ['survival', 'coop', 'boss', 'defense'].includes(this.mode);
    this.t = 0; this.wall = 0; this.liveT = 0; this.phase = 'lobby'; this.countdown = 0;
    this.players = new Map(); this.bots = []; this.botSerial = 0; this.events = []; this.later = [];
    this.wave = 0; this.spawnQ = []; this.nextSpawn = 0; this.waitWave = 0; this.scores = { A: 0, B: 0 }; this.obj = null; this.swept = new Map(); this.tokens = new Map();
    this.stats = { shots: 0, hits: 0, botShots: 0, botHits: 0, botsKilled: 0, waves: 0, rejects: 0, duration: 0 };
    this.lives = 0; this.winner = null; this.frozen = false;
    this.maxAlive = Math.max(2, Math.min(8, Math.round(this.world.cellArea(this.world.mainComp) / 3)));
  }
  /** O ambiente conhecido mudou durante a partida (reconhecimento automático). false = mapa recusado. */
  setMap(map) {
    const W = new World(map); if (W.cellArea(W.mainComp) < 3) return false; this.world = W;
    this.maxAlive = Math.max(2, Math.min(8, Math.round(W.cellArea(W.mainComp) / 3))); const comp = this.playerComp();
    for (const b of this.bots) if (b.alive) {
      b.path = null; b.act = null; b.cover = null;
      if (W.clearance(b.x, b.z, 0.5) < NAV_RADIUS || W.compAt(b.x, b.z) !== comp) { const k = W.nearestCell(b.x, b.z, NAV_RADIUS, 4, comp); if (k >= 0) { b.x = W._cx(k); b.z = W._cz(k); b.hist.length = 0; } }
    }
    return true;
  }
  emit(e) { this.events.push(e); if (this.events.length > 4000) this.events.splice(0, 2000); }
  drainEvents() { const e = this.events; this.events = []; return e; }
  humanCount() { let n = 0; for (const p of this.players.values()) if (!p.left) n++; return Math.max(1, n); }

  // ------------------------------------------------------------------ players
  addPlayer({ id, name, team = null, loadout = {} }) {
    let P = this.players.get(id);
    if (P) { P.left = false; if (name) P.name = name; this.setConnected(id, true); return P; }
    if (this.mode === 'team' && team !== 'A' && team !== 'B') { let a = 0, b = 0; for (const p of this.players.values()) if (!p.left) p.team === 'A' ? a++ : b++; team = a <= b ? 'A' : 'B'; }
    if (this.mode === 'ffa' || this.pve || this.mode === 'infection') team = this.mode === 'ffa' || this.mode === 'infection' ? null : team === 'B' ? 'B' : 'A';
    const custom = loadout.custom || {}, prim = Object.hasOwn(WEAPONS, loadout.primary) ? loadout.primary : 'assault', sec = Object.hasOwn(WEAPONS, loadout.secondary) ? loadout.secondary : 'pistol';
    P = { id, name: name || String(id), team, loadout, p: null, q: [0, 0, 0, 1], body: null, hp: HP, maxHp: HP, armor: ARMOR, maxArmor: ARMOR, alive: true, slot: 0,
      guns: [prim, sec].map((w) => { const wp = resolveWeapon(w, custom[w]); return { id: w, wp, ammo: wp.mag, reserve: wp.reserve }; }),
      reloadT: 0, reloadDur: 0, switchT: 0, tat: 0, seq: -Infinity, kills: 0, deaths: 0, assists: 0, score: 0, infected: false, conn: true, left: false, discW: 0,
      paused: false, why: null, pauseLeft: PAUSE_BUDGET, pausedAt: 0, poseW: 0, respawnIn: 0, shield: 0, lastHurt: -99, dmgBy: new Map(), hist: [], xp: 0, bd: new Map(), shots: 0, hits: 0, heads: 0, streak: 0 };
    this.players.set(id, P);
    if (this.phase === 'live' && !this.pve) P.shield = SPAWN_SHIELD;
    this.emit({ e: 'spawn', id, bot: false });
    return P;
  }
  removePlayer(id) { const P = this.players.get(id); if (P) { P.left = true; P.conn = false; if (this.phase === 'live') this.checkEmpty(); } }
  setConnected(id, on) {
    const P = this.players.get(id); if (!P || P.left && !on) return;
    P.conn = !!on;
    if (on) { P.left = false; P.seq = -Infinity; P.poseW = this.wall; P.hist.length = 0; } else P.discW = this.wall;
  }
  checkEmpty() { if (![...this.players.values()].some((p) => !p.left)) this.end(null); }
  hostile(bot, P) { return !(this.mode === 'infection' && P.infected); }
  targetable(P) { return !!(P.alive && P.body && P.conn && !P.left && !(P.paused && this.wall - P.pausedAt > PAUSE_DELAY) && P.shield <= 0); }
  enemies(a, b) {
    if (a === b) return false;
    if (this.mode === 'ffa') return true;
    if (this.mode === 'infection') return a.infected !== b.infected;
    if (this.pve || (this.mode === 'objective' && !this.objPvp)) return false;
    return a.team !== b.team;
  }
  xp(P, amount, why) { P.xp += amount; const e = P.bd.get(why) || { why, n: 0, amount: 0 }; e.n++; e.amount += amount; P.bd.set(why, e); this.emit({ e: 'xp', id: P.id, amount, why }); }

  // ------------------------------------------------------------------ input
  input(id, m) {
    const P = this.players.get(id); if (!P || P.left || !m) return false;
    switch (m.t) {
      case 'pose': return this.pose(P, m);
      case 'fire': return this.fire(P, m);
      case 'reload': return this.reload(P);
      case 'switch': return this.switchTo(P, m.slot === 1 ? 1 : 0);
      case 'pause': return this.pause(P, !!m.on, m.why || 'user');
    }
    return false;
  }
  pose(P, m) {
    if (!fin(m.p, 3) || !fin(m.q, 4)) return false;
    const l = hyp(m.q[0], m.q[1], m.q[2], m.q[3]); if (l < 0.1) return false;
    // salto maior que o de uma pessoa andando (relocalização ou trapaça): aceita a posição, mas segura os disparos por um instante
    if (P.p && hyp(m.p[0] - P.p[0], m.p[1] - P.p[1], m.p[2] - P.p[2]) > 0.8 + 6 * Math.min(1, this.wall - P.poseW)) P.jumpW = this.wall;
    P.poseAt = this.t; P.p = m.p.slice(0, 3); P.q = m.q.slice(0, 4).map((v) => v / l); P.poseW = this.wall;
    if (P.paused && P.why === 'stale') { P.paused = false; P.why = null; P.shield = Math.max(P.shield, 1); }
    // body: a person holds the phone ~0.35 m in front of the face
    const q = P.q, f = quatForward(q); let hx = f[0], hz = f[2];
    if (hyp(hx, hz) < 0.35) { const s = f[1] > 0 ? -1 : 1; hx = 2 * (q[0] * q[1] - q[3] * q[2]) * s; hz = 2 * (q[1] * q[2] + q[3] * q[0]) * s; }
    const n = hyp(hx, hz) || 1; hx /= n; hz /= n;
    let back = 0.38; const hit = this.world.raycast(P.p, [-hx, 0, -hz], 0.55);
    if (hit) { // either the back touches a wall, or the phone was pushed through a virtual wall while the person stayed on this side
      const L = P.body, y = P.p[1], fx = P.p[0] - hx * back, fz = P.p[2] - hz * back;
      if (!(L && hyp(L.x - fx, L.z - fz) < 1 && this.world.clearance(fx, fz, 0.05) > 0.02 && this.world._los(L.x, y, L.z, fx, y, fz))) back = Math.max(0, Math.min(back, hit.t - 0.12));
    }
    const hb = Math.min(0.32, back), hy = Math.max(0.45, Math.min(2.1, P.p[1] + 0.05));
    P.body = { x: P.p[0] - hx * back, z: P.p[2] - hz * back, hx: P.p[0] - hx * hb, hz: P.p[2] - hz * hb, hy, fx: hx, fz: hz };
    P.hist.push({ t: this.t, p: P.p, ...P.body }); while (P.hist.length > 2 && P.hist[1].t < this.t - HISTORY - 0.1) P.hist.shift();
    return true;
  }
  pause(P, on, why) {
    if (on === P.paused) { if (on) P.why = why; return true; }
    if (on && P.pauseLeft <= 0) return false;
    P.paused = on; P.why = on ? why : null;
    if (on) P.pausedAt = this.wall; else if (this.wall - P.pausedAt > 1.5) P.shield = Math.max(P.shield, 1);
    this.emit({ e: 'pause', id: P.id, on, why }); return true;
  }
  reject(P, why, seq) { this.stats.rejects++; this.emit({ e: 'reject', id: P.id, why, seq }); return false; }
  reload(P) {
    const g = P.guns[P.slot];
    if (!P.alive || P.paused || P.reloadT > 0 || P.switchT > 0 || g.ammo >= g.wp.mag || g.reserve <= 0) return false;
    P.reloadT = P.reloadDur = g.wp.reload; this.emit({ e: 'reload', id: P.id, dur: r3(g.wp.reload) }); return true;
  }
  switchTo(P, slot) {
    if (!P.alive || P.slot === slot) return false;
    P.slot = slot; P.reloadT = 0; P.switchT = P.guns[slot].wp.switchTime; P.tat = this.t; this.emit({ e: 'switch', id: P.id, weapon: P.guns[slot].id }); return true;
  }
  sampleHist(H, t, cur) {
    if (!H.length || t >= H[H.length - 1].t) return cur;
    for (let i = H.length - 1; i > 0; i--) if (H[i - 1].t <= t) {
      const a = H[i - 1], b = H[i], k = (t - a.t) / Math.max(1e-6, b.t - a.t), r = {};
      for (const f in a) if (typeof a[f] === 'number') r[f] = f === 'yaw' ? a.yaw + wrap(b.yaw - a.yaw) * k : a[f] + (b[f] - a[f]) * k;
      return r;
    }
    return H[0];
  }
  fire(P, m) {
    const seq = +m.seq;
    if (!Number.isFinite(seq)) return this.reject(P, 'seq', m.seq);
    if (seq <= P.seq) return this.reject(P, 'dup', seq);
    P.seq = seq;
    if (this.phase !== 'live') return this.reject(P, 'phase', seq);
    if (!P.alive) return this.reject(P, 'dead', seq);
    if (P.paused || !P.conn) return this.reject(P, 'paused', seq);
    if (!fin(m.o, 3) || !fin(m.d, 3)) return this.reject(P, 'data', seq);
    if (this.free) return this.fireSeen(P, m, seq);
    const l = hyp(m.d[0], m.d[1], m.d[2]); if (l < 0.5 || l > 1.5) return this.reject(P, 'dir', seq);
    if (!P.p) return this.reject(P, 'pose', seq);
    if (this.wall - (P.jumpW ?? -9) < JUMP_LOCK) return this.reject(P, 'jump', seq);
    const o = m.o.slice(0, 3), near = (p) => hyp(o[0] - p[0], o[1] - p[1], o[2] - p[2]) <= ORIGIN_TOL;
    if (!near(P.p) && !P.hist.some((h) => h.t > this.t - HISTORY && near(h.p))) return this.reject(P, 'origin', seq);
    const g = P.guns[P.slot], wp = g.wp;
    if (P.switchT > 0.08) return this.reject(P, 'switch', seq);
    if (P.reloadT > 0) return this.reject(P, 'reload', seq);
    if (g.ammo <= 0) { this.emit({ e: 'empty', id: P.id }); return this.reject(P, 'ammo', seq); }
    const iv = 60 / wp.rpm; if (this.t < P.tat - Math.min(RPM_TOL, iv * 2.6) - 1e-6 && P.tat > this.t) return this.reject(P, 'rpm', seq);
    P.tat = Math.max(P.tat, this.t) + iv; g.ammo--; P.shots++; this.stats.shots++; P.shield = 0;
    // a phone pushed through a virtual wall must not shoot from the far side
    const b = P.body; let blocked = false;
    if (this.world.clearance(b.hx, b.hz, 0.02) > 0.01 && !this.world._los(b.hx, o[1], b.hz, o[0], o[1], o[2])) blocked = true;
    const ts = Number.isFinite(m.ts) ? Math.max(this.t - HISTORY, Math.min(this.t, m.ts)) : this.t;
    const d0 = [m.d[0] / l, m.d[1] / l, m.d[2] / l], spread = m.ads ? wp.spreadAds : wp.spreadHip;
    const targets = this.targetStates(P, ts), agg = new Map(), pel = [];
    for (let i = 0; i < wp.pellets; i++) pel.push(this.trace(o, this.jitter(d0, spread, this.rng), wp, targets, blocked, m.ads ? 1.25 : 1));
    for (const s of pel) if (s.target) {
      const e = agg.get(s.target) || { dmg: 0, head: false, end: s.end, ref: s.ref };
      let dm = wp.dmg * falloffMul(wp, s.t); if (s.part === 'head') { dm *= wp.headMul; e.head = true; } else if (s.part === 'legs') dm *= 0.8;
      e.dmg += dm; agg.set(s.target, e);
    }
    const main = pel.find((s) => s.hit === 'head') || pel.find((s) => s.target) || pel[0];
    const ev = { e: 'shot', by: P.id, weapon: g.id, o: v3(o), end: v3(main.end), hit: main.hit, target: main.target, n: main.n ? v3(main.n) : null, kind: main.kind };
    if (pel.length > 1) ev.pellets = pel.map((s) => ({ end: v3(s.end), hit: s.hit, n: s.n ? v3(s.n) : null, kind: s.kind, target: s.target }));
    this.emit(ev); this.gunSound(P, o);
    if (agg.size) { P.hits++; this.stats.hits++; }
    for (const [tid, a] of agg) {
      if (a.head) P.heads++;
      if (a.ref instanceof Bot) this.hurtBot(a.ref, a.dmg, P, a.head, g.id, o, d0);
      else this.hurtPlayer(a.ref, a.dmg * PVP_MUL * (P.infected ? 0.6 : 1), P.id, a.head, g.id, o);
    }
    return true;
  }
  /** Sem espaço em comum: o aparelho diz quem estava na mira da câmera; aqui valem cadência, munição, vida e dano. */
  fireSeen(P, m, seq) {
    const g = P.guns[P.slot], wp = g.wp; if (P.switchT > 0.08) return this.reject(P, 'switch', seq); if (P.reloadT > 0) return this.reject(P, 'reload', seq);
    if (g.ammo <= 0) { this.emit({ e: 'empty', id: P.id }); return this.reject(P, 'ammo', seq); }
    const iv = 60 / wp.rpm; if (this.t < P.tat - Math.min(RPM_TOL, iv * 2.6) - 1e-6 && P.tat > this.t) return this.reject(P, 'rpm', seq);
    P.tat = Math.max(P.tat, this.t) + iv; g.ammo--; P.shots++; this.stats.shots++; P.shield = 0; const agg = new Map();
    let why = null; // por que o tiro na pessoa não tirou vida: vai para a tela de quem atirou
    for (const s of (Array.isArray(m.hits) ? m.hits : []).slice(0, wp.pellets)) {
      const q = this.players.get(s?.id); if (!q || q === P || q.left) continue;
      // só a pausa pedida no menu protege; celular em pé, aba trocada ou sinal ruim, não
      const no = !q.alive ? 'dead' : !q.conn ? 'conn' : !this.enemies(P, q) ? 'ally' : q.paused && q.why === 'menu' && this.wall - q.pausedAt > PAUSE_DELAY ? 'paused' : q.shield > 0 ? 'shield' : null; if (no) { why ||= [no, q.id]; continue; }
      const t = Number.isFinite(s.d) ? Math.max(0.5, Math.min(20, s.d)) : 3, e = agg.get(q) || { dmg: 0, head: false }; let dm = (DUEL[g.id] || 6) * wp.dmg / WEAPONS[g.id].dmg * falloffMul(wp, t); if (s.h === true) { dm *= DUEL_HEAD; e.head = true; } e.dmg += dm; agg.set(q, e);
    }
    const [q, a] = [...agg][0] || []; this.emit({ e: 'shot', by: P.id, weapon: g.id, seen: true, hit: q ? (a.head ? 'head' : 'torso') : null, target: q?.id || null, why: q ? null : why });
    if (agg.size) { P.hits++; this.stats.hits++; } for (const [t, a] of agg) { if (a.head) P.heads++; this.hurtPlayer(t, a.dmg * (P.infected ? 0.6 : 1), P.id, a.head, g.id, null); }
    return true;
  }
  jitter(d, sigma, rng) { // gaussian cone truncated at 2 sigma
    const a = rng() * 6.28318, r = Math.min(2, Math.abs(rng.gauss())) * sigma * 0.7;
    let ux, uy, uz; if (Math.abs(d[1]) < 0.95) { const n = hyp(d[0], d[2]); ux = -d[2] / n; uy = 0; uz = d[0] / n; } else { ux = 1; uy = 0; uz = 0; const k = d[0]; ux -= k * d[0]; uy -= k * d[1]; uz -= k * d[2]; const n = hyp(ux, uy, uz); ux /= n; uy /= n; uz /= n; }
    const vx = d[1] * uz - d[2] * uy, vy = d[2] * ux - d[0] * uz, vz = d[0] * uy - d[1] * ux, c = Math.cos(a) * r, s = Math.sin(a) * r;
    const x = d[0] + ux * c + vx * s, y = d[1] + uy * c + vy * s, z = d[2] + uz * c + vz * s, n = hyp(x, y, z); return [x / n, y / n, z / n];
  }
  targetStates(P, ts) {
    const L = [], botsHostile = !(this.mode === 'infection' && P.infected);
    if (botsHostile) for (const b of this.bots) if (b.alive) L.push({ id: b.id, ref: b, bot: true, k: b.scale, s: this.sampleHist(b.hist, ts, b) });
    for (const q of this.players.values()) if (q !== P && this.enemies(P, q) && this.targetable(q)) L.push({ id: q.id, ref: q, bot: false, s: this.sampleHist(q.hist, ts, q.body) });
    return L;
  }
  trace(o, d, wp, targets, blocked, assist = 1) {
    if (blocked) return { t: 0, end: o, hit: 'world', target: null, n: [-d[0], -d[1], -d[2]], kind: 'wall' };
    const w = this.world.raycast(o, d, wp.range), max = w ? w.t : wp.range; let best = null;
    for (const T of targets) {
      const dist = hyp(T.s.x - o[0], T.s.z - o[2]); if (dist > max + 0.6) continue;
      const pad = Math.min(0.09, 0.025 + dist * 0.006) * assist, h = T.bot ? rayBot(o, d, T.s, T.k, pad) : rayPerson(o, d, T.s, pad + 0.03);
      if (!h || h.t >= max || (best && h.t >= best.t)) continue;
      if (h.pad && !this.world.los(o, h.pad)) { // forgiving hits still need real sight of the body
        const e = [o[0] + d[0] * h.t, o[1] + d[1] * h.t, o[2] + d[2] * h.t], q = h.pad.map((v, i) => v + (e[i] - v) * 0.7); if (!this.world.los(o, q)) continue;
      }
      best = { t: h.t, part: h.part, target: T.id, ref: T.ref };
    }
    const t = best ? best.t : max, end = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    if (best) return { ...best, end, hit: best.part === 'head' ? 'head' : 'body', n: null };
    return { t, end, hit: w ? 'world' : null, target: null, n: w ? w.n : null, kind: w ? w.kind : undefined };
  }

  // ------------------------------------------------------------------ damage
  hurtBot(b, dmg, P, head, weapon, from, d) {
    if (!b.alive) return; dmg = Math.round(dmg); const real = Math.min(b.hp, dmg); b.hp -= dmg;
    b.dmgBy = b.dmgBy || new Map(); b.dmgBy.set(P.id, (b.dmgBy.get(P.id) || 0) + real);
    this.emit({ e: 'hit', by: P.id, target: b.id, dmg, head, hp: Math.max(0, Math.ceil(b.hp)), from: v3(from) });
    if (b.hp <= 0) {
      b.hp = 0; b.alive = false; b.diedT = this.t; b.vx = b.vz = 0; this.stats.botsKilled++;
      this.emit({ e: 'kill', by: P.id, target: b.id, head, weapon, cls: b.cls }); this.credit(P, b.dmgBy, b.maxHp, head, b.cls === 'boss' ? 600 : b.cls === 'heavy' || b.cls === 'commander' ? 150 : 100);
      if (b.cls === 'commander') for (const o of this.bots) o.stunT = this.t + 3;
      if (this.mode === 'boss' && b.cls === 'boss') this.end('players');
    } else { const l = hyp(d[0], d[2]) || 1; b.onHurt(P.id, d[0] / l, d[2] / l, hyp(from[0] - b.x, from[2] - b.z)); }
  }
  credit(P, dmgBy, maxHp, head, xp) {
    P.kills++; P.streak++; const g = P.guns[P.slot]; g.reserve = Math.min(g.wp.reserve * 1.5 | 0, g.reserve + Math.ceil(g.wp.mag / 2));
    P.score += 100; this.xp(P, xp, xp === 600 ? 'boss' : 'kill'); if (head) { P.score += 25; this.xp(P, 25, 'headshot'); }
    for (const [id, d] of dmgBy) { const Q = this.players.get(id); if (Q && Q !== P && d >= maxHp * 0.2) { Q.assists++; Q.score += 40; this.xp(Q, 40, 'assist'); } }
  }
  hurtPlayer(P, dmg, by, head, weapon, from) {
    if (this.free ? !P.alive || P.left : !this.targetable(P)) return; let d = dmg; P.lastHurt = this.t;
    if (P.armor > 0) { const a = Math.min(P.armor, d); P.armor -= a; d -= a; } P.hp -= d;
    const Q = this.players.get(by); if (Q) P.dmgBy.set(by, (P.dmgBy.get(by) || 0) + dmg);
    this.emit({ e: 'hit', by, target: P.id, dmg: Math.round(dmg), head, hp: Math.max(0, Math.ceil(P.hp)), armor: Math.ceil(P.armor), from: from ? v3(from) : null });
    if (P.hp > 0) return;
    P.hp = 0; P.alive = false; P.deaths++; P.reloadT = 0; P.streak = 0; this.emit({ e: 'kill', by, target: P.id, head, weapon });
    if (Q) { this.credit(Q, P.dmgBy, HP + ARMOR, head, 100); if (this.mode === 'team') this.scores[Q.team]++; }
    P.dmgBy.clear();
    for (const b of this.bots) b.contacts.delete(P.id);
    P.respawnIn = RESPAWN;
    if (this.mode === 'survival') P.respawnIn = -1;
    else if (this.pve) { if (this.lives > 0) this.lives--; else P.respawnIn = -1; }
    if (this.mode === 'infection' && !P.infected && (!Q || Q.infected)) { P.infected = true; this.emit({ e: 'infect', id: P.id }); if (Q) this.xp(Q, 50, 'infect'); }
    this.checkEnd();
  }
  revive(P, shield = SPAWN_SHIELD) {
    P.alive = true; P.hp = P.maxHp; P.armor = P.maxArmor; P.respawnIn = 0; P.shield = shield; P.reloadT = 0; P.switchT = 0;
    for (const g of P.guns) { g.ammo = g.wp.mag; g.reserve = Math.max(g.reserve, g.wp.reserve); }
    this.emit({ e: 'respawn', id: P.id });
  }

  // ------------------------------------------------------------------ bot services
  engaging(pid, self) { let n = 0; for (const b of this.bots) if (b !== self && b.alive && b.contacts.get(pid)?.visible) n++; return n; }
  crowd(self, x, z) { let v = 0; for (const b of this.bots) if (b !== self && b.alive) { const d = hyp(b.x - x, b.z - z); if (d < 1.4) v += (1.4 - d) * 1.5; } return v; }
  takeToken(bot, pid) {
    const L = (this.tokens.get(pid) || []).filter((k) => k.until > this.t && k.bot !== bot && k.bot.alive); this.tokens.set(pid, L);
    if (L.length >= this.D.tokens && bot.cls !== 'boss') return false; L.push({ bot, until: this.t + 1.5 }); return true;
  }
  mateInLine(b) {
    const fx = -Math.sin(b.aimYaw), fz = -Math.cos(b.aimYaw), c = b.c, L = c ? hyp(c.x - b.x, c.z - b.z) : 6;
    for (const o of this.bots) if (o !== b && o.alive) { const dx = o.x - b.x, dz = o.z - b.z, a = dx * fx + dz * fz; if (a > 0.1 && a < L && Math.abs(dx * fz - dz * fx) < 0.34) return true; }
    return false;
  }
  radio(from, c, fresh) {
    const cmd = from.cls === 'commander'; let sent = false;
    for (const o of this.bots) if (o !== from && o.alive && (cmd || from.rng() < 0.25 + this.D.coord * 0.7) && hyp(o.x - from.x, o.z - from.z) < 18) {
      const snap = { id: c.id, x: c.x, z: c.z, t: this.t }; sent = true;
      this.later.push({ t: this.t + (cmd ? 0.35 : 1.3 - this.D.coord * 0.7), f: () => o.alive && this.players.get(snap.id)?.alive && o.learn(snap.id, snap.x, snap.z, 0.35, 'radio', snap.t) });
    }
    if (fresh && sent && this.t - (this.radioT || -9) > 2) { this.radioT = this.t; this.emit({ e: 'radio', id: from.id, kind: 'contact' }); }
  }
  gunSound(P, o) {
    if (this.mode === 'infection' && P.infected) return;
    const ox = o[0], oz = o[2], id = P.id;
    for (const b of this.bots) if (b.alive) {
      const d = hyp(ox - b.x, oz - b.z); if (d > 16 || this.t - (b.heardT || -9) < 0.6) continue; b.heardT = this.t;
      const muffled = !this.world._los(b.x, 1.5, b.z, ox, o[1], oz), err = (0.35 + d * 0.1) * (muffled ? 1.8 : 1) * (1.4 - this.D.strat * 0.6), t0 = this.t;
      this.later.push({ t: this.t + 0.15 + this.D.react * 0.35, f: () => b.alive && P.alive && b.learn(id, ox, oz, err, 'sound', t0) });
    }
  }
  callProtect(who, c) {
    let n = 0; for (const o of this.bots) if (o !== who && o.alive && n < 1 && ['defender', 'commander', 'heavy', 'assault'].includes(o.cls) && hyp(o.x - who.x, o.z - who.z) < 6 && o.rng() < this.D.coord) {
      n++; o.learn(c.id, c.x, c.z, 0.3, 'radio', c.t); const k = o.contacts.get(c.id); if (k && o.goCover(k, false, who)) o.state = 'protect'; else o.order = { kind: 'suppress', until: this.t + 3 };
    }
  }
  bossPhase(b, ph) {
    this.emit({ e: 'boss', id: b.id, phase: ph }); for (const P of this.players.values()) for (const g of P.guns) g.reserve = Math.max(g.reserve, g.wp.reserve); const n = Math.min(this.maxAlive, 1 + this.difficulty);
    for (let i = 0; i < n; i++) this.spawnQ.push(this.rng.pick(ph === 2 ? ['assault', 'scout', 'defender'] : ['assault', 'hunter', 'marksman']));
  }
  botFire(b, x, y, z, sigma, dmg) {
    const cp = Math.cos(b.aimPitch), d0 = [-Math.sin(b.aimYaw) * cp, Math.sin(b.aimPitch), -Math.cos(b.aimYaw) * cp], wp = b.wp, o = [x, y, z]; this.stats.botShots++;
    let main = null; const agg = new Map(), pel = [];
    for (let i = 0; i < wp.pellets; i++) {
      const d = this.jitter(d0, (sigma + (wp.pellets > 1 ? 0.03 : 0)) * 1.4, b.rng), w = this.world.raycast(o, d, wp.range), max = w ? w.t : wp.range; let bt = null;
      for (const P of this.players.values()) { if (!this.targetable(P) || !this.hostile(b, P)) continue; const h = rayPerson(o, d, P.body, 0); if (h && h.t < max && (!bt || h.t < bt.t)) bt = { ...h, P }; }
      let t = bt ? bt.t : max;
      const O = this.obj; if (!bt && this.mode === 'defense' && O && O.hp > 0) { const q = rayCapsule(o, d, O.p[0], 0.2, O.p[1], O.p[0], 1.1, O.p[1], 0.3); if (q >= 0 && q < max) { t = q; this.hurtObj(dmg * 0.6); } }
      const s = { t, end: [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], d, hit: bt ? (bt.part === 'head' ? 'head' : 'body') : w && t === max ? 'world' : null, target: bt ? bt.P.id : null, n: !bt && w && t === max ? w.n : null, kind: !bt && w ? w.kind : undefined };
      pel.push(s); if (bt) { const e = agg.get(bt.P) || { dmg: 0, head: false }; e.dmg += dmg * (bt.part === 'head' ? 1.3 : 1); e.head = e.head || bt.part === 'head'; agg.set(bt.P, e); }
    }
    main = pel.find((s) => s.target) || pel[0]; const m = pel.length > 1 ? 0 : Math.min(0.55, main.t * 0.8) /* pellets share the true origin */, mo = [o[0] + main.d[0] * m, o[1] + main.d[1] * m, o[2] + main.d[2] * m];
    const ev = { e: 'shot', by: b.id, weapon: b.weapon, o: v3(mo), end: v3(main.end), hit: main.hit, target: main.target, n: main.n ? v3(main.n) : null, kind: main.kind };
    if (pel.length > 1) ev.pellets = pel.map((s) => ({ end: v3(s.end), hit: s.hit, n: s.n ? v3(s.n) : null, kind: s.kind, target: s.target }));
    this.emit(ev); if (agg.size) this.stats.botHits++;
    for (const [P, a] of agg) this.hurtPlayer(P, a.dmg, b.id, a.head, b.weapon, [b.x, y, b.z]);
  }
  hurtObj(d) { const O = this.obj; O.hp = Math.max(0, O.hp - d); if (O.hp <= 0) this.end('bots'); }

  // ------------------------------------------------------------------ spawning
  playerComp() { for (const P of this.players.values()) if (P.body && !P.left) { const c = this.world.compAt(P.body.x, P.body.z, 1.5); if (c) return c; } return this.world.mainComp; }
  pickSpawn(force = false) {
    const W = this.world, comp = this.playerComp(), ps = [...this.players.values()].filter((p) => p.body && p.conn && !p.left); let best = null, bs = -1e9;
    for (let i = 0; i < 70; i++) {
      const s = W.randomFree(this.rng, { comp, tries: 30 }); if (!s) continue; const [x, z] = s;
      if (this.bots.some((b) => b.alive && hyp(b.x - x, b.z - z) < 0.7)) continue;
      let v = this.rng() * 1.5, bad = false;
      for (const P of ps) {
        const B = P.body, d = hyp(B.x - x, B.z - z), dp = hyp(P.p[0] - x, P.p[2] - z); if (Math.min(d, dp) < 1.6) { bad = true; break; }
        const see = W._los(P.p[0], P.p[1], P.p[2], x, 1.5, z) || W._los(P.p[0], P.p[1], P.p[2], x, 0.6, z);
        if (see) { const a = Math.abs(wrap(yawTo(x - P.p[0], z - P.p[2]) - yawTo(B.fx, B.fz))); if (d < 2.2 && !force) { bad = true; break; } v += -12 + a * 2.2 + Math.min(d, 9) * 0.9; } else v += -Math.abs(d - 5) * 0.35;
      }
      if (!bad && v > bs) { bs = v; best = s; }
    }
    return best;
  }
  spawnBot(cls, x, z, yaw) { // also used directly by tests
    if (yaw === undefined) { let bd = -1; yaw = 0; for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832, h = this.world.raycast([x, 1.4, z], [-Math.sin(a), 0, -Math.cos(a)], 8), q = h ? h.t : 8; if (q > bd) { bd = q; yaw = a; } } }
    const b = new Bot(this, 'b' + ++this.botSerial, cls, x, z, wrap(yaw)); if (cls === 'boss' && this.mode !== 'boss') b.hp = b.maxHp = Math.round(b.maxHp * 0.5);
    this.bots.push(b); this.emit({ e: 'spawn', id: b.id, bot: true, cls }); return b;
  }
  aliveBots() { let n = 0; for (const b of this.bots) if (b.alive) n++; return n; }
  waveList(n) {
    const H = this.humanCount(), k = Math.round((1.5 + n * 0.9) * (1 + 0.45 * (H - 1)) * (0.85 + this.difficulty * 0.1)), pool = ['assault', 'scout'], L = [];
    if (n >= 2) pool.push('defender', 'assault'); if (n >= 3) pool.push('hunter', 'marksman'); if (n >= 4) pool.push('heavy', 'hunter');
    for (let i = 0; i < Math.min(24, Math.max(1, k)); i++) L.push(this.rng.pick(pool));
    if (n >= 4 && n % 2 === 0) L[Math.min(1, L.length - 1)] = 'commander'; if (n % 5 === 0) L.unshift('boss'); return L;
  }
  startWave() {
    this.wave++; this.emit({ e: 'wave', n: this.wave }); this.nextSpawn = this.t + 1; this.spawnTry = 0;
    if (this.wave > 1) for (const P of this.players.values()) if (!P.left) { if (!P.alive && this.mode === 'survival') this.revive(P); else if (P.alive) { P.hp = Math.min(P.maxHp, P.hp + 45); for (const g of P.guns) g.reserve = Math.max(g.reserve, g.wp.reserve); } }
    this.spawnQ.push(...this.waveList(this.wave + (this.mode === 'coop' ? 1 : 0)));
  }

  // ------------------------------------------------------------------ flow
  start() {
    if (this.phase !== 'lobby') return; this.phase = 'countdown'; this.countdown = this.free ? DUEL_COUNT : 3;
    const H = this.humanCount(); this.lives = this.mode === 'coop' || this.mode === 'defense' ? 2 * H + 1 : this.mode === 'boss' ? 2 * H + 1 : 0;
    if (this.mode === 'objective' || this.mode === 'defense') this.placeObjective();
  }
  placeObjective() {
    const W = this.world, c = this.playerComp(); let sx = 0, sz = 0, n = 0; for (let k = 0; k < W.comp.length; k += 3) if (W.comp[k] === c) { sx += W._cx(k); sz += W._cz(k); n++; }
    sx /= n || 1; sz /= n || 1; let best = [sx, sz], bs = -1e9; for (let k = 0; k < W.comp.length; k += 2) if (W.comp[k] === c) { const v = Math.min(W.dist[k], 0.9) * 2.5 - hyp(W._cx(k) - sx, W._cz(k) - sz); if (v > bs) { bs = v; best = [W._cx(k), W._cz(k)]; } }
    const hp = this.mode === 'defense' ? 800 + 300 * this.humanCount() : 0;
    this.obj = { p: [r3(best[0]), r3(best[1])], r: r3(Math.max(0.9, Math.min(2, Math.sqrt(W.cellArea(c)) * 0.22))), owner: this.mode === 'defense' ? 'players' : null, progress: this.mode === 'defense' ? 1 : 0, hp, maxHp: hp };
  }
  golive() {
    this.phase = 'live'; this.liveT = 0; const ps = [...this.players.values()].filter((p) => !p.left);
    if (this.pve && this.mode !== 'boss') this.startWave();
    if (this.mode === 'boss') { this.wave = 1; this.spawnQ.push('boss', 'assault'); this.nextSpawn = this.t + 0.5; }
    if (this.mode === 'infection') { if (ps.length >= 2) { const z = this.rng.pick(ps); z.infected = true; z.alive = false; z.respawnIn = HEADSTART; this.emit({ e: 'infect', id: z.id }); } this.streamN = ps.length >= 2 ? Math.min(2, this.maxAlive) : Math.min(3, this.maxAlive); }
    if (this.mode === 'objective') { const A = ps.some((p) => p.team === 'A'), B = ps.some((p) => p.team === 'B'); this.objPvp = A && B; if (!this.objPvp) for (const p of ps) p.team = 'A'; this.streamN = this.objPvp ? 0 : Math.min(this.maxAlive, 2 + ps.length); }
    if (this.mode === 'ffa' || this.mode === 'team') this.streamN = 0;
    if (this.free) { this.streamN = 0; for (const p of ps) p.shield = SPAWN_SHIELD; return; }
    this.streamN = Math.max(this.streamN || 0, Math.min(8, this.botFill && !this.pve ? this.botFill : 0));
  }
  step(dt) {
    dt = Math.min(0.25, Math.max(0, +dt || 0)); const n = Math.max(1, Math.ceil(dt / 0.034)); for (let i = 0; i < n; i++) this._step(dt / n);
  }
  _step(dt) {
    if (dt <= 0) return; this.wall += dt; const P$ = [...this.players.values()];
    for (const P of P$) {
      if (!P.conn && !P.left && this.wall - P.discW > RECONNECT) { P.left = true; if (this.phase === 'live') this.checkEmpty(); }
      if (!this.free && P.p && P.conn && !P.paused && this.wall - P.poseW > STALE) { P.paused = true; P.why = 'stale'; P.pausedAt = this.wall; }
    }
    if (this.phase === 'countdown') { this.t += dt; this.countdown -= dt; if (this.countdown <= 0) { this.countdown = 0; this.golive(); } return; }
    if (this.phase !== 'live') { if (this.phase === 'lobby' || this.phase === 'ended') this.t += dt; return; }
    const act = P$.filter((p) => !p.left); // when nobody can play (tracking lost / offline) time stands still
    this.frozen = act.length > 0 && act.every((p) => !p.conn || p.paused); if (this.frozen) return;
    this.t += dt; this.liveT += dt; this.stats.duration = this.liveT;
    for (const P of act) {
      if (P.paused && P.conn) { P.pauseLeft -= dt; if (P.pauseLeft <= 0) { if (P.why === 'stale') { P.conn = false; P.discW = this.wall; } else this.pause(P, false, 'budget'); } }
      if (P.shield > 0) P.shield = Math.max(0, P.shield - dt);
      if (!P.alive) { if (P.respawnIn > 0) { P.respawnIn -= dt; if (P.respawnIn <= 0) this.revive(P); } continue; }
      if (P.switchT > 0) P.switchT -= dt;
      if (P.reloadT > 0 && !P.paused) { P.reloadT -= dt; if (P.reloadT <= 0) { P.reloadT = 0; const g = P.guns[P.slot], k = Math.min(g.wp.mag - g.ammo, g.reserve); g.ammo += k; g.reserve -= k; } }
      if (P.armor < P.maxArmor && this.t - P.lastHurt > ARMOR_DELAY) P.armor = Math.min(P.maxArmor, P.armor + ARMOR_RATE * dt);
    }
    if (this.later.length) { const due = this.later.filter((x) => x.t <= this.t); if (due.length) { this.later = this.later.filter((x) => x.t > this.t); for (const x of due) x.f(); } }
    for (const b of this.bots) {
      if (!b.alive) continue; b.step(dt); if (this.phase !== 'live') return;
      b.hist.push({ t: this.t, x: b.x, z: b.z, yaw: b.yaw, crouch: b.crouch, lean: b.lean }); while (b.hist.length > 2 && b.hist[1].t < this.t - HISTORY - 0.05) b.hist.shift();
    }
    this.bots = this.bots.filter((b) => b.alive || this.t - b.diedT < 6);
    this.director(dt); if (this.phase === 'live') this.checkEnd();
  }
  director(dt) {
    if (this.spawnQ.length && this.t >= this.nextSpawn && this.aliveBots() < this.maxAlive) {
      const s = this.pickSpawn((this.spawnTry || 0) > 6);
      if (s) { this.spawnBot(this.spawnQ.shift(), s[0], s[1]); this.spawnTry = 0; this.nextSpawn = this.t + this.rng.range(0.8, 2.2); } else { this.spawnTry = (this.spawnTry || 0) + 1; this.nextSpawn = this.t + 0.5; }
    }
    if (this.pve && this.mode !== 'boss' && !this.spawnQ.length && !this.aliveBots()) {
      if (!this.waitWave) {
        this.waitWave = this.t + 5; this.stats.waves = this.wave; for (const P of this.players.values()) if (!P.left) { P.score += 50; this.xp(P, 40 + this.wave * 10, 'wave'); }
        const goal = this.mode === 'coop' ? 4 : this.scoreLimit; if (goal && this.wave >= goal) return this.end('players');
      } else if (this.t >= this.waitWave) { this.waitWave = 0; this.startWave(); }
    }
    if (this.streamN) { const n = this.aliveBots() + this.spawnQ.length; if (n < this.streamN) { if (!this.streamT) this.streamT = this.t + (this.liveT < 4 ? 0.3 : 4); else if (this.t >= this.streamT) { this.streamT = 0; this.spawnQ.push(this.rng.pick(this.mode === 'infection' ? ['hunter', 'scout', 'assault'] : ['assault', 'defender', 'scout', 'hunter', 'marksman'])); } } }
    if (this.mode === 'objective' && this.obj) this.stepObjective(dt);
  }
  stepObjective(dt) {
    const O = this.obj, inn = (x, z) => hyp(x - O.p[0], z - O.p[1]) <= O.r + 0.15; let a = 0, b = 0; const sideB = this.objPvp ? 'B' : 'bots', sideA = this.objPvp ? 'A' : 'players';
    for (const P of this.players.values()) if (P.alive && P.body && P.conn && !P.left && !P.paused && inn(P.body.x, P.body.z)) { if (this.objPvp && P.team === 'B') b++; else a++; P.objT = (P.objT || 0) + dt; if (P.objT > 5) { P.objT = 0; P.score += 20; this.xp(P, 20, 'objective'); } }
    for (const k of this.bots) if (k.alive && inn(k.x, k.z)) b++;
    O.contested = a > 0 && b > 0;
    if (a && !b || b && !a) {
      const s = a ? sideA : sideB, sp = dt / 4; // 4 s to capture
      if (O.owner === s) O.progress = Math.min(1, O.progress + sp); else if (O.owner && O.progress > 0) O.progress = Math.max(0, O.progress - sp); else { if (O.cap !== s) { O.cap = s; O.progress = 0; } O.owner = null; O.progress += sp; if (O.progress >= 1) { O.owner = s; O.progress = 1; O.cap = null; this.emit({ e: 'objective', owner: s }); } }
      if (O.owner && O.owner !== s && O.progress <= 0) { O.owner = null; this.emit({ e: 'objective', owner: null }); }
    }
    if (O.owner) this.scores[O.owner === sideA ? 'A' : 'B'] += dt;
  }
  checkEnd() {
    if (this.phase !== 'live') return; const ps = [...this.players.values()].filter((p) => !p.left), over = this.timeLimit > 0 && this.liveT >= this.timeLimit;
    if (this.pve) {
      const out = (p) => !p.alive && p.respawnIn === -1; // quem nunca entrou em RA ou sumiu há mais de 10 s não segura a partida
      if (ps.some(out) && ps.every((p) => out(p) || !p.body || (!p.conn && this.wall - p.discW > 10))) return this.end('bots');
      if (over) return this.end(this.mode === 'survival' || this.mode === 'defense' ? 'players' : 'bots'); return;
    }
    if (this.mode === 'ffa') { const s = ps.slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths); if (s.length && (over || (this.scoreLimit && s[0].kills >= this.scoreLimit))) this.end(s.length > 1 && s[0].kills === s[1].kills && s[0].deaths === s[1].deaths ? null : s[0].id); return; }
    if (this.mode === 'infection') { if (ps.length && ps.every((p) => p.infected)) this.end('infected'); else if (over) this.end('survivors'); return; }
    const { A, B } = this.scores, na = this.mode === 'objective' && !this.objPvp ? ['players', 'bots'] : ['A', 'B'];
    if (over || (this.scoreLimit && Math.max(A, B) >= this.scoreLimit)) this.end(Math.abs(A - B) < 1e-6 ? null : A > B ? na[0] : na[1]);
  }
  end(winner) {
    if (this.phase === 'ended') return; this.phase = 'ended'; this.winner = winner; for (const b of this.bots) { b.vx = b.vz = 0; b.burst = 0; }
    for (const P of this.players.values()) { this.xp(P, 50, 'participation'); if (this.won(P)) this.xp(P, 250, 'win'); }
    this.emit({ e: 'end', winner });
  }
  won(P) { const w = this.winner; return w === P.id || w === 'players' || (w !== null && w === P.team) || (w === 'survivors' && !P.infected) || (w === 'infected' && P.infected); }
  result() {
    const players = [...this.players.values()].map((P) => ({ id: P.id, name: P.name, team: P.team, kills: P.kills, deaths: P.deaths, assists: P.assists, score: P.score, headshots: P.heads, shots: P.shots, hits: P.hits, accuracy: P.shots ? r3(P.hits / P.shots) : 0, infected: P.infected, won: this.phase === 'ended' && this.won(P), xp: P.xp, breakdown: [...P.bd.values()].map((b) => ({ ...b })) }));
    players.sort((a, b) => b.score - a.score || b.kills - a.kills); return { winner: this.winner, mode: this.mode, wave: this.wave, scores: { A: Math.floor(this.scores.A), B: Math.floor(this.scores.B) }, players, stats: { ...this.stats, duration: r3(this.stats.duration) } };
  }
  snapshot() {
    const players = [];
    for (const P of this.players.values()) {
      if (P.left) continue; const g = P.guns[P.slot];
      players.push({ id: P.id, name: P.name, team: P.team, p: P.p ? v3(P.p) : null, pt: r3(P.poseAt || 0), q: P.q.map(r3), hp: Math.ceil(P.hp), maxHp: P.maxHp, armor: Math.ceil(P.armor), maxArmor: P.maxArmor, alive: P.alive, weapon: g.id, slot: P.slot, ammo: g.ammo, reserve: g.reserve, reload: P.reloadT > 0 ? r3(Math.max(0.01, 1 - P.reloadT / P.reloadDur)) : 0,
        kills: P.kills, deaths: P.deaths, assists: P.assists, score: P.score, infected: P.infected, conn: P.conn, paused: P.paused, why: P.paused ? P.why : undefined, respawnIn: P.alive ? 0 : P.respawnIn === -1 ? -1 : r3(P.respawnIn), shield: r3(P.shield) });
    }
    const O = this.obj;
    return { t: r3(this.t), phase: this.phase, countdown: r3(this.countdown), timeLeft: this.timeLimit > 0 ? r3(Math.max(0, this.timeLimit - this.liveT)) : null, mode: this.mode, wave: this.wave, frozen: this.frozen, lives: this.lives, remaining: this.spawnQ.length + this.aliveBots(), nextWaveIn: this.waitWave ? r3(Math.max(0, this.waitWave - this.t)) : 0,
      scores: { A: Math.floor(this.scores.A), B: Math.floor(this.scores.B) }, players, bots: this.bots.map((b) => b.snap()), objective: O ? { p: O.p, r: O.r, owner: O.owner, progress: r3(O.progress), hp: Math.ceil(O.hp), maxHp: O.maxHp, contested: !!O.contested } : null };
  }
}
