// Conferência de alinhamento entre dois aparelhos (giroscópio simulado). node test/align.mjs
import { boot, ok, gyro } from './audit/lib.mjs';
const T = await boot(+process.env.PORT || 8341), A = [0, 35], B = [50, 30], C = [25, 55], txt = p => p.evaluate(() => document.querySelector('#sheet').innerText.replace(/\n+/g, ' | ').slice(0, 170));
try {
  const h = await T.page({ q: '?net=bc', name: 'Host', tracking: 'gyro' }); await h.evaluate(() => { __app.go('create'); __app.cfg.mode = 'team'; }); await h.click('[data-act=host]'); await h.waitForFunction('__app.screen==="lobby"');
  const g = await T.page({ ctx: h.ctx, q: '?net=bc&sala=' + await h.evaluate('__app.code'), name: 'Conv', tracking: 'gyro' }); await g.click('[data-act=join]'); await g.waitForFunction('__app.lob');
  for (const p of [h, g]) await p.evaluate(async () => { (await import('/js/profile.js')).profile.settings.tracking = 'gyro'; });
  const GH = await gyro(h), GG = await gyro(g), ab = async (p, G, a, b) => { await G.set(...a); await p.click('#tap'); await G.set(...b); await p.click('#tap'); };
  const me = () => h.evaluate(() => { const c = [...__app.host.roster.values()][1].calib; return c && { ok: c.ok, err: c.err }; });
  await h.click('[data-act=calib]'); await h.click('[data-k=k]'); await h.click('[data-k=points]'); await ab(h, GH, A, B); await h.click('#ok'); await GH.set(...C); await h.click('#cc'); await h.click('[data-k=open]'); await g.waitForFunction('__app.lob?.ref'); ok((await h.evaluate('__app.host.ref.c')).length === 2, 'anfitrião marcou A, B e C');
  await g.click('[data-act=calib]'); await g.click('[data-k=k]'); await ab(g, GG, B, A); if (await g.$('#ok')) { await g.click('#ok'); await GG.set(...C); await g.click('#cc'); } let t = await txt(g); ok(/Fora de alinhamento/.test(t) && !(await me())?.ok && await h.evaluate('document.querySelector("#go").disabled'), 'A e B trocados: recusado. ' + t);
  await g.click('#re'); await ab(g, GG, A, [68, 30]); t = await txt(g); if (await g.$('#ok')) { await g.click('#ok'); await GG.set(...C); await g.click('#cc'); t = await txt(g); } ok(!(await me())?.ok && !/Todos alinhados/.test(t), 'B no lugar errado: recusado. ' + t);
  await g.click('#re'); await ab(g, GG, A, B); await g.click('#ok'); await GG.set(...C); await g.click('#cc'); await h.waitForFunction('!document.querySelector("#go").disabled'); ok((await me()).ok, 'pontos corretos: aceito, desvio ' + ((await me()).err * 100).toFixed(1) + ' cm');
  await g.click('#lb'); await h.waitForFunction('document.querySelector("#go").disabled'); ok(true, 'convidado fecha a câmera: volta a "falta alinhar"');
  await g.reload(); await g.waitForFunction('window.__app?.ready', null, { timeout: 30000 }); await g.click('[data-act=join]'); await g.waitForFunction('__app.lob'); ok(!(await me())?.ok, 'página recarregada: continua sem alinhamento'); ok(!T.errs.length, 'sem erros de script'); GH.stop(); GG.stop();
} catch (e) { console.log('FALHA', e.message.slice(0, 300)); } await T.end(); process.exit(0);
