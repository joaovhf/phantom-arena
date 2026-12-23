// Servidor da partida com rede simulada: node test/host-test.mjs
import { HostServer } from '../js/host.js'; import assert from 'assert';
const mk = (cfg, map) => { const inbox = { a: [], b: [] }, net = { send: (id, m) => inbox[id]?.push(JSON.parse(JSON.stringify(m))), drop() { }, close() { } }; const h = new HostServer({ net, cfg: { seed: 7, ...cfg } }); const loc = []; const L = h.local(); L.onMessage = m => loc.push(m); L.send({ k: 'hello', token: 'tokenAAAAAA', name: 'Ana<b>', level: 3, loadout: { primary: 'assault', secondary: 'pistol' } }); if (map) h.setMap(map); return { h, net, inbox, loc, L }; };
const run = (h, s) => { for (let i = 0; i < s * 60; i++) h.update(1 / 60); };
const last = a => a.filter(m => m.k === 's').at(-1).s, evs = a => a.filter(m => m.k === 'e').flatMap(m => m.ev);
const look = (dx, dz) => { const y = Math.atan2(-dx, -dz); return [0, Math.sin(y / 2), 0, Math.cos(y / 2)]; };
{ // duelo por equipes
  const { h, net, inbox, loc, L } = mk({ mode: 'team', timeLimit: 120, difficulty: 2 }), B = m => net.onMessage('b', m);
  B({ k: 'hello', token: 'tokenBBBBBB', name: 'Bia', level: 1, loadout: { primary: 'assault', secondary: 'pistol' } });
  const idA = loc.find(m => m.k === 'welcome').id, idB = inbox.b.find(m => m.k === 'welcome').id; assert(idA !== idB);
  L.send({ k: 'me', team: 'A' }); B({ k: 'me', team: 'B' }); h.start();
  const pose = () => { L.send({ k: 'in', m: { t: 'pose', p: [0, 1.5, 0], q: look(0, -1) } }); B({ k: 'in', m: { t: 'pose', p: [0, 1.5, -3], q: look(0, 1) } }); };
  for (let i = 0; i < 40; i++) { pose(); run(h, .1); } assert.equal(last(loc).phase, 'live');
  let seq = 1; const fire = (o = {}) => L.send({ k: 'in', m: { t: 'fire', seq: seq++, o: [0, 1.5, 0], d: [0, -.05, -1], ads: true, ...o } });
  fire(); run(h, .12); pose(); run(h, .1);
  const hitA = evs(loc).filter(e => e.e === 'hit'), hitB = evs(inbox.b).filter(e => e.e === 'hit'); assert(hitA.length === 1, 'um acerto: ' + hitA.length); assert.deepEqual(hitA, hitB);
  const hp = s => { const p = s.players.find(p => p.id === idB); return p.hp + (p.armor || 0); }; assert.equal(hp(last(loc)), hp(last(inbox.b))); assert(hp(last(loc)) < 150); console.log('dano igual nos dois lados, vida de B =', hp(last(loc)));
  const n0 = evs(loc).filter(e => e.e === 'shot').length; fire({ seq: 1 }); fire({ o: [9, 1.5, 9] }); fire({ d: ['x', 0, 0] }); fire({ d: [NaN, 0, 1] }); B(null); B({ k: 'in', m: { t: 'fire' } }); B({ k: 'in' }); net.onMessage('zzz', { k: 'in', m: { t: 'fire' } }); run(h, .3);
  assert.equal(evs(loc).filter(e => e.e === 'shot').length, n0, 'trapaças recusadas'); console.log('repetido / origem impossível / malformado recusados');
  for (let i = 0; i < 20; i++) fire(); run(h, .05); const burst = evs(loc).filter(e => e.e === 'shot').length - n0; assert(burst <= 3, 'cadência: ' + burst); console.log('20 disparos no mesmo instante -> aceitos', burst);
  const h1 = hp(last(loc)); net.onLeave('b'); run(h, .5); assert.equal(last(loc).players.find(p => p.id === idB).conn, false); net.onMessage('b', { k: 'hello', token: 'tokenBBBBBB' }); run(h, .3);
  assert.equal(inbox.b.filter(m => m.k === 'welcome').at(-1).id, idB); assert.equal(last(loc).players.length, 2); console.log('reconexão mantém identidade; vida antes/depois', h1, hp(last(inbox.b)));
  for (let i = 0; i < 400 && !evs(loc).some(e => e.e === 'kill'); i++) { pose(); fire(); run(h, .1); if (i % 28 === 27) { L.send({ k: 'in', m: { t: 'reload' } }); run(h, 2.5); pose(); } }
  assert(evs(loc).some(e => e.e === 'kill' && e.target === idB)); run(h, .2); assert.equal(last(loc).scores.A, last(inbox.b).scores.A); console.log('eliminação registrada, placar', JSON.stringify(last(inbox.b).scores));
  for (let i = 0; i < 1300 && h.phase === 'live'; i++) { pose(); run(h, .1); } const ra = loc.find(m => m.k === 'result'), rb = inbox.b.find(m => m.k === 'result'); assert(ra); assert.deepEqual(ra, rb); console.log('fim:', JSON.stringify(ra.r.winner), ra.r.players.map(p => p.name + ' ' + p.kills + '/' + p.deaths + ' xp' + p.xp).join(' | '));
  h.toLobby(); h.start(); run(h, 1); assert.equal(h.phase, 'live'); console.log('revanche ok');
}
const sz = []; for (const mode of ['ffa', 'survival', 'coop', 'boss', 'objective', 'defense', 'infection']) {
  const { SAMPLE_MAPS } = await import('../js/sim/maps.js'); const { h, net, loc, L, inbox } = mk({ mode, timeLimit: 40, difficulty: 2 }, SAMPLE_MAPS.apartamento); net.onMessage('b', { k: 'hello', token: 'tokenBBBBBB', name: 'Bia', loadout: { primary: 'smg', secondary: 'pistol' } }); h.start();
  const t0 = performance.now(); let mb = 0; for (let i = 0; i < 460 && h.phase === 'live'; i++) { L.send({ k: 'in', m: { t: 'pose', p: [0, 1.5, 0], q: look(0, -1) } }); net.onMessage('b', { k: 'in', m: { t: 'pose', p: [1.4, 1.5, 1], q: look(0, -1) } }); run(h, .1); mb = Math.max(mb, last(loc).bots.length); }
  const s = Math.max(...loc.filter(m => m.k === 's').map(m => JSON.stringify(m).length)); sz.push(s); console.log(mode.padEnd(10), 'terminou:', h.phase, '| bots máx', mb, '| snapshot máx', s, 'B |', (performance.now() - t0 | 0) + ' ms cpu |', JSON.stringify(loc.find(m => m.k === 'result')?.r.winner));
}
console.log('OK');process.exit(0)
