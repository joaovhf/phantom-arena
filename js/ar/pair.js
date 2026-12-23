// Alinhamento por movimento conjunto: dois celulares encostados percorrem o mesmo caminho; das duas trajetórias saem
// direção, posição e escala. JS puro. host: poses na arena; guest: poses no espaço do próprio rastreador.
const yawOf = q => Math.atan2(2 * (q[0] * q[2] + q[3] * q[1]), 1 - 2 * (q[0] * q[0] + q[1] * q[1]));
const ang = a => Math.atan2(Math.sin(a), Math.cos(a));
/** S: [{h:{p,q}, g:{p,q}}]; up: altura do celular convidado acima do anfitrião. Devolve {yaw,t,scale,rms,extent} onde arena->rastreador = T(t)·Ry(yaw), rastreador real = scale × medido. */
export function solvePair(S, { sixDof = true, freeScale = true, up = 0.075 } = {}) {
  const n = S.length; if (n < 12) return null; let sx = 0, sy = 0; for (const s of S) { const d = yawOf(s.g.q) - yawOf(s.h.q); sx += Math.cos(d); sy += Math.sin(d); } const yq = Math.atan2(sy, sx), steady = Math.hypot(sx, sy) / n;
  if (steady < .97) return { error: 'Os celulares se mexeram um em relação ao outro. Segure os dois bem juntos.' };
  const m = (k) => [0, 1, 2].map(i => S.reduce((a, s) => a + s[k].p[i], 0) / n), H = m('h'), G = m('g'); let a = 0, b = 0, hh = 0, gg = 0, ext = 0;
  for (const s of S) { const hx = s.h.p[0] - H[0], hz = s.h.p[2] - H[2], gx = s.g.p[0] - G[0], gz = s.g.p[2] - G[2]; a += hx * gx + hz * gz; b += hz * gx - hx * gz; hh += hx * hx + hz * hz; gg += gx * gx + gz * gz; }
  ext = Math.sqrt(hh / n) * 3.46; let yaw = yq, scale = 1; const moved = sixDof && ext > .45 && Math.sqrt(gg / n) > .06;
  if (moved) { yaw = Math.atan2(b, a); scale = freeScale ? Math.sqrt(hh / gg) : 1; if (Math.abs(ang(yaw - yq)) > .3) return { error: 'Os dois celulares precisam apontar para o mesmo lado.' }; if (scale < .5 || scale > 2) return { error: 'O rastreamento ainda não está estável. Tente de novo.' }; yaw = yq + ang(yaw - yq) * Math.min(1, ext / .8); }
  const c = Math.cos(yaw), s = Math.sin(yaw), R = p => [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]], h = R(H), t = [G[0] * scale - h[0], G[1] * scale - H[1] - up, G[2] * scale - h[2]]; let e = 0;
  for (const q of S) { const w = R(q.h.p); e += (w[0] + t[0] - q.g.p[0] * scale) ** 2 + (w[2] + t[2] - q.g.p[2] * scale) ** 2; } const rms = Math.sqrt(e / n);
  if (sixDof && rms > .12) return { error: 'As trajetórias não bateram. Mantenham os celulares encostados e andem devagar.' };
  return { yaw, t, scale, rms, extent: ext, moved };
}
