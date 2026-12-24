// First-person view model: gloved skinned hands solved against the weapon's real volumes, sleeves, recoil, reload, ADS.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { vmLight, vmLevel, vmSelfTest, vmSafe, vmReset } from './vm-light.js';
import { loadWeaponAssets, createWeaponMesh, heightToNormal, noiseTile, NEAR } from './weapons3d.js';

const HB = new URL('../../assets/hands/', import.meta.url).href;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), clamp = THREE.MathUtils.clamp, ss = THREE.MathUtils.smoothstep, X = V(1, 0, 0), Y = V(0, 1, 0);
const CH = { t: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'], i: null, m: null, r: null, p: null };
for (const [k, n] of [['i', 'index'], ['m', 'middle'], ['r', 'ring'], ['p', 'pinky']]) CH[k] = ['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip'].map((s) => `${n}-finger-${s}`);
const RAD = { t: .0112, i: .0098, m: .0100, r: .0095, p: .0086 };

export const GLOVES = [
  { id: 'black', name: 'Tática preta', unlockLevel: 1, back: [.042, .044, .048], palm: [.062, .060, .058], trim: [.018, .018, .020], rough: .86, palmRough: .62 },
  { id: 'combat', name: 'Combate verde', unlockLevel: 2, back: [.062, .068, .040], palm: [.150, .112, .070], trim: [.034, .037, .024], rough: .92, palmRough: .66 },
  { id: 'camo', name: 'Camuflada', unlockLevel: 4, back: [.16, .13, .085], palm: [.120, .092, .060], trim: [.050, .043, .030], rough: .92, palmRough: .68, camo: 1 },
  { id: 'guard', name: 'Proteção reforçada', unlockLevel: 6, back: [.026, .027, .029], palm: [.034, .033, .033], trim: [.010, .010, .010], rough: .84, palmRough: .6, plates: 1 },
  { id: 'leather', name: 'Couro', unlockLevel: 8, back: [.085, .046, .025], palm: [.100, .056, .031], trim: [.040, .022, .013], rough: .52, palmRough: .5, leather: 1 },
  { id: 'fingerless', name: 'Meio-dedo', unlockLevel: 3, back: [.022, .023, .025], palm: [.034, .032, .031], trim: [.010, .010, .011], rough: .88, palmRough: .64, tip: .62 },
  { id: 'none', name: 'Sem luvas', unlockLevel: 1, back: [.40, .215, .140], palm: [.46, .265, .185], trim: [.3, .16, .1], rough: .55, palmRough: .55, tip: 0 },
];
const UNI = { olive: [.082, .086, .050], coyote: [.205, .150, .090], urban: [.105, .110, .115], grey: [.105, .110, .115], navy: [.028, .037, .056], black: [.040, .041, .045], acu: [.16, .17, .15] };
const GALIAS = { tactical: 'black', green: 'combat', protective: 'guard', skin: 'none' };

let tx = null;
function textures() {
  if (tx) return tx; const n = 256, w = new Float32Array(n * n), T = 32; // twill weave
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const c = n / T, i = Math.floor(x / c), j = Math.floor(y / c), u = (x % c) / c - .5, v = (y % c) / c - .5, warp = ((i + j) & 3) < 2; w[y * n + x] = (warp ? .7 : .45) + .5 * Math.cos((warp ? u : v) * 3.14) - .22 * (warp ? v * v : u * u) * 4; }
  const weave = heightToNormal(w, n, .9), leather = heightToNormal(noiseTile(n, [[22, 1], [47, .7], [90, .35]], 31), n, 2.4), soft = heightToNormal(noiseTile(n, [[5, 1], [11, .5]], 5), n, 7);
  const a = noiseTile(n, [[5, 1], [11, .55], [23, .25]], 11), b = noiseTile(n, [[6, 1], [13, .5], [29, .25]], 77), d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) d.set([...(a[i] > 1.02 ? [62, 54, 40] : b[i] > 1 ? [92, 94, 64] : b[i] < .66 ? [42, 44, 35] : [142, 122, 90]), 255], i * 4);
  const camo = new THREE.DataTexture(d, n, n); camo.colorSpace = THREE.SRGBColorSpace; camo.wrapS = camo.wrapT = THREE.RepeatWrapping; camo.generateMipmaps = true; camo.minFilter = THREE.LinearMipmapLinearFilter; camo.magFilter = THREE.LinearFilter; camo.needsUpdate = true;
  return (tx = { weave, leather, soft, camo });
}
const FRAG_N = THREE.ShaderChunk.normal_fragment_maps;
function gloveMat() {
  const t = textures(), u = { cB: { value: V() }, cP: { value: V() }, cT: { value: V() }, uR: { value: new THREE.Vector4(.85, .6, 9, 0) }, uCam: { value: 0 }, tL: { value: t.leather }, tS: { value: t.soft }, tC: { value: t.camo } };
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, normalMap: t.weave, envMapIntensity: .6 }); m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color;varying vec4 vF;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=color;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vF;uniform vec3 cB,cP,cT;uniform vec4 uR;uniform float uCam;uniform sampler2D tL,tS,tC;')
      .replace('#include <color_fragment>', `
        float back=smoothstep(.36,.385,vF.r);float skin=smoothstep(uR.z-.004,uR.z+.004,vF.g);float nz=texture2D(tS,vNormalMapUv*.35).r;
        float fin=smoothstep(.30,.33,vF.g);
        float seam=(1.-smoothstep(.006,.020,abs(vF.r-.372)))*step(vF.g,uR.z);
        float edge=(1.-smoothstep(.004,.013,abs(vF.g-uR.z)))*step(.1,uR.z);
        float tipP=smoothstep(.735,.742,vF.g)*(1.-skin);
        vec3 b0=mix(cB,texture2D(tC,vNormalMapUv*.16).rgb*.62,uCam);
        vec3 c=mix(cP,b0,back*(1.-tipP));c=mix(c,cT,seam*.75);
        float cre=0.;cre+=1.-smoothstep(.0,.022,abs(vF.g-.52));cre+=1.-smoothstep(.0,.016,abs(vF.g-.715));cre*=back;
        c*=1.-cre*.30;c*=.86+.30*nz;c*=mix(.74,1.,smoothstep(.0,.35,1.-abs(vF.b*2.-1.)*fin));
        vec3 sk=mix(vec3(.27,.158,.108),vec3(.235,.128,.084),smoothstep(.3,.6,vF.r))*(.92+.16*nz);sk*=1.-cre*.18;sk=mix(sk,sk*vec3(1.08,.88,.84),smoothstep(.8,.9,vF.g));
        c=mix(c,sk,skin);c=mix(c,cT,edge);diffuseColor.rgb=c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(mix(uR.y,uR.x,back*(1.-tipP)),.52,skin)+.10*(nz-.5);')
      .replace('#include <normal_fragment_maps>', FRAG_N.replace(/vec3 mapN = [^;]*;/, `vec3 nW=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;vec3 nL=texture2D(tL,vNormalMapUv*.8).xyz*2.-1.;vec3 nS=texture2D(tS,vNormalMapUv*.5).xyz*2.-1.;
        float wv=back*(1.-tipP)*(1.-uR.w);vec3 mapN=normalize(vec3(mix(nL.xy*.42,nW.xy*.34,wv)*(1.-skin*.72)+nS.xy*.30*(1.-skin),1.));mapN.xy+=vec2(0.,(seam+edge)*.25);`));
  };
  m.customProgramCacheKey = () => 'paGlove1'; return vmLight(m);
}
import { CAMO, CAMO_GLSL } from './camo.js';
function clothMat() {
  const t = textures(), u = { uC: { value: V(...UNI.olive) }, uPat: { value: 0 }, uBare: { value: 0 }, uBand: { value: 0 }, uK: { value: CAMO.selva.map(c => new THREE.Color(c)) }, tS: { value: t.soft } };
  const m = new THREE.MeshStandardMaterial({ roughness: .93, metalness: 0, normalMap: t.weave, side: THREE.DoubleSide, envMapIntensity: .6 }); m.userData.u = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 color;varying vec4 vF;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=color;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vF;uniform vec3 uC;uniform float uBare,uBand;uniform sampler2D tS;' + CAMO_GLSL)
      .replace('#include <color_fragment>', `float nz=texture2D(tS,vNormalMapUv*.21).r;vec2 wu=vNormalMapUv;vec3 c=uC;if(uPat>.5)c=camo(wu*.55)*.62;
        // tecido de sarja: fios visíveis, trama antirrasgo, desbotado nas dobras altas e sujeira nas baixas
        float th=texture2D(normalMap,wu*.66).x*.6+texture2D(normalMap,wu.yx*.66).y*.4;vec2 rg=abs(fract(wu*vec2(2.,2.))-.5);float rip=smoothstep(.455,.485,max(rg.x,rg.y));
        float wear=smoothstep(.82,1.02,vF.r),mot=texture2D(tS,wu*vec2(.9,.55)+.3).g,dirt=smoothstep(.52,.72,texture2D(tS,wu*.07+.6).r);
        c*=(.80+.40*nz)*vF.r*vF.r;c*=.72+.56*th;c*=1.+rip*.10;c*=.90+.20*mot;c=mix(c,c*1.22+.006,wear*.6);c=mix(c,c*vec3(.74,.70,.64),dirt*.45);c=mix(c,c*.55,vF.g);
        if(uBand>.5){float y=wu.y/40.;float b1=smoothstep(.118,.121,y)-smoothstep(.165,.168,y),b2=smoothstep(.130,.132,y)-smoothstep(.153,.155,y);c=mix(c,vec3(.62,.66,.05),b1);c=mix(c,vec3(.62,.63,.64),b2);}
        if(uBare>.5){float bl=texture2D(tS,wu*vec2(.13,.045)).r,po=texture2D(tS,wu*vec2(2.1,1.3)).g;c=uC*(.80+.34*bl)*(.93+.14*po)*mix(.74,1.,smoothstep(.45,.95,vF.r));c=mix(c,c*vec3(1.10,.90,.84),smoothstep(.5,.75,bl)*.5);}
        diffuseColor.rgb=c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.58,uBare);')
      .replace('#include <normal_fragment_maps>', FRAG_N.replace(/vec3 mapN = [^;]*;/, 'vec3 mapN=texture2D(normalMap,vNormalMapUv).xyz*2.-1.;vec3 nS=texture2D(tS,vNormalMapUv*.3).xyz*2.-1.;vec3 nT=texture2D(normalMap,vNormalMapUv*.66).xyz*2.-1.;vec3 nF=texture2D(tS,vNormalMapUv*vec2(1.3,.75)).xyz*2.-1.;mapN=normalize(vec3(mapN.xy*.25+nT.xy*.6+nS.xy*.42+nF.xy*.36,1.));if(uBare>.5)mapN=normalize(vec3(nF.xy*.10+nS.xy*.05,1.));'));
  };
  m.customProgramCacheKey = () => 'paCloth4'; return vmLight(m);
}

/** Tube along +Y with elliptical section; shape(y,theta)->{x,z,ao,trim} */
function tubeGeo(ys, seg, fn) {
  const p = [], uv = [], c = [], ix = []; let len = 0;
  ys.forEach((y, j) => { if (j) len += Math.abs(y - ys[j - 1]) || .004; for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, r = fn(y, a, j); p.push(r.x, r.y ?? y, r.z); uv.push(i / seg * 9, len * 40); c.push(r.ao ?? 1, r.trim ?? 0, 0, 1); } });
  for (let j = 0; j < ys.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 4)); g.setIndex(ix); g.computeVertexNormals();
  const n = g.attributes.normal; for (let j = 0; j < ys.length; j++) { const a = j * (seg + 1), b = a + seg; const v = V().fromBufferAttribute(n, a).add(V().fromBufferAttribute(n, b)).normalize(); n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z); } return g;
}
function sleeveGeo(sg) { // y=0 at the wrist joint, forearm swells towards the elbow, compressed cloth folds
  const L = .56, ys = [.050, .040, .034, .032, .034, .038]; for (let i = 0; i < 110; i++) ys.push(.044 + (L - .044) * (i / 109) ** 1.12);
  return tubeGeo(ys, 56, (y, a, j) => {
    const u = clamp((y - .03) / .39, 0, 1), sw = Math.sin(Math.min(1, u * 1.25) * Math.PI * .62), hem = ss(y, .050, .060);
    let rx = .0290 + .0150 * sw, rz = .0365 + .0130 * sw; if (j < 3) { rx *= .90; rz *= .92; }
    const n1 = Math.sin(a * 2 + y * 23 + sg) * Math.cos(y * 37 - a * 3), n2 = Math.sin(a * 3 - y * 41 + 2 * sg) * .5 + Math.cos(a + y * 19) * .5, bunch = Math.exp(-Math.max(0, y - .06) / .055);
    const rd = (x) => 1 - Math.abs(Math.sin(x)), f1 = Math.pow(rd(y * (88 - 26 * u) + .95 * Math.sin(a + sg) + 1.2 * n2), 1.5), f2 = Math.pow(rd(y * 41 + a * sg + 1.5 * n1), 2), am = hem * (.0066 * bunch + .0036 + .0038 * ss(u, .5, .95));
    const f = am * (f1 * (.55 + .45 * n1) + .85 * f2 * (.6 + .4 * n2)) + hem * .0022 * n2, st = (j >= 4 && Math.abs(y - .053) < .003) ? -.0009 : 0, sag = hem * .004 * Math.max(0, -Math.cos(a) * sg);
    return { x: Math.cos(a) * (rx + f + st + sag), z: Math.sin(a) * (rz + f + st), y, ao: j < 3 ? .3 : clamp(.62 + f / (am + .0014) * .42, .5, 1.05), trim: st ? .7 : 0 };
  });
}

/** antebraço sem manga: músculo e punho, sem dobras */
function armGeo(sg) {
  const L = .56, ys = []; for (let i = 0; i < 48; i++) ys.push(.030 + (L - .030) * i / 47);
  return tubeGeo(ys, 40, (y, a) => { const u = clamp((y - .03) / .36, 0, 1), sw = Math.sin(Math.min(1, u * 1.15) * Math.PI * .60), m = .0022 * sw * Math.cos(a * 2 + sg * .6); return { x: Math.cos(a) * (.0232 + .0165 * sw + m), z: Math.sin(a) * (.0300 + .0125 * sw - m), y, ao: clamp(.55 + (y - .03) / .05, .55, 1) }; });
}

class Hand {
  constructor(scene, side) {
    this.side = side; this.sg = side === 'right' ? 1 : -1; this.o = new THREE.Group(); this.o.name = 'hand_' + side; this.o.add(scene); this.b = {};
    scene.traverse((q) => { if (q.isBone) this.b[q.name] = q; if (q.isSkinnedMesh) this.mesh = q; }); this.o.updateMatrixWorld(true);
    const w = this.b.wrist; for (const k in CH) { const c = CH[k]; const mc = k === 't' ? null : this.b[c[0].replace('phalanx-proximal', 'metacarpal')]; if (mc) w.attach(mc); let par = mc || w; for (const n of c) { par.attach(this.b[n]); par = this.b[n]; } }
    this.mesh.frustumCulled = false; this.mat = gloveMat(); this.mesh.material = this.mat; this.rest = {}; for (const n in this.b) this.rest[n] = this.b[n].quaternion.clone();
    this.o.updateMatrixWorld(true); this.fs = {}; const P = V(-this.sg, 0, 0); // find the flexion sign per finger
    for (const k in CH) { const a = this.b[CH[k][0]], tip = this.b[CH[k][3]], p0 = tip.getWorldPosition(V()); a.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(X, .3)); a.updateMatrixWorld(true); this.fs[k] = tip.getWorldPosition(V()).sub(p0).dot(P) > 0 ? 1 : -1; a.quaternion.copy(this.rest[CH[k][0]]); a.updateMatrixWorld(true); }
    this.wristP = w.getWorldPosition(V()); this._cuff();
  }
  _cuff() {
    const s = this.sg, w = this.b.wrist, add = (m) => { this.o.add(m); m.updateMatrixWorld(true); w.attach(m); m.frustumCulled = false; return m; }, cx = .0368 * s, cz = .0098;
    const ys = [.050, .036, .0335, .034, .037, .041, .046, .052, .058, .060, .0605, .0755, .076, .078, .084, .090, .096, .100, .1005];
    const g = tubeGeo(ys, 40, (y, a, j) => { const k = ss(y, .034, .062), end = j === 18 ? .0225 : j === 17 ? .009 : Math.max(0, j - 15) * .004, strap = y >= .0603 && y <= .0758 ? .0016 : 0, rx = .0262 - .0035 * k + (j < 2 ? -.004 : 0) - end, rz = .0375 - .0042 * k + (j < 2 ? -.004 : 0) - end * (j === 18 ? 1.45 : 1), f = (strap ? 0 : .0009 * Math.sin(y * 420 + 2 * Math.sin(a * 2)) * k); return { x: Math.cos(a) * (rx + strap + f), z: Math.sin(a) * (rz + strap + f), y, ao: j < 2 ? .35 : strap ? .8 : .95, trim: strap ? .8 : j < 6 ? .55 : 0 }; });
    this.cuffM = clothMat(); this.cuffM.roughness = .85; this.cuff = add(Object.assign(new THREE.Mesh(g, this.cuffM), {})); w.worldToLocal(this.cuff.position.set(cx, 0, cz)); // reposition in rest pose
    this.cuff.removeFromParent(); this.cuff.position.set(cx, 0, cz); this.cuff.quaternion.identity(); this.cuff.scale.setScalar(1); this.o.add(this.cuff); this.cuff.updateMatrixWorld(true); w.attach(this.cuff);
    // hard knuckle guard + finger plates (rubberised composite)
    this.plates = []; const pm = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: .5, metalness: .05 });
    const pad = (n, L, W, T, out, along) => { const b = this.b[n], c = new THREE.SphereGeometry(1, 20, 14), q = c.attributes.position; for (let i = 0; i < q.count; i++) { const f = (v, e) => Math.sign(v) * Math.abs(v) ** e; q.setXYZ(i, f(q.getX(i), .62) * W, f(q.getY(i), .8) * T, f(q.getZ(i), .62) * L); } c.computeVertexNormals(); const m = new THREE.Mesh(c, pm); m.frustumCulled = false; const p = b.getWorldPosition(V()), d = this.b[n.replace('proximal', 'intermediate')].getWorldPosition(V()).sub(p).normalize(); const up = V(s, 0, 0).addScaledVector(d, -d.x * s).normalize(), z = d.clone().negate(), x = V().crossVectors(up, z); m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, up, z)); m.position.copy(p).addScaledVector(up, out).addScaledVector(d, along); this.o.add(m); m.updateMatrixWorld(true); b.attach(m); this.plates.push(m); };
    for (const [n, k] of [['index', 1], ['middle', 1.04], ['ring', .97], ['pinky', .86]]) { pad(n + '-finger-phalanx-proximal', .0135 * k, .0092 * k, .0058, .0098 * k, 0); pad(n + '-finger-phalanx-proximal', .0088 * k, .0070 * k, .0032, .0092 * k, .0255 * k); }
    // field watch over the left cuff
    this.watch = new THREE.Group(); const wm = (c, r, m) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const st = new THREE.Mesh(tubeGeo([.0740, .0742, .0752, .0928, .0938, .0940], 44, (y, a, j) => { const e = (j === 0 || j === 5) ? -.0012 : (j === 1 || j === 4) ? .0008 : .0016; return { x: Math.cos(a) * (.0240 + e), z: Math.sin(a) * (.0345 + e), y }; }), Object.assign(wm(0x1b1c1b, .82, 0), { side: THREE.DoubleSide }));
    const face = new THREE.Group(), lt = (r, h, m, y) => { const q = new THREE.Mesh(r, m); q.position.y = h; face.add(q); return q; };
    lt(new THREE.LatheGeometry([[0, 0], [.0195, 0], [.0212, .0015], [.0212, .0060], [.0202, .0072], [.0202, .0086], [.0188, .0098], [.0172, .0098], [.0168, .0084], [0, .0084]].map((q) => new THREE.Vector2(...q)), 40), 0, wm(0x24262a, .46, .75)); lt(new THREE.CircleGeometry(.0168, 32).rotateX(-Math.PI / 2), .0086, new THREE.MeshStandardMaterial({ map: dial(), roughness: .22, metalness: 0 })); const cr = lt(new THREE.CylinderGeometry(.0024, .0024, .005, 12).rotateX(Math.PI / 2), .0035, wm(0x33353a, .4, .8)); cr.position.z = -.0232;
    face.position.set(s * .0246, .0838, 0); face.rotation.z = -s * Math.PI / 2; this.watch.add(st, face); this.watch.position.set(cx, 0, cz); this.o.add(this.watch); this.watch.updateMatrixWorld(true); w.attach(this.watch); this.watch.visible = false;
  }
  reset() { for (const n in this.b) this.b[n].quaternion.copy(this.rest[n]); }
  /** f: metacarpal direction, p: palm facing, h: point on hand (right-hand coordinates), g: gun point it touches */
  place(f, p, h, g) {
    f = V(...f).normalize(); p = V(...p); p.addScaledVector(f, -p.dot(f)).normalize(); const x = p.clone().multiplyScalar(-this.sg), y = f.clone().negate(), z = V().crossVectors(x, y); this.o.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    this.o.position.set(...g).sub(V(h[0] * this.sg, h[1], h[2]).applyQuaternion(this.o.quaternion)); this.o.updateMatrixWorld(true);
  }
  flex(k, j, a, side = 0) { const n = CH[k][j], b = this.b[n]; b.quaternion.copy(this.rest[n]); if (side) b.quaternion.multiply(Q1.setFromAxisAngle(Y, side)); b.quaternion.multiply(Q1.setFromAxisAngle(X, a * this.fs[k])); }
  pts(k) { return CH[k].map((n) => V().setFromMatrixPosition(this.b[n].matrixWorld)); }
  curl(k, shapes, max = [1.5, 1.75, 1.15], start = 0, splay = 0) { // close joint by joint until the glove touches the surface
    const r = RAD[k]; for (let j = 0; j < 3; j++) { let a = j ? .05 : start; for (; a < max[j]; a += .035) { this.flex(k, j, a, j ? 0 : splay); this.b[CH[k][0]].updateMatrixWorld(true); const P = this.pts(k); let hit = false; for (let t = .35; t <= 1.01 && !hit; t += .325) hit = sdf(V().lerpVectors(P[j], P[j + 1], t), shapes) < r * .93; if (hit) break; } this.flex(k, j, Math.max(0, a - .02), j ? 0 : splay); this.b[CH[k][0]].updateMatrixWorld(true); }
  }
  reach(k, target, shapes, { a = [0, 1.4], b = [0, 1.6], side = [-.25, .25], c = .55, pen = 1, pad = .55, inward = 0, tx = null } = {}) { // brute-force 3-DOF IK with collision penalty
    let best = 1e9, B = null; const n = 8; const T = V(...target); let ra = a, rb = b, rs = side;
    for (let pass = 0; pass < 3; pass++) { for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let s = 0; s < 7; s++) { const A = ra[0] + (ra[1] - ra[0]) * i / (n - 1), Bb = rb[0] + (rb[1] - rb[0]) * j / (n - 1), S = rs[0] + (rs[1] - rs[0]) * s / 6; this.flex(k, 0, A, S); this.flex(k, 1, Bb); this.flex(k, 2, Bb * c); this.b[CH[k][0]].updateMatrixWorld(true); const P = this.pts(k), q = V().lerpVectors(P[2], P[3], pad); let e = q.distanceTo(T); if (inward) e += Math.max(0, P[3].x + .006) * inward; if (tx !== null) e += Math.abs(P[3].x - tx) * .6; e += .0015 * Math.abs(S) + .001 * Bb; for (const [u, v] of [[0, 1], [1, 2], [2, 3]]) for (const t of [.5, 1]) { const d = sdf(V().lerpVectors(P[u], P[v], t), shapes) - RAD[k] * .9; if (d < 0) e -= d * pen; } if (e < best) { best = e; B = [A, Bb, S]; } }
      const w = (r, x) => { const h = (r[1] - r[0]) / 6; return [x - h, x + h]; }; ra = w(ra, B[0]); rb = w(rb, B[1]); rs = w(rs, B[2]); }
    this.flex(k, 0, B[0], B[2]); this.flex(k, 1, B[1]); this.flex(k, 2, B[1] * c); this.b[CH[k][0]].updateMatrixWorld(true); this.err = best; this.dbg = [k, best.toFixed(4), B.map((x) => x.toFixed(2)).join(), this.pts(k).map((q) => q.toArray().map((x) => (x * 1000).toFixed(0)).join()).join(' | ')].join(' ; '); if (Hand.log) console.log(this.side, this.dbg, 'T', target.join()); return B;
  }
  save() { const q = {}; for (const k in CH) for (const n of CH[k]) q[n] = this.b[n].quaternion.clone(); return { p: this.o.position.clone(), q: this.o.quaternion.clone(), b: q }; }
}
const Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E1 = new THREE.Euler(), T1 = V(), T2 = V(), T3 = V(), M1 = new THREE.Matrix4();
function dial() { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#0c0d0e'; g.fillRect(0, 0, 128, 128); g.translate(64, 64); g.fillStyle = '#c9ccc2'; for (let i = 0; i < 60; i++) { g.fillRect(-(i % 5 ? .5 : 1.6), -60, i % 5 ? 1 : 3.2, i % 5 ? 4 : 11); g.rotate(Math.PI / 30); } g.font = '600 15px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; [['12', 0, -38], ['3', 39, 0], ['6', 0, 39], ['9', -39, 0]].forEach((t) => g.fillText(...t)); g.strokeStyle = '#dfe2d8'; g.lineCap = 'round'; [[4, 24, 5.3], [3, 36, 1.05]].forEach(([w, l, a]) => { g.lineWidth = w; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.sin(a) * l, -Math.cos(a) * l); g.stroke(); }); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.center.set(.5, .5); t.rotation = Math.PI / 2; return t; }
function sdf(p, shapes) { let m = 9; for (const s of shapes) { T3.copy(p).sub(s.c); if (s.q) T3.applyQuaternion(s.q); const x = Math.abs(T3.x) - s.h[0] + s.r, y = Math.abs(T3.y) - s.h[1] + s.r, z = Math.abs(T3.z) - s.h[2] + s.r; m = Math.min(m, Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0) - s.r); } return m; }
const shape = (c, h, r, tilt = 0) => ({ c: V(...c), h, r, q: tilt ? new THREE.Quaternion().setFromAxisAngle(X, tilt) : null });
const RAKE = 24 * Math.PI / 180;

// hold: how the support hand carries each weapon (z along barrel, half width/height of the forend, centre height)
const HOLD = {
  assault: { z: -.285, y: .078, h: .0225 }, carbine: { z: -.235, y: .078, h: .0215 }, smg: { z: -.205, y: .072, h: .0225 }, sniper: { z: -.225, y: .068, h: .024, d: .024 }, shotgun: { z: -.335, y: .0475, h: .0225 }, lmg: { z: -.255, y: .053, h: .026, d: .024 },
};
// aiming: [plane behind the receiver where the stock is cut, centre height, half width, half height of the dark end cap]
const CUT = { assault: [.079, .074, .0186, .0186], carbine: [.079, .074, .0186, .0186], smg: [.060, .067, .0165, .024], shotgun: [.084, .070, .0186, .0186], lmg: [.084, .066, .021, .024], sniper: [.112, .056, .016, .02] };
const HIP = { pistol: [.080, -.118, -.345], assault: [.098, -.158, -.33], carbine: [.098, -.158, -.32], smg: [.095, -.152, -.33], sniper: [.105, -.160, -.31], shotgun: [.102, -.156, -.33], lmg: [.112, -.168, -.33] };

export async function createViewModel(opts = {}) {
  Hand.log = !!opts.log;
  await loadWeaponAssets(); const gl = new GLTFLoader(), [gr, gl2] = await Promise.all(['right', 'left'].map((s) => gl.loadAsync(HB + s + '.glb')));
  const object = new THREE.Group(); object.name = 'viewmodel'; const rig = new THREE.Group(); object.add(rig);
  const R = new Hand(gr.scene, 'right'), L = new Hand(gl2.scene, 'left'); rig.add(R.o, L.o);
  const cloth = clothMat(), slv = {}, geo = { cloth: {}, bare: {} }; for (const h of [R, L]) { geo.cloth[h.side] = sleeveGeo(h.sg); geo.bare[h.side] = armGeo(h.sg); const m = new THREE.Mesh(geo.cloth[h.side], cloth); m.frustumCulled = false; object.add(m); slv[h.side] = m; }
  const cap = new THREE.Mesh(new THREE.CircleGeometry(1, 28), new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: .75, metalness: .3 })); cap.visible = false; rig.add(cap);
  // sniper / 4x scope picture
  const scope = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { a: { value: 1 }, o: { value: 0 }, sh: { value: new THREE.Vector2() } }, vertexShader: 'varying vec2 v;void main(){v=position.xy;gl_Position=vec4(position.xy,-.99,1.);}', fragmentShader: `varying vec2 v;uniform float a,o;uniform vec2 sh;void main(){vec2 p=v*vec2(a,1.);float r=length(p),R=.86;float w=fwidth(r);float out1=smoothstep(R-w,R+w,r);float sd=smoothstep(R*.80,R*1.03,length(p-sh));
    float px=w*.75;float x=abs(p.x),y=abs(p.y);float thin=1.-smoothstep(px,px*2.,min(x,y));float thick=(1.-smoothstep(.006,.006+px,min(x,y)))*step(.40,max(x,y));float tick=0.;float k=max(x,y);float m=abs(fract(k/.08+.5)-.5)*.08;tick=(1.-smoothstep(px,px*2.,m))*step(min(x,y),.012)*step(k,.39)*step(.03,k);float ret=clamp(max(max(thin,thick),tick),0.,1.)*(1.-out1);
    float ring=smoothstep(R,R+.012,r)*(1.-smoothstep(R+.03,R+.05,r));vec3 c=vec3(.004)+ring*.022;float al=max(max(out1,sd*.92),ret*.92);gl_FragColor=vec4(c,al*o);}` })); scope.frustumCulled = false; scope.renderOrder = 95; scope.visible = false; object.add(scope);

  let gun = null, id = 'assault', custom = {}, ud = {}, poses = {}, pending = null, t = 0, ads = 0, adsOn = false, rl = null, fireT = 9, swT = 9, swDur = .5, sceneRef = null, key = '', time = 0, bob = 0, gloveId = 'black', magFrom = null; const cache = {};
  const sp = { z: 0, vz: 0, p: 0, vp: 0, y: 0, vy: 0, r: 0, vr: 0 }, sway = V(), swv = V();
  const prep = (root) => root.traverse((o) => { if (!o.isMesh) return; o.frustumCulled = false; o.renderOrder = o.material.transparent ? 56 : 50; vmLight(o.material); });
  const spy = slv.right; spy.onBeforeRender = (r, s) => { sceneRef = s; };

  function solve() { // all contact poses for the current weapon
    const k = key; if (cache[k]) return cache[k]; const parts = [R.o, L.o]; parts.forEach((o) => o.removeFromParent()); const pist = id === 'pistol', P = {}, tilt = pist ? .33 : RAKE, ca = Math.cos(tilt), sa = Math.sin(tilt);
    const grip = pist ? shape([0, -.012, .003], [.0150, .055, .0255], .013, tilt) : shape([0, -.010, .003], [.0156, .050, .0232], .013, tilt), recv = pist ? shape([0, .060, -.045], [.0128, .0150, .095], .004) : shape([0, id === 'lmg' ? .075 : .066, -.04], [id === 'lmg' ? .021 : .0155, .028, .11], .004);
    // right hand: web high on the backstrap, palm on the right-rear of the grip
    R.reset(); R.place([.36, -sa * .92, -ca * .92], [-.92, -.04, -.36], [.0135, .006, -.004], pist ? [.0125, .011, .0185] : [.0125, .019, .0170]);
    for (const [q, s] of [['m', 0], ['r', 0], ['p', 0]]) R.curl(q, [grip], [1.6, 1.8, 1.2], .1, s);
    R.reach('i', pist ? [.001, .018, -.0565] : [.001, .026, -.0375], [grip], { a: [0, 1.2], b: [.1, 1.5], c: .6, pen: 1.2, inward: .7, side: [-.7, .7] });
    R.reach('t', pist ? [-.0245, .036, -.028] : [-.0255, .028, -.020], [grip, recv], { a: [-1, 1], b: [-.4, 1.4], side: [-1.3, 1.3], c: 1, pen: 1.2, tx: -.022 }); P.right = R.save();
    const H = HOLD[id];
    L.reset();
    if (pist) { const g2 = shape([.001, -.018, -.006], [.0275, .034, .0405], .017, tilt); L.place([.42, -.46, -.78], [.90, .30, .28], [.0150, .000, -.002], [-.0190, -.006, .006]); for (const q of ['i', 'm', 'r', 'p']) L.curl(q, [g2], [1.5, 1.6, 1], .05); L.reach('t', [-.0245, .040, -.052], [grip, recv, g2], { a: [-.6, .8], b: [-.3, .7], side: [-.9, .9], c: .5, pen: 1.5 }); } else if (ud.gripNode && /vert|stub/.test(ud.gripKind)) {
      const w = ud.gripNode.getWorldPosition(V()), c = [w.x, w.y - (ud.gripKind === 'stubby' ? .03 : .046), w.z], s = shape(c, [.0162, .05, .0162], .015); L.place([.30, .10, -.95], [.95, 0, .30], [.0130, .002, .012], [c[0] - .0150, c[1] + (ud.gripKind === 'stubby' ? .012 : .004), c[2] + .006]); for (const q of ['i', 'm', 'r', 'p']) L.curl(q, [s], [1.6, 1.8, 1.2], .1); L.reach('t', [c[0] + .002, c[1] + .036, c[2] - .021], [s], { a: [-.5, 1], b: [-.2, 1], side: [-.9, .9], c: .7, pen: 2 });
    } else { // forend cradle: palm under, fingers up the right side, thumb along the left side
      const hd = H.d || H.h, s = shape([0, H.y, H.z], [H.h, hd, .14], .008), ang = !!ud.gripNode; const z = H.z - (ang ? .02 : 0), yb = H.y - hd - (ang ? .012 : 0), sh = ang ? [s, shape([0, yb + .006, z], [.013, .012, .05], .006)] : [s];
      L.place([.56, -.10, -.82], [.66, .75, .05], [.0135, .000, .006], [-.0205, yb + .010, z + .012]); for (const q of ['i', 'm', 'r', 'p']) L.curl(q, sh, [1.75, 1.7, 1.2], .1); L.reach('t', [-H.h - .009, H.y - .002, z - .045], sh, { a: [-.7, .8], b: [-.4, .7], side: [-1.1, 1.1], c: .5, pen: 2.5 });
    }
    P.hold = L.save();
    // magazine grab
    if (ud.magNode) { const bb = new THREE.Box3().setFromObject(ud.magNode), c = bb.getCenter(V()), hz = Math.min(.042, (bb.max.z - bb.min.z) / 2), lmg = id === 'lmg', hx = lmg ? .036 : .0118, cx = lmg ? -.022 : 0; if (pist) c.set(0, -.080, .030); else c.y = bb.min.y + (lmg ? .05 : .052); P.magC = c; const s = shape([cx, c.y, c.z], [hx, .06, hz], .006); L.reset(); L.place([.25, .12, -.96], [.98, .08, .20], [.0135, .004, .010], [cx - hx - .001, c.y, c.z + .012]); for (const q of ['i', 'm', 'r', 'p']) L.curl(q, [s], [1.5, 1.7, 1.1], .1); L.reach('t', [cx - hx - .008, c.y + .045, c.z - .01], [s], { a: [-.6, .8], b: [-.3, .8], side: [-.9, .9], pen: 2 }); P.mag = L.save(); }
    // charging handle / slide / shell port
    { const cp = pist ? [-.0135, .062, .030] : id === 'smg' ? [-.028, .080, -.123] : id === 'shotgun' ? [-.004, .026, -.095] : id === 'lmg' ? [-.026, .108, .000] : [-.022, .090, .068], s = pist ? shape([0, .06, -.04], [.013, .014, .095], .003) : shape([cp[0] + .012, cp[1], cp[2]], [.012, .010, .012], .004); L.reset(); if (id === 'shotgun') L.place([.45, .5, -.74], [.2, .97, .1], [.012, -.06, .0], cp); else L.place([.55, .32, -.77], [.72, -.68, .2], [.010, -.052, -.012], cp); for (const q of ['i', 'm', 'r', 'p']) L.curl(q, [s], [1.2, 1.5, .9], .35); L.reach('t', [cp[0] - .006, cp[1] - .010, cp[2] + .004], [], { a: [-.4, .9], b: [-.2, .9], side: [-.9, .9] }); P.rack = L.save(); }
    parts.forEach((o) => rig.add(o)); return (cache[k] = P);
  }
  const apply = (H, a, b, k, off) => { H.o.position.copy(a.p); H.o.quaternion.copy(a.q); if (b && k > 0) { H.o.position.lerp(b.p, k); H.o.quaternion.slerp(b.q, k); } if (off) H.o.position.add(off); for (const n in a.b) { H.b[n].quaternion.copy(a.b[n]); if (b && k > 0) H.b[n].quaternion.slerp(b.b[n], k); } };
  function mount(wid, c) {
    if (gun) rig.remove(gun); id = wid; custom = c || {}; gun = createWeaponMesh(id, custom); ud = gun.userData; prep(gun); rig.add(gun); key = [id, custom.grip || '', custom.mag || ''].join(); rig.position.set(0, 0, 0); rig.quaternion.identity(); gun.updateMatrixWorld(true);
    const par = gun.parent; par.remove(gun); gun.updateMatrixWorld(true); const t0 = performance.now(); poses = solve(); api.solveMs = performance.now() - t0; par.add(gun); rl = null; fireT = 9;
  }
  const nodeOff = (n, x, y, z) => { const o = ud.nodes?.[n]; if (o) { const h = o.userData.home; o.position.set(h.x + x, h.y + y, h.z + z); } };
  const seg = (x, a, b) => ss(x, a, b);

  const api = {
    object, GLOVES: GLOVES.map(({ id: i, name, unlockLevel }) => ({ id: i, name, unlockLevel })), adsAmount: 0,
    setWeapon(wid, c, { instant } = {}) { if (instant || !gun) { mount(wid, c); swT = instant ? 9 : 0; } else { pending = [wid, c]; swT = 0; } swDur = .5; adsOn = false; },
    setGloves(g, { watch } = {}) {
      g = GALIAS[g] || g; const d = GLOVES.find((x) => x.id === g) || GLOVES[0]; gloveId = d.id; for (const h of [R, L]) { const u = h.mat.userData.u; u.cB.value.set(...d.back); u.cP.value.set(...d.palm); u.cT.value.set(...d.trim); u.uR.value.set(d.rough, d.palmRough, d.tip ?? 9, d.leather || 0); u.uCam.value = d.camo || 0; h.cuff.visible = d.id !== 'none'; h.cuffM.userData.u.uC.value.set(...d.back); h.cuffM.userData.u.uPat.value = d.camo || 0; h.plates.forEach((p) => (p.visible = !!d.plates)); }
      if (watch !== undefined) L.watch.visible = !!watch; L.watch.scale.setScalar(d.id === 'none' ? .84 : 1);
    },
    /** u: cor da roupa; arm: { skin } braço nu, ou { c, band } manga da roupa original do personagem */
    setUniform(u, arm = null) {
      u = String(u || 'olive').toLowerCase(); const U = cloth.userData.u, bare = !!arm?.skin, own = !bare && u === 'orig' && arm?.c, pat = !bare && !own && CAMO[u];
      U.uC.value.set(...(bare ? arm.skin : own || UNI[u] || UNI[Object.keys(UNI).find((k) => u.includes(k))] || UNI.olive)); U.uPat.value = pat ? 1 : 0; if (pat) CAMO[u].forEach((c, i) => U.uK.value[i].set(c));
      U.uBare.value = bare ? 1 : 0; U.uBand.value = own && arm.band ? 1 : 0; for (const k in slv) slv[k].geometry = geo[bare ? 'bare' : 'cloth'][k];
    },
    fire(rc) { const p = clamp(typeof rc === 'number' ? rc : (rc?.pitch ?? 1) * (rc?.pitch < .2 ? 57 : 1), .25, 4), k = { pistol: 1.15, smg: .6, carbine: .8, assault: .85, lmg: .9, sniper: 1.9, shotgun: 2 }[id] * (.75 + .25 * Math.min(2, p)) * (1 - .45 * ads); sp.vz += 1.25 * k; sp.vp += (id === 'pistol' ? 2.3 : 1.15) * k; sp.vy += (Math.random() - .5) * .7 * k; sp.vr += (Math.random() - .5) * 1.5 * k; fireT = 0; },
    reload(d) { rl = { t: 0, d: Math.max(.6, d || 2) }; adsOn = false; }, cancelReload() { rl = null; },
    setADS(b) { adsOn = !!b; },
    getMuzzleWorld(v = V()) { if (!gun) return v.set(0, 0, 0); gun.updateWorldMatrix(true, false); return v.copy(ud.muzzle).applyMatrix4(gun.matrixWorld); },
    /** ejection port in world space (and orientation) for fx.shell */
    getEjectorWorld(v = V(), q) { if (!gun) return v; gun.updateWorldMatrix(true, false); if (q) gun.getWorldQuaternion(q); return v.copy(ud.ejector).applyMatrix4(gun.matrixWorld); },
    get weaponId() { return id; }, get weapon() { return gun; }, get glove() { return gloveId; }, get reloading() { return !!rl; }, _hands: { R, L },
    update(dt, { moveSpeed = 0, angVel } = {}) {
      if (!gun) return; dt = Math.min(dt, .05); time += dt; fireT += dt;
      vmLevel(api.light, !sceneRef?.environment);
      // weapon switch: lower, swap, raise
      let low = 0; if (swT < swDur) { swT += dt; const h = swDur * .45; if (pending && swT >= h) { const p = pending; pending = null; const s = swT; mount(...p); swT = s; } low = swT < h ? ss(swT, 0, h) : 1 - ss(swT, h, swDur); if (pending && swT >= swDur) swT = h; }
      ads += ((adsOn && !rl && low < .5 ? 1 : 0) - ads) * (1 - Math.exp(-dt * 13)); if (ads < .001) ads = 0; if (ads > .999) ads = 1; api.adsAmount = ads; const e = ads * ads * (3 - 2 * ads);
      // frame-rate independent recoil springs
      const n = Math.ceil(dt / .008), h = dt / n; for (let i = 0; i < n; i++) for (const [x, v, k, c] of [['z', 'vz', 420, 30], ['p', 'vp', 300, 24], ['y', 'vy', 260, 24], ['r', 'vr', 260, 22]]) { sp[v] += (-k * sp[x] - c * sp[v]) * h; sp[x] += sp[v] * h; }
      const w = angVel ? (Array.isArray(angVel) ? angVel : [angVel.x, angVel.y, angVel.z]) : [0, 0, 0]; T1.set(clamp(w[0] || 0, -4, 4), clamp(w[1] || 0, -4, 4), clamp(w[2] || 0, -4, 4)).multiplyScalar(-.018 * (1 - .7 * e)); swv.addScaledVector(T2.subVectors(T1, sway), dt * 90).multiplyScalar(Math.exp(-dt * 13)); sway.addScaledVector(swv, dt);
      bob += dt * (3.2 + moveSpeed * 4.2); const mv = Math.min(1, moveSpeed) * (1 - .85 * e), br = 1 - .8 * e;
      const cam = object.parent, pe = cam?.isCamera ? cam.projectionMatrix.elements : null, f = pe ? pe[5] / (cam.userData.zoom || 1) : 2.14, fk = clamp(f / 2.14, .6, 2.6), aspect = pe ? pe[5] / pe[0] : 2; // 2.14 = 50 deg
      const H = HIP[id], S = ud.sight, xk = clamp(aspect / 2, .45, 1.05), ed = id === 'pistol' ? .34 : ud.optic === 'iron' ? .215 : .20;
      T1.set(H[0] * xk, H[1], H[2] * fk); T2.set(-S.x, -S.y, -S.z - ed * fk); rig.position.lerpVectors(T1, T2, e);
      const hy = (id === 'pistol' ? .035 : .055) * (1 - e); let rx = .012 * (1 - e), ry = hy, rz = -.035 * (1 - e);
      rig.position.x += Math.sin(bob) * .0045 * mv + Math.sin(time * .9) * .0009 * br; rig.position.y += -Math.abs(Math.cos(bob)) * .005 * mv + Math.sin(time * 1.55) * .0016 * br; rx += Math.sin(time * 1.55 + .8) * .0028 * br;
      rig.position.z += sp.z; rx += sp.p * .55; rig.position.y += sp.p * .02; ry += sp.y * .3 + sway.y; rx += sway.x; rz += sp.r * .35 + sway.z + sway.y * .4; rig.position.x += sway.y * .16; rig.position.y -= sway.x * .12;
      rig.position.y -= low * .26; rx -= low * .75; rz += low * .25;
      // moving parts
      const tv = ud.meta.slideTravel || .04; let sl = 0, lp = [poses.hold, null, 0], lo = null, mag = [0, 0, 0, 0], ro = null, mv2 = true;
      if (ud.meta.pump) { sl = seg(fireT, .28, .40) * (1 - seg(fireT, .44, .56)); if (fireT > .6) sl = 0; } else if (ud.meta.boltAction) { sl = seg(fireT, .45, .58) * (1 - seg(fireT, .66, .80)); if (fireT < .9) { const k = seg(fireT, .28, .42) * (1 - seg(fireT, .80, .95)); ro = V(.052 * k, .058 * k, .044 * k + sl * tv); rz += -.10 * k; rx += .03 * k; } } else if (fireT < .09) sl = Math.sin(fireT / .09 * Math.PI) ** .7;
      let slideNode = ud.meta.slide;
      if (rl) {
        rl.t += dt; const x = rl.t / rl.d; if (x >= 1) rl = null; else {
          const tl = seg(x, .02, .14) * (1 - seg(x, .84, .98)); rz -= .42 * tl; rx += .13 * tl; ry += .05 * tl; rig.position.y += .075 * tl; rig.position.x -= .015 * tl; rig.position.z -= .03 * tl;
          if (ud.meta.pump) { // three shells through the loading port, then rack
            const c = (x - .12) / .21, i = Math.floor(c); if (x < .12) lp = [poses.hold, poses.rack, seg(x, .02, .12)]; else if (i < 3) { const u = c - i, d = 1 - Math.sin(Math.min(1, u * 1.25) * Math.PI * .5); lp = [poses.rack, null, 0]; lo = V(-.02 * d, -.13 * d, .07 * d); if (u > .8) { const k = (u - .8) / .2; lo.set(-.02 * k, -.13 * k, .07 * k); } if (u > .7 && u < .85) rig.position.y += .003; } else lp = [poses.rack, poses.hold, seg(x, .75, .81)]; sl = Math.max(0, seg(x, .82, .86) * (1 - seg(x, .88, .93)));
          } else {
            const M0 = poses.mag || poses.hold, down = pistOff(x);
            if (x < .13) lp = [poses.hold, M0, seg(x, .03, .12)]; else if (x < .56) { lp = [M0, null, 0]; mag = down; lo = V(down[0], down[1], down[2]); } else if (x < .84) { lp = [M0, poses.rack, seg(x, .57, .67)]; const k = seg(x, .69, .745) * (1 - seg(x, .765, .785)); sl = Math.max(sl, k); lo = V(0, 0, k * tv); if (x < .67) lo = null; } else lp = [poses.rack, poses.hold, seg(x, .82, .93)];
            const bump = Math.exp(-(((x - .545) / .018) ** 2)); rig.position.y += .009 * bump; rx += .02 * bump; if (ud.meta.charge && ud.meta.slide === 'bolt' && x > .6) nodeOff('charge', 0, 0, sl * tv); if (ud.meta.boltAction && x > .56) { ro = V(.052 * k01(x), .058 * k01(x), .044 * k01(x) + sl * tv); lp = [M0, poses.hold, seg(x, .57, .70)]; lo = null; }
          }
        }
      }
      if (!rl) nodeOff('charge', 0, 0, slideNode === 'charge' ? sl * tv : 0); if (slideNode !== 'charge' || rl) nodeOff(slideNode, 0, 0, sl * tv);
      if (ud.magNode) { nodeOff('mag', mag[0], mag[1], mag[2]); ud.magNode.visible = !mag[3]; }
      rig.quaternion.setFromEuler(E1.set(rx, ry, rz)); // rotate about the shoulder pocket rather than the grip
      if (ud.meta.pump && !rl) lo = V(0, 0, sl * tv); else if (ud.meta.pump && rl && rl.t / rl.d > .81) lo = V(0, 0, sl * tv);
      if (poses.right) { apply(R, poses.right, null, 0, ro); apply(L, lp[0], lp[1], lp[2], lo); const pull = Math.max(0, 1 - Math.abs(fireT - .02) / .07); R.b[CH.i[1]].quaternion.multiply(Q1.setFromAxisAngle(X, R.fs.i * .16 * pull)); if (rl) R.b[CH.i[0]].quaternion.slerp(R.rest[CH.i[0]], .35); if (ud.nodes.trigger) ud.nodes.trigger.position.z = .003 * pull; }
      const cut = CUT[id]; cap.visible = false; NEAR.value = .03; if (cut && e > .02) { const d = -(rig.position.z + cut[0]); NEAR.value = Math.max(.03, d * ss(e, .02, .7)); if (e > .7) { cap.visible = true; cap.position.set(0, cut[1], cut[0] - .001); cap.scale.set(cut[2], cut[3], 1); } }
      // scope picture replaces the tube when the eye is behind the ocular
      const sc = ud.optic === 'scope' && e > .9; scope.visible = sc; rig.visible = !sc; slv.left.visible = slv.right.visible = !sc; if (sc) { const u = scope.material.uniforms; u.a.value = aspect; u.o.value = ss(e, .9, .985); u.sh.value.set(-sp.y * 2 - sway.y * 3, -sp.p * 2.5 - sway.x * 3 - sp.z * 2); }
      // sleeves: rigid from wrist to an elbow anchored on the body
      rig.updateMatrix(); for (const hd of [R, L]) { const s = slv[hd.side], sg = hd.sg; hd.o.updateMatrix(); M1.multiplyMatrices(rig.matrix, hd.o.matrix); const wp = T1.copy(hd.wristP).applyMatrix4(M1); s.position.copy(wp); const el = sg > 0 ? T2.set((id === 'pistol' ? .20 : .30) - .05 * e, (id === 'pistol' ? -.56 : -.44) - low * .2, id === 'pistol' ? -.10 : -.04) : T2.set(-.16 + .03 * e, (id === 'pistol' ? -.54 : -.40) - low * .2, id === 'pistol' ? -.10 : -.02); const y = el.sub(wp).normalize(), hy2 = V(0, 1, 0).transformDirection(M1); y.lerp(hy2, .60).normalize(); const z = V(0, 0, 1).transformDirection(M1); z.addScaledVector(y, -z.dot(y)).normalize(); const x = V().crossVectors(y, z); s.quaternion.setFromRotationMatrix(M1.makeBasis(x, y, z)); s.position.addScaledVector(y, -.004); }
    },
  };
  const k01 = (x) => seg(x, .58, .68) * (1 - seg(x, .80, .90));
  function pistOff(x) { // magazine path: out and down, hidden swap, back in: [x,y,z,hidden]
    if (x < .15) return [0, 0, 0, 0]; if (x < .34) { const k = seg(x, .15, .33), a = Math.min(1, k * 2.2); return [-.05 * k * k, -.085 * a - .115 * k * k, .05 * k + .02 * a * (id === 'pistol' ? 1 : 0), x > .325 ? 1 : 0]; }
    const k = 1 - seg(x, .35, .545), a = Math.min(1, k * 2.2); return [-.05 * k * k, -.085 * a - .115 * k * k, .05 * k + .02 * a * (id === 'pistol' ? 1 : 0), 0];
  }
  api.selfTest = vmSelfTest; api.resetTest = vmReset; Object.defineProperty(api, 'safe', { get: vmSafe });
  object.userData.api = api; prep(object); api.setGloves('black', { watch: true }); api.setUniform('olive'); return api;
}
