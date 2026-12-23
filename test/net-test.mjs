// Dois contextos isolados de navegador conversando por WebRTC real e pelo relay cifrado. node test/net-test.mjs [rtc|mqtt]
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import { serve } from './serve.mjs';
const mode = process.argv[2] || 'rtc', port = 8100 + (mode === 'rtc' ? 1 : 2), s = await serve(port);
const b = await chromium.launch(process.env.HTTPS_PROXY ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {});
const pg = async () => { const c = await b.newContext({ ignoreHTTPSErrors: false }), p = await c.newPage(); p.on('console', m => m.type() === 'error' && console.log('  [console]', m.text().slice(0, 160))); await p.goto(`http://localhost:${port}/test/net.html?net=${mode}${process.env.BROKER ? '&broker=' + process.env.BROKER : ''}`); await p.waitForFunction('window.ready'); return p; };
try {
  const h = await pg(), c = await pg();
  const code = await h.evaluate(async () => { const n = window.h = new N.HostNet(); window.got = []; n.onMessage = (id, m) => { got.push(m); n.send(id, { k: 'echo', v: m.v, big: m.big }, m.rel); }; n.onLeave = () => window.left = 1; return n.open(); });
  console.log('sala', code);
  const r = await c.evaluate(async code => {
    const n = window.c = new N.ClientNet(code), got = []; n.onMessage = m => got.push(m); n.onState = s => (window.st ||= []).push(s); const via = await n.connect();
    for (let i = 0; i < 100; i++) n.send({ k: 'x', v: i, rel: true }); n.send({ k: 'x', v: 'big', big: 'z'.repeat(50000), rel: true }); n.send({ k: 'x', v: 'u', rel: false }, false);
    const t0 = performance.now(); while (got.length < 102 && performance.now() - t0 < 9000) await new Promise(r => setTimeout(r, 50));
    await new Promise(r => setTimeout(r, 2500)); const seq = got.filter(m => typeof m.v === 'number').map(m => m.v);
    return { via, n: got.length, ordered: seq.every((v, i) => v === i), big: got.find(m => m.v === 'big')?.big?.length, rtt: Math.round(n.rtt) };
  }, code); console.log(JSON.stringify(r));
  await c.evaluate(() => { c._raw = null; c.peer?.disconnect(); c.peer?.destroy(); c.mq?.end(true); }); const t = Date.now(); await c.waitForFunction(() => window.st.filter(x => x === 'on').length >= 2, null, { timeout: 30000 }); console.log('reconectou em', Date.now() - t, 'ms', await c.evaluate(() => st.join(',')));
  const bad = await c.evaluate(async () => { try { await new N.ClientNet('ZZZZZ9').connect(); return 'conectou?!'; } catch (e) { return e.message; } }); console.log('código errado ->', bad);
  if (r.n < 101 || !r.ordered || r.big !== 50000) process.exitCode = 1; else console.log('OK', mode);
} catch (e) { console.log('FALHA', e.message.slice(0, 400)); process.exitCode = 1; } finally { await b.close(); s.close(); }
