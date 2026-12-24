// Weapon meshes: PBR models (assets/weapons/*.glb) + wear/AO mask + runtime finish shader + attachments.
import { vmLight } from './vm-light.js';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const BASE = new URL('../../assets/weapons/', import.meta.url).href;
export const WEAPON_IDS = ['pistol', 'assault', 'carbine', 'smg', 'sniper', 'shotgun', 'lmg'];
const V = (x, y, z) => new THREE.Vector3(x, y, z);
// x right, y up, z back (metres, origin = right palm). opt/grip = attachment mounts.
const META = {
  pistol: { muzzle: V(0, .059, -.142), sight: V(0, .0752, .036), left: V(-.004, -.012, -.012), ejector: V(.013, .066, -.052), stock: V(0, .05, .05), opt: V(0, .0692, .019), optScale: .78, optParent: 'slide', magTop: .03, slideTravel: .040, slide: 'slide' },
  assault: { muzzle: V(0, .078, -.592), sight: V(0, .1245, .040), left: V(0, .050, -.300), ejector: V(.018, .078, -.070), stock: V(0, .035, .245), opt: V(0, .1047, -.035), grip: V(0, .0555, -.325), magTop: .018, slideTravel: .055, slide: 'bolt', charge: 'charge' },
  carbine: { muzzle: V(0, .078, -.462), sight: V(0, .1245, .040), left: V(0, .051, -.245), ejector: V(.018, .078, -.070), stock: V(0, .035, .228), opt: V(0, .1047, -.035), grip: V(0, .0568, -.275), magTop: .018, slideTravel: .055, slide: 'bolt', charge: 'charge' },
  smg: { muzzle: V(0, .072, -.375), sight: V(0, .1225, .035), left: V(0, .044, -.225), ejector: V(.018, .076, -.075), stock: V(0, .04, .237), opt: V(0, .1027, -.045), grip: V(0, .0495, -.245), magTop: .022, slideTravel: .04, slide: 'bolt', charge: 'charge' },
  sniper: { muzzle: V(0, .080, -.722), sight: V(0, .155, .06), left: V(0, .040, -.250), ejector: V(.018, .086, -.066), stock: V(0, .035, .33), opt: V(0, .1062, -.035), magTop: .024, slideTravel: .085, slide: 'bolt', boltAction: true, needsOptic: true },
  shotgun: { muzzle: V(0, .078, -.606), sight: V(0, .1210, .025), left: V(0, .034, -.335), ejector: V(.02, .076, -.09), stock: V(0, .03, .24), opt: V(0, .1012, -.055), slideTravel: .075, slide: 'pump', pump: true },
  lmg: { muzzle: V(0, .082, -.573), sight: V(0, .144, .045), left: V(0, .029, -.285), ejector: V(.024, .06, -.08), stock: V(0, .04, .285), opt: V(0, .1247, -.02), grip: V(0, .030, -.32), magTop: .03, slideTravel: .05, slide: 'charge', charge: 'charge', extScale: 1.12 },
};
export const weaponMeta = (id) => META[id] || META.assault;

// linear albedo of the coating
const FIN = { black: [.029, .030, .032], tan: [.235, .165, .098], fde: [.235, .165, .098], olive: [.060, .068, .036], od: [.060, .068, .036], green: [.060, .068, .036], grey: [.090, .096, .102], gray: [.090, .096, .102], worn: [.050, .050, .050], camo: [.16, .13, .08] };
const cache = { ready: null, gltf: {}, mask: {}, mats: {} };
/** view depth below which gun parts are cut: aiming, everything behind the receiver would sit against the eye. Driven by the view model. */
export const NEAR = { value: .03 };
let detailN = null, camoT = null;

function noiseTile(n, oct, seed) { // tileable value noise
  const h = new Float32Array(n * n); let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (const [cells, amp] of oct) {
    const g = Float32Array.from({ length: cells * cells }, rnd);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x / n * cells, v = y / n * cells, i = Math.floor(u), j = Math.floor(v); let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const G = (p, q) => g[((q + cells) % cells) * cells + (p + cells) % cells];
      h[y * n + x] += amp * ((G(i, j) * (1 - a) + G(i + 1, j) * a) * (1 - b) + (G(i, j + 1) * (1 - a) + G(i + 1, j + 1) * a) * b);
    }
  }
  return h;
}
export function heightToNormal(h, n, k) {
  const d = new Uint8Array(n * n * 4), at = (x, y) => h[((y + n) % n) * n + (x + n) % n];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let a = (at(x - 1, y) - at(x + 1, y)) * k, b = (at(x, y - 1) - at(x, y + 1)) * k; const l = 1 / Math.hypot(a, b, 1), i = (y * n + x) * 4;
    d[i] = (a * l * .5 + .5) * 255; d[i + 1] = (b * l * .5 + .5) * 255; d[i + 2] = (l * .5 + .5) * 255; d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return t;
}
export { noiseTile };
function textures() {
  if (detailN) return;
  detailN = heightToNormal(noiseTile(256, [[96, 1], [48, .5], [128, .35]], 7), 256, 1.6); detailN.channel = 1;
  const n = 256, a = noiseTile(n, [[5, 1], [11, .55], [23, .25]], 11), b = noiseTile(n, [[6, 1], [13, .5], [29, .25]], 77), d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) { const c = a[i] > 1.02 ? [66, 58, 42] : b[i] > 1.0 ? [98, 98, 68] : b[i] < .66 ? [44, 46, 36] : [150, 128, 94]; d.set([...c, 255], i * 4); }
  camoT = new THREE.DataTexture(d, n, n); camoT.colorSpace = THREE.SRGBColorSpace; camoT.wrapS = camoT.wrapT = THREE.RepeatWrapping; camoT.generateMipmaps = true; camoT.minFilter = THREE.LinearMipmapLinearFilter; camoT.magFilter = THREE.LinearFilter; camoT.needsUpdate = true;
}

/** Coated metal / polymer shader driven by vertex class (grey, metalness, tintable, roughness) and mask (AO, edge wear, grime). */
function gunMaterial(maskId, finish) {
  const key = maskId + ':' + finish; if (cache.mats[key]) return cache.mats[key];
  textures();
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1, aoMap: cache.mask[maskId], aoMapIntensity: 1, normalMap: detailN, normalScale: new THREE.Vector2(1, 1), envMapIntensity: 1 });
  const u = { uFin: { value: V(...(FIN[finish] || FIN.black)) }, uWear: { value: finish === 'worn' ? 1.5 : .62 }, uCamo: { value: finish === 'camo' ? 1 : 0 }, tCamo: { value: camoT }, uNear: NEAR };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color;varying vec4 vCls;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCls=color;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vCls;uniform vec3 uFin;uniform float uNear;uniform float uWear,uCamo;uniform sampler2D tCamo;')
      .replace('#include <color_fragment>', `
        if(vViewPosition.z<uNear) discard;
        vec4 pm=texture2D(aoMap,vAoMapUv);float gn=smoothstep(.28,.72,pm.b);
        float met=step(.4,vCls.g);
        float wear=clamp(smoothstep(.30,.95,pm.g*(.35+1.1*gn))*uWear,0.,1.);
        vec3 fin=mix(uFin,texture2D(tCamo,vNormalMapUv*.28).rgb*.55,uCamo)*mix(.80,1.12,met);
        vec3 base=mix(vec3(vCls.r),fin,vCls.b);
        base*=(.90+.20*gn)*mix(.45,1.,pm.r);
        vec3 worn=mix(base*1.9+.012,vec3(.30,.29,.28),met);
        base=mix(base,worn,wear*mix(.55,.85,met));
        diffuseColor.rgb=base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(mix(vCls.a+(gn-.5)*.22,.34,wear*met),.12,1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=clamp(mix(vCls.g,1.,wear*met),0.,1.);')
      .replace('#include <normal_fragment_maps>', THREE.ShaderChunk.normal_fragment_maps.replace('texture2D( normalMap, vNormalMapUv )', 'texture2D( normalMap, vNormalMapUv*mix(4.2,2.6,met) )').replace('mapN.xy *= normalScale;', 'mapN.xy *= normalScale*mix(.24,.07,met);'));
  };
  m.customProgramCacheKey = () => 'paGun1';
  return (cache.mats[key] = vmLight(m));
}
const simple = {};
function simpleMat(k) {
  if (simple[k]) return simple[k];
  const S = (c, r, m, o = {}) => new THREE.MeshStandardMaterial({ color: new THREE.Color(...c), roughness: r, metalness: m, ...o });
  const D = {
    pa_brass: () => S([.55, .36, .13], .34, 1), pa_copper: () => S([.52, .22, .10], .38, 1), pa_bare2: () => S([.11, .11, .115], .42, 1), pa_white: () => S([.62, .62, .58], .7, 0),
    pa_shell: () => S([.20, .018, .014], .5, 0), pa_glass: () => new THREE.MeshStandardMaterial({ color: 0x0a1210, roughness: .06, metalness: 0, transparent: true, opacity: .10, depthWrite: false, side: THREE.DoubleSide }),
    pa_lens: reticleMat,
  };
  const m = (D[k] || (() => S([.03, .03, .03], .5, .5)))(); m.name = k; return (simple[k] = vmLight(m));
}
/** Collimated reticle: dot stays on the bore axis whatever the eye position (like a real reflex sight). */
function reticleMat() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uHolo: { value: 0 } },
    vertexShader: 'varying vec3 vP;varying vec3 vC;void main(){vP=position;vC=(inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 vP;varying vec3 vC;uniform float uHolo;void main(){vec3 d=vP-vC;vec2 a=d.xy/max(1e-4,-d.z);if(d.z>0.)discard;float r=length(a);
      float w=fwidth(r)*1.2+.0002;float dotA=1.-smoothstep(.0042-w,.0042+w,r);float g=exp(-r*r/(.007*.007))*.45;
      float ring=uHolo*(1.-smoothstep(.0011,.0011+w,abs(r-.0165)));float t=uHolo*(1.-smoothstep(.0009,.0009+w,min(abs(a.x),abs(a.y))))*step(.0165,r)*step(r,.0215);
      float k=clamp(dotA+max(ring,t)*.9+g*.5,0.,1.);vec3 c=mix(vec3(.10,.16,.20),vec3(1.,.16,.10),k);gl_FragColor=vec4(c,max(k,.07));}`,
  });
}
let holoMat = null;

function dress(root, maskId, finish) {
  root.traverse((o) => {
    if (!o.isMesh) return; const k = o.material.name;
    o.material = k === 'pa_std' ? gunMaterial(maskId, finish) : simpleMat(k); o.castShadow = false; o.receiveShadow = false;
  });
  return root;
}

export function loadWeaponAssets(onProgress) {
  if (cache.ready) return cache.ready;
  const gl = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), tl = new THREE.TextureLoader(), ids = [...WEAPON_IDS, 'attach', 'scope']; let n = 0;
  return (cache.ready = Promise.all(ids.map(async (id) => {
    const [g, t] = await Promise.all([gl.loadAsync(BASE + id + '.glb'), id === 'scope' ? null : tl.loadAsync(BASE + id + '_mask.webp')]);
    if (t) { t.flipY = false; t.anisotropy = 2; t.colorSpace = THREE.NoColorSpace; cache.mask[id] = t; }
    cache.gltf[id] = g.scene; onProgress?.(++n / ids.length);
  })).then(() => true).catch((e) => { cache.ready = null; throw e; }));
}
const node = (id, name) => { const s = cache.gltf[id]; let r = null; s.traverse((o) => { if (!r && o.name === name) r = o; }); return r?.clone(true) || null; };

export const OPTIC_ALIAS = { iron: 'iron', reddot: 'red', red_dot: 'red', dot: 'red', holo: 'holo', holographic: 'holo', scope: 'scope', scope4x: 'scope', '4x': 'scope', acog: 'scope' };
const GRIP = { vertical: ['vert', 1], angled: ['angled', 1], stubby: ['vert', .62] };

export function createWeaponMesh(id, custom = {}, { lod = 0 } = {}) {
  custom = custom || {}; if (!META[id]) id = 'assault'; const M = META[id], fin = FIN[custom.finish] ? custom.finish : 'black';
  const g = new THREE.Group(); g.name = 'weapon_' + id;
  const ud = g.userData = { id, muzzle: M.muzzle.clone(), sight: M.sight.clone(), rightGrip: V(0, 0, 0), leftGrip: M.left.clone(), ejector: M.ejector.clone(), stock: M.stock.clone(), magNode: null, nodes: {}, optic: 'iron', meta: M };
  if (!cache.gltf[id]) return g;
  let opt = OPTIC_ALIAS[custom.optic] || 'iron'; if (M.needsOptic && opt === 'iron') opt = 'scope'; ud.optic = opt;
  if (lod > 0) {
    const l = node(id, 'lod1'); if (l) g.add(dress(l, id, fin));
  } else {
    for (const n of ['body', 'mag', 'trigger', 'slide', 'bolt', 'charge', 'pump', 'irons']) { const q = node(id, n); if (q) { const o = new THREE.Group(); o.name = n; o.add(dress(q, id, fin)); g.add(o); ud.nodes[n] = o; o.userData.home = o.position.clone(); } }
    ud.magNode = ud.nodes.mag || null;
    if (ud.magNode && /^ext/.test(custom.mag || '')) { const k = M.extScale || 1.32; ud.magNode.scale.y = k; ud.magNode.position.y = M.magTop * (1 - k); ud.magNode.userData.home.copy(ud.magNode.position); }
    const gr = GRIP[custom.grip];
    if (gr && (M.grip || M.pump)) { const o = new THREE.Group(); o.add(dress(node('attach', gr[0]), 'attach', fin)); o.scale.y = gr[1]; if (M.grip) { o.position.copy(M.grip); g.add(o); } else { o.position.set(0, .0255, -.345); ud.nodes.pump.add(o); } ud.gripNode = o; ud.gripKind = custom.grip; }
  }
  if (opt !== 'iron' && (lod === 0 || opt === 'scope')) {
    const host = lod === 0 && M.optParent ? ud.nodes[M.optParent] : g;
    let o;
    if (opt === 'scope') { o = new THREE.Group(); o.add(node('scope', 'Scope')); o.position.y = .027; if (o) o.traverse((q) => { if (q.isMesh) { const m = q.material; m.envMapIntensity = 1; } }); } else {
      o = dress(node('attach', opt), 'attach', fin);
      if (opt === 'holo') { holoMat ||= Object.assign(reticleMat(), {}); holoMat.uniforms.uHolo.value = 1; o.traverse((q) => { if (q.isMesh && q.material.name === 'pa_lens') q.material = holoMat; }); }
    }
    if (o) { const w = new THREE.Group(); w.add(o); w.position.copy(M.opt); w.scale.setScalar(M.optScale || 1); host.add(w); ud.opticNode = w; }
    const h = { red: .0395, holo: .034, scope: .027 }[opt] * (M.optScale || 1); ud.sight.set(0, M.opt.y + h, M.opt.z + (opt === 'scope' ? .11 : .045));
    if (ud.nodes.irons) ud.nodes.irons.visible = false; // folded down with an optic
  }
  return g;
}
