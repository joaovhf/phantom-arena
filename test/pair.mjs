// Alinhamento por movimento conjunto, com ruído, atraso e escala errada: node test/pair.mjs
import { solvePair } from '../js/ar/pair.js'; import { makeRng } from '../js/sim/rng.js';
const R = makeRng(3), N = s => (R() + R() + R() + R() - 2) * s * 1.7, E = []; let bad = 0;
const Y = a => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
for (let k = 0; k < 200; k++) {
  const yaw = R() * 6.28, T = [N(2), N(.3), N(2)], sc = .8 + R() * .5, hd = R() * 6.28, S = [], lag = .06, skew = N(.035), at = t => { const d = .45 * Math.min(2.4, Math.max(0, t)); return [1 - Math.sin(hd) * d, 1.4 + .02 * Math.sin(t * 6), -.5 - Math.cos(hd) * d]; };
  const c = Math.cos(yaw), s = Math.sin(yaw), W = p => [c * p[0] + s * p[2] + T[0], p[1] + T[1], -s * p[0] + c * p[2] + T[2]];
  for (let t = 0; t < 3; t += .07) { const h = at(t - lag), g = W(at(t)); g[1] += .075; S.push({ h: { p: h.map(v => v + N(.006)), q: Y(hd + N(.01)) }, g: { p: g.map(v => (v + N(.006)) / sc), q: Y(hd + yaw + skew + N(.01)) } }); }
  const r = solvePair(S); if (!r || r.error) { bad++; continue; } const C = Math.cos(r.yaw), D = Math.sin(r.yaw); let m = 0; for (const p of [[4, 0, 0], [-3, 0, 3], [0, 0, -4]]) { const w = W(p), v = [C * p[0] + D * p[2] + r.t[0], 0, -D * p[0] + C * p[2] + r.t[2]]; m = Math.max(m, Math.hypot(w[0] - v[0], w[2] - v[2])); } E.push(m); if (Math.abs(r.scale / sc - 1) > .06) bad++;
}
E.sort((a, b) => a - b); console.log(`200 alinhamentos: erro a 4 m, mediano ${(E[100 - bad >> 0] * 100).toFixed(1)} cm, p95 ${(E[Math.floor(E.length * .95)] * 100).toFixed(1)} cm, falhas ${bad}`);
const apart = Array.from({ length: 40 }, (_, i) => ({ h: { p: [i * .03, 1.4, 0], q: Y(0) }, g: { p: [Math.sin(i * .3) * .5, 1.4, i * .03], q: Y(0) } })), rej = solvePair(apart); console.log('trajetórias diferentes:', rej.error || 'ACEITO (errado)'); process.exit(bad > 4 || E[Math.floor(E.length * .95)] > .2 || !rej.error ? 1 : 0);
