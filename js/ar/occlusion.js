// Occlusion: invisible depth-writing geometry (mapped room) + WebXR CPU depth pass + view-model depth range.
import * as THREE from 'three';
import { World } from '../sim/world.js';

export const ORDER = { DEPTH: -1000, OCCLUDER: -900, GROUND: -800 };
/** Slice of the depth buffer reserved for the first-person view model: [0, VIEW_DEPTH]. */
export const VIEW_DEPTH = 0.02;

/** Convex boxes of a map, walls split around doors: single source of truth is the simulation. */
export const solidsFromMap = (map) => new World(map).solids;

/** Group with the invisible occluders, a shadow-catching floor and a wireframe debug view. */
export class Occluders {
  constructor() {
    this.group = new THREE.Group(); this.group.name = 'occluders';
    this.solidMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
    this.lineMat = new THREE.LineBasicMaterial({ color: 0xc8b46a, transparent: true, opacity: 0.85, depthTest: false });
    this.lines = new THREE.Group(); this.lines.visible = false;
    this.shadowMat = new THREE.ShadowMaterial({ opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), this.shadowMat);
    this.ground.receiveShadow = true; this.ground.renderOrder = ORDER.GROUND; this.ground.name = 'shadow-ground';
    this.meshes = new THREE.Group();
    this.group.add(this.meshes, this.lines, this.ground);
    this.solids = [];
  }
  setSolids(solids) {
    this.clear();
    this.solids = solids;
    for (const s of solids) {
      const g = new THREE.BoxGeometry(s.w, s.h, s.d);
      const m = new THREE.Mesh(g, this.solidMat);
      m.position.set(s.cx, s.cy, s.cz); m.rotation.y = s.yaw || 0;
      m.renderOrder = ORDER.OCCLUDER; m.name = 'occ:' + s.id;
      this.meshes.add(m);
      const l = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.lineMat);
      l.position.copy(m.position); l.rotation.copy(m.rotation); l.renderOrder = 900;
      this.lines.add(l);
    }
  }
  setDebug(on) { this.lines.visible = !!on; }
  clear() {
    for (const g of [this.meshes, this.lines]) { for (const c of [...g.children]) { c.geometry.dispose(); g.remove(c); } }
    this.solids = [];
  }
  dispose() { this.clear(); this.ground.geometry.dispose(); this.solidMat.dispose(); this.lineMat.dispose(); this.shadowMat.dispose(); this.group.removeFromParent(); }
}

/** Full-screen pass writing the phone's measured depth (WebXR cpu-optimized) into the depth buffer, before anything virtual. */
export class DepthOcclusion {
  constructor() {
    this.tex = null; this.active = false;
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, colorWrite: false, depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth,
      uniforms: { tDepth: { value: null }, uSize: { value: new THREE.Vector2(1, 1) }, uFromView: { value: new THREE.Matrix4() }, uP: { value: new THREE.Vector2() } },
      vertexShader: 'out vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float; precision highp sampler2D;
        in vec2 vNdc; out vec4 o; uniform sampler2D tDepth; uniform vec2 uSize; uniform mat4 uFromView; uniform vec2 uP;
        float at(ivec2 p){ return texelFetch(tDepth, clamp(p, ivec2(0), ivec2(uSize) - 1), 0).r; }
        void main(){
          vec2 v = vec2(vNdc.x * .5 + .5, .5 - vNdc.y * .5);           // normalized view coords: origin top-left
          vec2 uv = (uFromView * vec4(v, 0., 1.)).xy * uSize - .5;
          ivec2 i = ivec2(floor(uv)); vec2 f = fract(uv);
          float a = at(i), b = at(i + ivec2(1,0)), c = at(i + ivec2(0,1)), e = at(i + ivec2(1,1));
          float lo = min(min(a,b),min(c,e)), hi = max(max(a,b),max(c,e));
          if (lo <= 0.) discard;
          float d = hi - lo < .12 * lo ? mix(mix(a,b,f.x), mix(c,e,f.x), f.y) : (f.y < .5 ? (f.x < .5 ? a : b) : (f.x < .5 ? c : e));
          if (d > 7.5) discard;                                        // phone depth is unreliable past this
          d += .06 + .025 * d;                                         // bias: sensor noise must not eat what stands in front
          float z = (-uP.x * d + uP.y) / d;
          gl_FragDepth = clamp(z * .5 + .5, ${VIEW_DEPTH.toFixed(3)}, 1.); o = vec4(0.);
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = ORDER.DEPTH; this.mesh.visible = false; this.mesh.name = 'xr-depth';
  }
  /** info: XRCPUDepthInformation; proj: 16-array of the view projection; format: session.depthDataFormat */
  update(info, proj, format) {
    if (!info || !info.data) { this.mesh.visible = this.active = false; return; }
    const n = info.width * info.height;
    if (!this.tex || this.tex.image.width !== info.width || this.tex.image.height !== info.height) {
      this.tex?.dispose();
      this.tex = new THREE.DataTexture(new Float32Array(n), info.width, info.height, THREE.RedFormat, THREE.FloatType);
      this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter;
      this.mat.uniforms.tDepth.value = this.tex; this.mat.uniforms.uSize.value.set(info.width, info.height);
    }
    const src = format === 'float32' ? new Float32Array(info.data) : new Uint16Array(info.data);
    this.info = { w: info.width, h: info.height, m: info.normDepthBufferFromNormView.matrix }; const dst = this.tex.image.data, k = info.rawValueToMeters;
    for (let i = 0; i < n; i++) dst[i] = src[i] * k;
    this.tex.needsUpdate = true;
    this.mat.uniforms.uFromView.value.fromArray(info.normDepthBufferFromNormView.matrix);
    this.mat.uniforms.uP.value.set(proj[10], proj[14]);
    this.mesh.visible = this.active = true;
  }
  dispose() { this.tex?.dispose(); this.mat.dispose(); this.mesh.geometry.dispose(); this.mesh.removeFromParent(); }
}

/** First-person objects are drawn in the nearest slice of the depth range: walls and real depth never cut them, they still self-occlude. */
export function patchViewModel(root) {
  root.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine && !o.isSprite) return;
    if (o.userData.__viewDepth) return;
    o.userData.__viewDepth = true; o.frustumCulled = false;
    const b = o.onBeforeRender, a = o.onAfterRender;
    o.onBeforeRender = function (r, ...x) { b.call(this, r, ...x); r.getContext().depthRange(0, VIEW_DEPTH); };
    o.onAfterRender = function (r, ...x) { r.getContext().depthRange(0, 1); a.call(this, r, ...x); };
  });
}
