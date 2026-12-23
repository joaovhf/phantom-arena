// PHANTOM ARENA — soldier assets: geometry, materials, uniform tint, class-specific gear.
import * as THREE from 'three';

const BASE = new URL('../../assets/soldiers/', import.meta.url).href;
export const A = { ready: false, J: [], P: [], I: {}, models: {}, clips: {}, makeWeapon: null };
let loading = null;

export function loadKit(onProgress) {
  if (loading) return loading;
  loading = (async () => {
    let done = 0; const total = 19; const tick = () => onProgress?.(Math.min(1, ++done / total));
    const [meta, buf] = await Promise.all([
      fetch(BASE + 'soldiers.json').then(r => r.json()).then(j => (tick(), j)),
      fetch(BASE + 'soldiers.bin').then(r => r.arrayBuffer()).then(b => (tick(), b))]);
    const tl = new THREE.TextureLoader(); const tex = {};
    const names = ['body_a', 'body_b', 'body_c', 'kit_a', 'kit_b', 'kit_c', 'kit_d', 'kit_e'].flatMap(n => [n + '_c', n + '_n']);
    await Promise.all(names.map(async n => {
      const t = await tl.loadAsync(BASE + n + '.webp'); t.flipY = false; t.anisotropy = 2;
      t.colorSpace = n.endsWith('_c') ? THREE.SRGBColorSpace : THREE.NoColorSpace; tex[n] = t; tick();
    }));
    A.J = meta.joints; A.P = meta.parents; A.J.forEach((n, i) => (A.I[n] = i));
    const at = (C, d, k, norm) => new THREE.BufferAttribute(new C(buf, d[0], d[1]), k, norm);
    for (const [k, m] of Object.entries(meta.models)) {
      const attrs = { position: at(Float32Array, m.pos, 3), normal: null, uv: at(Uint16Array, m.uv, 2, true), skinIndex: at(Uint8Array, m.si, 4), skinWeight: at(Uint8Array, m.sw, 4, true) };
      const n8 = new Int8Array(buf, m.nor[0], m.nor[1]); const n4 = new Int8Array(m.n * 4); // 4-byte aligned normals
      for (let i = 0; i < m.n; i++) { n4[i * 4] = n8[i * 3]; n4[i * 4 + 1] = n8[i * 3 + 1]; n4[i * 4 + 2] = n8[i * 3 + 2]; }
      attrs.normal = new THREE.BufferAttribute(n4, 4, true);
      const geo = m.idx.map(d => { const g = new THREE.BufferGeometry(); for (const a in attrs) g.setAttribute(a, attrs[a]); g.setIndex(at(Uint16Array, d, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 1.6); return g; });
      const bt = 'body_' + ({ d: 'c', e: 'b' }[k] || k);
      A.models[k] = { bind: m.bind.map(b => new THREE.Vector3(...b)), geo, tex: { body: [tex[bt + '_c'], tex[bt + '_n']], kit: [tex['kit_' + k + '_c'], tex['kit_' + k + '_n']] } };
    }
    for (const [k, c] of Object.entries(meta.clips)) {
      const data = new Float32Array(buf, c.data[0], c.data[1]);
      const C = (A.clips[k] = { n: c.n, dur: c.dur, stride: c.stride, data });
      if (k === 'idle') continue;
      // contact flags: ankle low and travelling backwards (+Z) in the character frame
      const z = (f, i) => data[((i + c.n) % c.n) * c.stride + 5 + f * 3];
      C.contact = [0, 1].map(f => Array.from({ length: c.n }, (_, i) => (data[i * c.stride + 4 + f * 3] < .022 && z(f, i + 1) > z(f, i - 1) ? 1 : 0)));
      let s = 0, m = 0; for (const f of [0, 1]) for (let i = 0; i < c.n; i++) if (C.contact[f][i] && C.contact[f][(i + 1) % c.n]) { s += z(f, i + 1) - z(f, i); m++; }
      C.speed = s / m / (c.dur / c.n);
    }
    try {
      const w = await import('./weapons3d.js'); await w.loadWeaponAssets?.(); w.createWeaponMesh('assault', {}, { lod: 1 }); A.makeWeapon = w.createWeaponMesh;
    } catch (e) { console.warn('soldiers: weapon stand-in in use:', e.message); }
    tick(); A.ready = true; onProgress?.(1);
  })();
  return loading;
}

// ---------- personagens escolhidos pelo jogador: cada um é baixado só quando aparece ----------
const extra = {};
export const hasModel = id => !!A.models[id];
export function loadChar(id) {
  if (A.models[id]) return Promise.resolve(); return extra[id] ??= (async () => {
    const U = BASE + 'x/', tl = new THREE.TextureLoader(), T = async n => { const t = await tl.loadAsync(U + n + '.webp'); t.flipY = false; t.anisotropy = 2; t.colorSpace = n.endsWith('_c') ? THREE.SRGBColorSpace : THREE.NoColorSpace; return t; };
    const [m, buf, ...t] = await Promise.all([fetch(U + id + '.json').then(r => r.json()), fetch(U + id + '.bin').then(r => r.arrayBuffer()), ...['body_' + id + '_c', 'body_' + id + '_n', 'kit_' + id + '_c', 'kit_' + id + '_n'].map(T)]), at = (C, d, k, n) => new THREE.BufferAttribute(new C(buf, d[0], d[1]), k, n);
    const n8 = new Int8Array(buf, m.nor[0], m.nor[1]), n4 = new Int8Array(m.n * 4); for (let i = 0; i < m.n; i++) n4.set(n8.subarray(i * 3, i * 3 + 3), i * 4);
    const attrs = { position: at(Float32Array, m.pos, 3), normal: new THREE.BufferAttribute(n4, 4, true), uv: at(Uint16Array, m.uv, 2, true), skinIndex: at(Uint8Array, m.si, 4), skinWeight: at(Uint8Array, m.sw, 4, true) };
    const geo = m.idx.map(d => { const g = new THREE.BufferGeometry(); for (const a in attrs) g.setAttribute(a, attrs[a]); g.setIndex(at(Uint16Array, d, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 1.6); return g; });
    A.models[id] = { x: true, eye: m.eye, bind: m.bind.map(b => new THREE.Vector3(...b)), geo: [geo[0], geo[1], geo[0], geo[1]], glass: geo[2], tex: { body: [t[0], t[1]], kit: [t[2], t[3]] } };
  })().catch(e => { delete extra[id]; throw e; });
}
function eyeOf(model) { // altura dos olhos vem do esqueleto; a profundidade, da própria pele do rosto
  const M = A.models[model]; if (M.eyeV) return M.eyeV; const e = M.eye || [0, 1.686, -.094], g = M.geo[1], P = g.attributes.position, U = g.attributes.uv, h = M.x ? .5 : .4; let z = 9; for (const i of g.index.array) if (U.getX(i) < .5 && U.getY(i) < h && Math.abs(P.getY(i) - e[1]) < .012 && Math.abs(P.getX(i)) < .045) z = Math.min(z, P.getZ(i));
  return M.eyeV = new THREE.Vector3(0, e[1], z < 9 ? z + .014 : e[2]);
}
export const glassMaterial = () => glassM ??= new THREE.MeshStandardMaterial({ color: 0x1d2326, roughness: .12, metalness: .35, transparent: true, opacity: .5, side: THREE.DoubleSide, depthWrite: false }); let glassM = null;

// ---------- uniforms ----------
import { maskTexture, maskMode, MASK_V, MASK_VB, MASK_F } from './masks.js';
import { CAMO, CAMO_GLSL } from './camo.js';
export const UNIFORMS = { // [tint, how much of the original digital camo hue is replaced]
  orig: [0xffffff, 0],  olive: [0x7d8058, .88], coyote: [0xa88c66, .9], grey: [0x7c8084, .85], navy: [0x4c5768, .9], acu: [0x8a9088, .25], selva: [0x5a5a3c, .95], deserto: [0xa88c66, .95], neve: [0xc4c8c6, .95], black: [0x3b3c3e, .92],
};
const ALIAS = { oliva: 'olive', green: 'olive', verde: 'olive', tan: 'coyote', desert: 'coyote', areia: 'coyote', urban: 'grey', gray: 'grey', cinza: 'grey', azul: 'navy', preto: 'black' };
export const uniformKey = u => UNIFORMS[u] ? u : ALIAS[String(u || '').toLowerCase()] || Object.keys(UNIFORMS).find(k => String(u || '').toLowerCase().includes(k)) || null;
const mats = new Map();
export function material(kind, model, uni, { mask = false, extra = false, face = 'none' } = {}) {
  const X = !!A.models[model].x, key = [A.models[model].tex[kind][0].uuid, uni, mask, extra, face].join();
  if (mats.has(key)) return mats.get(key);
  const [map, nrm] = A.models[model].tex[kind]; const [tint, amt] = UNIFORMS[uni];
  const m = new THREE.MeshStandardMaterial({ map, normalMap: nrm, normalScale: new THREE.Vector2(1, -1), roughness: .88, metalness: 0, vertexColors: extra, side: extra ? THREE.DoubleSide : THREE.FrontSide });
  m.envMapIntensity = .9; if (X && kind === 'kit') { m.alphaTest = .45; m.side = THREE.DoubleSide; }
  const u = { uTint: { value: new THREE.Color(tint) }, uAmt: { value: amt }, uMask: { value: mask ? 1 : 0 }, uPat: { value: CAMO[uni] ? 1 : 0 }, uK: { value: (CAMO[uni] || [0, 0, 0, 0]).map(c => new THREE.Color(c)) } };
  if (kind === 'kit') Object.assign(u, { uEye: { value: eyeOf(model) }, tMask: { value: maskMode(face) ? maskTexture(face) : null }, uMode: { value: maskMode(face) }, uHead: { value: new THREE.Vector2(.5, X ? model === 'rf' && maskMode(face) === 1 ? 1 : .5 : .4) } });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u); if (kind === 'kit') s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + MASK_V).replace('#include <begin_vertex>', '#include <begin_vertex>' + MASK_VB);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTint;uniform float uAmt,uMask;float vSkin,vMk;' + CAMO_GLSL + (kind === 'kit' ? MASK_F : ''))
      .replace('#include <map_fragment>', `#include <map_fragment>
        { float mk=texture2D(normalMap,vNormalMapUv).b; vSkin=1.-mk; float l=dot(diffuseColor.rgb,vec3(.3,.59,.11)); ${X ? 'float av=dot(texture2D(map,vMapUv,4.5).rgb,vec3(.3,.59,.11)); l=mix(l,clamp(l/max(av,.002),.45,1.7)*.22,uAmt);' : ''}
          vec3 cloth=mix(diffuseColor.rgb*.92,uTint*l*3.3,uAmt); if(uPat>.5) cloth=camo(vNormalMapUv*24.)*(.62+l*1.5);
          ${kind === 'kit' ? `vec2 hu=vNormalMapUv*vec2(2.,2.5); vec2 e=(hu-vec2(.5,.279))/vec2(.155,.037); float open=1.-smoothstep(.85,1.05,length(vec2(pow(abs(e.x),2.),pow(abs(e.y),2.))));
          float rib=.8+.2*sin(hu.x*520.)*sin(hu.y*300.); float bal=uMask*step(hu.y,.655)*step(hu.x,1.)*(1.-open);
          vec3 skin=mix(diffuseColor.rgb,(uTint*.32+.012)*rib*(.75+l*.9),bal);` : 'vec3 skin=diffuseColor.rgb;'}
          diffuseColor.rgb=mix(skin,cloth,mk); ${kind === 'kit' ? 'vMk=maskAt(vNormalMapUv); if(vMk>0.) diffuseColor.rgb=mix(diffuseColor.rgb,maskCol(),vMk);' : 'vMk=0.;'} }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(mix(roughnessFactor,.58,vSkin*(1.-uMask)),.86,vMk);')
      .replace('#include <normal_fragment_maps>', `
        { vec2 nxy=texture2D(normalMap,vNormalMapUv).xy*2.-1.; vec3 mapN=vec3(nxy*normalScale,sqrt(max(.05,1.-dot(nxy,nxy)))); normal=normalize(tbn*mapN); }`);
  };
  m.customProgramCacheKey = () => 'soldier-' + kind + X; mats.set(key, m); return m;
}
const bandMats = {};
export function bandMaterial(team) {
  const c = team === 'A' ? 0x2c4a63 : team === 'B' ? 0x6b2b25 : 0x77705a;
  return bandMats[c] ??= new THREE.MeshStandardMaterial({ color: c, roughness: .95 });
}

// ---------- class gear, one soft-skinned mesh per class ----------
// fabric regions of the body texture (u0,v0,u1,v1; v down)
const REG = { camo: [.06, .06, .24, .34], camo2: [.76, .06, .94, .34], molle: [.34, .585, .47, .695], molle2: [.52, .585, .635, .69] };
class Gear {
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.si = []; this.sw = []; this.ix = []; }
  add(g, bone, reg, col = 1, k = 1) {
    const base = this.p.length / 3, P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, r = REG[reg];
    const f = x => { x = Math.abs(x) % 2; return x > 1 ? 2 - x : x; };
    for (let i = 0; i < P.count; i++) {
      this.p.push(P.getX(i), P.getY(i), P.getZ(i)); this.n.push(N.getX(i), N.getY(i), N.getZ(i));
      this.u.push(r[0] + (r[2] - r[0]) * f(U.getX(i) * k), r[1] + (r[3] - r[1]) * f(U.getY(i) * k));
      this.c.push(...(typeof col === 'number' ? [col, col, col] : col));
      const w = typeof bone === 'function' ? bone(P.getX(i), P.getY(i), P.getZ(i)) : [[bone, 1]];
      for (let j = 0; j < 4; j++) { this.si.push(w[j] ? A.I[w[j][0]] : 0); this.sw.push(w[j] ? w[j][1] : 0); }
    }
    const ix = g.index ? g.index.array : Array.from({ length: P.count }, (_, i) => i); for (const i of ix) this.ix.push(base + i);
  }
  build() {
    const g = new THREE.BufferGeometry(), F = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k));
    F('position', this.p, 3); F('normal', this.n, 3); F('uv', this.u, 2); F('color', this.c, 3); F('skinWeight', this.sw, 4);
    g.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(this.si, 4)); g.setIndex(this.ix); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 1.6); return g;
  }
}
function weldNormals(g) { // smooth shading across duplicated edge vertices
  const p = g.attributes.position, n = g.attributes.normal, m = new Map(), k = i => [p.getX(i), p.getY(i), p.getZ(i)].map(x => Math.round(x * 2e4)).join();
  for (let i = 0; i < p.count; i++) { const e = m.get(k(i)) || [0, 0, 0]; e[0] += n.getX(i); e[1] += n.getY(i); e[2] += n.getZ(i); m.set(k(i), e); }
  for (let i = 0; i < p.count; i++) { const e = m.get(k(i)), l = Math.hypot(...e) || 1; n.setXYZ(i, e[0] / l, e[1] / l, e[2] / l); }
}
// soft pouch: box with rounded edges and a bulge, like filled fabric
function pouch(w, h, d, { r = .016, bulge = .012, seg = 6, taper = 0 } = {}) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, 4), p = g.attributes.position, v = new THREE.Vector3(), c = new THREE.Vector3(), hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r, cl = THREE.MathUtils.clamp;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const fx = v.x / (w / 2), fy = v.y / (h / 2), fz = v.z / (d / 2);
    c.set(cl(v.x, -hx, hx), cl(v.y, -hy, hy), cl(v.z, -hz, hz)); v.sub(c); if (v.lengthSq() > 1e-12) v.normalize().multiplyScalar(r); v.add(c);
    v.z += Math.sign(fz) * bulge * (1 - fx * fx) * (1 - fy * fy) * Math.abs(fz); v.x += Math.sign(fx) * bulge * .6 * (1 - fz * fz) * (1 - fy * fy) * Math.abs(fx);
    const t = 1 - taper * (fy * .5 + .5); p.setXYZ(i, v.x * t, v.y, v.z * t);
  }
  g.computeVertexNormals(); weldNormals(g); return g;
}
// curved armour plate following a cylinder section, rounded outline, thin at the rim. Outer face looks at -Z.
function plate(w, h, R, th, { seg = 10 } = {}) {
  const g = new THREE.BoxGeometry(w, h, th, seg, seg, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) / (w / 2), y = p.getY(i) / (h / 2), z = p.getZ(i);
    const e = Math.max(Math.abs(x), Math.abs(y)), l = Math.pow(x ** 4 + y ** 4, .25) || 1; x *= e / l; y *= e / l;
    z *= .4 + .6 * Math.min(1, (1 - e) * 5); const a = x * w / 2 / R;
    p.setXYZ(i, -Math.sin(a) * (R + z), y * h / 2, -(Math.cos(a) * (R + z) - R));
  }
  g.computeVertexNormals(); weldNormals(g); return g;
}
const M = (g, x, y, z, rx = 0, ry = 0, rz = 0) => { g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z)); return g; };
const torso = (x, y) => { const t = THREE.MathUtils.clamp((y - 1.12) / .2, 0, 1); return [['Spine2', t], ['Spine1', 1 - t]]; };

export const CLASS = {
  scout: { model: 'd', scale: .985, bulk: .98, uni: 'olive', gear: ['neckwrap'] },
  assault: { model: 'b', scale: 1, bulk: 1, uni: 'coyote', gear: ['assaultpack'] },
  defender: { model: 'c', scale: 1.01, bulk: 1.03, uni: 'olive', gear: ['ruck', 'collar'] },
  marksman: { model: 'e', scale: .99, bulk: .99, uni: 'olive', gear: ['ghillie'] },
  hunter: { model: 'a', scale: 1, bulk: 1, uni: 'grey', gear: ['neckwrap', 'assaultpack'], mask: true },
  heavy: { model: 'a', scale: 1.045, bulk: 1.08, uni: 'coyote', gear: ['collar', 'shoulders', 'groin', 'thighs', 'ruck'] },
  commander: { model: 'e', scale: 1.01, bulk: 1.01, uni: 'navy', gear: ['radio', 'neckwrap'] },
  boss: { model: 'c', scale: 1.06, bulk: 1.12, uni: 'black', gear: ['collar', 'shoulders', 'groin', 'thighs', 'arms', 'chestplate', 'radio'], mask: true },
};
const gearCache = {};
export function classGear(cls) {
  if (cls in gearCache) return gearCache[cls];
  const C = CLASS[cls], B = A.models[C.model].bind, I = A.I, g = new Gear(), has = n => C.gear.includes(n);
  const back = .165; // rear face of the vest (z)
  if (has('assaultpack')) {
    g.add(M(pouch(.27, .37, .13, { bulge: .02, taper: .08, seg: 8 }), 0, 1.27, back + .06), torso, 'camo', .95);
    g.add(M(pouch(.21, .16, .05, { bulge: .014 }), 0, 1.18, back + .145), torso, 'molle', .95);
    g.add(M(pouch(.19, .08, .04), 0, 1.36, back + .135, -.12), torso, 'camo2', .9);
  }
  if (has('ruck')) {
    g.add(M(pouch(.33, .47, .19, { bulge: .03, r: .03, taper: .06, seg: 8 }), 0, 1.24, back + .09), torso, 'camo', .92);
    g.add(M(pouch(.34, .1, .2, { bulge: .02, r: .03 }), 0, 1.46, back + .085, -.12), torso, 'camo2', .95);
    for (const s of [-1, 1]) g.add(M(pouch(.08, .26, .12, { bulge: .016 }), s * .185, 1.16, back + .08), torso, 'molle', .95);
    g.add(M(pouch(.24, .22, .06, { bulge: .016 }), 0, 1.14, back + .2), torso, 'molle2', .95);
    g.add(M(new THREE.CapsuleGeometry(.062, .3, 4, 12), 0, .97, back + .09, 0, 0, Math.PI / 2), torso, 'camo', .72);
    for (const s of [-1, 1]) g.add(M(new THREE.TorusGeometry(.065, .006, 5, 14), s * .1, .97, back + .09, 0, Math.PI / 2), torso, 'molle', .5);
  }
  if (has('radio')) {
    g.add(M(pouch(.13, .25, .075, { bulge: .008 }), .07, 1.27, back + .035), torso, 'molle', .9);
    g.add(M(pouch(.13, .17, .06), -.08, 1.22, back + .03), torso, 'camo', .9);
    g.add(M(new THREE.CylinderGeometry(.0025, .005, .52, 6), .115, 1.64, back + .055, -.09, 0, -.05), 'Spine2', 'molle', .1);
    g.add(M(new THREE.CylinderGeometry(.009, .009, .05, 8), .115, 1.4, back + .04), 'Spine2', 'molle', .12);
  }
  if (has('collar')) for (const s of [-1, 1]) g.add(M(plate(.2, .075, .11, .02), s * .05, 1.535, -.0, 0, -s * 1.0), 'Spine2', 'molle2', .85);
  if (has('neckwrap')) {
    const t = new THREE.TorusGeometry(.078, .03, 9, 26), p = t.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(y, x), w = 1 + .13 * Math.sin(a * 5 + z * 60); p.setXYZ(i, x * 1.02, z * 1.25 * w - Math.max(0, y) * .22, -y * (1 + .05 * w)); }
    t.computeVertexNormals(); weldNormals(t); g.add(M(t, 0, 1.545, -.005), 'Neck', 'camo', [.8, .76, .68], 2);
  }
  const Q = new THREE.Matrix4(), Q2 = new THREE.Matrix4();
  for (const [L, s] of [['L', -1], ['R', 1]]) {
    const j = n => B[I[L + '_' + n]], ua = j('UpperArm'), fa = j('Forearm'), ha = j('Hand'), th = j('Thigh'), cf = j('Calf');
    const limb = (a, b, t, off, gp, bone, reg, c) => { // plate on the outer side of an arm segment
      const d = b.clone().sub(a).normalize(), o = new THREE.Vector3(-d.y * s, d.x * s, 0).normalize(), pos = a.clone().lerp(b, t).addScaledVector(o, off); if (o.x * s < 0) o.negate();
      const up = d.clone().negate(), z = o.clone().negate(), x = up.clone().cross(z); Q.makeBasis(x, up, z).setPosition(pos); gp.applyMatrix4(Q); g.add(gp, bone, reg, c); };
    if (has('shoulders')) { limb(ua, fa, .1, .082, plate(.18, .16, .09, .02), L + '_UpperArm', 'molle', .85); limb(ua, fa, .52, .072, plate(.155, .12, .075, .018), L + '_UpperArm', 'molle', .78); }
    if (has('arms')) limb(fa, ha, .45, .055, plate(.12, .17, .055, .014), L + '_Forearm', 'molle', .55);
    if (has('thighs')) { g.add(M(plate(.17, .23, .1, .018), th.x + s * .03, .72, -.1, 0, -s * .4), L + '_Thigh', 'molle2', .8); g.add(M(plate(.115, .25, .065, .014), cf.x + s * .004, .31, -.075), L + '_Calf', 'molle', .55); }
  }
  if (has('groin')) g.add(M(plate(.2, .2, .16, .02), 0, .86, -.15, .1), 'Pelvis', 'molle', .85);
  if (has('chestplate')) g.add(M(plate(.27, .24, .22, .026), 0, 1.33, -.175, .04), torso, 'molle2', .7);
  if (has('ghillie')) ghillie(g, B);
  return (gearCache[cls] = g.p.length ? g.build() : null);
}
function ghillie(g, B) { // hood + shoulder drape: net shell with burlap strips
  let seed = 7; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const w = (x, y) => y > 1.6 ? [['Head', 1]] : y > 1.48 ? [['Neck', .5], ['Spine2', .5]] : torso(x, y);
  const strips = (n, fn) => { const P = [], N = [], U = [], ix = [];
    for (let i = 0; i < n; i++) { const [o, nr, len] = fn(), t = V(R() - .5, .01, R() - .5).cross(nr).normalize()
        .multiplyScalar(.007 + R() * .011), b = P.length / 3, u0 = (i % 17) / 17;
      const d = nr.clone().multiplyScalar(.16 + R() * .3).add(V((R() - .5) * .75, -.8, (R() - .5) * .75)).normalize();
      const out = t.clone().cross(d).dot(nr) > 0;
      for (let k = 0; k < 4; k++) { const q = o.clone().addScaledVector(d, len * k / 3), ww = [.7, 1, .9, .35][k]; q.y -= .3 * len * (k / 3) ** 2; P.push(q.x - t.x * ww, q.y - t.y * ww, q.z - t.z * ww, q.x + t.x * ww, q.y + t.y * ww, q.z + t.z * ww); N.push(nr.x, nr.y, nr.z, nr.x, nr.y, nr.z); U.push(u0, k / 3, u0 + .06, k / 3); if (k) { const i0 = b + k * 2 - 2; ix.push(...(out ? [i0, i0 + 1, i0 + 2, i0 + 2, i0 + 1, i0 + 3] : [i0 + 1, i0, i0 + 2, i0 + 1, i0 + 2, i0 + 3])); } } }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); G.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); G.setIndex(ix); return G; };
  const h = B[A.I.Head], C = V(0, h.y + .13, h.z + .012), hood = new THREE.SphereGeometry(1, 20, 14, 0, Math.PI * 2, 0, Math.PI * .72), p = hood.attributes.position, idx = [];
  for (let i = 0; i < p.count; i++) p.setXYZ(i, C.x + p.getX(i) * .112, C.y + p.getY(i) * .135, C.z + p.getZ(i) * .132 + (p.getY(i) < 0 ? -p.getY(i) * .02 : 0));
  for (let i = 0; i < hood.index.count; i += 3) { const a = [0, 1, 2].map(k => hood.index.array[i + k]), y = a.reduce((s, j) => s + p.getY(j) / 3, 0), z = a.reduce((s, j) => s + p.getZ(j) / 3, 0); if (!(y < C.y + .062 && z < C.z - .035)) idx.push(...a); }
  hood.setIndex(idx); hood.computeVertexNormals(); g.add(hood, 'Head', 'camo', [.62, .64, .5], 2);
  for (const [n, col] of [[210, [.62, .64, .44]], [190, [.42, .44, .29]], [120, [.78, .68, .48]]]) {
    g.add(strips(n, () => { const a = R() * 6.283, y = R() * 1.15 - .15, r = Math.sqrt(Math.max(0, 1 - y * y)), v = V(Math.cos(a) * r, y, Math.sin(a) * r); if (v.y < .5 && v.z < -.2) v.z *= -1; return [V(C.x + v.x * .113, C.y + v.y * .136, C.z + v.z * .133), v, .035 + R() * .045]; }), w, 'camo2', col);
    g.add(strips(n, () => { const x = (R() - .5) * .42, z = R(), y = 1.515 - Math.abs(x) * .22; return [V(x, y - z * .24, .1 + Math.min(z, .4) * .16 - Math.abs(x) * .1), V(x, .25, 1).normalize(), .06 + R() * .07]; }), w, 'camo', col);
    for (const [L, s] of [['L', -1], ['R', 1]]) g.add(strips(n >> 1, () => { const t = R() * .8, o = B[A.I[L + '_UpperArm']].clone().lerp(B[A.I[L + '_Forearm']], t), an = R() * 4 - .4, nr = V(s * Math.cos(an) * .7, Math.cos(an) * .7, Math.sin(an)).normalize(); return [o.addScaledVector(nr, .062 - t * .012), nr, .045 + R() * .055]; }), L + '_UpperArm', 'camo2', col);
  }
}
const bandCache = {};
export function armband(model) { // duplicate the sleeve surface between two cuts, pushed out a few mm: fits and deforms with the sleeve
  if (bandCache[model]) return bandCache[model];
  const M0 = A.models[model], g = M0.geo[0], P = g.attributes.position, N = g.attributes.normal, S = g.attributes.skinIndex, W = g.attributes.skinWeight, ix = g.index.array;
  const a = M0.bind[A.I.L_UpperArm], d = M0.bind[A.I.L_Forearm].clone().sub(a), l2 = d.lengthSq(), v = new THREE.Vector3(), lo = .42, hi = .58;
  const V = i => { v.fromBufferAttribute(P, i).sub(a); const t = v.dot(d) / l2; return { p: [P.getX(i), P.getY(i), P.getZ(i)], n: [N.getX(i), N.getY(i), N.getZ(i)], t, i, near: v.addScaledVector(d, -t).length() < .1 }; };
  const mix = (q, r, t) => { const k = (t - q.t) / (r.t - q.t); return { p: q.p.map((x, j) => x + (r.p[j] - x) * k), n: q.n.map((x, j) => x + (r.n[j] - x) * k), t, i: k < .5 ? q.i : r.i }; };
  const clip = (poly, c, keep) => { const o = []; poly.forEach((q, j) => { const r = poly[(j + 1) % poly.length], k1 = keep(q.t), k2 = keep(r.t); if (k1) o.push(q); if (k1 !== k2) o.push(mix(q, r, c)); }); return o; };
  const p = [], n = [], si = [], sw = [];
  for (let i = 0; i < ix.length; i += 3) { const f = [V(ix[i]), V(ix[i + 1]), V(ix[i + 2])]; if (!f.every(x => x.near)) continue; let poly = clip(f, lo, t => t >= lo); if (poly.length) poly = clip(poly, hi, t => t <= hi);
    for (let k = 1; k + 1 < poly.length; k++) for (const q of [poly[0], poly[k], poly[k + 1]]) { p.push(...q.p.map((x, j) => x + q.n[j] * .005)); n.push(...q.n); for (let c = 0; c < 4; c++) { si.push(S.getComponent(q.i, c)); sw.push(W.getComponent(q.i, c)); } } }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); o.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(si, 4)); o.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4)); o.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 1.6);
  return (bandCache[model] = o);
}

// ---------- weapon ----------
export function weaponMesh(id, custom, lod) {
  if (A.makeWeapon) try { const m = A.makeWeapon(id, custom, { lod }); if (m?.userData?.leftGrip) return m; } catch (e) { console.warn('weapon', id, e.message); }
  const o = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x1c1d1e, roughness: .55, metalness: .5 }), V = (x, y, z) => new THREE.Vector3(x, y, z);
  const b = (w, h, d, x, y, z, rx = 0) => { const q = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); q.position.set(x, y, z); q.rotation.x = rx; q.castShadow = true; o.add(q); return q; };
  if (id === 'pistol') { b(.028, .034, .19, 0, .06, -.06); b(.026, .11, .045, 0, 0, 0, .2); o.userData = { muzzle: V(0, .06, -.16), sight: V(0, .085, .03), rightGrip: V(0, 0, 0), leftGrip: V(-.01, -.02, -.005), stock: V(0, .05, .05), ejector: V(.02, .06, -.03) }; }
  else { b(.045, .07, .24, 0, .07, -.06); b(.045, .05, .28, 0, .08, -.31); b(.016, .016, .2, 0, .08, -.52); b(.04, .1, .22, 0, .055, .2); b(.03, .11, .04, 0, -.01, .01, .3); const mag = b(.026, .17, .06, 0, -.03, -.13, -.12); b(.03, .04, .07, 0, .13, -.05); o.userData = { muzzle: V(0, .08, -.62), sight: V(0, .14, 0), rightGrip: V(0, 0, 0), leftGrip: V(0, .05, -.3), stock: V(0, .06, .31), ejector: V(.03, .08, -.06), magNode: mag }; }
  return o;
}
