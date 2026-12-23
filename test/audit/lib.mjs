import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import { serve } from '../serve.mjs'; import { stub } from '../stubs.mjs';
export const ok = (c, t) => console.log(c ? 'OK    ' : 'FALHA ', t);
export async function boot(port, { proxy, vp = { width: 667, height: 375 } } = {}) {
  const s = await serve(port), b = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'], ...(proxy ? { proxy: { server: process.env.HTTPS_PROXY, bypass: 'localhost,127.0.0.1' } } : {}) });
  const base = `http://localhost:${port}/`, ext = new Set(), errs = [];
  const page = async (o = {}) => {
    const c = o.ctx || await b.newContext({ viewport: o.vp || vp, deviceScaleFactor: 1, hasTouch: true, isMobile: true, ...(o.ua ? { userAgent: o.ua } : {}), locale: 'pt-BR', permissions: o.perm || ['camera', 'accelerometer', 'gyroscope', 'magnetometer'] });
    const p = await c.newPage(); p.setDefaultTimeout(o.to || 9000); if (o.real) { } else { process.env.STUB = 'all'; await stub(p); }
    p.on('request', r => { const u = new URL(r.url()); if (u.hostname && u.hostname !== 'localhost') ext.add(u.hostname); });
    p.on('pageerror', e => { errs.push(e.message); console.log('  [' + (o.name || 'p') + '] ERRO', e.message, (e.stack || '').split('\n')[1]); }); p.on('console', m => m.type() === 'error' && !/favicon/.test(m.text()) && (errs.push(m.text()), console.log('  [' + (o.name || 'p') + '] console', m.text().slice(0, 200))));
    await p.addInitScript(o => { try { if (o.raw !== undefined) localStorage['phantom-arena-v1'] = o.raw; else localStorage['phantom-arena-v1'] ||= JSON.stringify({ name: o.name, setup: true, safety: true, settings: { tracking: o.tracking || 'sim', quality: 'low' }, ...o.prof }); } catch { } }, { raw: o.raw, name: o.name || 'Falcão', tracking: o.tracking, prof: o.prof });
    if (o.init) await p.addInitScript(o.init);
    await p.goto(base + (o.q || '')); if (!o.noready) await p.waitForFunction('window.__app?.ready', null, { timeout: 40000 }); p.ctx = c; return p;
  };
  return { b, page, base, ext, errs, end: async () => { await b.close(); s.close(); } };
}
/* orientação simulada p/ giroscópio */
export async function gyro(p) { const cdp = await p.context().newCDPSession(p), O = [0, 35]; let k = 0; const iv = setInterval(() => cdp.send('DeviceOrientation.setDeviceOrientationOverride', { alpha: ((O[0] % 360) + 360 + (k++ % 2) * .3) % 360, beta: 0, gamma: -(90 - O[1]) }).catch(() => { }), 60); return { set: async (y, d) => { O[0] = y; O[1] = d; await p.waitForTimeout(800); }, stop: () => clearInterval(iv) }; }
