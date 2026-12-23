// Pooled combat effects. All positions are arena-local (metres, floor y=0).
import * as THREE from 'three';
const V3 = THREE.Vector3, toV = (p) => (p?.isVector3 ? p : new V3(...(Array.isArray(p) ? p : [p?.x || 0, p?.y || 0, p?.z || 0]))), rnd = (a, b) => a + Math.random() * (b - a);
function tex(n, draw) { const c = document.createElement('canvas'); c.width = c.height = n; draw(c.getContext('2d'), n); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const blob = (g, x, y, r, c, a) => { const k = g.createRadialGradient(x, y, 0, x, y, r); k.addColorStop(0, `rgba(${c},${a})`); k.addColorStop(.45, `rgba(${c},${a * .45})`); k.addColorStop(1, `rgba(${c},0)`); g.fillStyle = k; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
const flashTex = () => tex(128, (g, n) => { // irregular gas burst: soft core with short uneven tongues
  g.globalCompositeOperation = 'lighter'; const c = n / 2, k = 5 + (Math.random() * 3 | 0), o = Math.random() * 6;
  for (let i = 0; i < k; i++) { const a = o + i / k * 6.283 + rnd(-.3, .3), L = rnd(.16, .40) * n; for (let j = 0; j < 9; j++) { const t = j / 9; blob(g, c + Math.cos(a) * L * t + rnd(-1.5, 1.5), c + Math.sin(a) * L * t + rnd(-1.5, 1.5), (1 - t) * n * .11 + 2, t < .4 ? '255,214,150' : '255,140,60', .34 * (1 - t * .7)); } }
  blob(g, c, c, n * .20, '255,240,210', .95); blob(g, c, c, n * .46, '255,130,50', .16);
});
const smokeTex = () => tex(128, (g, n) => { for (let i = 0; i < 34; i++) { const a = Math.random() * 6.3, r = Math.random() ** .7 * n * .27; blob(g, n / 2 + Math.cos(a) * r, n / 2 + Math.sin(a) * r, rnd(.09, .2) * n, '255,255,255', .16); } });
const holeTex = (wood) => tex(128, (g, n) => {
  const c = n / 2, pale = wood ? '140,116,88' : '205,198,186';
  for (let i = 0; i < 46; i++) { const a = Math.random() * 6.3, r = Math.abs(rnd(-1, 1) * rnd(.4, 1)) * n * .30; blob(g, c + Math.cos(a) * r, c + Math.sin(a) * r, rnd(3, 9), pale, .34); }
  g.fillStyle = `rgba(${wood ? '74,58,42' : '150,144,134'},.9)`; g.beginPath(); for (let i = 0; i <= 18; i++) { const a = i / 18 * 6.283, r = n * rnd(.12, .19); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); } g.fill();
  if (!wood) { g.strokeStyle = 'rgba(60,56,50,.5)'; for (let i = 0; i < 6; i++) { let a = Math.random() * 6.3, r = n * .12; g.lineWidth = rnd(.6, 1.5); g.beginPath(); g.moveTo(c + Math.cos(a) * r, c + Math.sin(a) * r); for (let j = 0; j < 4; j++) { a += rnd(-.25, .25); r += rnd(2, 8); g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); } g.stroke(); } }
  blob(g, c, c, n * .13, '14,12,10', 1); blob(g, c, c, n * .09, '4,4,4', 1); blob(g, c, c, n * .075, '0,0,0', 1);
});

export function createFX(root, camera) {
  const G = new THREE.Group(); G.name = 'fx'; root.add(G);
  let q = 2, si = 0, di = 0, ci = 0, fi = 0, shi = 0, chi = 0, lightT = 0; const eject = [];
  const fl = [flashTex(), flashTex(), flashTex(), flashTex()], sm = [smokeTex(), smokeTex()], hole = { wall: [holeTex(false), holeTex(false)], wood: [holeTex(true)] };
  const light = new THREE.PointLight(0xffb066, 0, 5, 2); G.add(light);
  const mkSprite = (map, blending) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending, transparent: true, depthWrite: false, opacity: 0 })); s.visible = false; G.add(s); return s; };
  const flashes = Array.from({ length: 6 }, () => ({ s: mkSprite(fl[0], THREE.AdditiveBlending), t: 1 })), puffs = Array.from({ length: 40 }, () => ({ s: mkSprite(sm[0], THREE.NormalBlending), t: 1, life: 0, v: new V3() }));
  const dg = new THREE.PlaneGeometry(1, 1), decals = Array.from({ length: 48 }, () => { const m = new THREE.Mesh(dg, new THREE.MeshStandardMaterial({ map: hole.wall[0], transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); m.visible = false; m.userData.t = 0; G.add(m); return m; });
  const chipN = 40, chips = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(.006), new THREE.MeshStandardMaterial({ color: 0x9a948a, roughness: 1 }), chipN), cs = Array.from({ length: chipN }, () => ({ p: new V3(0, -9, 0), v: new V3(), t: 9, e: new THREE.Euler() })); chips.frustumCulled = false; G.add(chips);
  const N = 26, prof = [[0, 0], [.0043, 0], [.0047, .0008], [.0047, .0014], [.0040, .002], [.0040, .003], [.0047, .0036], [.0046, .0175], [.0034, .0205], [.0033, .0235], [.0027, .0235], [.0026, .019]].map(([x, y]) => new THREE.Vector2(x, y - .012));
  const mkIM = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, N); m.frustumCulled = false; G.add(m); return m; };
  const brass = mkIM(new THREE.LatheGeometry(prof, 12), new THREE.MeshStandardMaterial({ color: 0xb48a3c, metalness: 1, roughness: .34 })), hull = mkIM(new THREE.CylinderGeometry(.0093, .0093, .062, 14), new THREE.MeshStandardMaterial({ color: 0x6e1512, roughness: .5 }));
  const sh = Array.from({ length: N }, () => ({ p: new V3(0, -9, 0), v: new V3(), w: new V3(), q: new THREE.Quaternion(), t: 99, k: 1, hull: false, rest: true }));
  const tr = Array.from({ length: 10 }, () => { const m = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); m.visible = false; G.add(m); return { m, a: new V3(), d: new V3(), L: 0, x: 0, on: false }; });
  const M = new THREE.Matrix4(), S = new V3(), A = new V3(), B = new V3(), C = new V3(), Q = new THREE.Quaternion(), Z = new V3(0, 0, 1), camL = new V3();
  M.makeScale(0, 0, 0); for (let i = 0; i < N; i++) { brass.setMatrixAt(i, M); hull.setMatrixAt(i, M); } for (let i = 0; i < chipN; i++) chips.setMatrixAt(i, M);
  const puff = (p, v, s0, s1, life, col, op) => { if (!q && Math.random() < .5) return; const o = puffs[si = (si + 1) % puffs.length]; o.s.material.map = sm[si & 1]; o.s.material.color.set(col); o.s.material.rotation = Math.random() * 6.3; o.s.position.copy(p); o.v.copy(v); Object.assign(o, { t: 0, life, s0, s1, op, spin: rnd(-.7, .7) }); o.s.scale.setScalar(s0); o.s.visible = true; };
  const local = (o) => (o?.isObject3D ? root.worldToLocal(o.getWorldPosition(new V3())) : toV(o));
  const eye = () => root.worldToLocal(camL.setFromMatrixPosition(camera.matrixWorld));
  const api = {
    /** o: Object3D or arena-local position; opt.self = own weapon (smaller, never occluded) */
    muzzleFlash(o, weaponId, opt = {}) {
      const p = local(o).clone(), big = { sniper: 1.35, shotgun: 1.45, lmg: 1.1, pistol: .7, smg: .75 }[weaponId] || 1, self = !!opt.self, f = flashes[fi++ % flashes.length], m = f.s.material;
      m.map = fl[Math.random() * 4 | 0]; m.rotation = Math.random() * 6.3; m.opacity = f.o = self ? .85 : 1; m.depthTest = !self; f.s.renderOrder = self ? 60 : 5; f.s.position.copy(p); f.s.scale.setScalar(big * rnd(.8, 1.2) * (self ? .23 : .26)); f.t = 0; f.s.visible = true;
      if (self) eject.push([{ shotgun: .34, sniper: .55 }[weaponId] || .02, weaponId]); // own casing, timed with the action
      light.position.copy(p); light.intensity = q ? (self ? .22 : 1.5) * big : 0; lightT = .045; const dir = p.clone().sub(eye()).normalize();
      for (let i = 0; i < (self ? 1 : 2); i++) puff(p, (self ? B.copy(dir).multiplyScalar(.5) : B.set(rnd(-.2, .2), .1, rnd(-.2, .2))).add(C.set(rnd(-.08, .08), .12, rnd(-.08, .08))), .05 * big, .34 * big, rnd(.35, .7), 0xb9b6b0, self ? .10 : .2);
    },
    _eject(id) { const vm = camera.getObjectByName('viewmodel')?.userData.api; if (!vm || vm.weaponId !== id) return; const e = new THREE.Quaternion(), p = vm.getEjectorWorld(new V3(), e); root.getWorldQuaternion(Q); e.premultiply(Q.invert()); api.shell(root.worldToLocal(p), e.clone(), id); },
    tracer(a, b) { const t = tr[di++ % tr.length]; t.a.copy(toV(a)); t.d.copy(toV(b)).sub(t.a); t.L = t.d.length(); if (t.L < .6) return; t.d.divideScalar(t.L); t.x = .2; t.on = t.first = true; },
    impact(p, n, kind) {
      p = toV(p).clone(); n = toV(n || [0, 1, 0]).clone().normalize(); const wood = /mesa|armario|movel|porta/.test(kind || ''), soft = kind === 'sofa', col = wood ? 0x9c7c58 : soft ? 0x8a857c : 0xc9c3b7;
      for (let i = 0; i < (q ? 4 : 2); i++) puff(p, A.copy(n).multiplyScalar(rnd(.3, 1.1)).add(B.set(rnd(-.25, .25), rnd(-.05, .3), rnd(-.25, .25))), .03, rnd(.18, .34), rnd(.35, .8), col, .42);
      const d = decals[ci++ % decals.length], set = wood ? hole.wood : hole.wall; d.material.map = set[Math.random() * set.length | 0]; d.material.opacity = soft ? .55 : 1; d.position.copy(p).addScaledVector(n, .004); d.quaternion.setFromUnitVectors(Z, n); d.rotateZ(Math.random() * 6.3); d.scale.setScalar(rnd(.065, .09) * (soft ? .5 : 1)); d.visible = true; d.userData.t = 0;
      if (q) for (let i = 0; i < 5; i++) { const c = cs[chi++ % chipN]; c.p.copy(p); c.v.copy(n).multiplyScalar(rnd(.8, 2.4)).add(A.set(rnd(-.9, .9), rnd(0, 1.4), rnd(-.9, .9))); c.t = 0; c.e.set(rnd(0, 6), rnd(0, 6), 0); }
    },
    bodyHit(p) { p = toV(p); A.copy(eye()).sub(p).normalize(); const o = p.clone().addScaledVector(A, .12), d = A.clone(); for (let i = 0; i < 3; i++) puff(o, B.copy(d).multiplyScalar(rnd(.1, .6)).add(S.set(rnd(-.3, .3), rnd(0, .3), rnd(-.3, .3))), .04, rnd(.16, .28), rnd(.25, .5), i ? 0x8d8676 : 0x5d574b, .5); },
    /** p, quat: ejection port in arena space; the case leaves to the right (+X of quat). */
    shell(p, quat, weaponId) {
      const s = sh[shi++ % N]; Q.copy(quat?.isQuaternion ? quat : new THREE.Quaternion(...(quat || [0, 0, 0, 1]))); s.p.copy(toV(p)); s.v.set(rnd(1.4, 2.3), rnd(.9, 1.6), rnd(.1, .6)).applyQuaternion(Q); s.w.set(rnd(-14, 14), rnd(-22, 22), rnd(-10, 10)); s.q.copy(Q).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)));
      s.t = 0; s.rest = false; s.hull = weaponId === 'shotgun'; s.k = { pistol: .85, smg: .85, sniper: 2.1, lmg: 1.7, assault: 1.35, carbine: 1.35 }[weaponId] || 1;
    },
    setQuality(n) { q = n; },
    clear() { decals.forEach((d) => (d.visible = false)); puffs.forEach((o) => { o.s.visible = false; }); },
    dispose() { G.removeFromParent(); G.traverse(o => { o.geometry?.dispose(); for (const m of [].concat(o.material || [])) { m.map?.dispose(); m.dispose(); } o.dispose?.(); }); },
    update(dt) {
      for (let i = eject.length - 1; i >= 0; i--) if ((eject[i][0] -= dt) <= 0) api._eject(eject.splice(i, 1)[0][1]);
      lightT -= dt; light.intensity = lightT <= 0 ? 0 : light.intensity * .7;
      for (const f of flashes) if (f.s.visible) { f.t += dt; if (f.t > .042) f.s.visible = false; else f.s.material.opacity = f.o * (1 - f.t / .06); }
      for (const o of puffs) if (o.s.visible) { o.t += dt; const k = o.t / o.life; if (k >= 1) { o.s.visible = false; continue; } o.s.position.addScaledVector(o.v, dt); o.v.multiplyScalar(Math.exp(-3.2 * dt)); o.v.y += .12 * dt; o.s.scale.setScalar(o.s0 + (o.s1 - o.s0) * (1 - (1 - k) ** 2)); o.s.material.opacity = o.op * (1 - k) ** 1.6 * Math.min(1, k * 12); o.s.material.rotation += o.spin * dt; }
      for (const d of decals) if (d.visible && (d.userData.t += dt) > 28) { d.material.opacity -= dt * .5; if (d.material.opacity <= 0) d.visible = false; }
      eye();
      for (const t of tr) if (t.on) { if (!t.first) t.x += 260 * dt; t.first = false; const s = t.x, e = Math.min(t.L, t.x + 1.6); if (s >= t.L) { t.on = false; t.m.visible = false; continue; } A.copy(t.a).addScaledVector(t.d, (s + e) / 2); B.copy(camL).sub(A).normalize(); C.crossVectors(B, t.d); if (C.lengthSq() < 1e-5) C.set(0, 1, 0); C.normalize(); B.crossVectors(t.d, C); M.makeBasis(t.d, C, B); t.m.position.copy(A); t.m.quaternion.setFromRotationMatrix(M); t.m.scale.set(e - s, .0045 + A.distanceTo(camL) * .0011, 1); t.m.material.opacity = .42; t.m.visible = true; }
      let dirty = false;
      for (let i = 0; i < chipN; i++) { const c = cs[i]; if (c.t > 1.4) continue; dirty = true; c.t += dt; c.v.y -= 9.8 * dt; c.p.addScaledVector(c.v, dt); if (c.p.y < .004) { c.p.y = .004; c.v.y *= -.25; c.v.x *= .5; c.v.z *= .5; } c.e.x += 9 * dt; Q.setFromEuler(c.e); chips.setMatrixAt(i, M.compose(c.p, Q, S.setScalar(c.t > 1.35 ? 0 : 1 - c.t * .4))); }
      if (dirty) chips.instanceMatrix.needsUpdate = true; dirty = false;
      for (let i = 0; i < N; i++) { const s = sh[i]; if (s.t > 14) { if (s.p.y > -5) { s.p.y = -9; M.makeScale(0, 0, 0); brass.setMatrixAt(i, M); hull.setMatrixAt(i, M); dirty = true; } continue; } s.t += dt; if (s.rest) continue; dirty = true;
        s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); const wl = s.w.length(); if (wl > .01) { Q.setFromAxisAngle(A.copy(s.w).divideScalar(wl), wl * dt); s.q.premultiply(Q); }
        const r = s.hull ? .0095 : .0048 * s.k; if (s.p.y < r) { s.p.y = r; if (Math.abs(s.v.y) > .35) { api.onShellBounce?.(s.p); s.v.y *= -rnd(.28, .42); s.v.x *= .65; s.v.z *= .65; s.w.multiplyScalar(.6).add(A.set(rnd(-5, 5), rnd(-5, 5), rnd(-5, 5))); } else { s.rest = true; s.q.setFromEuler(new THREE.Euler(Math.PI / 2, 0, Math.random() * 6.3)); } }
        M.compose(s.p, s.q, S.setScalar(s.hull ? 1 : s.k)); (s.hull ? hull : brass).setMatrixAt(i, M); (s.hull ? brass : hull).setMatrixAt(i, M.makeScale(0, 0, 0)); }
      if (dirty) { brass.instanceMatrix.needsUpdate = true; hull.instanceMatrix.needsUpdate = true; }
    },
  };
  return api;
}
