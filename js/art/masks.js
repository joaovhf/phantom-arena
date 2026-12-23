// Máscaras pintadas no rosto do personagem: desenhadas aqui mesmo, projetadas em volta da cabeça. Nenhuma imagem para baixar.
import * as THREE from 'three';
export const MASKS = ['none', 'bala', 'lenco', 'meia', 'dentes', 'caveira', 'sangue'];
const S = 512, tex = {};
// a imagem cobre 180 graus em volta do rosto (largura) e 30 cm de altura; olhos em (0, EY)
const EY = .36, X = m => S / 2 + m * S / .30, Y = m => (EY - m / .30) * S;
function noise(g, a, n = 5200) { let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < n; i++) { g.fillStyle = r() > .5 ? `rgba(255,255,255,${a * r()})` : `rgba(0,0,0,${a * 1.6 * r()})`; g.fillRect(r() * S, r() * S, 1 + r() * 3, 1 + r() * 2); } }
const blob = (g, pts, c, blur = 0) => { g.save(); g.filter = blur ? `blur(${blur}px)` : 'none'; g.fillStyle = c; for (const k of [-1, 1]) { g.beginPath(); pts.forEach((p, i) => { const q = p.map((v, j) => j % 2 ? Y(v) : X(v * k)); i ? q.length === 2 ? g.lineTo(...q) : g.quadraticCurveTo(...q) : g.moveTo(...q); }); g.closePath(); g.fill(); } g.restore(); };
function teeth(g, c, lo) { // dentes e mandíbula
  g.fillStyle = c; const n = 5, w = .0098; for (const k of [-1, 1]) for (let i = 0; i < n; i++) for (const [y, h] of [[-.060, .0155 - i * .0012], [-.078, .0145 - i * .0012]]) { const x = k * (w / 2 + i * w * .98) - w * .43, dy = i * i * .0004; g.beginPath(); g.roundRect(X(x), Y(y + dy), w * .86 * S / .3, h * S / .3, 3); g.fill(); }
  g.strokeStyle = lo; g.lineWidth = 2; g.beginPath(); g.moveTo(X(-.05), Y(-.0755)); g.quadraticCurveTo(X(0), Y(-.079), X(.05), Y(-.0755)); g.stroke();
}
function skull(g, bone, dark, half) {
  g.save(); if (half) { g.beginPath(); g.rect(0, Y(-.022), S, S); g.clip(); }
  blob(g, [[0, .098], [.052, .098, .066, .05], [.072, .02, .066, -.012], [.066, -.034, .052, -.044], [.046, -.07, .043, -.088], [.03, -.112, 0, -.113]], bone, 2.5); // crânio e queixo
  blob(g, [[.066, -.006], [.078, -.02, .062, -.036], [.05, -.044, .034, -.036], [.05, -.024, .066, -.006]], 'rgba(255,255,255,.22)', 3); // maçã do rosto
  blob(g, [[.036, -.044], [.056, -.046, .053, -.062], [.047, -.088, .041, -.092], [.045, -.066, .036, -.044]], dark, 3); // cova da bochecha
  blob(g, [[.010, .012], [.030, .025, .049, .012], [.056, -.006, .046, -.022], [.030, -.031, .014, -.019], [.006, -.006, .010, .012]], dark, 2); // órbitas
  blob(g, [[0, -.020], [.004, -.022, .012, -.044], [.011, -.051, .002, -.046], [0, -.046]], dark, 1); // nariz
  g.fillStyle = dark; g.fillRect(X(-.045), Y(-.0565), .09 * S / .3, .040 * S / .3); teeth(g, bone, dark);
  g.strokeStyle = dark; g.globalAlpha = .7; g.lineWidth = 1.5; for (const c of [[.018, .088, .026, .066, .020, .052], [-.034, .078, -.026, .062, -.036, .046], [.050, .020, .057, .032, .052, .046]]) { g.beginPath(); g.moveTo(X(c[0]), Y(c[1])); g.lineTo(X(c[2]), Y(c[3])); g.lineTo(X(c[4]), Y(c[5])); g.stroke(); }
  g.restore();
}
export function maskTexture(id) {
  if (tex[id]) return tex[id]; const c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'); g.fillStyle = id === 'sangue' ? '#2a0808' : '#17181a'; g.fillRect(0, 0, S, S);
  if (id === 'caveira') skull(g, '#c6bfac', '#0b0b0c'); else if (id === 'sangue') skull(g, '#7c1712', '#0d0405'); else if (id === 'meia') skull(g, '#c3bca9', '#0c0c0d', true);
  else if (id === 'dentes') { g.fillStyle = '#5c1512'; g.beginPath(); g.ellipse(X(0), Y(-.068), .054 * S / .3, .025 * S / .3, 0, 0, 7); g.fill(); g.fillStyle = '#e6e0d0'; for (const k of [-1, 1]) for (let i = 0; i < 6; i++) { const x = k * (.0045 + i * .009), t = Math.sqrt(Math.max(0, 1 - (x / .054) ** 2)) * .025; for (const s of [1, -1]) { g.beginPath(); g.moveTo(X(x - .0045), Y(-.068 + s * t)); g.lineTo(X(x + .0045), Y(-.068 + s * t)); g.lineTo(X(x), Y(-.068 + s * t * .12)); g.fill(); } } }
  else if (id === 'lenco') { g.fillStyle = '#c9c0a4'; g.fillRect(0, 0, S, S); g.strokeStyle = '#1d1e1c'; for (let a = -S; a < S * 2; a += 22) { g.lineWidth = 5; g.beginPath(); g.moveTo(a, 0); g.lineTo(a + S, S); g.moveTo(a + S, 0); g.lineTo(a, S); g.stroke(); } }
  noise(g, .10); const t = tex[id] = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
/* cobertura: 1 cabeça toda menos os olhos, 2 do nariz para baixo */
export const maskMode = id => !id || id === 'none' ? 0 : ['lenco', 'meia', 'dentes'].includes(id) ? 2 : 1;
export const MASK_V = 'varying vec3 vFc;uniform vec3 uEye;', MASK_VB = '\nvFc=position-uEye;';
export const MASK_F = `varying vec3 vFc;uniform sampler2D tMask;uniform float uMode;uniform vec2 uHead;
float maskAt(vec2 uv){if(uMode<.5||uv.x>uHead.x||uv.y>uHead.y)return 0.;float a=atan(vFc.x,.075-vFc.z);float bot=smoothstep(-.185,-.178,vFc.y);
if(uMode>1.5)return bot*(1.-smoothstep(-.024,-.020,vFc.y+.10*a*a*.12-max(0.,.012-abs(vFc.x))*.55));
vec2 e=vec2(abs(vFc.x)-.031,vFc.y-.001)/vec2(.0185,.0105);float hole=vFc.z>.045?0.:1.-smoothstep(.9,1.05,dot(e,e));return bot*(1.-hole);}
vec3 maskCol(){float a=atan(vFc.x,.075-vFc.z)*.095;return texture2D(tMask,vec2(.5+a/.30,1.-(${EY.toFixed(2)}-vFc.y/.30))).rgb;}`;
