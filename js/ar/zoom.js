// Aproximação da mira. Vídeo e cena virtual ampliam juntos (iPhone, giroscópio, treino).
// No WebXR o navegador desenha a câmera e não permite ampliá-la: ali a aproximação aparece dentro de uma lente central.
import * as THREE from 'three';
const DISC = { vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }' };
export class AimZoom {
  constructor(session, vm) {
    this.s = session; this.vm = vm; this.z = 1; this.lens = session.kind === 'webxr'; this.feedZ = 1;
    if (this.lens) {
      this.rt = new THREE.WebGLRenderTarget(512, 512, { samples: 4, type: THREE.HalfFloatType }); this.cam = new THREE.PerspectiveCamera(20, 1, .02, 60);
      this.bg = new THREE.ShaderMaterial({ ...DISC, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { t: { value: null }, k: { value: new THREE.Vector4(1, 1, 0, 0) }, on: { value: 0 }, o: { value: 0 } },
        fragmentShader: 'varying vec2 u; uniform sampler2D t; uniform vec4 k; uniform float on, o; void main(){ float r = length(u - .5) * 2.; if (r > 1.) discard; vec3 c = on > .5 ? texture2D(t, (u - .5) * k.xy + k.zw).rgb : vec3(.045, .05, .04); c *= 1. - smoothstep(.82, .97, r); gl_FragColor = vec4(c, o * (on > .5 || r > .95 ? 1. : .5)); }' });
      this.fg = new THREE.ShaderMaterial({ ...DISC, transparent: true, depthTest: false, depthWrite: false, premultipliedAlpha: true, uniforms: { t: { value: this.rt.texture }, o: { value: 0 } },
        fragmentShader: 'varying vec2 u; uniform sampler2D t; uniform float o; void main(){ if (length(u - .5) > .465) discard; vec4 c = texture2D(t, u); gl_FragColor = c * o;\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }', blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
      this.disc = new THREE.Group(); [this.bg, this.fg].forEach((m, i) => { const q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); q.renderOrder = 960 + i; q.frustumCulled = false; this.disc.add(q); }); this.disc.visible = false; session.camera.add(this.disc);
    }
  }
  /** z >= 1; chamar a cada quadro antes do desenho */
  set(z) {
    this.z = z; if (this.lens) return this._lens(z);
    const c = this.s.camera; this.s.setZoom(z); c.userData.zoom = z; this.vm.object.scale.set(1 / z, 1 / z, 1); // a arma não cresce junto com o cenário
  }
  _lens(z) {
    const on = z > 1.02; this.disc.visible = on; if (!on) return; const S = this.s, R = S.renderer, C = S.camera, P = C.projectionMatrix.elements, o = Math.min(1, (z - 1) * 4), D = .5, H = .62; // diâmetro: 62% da altura
    this.bg.uniforms.o.value = this.fg.uniforms.o.value = o; const h = 2 * D / P[5] * H; this.disc.position.set(P[8] / P[0] * D, P[9] / P[5] * D, -D); this.disc.scale.set(h, h, 1);
    let tex = null; try { if (S.caps.camera && S.view?.camera) tex = R.xr.getCameraTexture(S.view.camera); } catch { }
    this.bg.uniforms.on.value = tex ? 1 : 0; if (tex) { this.bg.uniforms.t.value = tex; this.bg.uniforms.k.value.set(H / z * P[0] / P[5], H / z, .5, .5); }
    const c = this.cam; C.matrixWorld.decompose(c.position, c.quaternion, c.scale); c.fov = 2 * Math.atan(H / z / P[5]) * 180 / Math.PI; c.updateProjectionMatrix(); c.updateMatrixWorld(true);
    const xr = R.xr.enabled, rt = R.getRenderTarget(), a = R.getClearAlpha(), v = this.vm.object.visible, sh = R.shadowMap.autoUpdate, dp = S.depthPass?.mesh, dv = dp?.visible;
    R.xr.enabled = false; this.vm.object.visible = this.disc.visible = false; R.shadowMap.autoUpdate = false; if (dp) dp.visible = false; R.setClearAlpha(0); R.setRenderTarget(this.rt); R.clear(); R.render(S.scene, c);
    R.setRenderTarget(rt); R.setClearAlpha(a); R.xr.enabled = xr; this.vm.object.visible = v; this.disc.visible = true; R.shadowMap.autoUpdate = sh; if (dp) dp.visible = dv;
  }
  dispose() { if (!this.lens) this.set(1); else { this.disc.removeFromParent(); this.rt.dispose(); this.bg.dispose(); this.fg.dispose(); } this.vm.object.scale.set(1, 1, 1); this.s.camera.userData.zoom = 1; }
}
