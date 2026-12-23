// Fluxo solo completo em celular emulado: node test/ui-solo.mjs
import { createRequire } from 'module'; const { chromium, devices } = createRequire(import.meta.url)('playwright');
import { serve } from './serve.mjs'; import { stub } from './stubs.mjs';
const port = +process.env.PORT || 8110, s = await serve(port), b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const shot = (p, n) => p.screenshot({ path: `test/shots/${n}.png` }); let errs = 0;
try {
  const c = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'pt-BR' }), p = await c.newPage(); await p.addInitScript(() => { localStorage['phantom-arena-v1'] ||= JSON.stringify({ setup: true }); }); await stub(p);
  p.on('pageerror', e => { errs++; console.log('  ERRO', e.message, (e.stack || '').split('\n')[1]); }); p.on('console', m => ['error', 'warning'].includes(m.type()) && !/GPU stall|swiftshader|favicon/i.test(m.text()) && console.log('  [' + m.type() + ']', m.text().slice(0, 300)));
  const t0 = Date.now(); await p.goto(`http://localhost:${port}/`); await p.waitForFunction('window.__app?.ready', null, { timeout: 40000 }); console.log('carregou em', Date.now() - t0, 'ms'); await p.waitForTimeout(500); await shot(p, 'ui-home');
  if (!process.env.FAST) for (const g of ['armory', 'gear', 'profile', 'settings', 'create', 'join']) { await p.evaluate(g => __app.go(g), g); await p.waitForTimeout(500); await shot(p, 'ui-' + g); }
  await p.evaluate(() => __app.go('solo')); await shot(p, 'ui-solo'); await p.click('[data-act=solo-sim]'); await p.click('#sok'); await p.click('[data-k=apartamento]');
  await p.waitForFunction('__app.game?.last?.phase==="live"', null, { timeout: 25000 }); await p.waitForTimeout(1200); await shot(p, 'ui-play1');
  // atirador automático honesto: gira para o bot visível mais próximo e segura o gatilho
  const r = await p.evaluate(async () => {
    const g = __app.game, S = __app.session; let vis = 0, occ = 0, markThrough = 0; const t0 = performance.now(); let shotAt = null;
    while (performance.now() - t0 < 24000 && !(g.local.hits > 14)) {
      const eye = g.pose.p; let best = null;
      for (const [id, r] of g.bots) { if (r.s.dead || !r.st.p) continue; const q = r.st.p, h = [q[0], 1.25, q[2]], see = (() => { const k = .27 / (Math.hypot(q[0] - eye[0], q[2] - eye[2]) || 1), sx = (q[2] - eye[2]) * k, sz = (eye[0] - q[0]) * k; return [[0, 1.25], [0, 1.6], [1, 1.25], [-1, 1.25], [1, 1.5], [-1, 1.5]].some(([c, y]) => g.world.los(eye, [q[0] + sx * c, y, q[2] + sz * c])); })(), m = g.marks.state(id); see ? vis++ : occ++; if (!see && m?.opacity > .6) markThrough++; const d = Math.hypot(q[0] - eye[0], q[2] - eye[2]); if (see && (!best || d < best.d)) best = { d, q }; }
      if (best) { const dx = best.q[0] - eye[0], dz = best.q[2] - eye[2]; S.sim.yaw = Math.atan2(-dx, -dz); S.sim.pitch = Math.atan2(1.15 - eye[1], best.d); g.trigger = g.fresh = true; } else g.trigger = false;
      await new Promise(r => setTimeout(r, 40));
    } g.trigger = false;
    return { ...g.local, wave: g.wave, bots: g.bots.size, vis, occ, markThrough, fps: Math.round(g.fps), hp: g.me.hp, rejects: g.rejects | 0 };
  }); console.log(JSON.stringify(r)); await shot(p, 'ui-play2');
  await p.click('#b-pause'); await p.waitForTimeout(200); await shot(p, 'ui-pause'); await p.click('#m1'); await p.evaluate(() => __app.host.finish()); await p.waitForSelector('#r1'); await p.waitForTimeout(150); await shot(p, 'ui-result'); await p.click('#r1'); await p.waitForFunction('__app.game?.last?.phase'); await p.click('#b-pause'); await p.click('#m2'); await p.waitForTimeout(400); console.log('saiu para', await p.evaluate(() => __app.screen + ' câmera ' + (__app.session ? 'ligada' : 'desligada')));
  if (errs || !r.hits || r.markThrough > (r.occ * .05 + 3)) process.exitCode = 1;
} catch (e) { console.log('FALHA', e.message.slice(0, 600)); process.exitCode = 1; } finally { await b.close(); s.close(); }
