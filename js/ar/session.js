// AR session: one interface over WebXR (Android), 8th Wall SLAM (iPhone), gyroscope fallback and a camera-less training room.
import * as THREE from 'three';
import { Occluders, DepthOcclusion, patchViewModel, solidsFromMap } from './occlusion.js';

const DEG = Math.PI / 180;
const MSG = {
  'camera-denied': 'Permissão da câmera negada. Libere a câmera para este site nas configurações do navegador e tente de novo.',
  'motion-denied': 'Permissão dos sensores de movimento negada. No iPhone, feche a aba, abra o link de novo e toque em Permitir.',
  insecure: 'A câmera só funciona em conexão segura (https).',
  unsupported: 'Este aparelho ou navegador não oferece suporte a este modo.',
};
export function arError(code, detail) { const e = new Error(MSG[code] + (detail ? ` (${detail})` : '')); e.code = code; return e; }
const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const secure = () => globalThis.isSecureContext === true;

export async function probe() {
  const camera = !!navigator.mediaDevices?.getUserMedia;
  let webxr = false;
  try { webxr = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); } catch { /* blocked by policy */ }
  const gyro = camera && 'DeviceOrientationEvent' in window && (isMobile() || navigator.maxTouchPoints > 0);
  const slam = camera && isMobile() && 'DeviceMotionEvent' in window && typeof WebAssembly === 'object' && !!document.createElement('canvas').getContext('webgl2');
  return { webxr, slam, gyro, camera, secure: secure() };
}

export async function askMotion() { // iOS 13+: must run inside the tap
  for (const E of [globalThis.DeviceOrientationEvent, globalThis.DeviceMotionEvent]) {
    if (typeof E?.requestPermission !== 'function') continue;
    let r; try { r = await E.requestPermission(); } catch (e) { throw arError('motion-denied', e.message); }
    if (r !== 'granted') throw arError('motion-denied');
  }
}

/** Must be called inside a user tap. opts.slamScale 'absolute'|'responsive', opts.cameraHeight, opts.fovLong (deg), opts.lights */
export async function createARSession(opts) {
  let { kind = 'auto' } = opts;
  if (kind !== 'sim' && !secure()) throw arError('insecure');
  const K = { webxr: WebXRSession, slam: SlamSession, gyro: GyroSession, sim: SimSession };
  let motion = null;
  if (kind === 'slam' || kind === 'gyro' || (kind === 'auto' && !navigator.xr)) { motion = askMotion(); motion.catch(() => {}); }
  if (kind !== 'auto') {
    if (!K[kind]) throw arError('unsupported', kind);
    if (motion) await motion;
    return open(K[kind], opts);
  }
  const p = await probe();
  if (!p.camera && !p.webxr) return open(SimSession, opts);
  let last = null;
  for (const k of ['webxr', 'slam', 'gyro']) {
    if (!p[k]) continue;
    try {
      if (k !== 'webxr') await (motion ??= askMotion());
      return await open(K[k], opts);
    } catch (e) { last = e; if (e.code === 'camera-denied' || e.code === 'motion-denied') throw e; console.warn('[ar] tier', k, 'failed:', e.message); }
  }
  if (last) throw last;
  return open(SimSession, opts);
}
async function open(C, opts) { const s = new C(opts); try { await s._open(); } catch (e) { s.stop(); throw e; } return s; }

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Euler(), _c = new THREE.Color();

class BaseSession {
  constructor(o) {
    this.renderer = o.renderer; this.scene = o.scene; this.camera = o.camera; this.opts = o;
    this.overlayRoot = o.overlayRoot; this.videoParent = o.videoParent || document.body;
    this.caps = { sixDof: false, depth: false, planes: false, camera: false };
    this.state = 'init'; this.stateReason = ''; this._cbs = new Set();
    this.arenaRoot = new THREE.Group(); this.arenaRoot.name = 'arenaRoot'; this.arenaRoot.matrixAutoUpdate = false;
    this.scene.add(this.arenaRoot);
    if (!this.camera.parent) this.scene.add(this.camera);
    this.occ = new Occluders(); this.arenaRoot.add(this.occ.group);
    this.light = { intensity: 1, color: new THREE.Color(1, 1, 1) };
    this.floorY = 0; this.cameraHeight = o.cameraHeight || 1.45; this.trackingScale = 1; this.hasArena = false;
    this._abort = new AbortController(); this._stopped = false; this._running = false; this._lastT = 0; this._vm = new Set(); this._tickers = new Set();
    this._bg = this.scene.background; this._lum = 0;
    if (o.lights) this._makeLights();
    this._on(document, 'visibilitychange', () => { if (document.hidden) { this._hidden = true; this._set('lost', 'hidden'); } else { this._hidden = false; this._onVisible?.(); } });
    this._on(window, 'pagehide', (e) => { if (!e.persisted) this.stop(); });
  }
  _on(t, n, f, o = {}) { t.addEventListener(n, f, { ...o, signal: this._abort.signal }); }
  _set(s, why = '') { if (this._stopped || (this.state === s && this.stateReason === why)) return; this.state = s; this.stateReason = why; for (const f of [...this._cbs]) f(s, why); }
  /** cb(state, reason); called at once with the current state; returns an unsubscribe function */
  onState(cb) { this._cbs.add(cb); cb(this.state, this.stateReason); return () => this._cbs.delete(cb); }

  /** fn(dt) runs every frame before onFrame, inside the XR frame (needed by grabFrame in WebXR); returns a remover */
  addTicker(fn) { this._tickers.add(fn); return () => this._tickers.delete(fn); }
  _makeLights() {
    this.lightRig = new THREE.Group();
    this.hemi = new THREE.HemisphereLight(0xf2f4f7, 0x5b5248, 1.5);
    const d = this.sun = new THREE.DirectionalLight(0xfff4e4, 1.9);
    d.position.set(1.6, 5.5, 2.2); d.castShadow = true; d.shadow.mapSize.set(512, 512); d.shadow.bias = -0.0004; d.shadow.normalBias = 0.02;
    Object.assign(d.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 0.5, far: 14 }); d.shadow.radius = 5;
    this.lightRig.add(this.hemi, d, d.target); this.arenaRoot.add(this.lightRig);
  }
  start(onFrame) { this._onFrame = onFrame; this._running = true; this._lastT = 0; this._loop(); }
  _loop() { const f = (t) => { if (this._stopped) return; this._raf = requestAnimationFrame(f); this._tick(t); }; this._raf = requestAnimationFrame(f); }
  _tick(t, draw = true) {
    const dt = this._lastT ? Math.min(0.1, Math.max(0, (t - this._lastT) / 1000)) : 1 / 60; this._lastT = t;
    this._update?.(dt, t);
    this.camera.updateMatrixWorld(true);
    if (this.lightRig) { this.hemi.intensity = 1.5 * this.light.intensity; this.sun.intensity = 1.9 * this.light.intensity; this.hemi.color.copy(this.light.color); }
    for (const f of [...this._tickers]) f(dt);
    this._onFrame?.(dt);
    if (this._stopped) return;
    for (const v of this._vm) patchViewModel(v);
    if (draw) { this.renderer.render(this.scene, this.camera); this.onRendered?.(); }
  }
  stop() {
    if (this._stopped) return;
    this._stopped = true; this._running = false; cancelAnimationFrame(this._raf); this._abort.abort();
    try { this._close?.(); } catch (e) { console.warn('[ar] close', e); }
    this.occ.dispose(); this.depthPass?.dispose(); this.lightRig?.removeFromParent(); this.arenaRoot.removeFromParent();
    this.scene.background = this._bg; this.state = 'lost'; if (!this._ended) for (const f of [...this._cbs]) f('lost', 'stopped'); this._cbs.clear();
  }
  // ---- sizes -------------------------------------------------------------------------------------------------
  _fit(applyFov) {
    const go = () => {
      if (this._stopped) return;
      const w = Math.max(1, this.videoParent === document.body ? innerWidth : this.videoParent.clientWidth || innerWidth), h = Math.max(1, this.videoParent === document.body ? innerHeight : this.videoParent.clientHeight || innerHeight);
      this.vw = w; this.vh = h; this.renderer.setSize(w, h); this.camera.aspect = w / h; applyFov?.(w, h); this.camera.updateProjectionMatrix();
    };
    go(); this._refit = go;
    this._on(window, 'resize', go); this._on(window, 'orientationchange', () => { go(); setTimeout(go, 250); setTimeout(go, 700); });
    if (window.visualViewport) this._on(visualViewport, 'resize', go);
  }
  _under(el) { // camera feed goes below the transparent three canvas
    Object.assign(el.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', objectFit: 'cover', zIndex: '0', pointerEvents: 'none' });
    this.videoParent.prepend(el);
    const c = this.renderer.domElement; if (!c.style.position) Object.assign(c.style, { position: 'absolute', inset: '0' }); if (!c.style.zIndex) c.style.zIndex = '1';
    this.renderer.setClearColor(0, 0); this.scene.background = null;
  }
  /** Magnifies camera feed and virtual scene together. Projection stays consistent with the scaled video. */
  setZoom(z) {
    if (z === (this.zoom || 1) && !this._zdirty) return; this.zoom = z; this._zdirty = false; const c = this.camera;
    if (this._baseP) { c.projectionMatrix.copy(this._baseP); const e = c.projectionMatrix.elements; for (const i of [0, 4, 8, 1, 5, 9]) e[i] *= z; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); }
    else { c.zoom = z; c.updateProjectionMatrix(); }
    const f = this.kind === 'slam' ? this.feed : this.video; if (f) f.style.transform = z > 1.001 ? `scale(${z.toFixed(4)})` : '';
  }
  // ---- queries -----------------------------------------------------------------------------------------------
  ray(ndc) {
    this.camera.updateMatrixWorld();
    const o = new THREE.Vector3().setFromMatrixPosition(this.camera.matrixWorld);
    const d = new THREE.Vector3(ndc?.x ?? 0, ndc?.y ?? 0, 0.5).applyMatrix4(this.camera.projectionMatrixInverse).transformDirection(this.camera.matrixWorld);
    return { o, d };
  }
  /** Floor point under the reticle, tracking space. null when aiming above ~4 degrees below the horizon or beyond 15 m. */
  floorHit(ndc) {
    const { o, d } = this.ray(ndc);
    if (d.y > -0.07 || o.y <= this.floorY + 0.05) return null;
    const t = (this.floorY - o.y) / d.y;
    return t > 15 ? null : { p: o.addScaledVector(d, t), source: 'plane', distance: t };
  }
  setArena(m) {
    this.arenaRoot.matrix.copy(m); this.arenaRoot.matrixWorldNeedsUpdate = true; this.arenaRoot.updateMatrixWorld(true);
    this.floorY = m.elements[13]; this.hasArena = true; this._onArena?.(m);
  }
  toArena(v) { return v.clone().applyMatrix4(_m.copy(this.arenaRoot.matrixWorld).invert()); }
  playerPose() {
    this.arenaRoot.updateWorldMatrix(true, false);
    _m.copy(this.arenaRoot.matrixWorld).invert().multiply(this.camera.matrixWorld).decompose(_v, _q, _s);
    return { p: _v.toArray(), q: _q.toArray() };
  }
  setCameraHeight(h) { this.cameraHeight = h; }
  /** Correct the metric scale of tracking (slam, gyro): k = true / measured. */
  setTrackingScale() { return false; }
  setWorldMap(map, world) {
    this.map = map; this.solids = world?.solids || solidsFromMap(map); this.occ.setSolids(this.solids); this._onMap?.();
  }
  setOccluderDebug(on) { this.occ.setDebug(on); }
  /** Register a first-person object (child of camera): never cut by walls or by real depth. Meshes added later are picked up too. */
  attachViewModel(obj) { if (obj.parent !== this.camera) this.camera.add(obj); this._vm.add(obj); patchViewModel(obj); }
  detachViewModel(obj) { this._vm.delete(obj); obj.removeFromParent(); }
  pauseCamera(on) { this.paused = !!on; }
  /** Camera image for marker detection: {data,width,height,fx,fy,cx,cy,cam:Matrix4} or null */
  grabFrame() { return null; }
  detectedPlanes() { return []; }
  worldPoints() { return []; }
  /** Drift fix from a marker whose arena pose is known: cam = true camera matrix in tracking space. Only tiers without 6DoF use it. */
  correctPose() {}
  /** crop: 0 a 1, quadrado central com essa fração do lado menor da imagem */
  _videoFrame(video, maxW = 960, crop = 0) {
    const W = video?.videoWidth, H = video?.videoHeight; if (!W || video.readyState < 2) return null;
    if (crop) {
      const s = Math.min(W, H) * Math.min(1, crop), n = Math.min(maxW, Math.round(s)), c = this._cc ||= document.createElement('canvas'); if (c.width !== n) c.width = c.height = n; const g = this._c2 ||= c.getContext('2d', { willReadFrequently: true });
      g.drawImage(video, (W - s) / 2, (H - s) / 2, s, s, 0, 0, n, n); return { data: g.getImageData(0, 0, n, n).data, width: n, height: n, crop, fx: this._videoFocal(W, H) * n / s };
    }
    const k = Math.min(1, maxW / Math.max(W, H)), w = Math.round(W * k), h = Math.round(H * k);
    const c = this._gc ||= document.createElement('canvas'); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = this._g2 ||= c.getContext('2d', { willReadFrequently: true });
    g.drawImage(video, 0, 0, w, h);
    const f = this._videoFocal(W, H) * k;
    return { data: g.getImageData(0, 0, w, h).data, width: w, height: h, fx: f, fy: f, cx: w / 2, cy: h / 2, cam: this.camera.matrixWorld.clone() };
  }
  /** Focal length in video pixels, from the display projection and the object-fit: cover crop. */
  _videoFocal(W, H) { const s = Math.max(this.vw / W, this.vh / H); return (this.camera.projectionMatrix.elements[5] * this.vh) / 2 / s; }
  _meanLight(video, t) {
    if (t - (this._lt || 0) < (this._lit ? 3000 : 500) || !(video?.videoWidth) || video.readyState < 2) return; this._lt = t;
    const c = this._lc ||= Object.assign(document.createElement('canvas'), { width: 16, height: 16 }), g = this._lg ||= c.getContext('2d', { willReadFrequently: true });
    g.drawImage(video, 0, 0, 16, 16); const d = g.getImageData(0, 0, 16, 16).data; let r = 0, gg = 0, b = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
    this._applyLight(r / 256 / 255, gg / 256 / 255, b / 256 / 255);
  }
  _applyLight(r, g, b) { // auto-exposure flattens the image, so only move part of the way
    const L = 0.2126 * r + 0.7152 * g + 0.0722 * b, I = THREE.MathUtils.clamp(0.35 + L * 1.45, 0.35, 1.6), n = Math.max(L, 0.02), k = this._lit ? 0.35 : 1; this._lit = true;
    const mix = (x) => THREE.MathUtils.clamp(1 + (x / n - 1) * 0.55, 0.7, 1.3);
    this.light.intensity += (I - this.light.intensity) * k; this.light.color.lerp(_c.setRGB(mix(r), mix(g), mix(b)), k);
  }
}

// ================================================================================================= WebXR (Android)
class WebXRSession extends BaseSession {
  constructor(o) { super(o); this.kind = 'webxr'; this.caps.sixDof = true; }
  async _open() {
    if (!navigator.xr) throw arError('unsupported', 'WebXR');
    const init = {
      optionalFeatures: ['hit-test', 'local-floor', // hit-test optional: floorHit has a ray-plane fallback
        'dom-overlay', 'depth-sensing', 'plane-detection', 'anchors', 'light-estimation', 'camera-access'],
      // cpu-optimized only: phones deliver it, and it is the path whose occlusion shader is ours (see occlusion.js)
      depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'unsigned-short', 'float32'] },
    };
    if (this.overlayRoot) init.domOverlay = { root: this.overlayRoot };
    let s;
    try { s = await navigator.xr.requestSession('immersive-ar', init); }
    catch (e) {
      if (e.name === 'NotAllowedError' || e.name === 'SecurityError') throw arError('camera-denied', e.message);
      throw arError('unsupported', e.message);
    }
    this.xr = s; const R = this.renderer;
    s.addEventListener('end', () => { if (this._stopped) return; this._ended = true; this._set('lost', 'ended'); this.stop(); }); // ended by the system, not by stop()
    s.addEventListener('visibilitychange', () => { this._vis = s.visibilityState; if (s.visibilityState !== 'visible') this._set('lost', 'hidden'); });
    if (this.overlayRoot) this._on(this.overlayRoot, 'beforexrselect', (e) => e.preventDefault());
    const has = (f) => (s.enabledFeatures ? s.enabledFeatures.includes(f) : true);
    let type = 'local-floor', probeSpace;
    try { probeSpace = await s.requestReferenceSpace('local-floor'); } catch { type = 'local'; }
    this.spaceType = type; void probeSpace;
    R.xr.enabled = true; R.xr.setReferenceSpaceType(type);
    R.xr.setFramebufferScaleFactor(this.opts.xrScale || 0.65); // nativo em tela cheia derruba a taxa de quadros; o vídeo da câmera é do sistema e continua nítido
    this.scene.background = null; R.setClearColor(0, 0);
    this._shadowSave = R.getPixelRatio();
    await R.xr.setSession(s);
    if (type === 'local') this.floorY = -this.cameraHeight; // refined by hit tests
    this.space = R.xr.getReferenceSpace();
    try { const viewer = await s.requestReferenceSpace('viewer'); this.hitSource = await s.requestHitTestSource({ space: viewer }); } catch (e) { console.warn('[ar] hit-test', e.message); }
    try { if (has('depth-sensing') && s.depthUsage === 'cpu-optimized') { this.caps.depth = true; this._depthFmt = s.depthDataFormat; this.depthPass = new DepthOcclusion(); this.scene.add(this.depthPass.mesh); } } catch { /* depthUsage throws when the feature is off */ }
    try { if (has('light-estimation') && s.requestLightProbe) this.probe = await s.requestLightProbe(); } catch { /* optional */ }
    this.caps.planes = !!s.enabledFeatures?.includes('plane-detection');
    this.caps.camera = !!s.enabledFeatures?.includes('camera-access');
  }
  _loop() { this.renderer.setAnimationLoop((t, frame) => { if (!this._stopped) { this.frame = frame; this._tick(t, !!frame); this.frame = null; } }); }
  _update(dt, t) {
    const f = this.frame; if (!f) return;
    this.space = this.renderer.xr.getReferenceSpace();
    const pose = f.getViewerPose(this.space);
    const vis = this.xr.visibilityState === 'visible' || this.xr.visibilityState === undefined;
    if (!pose) { this._bad = (this._bad || 0) + dt; this._set(this.state === 'init' ? 'init' : 'lost', 'sem pose'); return; }
    const view = this.view = pose.views[0]; if (this.vscale && view.requestViewportScale) view.requestViewportScale(this.vscale);
    // three only moves the camera during render(); do it now so that game logic sees this frame's pose
    _m.fromArray(view.transform.matrix).decompose(this.camera.position, this.camera.quaternion, _s);
    this.camera.projectionMatrix.fromArray(view.projectionMatrix); this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
    this.camera.updateMatrixWorld(true);
    if (pose.emulatedPosition) { this._bad = (this._bad || 0) + dt; this._set(this._bad > 0.8 ? 'lost' : 'limited', 'posição estimada'); }
    else { this._bad = 0; if (vis) this._set('tracking'); }
    this._hit = null;
    if (this.hitSource) for (const h of f.getHitTestResults(this.hitSource)) {
      const p = h.getPose(this.space); if (!p) continue; _m.fromArray(p.transform.matrix); const e = _m.elements;
      if (e[5] > 0.9) { this._hit = { p: new THREE.Vector3(e[12], e[13], e[14]) }; break; }
    }
    if (this._hit && !this.hasArena) { // floor level learnt from horizontal surfaces close to the expected floor
      const y = this._hit.p.y, tol = this.spaceType === 'local-floor' ? 0.25 : 0.6;
      if (Math.abs(y - this.floorY) < tol) this.floorY += (y - this.floorY) * Math.min(1, dt * 4);
    }
    if (this.caps.planes && t - (this._pt || 0) > 500) { this._pt = t; this.detectedPlanes(); } // cached for calls made outside the XR frame
    if (this.depthPass) { let d = null; try { d = f.getDepthInformation(view); } catch { /* not ready */ } this.depthPass.update(d, view.projectionMatrix, this._depthFmt); }
    if (this.probe && f.getLightEstimate) {
      const l = f.getLightEstimate(this.probe);
      if (l) { const c = l.sphericalHarmonicsCoefficients, p = l.primaryLightIntensity, a = (i, k) => Math.max(0, (c?.[i] || 0) * 0.886 + (p?.[k] || 0) * 0.15); this._applyLight(a(0, 'x'), a(1, 'y'), a(2, 'z')); }
    }
    if (this._wantAnchor && f.createAnchor) {
      const p = this._wantAnchor; this._wantAnchor = null; this.anchor?.delete?.(); this.anchor = null;
      try { f.createAnchor(new XRRigidTransform({ x: p.p.x, y: p.p.y, z: p.p.z }, { x: p.q.x, y: p.q.y, z: p.q.z, w: p.q.w }), this.space).then((a) => { if (this._stopped) a.delete(); else this.anchor = a; }, () => {}); } catch { /* optional */ }
    }
    if (this.anchor) {
      const p = f.trackedAnchors && !f.trackedAnchors.has(this.anchor) ? null : f.getPose(this.anchor.anchorSpace, this.space);
      if (p) { // keep gravity: take position + heading only
        _m.fromArray(p.transform.matrix); const e = _m.elements, yaw = Math.atan2(e[8], e[10]);
        this.arenaRoot.matrix.makeRotationY(yaw).setPosition(e[12], e[13], e[14]); this.arenaRoot.updateMatrixWorld(true); this.floorY = e[13];
      }
    }
  }
  _onArena(m) { m.decompose(_v, _q, _s); this._wantAnchor = { p: _v.clone(), q: _q.clone() }; this.anchor?.delete?.(); this.anchor = null; }
  floorHit(ndc) {
    const centre = !ndc || (Math.abs(ndc.x) < 0.02 && Math.abs(ndc.y) < 0.02);
    if (centre && this._hit && Math.abs(this._hit.p.y - this.floorY) < 0.15) return { p: this._hit.p.clone(), source: 'hit-test', distance: this._hit.p.distanceTo(this.camera.position) };
    return super.floorHit(ndc);
  }
  detectedPlanes() {
    const set = this.frame?.detectedPlanes || this.xr?.detectedPlanes; if (!set || !this.frame) return this._planes || [];
    const inv = this.arenaRoot.matrixWorld.clone().invert(), out = [];
    for (const p of set) {
      const pose = this.frame.getPose(p.planeSpace, this.space); if (!pose) continue;
      const m = new THREE.Matrix4().fromArray(pose.transform.matrix).premultiply(inv);
      out.push({ orientation: p.orientation, label: p.semanticLabel || '', polygon: p.polygon.map((v) => new THREE.Vector3(v.x, v.y, v.z).applyMatrix4(m).toArray()) });
    }
    return (this._planes = out);
  }
  grabFrame() { // needs 'camera-access'
    const cam = this.view?.camera; if (!cam || !this.frame) return null;
    const R = this.renderer; let tex; try { tex = R.xr.getCameraTexture(cam); } catch { return null; } if (!tex) return null;
    const k = Math.min(1, 960 / Math.max(cam.width, cam.height)), w = Math.round(cam.width * k), h = Math.round(cam.height * k);
    if (!this._rt || this._rt.width !== w || this._rt.height !== h) {
      this._rt?.dispose(); this._rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }); this._px = new Uint8Array(w * h * 4);
      this._qs = new THREE.Scene(); this._qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      // row 0 of readPixels is the bottom of the target: flip v here so that the array is top-down like ImageData
      this._qm = new THREE.ShaderMaterial({ uniforms: { t: { value: null } }, depthTest: false, depthWrite: false, vertexShader: 'varying vec2 u; void main(){ u = vec2(position.x*.5+.5, .5-position.y*.5); gl_Position = vec4(position.xy,0.,1.); }', fragmentShader: 'varying vec2 u; uniform sampler2D t; void main(){ gl_FragColor = vec4(texture2D(t,u).rgb,1.); }' });
      const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._qm); q.frustumCulled = false; this._qs.add(q);
    }
    this._qm.uniforms.t.value = tex; const old = R.getRenderTarget(), on = R.xr.enabled;
    R.xr.enabled = false; R.setRenderTarget(this._rt); R.render(this._qs, this._qc); R.readRenderTargetPixels(this._rt, 0, 0, w, h, this._px); R.setRenderTarget(old); R.xr.enabled = on;
    const P = this.view.projectionMatrix;
    return { data: this._px, width: w, height: h, fx: (P[0] * w) / 2, fy: (P[5] * h) / 2, cx: ((1 - P[8]) * w) / 2, cy: ((1 + P[9]) * h) / 2, cam: this.camera.matrixWorld.clone() };
  }
  pauseCamera(on) { super.pauseCamera(on); } // the browser owns the camera in WebXR: nothing to pause short of ending the session
  _close() {
    this.renderer.setAnimationLoop(null); this.hitSource?.cancel?.(); this._rt?.dispose();
    if (this.xr && !this._ended) this.xr.end().catch(() => {});
    this.renderer.xr.enabled = false;
  }
}

// ================================================================================================= 8th Wall SLAM (iPhone and others)
let xr8Promise = null;
export function loadXR8() {
  if (globalThis.XR8) return Promise.resolve(globalThis.XR8);
  return (xr8Promise ||= new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = new URL('../../vendor/xr8/xr.js', import.meta.url).href; s.async = true; s.dataset.preloadChunks = 'slam';
    const to = setTimeout(() => no(arError('unsupported', 'tempo esgotado ao carregar o rastreamento')), 45000);
    window.addEventListener('xrloaded', () => { clearTimeout(to); ok(globalThis.XR8); }, { once: true });
    s.onerror = () => { clearTimeout(to); xr8Promise = null; s.remove(); no(arError('unsupported', 'falha ao carregar o rastreamento')); };
    document.head.append(s);
  }));
}
class SlamSession extends BaseSession {
  constructor(o) { super(o); this.kind = 'slam'; this.caps.sixDof = true; this.caps.camera = true; this.scaleMode = o.slamScale || 'responsive'; }
  async _open() {
    const XR8 = this.XR8 = await loadXR8(); await XR8.loadChunk?.('slam');
    if (this._stopped) throw arError('unsupported');
    const cv = this.feed = document.createElement('canvas'); this._under(cv); this._raw = { p: new THREE.Vector3(0, this.cameraHeight, 0), n: 0 };
    this._fit(() => { const r = Math.min(devicePixelRatio || 1, 1.5); cv.width = Math.round(this.vw * r); cv.height = Math.round(this.vh * r); if (this._live) this._geom(); });
    this.camera.position.set(0, this.cameraHeight, 0);
    XR8.XrController.configure({ disableWorldTracking: false, scale: this.scaleMode, enableLighting: false, enableWorldPoints: true });
    XR8.clearCameraPipelineModules();
    XR8.addCameraPipelineModules([XR8.GlTextureRenderer.pipelineModule(), XR8.XrController.pipelineModule(), this._module()]);
    const md = navigator.mediaDevices, gum = md.getUserMedia; // the engine only reports 'failed': remember why, to tell a denial from an unusable camera
    md.getUserMedia = async (c) => { try { return await gum.call(md, c); } catch (e) { this._camErr = e.name; throw e; } };
    await new Promise((ok, no) => {
      this._ok = ok; this._no = no;
      this._to = setTimeout(() => no(arError('unsupported', 'a câmera não respondeu')), 30000);
      try {
        XR8.run({ canvas: cv, webgl2: true, ownRunLoop: true, cameraConfig: { direction: XR8.XrConfig.camera().BACK }, glContextConfig: { alpha: false, antialias: false }, allowedDevices: this.opts.anyDevice ? XR8.XrConfig.device().ANY : XR8.XrConfig.device().MOBILE });
      } catch (e) { no(arError('unsupported', e.message)); }
    }).finally(() => { clearTimeout(this._to); if (Object.hasOwn(md, 'getUserMedia')) delete md.getUserMedia; if (md.getUserMedia !== gum) md.getUserMedia = gum; });
  }
  _geom() { this.XR8.XrController.updateCameraProjectionMatrix({ cam: { pixelRectWidth: this.feed.width, pixelRectHeight: this.feed.height, nearClipPlane: this.camera.near, farClipPlane: this.camera.far }, origin: { x: 0, y: this.cameraHeight, z: 0 }, facing: { w: 1, x: 0, y: 0, z: 0 } }); }
  _module() {
    const S = this;
    return {
      name: 'phantomarena',
      onStart: () => { S._live = true; S._t0 = S._raw.t = performance.now(); S._geom(); S._ok(); },
      onCameraStatusChange: ({ status, stream, video }) => {
        if (stream) for (const tr of stream.getVideoTracks()) tr.addEventListener('ended', () => S._set('lost', 'câmera encerrada'));
        if (video) S.video = video;
        if (stream) S.stream = stream;
        if (status === 'failed') { S._set('lost', 'câmera'); S._no(!S._camErr || /NotAllowed|Security/.test(S._camErr) ? arError('camera-denied') : arError('unsupported', 'câmera traseira: ' + S._camErr)); }
      },
      onException: (e) => { console.warn('[ar] XR8', e); S.lastError = e; const m = String(e?.message || e?.type || e); S._no(/permission|denied|NotAllowed/i.test(m) ? arError(/motion|orientation/i.test(m) ? 'motion-denied' : 'camera-denied', m) : arError('unsupported', m)); },
      onUpdate: ({ processCpuResult }) => {
        const r = processCpuResult?.reality; if (!r || !r.position) return; S._wp = r.worldPoints; const p = S._raw.p;
        const jump = S._raw.n > 0 && Math.hypot(r.position.x - p.x, r.position.y - p.y, r.position.z - p.z) * S.trackingScale > 0.6;
        p.set(r.position.x, r.position.y, r.position.z); S._raw.n++; S._raw.t = performance.now();
        S.camera.quaternion.set(r.rotation.x, r.rotation.y, r.rotation.z, r.rotation.w); S.camera.position.copy(p).multiplyScalar(S.trackingScale);
        if (r.intrinsics) { S.camera.projectionMatrix.fromArray(r.intrinsics); S.camera.projectionMatrixInverse.copy(S.camera.projectionMatrix).invert(); S.camera.fov = 2 * Math.atan(1 / r.intrinsics[5]) / DEG; (S._baseP ||= new THREE.Matrix4()).copy(S.camera.projectionMatrix); S._zdirty = (S.zoom || 1) !== 1; }
        if (jump) S._jump = performance.now();
        const init = /INITIALIZING/.test(r.trackingReason || '');
        if (S._hidden) return;
        S._set(r.trackingStatus === 'NORMAL' ? (performance.now() - (S._jump || -1e9) < 500 ? 'limited' : 'tracking') : init && !S._wasOk && performance.now() - S._t0 < 20000 ? 'init' : 'limited', r.trackingReason || '');
        if (r.trackingStatus === 'NORMAL') S._wasOk = true;
      },
      onRender: () => { if (S._running && !S._stopped) S._tick(performance.now()); },
    };
  }
  _loop() { // frames are drawn from onRender, in step with the camera image; this watchdog only covers a stalled engine
    this._wd = setInterval(() => { if (!this._hidden && !this.paused && performance.now() - (this._raw.t || 0) > (this._raw.n > 5 ? 1200 : 8000)) this._set('lost', 'rastreamento parado'); }, 400);
  }
  _update(dt, t) { this._meanLight(this.video, t); }
  /** Feature points of the environment, tracking space (metres). */
  worldPoints() { const k = this.trackingScale; return (this._wp || []).map((w) => ({ id: w.id, c: w.confidence, p: [w.position.x * k, w.position.y * k, w.position.z * k] })); }
  setTrackingScale(k) { // absolute factor over the engine's own unit
    if (!(k > 0.2 && k < 5)) return false;
    this.trackingScale = k; this.camera.position.copy(this._raw.p).multiplyScalar(k); this.camera.updateMatrixWorld(true); return true;
  }
  grabFrame(w, crop) { return this._videoFrame(this.video, w, crop); }
  recenter() { this.XR8.XrController.recenter(); }
  pauseCamera(on) { if (!!on === !!this.paused) return; super.pauseCamera(on); if (on) { this.XR8.pause(); this._set('lost', 'pausado'); } else this.XR8.resume(); }
  _close() {
    clearInterval(this._wd);
    if (this.XR8) { try { this.XR8.stop(); this.XR8.clearCameraPipelineModules(); } catch { /* not running */ } }
    this.stream?.getTracks().forEach((t) => t.stop()); this.feed?.remove();
  }
}

// ================================================================================================= Gyroscope + video
const Q_CAM = new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2), Z = new THREE.Vector3(0, 0, 1);
/** W3C deviceorientation angles (deg) + screen rotation (deg) -> camera quaternion (Y up, -Z view). */
export function orientationToQuat(alpha, beta, gamma, screenDeg = 0, out = new THREE.Quaternion()) {
  _e.set(beta * DEG, alpha * DEG, -gamma * DEG, 'YXZ');
  return out.setFromEuler(_e).multiply(Q_CAM).multiply(_q.setFromAxisAngle(Z, -screenDeg * DEG));
}
class GyroSession extends BaseSession {
  constructor(o) { super(o); this.kind = 'gyro'; this.caps.camera = true; this.fovLong = o.fovLong || 64; this._tq = new THREE.Quaternion(); this._fq = new THREE.Quaternion(); this._yaw = 0; this._pos = new THREE.Vector3(0, this.cameraHeight, 0); this._n = 0; }
  async _open() {
    if (!navigator.mediaDevices?.getUserMedia) throw arError('unsupported', 'câmera');
    this._on(window, 'deviceorientation', (e) => {
      if (e.alpha == null && e.beta == null) return;
      orientationToQuat(e.alpha || 0, e.beta || 0, e.gamma || 0, screen.orientation?.angle ?? window.orientation ?? 0, this._tq);
      if (!this._n) { this._fq.copy(this._tq); const f = _v.set(0, 0, -1).applyQuaternion(this._tq); if (Math.hypot(f.x, f.z) > 0.2) this._yaw = Math.atan2(f.x, -f.z); }
      this._n++; this._lastEv = performance.now();
    });
    await this._openCamera();
    this._under(this.video); this._fit((w, h) => { this.camera.fov = this._fovY(w, h); this._zdirty = true; });
    this.video.addEventListener('resize', () => this._refit(), { signal: this._abort.signal });
    this.camera.position.copy(this._pos);
    const t0 = performance.now(); while (!this._n && performance.now() - t0 < (this.opts.sensorTimeout ?? 2500)) await new Promise((r) => setTimeout(r, 50));
    if (!this._n) throw arError('unsupported', 'sem sensor de orientação');
  }
  async _openCamera() {
    let st; const base = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
    try { st = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...base, facingMode: { ideal: 'environment' } } }); }
    catch (e) { throw arError(/NotAllowed|Security|Permission/.test(e.name) ? 'camera-denied' : 'unsupported', e.name); }
    if (this._stopped) { st.getTracks().forEach((t) => t.stop()); throw arError('unsupported'); }
    this.stream = st; const tr = st.getVideoTracks()[0];
    tr.addEventListener('ended', () => { this._camDead = true; this._set('lost', 'câmera encerrada'); });
    tr.addEventListener('mute', () => this._set('lost', 'câmera em uso')); tr.addEventListener('unmute', () => { if (!this._hidden) this._set('limited'); });
    const v = this.video ||= Object.assign(document.createElement('video'), { muted: true, playsInline: true, autoplay: true }); v.setAttribute('playsinline', ''); v.srcObject = st;
    if (v.readyState < 2) await new Promise((ok) => { v.addEventListener('loadeddata', ok, { once: true }); setTimeout(ok, 6000); });
    await v.play().catch(() => {}); this._camDead = false;
  }
  async _onVisible() { // iOS kills the track in the background
    if (this._stopped) return; if (this.stream?.getVideoTracks()[0]?.readyState !== 'live') { try { await this._openCamera(); } catch (e) { this._set('lost', e.code); return; } } else this.video.play().catch(() => {});
    this._set('limited');
  }
  _fovY(w, h) { // long side of the sensor image has fovLong; the display shows a cover crop of it
    const W = this.video?.videoWidth || (h > w ? 720 : 1280), H = this.video?.videoHeight || (h > w ? 1280 : 720), s = Math.max(w / W, h / H);
    const f = Math.max(W, H) / 2 / Math.tan((this.fovLong * DEG) / 2); return (2 * Math.atan(h / s / 2 / f)) / DEG;
  }
  setVideoFov(deg) { this.fovLong = THREE.MathUtils.clamp(deg, 40, 90); this._refit(); }
  _update(dt, t) {
    // adaptive smoothing: heavy when still (hides sensor jitter), practically transparent when turning
    const a = this._fq.angleTo(this._tq); this._fq.slerp(this._tq, 1 - Math.exp(-dt * (14 + 900 * a)));
    this.camera.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this._yaw).multiply(this._fq);
    this.camera.position.lerp(this._pos, 1 - Math.exp(-dt * 9)); this.camera.updateMatrixWorld(true);
    this._meanLight(this.video, t);
    if (this._hidden || this._camDead || this.paused) return;
    this._set(performance.now() - this._lastEv > 5000 ? 'lost' : 'limited', performance.now() - this._lastEv > 5000 ? 'sensor parado' : 'só rotação');
  }
  setCameraHeight(h) { this.cameraHeight = THREE.MathUtils.clamp(h, 0.4, 2.3); this._pos.y = this.floorY + this.cameraHeight; this.camera.position.y = this._pos.y; this.camera.updateMatrixWorld(true); }
  setTrackingScale(k) { // rotation only: every floor distance is proportional to the camera height
    if (!(k > 0.4 && k < 2)) return false; const h = (this._pos.y - this.floorY) * k / this.trackingScale; if (h < 0.4 || h > 2.3) return false; this.trackingScale = k; this.setCameraHeight(h); return true;
  }
  correctPose(cam) {
    cam.decompose(_v, _q, _s); this._pos.copy(_v);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(_q), g = new THREE.Vector3(0, 0, -1).applyQuaternion(this._tq);
    if (Math.hypot(f.x, f.z) > 0.15 && Math.hypot(g.x, g.z) > 0.15) { const y = Math.atan2(-f.x, -f.z) - Math.atan2(-g.x, -g.z); this._yaw += Math.atan2(Math.sin(y - this._yaw), Math.cos(y - this._yaw)) * 0.5; }
  }
  /** Player says "I walked here": place the camera over an arena floor point (rotation-only tier). */
  teleport(x, z) { const p = new THREE.Vector3(x, 0, z).applyMatrix4(this.arenaRoot.matrixWorld); this._pos.set(p.x, this.floorY + this.cameraHeight, p.z); }
  grabFrame(w, crop) { return this._videoFrame(this.video, w, crop); }
  _videoFocal(W, H) { return Math.max(W, H) / 2 / Math.tan((this.fovLong * DEG) / 2); }
  pauseCamera(on) { if (!!on === !!this.paused) return; super.pauseCamera(on); this.stream?.getVideoTracks().forEach((t) => { t.enabled = !on; }); if (on) { this.video.pause(); this._set('lost', 'pausado'); } else { this.video.play().catch(() => {}); this._set('limited'); } }
  _close() { this.stream?.getTracks().forEach((t) => t.stop()); if (this.video) { this.video.srcObject = null; this.video.remove(); } }
}

// ================================================================================================= Training room, no camera
class SimSession extends BaseSession {
  constructor(o) { super(o); this.kind = 'sim'; this.caps.sixDof = true; }
  async _open() {
    const { SimRoom } = await import('./simroom.js'); this.room = new SimRoom(); this._SR = SimRoom; this.arenaRoot.add(this.room.group);
    this.sim = { p: [0, 1.6, 0], yaw: 0, pitch: 0, showRoom: true, collide: true }; this._keys = new Set();
    this.scene.background = new THREE.Color(0x8f8f8b); this.renderer.setClearColor(0x8f8f8b, 1);
    this._fit((w, h) => { this.camera.fov = w > h ? 58 : 68; });
    this.room.build(solidsFromMap(SimRoom.generic()), [-4.5, -7, 4.5, 3]);
    const el = this.opts.inputElement || window; let id = null, x = 0, y = 0;
    this._on(el, 'pointerdown', (e) => { if (id !== null || e.target?.closest?.('button,input,select,a,[data-nolook]')) return; id = e.pointerId; x = e.clientX; y = e.clientY; });
    this._on(el, 'pointermove', (e) => { if (e.pointerId !== id) return; const k = 0.0042; this.sim.yaw -= (e.clientX - x) * k; this.sim.pitch = THREE.MathUtils.clamp(this.sim.pitch - (e.clientY - y) * k, -1.45, 1.45); x = e.clientX; y = e.clientY; });
    for (const n of ['pointerup', 'pointercancel']) this._on(el, n, (e) => { if (e.pointerId === id) id = null; });
    this._on(window, 'keydown', (e) => { if (!/INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '')) this._keys.add(e.code); }); this._on(window, 'keyup', (e) => this._keys.delete(e.code)); this._on(window, 'blur', () => this._keys.clear());
    this.sim.move = [0, 0]; // optional on-screen stick: [right, forward] -1..1
  }
  _onVisible() { this._set('tracking'); }
  _update(dt) {
    const k = this._keys, s = this.sim, on = (...c) => (c.some((q) => k.has(q)) ? 1 : 0);
    let r = on('KeyD', 'ArrowRight') - on('KeyA', 'ArrowLeft') + s.move[0], f = on('KeyW', 'ArrowUp') - on('KeyS', 'ArrowDown') + s.move[1]; const l = Math.hypot(r, f);
    if (l > 0.01) {
      const v = (on('ShiftLeft') ? 3.2 : 1.7) * dt * Math.min(1, l) / l, c = Math.cos(s.yaw), n = Math.sin(s.yaw), dx = (r * c - f * n) * v, dz = (-r * n - f * c) * v;
      if (this._free(s.p[0] + dx, s.p[2])) s.p[0] += dx; if (this._free(s.p[0], s.p[2] + dz)) s.p[2] += dz;
    }
    this.camera.quaternion.setFromEuler(_e.set(s.pitch, s.yaw, 0, 'YXZ')); this.camera.position.fromArray(s.p);
    if (this.hasArena) { this.camera.applyMatrix4(this.arenaRoot.matrix); } // sim.p / yaw are arena coordinates
    this.camera.updateMatrixWorld(true); this.occ.meshes.visible = !(this.room.group.visible = s.showRoom !== false); // the visible room already writes depth
    if (!this._hidden) this._set('tracking');
  }
  _free(x, z) {
    if (!this.sim.collide) return true;
    for (const s of this.solids || []) {
      if (s.cy - s.h / 2 > 1.7) continue; const dx = x - s.cx, dz = z - s.cz, c = Math.cos(s.yaw || 0), n = Math.sin(s.yaw || 0);
      if (Math.abs(dx * c - dz * n) < s.w / 2 + 0.22 && Math.abs(dx * n + dz * c) < s.d / 2 + 0.22) return false;
    }
    const e = this._ext; return !e || (x > e[0] + 0.25 && x < e[2] - 0.25 && z > e[1] + 0.25 && z < e[3] - 0.25);
  }
  _onMap() {
    let e = [-3, -3, 3, 3]; const add = (x, z) => { e = [Math.min(e[0], x), Math.min(e[1], z), Math.max(e[2], x), Math.max(e[3], z)]; };
    for (const w of this.map.walls || []) { add(...w.a); add(...w.b); } for (const b of this.map.boxes || []) add(b.x, b.z); for (const p of this.map.bounds || []) add(...p);
    this._ext = [e[0] - 1.5, e[1] - 1.5, e[2] + 1.5, e[3] + 1.5]; this.room.build(this.solids, this._ext);
  }
  _close() { this.room?.dispose(); }
}

// ================================================================================================= Reticle
/** Discreet aiming mark for calibration and mapping. update(session) places it on the floor under the screen centre. */
export function createReticle() {
  const g = new THREE.Group(); g.name = 'reticle'; g.visible = false;
  const mat = new THREE.MeshBasicMaterial({ color: 0xe6e1d2, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
  const add = (geo) => { const m = new THREE.Mesh(geo.rotateX(-Math.PI / 2), mat); m.renderOrder = 950; g.add(m); };
  for (let i = 0; i < 4; i++) add(new THREE.RingGeometry(0.066, 0.07, 14, 1, i * Math.PI / 2 + 0.28, Math.PI / 2 - 0.56));
  for (let i = 0; i < 4; i++) add(new THREE.PlaneGeometry(0.003, 0.03).translate(0, 0.066, 0).rotateZ(i * Math.PI / 2));
  add(new THREE.CircleGeometry(0.005, 14));
  g.setValid = (ok) => { mat.color.set(ok ? 0xe6e1d2 : 0xb0563c); };
  g.update = (session) => {
    const h = session.floorHit(); g.visible = !!h; if (!h) return null;
    g.position.copy(h.p); const d = session.camera.position.distanceTo(h.p); g.scale.setScalar(THREE.MathUtils.clamp(d * 0.55, 0.6, 4));
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(session.camera.quaternion); g.rotation.set(0, Math.atan2(-f.x, -f.z), 0); return h;
  };
  return g;
}
