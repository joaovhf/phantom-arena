// WebAudio mixer: recorded gunshots (CC0), synthesised mechanics/UI. Positions are arena-space arrays.
const BASE = new URL('../../assets/audio/', import.meta.url).href, IDS = ['pistol', 'assault', 'carbine', 'smg', 'sniper', 'shotgun', 'lmg', 'step1', 'step2', 'step3', 'step4'];
const GAIN = { pistol: .8, assault: .95, carbine: .9, smg: .72, sniper: 1.1, shotgun: 1.1, lmg: 1 }, r = (a, b) => a + Math.random() * (b - a);
export function createAudio() {
  let ctx = null, master, noise, vol = .9, tries = 0, seen = -1, tag = null; const L = { p: [0, 1.5, 0], r: [1, 0, 0], f: [0, 0, -1] }, buf = {}, raw = {}, last = {};
  const loading = Promise.all(IDS.map(async (k) => { try { const q = await fetch(BASE + k + '.mp3'); if (q.ok) raw[k] = await q.arrayBuffer(); } catch { /* synth fallback */ } }));
  const init = () => {
    if (ctx) return; const C = globalThis.AudioContext || globalThis.webkitAudioContext; if (!C) return; ctx = new C({ latencyHint: 'interactive' });
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.knee.value = 10; comp.ratio.value = 6; comp.attack.value = .002; comp.release.value = .16; master = ctx.createGain(); master.gain.value = vol; master.connect(comp).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    loading.then(() => { for (const k in raw) if (!buf[k]) ctx.decodeAudioData(raw[k].slice(0), (b) => (buf[k] = b), () => {})?.catch?.(() => {}); });
    ctx.onstatechange = () => { if (ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {}); };
  };
  // iPhone: por padrão o som do navegador obedece à chave de silencioso; 'playback' o trata como jogo ou vídeo
  const loud = () => {
    try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch { /* iOS antigo */ }
    if (navigator.audioSession || !/iPhone|iPad|iPod/.test(navigator.userAgent)) return;
    if (!tag) { const n = 4410, b = new DataView(new ArrayBuffer(44 + n)), w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))); w(0, 'RIFF'); b.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 44100, true); b.setUint32(28, 44100, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); w(36, 'data'); b.setUint32(40, n, true); for (let i = 0; i < n; i++) b.setUint8(44 + i, 128); tag = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); tag.loop = true; tag.setAttribute('playsinline', ''); }
    if (tag.paused) tag.play().catch(() => {});
  };
  const on = () => { if (!ctx || vol <= 0) return false; if (ctx.state !== 'running') { ctx.resume().catch(() => {}); return false; } return true; };
  function out(pos, g = 1) { // distance gain + air lowpass + pan
    const o = ctx.createGain(); if (!pos) { o.gain.value = g; o.connect(master); return o; }
    const p = Array.isArray(pos) ? pos : [pos.x, pos.y, pos.z], dx = p[0] - L.p[0], dy = p[1] - L.p[1], dz = p[2] - L.p[2], d = Math.hypot(dx, dy, dz) || .01, side = (dx * L.r[0] + dy * L.r[1] + dz * L.r[2]) / d, fr = (dx * L.f[0] + dy * L.f[1] + dz * L.f[2]) / d;
    o.gain.value = g / (1 + d * .28); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(900, 15000 * Math.exp(-d / 11)) * (fr < 0 ? .62 : 1); o.connect(f);
    if (ctx.createStereoPanner) { const s = ctx.createStereoPanner(); s.pan.value = Math.max(-1, Math.min(1, side)) * .85 * Math.min(1, d); f.connect(s).connect(master); } else f.connect(master); return o;
  }
  const play = (k, o, rate = 1, t = 0) => { const s = ctx.createBufferSource(); s.buffer = buf[k]; s.playbackRate.value = rate; s.connect(o); s.start(ctx.currentTime + t); };
  function burst(o, t, dur, f, q, g, type = 'bandpass') { const T = ctx.currentTime + t, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), e = ctx.createGain(); s.buffer = noise; b.type = type; b.frequency.value = f; b.Q.value = q; e.gain.setValueAtTime(g, T); e.gain.exponentialRampToValueAtTime(.0005, T + dur); s.connect(b).connect(e).connect(o); s.start(T, Math.random() * .7, dur + .02); }
  function tone(o, t, f0, f1, dur, g, type = 'sine') { const T = ctx.currentTime + t, s = ctx.createOscillator(), e = ctx.createGain(); s.type = type; s.frequency.setValueAtTime(f0, T); s.frequency.exponentialRampToValueAtTime(Math.max(20, f1), T + dur); e.gain.setValueAtTime(0, T); e.gain.linearRampToValueAtTime(g, T + .002); e.gain.exponentialRampToValueAtTime(.0004, T + dur); s.connect(e).connect(o); s.start(T); s.stop(T + dur + .02); }
  // metal-on-metal mechanism: filtered transients plus short inharmonic partials
  const clack = (o, t, g = 1, p = 1) => { burst(o, t, .016, 2600 * p, 1.2, .8 * g); burst(o, t + .002, .05, 1100 * p, 2.5, .5 * g); tone(o, t, 1730 * p, 1500 * p, .035, .07 * g, 'triangle'); tone(o, t, 3170 * p, 2900 * p, .022, .04 * g); burst(o, t, .03, 260, 1, .5 * g, 'lowpass'); };
  const slide = (o, t, d, g = 1) => { const T = ctx.currentTime + t, s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), e = ctx.createGain(); s.buffer = noise; b.type = 'bandpass'; b.Q.value = 1.4; b.frequency.setValueAtTime(1500, T); b.frequency.linearRampToValueAtTime(3200, T + d); e.gain.setValueAtTime(0, T); e.gain.linearRampToValueAtTime(.13 * g, T + d * .4); e.gain.linearRampToValueAtTime(0, T + d); s.connect(b).connect(e).connect(o); s.start(T, Math.random() * .5, d); };
  const cloth = (o, t, d, g) => burst(o, t, d, 700, .5, g, 'lowpass');
  return {
    /** dentro de um toque. Abrir a câmera interrompe o áudio no iPhone; se ele não voltar com resume, o contexto é refeito. */
    unlock() {
      loud(); init(); if (!ctx) return; const stuck = ctx.state !== 'running' || ctx.currentTime === seen; seen = ctx.currentTime;
      if (!stuck) { tries = 0; return; } if (++tries > 3) { tries = 0; const c = ctx; ctx = null; c.onstatechange = null; c.close?.().catch?.(() => {}); init(); }
      const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, 22050); s.connect(ctx.destination); s.start(); ctx.resume().catch(() => {});
    },
    /** arma sobe até o olho, ou desce */
    aim(up) { if (!on()) return; const o = out(null, .75); cloth(o, 0, .13, .55); if (up) { slide(o, .03, .09, .8); clack(o, .13, .28, 1.35); } else { cloth(o, .06, .12, .4); clack(o, .1, .14, .9); } },
    shot(id, { pos, self } = {}) {
      if (!on()) return; const T = ctx.currentTime; if (!self && last.b && T - last.b < .018) return; if (!self) last.b = T;
      const o = out(self ? null : pos, (GAIN[id] || .9) * (self ? .85 : 1.1)); if (buf[id]) play(id, o, r(.965, 1.035)); else { burst(o, 0, .25, 900, .4, 1.4, 'lowpass'); burst(o, 0, .05, 3500, .6, .8); }
      if (!self) return; tone(o, 0, 120, 42, .11, .55);
      if (id === 'shotgun') { slide(o, .30, .10); clack(o, .40, .4, .8); slide(o, .46, .09); clack(o, .55, .5, .9); } else if (id === 'sniper') { clack(o, .38, .35, 1.2); slide(o, .45, .13); clack(o, .60, .4, .9); slide(o, .68, .12); clack(o, .82, .45); } else clack(o, .045, .10, 1.2);
      if (id !== 'shotgun') for (const t of [r(.55, .7), r(.75, .9)]) tone(o, t, r(4200, 5600), 4000, .05, .018);
    },
    reload(id, d = 2) {
      if (!on()) return; const o = out(null, .8);
      if (id === 'shotgun') { for (const k of [.24, .44, .64]) { cloth(o, d * (k - .08), .08, .12); clack(o, d * k, .4, .75); clack(o, d * k + .05, .25, 1.2); } slide(o, d * .80, .08); clack(o, d * .84, .7, .8); clack(o, d * .90, .8, .9); return; }
      cloth(o, d * .05, .12, .14); clack(o, d * .16, .5, 1.25); slide(o, d * .18, .12, .8); cloth(o, d * .32, .16, .12); slide(o, d * .48, .08, .9); clack(o, d * .54, .9, .7); burst(o, d * .54, .06, 180, .7, .7, 'lowpass'); slide(o, d * .70, .1, 1.2); clack(o, d * .745, .6, 1.05); clack(o, d * .79, .95, .85); cloth(o, d * .86, .14, .1);
    },
    empty() { if (on()) clack(out(null, .5), 0, .5, 1.5); },
    hit() { if (!on()) return; const o = out(null, .5); burst(o, 0, .03, 1900, 1.6, .7); tone(o, 0, 620, 420, .045, .16, 'triangle'); },
    kill() { if (!on()) return; const o = out(null, .55); burst(o, 0, .035, 1500, 1.4, .8); tone(o, 0, 520, 300, .07, .2, 'triangle'); burst(o, .075, .04, 1100, 1.6, .7); tone(o, .075, 390, 210, .1, .22, 'triangle'); },
    hurt() { if (!on()) return; const o = out(null, .8); tone(o, 0, 130, 48, .16, .7); burst(o, 0, .09, 480, .7, .7, 'lowpass'); },
    step(pos) { if (!on()) return; const T = ctx.currentTime; if (last.s && T - last.s < .06) return; last.s = T; const k = 'step' + (1 + (Math.random() * 4 | 0)), o = out(pos, .42); if (buf[k]) play(k, o, r(.9, 1.1)); else burst(o, 0, .07, 300, .8, .6, 'lowpass'); },
    ui(n) { if (!on()) return; const o = out(null, .28); if (n === 'switch') { cloth(o, 0, .14, .5); clack(o, .12, .8, 1.1); } else if (n === 'error') tone(o, 0, 210, 180, .12, .3, 'triangle'); else if (/^(ok|confirm|unlock)$/.test(n)) { burst(o, 0, .02, 1800, 2, .5); tone(o, .02, 660, 650, .07, .16, 'triangle'); } else { burst(o, 0, .014, 2300, 2, .6); tone(o, 0, 900, 700, .02, .1, 'triangle'); } },
    /** radio squelch cue (no voice) */
    radio(n) { if (!on()) return; const o = out(null, .32); burst(o, 0, .05, 2100, 3, .5); burst(o, .05, .16, 1500, 1.2, .12); tone(o, .06, 1180, 1180, .05, .10); if (/end|win|lose/.test(n)) tone(o, .13, 880, 880, .07, .10); burst(o, .21, .06, 1900, 2, .4); },
    setListener(p, q) { if (!p || !q) return; const [x, y, z, w] = Array.isArray(q) ? q : [q.x, q.y, q.z, q.w]; L.p = Array.isArray(p) ? [...p] : [p.x, p.y, p.z]; L.r = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)]; L.f = [-2 * (x * z + y * w), -2 * (y * z - x * w), -(1 - 2 * (x * x + y * y))]; },
    get volume() { return vol; }, set volume(v) { vol = Math.max(0, Math.min(1, +v || 0)); if (master) master.gain.value = vol; }, get context() { return ctx; }, get loaded() { return Object.keys(buf).length; },
  };
}
