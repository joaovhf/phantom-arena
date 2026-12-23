// Dois aparelhos no motor do iPhone (8th Wall, câmera falsa): node test/slam-pair.mjs
import { boot, ok } from './audit/lib.mjs';
const CAM = `{ const P = MediaDevices.prototype, g = P.getUserMedia; P.getUserMedia = function (c) { if (c?.video?.facingMode) delete c.video.facingMode; return g.call(this, c); }; }`;
const T = await boot(+process.env.PORT || 8421), ua = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const net = process.env.NET || 'bc'; try {
  const h = await T.page({ q: '?net=' + net, init: CAM, name: 'Host', tracking: 'slam', ua, to: 25000 }); await h.evaluate(() => { __app.go('create'); __app.cfg.mode = 'coop'; }); await h.click('[data-act=host]'); await h.waitForFunction('__app.screen==="lobby"', null, { timeout: 15000 });
  const g = await T.page({ ctx: h.ctx, q: `?net=${net}&sala=` + await h.evaluate('__app.code'), init: CAM, name: 'Conv', tracking: 'slam', ua, to: 25000 }); await g.click('[data-act=join]'); await g.waitForFunction('__app.lob', null, { timeout: 15000 });
  for (const p of [h, g]) { await p.evaluate(async () => { (await import('/js/profile.js')).profile.settings.tracking = 'slam'; }); p.on('console', m => /warn|error/.test(m.type()) && !/GL Driver/.test(m.text()) && console.log(p === h ? 'H' : 'G', m.text().slice(0, 300))); }
  await h.evaluate(() => __app.host && (window.__b = 0, (o => { __app.host.beacon = function (x) { window.__b++; window.__pose = JSON.stringify(x); return o.call(this, x); }; })(__app.host.beacon)));
  await h.click('[data-act=calib]'); await h.click('[data-k=auto]'); await h.click('#go1'); await g.waitForFunction('__app.lob?.ref'); await g.click('[data-act=calib]'); await g.waitForSelector('#pa'); await g.waitForTimeout(3000);
  console.log('H', await h.evaluate(() => JSON.stringify({ b: window.__b, pose: window.__pose, kind: __session.kind, st: __session.state, tick: __session._tickers.size, sheet: document.querySelector('#sheet').innerText.slice(0, 90), roster: [...__app.host.roster.values()].map(p => [p.name, p.conn, p.calib]) })));
  console.log('G', await g.evaluate(() => JSON.stringify({ hp: __app.hp, now: performance.now(), kind: __session.kind, st: __session.state, live: document.querySelector('#live')?.textContent, up: __app.link.up })));
} catch (e) { console.log('FALHA', e.message.slice(0, 400)); } await T.end(); process.exit(0);
