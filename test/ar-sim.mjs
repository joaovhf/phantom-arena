// sim tier, occlusion, two-point maths, marker maths, mapper. node test/ar-sim.mjs
import { createRequire } from 'module'; import path from 'path'; import { fileURLToPath } from 'url'; import { serve } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright'), dir = path.dirname(fileURLToPath(import.meta.url)), PORT = 8191;
const srv = await serve(PORT), b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 800, height: 600 } }); let bad = 0;
pg.on('console', (m) => { if (/error|warn/.test(m.type()) && !/GPU stall/.test(m.text())) console.log('  [page]', m.text().slice(0, 300)); }); pg.on('pageerror', (e) => { bad++; console.log('  [pageerror]', e.message, e.stack?.slice(0, 400)); });
const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? 'PASS' : 'FAIL', n, x); };
await pg.goto(`http://localhost:${PORT}/test/ar-page.html`); await pg.waitForFunction('window.READY');

// ---- marker pose maths ----
let r = await pg.evaluate(() => {
  let seed = 5; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.2832 * rnd()); const out = { floor: { p: 0, y: 0, wrong: 0 }, wall: { p: 0, y: 0, wrong: 0 } }, N = 200, size = 0.15;
  for (const type of ['floor', 'wall']) for (let i = 0; i < N; i++) {
    const yaw = rnd() * 6.28 - 3.14, M = new THREE.Vector3(rnd() * 2 - 1, type === 'floor' ? 0 : 1.2, rnd() * 2 - 1), cam = new THREE.PerspectiveCamera(), d = 0.7 + rnd() * 1.1;
    const nrm = new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw + (rnd() - 0.5) * 1.6);
    if (type === 'floor') cam.position.set(M.x + (rnd() - 0.5) * 1.4, 0.8 + rnd() * 0.7, M.z + (rnd() - 0.5) * 1.4); else cam.position.copy(M).addScaledVector(nrm, d).add(new THREE.Vector3(0, rnd() * 0.5 - 0.1, 0));
    cam.lookAt(M); cam.rotateZ((rnd() - 0.5) * 0.6); cam.updateMatrixWorld(true); const K = { fx: 760, fy: 760, cx: 480, cy: 270, cam: cam.matrixWorld.clone() }, h = size / 2, R = new THREE.Matrix4().makeRotationY(yaw).setPosition(M);
    const P = (type === 'floor' ? [[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h]] : [[-h, h, 0], [h, h, 0], [h, -h, 0], [-h, -h, 0]]).map((p) => { const v = new THREE.Vector3(...p).applyMatrix4(R).applyMatrix4(cam.matrixWorldInverse); return { x: K.cx + K.fx * v.x / -v.z + g() * 0.25, y: K.cy - K.fy * v.y / -v.z + g() * 0.25 }; });
    const s = C.solveMarker(P, K, size); if (!s || s.type !== type) { out[type].wrong++; continue; } out[type].p += s.t.clone().add(cam.position).distanceTo(M) / N; out[type].y += Math.abs(Math.atan2(Math.sin(s.yaw - yaw), Math.cos(s.yaw - yaw))) * 57.3 / N;
  } return out;
});
for (const t of ['floor', 'wall']) ok(`marker maths ${t}, 0.25 px noise, 200 poses`, r[t].p < 0.02 && r[t].y < 1.5 && r[t].wrong < 5, `mean pos err ${(r[t].p * 1000).toFixed(1)} mm, yaw ${r[t].y.toFixed(2)} deg, wrong hypothesis ${r[t].wrong}/200`);

// ---- two phones, different tracking origins, same physical points ----
r = await pg.evaluate(async () => {
  const phones = []; const Aw = new THREE.Vector3(1.2, 0, -2.3), Bw = new THREE.Vector3(-0.9, 0, -4.1), probe = new THREE.Vector3(2.5, 1.1, -6), res = [];
  for (const [yaw, x, y, z] of [[0.7, 3, 0, 1], [-2.4, -5, -1.38, 2.2]]) { // tracking<-world of each phone
    const T = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z), s = await mk('sim', { lights: false }); s.floorY = y; s.sim.collide = false; s.start(() => {}); await frames(2); const cal = new C.Calibrator(s);
    for (const w of [Aw, Bw]) { const t = w.clone().applyMatrix4(T), c = t.clone().add(new THREE.Vector3(0.5, 1.45, 0.9)); s.sim.p = c.toArray(); const d = t.clone().sub(c).normalize(); s.sim.yaw = Math.atan2(-d.x, -d.z); s.sim.pitch = Math.asin(d.y); await frames(2); await new Promise((r) => setTimeout(r, 450)); const q = cal.tapPoint(); if (!q.ok) throw new Error(q.error); }
    phones.push(probe.clone().applyMatrix4(T).applyMatrix4(cal.result.matrix.clone().invert())); res.push(cal.result.distance); s.stop();
  }
  return { gap: phones[0].distanceTo(phones[1]), d: res, true: Aw.distanceTo(Bw), a: phones[0].toArray() };
});
ok('two sessions agree on a third point', r.gap < 0.02, `gap ${(r.gap * 1000).toFixed(3)} mm; AB ${r.d.map((v) => v.toFixed(4))} true ${r.true.toFixed(4)}`);

// ---- mapper ----
r = await pg.evaluate(async () => {
  const s = await mk('sim', { lights: false }); s.start(() => {}); await frames(2); const m = new M.RoomMapper(s), out = {};
  m.addWallPoint([0, 0]); m.addWallPoint([4, 0.12]); m.addWallPoint([4.1, -3.05]); m.addWallPoint([0.05, -3]); out.close = m.addWallPoint([0.1, -0.12]); out.walls = m.toMap().walls.map((w) => [...w.a, ...w.b]);
  out.d1 = m.addDoor([1.2, 0.1]); out.d2 = m.addDoor([2.1, -0.05]); m.addBox([1, -1], { kind: 'mesa' }); m.addBox([2.2, -1], { kind: 'mesa' }); out.box = m.addBox([1.5, -1.7], { kind: 'mesa' }).box; m.addColumn([3, -2]);
  const n = m.toMap(); out.counts = [n.walls.length, n.boxes.length]; m.undo(); out.undo = m.toMap().boxes.length; const j = JSON.stringify(m.toMap()); m.clear(); m.fromMap(JSON.parse(j)); out.round = JSON.stringify(m.toMap()) === j;
  m.clear(); out.auto = m.addAutoPlanes([{ orientation: 'vertical', label: '', polygon: [[0.1, 0, 0], [3.8, 0, 0], [3.8, 2.4, 0], [0.1, 2.4, 0]] }, { orientation: 'vertical', label: '', polygon: [[4, 0, 0.2], [4, 0, 3], [4, 2.4, 3], [4, 2.4, 0.2]] }, { orientation: 'horizontal', label: '', polygon: [[1, 0.74, 1], [2.2, 0.74, 1], [2.2, 0.74, 1.6], [1, 0.74, 1.6]] }, { orientation: 'horizontal', label: 'floor', polygon: [[0, 0, 0], [4, 0, 0], [4, 0, 3]] }]); out.am = m.toMap(); m.dispose(); s.stop(); return out;
});
ok('mapper: loop closes, orthogonal', r.close.closed && r.walls.length === 4 && r.walls.slice(0, 2).every((w, i) => { const v = r.walls[i + 1], a = [w[2] - w[0], w[3] - w[1]], q = [v[2] - v[0], v[3] - v[1]]; return Math.abs((a[0] * q[0] + a[1] * q[1]) / Math.hypot(...a) / Math.hypot(...q)) < 0.002; }), JSON.stringify(r.walls)); ok('mapper: door', r.d2.ok && Math.abs(r.d2.door.w - 0.9) < 0.02 && Math.abs(r.d2.door.s - 1.2) < 0.02, JSON.stringify(r.d2.door));
ok('mapper: box', Math.abs(r.box.w - 1.2) < 0.01 && Math.abs(r.box.d - 0.7) < 0.01 && Math.abs(r.box.z + 1.35) < 0.01, JSON.stringify(r.box)); ok('mapper: undo / roundtrip', r.counts[1] === 2 && r.undo === 1 && r.round); ok('mapper: auto planes', r.auto.walls === 2 && r.auto.boxes === 1 && r.am.walls[0].b[0] === 4 && r.am.walls[1].a[1] === 0, JSON.stringify(r.am));

// ---- occlusion: red = wall-hidden, green = in door, blue = behind table (lower half hidden), white view model ----
await pg.evaluate(async () => {
  const s = await mk('sim'); const map = { v: 1, name: 't', walls: [{ id: 'w1', a: [-3, -3], b: [3, -3], h: 2.6, t: 0.12, doors: [{ s: 3.2, w: 0.9, h: 2.1 }] }], boxes: [{ id: 'b1', x: -1.3, z: -1.9, yaw: 0, w: 1.3, d: 0.6, h: 0.75, kind: 'mesa' }], bounds: null };
  s.setArena(new THREE.Matrix4().makeRotationY(0.5).setPosition(1, 0, 2)); s.setWorldMap(map); s.sim.p = [0.1, 1.5, 0.9]; s.sim.yaw = 0; s.sim.pitch = -0.12;
  const add = (c, x, z, h = 1.8) => { const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, h - 0.44, 8, 20), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, h / 2, z); m.castShadow = true; s.arenaRoot.add(m); return m; };
  window.R = add(0xff0000, -1.4, -4.6); window.G = add(0x00ff00, 0.6, -4.1); window.B = add(0x0000ff, -1.3, -2.55); window.Rw = add(0xff0000, 2.2, -4);
  const gun = new THREE.Group(); const gm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.6), new THREE.MeshBasicMaterial({ color: 0xff00ff })); gun.add(gm); gun.position.set(0.12, -0.12, -0.45); s.attachViewModel(gun); window.gun = gun; s.start(() => {}); await frames(5);
});
const count = () => pg.evaluate(() => { const c = renderer.domElement, g = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }).getContext('2d'); g.drawImage(c, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data, n = { r: 0, g: 0, b: 0, m: 0 }; for (let i = 0; i < d.length; i += 4) { const [r, q, b] = [d[i], d[i + 1], d[i + 2]]; if (d[i + 3] < 200) continue; if (r > 120 && q < 70 && b < 70) n.r++; else if (q > 120 && q - b > 90 && r < 190 && b < 130) n.g++; else if (b > 120 && r < 70 && q < 70) n.b++; else if (r > 120 && b > 120 && q < 70) n.m++; } return n; });
const vis = await count(); await pg.screenshot({ path: dir + '/shots/ar-sim-room.png' });
await pg.evaluate(async () => { s.sim.showRoom = false; scene.background = null; renderer.setClearColor(0, 0); document.body.style.background = '#667'; await frames(4); }); const inv = await count(); await pg.screenshot({ path: dir + '/shots/ar-sim-occluders.png' });
await pg.evaluate(async () => { s.setOccluderDebug(true); await frames(3); }); await pg.screenshot({ path: dir + '/shots/ar-sim-debug.png' });
await pg.evaluate(async () => { s.setOccluderDebug(false); s.occ.lines.visible = false; for (const m of s.occ.meshes.children) m.visible = false; await frames(3); }); const none = await count();
ok('invisible occluders: hidden behind wall', inv.r === 0 && none.r > 2000, `red px ${inv.r} vs ${none.r} without occluders`); ok('seen through the door', inv.g > 2000 && inv.g <= none.g, `green ${inv.g} of ${none.g}`); ok('partly hidden by table', inv.b > 1000 && inv.b < none.b * 0.85, `blue ${inv.b} of ${none.b}`);
ok('visible room matches occluders', Math.abs(vis.g - inv.g) < 0.02 * inv.g + 20 && Math.abs(vis.b - inv.b) < 0.02 * inv.b + 20 && vis.r === 0, JSON.stringify({ vis, inv }));
r = await pg.evaluate(async () => { for (const m of s.occ.meshes.children) m.visible = true; s.sim.p = [-1, 1.5, -2.75]; s.sim.collide = false; await frames(3); return 1; }); const close = await count(); ok('view model not cut by a wall 0.2 m away', close.m > 0.98 * inv.m, `magenta ${close.m} vs ${inv.m}`);
r = await pg.evaluate(() => { const p = s.playerPose(); return p.p; }); ok('playerPose in arena space', Math.hypot(r[0] + 1, r[1] - 1.5, r[2] + 2.75) < 1e-6, r.map((v) => v.toFixed(3)).join());

// ---- depth-sensing pass with a synthetic depth image: left half of the view 1 m away, right half 6 m ----
r = await pg.evaluate(async () => {
  for (const m of s.occ.meshes.children) m.visible = false; s.sim.p = [0.1, 1.5, 0.9]; s.sim.pitch = -0.12; await frames(3); const d = new O.DepthOcclusion(); scene.add(d.mesh); const W = 160, H = 90, a = new Uint16Array(W * H); // sensor image is rotated 90 deg against the view, like on a portrait phone
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) a[y * W + x] = (1 - (y + 0.5) / H) < 0.5 ? 1000 : 6000; const m = new THREE.Matrix4().set(0, 1, 0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1);
  d.update({ data: a.buffer, width: W, height: H, rawValueToMeters: 0.001, normDepthBufferFromNormView: { matrix: m.elements } }, camera.projectionMatrix.elements, 'luminance-alpha'); await frames(3); return 1;
}); const dep = await count(); await pg.screenshot({ path: dir + '/shots/ar-depthpass.png' }); ok('depth pass hides what is behind real depth', dep.b === 0 && dep.g > 0 && dep.g >= none.g * 0.9 && dep.m > 0.98 * inv.m, JSON.stringify({ dep, none }));
r = await pg.evaluate(async () => { s.stop(); const g = await mk('sim'); g.sim.yaw = 0.35; g.start(() => {}); await frames(5); return g.state; }); await pg.screenshot({ path: dir + '/shots/ar-sim-generic.png' });
await b.close(); srv.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS'); process.exit(bad ? 1 : 0);
