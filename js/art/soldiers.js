// PHANTOM ARENA — realistic soldiers: procedural full-body pose (mocap locomotion features + foot locking + IK) and ragdoll deaths.
// Rotations are "delta from bind" in the character frame (feet at origin, faces -Z), so every joint's bind rotation is identity.
import * as THREE from 'three';
import { A, loadKit, CLASS, UNIFORMS, uniformKey, material, glassMaterial, loadChar, hasModel, bandMaterial, classGear, armband, weaponMesh } from './soldier-kit.js';
import { Ragdoll } from './soldier-ragdoll.js';
export const loadSoldierAssets = p => loadKit(p);

const { clamp, lerp, smoothstep, damp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const wrap = a => { a = (a + Math.PI) % (2 * Math.PI); return (a < 0 ? a + 2 * Math.PI : a) - Math.PI; };
const UP = V(0, 1, 0), E = new THREE.Euler(0, 0, 0, 'YXZ'), ypr = (q, y, p, r = 0) => q.setFromEuler(E.set(p, y, r, 'YXZ'));
const v1 = V(), v2 = V(), v3 = V(), v4 = V(), v5 = V(), q1 = Q(), q2 = Q(), q3 = Q(), m4 = new THREE.Matrix4(), mA = new THREE.Matrix4();
const basis = (m, d, p) => { v1.copy(d).normalize(); v3.crossVectors(v1, p).normalize(); v2.crossVectors(v3, v1); return m.makeBasis(v1, v2, v3); };
const LOW = new Set(['patrol', 'search', 'investigate', 'regroup', 'idle', 'wander', 'lobby', 'follow', 'spawn']);
// clip quaternion order baked in soldiers.json
const CQ = { hips: 0, sp: 1, sp1: 2, sp2: 3, neck: 4, head: 5, footL: 8, footR: 9, toeL: 10, toeR: 11 };
const RIGS = {}; // per model: constant bind-derived data

function rig(model) {
  if (RIGS[model]) return RIGS[model];
  const B = A.models[model].bind, I = A.I, r = { B, off: B.map((b, i) => A.P[i] < 0 ? b.clone() : b.clone().sub(B[A.P[i]])), s: {} };
  for (const s of ['L_', 'R_']) {
    const g = n => B[I[s + n]], d = (a, b) => g(b).clone().sub(g(a)), f = d('Hand', 'Finger2').normalize(), u = d('Finger4', 'Finger1'); u.addScaledVector(f, -u.dot(f)).normalize();
    const n = f.clone().cross(u); if (s === 'R_') n.negate(); // palm normal: left hand f×u, right hand u×f
    const S = (r.s[s] = { la: d('UpperArm', 'Forearm').length(), lf: d('Forearm', 'Hand').length(), lt: d('Thigh', 'Calf').length(), lc: d('Calf', 'Foot').length(), dUA: d('UpperArm', 'Forearm').normalize(), dFA: d('Forearm', 'Hand').normalize(), dTH: d('Thigh', 'Calf').normalize(), dCA: d('Calf', 'Foot').normalize(), f, u, n, toe: d('Foot', 'Toe0'), palm: f.clone().multiplyScalar(.082).addScaledVector(n, .03) });
    S.hand = new THREE.Matrix4().makeBasis(f, u, n).invert(); S.axis = f.clone().cross(n).normalize();
    S.iUA = basis(new THREE.Matrix4(), S.dUA, V(0, 0, 1)).invert(); S.iFA = basis(new THREE.Matrix4(), S.dFA, V(0, 0, 1)).invert();
    S.iTH = basis(new THREE.Matrix4(), S.dTH, V(0, 0, -1)).invert(); S.iCA = basis(new THREE.Matrix4(), S.dCA, V(0, 0, -1)).invert();
    // thumb: opposes across the palm
    const th = d('Finger0', 'Finger02').normalize(); S.thAxis = th.clone().cross(n).normalize();
  }
  return (RIGS[model] = r);
}
const F = () => ({ hip: V(), foot: [V(), V()], q: Array.from({ length: 18 }, Q) });
function sample(c, ph, o) {
  const x = ((ph % 1) + 1) % 1 * c.n, i = Math.floor(x) % c.n, k = x - Math.floor(x), a = i * c.stride, b = ((i + 1) % c.n) * c.stride, d = c.data, L = j => d[a + j] + (d[b + j] - d[a + j]) * k;
  o.hip.set(L(0), L(1), L(2)); o.foot[0].set(L(3), L(4), L(5)); o.foot[1].set(L(6), L(7), L(8));
  for (const q of [0, 1, 2, 3, 4, 5, 8, 9, 10, 11]) { const j = 9 + q * 4; o.q[q].set(d[a + j], d[a + j + 1], d[a + j + 2], d[a + j + 3]).slerp(q1.set(d[b + j], d[b + j + 1], d[b + j + 2], d[b + j + 3]), k); }
}
function mixF(a, b, t, o) { o.hip.lerpVectors(a.hip, b.hip, t); for (const f of [0, 1]) o.foot[f].lerpVectors(a.foot[f], b.foot[f], t); for (const q of [0, 1, 2, 3, 4, 5, 8, 9, 10, 11]) o.q[q].slerpQuaternions(a.q[q], b.q[q], t); }

let serial = 0;
export function createSoldier({ cls = 'assault', weapon = 'assault', team = null, uniform = null, seed = null, solids = null, custom = {}, model: pick = null, face = 'none' } = {}) {
  if (!A.ready) throw new Error('loadSoldierAssets() first');
  if (!CLASS[cls]) cls = 'assault';
  const C = CLASS[cls]; let sd = (seed ?? ++serial * 7919) >>> 0; const rnd = () => ((sd = (Math.imul(sd, 1664525) + 1013904223) >>> 0) / 4294967296); rnd(); rnd();
  const model = pick && A.models[pick] ? pick : cls === 'assault' && seed != null && rnd() < .5 ? 'c' : C.model, R = rig(model), I = A.I, B = R.B, NJ = A.J.length;
  const uni = uniformKey(uniform) || C.uni, scale = C.scale * (1 + (rnd() - .5) * .035), sxz = scale * C.bulk;
  const object = new THREE.Group(), inner = new THREE.Group(); object.name = 'soldier-' + cls; object.add(inner); inner.scale.set(sxz, scale, sxz);
  const bones = A.J.map((n, i) => { const b = new THREE.Bone(); b.name = n; b.position.copy(R.off[i]); return b; });
  bones.forEach((b, i) => (A.P[i] < 0 ? inner : bones[A.P[i]]).add(b));
  const skel = new THREE.Skeleton(bones, B.map(b => new THREE.Matrix4().makeTranslation(-b.x, -b.y, -b.z)));
  const mk = (g, m, sh) => { const s = new THREE.SkinnedMesh(g, m); s.bind(skel, new THREE.Matrix4()); s.castShadow = sh; s.receiveShadow = true; s.boundingSphere = new THREE.Sphere(V(0, .9, 0), 2.3); inner.add(s); return s; };
  const G = A.models[model].geo, body = mk(G[0], material('body', model, uni), true), kit = mk(G[1], material('kit', model, uni, { mask: !!C.mask && !pick, face }), true); if (A.models[model].glass) mk(A.models[model].glass, glassMaterial(), false).receiveShadow = false;
  const gg = A.models[model].x ? null : classGear(cls), gear = gg && mk(gg, material('body', model, uni, { extra: true }), true), band = mk(armband(model), bandMaterial(team), false);
  let gun = null, gunId = null, gd = null, lod = 0; const mags = [];
  function setGun(id) { if (id === gunId || !id) return; if (gun) inner.remove(gun); gun = weaponMesh(id, custom, 1); gun.traverse(o => { if (o.isMesh) o.castShadow = true; }); gunId = id; gd = gun.userData; inner.add(gun); }
  setGun(weapon);

  const X = B.map(b => b.clone()), W = B.map(Q), T = new Float64Array(0);
  if (pick) band.visible = false; const st = { vx: 0, vz: 0, sp: 0, aim: 0, ayaw: 0, apit: 0, cr: 0, lean: 0, run: 0, low: 0, ph: rnd(), idle: rnd(), hipYaw: 0, res: 0, back: false, mv: 0, py: null, forceAim: 0, look: rnd() * 9, init: false, acc: 0, t: rnd() * 10, ang: 0 };
  const rec = { z: 0, vz: 0, p: 0, vp: 0, r: 0, vr: 0 }, hit = { x: 0, z: 0, vx: 0, vz: 0, hx: 0, hz: 0, hvx: 0, hvz: 0, tw: 0, vtw: 0 };
  const feet = [0, 1].map(() => ({ pos: V(), yaw: 0, lock: false, off: V(), yoff: 0, stepT: 1, from: V(), fromYaw: 0, h: 0, q: Q(), ank: V(), planted: true }));
  const fi = F(), fw = F(), fr = F(), fg = F(), ff = F(); let rag = null, gunBody = null, lastDir = V(0, 0, 1);
  const px = V(), wq = Q(), wp = V(), C2 = Q(), headQ = Q(), aimQ = Q(), P0 = V(), P1 = V(), H0 = V();
  const spring = (o, p, v, k, c, dt) => { const n = Math.max(1, Math.ceil(dt / .012)), h = dt / n; for (let i = 0; i < n; i++) { o[v] += (-k * o[p] - c * o[v]) * h; o[p] += o[v] * h; } };
  const toLocal = (w, o) => { const c = Math.cos(st.yaw), s = Math.sin(st.yaw), dx = w.x - px.x, dz = w.z - px.z; return o.set((dx * c - dz * s) / sxz, w.y, (dx * s + dz * c) / sxz); };
  const toWorld = (l, o) => { const c = Math.cos(st.yaw), s = Math.sin(st.yaw), x = l.x * sxz, z = l.z * sxz; return o.set(x * c + z * s + px.x, l.y, -x * s + z * c + px.z); };
  const fk = j => { const p = A.P[j]; X[j].copy(R.off[j]).applyQuaternion(W[p]).add(X[p]); };

  function limb(a, la, lb, tgt, pole, iU, iL, ja, jb) { // two-bone IK; a = root position; writes W[ja], W[jb], returns end position in v5
    v4.subVectors(tgt, a); let d = v4.length(); const mx = (la + lb) * .9985; if (d > mx) { v4.multiplyScalar(mx / d); d = mx; } const mn = Math.abs(la - lb) + .05; if (d < mn) { v4.setLength(mn); d = mn; }
    const ca = clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1), sa = Math.sqrt(1 - ca * ca); v4.divideScalar(d); P0.copy(pole).addScaledVector(v4, -pole.dot(v4)).normalize();
    v5.copy(a).addScaledVector(v4, d); P1.copy(a).addScaledVector(v4, la * ca).addScaledVector(P0, la * sa); // joint
    H0.subVectors(P1, a); basis(m4, H0, P0); W[ja].setFromRotationMatrix(mA.multiplyMatrices(m4, iU)); H0.subVectors(v5, P1); basis(m4, H0, P0); W[jb].setFromRotationMatrix(mA.multiplyMatrices(m4, iL));
  }

  function locomotion(dt, s, moved) {
    const v = st.sp / sxz; st.mv = damp(st.mv, v > .12 ? 1 : 0, 12, dt); const moving = v > .12;
    let th = v > .05 ? Math.atan2(-st.vx, -st.vz) : 0; if (st.back ? Math.abs(th) < 1.4 : Math.abs(th) > 1.95) st.back = !st.back;
    const ht = st.back ? wrap(th + Math.PI) : th; const aimRel = st.aim; const lim = .95, hy = moving ? clamp(ht, -lim, lim) : 0;
    st.hipYaw = damp(st.hipYaw, hy, 9, dt); st.res = damp(st.res, moving ? wrap(ht - clamp(ht, -lim, lim)) : 0, 9, dt);
    const W0 = A.clips.walk, R0 = A.clips.run; st.run = damp(st.run, smoothstep(v, 1.75, 3.1) * (st.back ? .3 : 1), 8, dt); const nat = lerp(W0.speed, R0.speed, st.run), ss = clamp(v / nat, .5, 1.12) * (1 - .12 * st.cr), cad = moving ? v / (nat * ss) : 0;
    st.ph += dt * cad / lerp(W0.dur, R0.dur, st.run) * (st.back ? -1 : 1); st.ss = ss; st.idle += dt / A.clips.idle.dur * .8;
    sample(A.clips.idle, st.idle, fi); sample(W0, st.ph, fw); if (st.run > .01) { sample(R0, st.ph, fr); mixF(fw, fr, st.run, fg); } else mixF(fw, fw, 0, fg);
    mixF(fi, fg, st.mv, ff);
    // feet
    const clipC = st.run > .5 ? R0 : W0, fidx = Math.floor((((st.ph % 1) + 1) % 1) * clipC.n + .5) % clipC.n, cr = st.cr;
    for (let k = 0; k < 2; k++) {
      const f = feet[k], S = k ? 'R_' : 'L_', b0 = B[I[S + 'Foot']], sgn = k ? 1 : -1;
      if (moving) {
        const d = v1.copy(fg.foot[k]), base = v2.set(b0.x * .8 + d.x, 0, b0.z), sx = d.z * ss + .03 * cr; // stride along the actual travel direction
        const dirYaw = st.hipYaw + st.res; base.applyAxisAngle(UP, st.hipYaw + st.res * .35); base.x += Math.sin(dirYaw) * sx; base.z += Math.cos(dirYaw) * sx;
        const tw = toWorld(base, v3), tyaw = st.yaw + st.hipYaw + st.res * .35, contact = !!clipC.contact[k][fidx];
        if (contact) { if (!f.lock) { f.lock = true; } const ex = f.pos.x - tw.x, ez = f.pos.z - tw.z; if (ex * ex + ez * ez > .09) { f.lock = false; } f.off.set(ex, 0, ez); f.yoff = wrap(f.yaw - tyaw); if (Math.abs(f.yoff) > .7) f.lock = false; }
        else f.lock = false;
        if (!f.lock) { const dc = Math.exp(-dt * 13); f.off.multiplyScalar(dc); f.yoff *= dc; f.pos.copy(tw).add(f.off); f.yaw = tyaw + f.yoff; }
        f.pos.y = 0; f.h = damp(f.h, Math.max(0, d.y) * lerp(.75, 1, ss), 40, dt); f.stepT = 2; f.planted = f.lock; f.settle = 0;
      } else {
        const id = fi.foot[k]; v2.set((b0.x + sgn * .035) * lerp(1, 1.05, cr), 0, lerp(b0.z + id.z * .62, k ? .2 : -.3, cr)); const tw = toWorld(v2, v3), tyaw = st.yaw + (k ? -.32 : .06);
        if (f.stepT >= 2) { f.stepT = f.h > .012 || moved ? 0 : 1; f.from.copy(f.pos); f.fromYaw = f.yaw; f.h0 = f.h; }
        if (f.stepT < 1) { f.stepT = Math.min(1, f.stepT + dt / .3); const e = smoothstep(f.stepT, 0, 1); f.pos.lerpVectors(f.from, tw, e); f.pos.y = 0; f.yaw = f.fromYaw + wrap(tyaw - f.fromYaw) * e; f.h = (f.h0 || 0) * (1 - e) + Math.sin(Math.PI * f.stepT) * .055; f.planted = f.stepT >= 1; }
        else { f.h = 0; f.planted = true; const err = Math.hypot(f.pos.x - tw.x, f.pos.z - tw.z), ey = Math.abs(wrap(tyaw - f.yaw)), o = feet[1 - k]; f.want = err / .13 + ey / .5; if (f.want > 1 && o.stepT >= 1 && f.want >= (o.want || 0)) { f.stepT = 0; f.h0 = 0; f.from.copy(f.pos); f.fromYaw = f.yaw; } }
      }
    }
  }

  function pose(dt, s) {
    const m = st.mv, cr = st.cr, run = st.run * m, breathe = Math.sin(st.t * 1.7) * .008, back = st.back ? -1 : 1, D = 1 - st.low; // D: 1 = weapon up
    // pelvis
    const hq = ypr(q2, st.hipYaw + (1 - m) * 0, -cr * .22 * (1 - .3 * m)); W[I.Pelvis].copy(hq).multiply(q3.identity().slerp(ff.q[CQ.hips], lerp(.75, 1, m)));
    const base = B[I.Pelvis].y, hp = X[I.Pelvis]; hp.set(0, 0, 0);
    // stance ankles
    const ank = [];
    for (let k = 0; k < 2; k++) {
      const f = feet[k], S = k ? 'R_' : 'L_', Rs = R.s[S], l = toLocal(f.pos, f.ank), fy = wrap(f.yaw - st.yaw); f.q.setFromAxisAngle(UP, fy);
      // clip pitch only (remove its yaw), scaled in while moving; crouch raises the rear heel
      const cq = ff.q[k ? CQ.footR : CQ.footL], fw0 = v1.set(0, 0, -1).applyQuaternion(cq), pit = Math.asin(clamp(fw0.y, -1, 1)) * m, heel = -(k ? 1.0 : .06) * cr * (1 - .55 * m);
      const p = clamp(pit + heel, -1.25, .6); q1.setFromAxisAngle(v1.set(1, 0, 0), p); f.toeP = Math.min(0, heel + Math.min(0, pit) * (f.planted ? 1 : .3)); f.q.multiply(q1);
      l.y = B[I[S + 'Foot']].y + f.h; if (heel < 0) { v2.copy(Rs.toe).applyAxisAngle(v1.set(1, 0, 0), heel); v3.copy(Rs.toe).sub(v2); l.y += v3.y; v3.y = 0; v3.applyAxisAngle(UP, fy); l.add(v3); } f.lw = damp(f.lw || 0, f.planted && pit < 0 ? 1 : 0, 30, dt); if (f.lw > .01 && pit < 0) { const z = Rs.toe.z - (Rs.toe.y * Math.sin(pit) + Rs.toe.z * Math.cos(pit)); l.add(v3.set(0, 0, z * f.lw).applyAxisAngle(UP, fy)); } ank.push(l);
    }
    const cx = (ank[0].x + ank[1].x) / 2, cz = (ank[0].z + ank[1].z) / 2;
    hp.x = lerp(cx * .85, ff.hip.x * .8, m) + st.lean * .07; hp.z = lerp(cz * .85, ff.hip.z * .4, m) + cr * .03 + (1 - m) * (1 - cr) * .03 * D;
    let y = base + ff.hip.y * lerp(.08, .8, m) - .006 - cr * (.44 - .05 * m) - hit.y0; const by = y;
    // legs must reach both planted feet
    for (let k = 0; k < 2; k++) { const S = k ? 'R_' : 'L_', o = v1.copy(R.off[I[S + 'Thigh']]).applyQuaternion(W[I.Pelvis]), L = (R.s[S].lt + R.s[S].lc) * .992, dx = hp.x + o.x - ank[k].x, dz = hp.z + o.z - ank[k].z, h = Math.sqrt(Math.max(.05, L * L - dx * dx - dz * dz)); y = Math.min(y, ank[k].y + h - o.y); }
    st.py = st.py == null ? y : y < st.py ? lerp(st.py, y, 1 - Math.exp(-dt * 40)) : damp(st.py, y, 16, dt); hp.y = Math.min(st.py, y + .01);
    for (let k = 0; k < 2; k++) {
      const S = k ? 'R_' : 'L_', th = I[S + 'Thigh'], ca = I[S + 'Calf'], ft = I[S + 'Foot'], to = I[S + 'Toe0'], Rs = R.s[S]; fk(th);
      const fy = wrap(feet[k].yaw - st.yaw) * .65 + st.hipYaw * .35, a = fy + (k ? -1 : 1) * (.1 + .16 * cr); limb(X[th], Rs.lt, Rs.lc, ank[k], v3.set(-Math.sin(a), .25, -Math.cos(a)).clone(), Rs.iTH, Rs.iCA, th, ca);
      fk(ca); fk(ft); W[ft].copy(feet[k].q); fk(to); W[to].copy(feet[k].q).multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), -feet[k].toeP));
    }
    // chest: bladed toward the target when the weapon is up, following the hips when moving low
    const pistol = gunId === 'pistol', blade = pistol ? -.08 : -.42, ay = st.aim;
    const up = aimQ.identity(); ypr(up, ay + blade, st.apit * .55 - .2 + cr * .06 - run * .1); const lo = ypr(q3, lerp(ay * .6, st.hipYaw * .45 + ay * .3, m) - .16, -.08 - run * .16 - cr * .12);
    C2.copy(lo).slerp(up, D); q1.identity().slerp(ff.q[CQ.sp2], m * lerp(.75, .3, D)); C2.multiply(q1);
    // hit flinch, recoil, lean, breathing (applied in the character frame)
    const hr = Math.hypot(hit.x, hit.z); if (hr > 1e-4) C2.premultiply(q1.setFromAxisAngle(v1.set(hit.z / hr, 0, -hit.x / hr), Math.min(.6, hr))); C2.premultiply(q1.setFromAxisAngle(UP, hit.tw - rec.p * .25));
    C2.multiply(q1.setFromAxisAngle(v1.set(1, 0, 0), rec.p * .55 + breathe)); if (Math.abs(st.lean) > .001) C2.premultiply(q1.setFromAxisAngle(v1.set(-Math.sin(ay), 0, -Math.cos(ay)), st.lean * .4));
    const sp = W[I.Pelvis]; W[I.Spine].slerpQuaternions(sp, C2, .34); W[I.Spine1].slerpQuaternions(sp, C2, .7); W[I.Spine2].copy(C2);
    fk(I.Spine); fk(I.Spine1); fk(I.Spine2); fk(I.Neck);
    const scan = st.low * (1 - run) * Math.sin(st.look + st.t * .55) * .4; ypr(headQ, ay + scan - .04 * D * !pistol, st.apit * .9 - .02 - .1 * D, 0); if (!pistol) headQ.multiply(q1.setFromAxisAngle(v1.set(0, 0, 1), -.2 * D)); headQ.premultiply(q1.setFromAxisAngle(v1.set(-Math.sin(ay), 0, -Math.cos(ay)), st.lean * .22));
    const hh = Math.hypot(hit.hx, hit.hz); if (hh > 1e-4) headQ.premultiply(q1.setFromAxisAngle(v1.set(hit.hz / hh, 0, -hit.hx / hh), Math.min(.8, hh)));
    W[I.Neck].slerpQuaternions(C2, headQ, .5); if (D > .01 && !pistol) W[I.Neck].premultiply(q1.setFromAxisAngle(v1.set(-Math.cos(ay), 0, Math.sin(ay)), .2 * D)); // chin goes to the stock
    fk(I.Head); W[I.Head].copy(headQ);
    for (const S of ['L_', 'R_']) { const c = I[S + 'Clavicle']; fk(c); W[c].copy(C2).multiply(q1.setFromAxisAngle(v1.set(0, S === 'L_' ? -1 : 1, 0), .16 * D + (S === 'L_' ? .12 : 0))).multiply(q1.setFromAxisAngle(v1.set(0, 0, S === 'L_' ? -1 : 1), .1 * D)); fk(I[S + 'UpperArm']); }
    if (gun) arms(dt, s, pistol, D, run);
    commit();
  }

  function arms(dt, s, pistol, D, run) {
    const ay = st.aim, sh = v1.copy(X[I.R_UpperArm]), rl = clamp(s?.reload || 0, 0, 1), rk = rl > 0 ? smoothstep(rl, 0, .12) * (1 - smoothstep(rl, .86, 1)) : 0; st.rk = damp(st.rk || 0, rk, 14, dt);
    // orientation: aimed / low-ready / running carry
    ypr(aimQ, ay, st.apit + rec.p * .5, rec.r); const lowQ = pistol ? ypr(q2, ay * .5 + .3, -.95) : ypr(q2, lerp(ay * .7, st.hipYaw * .4 + ay * .3, st.mv) + lerp(.55, .85, run), lerp(-.62, -.3, run), lerp(.12, .3, run)); wq.copy(lowQ).slerp(aimQ, D);
    if (st.rk > .001) wq.multiply(ypr(q1, .25 * st.rk, .32 * st.rk, -.5 * st.rk));
    // position: stock in the shoulder pocket, sight pulled toward the eye
    const eye = v2.set(.03, .1, -.1).applyQuaternion(headQ).add(X[I.Head]);
    if (pistol) { const ext = v3.set(.02, -.055, -.5).applyQuaternion(aimQ).add(eye); wp.copy(v4.set(.03, -.3, -.24).applyQuaternion(C2).add(X[I.Neck])).lerp(ext, D * (1 - .5 * st.rk)); if (D > .99 && st.rk < .01) wp.sub(v4.copy(gd.sight).applyQuaternion(wq)).add(v4.set(0, .055 - 0, 0).applyQuaternion(wq)); }
    else {
      const pocket = v3.set(-.055, -.005, -.095).applyQuaternion(C2).add(sh), a = v4.copy(gd.stock).applyQuaternion(wq); wp.copy(pocket).sub(a); // stock end at the pocket
      const dl = v5.copy(gd.sight).applyQuaternion(wq).add(wp).sub(eye).negate(); H0.set(0, 0, -1).applyQuaternion(wq); dl.addScaledVector(H0, -dl.dot(H0)); wp.addScaledVector(dl, .8 * D * (1 - st.rk));
      wp.add(v4.set(-.02, -.07, -.035).applyQuaternion(C2).multiplyScalar(1 - D)); const sl = gd.stock.z; if (sl < .2) wp.addScaledVector(H0, (.2 - sl) * .8);
    }
    wp.add(v4.set(0, 0, rec.z).applyQuaternion(wq)); gun.position.copy(wp); gun.quaternion.copy(wq);
    // right hand: web of the hand high on the grip
    hand('R_', v4.copy(gd.rightGrip), pistol ? 0 : 0, wq, pistol, D, null, 0);
    let lg = v4.copy(gd.leftGrip), alt = null, w = 0;
    if (st.rk > .02 && s?.reload) { // hand travels: handguard -> magazine -> belt pouch -> magazine -> handguard
      const mz = gd.magNode ? v5.set(0, 0, 0).copy(gd.magNode.position) : v5.set(0, -.03, -.1); mz.y -= .06; const inMag = mz.applyQuaternion(wq).add(wp), pch = v3.set(-.17, .06, -.13).applyQuaternion(W[I.Pelvis]).add(X[I.Pelvis]);
      const k = smoothstep(rl, .2, .36) * (1 - smoothstep(rl, .46, .64)); alt = inMag.lerp(pch, k).clone(); w = smoothstep(rl, .06, .18) * (1 - smoothstep(rl, .76, .92));
    }
    hand('L_', lg, 1, wq, pistol, D, alt, w);
  }
  const tgt = V(), hq = Q(), pole = V(), gv = V(), hb = new THREE.Matrix4();
  function hand(S, grip, left, gq, pistol, D, alt, aw) {
    const Rs = R.s[S], ua = I[S + 'UpperArm'], fa = I[S + 'Forearm'], ha = I[S + 'Hand'];
    // hand frame in weapon space: f = finger direction, u = toward index finger, n = palm normal
    if (!left) { v1.set(-.12, -.32, -1); v2.set(0, 1, -.2); } else if (pistol) { v1.set(.35, -.42, -.85); v2.set(.1, 1, -.2); } else { v1.set(.62, .16, -.72); v2.set(-.75, .1, -.62); }
    v1.normalize(); v2.addScaledVector(v1, -v2.dot(v1)).normalize(); v3.crossVectors(v1, v2); if (!left) v3.negate(); hb.makeBasis(v1, v2, v3).multiply(Rs.hand); hq.setFromRotationMatrix(hb).premultiply(gq);
    const g = gv.copy(grip).applyQuaternion(gq).add(wp); if (left && !pistol) g.addScaledVector(v1.set(0, -1, 0).applyQuaternion(gq), .012); if (aw) g.lerp(alt, aw);
    tgt.copy(Rs.palm).applyQuaternion(hq).negate().add(g);
    if (left && !aw) { const mx = (Rs.la + Rs.lf) * .985, d = tgt.distanceTo(X[ua]); if (d > mx) { const c = v1.set(0, 0, 1).applyQuaternion(gq), e = v2.subVectors(tgt, X[ua]), bq = e.dot(c), k = -bq - Math.sqrt(Math.max(0, bq * bq - (d * d - mx * mx))); tgt.addScaledVector(c, clamp(k, 0, .22)); } }
    pole.set(left ? -.42 : .75, left ? -1 : -.8, left ? .1 : .35).applyQuaternion(C2).applyAxisAngle(UP, (st.aim) * .15); limb(X[ua], Rs.la, Rs.lf, tgt, pole, Rs.iUA, Rs.iFA, ua, fa); fk(fa); fk(ha);
    // share the wrist roll with the forearm so the sleeve does not candy-wrap
    q1.copy(W[fa]).invert().premultiply(hq); // hand relative to forearm (world)
    const ax = v1.copy(Rs.dFA).applyQuaternion(W[fa]), tw = 2 * Math.atan2(q1.x * ax.x + q1.y * ax.y + q1.z * ax.z, q1.w); q2.setFromAxisAngle(ax, clamp(wrap(tw), -1.7, 1.7) * .55); W[fa].premultiply(q2);
    W[ha].copy(hq); st[S + 'err'] = tgt.distanceTo(X[ha]) * scale; st[S + 'palm'] = v1.copy(Rs.palm).applyQuaternion(hq).add(X[ha]).distanceTo(g) * scale;
    const cu = left ? (pistol ? [.9, 1.1, .6] : [.55, .75, .5]) : [1.05, 1.25, .75];
    for (let f = 1; f < 5; f++) { let a = 0; for (let k = 0; k < 3; k++) { const j = I[S + 'Finger' + f + (k || '')]; a += !left && f === 1 ? [.35, .55, .35][k] : cu[k] * (1 + (f - 2.5) * .05); fk(j); W[j].copy(hq).multiply(q1.setFromAxisAngle(Rs.axis, a)); } }
    let a = 0; for (let k = 0; k < 3; k++) { const j = I[S + 'Finger0' + (k || '')]; a += left && !pistol ? .2 : [.45, .35, .4][k]; fk(j); W[j].copy(hq).multiply(q1.setFromAxisAngle(Rs.thAxis, a)); }
  }
  function commit() { for (let j = 0; j < NJ; j++) { const p = A.P[j]; if (p < 0) { bones[j].position.copy(X[j]); bones[j].quaternion.copy(W[j]); } else bones[j].quaternion.copy(W[p]).invert().multiply(W[j]); } }

  function dropGun(dir) {
    if (!gun) return; const m = gd.muzzle, s = gd.stock; gunBody = { v: V(st.vx, 0, st.vz).multiplyScalar(.6 / sxz).addScaledVector(dir, .7), w: V((Math.random() - .5) * 3, (Math.random() - .5) * 3, (Math.random() - .5) * 4), t: 0, done: false, pts: [m.clone(), s.clone(), gd.rightGrip.clone().add(V(0, -.05, 0)), gd.sight.clone(), V(.03, m.y, (m.z + s.z) / 2), V(-.03, m.y, (m.z + s.z) / 2)] }; gunBody.v.y = .5;
  }
  function stepGun(dt) {
    const g = gunBody; if (!g || g.done) return; g.t += dt; let n = Math.min(6, Math.ceil(dt / .008)); const h = Math.min(dt, .05) / n;
    while (n--) {
      g.v.y -= 9.81 / scale * h; gun.position.addScaledVector(g.v, h); const wl = g.w.length(); if (wl > 1e-4) gun.quaternion.premultiply(q1.setFromAxisAngle(v1.copy(g.w).divideScalar(wl), wl * h)).normalize();
      let low = 0, c = 0; for (const p of g.pts) { v1.copy(p).applyQuaternion(gun.quaternion); const y = gun.position.y + v1.y - .012; if (y < 0) { low = Math.min(low, y); c++; v2.copy(g.w).cross(v1).add(g.v); if (v2.y < 0) { const j = -v2.y * 1.18 / (1 + (v1.x * v1.x + v1.z * v1.z) / .03); g.v.y += j; g.w.add(v3.set(-v1.z, 0, v1.x).multiplyScalar(-j / .03 * -1).multiplyScalar(-1).negate()); } } }
      if (c) { gun.position.y -= low; g.v.x *= 1 - 6 * h; g.v.z *= 1 - 6 * h; g.w.multiplyScalar(1 - 7 * h); v1.set(1, 0, 0).applyQuaternion(gun.quaternion); // topple onto its side
        v2.set(0, Math.sign(v1.y) || 1, 0); v3.crossVectors(v1, v2); g.w.addScaledVector(v3, 22 * h); }
    }
    if (g.t > 1.3 && g.v.length() < .25 && g.w.length() < .9 || g.t > 3) g.done = true;
  }

  const api = {
    object, get dead() { return !!rag; }, cls, get debug() { return { st, feet, X, W, scale, sxz, bones, gun, rag }; },
    /** object.position / rotation.y are owned by the caller and must be set before this call */
    update(dt, s = {}) {
      dt = Math.min(dt, .1); const visible = object.visible;
      if (rag) { if (s.alive === true && s.revive) api.revive(); else { stepGun(dt); if (rag.update(dt)) { const all = () => { for (let j = 0; j < NJ; j++) if (A.P[j] >= 0) fk(j); }; all(); X[I.Pelvis].addScaledVector(v4.subVectors(rag.p[5], X[I.Neck]), .6); all(); commit(); } return; } }
      if (s.alive === false) { api.die(lastDir); return; }
      if (s.weapon && s.weapon !== gunId) setGun(s.weapon);
      const yaw = object.rotation.y, moved = Math.hypot(object.position.x - px.x, object.position.z - px.z) > .8; px.copy(object.position); st.yaw = yaw;
      const c = Math.cos(yaw), n = Math.sin(yaw), v = s.v || [0, 0], lx = v[0] * c - v[1] * n, lz = v[0] * n + v[1] * c;
      const ay = clamp(wrap((s.aimYaw ?? yaw) - yaw), -1.45, 1.45), low = s.state ? (LOW.has(s.state) && st.forceAim <= 0 ? 1 : 0) : 0, first = !st.init;
      if (first || moved) { st.init = true; st.vx = lx; st.vz = lz; st.aim = ay; st.apit = s.aimPitch || 0; st.cr = s.crouch || 0; st.lean = s.lean || 0; st.low = low; st.py = null; for (const f of feet) { f.stepT = 1; f.lock = false; f.off.set(0, 0, 0); f.yoff = 0; } for (let k = 0; k < 2; k++) { const b0 = B[I[(k ? 'R_' : 'L_') + 'Foot']]; toWorld(v1.set(b0.x, 0, k ? .14 : -.16), feet[k].pos); feet[k].yaw = yaw; feet[k].h = 0; } }
      else { st.vx = damp(st.vx, lx, 14, dt); st.vz = damp(st.vz, lz, 14, dt); st.aim = damp(st.aim, ay, 18, dt); st.apit = damp(st.apit, clamp(s.aimPitch || 0, -1.1, 1.1), 18, dt); st.cr = damp(st.cr, clamp(s.crouch || 0, 0, 1), 9, dt); st.lean = damp(st.lean, clamp(s.lean || 0, -1, 1), 9, dt); st.low = damp(st.low, low, low ? 4 : 9, dt); }
      st.sp = Math.hypot(st.vx, st.vz); st.t += dt; st.forceAim -= dt; st.acc += dt;
      if (lod && !first) { const per = lod === 1 ? 1 / 24 : 1 / 12; if (st.acc < per) return; } const h = Math.min(st.acc, .15); st.acc = 0;
      spring(rec, 'z', 'vz', 420, 30, h); spring(rec, 'p', 'vp', 260, 24, h); spring(rec, 'r', 'vr', 260, 22, h);
      spring(hit, 'x', 'vx', 95, 11, h); spring(hit, 'z', 'vz', 95, 11, h); spring(hit, 'hx', 'hvx', 130, 12, h); spring(hit, 'hz', 'hvz', 130, 12, h); spring(hit, 'tw', 'vtw', 95, 11, h); hit.y0 = Math.min(.09, Math.hypot(hit.x, hit.z) * .22);
      locomotion(h, s, moved); if (visible || first) pose(h, s);
    },
    /** dir: world/arena-space travel direction of the bullet */
    hit(dir, head) {
      if (rag) return; lastDir = localDir(dir).clone(); const l = lastDir, k = head ? 3.2 : 4.6; hit.vx += l.x * k; hit.vz += l.z * k; hit.vtw += (Math.random() - .5) * 5; const hk = head ? 9 : 2.5; hit.hvx += l.x * hk; hit.hvz += l.z * hk;
    },
    die(dir) {
      if (rag) return; const l = dir && dir !== lastDir ? localDir(dir).clone() : lastDir.clone(); if (!st.init) api.update(1 / 60, {});
      const c = Math.cos(st.yaw || 0), n = Math.sin(st.yaw || 0); const loc = (solids || []).filter(b => b.kind !== 'floor' && Math.hypot(b.cx - px.x, b.cz - px.z) < 3 + Math.hypot(b.w, b.d) / 2 && b.cy - b.h / 2 < 1.8).map(b => { const dx = b.cx - px.x, dz = b.cz - px.z, y = (b.yaw || 0) - (st.yaw || 0); return { cx: (dx * c - dz * n) / sxz, cz: (dx * n + dz * c) / sxz, cy: b.cy / scale, hx: b.w / 2 / sxz, hz: b.d / 2 / sxz, hy: b.h / 2 / scale, c: Math.cos(y), s: Math.sin(y) }; });
      rag = new Ragdoll(A, X, W, V(st.vx, 0, st.vz).divideScalar(sxz), l, loc, 1 / scale); dropGun(l);
    },
    revive() { rag = null; gunBody = null; st.init = false; Object.keys(hit).forEach(k => (hit[k] = 0)); },
    fire() { st.forceAim = 1.2; const k = { pistol: .6, smg: .55, carbine: .8, assault: .85, lmg: .95, shotgun: 1.9, sniper: 2.1 }[gunId] || .8; rec.vz += 1.15 * k; rec.vp += .95 * k; rec.vr += (Math.random() - .5) * .8 * k; hit.hvz += .5 * k; },
    muzzleWorld(o) { gun.updateWorldMatrix(true, false); return o.copy(gd.muzzle).applyMatrix4(gun.matrixWorld); },
    /** current world position of the top of the head / helmet */
    headTop(o) { inner.updateWorldMatrix(true, false); return o.set(0, .262, .012).applyQuaternion(W[I.Head]).add(X[I.Head]).applyMatrix4(inner.matrixWorld); },
    setLOD(n) { n = clamp(n | 0, 0, 2); if (n === lod) return; lod = n; body.geometry = G[n ? 2 : 0]; kit.geometry = G[n ? 3 : 1]; band.visible = n < 2; kit.castShadow = n < 2; if (gear) gear.castShadow = n < 1; },
    dispose() { object.removeFromParent(); skel.dispose(); },
  };
  function localDir(d) { const x = Array.isArray(d) ? d[0] : d?.x || 0, z = Array.isArray(d) ? d[2] : d?.z || 0, c = Math.cos(st.yaw || 0), n = Math.sin(st.yaw || 0); v1.set(x * c - z * n, 0, x * n + z * c); return v1.lengthSq() > 1e-8 ? v1.normalize() : v1.set(0, 0, 1); }
  hit.y0 = 0; return api;
}

/** Real people are seen through the camera: only a thin ring at their feet. Labels live in js/ui/markers.js */
export function createRemotePlayer({ team = null } = {}) {
  const c = team === 'A' ? 0x6f93ad : team === 'B' ? 0xa8584c : 0xb5ad94, object = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(.285, .3, 56).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: .55, depthWrite: false, toneMapped: false })); ring.position.y = .012; object.add(ring); let init = false;
  return { object, update(dt, s) { const show = !!s && s.alive !== false && s.conn !== false && !!s.p; object.visible = show; if (!show) { init = false; return; } const k = init ? 1 - Math.exp(-dt * 16) : 1; init = true; object.position.x += (s.p[0] - object.position.x) * k; object.position.z += (s.p[2] - object.position.z) * k; object.position.y = 0; }, dispose() { object.removeFromParent(); ring.geometry.dispose(); ring.material.dispose(); } };
}
export { loadChar, hasModel };
