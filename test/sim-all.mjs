import { ok, totals, stage, goLive, pose, qYaw, DT, createMatch, SAMPLE_MAPS, Human, makeRng } from './sim-lib.mjs';
import { World, BODY_RADIUS } from '../js/sim/world.js';
import { WEAPONS, resolveWeapon, ATTACHMENTS } from '../js/sim/weapons.js';
import { CLASSES, DIFFICULTY } from '../js/sim/bots.js';
const MODES_ = ['survival', 'coop', 'boss', 'objective', 'defense', 'infection', 'ffa', 'team'];
const CLS = Object.keys(CLASSES), avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1), med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1], T0 = Date.now();
const wall = (a, b, doors = []) => ({ id: 'w' + a + b, a, b, h: 2.6, t: 0.12, doors });
const box4 = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const onlySeeds = +(process.argv[2] || 1); // multiplier for number of seeds

{ // ---------------------------------------------------------------- world
  const W = new World({ walls: [wall([-3, -3], [3, -3], [{ s: 2.65, w: 0.7, h: 2.1 }])], boxes: [], bounds: box4(-3, -6, 3, 1) });
  ok(W.solids.length === 3, 'wall split around door incl. lintel');
  ok(W.los([0, 1.5, 0], [0, 1.5, -5]) && !W.los([1, 1.5, 0], [1, 1.5, -5]) && !W.los([0, 2.3, 0], [0, 2.3, -5]), 'LOS: open door, solid wall, lintel');
  const h = W.raycast([1, 1.5, 0], [0, 0, -1], 20); ok(Math.abs(h.t - 2.94) < 1e-6 && Math.abs(h.n[2] - 1) < 1e-6, 'raycast distance and normal', h.t.toFixed(3));
  ok(W.raycast([0, 1, 0], [0, -1, 0], 5).kind === 'floor', 'raycast floor');
  let bad = 0, n = 0; const rng = makeRng(5);
  for (let i = 0; i < 60; i++) { // 0.7 m door in walls of any angle
    const a = rng() * 6.283, c = Math.cos(a), s = Math.sin(a), R = (x, z) => [x * c - z * s, x * s + z * c], ds = rng.range(0.3, 4.9);
    const w = new World({ walls: [wall(R(-3, 0), R(3, 0), [{ s: ds, w: 0.7, h: 2.1 }])], boxes: [], bounds: [R(-3, -3), R(3, -3), R(3, 3), R(-3, 3)] });
    const p = w.findPath(R(0, 2), R(0, -2)); n++; if (!p) { bad++; continue; }
    for (let k = 1; k < p.length; k++) for (let q = 0; q <= 1; q += 0.05) if (w.clearance(p[k - 1][0] + (p[k][0] - p[k - 1][0]) * q, p[k - 1][1] + (p[k][1] - p[k - 1][1]) * q) < 0.235) { bad++; k = 99; break; }
  }
  ok(!bad, '0.7 m doors passable at any wall angle, smoothed path keeps clearance', `${n - bad}/${n}`);
}
{ // ---------------------------------------------------------------- wall isolation
  const map = { walls: [wall([-3, -3], [3, -3])], boxes: [], bounds: box4(-3, -6, 3, 2) }; let known = 0, shots = 0, diff = 0, runs = 0;
  for (let seed = 1; seed <= 20 * onlySeeds; seed++) {
    const run = (px, pz) => { const m = stage(map, { seed, difficulty: seed % 5 }); pose(m, 'p1', px, pz); goLive(m); for (let i = 0; i < 3; i++) m.spawnBot(CLS[(seed + i) % 7], -1.5 + i * 1.5, -4.6, 0); const tr = [];
      for (let i = 0; i < 900; i++) { if (i % 2) pose(m, 'p1', px + Math.sin(i / 40) * 0.5, pz); m.step(DT); for (const b of m.bots) { known += b.contacts.size; tr.push(b.x, b.z, b.aimYaw); } }
      shots += m.drainEvents().filter((e) => e.e === 'shot' || e.e === 'hit').length; return tr; };
    const A = run(-2, 0), B = run(2, 1); runs++; if (A.some((v, i) => v !== B[i])) diff++;
  }
  ok(!known && !shots, 'bots behind a wall never learn position, never shoot', `${runs * 2} runs x 30 s`);
  ok(!diff, 'bot behaviour is bit-identical wherever the hidden player stands (no leak)', `${runs - diff}/${runs}`);
  // gunshot only gives an approximate position
  const errs = []; for (let s = 1; s < 60; s++) { const m = stage(map, { seed: s }); pose(m, 'p1', 0, 0); goLive(m); const b = m.spawnBot('assault', 0, -5, 0); m.input('p1', { t: 'fire', seq: 1, o: [0, 1.5, 0], d: [0, 0, 1], ads: true }); for (let i = 0; i < 20; i++) { pose(m, 'p1', 0, 0); m.step(DT); } const c = b.contacts.get('p1'); if (c) errs.push(Math.hypot(c.x, c.z)); }
  ok(errs.length > 50 && avg(errs) > 0.4, 'gunshot heard through wall gives position with error', `mean error ${avg(errs).toFixed(2)} m, heard ${errs.length}/59`);
}
{ // ---------------------------------------------------------------- shots vs walls (both ways)
  const map = { walls: [wall([-3, -3], [3, -3])], boxes: [{ id: 'b', x: 0, z: -1.5, w: 1, d: 0.4, h: 0.8, yaw: 0, kind: 'mesa' }], bounds: box4(-3, -6, 3, 2) }; let hits = 0, n = 0, trunc = 0;
  const m = stage(map); pose(m, 'p1', 0, 0); goLive(m); const b = m.spawnBot('heavy', 0, -4, 0); b.step = () => {};
  for (let i = 0; i < 120; i++) { m.players.get('p1').guns[0].ammo = 30; const y = 0.4 + 0.01 * i; pose(m, 'p1', 0, 0); m.input('p1', { t: 'fire', seq: i + 1, o: [0, 1.5, 0], d: ((d) => { const l = Math.hypot(...d); return d.map((v) => v / l); })([Math.sin(i) * 0.03, (y - 1.5) / 4, -1]), ads: true }); for (let k = 0; k < 4; k++) m.step(DT); }
  for (const e of m.drainEvents()) if (e.e === 'shot') { n++; if (e.target) hits++; if (e.end[2] < -2.95) trunc++; }
  ok(n > 100 && !hits && !trunc, 'player shots stop at walls/tables', `${n} shots, 0 through`);
  pose(m, 'p1', 0, -2.75); for (let i = 0; i < 5; i++) m.step(DT); // phone pushed through the virtual wall while the body stays in the room
  const q = [0, 0, 0, 1]; m.input('p1', { t: 'pose', p: [0, 1.5, -3.1], q }); m.input('p1', { t: 'fire', seq: 999, o: [0, 1.5, -3.1], d: [0, 0, -1], ads: true }); ok(!m.drainEvents().some((e) => e.e === 'hit'), 'phone pushed through a virtual wall cannot shoot the other side');
  let bs = 0, bh = 0, cross = 0; // bots forced to shoot at a player behind the wall
  for (let s = 0; s < 6; s++) { const m = stage(map, { seed: s, difficulty: 4 }); pose(m, 'p1', 0.3, 0.5); goLive(m); const b = m.spawnBot('assault', 0, -4, Math.PI); b.think = () => {}; for (let i = 0; i < 300; i++) { pose(m, 'p1', 0.3, 0.5); m.step(DT); if (i % 5 === 0) { b.aimYaw = Math.PI + 0.05; m.botFire(b, b.x, 1.45, b.z, 0.05, 10); } } for (const e of m.drainEvents()) if (e.e === 'shot') { bs++; if (e.target) bh++; if (e.end[2] > -2.93) cross++; } }
  ok(bs > 300 && !bh && !cross, 'bot bullets stop at walls even when aimed at the hidden player', `${bs} shots, ${bh} hits`);
}
{ // ---------------------------------------------------------------- door, column, chase
  let door = 0, far = 0; const N = 15 * onlySeeds;
  for (let seed = 1; seed <= N; seed++) { const m = stage(SAMPLE_MAPS.apartamento, { seed }); goLive(m); const b = m.spawnBot(CLS[seed % 7], -1.8, -6, 0); b.learn('p1', 1.0, -1.6, 0.1, 'radio'); let c = false; for (let i = 0; i < 900 && !c; i++) { m.step(DT); c = b.z > -2; } if (c) door++; }
  ok(door === N, 'bot walks through the 0.8 m door after a radio contact', `${door}/${N}`);
  let left = 0, pt = 0; const map = { walls: [], boxes: [{ id: 'c', x: 0, z: -2, w: 0.8, d: 0.8, h: 2.6, yaw: 0.3, kind: 'coluna' }], bounds: box4(-2.5, -5, 2.5, 1) };
  for (let seed = 1; seed <= N; seed++) { const m = stage(map, { seed }); goLive(m); const b = m.spawnBot('assault', 0, -4, 0); b.think = () => {}; b.setPath(0, 0, 'run'); let mn = 9; for (let i = 0; i < 200; i++) { m.step(DT); mn = Math.min(mn, m.world.clearance(b.x, b.z)); } if (Math.hypot(b.x, b.z) < 0.15) left++; if (mn < BODY_RADIUS - 1e-3) pt++; }
  ok(left === N && !pt, 'bot goes round a column without touching it', `${left}/${N}`);
  let see = 0, times = []; for (let seed = 1; seed <= N; seed++) { const m = stage(SAMPLE_MAPS.apartamento, { seed }); let px = 0.9, pz = -4; pose(m, 'p1', px, pz, 0); goLive(m); const b = m.spawnBot('hunter', 0.9, -6.4, Math.PI); let was = false, lost = 0, re = 0;
    for (let i = 0; i < 1200 && !re; i++) { m.players.get('p1').hp = 100; if (b.contacts.get('p1')?.visible) was = was || i; if (was !== false && i > was + 15 && !lost) { pz = Math.min(1.3, pz + 1.0 * DT); px = Math.min(1.3, px + (pz > -2 ? 1 : 0.05) * DT); if (pz >= 1.3) lost = i; } if (i % 2) pose(m, 'p1', px, pz, Math.PI); m.step(DT); if (lost && b.contacts.get('p1')?.visible) re = i; } if (re) { see++; times.push((re - lost) * DT); } }
  ok(see >= N * 0.8, 'hunter pursues a player who leaves the room', `${see}/${N}, median ${med(times)?.toFixed(1)} s`);
}
{ // ---------------------------------------------------------------- table cover, relocation, retreat
  const N = 24 * onlySeeds;
  for (const [h, need, label] of [[1.35, 1, 'fully hidden from the threat eye'], [0.76, 0.5, 'lower body and legs hidden, head/shoulders show']]) {
    const map = { walls: [], boxes: [{ id: 'm', x: 0.8, z: -3.4, w: 1.5, d: 0.7, h, yaw: 0.15, kind: 'mesa' }], bounds: box4(-2.5, -6, 2.5, 1) }; let used = 0, prot = 0, tot = 0, stand = 0;
    for (let seed = 1; seed <= N; seed++) { const m = stage(map, { seed, difficulty: 3 }); pose(m, 'p1', 0, 0.4); goLive(m); const b = m.spawnBot('defender', 1.2, -4.8, Math.PI); let u = false;
      for (let i = 0; i < 900; i++) { m.players.get('p1').hp = 100; if (i % 2) pose(m, 'p1', 0, 0.4); m.step(DT); const P = m.players.get('p1').body; if (b.state === 'hide' && b.act && b.act.phase === 'hide' && b.crouch > 0.95) { u = true; tot++; if (m.world.protection(b.x, b.z, P.hx, P.hy, P.hz) >= need) prot++; } if (u && b.state === 'peek' && b.crouch < 0.3) stand++; } if (u) used++; }
    ok(used >= N * 0.6 && prot / tot > 0.95 && stand > 0, `bot crouches behind a ${h} m table: ${label}`, `${used}/${N} runs, ${(100 * prot / tot).toFixed(1)}% of ${tot} samples, stood up to fire ${stand} samples`);
  }
  let moved = 0, rel = [], n2 = 0; for (let seed = 1; seed <= N; seed++) { const m = stage(SAMPLE_MAPS.galpao, { seed, difficulty: 3 }); pose(m, 'p1', -1, 1.6); goLive(m); const b = m.spawnBot('assault', -2.8, -4.4, Math.PI); let at = null;
    for (let i = 0; i < 900; i++) { m.players.get('p1').hp = 100; if (i % 2) pose(m, 'p1', -1, 1.6); m.step(DT); if (!at && b.act && b.act.type === 'cover' && b.act.phase !== 'move') { at = [b.x, b.z, i]; b.hp = b.maxHp; m.hurtBot(b, 20, m.players.get('p1'), false, 'assault', [-1, 1.5, 1.6], [0, 0, -1]); } if (at && Math.hypot(b.x - at[0], b.z - at[1]) > 0.8) { moved++; rel.push((i - at[2]) * DT); break; } } if (at) n2++; }
  ok(n2 > N * 0.5 && moved / n2 > 0.85, 'bot changes position after being hit in cover', `${moved}/${n2}, median ${med(rel)?.toFixed(1)} s`);
  let ret = 0, safe = 0; for (let seed = 1; seed <= N; seed++) { const m = stage(SAMPLE_MAPS.galpao, { seed, difficulty: 3 }); pose(m, 'p1', -1, 1.6); goLive(m); const b = m.spawnBot('assault', -1, -4.2, Math.PI); for (let i = 0; i < 45; i++) { if (i % 2) pose(m, 'p1', -1, 1.6); m.step(DT); } b.hp = 30; m.hurtBot(b, 5, m.players.get('p1'), false, 'assault', [-1, 1.5, 1.6], [0, 0, -1]); let r = false, s = false; for (let i = 0; i < 300; i++) { m.players.get('p1').hp = 100; if (i % 2) pose(m, 'p1', -1, 1.6); m.step(DT); if (b.state === 'retreat') { r = true; const P = m.players.get('p1').body; if (m.world.protection(b.x, b.z, P.hx, P.hy, P.hz) > 0) s = true; } } if (r) ret++; if (s) safe++; }
  ok(ret > N * 0.6 && safe > ret * 0.85, 'badly hurt bot retreats out of sight', `${ret}/${N} retreat, ${safe} reached protection`);
}
{ // ---------------------------------------------------------------- flanking and radio
  let fl = 0, off = [], n = 0; for (let seed = 1; seed <= 24 * onlySeeds; seed++) { const m = stage(SAMPLE_MAPS.galpao, { seed, difficulty: 4 }); goLive(m); const b = m.spawnBot('scout', -5.4, -7.5, Math.PI); b.learn('p1', -4.5, -3.8, 0.05, 'radio'); const c = b.contacts.get('p1'); if (!b.goFlank(c)) continue; n++; const P = b.path, D = m.world.findPath([b.x, b.z], P[P.length - 1]); const L = m.world.pathLength(P), Ld = m.world.pathLength(D); for (let i = 0; i < 400 && b.path; i++) { b.c = c; b.move(DT); } const e = P[P.length - 1], a0 = Math.atan2(-5.4 - c.x, -7.5 - c.z), a1 = Math.atan2(b.x - c.x, b.z - c.z); const da = Math.abs(Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0))) * 57.3; if (Math.hypot(b.x - e[0], b.z - e[1]) < 0.3 && da > 40) fl++; off.push(da); }
  ok(n > 12 && fl >= n * 0.9, 'flank: reaches a firing angle well away from the direct line', `${fl}/${n}, mean ${avg(off).toFixed(0)} deg`);
  const del = [], er = []; for (let seed = 1; seed <= 40; seed++) { const m = stage(SAMPLE_MAPS.apartamento, { seed, difficulty: 3 }); pose(m, 'p1', 1.2, 1.2); goLive(m); const a = m.spawnBot('assault', 1.4, -1.6, Math.PI), b = m.spawnBot('defender', -1.8, -6, 0); b.move = () => {}; let s = 0; for (let i = 0; i < 150; i++) { m.players.get('p1').hp = 100; if (i % 2) pose(m, 'p1', 1.2, 1.2); m.step(DT); if (!s && a.contacts.get('p1')?.visible) s = m.t; const c = b.contacts.get('p1'); if (c) { del.push(m.t - s); er.push(Math.hypot(c.x - m.players.get('p1').body.x, c.z - m.players.get('p1').body.z)); break; } } }
  ok(del.length > 20 && Math.min(...del) > 0.5, 'team mate in another room learns by radio only, late and imprecise', `${del.length}/40, delay ${avg(del).toFixed(2)} s, error ${avg(er).toFixed(2)} m`);
}
{ // ---------------------------------------------------------------- soak: maps x difficulties x classes
  let steps = 0, pen = 0, jump = 0, worst = 9, close = 0, closeN = 0, spawnBad = 0, spawns = 0, jerk = 0, stuck = 0, sg = 0, sgBad = 0; const states = {}, tt = Date.now();
  for (const [name, map] of Object.entries(SAMPLE_MAPS)) for (let df = 0; df < 5; df++) for (let c = 0; c < 8; c++) for (let s = 0; s < onlySeeds; s++) {
    const m = createMatch({ map, mode: 'survival', difficulty: df, seed: df * 10 + c + s * 999 + 1, timeLimit: 0 }); m.addPlayer({ id: 'p1' }); m.waveList = () => Array(6).fill(0).map((_, i) => CLS[(c + (i % 3)) % 8]); const H = new Human(m, 'p1', 0, 0, { seed: c + df, skill: 0.6 }); H.step(DT); m.start(); const last = new Map();
    for (let i = 0; i < 1500; i++) {
      const P = m.players.get('p1'); P.hp = 100; const nb = m.bots.length; H.step(DT); m.step(DT); for (const e of m.drainEvents()) if (e.e === 'shot') for (const s of e.pellets || [e]) { sg++; const l = Math.hypot(s.end[0] - e.o[0], s.end[1] - e.o[1], s.end[2] - e.o[2]) || 1, k = Math.max(0, 1 - 0.02 / l); const nx = (s.end[2] - e.o[2]) / l * 0.003, nz = -(s.end[0] - e.o[0]) / l * 0.003, clear = (a, y) => m.world.los([e.o[0] + nx * a, e.o[1] + y, e.o[2] + nz * a], [e.o[0] + nx * a + (s.end[0] - e.o[0]) * k, e.o[1] + y + (s.end[1] - e.o[1]) * k, e.o[2] + nz * a + (s.end[2] - e.o[2]) * k]); /* 3 mm tolerance: event coordinates are rounded */ if (!clear(0, 0) && !clear(1, 0) && !clear(-1, 0) && !clear(0, 0.003) && !clear(0, -0.003)) { sgBad++; if (sgBad < 9) console.log('     bad', name, e.by, e.weapon, e.o, s.end, s.hit, s.kind, e.pellets ? 'pellet' : ''); } }
      for (const b of m.bots) if (b.alive) { steps++; const cl = m.world.clearance(b.x, b.z), e = m.world.edgeDist(b.x, b.z); worst = Math.min(worst, cl, e); if (Math.min(cl, e) < BODY_RADIUS - 1e-3) pen++; states[b.state] = (states[b.state] || 0) + 1;
        const l = last.get(b.id); if (l) { const d = Math.hypot(b.x - l[0], b.z - l[1]); if (d > b.speedMax * DT + 1e-5) jump++; if (Math.abs(b.vx * DT - (b.x - l[0])) > 1e-6) jump++; const a = Math.hypot(b.vx - l[2], b.vz - l[3]) / DT; if (a > 12) jerk++; if (b.path && d < 0.001) { l[4]++; if (l[4] === 90) stuck++; } else l[4] = 0; last.set(b.id, [b.x, b.z, b.vx, b.vz, l[4]]); }
        else { spawns++; last.set(b.id, [b.x, b.z, b.vx, b.vz, 0]); const d = Math.hypot(b.x - H.x, b.z - H.z); if (d < 1.5) spawnBad++; }
        const dp = Math.hypot(b.x - P.body.x, b.z - P.body.z); closeN++; if (dp < 1.2) close++; }
    }
  }
  ok(!pen, 'zero penetration of solids/borders', `${steps} bot-steps, worst clearance ${worst.toFixed(4)} m (radius ${BODY_RADIUS})`);
  ok(sg > 5000 && !sgBad, 'every bullet of every match stops at the first solid', `${sg} bullets/pellets, ${sgBad} bad`);
  ok(!jump, 'no step longer than max speed*dt, v equals real displacement');
  ok(jerk / steps < 0.01, 'accelerations stay smooth (<12 m/s² except wall contact)', `${(100 * jerk / steps).toFixed(3)}%`);
  ok(!spawnBad, 'no spawn within 1.5 m of a player', `${spawns} spawns`);
  ok(close / closeN < 0.01, 'bots keep 1.2 m from people', `${(100 * close / closeN).toFixed(2)}% of bot-steps closer`);
  ok(stuck < spawns * 0.02, 'bots do not get stuck 3 s on a path', `${stuck} cases / ${spawns} bots`);
  console.log('     states', JSON.stringify(states), ((Date.now() - tt) / 1000).toFixed(1) + ' s');
}
{ // ---------------------------------------------------------------- fuzz: messy scanned rooms
  let pen = 0, runs = 0, noPath = 0, spawned = 0; const rng = makeRng(77);
  for (let k = 0; k < 60 * onlySeeds; k++) { const n = rng.int(7), W = [], B = []; let p = [rng.range(-4, 4), rng.range(-6, 3)]; for (let i = 0; i < n; i++) { const q = [p[0] + rng.range(-3.5, 3.5), p[1] + rng.range(-3.5, 3.5)]; W.push({ id: 'w' + i, a: p, b: q, h: 2.6, t: rng.range(0.05, 0.25), doors: rng() < 0.6 ? [{ s: rng.range(-0.3, 2), w: rng.range(0.6, 1.2), h: 2.05 }, { s: rng.range(0, 3), w: 0.7, h: 2.1 }] : undefined }); p = rng() < 0.7 ? q : [rng.range(-4, 4), rng.range(-6, 3)]; }
    for (let i = rng.int(8); i > 0; i--) B.push({ id: 'b' + i, x: rng.range(-4, 4), z: rng.range(-6, 3), yaw: rng() * 6, w: rng.range(0.2, 2), d: rng.range(0.2, 1.2), h: rng.range(0.2, 2.6), kind: 'movel' });
    const m = createMatch({ map: { v: 1, walls: W, boxes: B, bounds: null }, mode: MODES_[k % MODES_.length], difficulty: k % 5, seed: k, bots: 3 }); m.addPlayer({ id: 'p1' }); const H = new Human(m, 'p1', 0, 0, { seed: k, skill: 0.6 }); H.step(DT); m.start(); runs++;
    for (let i = 0; i < 1200; i++) { m.players.get('p1').hp = 100; H.step(DT); m.step(DT); for (const b of m.bots) if (b.alive && Math.min(m.world.clearance(b.x, b.z), m.world.edgeDist(b.x, b.z)) < BODY_RADIUS - 1e-3) pen++; } if (m.botSerial) spawned++; else noPath++; }
  ok(!pen && spawned >= runs * 0.9, 'fuzz: random crossing walls/doors/boxes, no exception, no penetration', `${runs} rooms, bots spawned in ${spawned}`);
}
{ // ---------------------------------------------------------------- combat validation
  const map = { walls: [], boxes: [], bounds: box4(-4, -12, 4, 2) }, m = stage(map); const rej = (f) => { m.drainEvents(); f(); return m.drainEvents().filter((e) => e.e === 'reject').map((e) => e.why).join(); };
  let seq = 0; const fire = (o = {}) => m.input('p1', { t: 'fire', seq: ++seq, o: [0, 1.5, 0], d: [0, 0, -1], ads: true, ...o }), P = m.players.get('p1');
  pose(m, 'p1', 0, 0); ok(rej(fire) === 'phase', 'reject: before live'); goLive(m);
  ok(rej(() => fire()) === '' && P.guns[0].ammo === 29, 'valid shot accepted, ammo decremented'); m.step(0.2); pose(m, 'p1', 0, 0);
  ok(rej(() => fire({ seq })) === 'dup' && rej(() => fire({ seq: 1 })) === 'dup', 'reject: duplicate and older seq'); seq++;
  ok(rej(() => fire({ o: [2, 1.5, 0] })) === 'origin', 'reject: origin far from pose'); ok(rej(() => fire({ d: [0, 0, -9] })) === 'dir' && rej(() => fire({ d: [NaN, 0, 1] })) === 'data', 'reject: bad direction');
  let acc = 0; P.guns[0].ammo = 1000; const t0 = m.t; for (let i = 0; i < 300; i++) { pose(m, 'p1', 0, 0); for (let k = 0; k < 3; k++) if (fire()) acc++; m.step(DT); } const lim = ((m.t - t0) * 660) / 60; ok(acc <= lim + 4 && acc > lim * 0.9, 'fire rate capped at weapon rpm', `${acc} accepted, limit ${lim.toFixed(0)}, sent 900`);
  m.step(0.3); pose(m, 'p1', 0, 0); P.guns[0].ammo = 0; ok(rej(fire) === 'ammo', 'reject: empty magazine'); m.input('p1', { t: 'reload' }); ok(rej(fire) === 'reload', 'reject: while reloading'); for (let i = 0; i < 75; i++) { pose(m, 'p1', 0, 0); m.step(DT); } ok(P.guns[0].ammo === 30, 'reload fills the magazine');
  m.input('p1', { t: 'switch', slot: 1 }); ok(rej(fire) === 'switch' && P.guns[1].id === 'pistol', 'reject: while switching'); m.step(0.25); m.step(0.25); m.step(0.25); pose(m, 'p1', 0, 0);
  m.input('p1', { t: 'pause', on: true, why: 'tracking' }); ok(rej(fire) === 'paused', 'reject: paused'); { const a0 = P.armor; m.hurtPlayer(P, 1, 'x', false, 'assault', [0, 0, 0]); ok(P.armor === a0 - 1, 'pausing gives no instant immunity'); P.armor = a0; } for (let i = 0; i < 24; i++) { pose(m, 'p1', 0, 0); m.step(DT); } const hp = P.armor; m.hurtPlayer(P, 50, 'x', false, 'assault', [0, 0, 0]); ok(P.armor === hp, 'paused player cannot be hit'); m.input('p1', { t: 'pause', on: false }); P.shield = 0;
  m.hurtPlayer(P, 40, 'x', false, 'assault', [0, 0, 0]); ok(P.armor === 10 && P.hp === 100, 'armour absorbs first'); for (let i = 0; i < 115; i++) { pose(m, 'p1', 0, 0); m.step(DT); } const a1 = P.armor; for (let i = 0; i < 90; i++) { pose(m, 'p1', 0, 0); m.step(DT); } ok(a1 === 10 && P.armor === 50, 'armour regenerates after 4 s without damage');
  m.hurtPlayer(P, 500, 'x', false, 'assault', [0, 0, 0]); m.phase = 'live'; ok(rej(fire) === 'dead', 'reject: dead');
  // lag compensation: bot crossing at 2.2 m/s, client sees it 150 ms late
  const res = {}; for (const comp of [false, true]) { let hit = 0; for (let k = 0; k < 40; k++) { const m = stage(map, { seed: k }); pose(m, 'p1', 0, 0); goLive(m); const b = m.spawnBot('assault', -2, -6, 0); b.think = () => {}; b.setPath(2, -6, 'run'); const h = []; for (let i = 0; i < 40; i++) { pose(m, 'p1', 0, 0); m.step(DT); h.push([m.t, b.x, b.z]); } const [ts, x, z] = h[h.length - 5], l = Math.hypot(x, z, -0.25); m.drainEvents(); m.input('p1', { t: 'fire', seq: 1, o: [0, 1.5, 0], d: [x / l, -0.25 / l, z / l], ads: true, ...(comp ? { ts } : {}) }); if (m.drainEvents().some((e) => e.e === 'hit')) hit++; } res[comp] = hit; }
  ok(res.true >= 38 && res.false < 25, 'lag compensation (133 ms late view of a running bot)', `with ts ${res.true}/40, without ${res.false}/40`);
  // hitboxes
  const m2 = stage(map); pose(m2, 'p1', 0, 0); goLive(m2); const b = m2.spawnBot('heavy', 0, -5, Math.PI); b.step = () => {}; let sq = 0; const at = (y, x = 0) => { b.hp = 9999; const l = Math.hypot(x, y - 1.5, 5); for (let i = 0; i < 8; i++) { pose(m2, 'p1', 0, 0); m2.step(DT); } m2.players.get('p1').guns[0].ammo = 9; m2.drainEvents(); m2.input('p1', { t: 'fire', seq: ++sq, o: [0, 1.5, 0], d: [x / l, (y - 1.5) / l, -5 / l], ads: true }); return m2.drainEvents().find((e) => e.e === 'hit'); };
  const r = [at(1.65), at(1.2), at(0.4), at(1.2, 0.8)]; ok(r[0]?.head && !r[1]?.head && r[1]?.dmg === 27 && r[2]?.dmg === 22 && !r[3], 'hitboxes: head, torso, legs, miss', r.map((e) => e?.dmg ?? '-').join('/')); b.crouch = 1; ok(!at(1.65) && at(1.14)?.head, 'crouched bot: head hitbox follows');
  const wOk = Object.keys(WEAPONS).every((w) => { const a = resolveWeapon(w, { optic: 'scope', grip: 'vertical', mag: 'ext', finish: 'tan' }); return a.mag > WEAPONS[w].mag && a.spreadAds < WEAPONS[w].spreadAds; }); ok(wOk && Object.keys(ATTACHMENTS).length === 4 && WEAPONS.pistol.unlockLevel === 1 && WEAPONS.assault.unlockLevel === 1, 'weapon table and attachments');
}
{ // ---------------------------------------------------------------- pause/reconnect
  const m = createMatch({ map: SAMPLE_MAPS.vazio, mode: 'ffa', seed: 4 }); m.addPlayer({ id: 'a', name: 'A' }); m.addPlayer({ id: 'b', name: 'B' }); const P = () => { pose(m, 'a', 0, 0); pose(m, 'b', 0, -2.6, Math.PI); }; P(); m.start(); for (let i = 0; i < 100; i++) { P(); m.step(DT); } m.players.get('a').kills = 3;
  m.setConnected('a', false); for (let i = 0; i < 900; i++) { pose(m, 'b', 0, -2, Math.PI); m.step(DT); } const A = m.addPlayer({ id: 'a' }); ok(A.kills === 3 && A.conn && m.snapshot().players.length === 2, 'reconnect after 30 s keeps score'); m.setConnected('a', false); for (let i = 0; i < 1900; i++) { pose(m, 'b', 0, -2, Math.PI); m.step(DT); } ok(m.snapshot().players.length === 1 && m.phase === 'live', 'dropped after 60 s, match goes on');
  m.input('b', { t: 'pause', on: true, why: 'tracking' }); const t = m.t; for (let i = 0; i < 60; i++) m.step(DT); ok(m.t === t && m.snapshot().frozen, 'everybody paused: simulation time stands still');
}
{ // ---------------------------------------------------------------- 2 player ffa / team to the end
  for (const mode of ['ffa', 'team']) { let done = 0, same = 0, N = 6 * onlySeeds; const ks = [], len = []; for (let seed = 1; seed <= N; seed++) {
    const m = createMatch({ map: SAMPLE_MAPS[seed % 2 ? 'galpao' : 'vazio'], mode, seed, scoreLimit: 6 }); m.addPlayer({ id: 'a', name: 'A' }); m.addPlayer({ id: 'bb', name: 'B' }); const a = new Human(m, 'a', 0.8, 1.2, { seed }), b = new Human(m, 'bb', -0.5, seed % 2 ? -4 : -2.4, { seed: seed + 50 }); a.step(DT); b.step(DT); m.start(); let evK = { a: 0, bb: 0 }, w; for (let i = 0; i < 30 * 320 && m.phase !== 'ended'; i++) { a.step(DT); b.step(DT); m.step(DT); for (const e of m.drainEvents()) { if (e.e === 'kill') evK[e.by]++; if (e.e === 'end') w = e.winner; } }
    const S = JSON.parse(JSON.stringify(m.snapshot())), R = m.result(); if (m.phase === 'ended') done++; if (S.players.every((p) => p.kills === evK[p.id] && R.players.find((q) => q.id === p.id).kills === p.kills) && R.winner === w && (mode === 'ffa' || S.scores.A + S.scores.B === evK.a + evK.bb)) same++; ks.push(evK.a + ':' + evK.bb); len.push(R.stats.duration); }
    ok(done === N && same === N, `two players ${mode}: matches finish, snapshot = events = result`, `${ks.join(' ')} mean ${avg(len).toFixed(0)} s`); }
}
{ // ---------------------------------------------------------------- survival + all modes end
  for (const d of [0, 2, 4]) { const wv = []; for (let seed = 1; seed <= 8 * onlySeeds; seed++) { const m = createMatch({ map: SAMPLE_MAPS[seed % 2 ? 'apartamento' : 'galpao'], mode: 'survival', difficulty: d, seed }); m.addPlayer({ id: 'p1' }); const H = new Human(m, 'p1', 1.2, seed % 2 ? 1.2 : 0.6, { seed }); H.step(DT); m.start(); for (let i = 0; i < 30 * 900 && m.phase !== 'ended'; i++) { H.step(DT); m.step(DT); } wv.push(m.wave); } ok(med(wv) >= (d === 4 ? 1 : 2), `survival solo, scripted static shooter, difficulty ${d}`, 'waves reached ' + wv.join(',')); }
  for (const mode of ['coop', 'boss', 'objective', 'defense', 'infection', 'ffa']) for (const np of [1, 2]) { const w = [], du = []; for (let seed = 1; seed <= 4; seed++) { const m = createMatch({ map: SAMPLE_MAPS[['apartamento', 'galpao', 'vazio', 'sala'][seed - 1]], mode, difficulty: 1, seed, bots: mode === 'ffa' ? 2 : 0 }); const Hs = []; for (let i = 0; i < np; i++) { m.addPlayer({ id: 'p' + i, team: mode === 'objective' ? 'AB'[i] : null }); const H = new Human(m, 'p' + i, i ? -0.9 : 0.9, i ? -2 : 0.2, { seed: seed + i }); Hs.push(H); H.step(DT); } m.start(); if (m.obj && mode === 'objective') { Hs[0].x = m.obj.p[0]; Hs[0].z = m.obj.p[1]; } for (let i = 0; i < 30 * 700 && m.phase !== 'ended'; i++) { for (const H of Hs) H.step(DT); m.step(DT); } w.push(m.phase === 'ended' ? m.winner : 'NOT ENDED'); du.push(m.liveT.toFixed(0)); JSON.stringify(m.snapshot()); JSON.stringify(m.result()); } ok(!w.includes('NOT ENDED'), `mode ${mode} ${np}p ends`, w.join(',') + ' in s ' + du.join(',')); }
}
{ // ---------------------------------------------------------------- determinism, perf, TTK
  const sig = () => { const m = createMatch({ map: SAMPLE_MAPS.galpao, mode: 'survival', seed: 9 }); m.addPlayer({ id: 'p1' }); const H = new Human(m, 'p1', 0, 0); H.step(DT); m.start(); for (let i = 0; i < 1500; i++) { H.step(DT); m.step(DT); } return JSON.stringify(m.snapshot()); }; ok(sig() === sig(), 'same seed, same match');
  for (const [k, map] of Object.entries(SAMPLE_MAPS)) { const m = stage(map, { difficulty: 4 }); pose(m, 'p1', 0, 0); goLive(m); for (let i = 0; i < 8; i++) { const s = m.world.randomFree(m.rng); m.spawnBot(CLS[i], s[0], s[1]); } let mx = 0, sum = 0; for (let i = 0; i < 1800; i++) { const P = m.players.get('p1'); P.hp = 100; pose(m, 'p1', Math.sin(i / 90) * 0.6, 0, i / 100); const t = performance.now(); m.step(DT); const e = performance.now() - t; sum += e; mx = Math.max(mx, e); } ok(sum / 1800 < 2, `perf 8 bots @30 Hz ${k}`, `${(sum / 1800).toFixed(3)} ms avg, ${mx.toFixed(1)} ms max, snapshot ${JSON.stringify(m.snapshot()).length} B`); }
  const open = { walls: [], boxes: [], bounds: box4(-4, -9, 4, 1) }; const tb = [];
  for (let d = 0; d < 5; d++) { const row = []; let sh = 0, hi = 0; for (const cls of ['assault', 'marksman', 'heavy']) { const T = []; for (let s = 1; s <= 24; s++) { const m = stage(open, { difficulty: d, seed: s }); pose(m, 'p1', 0, 0); goLive(m); const b = m.spawnBot(cls, 0, -4, Math.PI); let t0 = m.t; const P = m.players.get('p1'); while (P.alive && m.t - t0 < 60) { pose(m, 'p1', 0, 0); m.step(DT); if (!b.engT && b.contacts.get('p1')?.visible) b.engT = t0 = m.t; } T.push(m.t - t0); sh += m.stats.botShots; hi += m.stats.botHits; } row.push(med(T)); } tb.push(row); console.log(`     TTK from being noticed, one bot vs static player in the open, 4-6 m, ${DIFFICULTY[d].name}: assault ${row[0].toFixed(1)} s, marksman ${row[1].toFixed(1)} s, heavy ${row[2].toFixed(1)} s; bot hit rate ${(100 * hi / sh).toFixed(0)}%`); }
  ok(tb[2][0] >= 5 && tb[0][0] > tb[2][0] && tb[2][0] > tb[4][0], 'TTK friendly at difficulty 2 and ordered by difficulty');
}
const r = totals(); console.log(`\n${r.pass} passed, ${r.fail} failed, ${((Date.now() - T0) / 1000).toFixed(1)} s`); process.exit(r.fail ? 1 : 0);
