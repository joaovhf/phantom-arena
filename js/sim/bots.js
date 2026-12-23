// Tactical bots. A bot only ever acts on its own `contacts` memory, which is written exclusively by
// sight (view cone + line of sight), sound (positional error), being hit, and radio from team mates.
import { makeRng } from './rng.js';
import { NAV_RADIUS, BODY_RADIUS } from './world.js';
import { WEAPONS } from './weapons.js';

export const DIFFICULTY = [
  // react s, sigma aim error rad, dmg multiplier, speed, half fov deg, cover use, coordination, attack tokens, pause between bursts, strategy, memory s, turn rad/s
  { name: 'Recruta', react: 1.15, sigma: 0.075, dmg: 0.48, speed: 0.85, fov: 50, cover: 0.35, coord: 0.15, tokens: 1, pause: 1.7, strat: 0.1, mem: 6, turn: 2.4, hp: 0.8 },
  { name: 'Soldado', react: 0.85, sigma: 0.06, dmg: 0.56, speed: 0.93, fov: 55, cover: 0.55, coord: 0.35, tokens: 1, pause: 1.35, strat: 0.3, mem: 9, turn: 3.0, hp: 0.9 },
  { name: 'Veterano', react: 0.6, sigma: 0.048, dmg: 0.62, speed: 1, fov: 60, cover: 0.75, coord: 0.55, tokens: 2, pause: 1.0, strat: 0.5, mem: 13, turn: 3.6, hp: 1 },
  { name: 'Elite', react: 0.42, sigma: 0.037, dmg: 0.62, speed: 1.06, fov: 65, cover: 0.88, coord: 0.75, tokens: 3, pause: 0.85, strat: 0.75, mem: 18, turn: 4.4, hp: 1.1 },
  { name: 'Fantasma', react: 0.28, sigma: 0.028, dmg: 0.64, speed: 1.12, fov: 70, cover: 0.95, coord: 0.95, tokens: 4, pause: 0.65, strat: 0.95, mem: 25, turn: 5.2, hp: 1.2 },
];
export const CLASSES = {
  // range [min,pref,max] m; agg aggression; cov cover affinity; flank; burst [n0,n1]
  scout: { hp: 80, weapon: 'smg', speed: 1.18, range: [1.6, 3, 7], agg: 0.65, cov: 0.7, flank: 0.9, burst: [3, 6], acc: 1.1 },
  assault: { hp: 100, weapon: 'assault', speed: 1, range: [1.8, 4, 10], agg: 0.6, cov: 1, flank: 0.5, burst: [3, 5], acc: 1 },
  defender: { hp: 130, weapon: 'carbine', speed: 0.92, range: [2, 5, 12], agg: 0.35, cov: 1.25, flank: 0.1, burst: [2, 3], acc: 0.95 },
  marksman: { hp: 90, weapon: 'sniper', speed: 0.92, range: [3, 9, 25], agg: 0.2, cov: 1.2, flank: 0.15, burst: [1, 1], acc: 0.6 },
  hunter: { hp: 110, weapon: 'shotgun', speed: 1.1, range: [1.5, 2.4, 5], agg: 0.85, cov: 0.6, flank: 0.85, burst: [1, 1], acc: 1 },
  heavy: { hp: 220, weapon: 'lmg', speed: 0.8, range: [2, 5, 12], agg: 0.75, cov: 0.35, flank: 0.05, burst: [6, 11], acc: 1.25 },
  commander: { hp: 140, weapon: 'carbine', speed: 0.96, range: [2.5, 6, 12], agg: 0.3, cov: 1.2, flank: 0.1, burst: [2, 4], acc: 0.9 },
  boss: { hp: 2200, weapon: 'lmg', speed: 0.78, range: [2, 4, 12], agg: 0.95, cov: 0.1, flank: 0.05, burst: [8, 14], acc: 1.2 },
};
// per-bullet damage used by bots before difficulty scaling (kept apart from player weapon damage so TTK stays fair)
const BOT_DMG = { smg: 13, assault: 16, carbine: 21, sniper: 60, shotgun: 7, lmg: 15, pistol: 16 };
export const WALK = 1.1, RUN = 2.2, MAX_SPEED = RUN * 1.18 * 1.12 * 1.02;
const TAU = Math.PI * 2;
export const wrap = (a) => { a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const approach = (v, t, d) => (v < t ? Math.min(t, v + d) : Math.max(t, v - d));
const hyp = Math.hypot;
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

export class Bot {
  constructor(M, id, cls, x, z, yaw = 0) {
    this.M = M; this.id = id; this.cls = cls; this.C = CLASSES[cls]; this.D = M.D;
    this.rng = makeRng(M.seed * 7919 + id.split('').reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
    this.scale = cls === 'boss' ? 1.12 : 1;
    this.x = x; this.z = z; this.vx = 0; this.vz = 0; this.yaw = this.aimYaw = yaw; this.yawV = 0; this.aimPitch = 0;
    this.crouch = 0; this.lean = 0; this.wantCrouch = 0; this.wantLean = 0;
    this.maxHp = this.hp = Math.round(this.C.hp * this.D.hp + (cls === 'boss' ? 1400 * (M.humanCount() - 1) : 0));
    this.alive = true; this.weapon = this.C.weapon; this.wp = WEAPONS[this.weapon];
    this.ammo = this.wp.mag; this.reloadT = 0;
    this.state = 'patrol'; this.act = null; this.path = null; this.pi = 0; this.speedMode = 'walk';
    this.contacts = new Map(); this.aware = new Map();
    this.lookYaw = yaw; this.lookT = 0; this.aimErr = [0, 0]; this.aimErrV = [0, 0];
    this.burst = 0; this.nextShot = 0; this.nextBurst = M.t + 0.5; this.visT = 0; this.lastSeenAny = -99;
    this.lastHurt = -99; this.hurtAt = null; this.dmgWindow = 0; this.coverHurt = 0; this.lastCover = null;
    this.strafeT = 0; this.stuckT = 0; this.sx = x; this.sz = z; this.stuckClock = 0; this.ghost = 0; this.replanT = 0;
    this.phase = 1; this.phaseT = M.t + 6; this.pattern = null; this.orderT = M.t + 2; this.order = null; this.stunT = 0;
    this.n = 0; this.off = M.botSerial % 6; this.anchor = [x, z]; this.hist = [];
  }
  get speedMax() { return RUN * this.C.speed * this.D.speed; }
  eyeY(cr = this.crouch) { return (1.6 - 0.5 * cr) * this.scale; }
  eyeX() { return this.x + Math.cos(this.yaw) * this.lean * 0.28; }
  eyeZ() { return this.z - Math.sin(this.yaw) * this.lean * 0.28; }

  // ------------------------------------------------------------------ perception
  perceive(dt) {
    const M = this.M, W = M.world, ex = this.eyeX(), ez = this.eyeZ(), ey = this.eyeY();
    let any = false;
    for (const P of M.players.values()) {
      if (!M.hostile(this, P)) { this.contacts.delete(P.id); this.aware.delete(P.id); continue; }
      const c = this.contacts.get(P.id);
      if (!M.targetable(P)) { if (c) c.visible = false; this.aware.set(P.id, 0); if (!P.alive) this.contacts.delete(P.id); continue; }
      const B = P.body, dx = B.hx - ex, dz = B.hz - ez, d = hyp(dx, dz);
      const off = Math.abs(wrap(yawTo(dx, dz) - this.aimYaw)) * 57.3, half = this.D.fov;
      let vis = 0, bestY = 0;
      if (d < 0.8 || off < half + (c && c.visible ? 25 : 12)) {
        if (W._los(ex, ey, ez, B.hx, B.hy, B.hz)) { vis++; bestY = B.hy - 0.05; }
        const cy = B.hy - 0.42;
        if (W._los(ex, ey, ez, B.x, cy, B.z)) { vis++; bestY = cy; }
        if (W._los(ex, ey, ez, B.x, B.hy * 0.5, B.z)) { vis++; if (!bestY) bestY = B.hy * 0.5; }
      }
      let a = this.aware.get(P.id) || 0;
      if (vis) {
        const recent = c && M.t - c.t < 2.5 ? 2.2 : c ? 1.4 : 1;
        const angF = off < half * 0.5 ? 1 : off < half ? 0.7 : 0.4, distF = clamp(1.25 - d / 24, 0.45, 1.2);
        a += (dt / (this.D.react * (this.cls === 'scout' || this.cls === 'marksman' ? 0.85 : 1) * (M.t < this.stunT ? 1.7 : 1))) * recent * angF * distF * (0.5 + vis / 6);
        if (a >= 1) {
          a = 1; any = true;
          const k = c || {}; const el = Math.max(dt, M.t - (k.vt ?? -9));
          const nvx = el < 0.5 ? (B.x - k.x) / el : 0, nvz = el < 0.5 ? (B.z - k.z) / el : 0;
          const fresh = !c || M.t - c.t > 3;
          this.contacts.set(P.id, { id: P.id, x: B.x, z: B.z, y: bestY, hx: B.hx, hz: B.hz, ey: B.hy, t: M.t, vt: M.t, visible: true, since: c && c.visible ? c.since : M.t, vx: (k.vx || 0) * 0.6 + nvx * 0.4, vz: (k.vz || 0) * 0.6 + nvz * 0.4, err: 0, src: 'sight', radioT: k.radioT || 0 });
          if (fresh || M.t - (k.radioT || 0) > 2) { this.contacts.get(P.id).radioT = M.t; M.radio(this, this.contacts.get(P.id), fresh); }
        }
      } else a = Math.max(0, a - dt * 0.8);
      if (!vis && c) c.visible = false;
      this.aware.set(P.id, a);
    }
    if (any) this.lastSeenAny = M.t;
    for (const [id, c] of this.contacts) if (M.t - c.t > this.D.mem * (this.cls === 'hunter' ? 1.8 : 1)) this.contacts.delete(id);
    // mark swept areas
    if (this.n % 6 === this.off) for (const s of W.sweep) {
      const dx = s.x - ex, dz = s.z - ez, d = hyp(dx, dz);
      if (d < 0.7 || (d < 7 && Math.abs(wrap(yawTo(dx, dz) - this.aimYaw)) < 0.8 && W._los(ex, ey, ez, s.x, 1.1, s.z))) M.swept.set(s, M.t);
    }
  }
  learn(id, x, z, err, src, t = this.M.t) { // non-visual information
    const c = this.contacts.get(id);
    if (c && (c.visible || (c.t > t - 1.2 && c.err <= err))) return;
    const a = this.rng() * TAU, r = err * Math.sqrt(this.rng());
    const nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
    this.contacts.set(id, { id, x: nx, z: nz, hx: nx, hz: nz, y: 1.2, ey: 1.55, t, vt: -9, visible: false, since: t, vx: 0, vz: 0, err, src, radioT: c ? c.radioT : 0 });
    if (this.act && ['patrol', 'defend', 'search'].includes(this.act.type)) this.act = null;
  }
  best() {
    let b = null, bs = -1e9;
    for (const c of this.contacts.values()) {
      const s = (c.visible ? 10 : 0) - (this.M.t - c.t) - hyp(c.x - this.x, c.z - this.z) * 0.25 - c.err;
      if (s > bs) { bs = s; b = c; }
    }
    return b;
  }

  // ------------------------------------------------------------------ decisions
  think() {
    const M = this.M, t = M.t, c = this.best(), hpF = this.hp / this.maxHp, r = this.rng;
    this.c = c;
    if (this.cls === 'boss') this.bossThink(c);
    if (this.cls === 'commander' && c && t > this.orderT) this.command(c);
    const A = this.act;
    if (A && this.runAct(A, c, hpF)) return;
    this.act = null; this.wantLean = 0;
    // ---- choose a new action
    if (!c) {
      this.wantCrouch = 0;
      if (M.mode === 'defense' && M.obj && M.obj.hp > 0) { if (this.goAttackObjective()) return; }
      if (M.mode === 'objective' && M.obj && this.off % 3 !== 2 && this.goHoldObjective()) return;
      return this.goPatrol();
    }
    const age = t - c.t, d = hyp(c.x - this.x, c.z - this.z), hurt = t - this.lastHurt < 1.6, order = this.order && t < this.order.until ? this.order.kind : null;
    const needReload = this.ammo <= 0 || this.reloadT > 0;
    if (hpF < 0.35 && this.cls !== 'boss' && this.cls !== 'heavy' && !this.retreated && r() < 0.45 + this.D.strat * 0.5) {
      this.retreated = true;
      if (this.goCover(c, true)) { M.callProtect(this, c); return; }
    }
    if (order === 'flank' && !this.order.used) { this.order.used = true; if (this.goFlank(c)) return; }
    if (order === 'suppress' && !this.order.used && !c.visible && age < 6) { this.order.used = true; if (this.goSuppress(c)) return; }
    const coverU = this.D.cover * this.C.cov * (hurt ? 1.25 : 0.85) + (needReload ? 0.5 : 0) + (c.visible ? 0 : -0.15);
    if (c.visible) {
      const mates = M.engaging(c.id, this);
      if (mates > 0 && r() < this.C.flank * this.D.strat * 0.55 && this.goFlank(c)) return;
      if (r() < coverU && this.goCover(c, false)) return;
      return this.goEngage(c, d);
    }
    // target lost
    if (c.src === 'sight' && age < 2.2 && r() < 0.3 + this.C.agg * 0.5 && this.goSuppress(c)) return;
    if (hurt && r() < coverU && this.goCover(c, false)) return;
    if ((this.cls === 'marksman' || this.cls === 'defender') && age < 9 && r() < 0.8 && this.goOverwatch(c)) return;
    if (r() < this.C.flank * this.D.strat * 0.8 && age < 8 && this.goFlank(c)) return;
    if (!c.searched) return this.goInvestigate(c);
    return this.goSearch(c);
  }

  setPath(x, z, mode = 'walk', opts = null) {
    const p = this.M.world.findPath([this.x, this.z], [x, z], NAV_RADIUS, opts);
    if (!p) return false;
    this.path = p; this.pi = 1; this.speedMode = mode; this.dest = [x, z]; this.stuckT = 0; return true;
  }
  stop() { this.path = null; }
  get arrived() { return !this.path; }

  goPatrol() {
    const M = this.M, W = M.world, comp = W.compAt(this.x, this.z);
    let best = null, bs = -1e9;
    const guard = this.cls === 'defender' && this.rng() < 0.6;
    for (const s of W.sweep) {
      if (s.comp !== comp) continue;
      const age = Math.min(60, M.t - (M.swept.get(s) ?? -60)), d = hyp(s.x - this.x, s.z - this.z);
      let v = age * 0.5 - Math.abs(d - 3) * 0.7 + this.rng() * 6;
      if (guard) v -= hyp(s.x - this.anchor[0], s.z - this.anchor[1]) * 5;
      for (const o of M.bots) if (o !== this && o.alive && o.dest && o.path && hyp(o.dest[0] - s.x, o.dest[1] - s.z) < 1.8) v -= 12;
      if (d > 0.6 && v > bs) { bs = v; best = s; }
    }
    this.state = this.cls === 'hunter' ? 'hunt' : guard ? 'defend' : 'patrol';
    if (best) this.setPath(best.x, best.z, 'walk');
    this.act = { type: 'patrol', until: M.t + 14, wait: this.rng.range(0.5, 2.2) * (this.cls === 'defender' ? 2 : 1) };
  }
  goInvestigate(c) {
    c.searched = true;
    this.state = this.cls === 'hunter' ? 'hunt' : 'investigate'; this.wantCrouch = 0;
    const k = this.M.world.nearestCell(c.x, c.z, NAV_RADIUS, 1.5, this.M.world.compAt(this.x, this.z));
    if (k < 0 || !this.setPath(this.M.world._cx(k), this.M.world._cz(k), this.cls === 'hunter' || this.cls === 'scout' ? 'run' : 'walk')) { return this.goPatrol(); }
    this.act = { type: 'investigate', until: this.M.t + 12, cid: c.id, ct: c.t, wait: 0.7 };
  }
  goSearch(c) {
    const W = this.M.world, comp = W.compAt(this.x, this.z);
    c.sn = (c.sn || 0) + 1;
    let best = null, bs = -1e9;
    if (c.sn <= 4) for (const s of W.sweep) {
      if (s.comp !== comp || hyp(s.x - this.x, s.z - this.z) < 0.5) continue;
      const seen = this.M.swept.get(s) ?? -60; if (seen > c.t + 0.5) continue;
      const v = -hyp(s.x - c.x, s.z - c.z) - hyp(s.x - this.x, s.z - this.z) * 0.4 + this.rng(); if (v > bs) { bs = v; best = s; }
    }
    if (!best || !this.setPath(best.x, best.z, 'walk')) { this.contacts.delete(c.id); return this.goPatrol(); }
    this.state = this.cls === 'hunter' ? 'hunt' : 'search';
    this.act = { type: 'search', until: this.M.t + 9, cid: c.id, ct: c.t, wait: this.rng.range(0.3, 0.9) };
  }
  goEngage(c, d) {
    this.state = 'engage'; this.act = { type: 'engage', until: this.M.t + this.rng.range(2.2, 4.5), cid: c.id };
    this.wantCrouch = this.rng() < 0.18 + (d > 4 ? 0.15 : 0) && this.M.world._los(this.x, this.eyeY(1), this.z, c.x, c.y, c.z) ? 1 : 0;
    this.strafeT = this.M.t + this.rng.range(0.3, 1.2);
    this.stop();
  }
  goSuppress(c) {
    const W = this.M.world;
    if (c.err > 1.3 || !W._los(this.eyeX(), this.eyeY(), this.eyeZ(), c.x, 1.25, c.z) || this.ammo < 3) return false;
    this.state = 'suppress'; this.stop(); this.act = { type: 'suppress', until: this.M.t + this.rng.range(1.2, 2.4), cid: c.id }; return true;
  }
  goOverwatch(c) {
    this.stop(); this.state = 'hold'; this.wantCrouch = this.rng() < 0.6 && this.M.world._los(this.x, this.eyeY(1), this.z, c.x, 1.3, c.z) ? 1 : 0;
    this.act = { type: 'hold', until: this.M.t + this.rng.range(2.5, 5), cid: c.id }; return true;
  }
  goFlank(c) {
    const W = this.M.world, comp = W.compAt(this.x, this.z), base = Math.atan2(this.x - c.x, this.z - c.z), dd = hyp(this.x - c.x, this.z - c.z);
    const opts = [];
    for (const s of W.sweep) {
      if (s.comp !== comp) continue;
      const d = hyp(s.x - c.x, s.z - c.z); if (d < 1.7 || d > Math.max(6, this.C.range[2])) continue;
      const da = Math.abs(wrap(Math.atan2(s.x - c.x, s.z - c.z) - base)); if (da < 0.8) continue;
      if (!W._los(s.x, 1.5, s.z, c.x, 1.3, c.z)) continue;
      opts.push([da * 1.5 - Math.abs(d - this.C.range[1]) * 0.3 - hyp(s.x - this.x, s.z - this.z) * 0.25 + this.rng() * 0.8, s]);
    }
    opts.sort((p, q) => q[0] - p[0]);
    const mx = (this.x + c.x) / 2, mz = (this.z + c.z) / 2, avoid = [{ x: mx, z: mz, r: clamp(dd * 0.28, 0.6, 2), cost: 5 }, { x: c.x, z: c.z, r: 1.5, cost: 9 }];
    for (const [, s] of opts.slice(0, 2)) {
      if (!this.setPath(s.x, s.z, 'run', { avoid })) continue;
      if (W.pathLength(this.path) > 18) continue;
      this.state = 'flank'; this.wantCrouch = 0; this.act = { type: 'flank', until: this.M.t + 10, start: this.M.t, cid: c.id }; return true;
    }
    this.stop(); return false;
  }

  // Cover protecting from the believed threat eye. retreat: any fully safe spot further away.
  goCover(c, retreat, near = null) {
    const W = this.M.world, comp = W.compAt(this.x, this.z), t = this.M.t, ey = c.ey || 1.55, tx = c.hx, tz = c.hz, list = [];
    const [rmin, rpref] = this.C.range;
    for (const s of W.coverSpots) {
      if (s.comp !== comp) continue;
      const d = hyp(s.x - this.x, s.z - this.z), dt = hyp(s.x - tx, s.z - tz);
      if (d > 7 || dt < Math.max(1.5, rmin * 0.9)) continue;
      if (this.lastCover && t < this.lastCover.t && hyp(s.x - this.lastCover.x, s.z - this.lastCover.z) < 0.8) continue;
      let v = -d * 1.1 - Math.abs(dt - rpref) * (retreat ? 0 : 0.3) + (retreat ? dt * 0.5 : 0) + this.rng() * 0.4;
      if (near) v -= hyp(s.x - near.x, s.z - near.z);
      if (this.M.bots.some((o) => o !== this && o.alive && ((o.act && o.act.spot && hyp(o.act.spot.x - s.x, o.act.spot.z - s.z) < 0.7) || hyp(o.x - s.x, o.z - s.z) < 0.55))) continue;
      list.push([v, s]);
    }
    list.sort((p, q) => q[0] - p[0]);
    let best = null, bs = -1e9, n = 0;
    for (const [v, s] of list) {
      if (n >= 26 || (best && v < bs - 1.5)) break; n++;
      const pr = W.protection(s.x, s.z, tx, ey, tz); if (!pr || (retreat && pr < 1)) continue;
      const peek = retreat ? null : this.findPeek(s, pr, tx, ey, tz);
      if (!retreat && !peek) continue;
      const sc = v + (pr === 2 ? 0.6 : pr < 1 ? -1.6 : 0) + (peek ? 0.4 : 0); if (sc > bs) { bs = sc; best = { s, pr, peek }; }
    }
    if (!best || !this.setPath(best.s.x, best.s.z, 'run', { avoid: [{ x: tx, z: tz, r: 1.4, cost: 9 }] })) return false;
    this.act = { type: 'cover', phase: 'move', spot: { x: best.s.x, z: best.s.z }, pr: best.pr, peek: best.peek, retreat, until: t + 7, cid: c.id, peeks: 0, max: 2 + this.rng.int(3), tx, tz };
    this.state = retreat ? 'retreat' : 'cover'; this.wantCrouch = 0; this.wantLean = 0; this.coverHurt = 0;
    return true;
  }
  findPeek(s, pr, tx, ey, tz) {
    const W = this.M.world, sees = (x, z, h) => W._los(x, h, z, tx, ey - 0.05, tz) || W._los(x, h, z, tx, ey - 0.42, tz);
    if (pr < 2 && sees(s.x, s.z, this.eyeY(0))) return { kind: 'stand' };
    const dx = tx - s.x, dz = tz - s.z, l = hyp(dx, dz) || 1, rx = -dz / l, rz = dx / l; // bot's right when facing the threat
    for (const sd of [1, -1]) if (W.clearance(s.x + rx * 0.28 * sd, s.z + rz * 0.28 * sd, 0.2) > 0.1 && sees(s.x + rx * 0.28 * sd, s.z + rz * 0.28 * sd, this.eyeY(0))) return { kind: 'lean', side: sd };
    for (const q of [0.35, 0.6, 0.9]) for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU, x = s.x + Math.cos(a) * q, z = s.z + Math.sin(a) * q;
      if (!W.isFree(x, z) || !sees(x, z, this.eyeY(0)) || !W.segClear(s.x, s.z, x, z, NAV_RADIUS - 0.01) || hyp(x - tx, z - tz) < 1.4) continue;
      return { kind: 'step', x, z };
    }
    return null;
  }

  runCover(A, c, hpF) {
    const t = this.M.t, W = this.M.world;
    if (A.phase === 'move') {
      if (!this.arrived) return t < A.until;
      if (hyp(this.x - A.spot.x, this.z - A.spot.z) > 0.35) return false;
      A.phase = 'hide'; A.t = t + this.rng.range(0.5, 1.3) * (A.retreat ? 3 : 1) * (1.4 - this.D.strat * 0.5);
    }
    if (c && (c.visible || c.err < 0.8) && t > (A.chk || 0) && A.phase === 'hide') { // threat moved: still protected?
      A.chk = t + 0.4;
      const pr = W.protection(A.spot.x, A.spot.z, c.hx, c.ey, c.hz);
      if (!pr) { this.lastCover = { ...A.spot, t: t + 3 }; return false; }
      A.pr = pr; if (hyp(c.hx - A.tx, c.hz - A.tz) > 0.5 && !A.retreat) { A.peek = this.findPeek(A.spot, pr, c.hx, c.ey, c.hz); A.tx = c.hx; A.tz = c.hz; if (!A.peek) return false; }
    }
    if (A.phase === 'hide') {
      this.state = A.retreat ? 'retreat' : 'hide'; this.wantLean = 0; this.wantCrouch = A.pr < 2 ? 1 : A.retreat ? 0.8 : 0;
      if (this.arrived && hyp(this.x - A.spot.x, this.z - A.spot.z) > 0.12) this.setPath(A.spot.x, A.spot.z, 'walk');
      if (this.coverHurt > 0) { this.lastCover = { ...A.spot, t: t + 6 }; this.coverHurt = 0; return false; } // compromised
      if (this.ammo < this.wp.mag * 0.35 && !this.reloadT) this.reload();
      if (t < A.t || this.reloadT > 0) return true;
      if (A.retreat || !c || A.peeks >= A.max || (t - c.t > 5 && A.peeks > 1)) { this.lastCover = { ...A.spot, t: t + 5 }; return false; }
      A.phase = 'peek'; A.peeks++; A.t = t + this.rng.range(1.8, 3) + (this.weapon === 'sniper' ? 1 : 0); A.shots = 0; A.b0 = this.bursts || 0;
      if (A.peek.kind === 'step') this.setPath(A.peek.x, A.peek.z, 'walk');
      this.nextBurst = Math.max(this.nextBurst, t + 0.35);
    }
    if (A.phase === 'peek') {
      this.state = 'peek'; this.wantCrouch = 0; this.wantLean = A.peek.kind === 'lean' ? A.peek.side : 0;
      const done = (this.bursts || 0) - A.b0 >= (this.C.agg > 0.5 ? 2 : 1) && this.burst <= 0;
      if (t > A.t || done || (this.coverHurt > 0 && this.burst <= 0) || this.reloadT > 0) {
        if (this.coverHurt > 0 && A.peeks > 0 && this.rng() < 0.5 + this.D.strat * 0.4) A.max = A.peeks; // relocate after being hit here
        this.coverHurt = 0; A.phase = 'hide'; A.t = t + this.rng.range(0.7, 1.9) * this.D.pause; this.wantLean = 0;
        if (A.peek.kind === 'step') this.setPath(A.spot.x, A.spot.z, 'walk');
      }
    }
    return true;
  }

  runAct(A, c, hpF) {
    const t = this.M.t, W = this.M.world;
    if (A.type === 'cover') return this.runCover(A, c, hpF);
    if (t > A.until) return false;
    const seen = c && c.visible;
    switch (A.type) {
      case 'patrol': case 'investigate': case 'search': case 'defend':
        if (c && (seen || (A.ct !== undefined ? c.t > A.ct + 0.6 : true))) return false;
        if (!c && A.type !== 'patrol' && A.type !== 'defend') return false;
        if (this.arrived) { if (!A.w) A.w = t + A.wait; return t < A.w; }
        return true;
      case 'hold': return !seen && !!c;
      case 'suppress': return !seen && !!c && this.ammo > 0;
      case 'flank':
        if (!c) return false;
        if (seen && t - A.start > 0.8 && (t - c.since > 0.5 || hyp(c.x - this.x, c.z - this.z) < 2.5)) return this.rng() < 0.5 * this.D.strat && !this.arrived;
        return !this.arrived;
      case 'attack': if (c) return false; return true;
      case 'charge': return true;
      case 'engage': {
        if (!c || !seen) return false;
        const d = hyp(c.x - this.x, c.z - this.z), [mn, , mx] = this.C.range;
        if (t - this.lastHurt < 0.4 && this.rng() < 0.12 + 0.3 * this.D.cover * this.C.cov && t > (A.cvT || 0)) { A.cvT = t + 1; if (this.goCover(c, false)) return true; }
        if (this.reloadT > 0 && !A.rl) { A.rl = true; if (this.rng() < this.D.cover && this.goCover(c, false)) return true; }
        if (this.arrived && (d < mn || t > this.strafeT)) this.strafe(c, d, mn, mx);
        return true;
      }
    }
    return false;
  }
  strafe(c, d, mn, mx) { // small calm repositioning steps while keeping sight
    const W = this.M.world, t = this.M.t; this.strafeT = t + this.rng.range(1.2, 2.8);
    const ux = (this.x - c.x) / (d || 1), uz = (this.z - c.z) / (d || 1), pref = this.C.range[1];
    let best = null, bs = -1e9;
    for (let i = 0; i < 9; i++) {
      const a = this.rng() * TAU, q = this.rng.range(0.4, 1.1), x = this.x + Math.cos(a) * q, z = this.z + Math.sin(a) * q;
      if (!W.isFree(x, z) || !W.segClear(this.x, this.z, x, z, BODY_RADIUS - 0.005)) continue;
      const nd = hyp(x - c.x, z - c.z); if (nd < 1.35 && nd < d) continue;
      if (!W._los(x, this.eyeY(this.wantCrouch), z, c.x, c.y, c.z)) continue;
      const rad = Math.abs((x - this.x) * ux + (z - this.z) * uz) / q;
      const v = -Math.abs(clamp(nd, 0, 99) - pref) * (d < mn || d > mx ? 3 : 0.35) - rad * 0.4 + this.rng() * 0.5 - this.M.crowd(this, x, z);
      if (v > bs) { bs = v; best = [x, z]; }
    }
    if (best) { this.path = [[this.x, this.z], best]; this.pi = 1; this.dest = best; this.speedMode = 'strafe'; }
    else if (d > mx) this.setPath(c.x, c.z, 'walk');
  }

  // ---- roles
  command(c) {
    const M = this.M; this.orderT = M.t + 4.5; let flank = false;
    for (const o of M.bots) if (o !== this && o.alive && hyp(o.x - this.x, o.z - this.z) < 14) {
      o.learn(c.id, c.x, c.z, 0.35 + c.err, 'radio', c.t);
      const k = !flank && o.C.flank > 0.3 ? 'flank' : 'suppress'; if (k === 'flank') flank = true;
      if (this.rng() < 0.4 + this.D.coord * 0.6) { o.order = { kind: k, until: M.t + 4 }; if (o.act && !['cover', 'flank'].includes(o.act.type)) o.act = null; }
    }
  }
  bossThink(c) {
    const M = this.M, f = this.hp / this.maxHp, ph = f > 0.66 ? 1 : f > 0.33 ? 2 : 3;
    if (ph !== this.phase) { this.phase = ph; M.bossPhase(this, ph); this.phaseT = M.t + 1.5; if (c) { this.act = null; if (ph === 2) this.goCover(c, false); } }
    if (c && c.visible && M.t > this.phaseT && !(this.act && this.act.type === 'cover')) { // telegraphed barrage: people have time to step behind cover
      this.phaseT = M.t + (ph === 3 ? 7 : ph === 2 ? 9 : 11);
      this.stop(); this.state = 'charge'; this.barrage = { from: M.t + 1.3, to: M.t + 1.3 + (ph === 3 ? 3.2 : 2.2) };
      this.act = { type: 'charge', until: this.barrage.to }; this.burst = 0;
    }
  }
  goAttackObjective() {
    const M = this.M, W = M.world, o = M.obj, d = hyp(this.x - o.p[0], this.z - o.p[1]);
    const sees = (x, z) => W._los(x, 1.45, z, o.p[0], 0.9, o.p[1]);
    this.state = 'attack'; this.act = { type: 'attack', until: M.t + this.rng.range(3, 6), obj: true };
    if (d < 5 && d > 1 && sees(this.x, this.z)) return true;
    const p = W.randomFree(this.rng, { near: [o.p[0], o.p[1], 3.2], comp: W.compAt(this.x, this.z), tries: 40, test: (x, z) => hyp(x - o.p[0], z - o.p[1]) > 1.1 && sees(x, z) });
    this.act.until += 8; return !!p && this.setPath(p[0], p[1], 'walk');
  }
  goHoldObjective() {
    const o = this.M.obj, W = this.M.world;
    const p = W.randomFree(this.rng, { near: [o.p[0], o.p[1], o.r * 0.9], comp: W.compAt(this.x, this.z), tries: 40 });
    if (!p || !this.setPath(p[0], p[1], 'walk')) return false;
    this.state = 'defend'; this.act = { type: 'defend', until: this.M.t + 12, wait: this.rng.range(2, 5) }; return true;
  }
  reload() { if (this.reloadT > 0 || this.ammo >= this.wp.mag) return; this.reloadT = this.wp.reload * 1.15; this.burst = 0; this.M.emit({ e: 'reload', id: this.id, dur: +this.reloadT.toFixed(2) }); }
  onHurt(by, dirX, dirZ, dist) {
    const t = this.M.t; this.lastHurt = t; this.coverHurt++;
    // a hit reveals the direction of fire, not the exact position
    if (this.hp < this.maxHp * 0.35 && !this.retreated && this.act && this.act.type !== 'cover') { this.act = null; this.urgent = true; }
    const P = by; if (P) this.learn(P, this.x - dirX * dist, this.z - dirZ * dist, 0.5 + dist * 0.12, 'hurt');
    this.aimErr[0] += this.rng.gauss() * 0.03; this.aimErr[1] += this.rng.gauss() * 0.02;
    if (this.act && ['engage', 'suppress', 'hold', 'patrol', 'investigate', 'search', 'attack', 'defend'].includes(this.act.type)) {
      if (this.act.type !== 'engage') this.act = null; this.urgent = true;
    }
  }

  // ------------------------------------------------------------------ per-step motion, aim, fire
  step(dt) {
    const M = this.M; this.n++;
    if (this.n % 3 === this.off % 3) this.perceive(dt * 3);
    if (this.n % 6 === this.off || this.urgent) { this.urgent = false; this.think(); }
    if (this.reloadT > 0) { this.reloadT -= dt; if (this.reloadT <= 0) { this.reloadT = 0; this.ammo = this.wp.mag; } }
    this.move(dt); this.aimAndFire(dt);
    this.crouch += clamp(clamp(this.wantCrouch, 0, 1) - this.crouch, -2.6 * dt, 2.6 * dt);
    let wl = this.wantLean; if (wl && M.world.clearance(this.x + Math.cos(this.yaw) * wl * 0.28, this.z - Math.sin(this.yaw) * wl * 0.28, 0.2) < 0.06) wl = 0;
    this.lean += clamp(wl - this.lean, -3 * dt, 3 * dt);
  }

  move(dt) {
    const M = this.M, W = M.world, c = this.c, vmax = this.speedMax;
    let wx = 0, wz = 0, want = 0;
    if (this.path) {
      while (this.pi < this.path.length) {
        const [px, pz] = this.path[this.pi], d = hyp(px - this.x, pz - this.z), last = this.pi === this.path.length - 1;
        if (d < (last ? 0.05 : 0.09) || (!last && d < 0.45 && W.segClear(this.x, this.z, this.path[this.pi + 1][0], this.path[this.pi + 1][1], BODY_RADIUS - 0.002))) this.pi++; else break;
      }
      if (this.pi >= this.path.length) this.path = null;
      else {
        const [px, pz] = this.path[this.pi], dx = px - this.x, dz = pz - this.z, d = hyp(dx, dz) || 1e-6;
        want = this.speedMode === 'run' ? vmax : this.speedMode === 'strafe' ? 0.6 : WALK * this.C.speed * this.D.speed;
        if (this.crouch > 0.5) want = Math.min(want, 0.7);
        let rem = d; for (let i = this.pi + 1; i < this.path.length && rem < 3; i++) rem += hyp(this.path[i][0] - this.path[i - 1][0], this.path[i][1] - this.path[i - 1][1]);
        want = Math.min(want, Math.sqrt(2 * 3.2 * Math.max(0, rem - 0.02)) + 0.06);
        if (this.pi < this.path.length - 1) { // slow down for corners
          const nx = this.path[this.pi + 1][0] - px, nz = this.path[this.pi + 1][1] - pz, nl = hyp(nx, nz) || 1, cs = (dx * nx + dz * nz) / (d * nl);
          const vc = 0.55 + 1.7 * Math.max(0, cs) ** 2; want = Math.min(want, Math.sqrt(vc * vc + 2 * 3.2 * d));
        }
        wx = dx / d; wz = dz / d;
        const sp = hyp(this.vx, this.vz); if (sp > 0.4) { const al = (this.vx * wx + this.vz * wz) / sp; if (al < 0.5) want *= 0.55; }
        if (this.burst > 0) want = Math.min(want, 0.45);
        if (M.t < this.stunT) want *= 0.6;
      }
    }
    let tx = wx * want, tz = wz * want;
    // personal space: visible people get at least 1.2 m, team mates ~0.55 m
    for (const k of this.contacts.values()) if (k.visible) {
      const dx = this.x - k.x, dz = this.z - k.z, d = hyp(dx, dz) || 1e-6;
      if (d < 1.5) { const tow = -(tx * dx + tz * dz) / d; if (tow > 0) { tx += (dx / d) * tow; tz += (dz / d) * tow; } if (d < 1.35) { const p = Math.min(1.1, (1.35 - d) * 4 + 0.35); tx += (dx / d) * p; tz += (dz / d) * p; } }
    }
    if (this.ghost > 0) this.ghost -= dt;
    else for (const o of M.bots) if (o !== this && o.alive) {
      const dx = this.x - o.x, dz = this.z - o.z, d = hyp(dx, dz) || 1e-6;
      if (d > 1) continue;
      const lower = this.id > o.id, ahead = -(tx * dx + tz * dz) / d;
      if (d < 0.6) { const p = (0.6 - d) * 3; tx += (dx / d) * p; tz += (dz / d) * p; }
      if (ahead > 0.1) { const k = (1 - d) * (lower ? 1.3 : 0.7); tx += (-dz / d) * k * ahead; tz += (dx / d) * k * ahead; if (lower) { tx -= tx * 0.4 * (1 - d); tz -= tz * 0.4 * (1 - d); } }
    }
    let m = hyp(tx, tz); if (m > vmax) { tx *= vmax / m; tz *= vmax / m; }
    const speeding = tx * this.vx + tz * this.vz > 0 && hyp(tx, tz) > hyp(this.vx, this.vz), acc = (speeding ? 4 : 6) * dt;
    let ax = tx - this.vx, az = tz - this.vz; m = hyp(ax, az); if (m > acc) { ax *= acc / m; az *= acc / m; }
    let vx = this.vx + ax, vz = this.vz + az; m = hyp(vx, vz); if (m > vmax) { vx *= vmax / m; vz *= vmax / m; }
    if (hyp(vx, vz) < 0.004 && !want) { vx = vz = 0; }
    if (vx || vz) {
      const p = W.resolve(this.x + vx * dt, this.z + vz * dt, BODY_RADIUS);
      let ok = !!p; const lim = vmax * dt + 1e-6;
      if (ok) { let ex = p[0] - this.x, ez = p[1] - this.z; const l = hyp(ex, ez); if (l > lim) { ok = false; } }
      if (ok) { this.vx = (p[0] - this.x) / dt; this.vz = (p[1] - this.z) / dt; this.x = p[0]; this.z = p[1]; }
      else { this.vx = this.vz = 0; }
    } else this.vx = this.vz = 0;
    // stuck watchdog
    if (this.path) {
      this.stuckClock += dt;
      if (this.stuckClock > 0.8) {
        if (hyp(this.x - this.sx, this.z - this.sz) < 0.09 && want > 0.2) { this.stuckT++; this.ghost = 1.2; const d = this.dest; if (this.stuckT > 2) { this.path = null; if (this.act && this.act.type !== 'cover') this.act = null; else if (this.act) this.act.until = 0; this.stuckT = 0; } else if (d) { const st = this.stuckT; this.setPath(d[0], d[1], this.speedMode) || (this.path = null); this.stuckT = st; } }
        else this.stuckT = 0;
        this.stuckClock = 0; this.sx = this.x; this.sz = this.z;
      }
    } else { this.stuckClock = 0; this.sx = this.x; this.sz = this.z; }
  }

  travelYaw() { // heading along the route, steadier than the instantaneous velocity
    const w = this.path && this.path[this.pi]; if (w) { const dx = w[0] - this.x, dz = w[1] - this.z; if (dx * dx + dz * dz > 0.04 && dx * this.vx + dz * this.vz > 0) return this.headYaw = yawTo(dx, dz); return this.headYaw ?? yawTo(this.vx, this.vz); }
    return yawTo(this.vx, this.vz);
  }
  aimAndFire(dt) {
    const M = this.M, W = M.world, t = M.t, c = this.c && this.contacts.get(this.c.id), sp = hyp(this.vx, this.vz), objAct = this.act && this.act.obj && M.obj;
    const ex = this.eyeX(), ez = this.eyeZ(), ey = this.eyeY() - 0.12;
    let ty = null, tp = 0, tracking = false;
    const running = sp > 1.5;
    if (c && c.visible) { ty = yawTo(c.x - ex, c.z - ez); tp = Math.atan2(c.y - ey, hyp(c.x - ex, c.z - ez)); tracking = true; }
    else if (objAct && !c) { ty = yawTo(M.obj.p[0] - ex, M.obj.p[1] - ez); tp = Math.atan2(0.9 - ey, hyp(M.obj.p[0] - ex, M.obj.p[1] - ez)); if (sp > 0.6) ty = null; }
    else if (c && this.act && ['hold', 'suppress', 'cover', 'charge', 'engage'].includes(this.act.type) && !running) { ty = yawTo(c.x - ex, c.z - ez); tp = Math.atan2(1.25 - ey, Math.max(1, hyp(c.x - ex, c.z - ez))); }
    if (ty === null) {
      if (sp > 0.25) { const near = c && sp < 1.4 && W._los(ex, ey, ez, c.x, 1.3, c.z); ty = near ? yawTo(c.x - ex, c.z - ez) : this.travelYaw() + Math.sin(t * 1.1 + this.off) * 0.28; this.lookYaw = this.yaw; this.lookT = t + 0.4; }
      else { // look around calmly, towards open space
        if (t > this.lookT) { this.lookT = t + this.rng.range(0.9, 2.2); let bd = -1; for (let i = 0; i < 4; i++) { const a = this.yaw + this.rng.range(-1.9, 1.9), h = W.raycast([ex, ey, ez], [-Math.sin(a), 0, -Math.cos(a)], 6), q = (h ? h.t : 6) + this.rng() * 2; if (q > bd) { bd = q; this.lookYaw = a; } } }
        ty = this.lookYaw;
      }
      tp = 0;
    }
    // aim error: slow wander that settles while tracking
    const settle = tracking ? clamp(1 - (t - c.since) * 0.35, 0.45, 1) : 1, sg = this.D.sigma * 0.55 * settle * (this.C.acc);
    for (let i = 0; i < 2; i++) { this.aimErrV[i] += (-this.aimErr[i] * 7 - this.aimErrV[i] * 3.4) * dt + this.rng.gauss() * sg * 6.5 * Math.sqrt(dt); this.aimErr[i] = clamp(this.aimErr[i] + this.aimErrV[i] * dt, -0.2, 0.2); }
    if (tracking) { ty += this.aimErr[0]; tp += this.aimErr[1] * 0.7; }
    const tr = this.D.turn * (tracking || running ? 1 : 0.62), dy = wrap(ty - this.aimYaw);
    this.aimYaw = wrap(this.aimYaw + clamp(dy * Math.min(1, dt * 9), -tr * dt, tr * dt));
    this.aimPitch += clamp((clamp(tp, -1, 1) - this.aimPitch) * Math.min(1, dt * 9), -tr * dt, tr * dt);
    // body follows aim when ready to fight, else travel direction; angular acceleration limited
    let by = this.aimYaw; if (!tracking && sp > 0.35) by = this.travelYaw();
    let e = wrap(by - this.yaw); const sepA = wrap(this.aimYaw - (this.yaw)); if (Math.abs(sepA) > 1.2) e = sepA;
    const wantV = clamp(e * 6, -4.2, 4.2); this.yawV = approach(this.yawV, wantV, 22 * dt); this.yaw = wrap(this.yaw + this.yawV * dt);

    // ---- trigger discipline
    if (this.reloadT > 0) return;
    if (this.ammo <= 0) { this.reload(); return; }
    if (!c && !objAct && this.ammo < this.wp.mag * 0.5) { this.reload(); return; }
    const barr = this.barrage && t < this.barrage.to, charging = this.barrage && t < this.barrage.from;
    if (charging) return;
    const sup = this.act && this.act.type === 'suppress', okTarget = tracking || (objAct && !c && sp < 0.6) || sup || (barr && c);
    if (!okTarget || sp > 1.25) { if (this.burst > 0 && !okTarget) this.burst = 0; return; }
    if (Math.abs(wrap(ty - this.aimYaw)) > 0.1 || Math.abs(sepA) > 1.3) return;
    if (this.burst <= 0 && t >= this.nextBurst && !(this.act && this.act.type === 'cover' && this.act.phase === 'hide')) {
      if (tracking && !barr && !M.takeToken(this, c.id)) { this.nextBurst = t + 0.35; return; }
      if (M.mateInLine(this)) { this.nextBurst = t + 0.4; this.strafeT = Math.min(this.strafeT, t); return; }
      if (this.weapon === 'sniper' && tracking && t - c.since < 0.9) return;
      if (objAct && !W._los(ex, ey, ez, M.obj.p[0], 0.9, M.obj.p[1])) return;
      const [a, b] = this.C.burst; this.burst = barr ? 20 : a + this.rng.int(b - a + 1); this.nextShot = t;
    }
    if (this.burst > 0 && t >= this.nextShot && this.crouch - this.wantCrouch < 0.5) {
      const sdv = this.D.sigma * 1.15 * this.C.acc * (sp > 0.3 ? 1.3 : 1) * (barr ? 1.7 : 1) * (sup ? 1.8 : 1);
      M.botFire(this, ex, ey, ez, sdv, (BOT_DMG[this.weapon] || 15) * this.D.dmg);
      this.ammo--; this.burst--; this.nextShot = Math.max(this.nextShot + 60 / Math.min(this.wp.rpm, 620), t);
      if (this.burst <= 0 || this.ammo <= 0) { this.burst = 0; this.bursts = (this.bursts || 0) + 1; this.nextBurst = t + this.D.pause * this.rng.range(0.7, 1.4) * (this.weapon === 'sniper' ? 2 : this.weapon === 'shotgun' ? 1.4 : 1) * (this.phase === 3 ? 0.6 : 1); }
    }
  }
  snap() {
    const r = (v) => Math.round(v * 1000) / 1000;
    return { id: this.id, cls: this.cls, p: [r(this.x), 0, r(this.z)], yaw: r(this.yaw), aimYaw: r(this.aimYaw), aimPitch: r(this.aimPitch), v: [r(this.vx), r(this.vz)], crouch: r(this.crouch), lean: r(this.lean), state: this.alive ? this.state : 'dead', hp: Math.ceil(this.hp), maxHp: this.maxHp, alive: this.alive, weapon: this.weapon, reload: this.reloadT > 0 ? r(clamp(1 - this.reloadT / (this.wp.reload * 1.15), 0.01, 1)) : 0, ...(this.cls === 'boss' ? { phase: this.phase } : {}) };
  }
}
