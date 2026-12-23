import { createMatch } from '../js/sim/match.js';
import { SAMPLE_MAPS } from '../js/sim/maps.js';
import { makeRng } from '../js/sim/rng.js';
export { createMatch, SAMPLE_MAPS, makeRng };
export const DT = 1 / 30;
let pass = 0, fail = 0;
export const ok = (c, name, info = '') => { c ? pass++ : fail++; console.log(`${c ? 'ok  ' : 'FAIL'} ${name}${info !== '' ? '  [' + info + ']' : ''}`); return c; };
export const totals = () => ({ pass, fail });
export const qYaw = (yaw, pitch = 0) => { const a = yaw / 2, b = pitch / 2; return [Math.cos(a) * Math.sin(b), Math.sin(a) * Math.cos(b), -Math.sin(a) * Math.sin(b), Math.cos(a) * Math.cos(b)]; };
export const pose = (m, id, x, z, yaw = 0, y = 1.5) => m.input(id, { t: 'pose', p: [x, y, z], q: qYaw(yaw) });
// match that is live, without automatic waves, for staged scenes
export function stage(map, o = {}) {
  const m = createMatch({ map, mode: 'survival', difficulty: 2, seed: 1, timeLimit: 0, ...o });
  m.addPlayer({ id: 'p1', name: 'J1' }); m.director = () => {}; m.startWave = () => {}; return m;
}
export function goLive(m) { m.start(); for (let i = 0; i < 95; i++) m.step(DT); m.drainEvents(); }
// scripted person: slow aim with human error, reacts to visible bots only
export class Human {
  constructor(m, id, x, z, { seed = 1, skill = 1, move = 0.4 } = {}) { Object.assign(this, { m, id, x, z, hx: x, hz: z, skill, move, rng: makeRng(seed * 131 + id.length), yaw: 0, pitch: 0, seq: 0, next: 0, seenAt: {}, i: 0, shots: 0, dodge: 0 }); this.y = 1.5; }
  targets() {
    const m = this.m, P = m.players.get(this.id), L = [];
    for (const b of m.bots) if (b.alive && m.hostile(b, P)) L.push([b.id, b.x, (b.scale || 1) * (1.25 - 0.45 * b.crouch), b.z]);
    for (const q of m.players.values()) if (m.enemies(P, q) && m.targetable(q)) L.push([q.id, q.body.x, q.body.hy - 0.45, q.body.z]);
    return L.map((t) => ({ id: t[0], p: [t[1], t[2], t[3]], d: Math.hypot(t[1] - this.x, t[3] - this.z) })).filter((t) => m.world.los([this.x, this.y, this.z], [t.p[0], t.p[1] + 0.2, t.p[2]])).sort((a, b) => a.d - b.d);
  }
  step(dt) {
    const m = this.m, P = m.players.get(this.id); if (this.i++ % 2 === 0) m.input(this.id, { t: 'pose', p: [this.x, this.y, this.z], q: qYaw(this.yaw, this.pitch) });
    if (!P.alive || m.phase !== 'live') return; const T = this.targets()[0], g = P.guns[P.slot];
    if (g.ammo === 0) { if (g.reserve > 0) m.input(this.id, { t: 'reload' }); else m.input(this.id, { t: 'switch', slot: 1 - P.slot }); }
    if (!T) { this.yaw += dt * 0.9; this.lock = null; return; }
    if (this.lock !== T.id) { this.lock = T.id; this.react = m.t + 0.45 / this.skill; }
    const wy = Math.atan2(-(T.p[0] - this.x), -(T.p[2] - this.z)), wp = Math.atan2(T.p[1] - this.y, T.d), e = Math.atan2(Math.sin(wy - this.yaw), Math.cos(wy - this.yaw)), mx = 2.6 * this.skill * dt;
    this.yaw += Math.max(-mx, Math.min(mx, e)); this.pitch += Math.max(-mx, Math.min(mx, wp - this.pitch));
    if (m.t > this.react && Math.abs(e) < 0.12 && m.t >= this.next) {
      const er = 0.035 / this.skill, a = this.yaw + this.rng.gauss() * er, b = this.pitch + this.rng.gauss() * er;
      m.input(this.id, { t: 'fire', seq: ++this.seq, o: [this.x, this.y, this.z], d: [-Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)], ads: true, ts: m.t }); this.next = m.t + Math.max(0.11, 60 / g.wp.rpm) + (this.seq % 5 === 0 ? 0.35 : 0);
    }
  }
}
