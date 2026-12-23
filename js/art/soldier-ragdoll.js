// PHANTOM ARENA — verlet ragdoll seeded from the live pose; pure math in the soldier's local frame.
import * as THREE from 'three';
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const N = ['Pelvis', 'L_Thigh', 'R_Thigh', 'L_UpperArm', 'R_UpperArm', 'Neck', 'HeadC', 'L_Forearm', 'R_Forearm', 'L_Hand', 'R_Hand', 'L_Calf', 'R_Calf', 'L_Foot', 'R_Foot', 'L_Toe0', 'R_Toe0'];
const RAD = [.13, .1, .1, .1, .1, .11, .12, .055, .055, .045, .045, .07, .07, .06, .06, .03, .03];
const id = n => N.indexOf(n);
const LINK = [ // a, b, stiffness, min ratio (absent = rigid)
  ['Pelvis', 'L_Thigh'], ['Pelvis', 'R_Thigh'], ['L_Thigh', 'R_Thigh'], ['L_UpperArm', 'R_UpperArm'], ['Neck', 'L_UpperArm'], ['Neck', 'R_UpperArm'],
  ['Pelvis', 'Neck', 1, .96], ['L_Thigh', 'L_UpperArm', 1, .88], ['R_Thigh', 'R_UpperArm', 1, .88], ['L_Thigh', 'R_UpperArm', 1, .9], ['R_Thigh', 'L_UpperArm', 1, .9],
  ['Neck', 'HeadC'], ['HeadC', 'L_UpperArm', 1, .84], ['HeadC', 'R_UpperArm', 1, .84], ['HeadC', 'Pelvis', 1, .935],
  ['L_UpperArm', 'L_Forearm'], ['R_UpperArm', 'R_Forearm'], ['L_Forearm', 'L_Hand'], ['R_Forearm', 'R_Hand'],
  ['L_Thigh', 'L_Calf'], ['R_Thigh', 'R_Calf'], ['L_Calf', 'L_Foot'], ['R_Calf', 'R_Foot'], ['L_Foot', 'L_Toe0'], ['R_Foot', 'R_Toe0'],
  ['L_Calf', 'L_Toe0', .5, .82], ['R_Calf', 'R_Toe0', .5, .82]];
const LIMIT = [ // minimum / maximum distances (fraction of the fully stretched chain, or metres when negative)
  ['L_Thigh', 'L_Foot', .42, .99], ['R_Thigh', 'R_Foot', .42, .99], ['L_UpperArm', 'L_Hand', .34, .985], ['R_UpperArm', 'R_Hand', .34, .985],
  ['L_Calf', 'R_Calf', -.15, 9], ['L_Foot', 'R_Foot', -.13, 9], ['L_Hand', 'Pelvis', -.17, 9], ['R_Hand', 'Pelvis', -.17, 9], ['L_Forearm', 'Pelvis', -.2, 9], ['R_Forearm', 'Pelvis', -.2, 9], ['L_Calf', 'Neck', -.42, 9], ['R_Calf', 'Neck', -.42, 9]];
const t1 = V(), t2 = V(), t3 = V(), m4 = new THREE.Matrix4();
const frame = (x, y, q) => { t1.copy(x).normalize(); t3.crossVectors(t1, y).normalize(); t2.crossVectors(t3, t1); return q.setFromRotationMatrix(m4.makeBasis(t1, t2, t3)); };

export class Ragdoll {
  /** X,W: joint positions / rotations (local), vel: V3 local m/s, dir: V3 local push direction, solids: local OBBs */
  constructor(A, X, W, vel, dir, solids, gscale) {
    this.A = A; this.t = 0; this.done = false; this.g = 9.81 * gscale; this.solids = solids; this.acc = 0;
    this.W0 = W.map(q => q.clone()); this.X = X; this.W = W; const I = A.I;
    this.p = N.map(n => n === 'HeadC' ? V().set(0, .13, 0).applyQuaternion(W[I.Head]).add(X[I.Head]) : X[I[n]].clone());
    this.o = this.p.map(p => p.clone()); this.h = 1 / 90;
    const s = Math.sign(Math.random() - .5) || 1, side = V().set(-dir.z, 0, dir.x);
    this.p.forEach((p, i) => { // initial velocity: momentum + push rising with height + slight twist
      const hgt = THREE.MathUtils.clamp(p.y / 1.5, 0, 1), v = V().copy(vel).multiplyScalar(.85).addScaledVector(dir, .3 + 1.25 * Math.min(.85, hgt * hgt)).addScaledVector(side, s * .35 * hgt); if (i === 11 || i === 12) v.addScaledVector(dir, -.35);
      this.o[i].addScaledVector(v, -this.h); });
    this.L = LINK.map(([a, b, k = 1, mn]) => { const l = this.p[id(a)].distanceTo(this.p[id(b)]); return [id(a), id(b), l, k, mn ? l * mn : l]; });
    const seg = (a, b) => this.p[id(a)].distanceTo(this.p[id(b)]);
    this.M = LIMIT.map(([a, b, mn, mx]) => { if (mn < 0) return [id(a), id(b), -mn, mx]; const s2 = a.slice(0, 2), leg = a.endsWith('Thigh'), full = leg ? seg(a, s2 + 'Calf') + seg(s2 + 'Calf', b) : seg(a, s2 + 'Forearm') + seg(s2 + 'Forearm', b); return [id(a), id(b), full * mn, full * mx]; });
    // muscle tone fades out: keeps the first instants from looking like cut strings
    this.tone = [['L_Thigh', 'L_Foot'], ['R_Thigh', 'R_Foot'], ['L_UpperArm', 'L_Hand'], ['R_UpperArm', 'R_Hand'], ['L_Hand', 'Neck'], ['R_Hand', 'Neck']].map(([a, b]) => [id(a), id(b), seg(a, b)]);
    this.fp0 = frame(V().subVectors(this.p[2], this.p[1]), V().addVectors(this.p[3], this.p[4]).multiplyScalar(.5).sub(this.p[0]), Q()).invert();
    this.fc0 = frame(V().subVectors(this.p[4], this.p[3]), V().addVectors(this.p[3], this.p[4]).multiplyScalar(.5).sub(this.p[0]), Q()).invert();
    this.head0 = V().subVectors(this.p[6], this.p[5]);
    this.pel0 = V().subVectors(X[I.Pelvis], V().addVectors(this.p[1], this.p[2]).multiplyScalar(.5));
    this.dq = A.J.map(() => Q());
  }
  collide(i, fr) {
    const p = this.p[i], o = this.o[i], r = RAD[i]; let hit = false;
    if (p.y < r) { p.y = r; hit = true; }
    for (const b of this.solids) {
      const dx = p.x - b.cx, dy = p.y - b.cy, dz = p.z - b.cz, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c, px = b.hx + r - Math.abs(lx), py = b.hy + r - Math.abs(dy), pz = b.hz + r - Math.abs(lz);
      if (px <= 0 || py <= 0 || pz <= 0) continue;
      let nx = 0, nz = 0; if (py < px && py < pz && dy > 0) p.y += py; else { if (px < pz) nx = Math.sign(lx) * px; else nz = Math.sign(lz) * pz; p.x += nx * b.c + nz * b.s; p.z += -nx * b.s + nz * b.c; } hit = true;
    }
    if (hit) { o.x += (p.x - o.x) * fr; o.z += (p.z - o.z) * fr; o.y += (p.y - o.y) * .85; }
  }
  sub() {
    const h = this.h, damp = Math.max(0, 1 - h * (.35 + Math.max(0, this.t - .9) * 5)), v = t1; let en = 0;
    for (let i = 0; i < this.p.length; i++) { const p = this.p[i], o = this.o[i]; v.subVectors(p, o).multiplyScalar(damp); if (v.length() > h * 7) v.setLength(h * 7); en = Math.max(en, v.length() / h); o.copy(p); p.add(v); p.y -= this.g * h * h; }
    const solve = (a, b, d0, d1, k) => { const A1 = this.p[a], B = this.p[b]; v.subVectors(B, A1); const l = v.length() || 1e-6, t = l < d0 ? d0 : l > d1 ? d1 : l; if (t !== l) { v.multiplyScalar((l - t) / l * .5 * k); A1.add(v); B.sub(v); } };
    const tone = Math.max(0, 1 - this.t / .38) ** 2 * .22;
    for (let it = 0; it < 8; it++) {
      for (const [a, b, l, k, mn] of this.L) solve(a, b, mn, l, k); for (const [a, b, mn, mx] of this.M) solve(a, b, mn, mx, .6);
      if (it < 2 && tone > 0) for (const [a, b, l] of this.tone) solve(a, b, l, l, tone);
      for (const s of [0, 1]) { // knees only bend forward
        const f = t2.crossVectors(t3.subVectors(this.p[2], this.p[1]), v.subVectors(this.p[5], this.p[0])).normalize(); // body back direction (+Z when upright)
        const H = this.p[1 + s], K = this.p[11 + s], F = this.p[13 + s]; v.addVectors(H, F).multiplyScalar(.5).sub(K).negate(); let d = v.dot(f) + .012; if (d > 0) { K.addScaledVector(f, -d * .5); H.addScaledVector(f, d * .25); F.addScaledVector(f, d * .25); }
        const T = this.p[15 + s]; v.subVectors(T, F); d = v.dot(f) - .05; if (d > 0 && this.p[13 + s].y > .2) T.addScaledVector(f, -d * .3);
      }
      for (let i = 0; i < this.p.length; i++) this.collide(i, .16);
    }
    return en;
  }
  update(dt) {
    if (this.done) return false;
    this.acc = Math.min(this.acc + dt, .1); let en = 9; while (this.acc >= this.h) { this.acc -= this.h; this.t += this.h; en = this.sub(); }
    if ((this.t > 1.4 && en < .06) || this.t > 2.6) this.done = true;
    this.pose(); return true;
  }
  pose() { // particles -> joint rotations
    const { p, W, W0, X, dq } = this, I = this.A.I, up = V().addVectors(p[3], p[4]).multiplyScalar(.5).sub(p[0]);
    const pd = dq[I.Pelvis]; frame(V().subVectors(p[2], p[1]), up, pd).multiply(this.fp0); const cd = dq[I.Spine2]; frame(V().subVectors(p[4], p[3]), up, cd).multiply(this.fc0);
    dq[I.Spine].copy(pd).slerp(cd, .35); dq[I.Spine1].copy(pd).slerp(cd, .7);
    const seg = (j, par, a, b, d0) => { const e = d0.clone().applyQuaternion(dq[par]).normalize(), n = V().subVectors(p[b], p[a]).normalize(); dq[j].setFromUnitVectors(e, n).multiply(dq[par]); };
    this.d0 ??= { h: this.head0.clone() , l: {} };
    seg(I.Head, I.Spine2, 5, 6, this.d0.h); dq[I.Neck].copy(cd).slerp(dq[I.Head], .5);
    for (const [s, k] of [['L_', 0], ['R_', 1]]) {
      const D = (this.d0.l[s] ??= { ua: V().subVectors(X[I[s + 'Forearm']], X[I[s + 'UpperArm']]), fa: V().subVectors(X[I[s + 'Hand']], X[I[s + 'Forearm']]), th: V().subVectors(X[I[s + 'Calf']], X[I[s + 'Thigh']]), ca: V().subVectors(X[I[s + 'Foot']], X[I[s + 'Calf']]), ft: V().subVectors(X[I[s + 'Toe0']], X[I[s + 'Foot']]) });
      dq[I[s + 'Clavicle']].copy(cd); seg(I[s + 'UpperArm'], I.Spine2, 3 + k, 7 + k, D.ua); seg(I[s + 'Forearm'], I[s + 'UpperArm'], 7 + k, 9 + k, D.fa); const hd = dq[I[s + 'Hand']].copy(dq[I[s + 'Forearm']]);
      { D.hf ??= V().subVectors(X[I[s + 'Finger22']], X[I[s + 'Hand']]).multiplyScalar(1.15); const e = D.hf.clone().applyQuaternion(hd), L = e.length(), lo = .02 - p[9 + k].y; if (e.y < lo) { const n = e.clone(); n.y = lo; const f = Math.sqrt(Math.max(1e-4, L * L - lo * lo)) / (Math.hypot(e.x, e.z) || 1e-3); n.x *= f; n.z *= f; hd.premultiply(Q().setFromUnitVectors(e.normalize(), n.normalize())); } } // hands lie on the floor instead of sinking
      seg(I[s + 'Thigh'], I.Pelvis, 1 + k, 11 + k, D.th); seg(I[s + 'Calf'], I[s + 'Thigh'], 11 + k, 13 + k, D.ca); seg(I[s + 'Foot'], I[s + 'Calf'], 13 + k, 15 + k, D.ft); dq[I[s + 'Toe0']].copy(dq[I[s + 'Foot']]);
      for (let f = 0; f < 5; f++) for (const e of ['', '1', '2']) dq[I[s + 'Finger' + f + e]].copy(dq[I[s + 'Hand']]);
    }
    for (let j = 0; j < W.length; j++) W[j].multiplyQuaternions(dq[j], W0[j]);
    X[I.Pelvis].addVectors(p[1], p[2]).multiplyScalar(.5).add(t1.copy(this.pel0).applyQuaternion(pd));
  }
}
