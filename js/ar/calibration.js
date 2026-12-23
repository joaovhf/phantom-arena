// Shared-frame calibration: two floor points (every tier) or one ArUco marker (tiers with a camera image).
import * as THREE from 'three';

export const MARKER_IDS = 10;
const CODES = [0xd2b63a09d, 0x6001134e5, 0x1206fbe72, 0xff8ad6cb4, 0x85da9bc49, 0xb461afe9c, 0x6db51fe13, 0x5248c541f, 0x8f34503, 0x8ea462ece]; // ARUCO_MIP_36h12, ids 0-9

/** Printable marker; sizeMm = side of the BLACK square. The white margin around it is needed for detection. */
export function markerSVG(id = 0, sizeMm = 150) {
  const bits = CODES[id]?.toString(2).padStart(36, '0'); if (!bits) throw new Error('id de marcador inválido (0 a 9)');
  const mm = sizeMm * 10 / 8; let r = '';
  for (let i = 0; i < 36; i++) if (bits[i] === '1') r += `<rect x="${i % 6 + 2}" y="${(i / 6 | 0) + 2}" width="1.01" height="1.01"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="${mm}mm" height="${mm}mm" shape-rendering="crispEdges"><rect width="10" height="10" fill="#fff"/><rect x="1" y="1" width="8" height="8" fill="#000"/><g fill="#fff">${r}</g></svg>`;
}

// ---- small linear algebra ---------------------------------------------------------------------------------------
function solve(A, b) { // gaussian elimination, n x n
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
    if (Math.abs(M[p][i]) < 1e-12) return null; [M[i], M[p]] = [M[p], M[i]];
    for (let j = 0; j < n; j++) if (j !== i) { const k = M[j][i] / M[i][i]; for (let c = i; c <= n; c++) M[j][c] -= k * M[i][c]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
const objPts = (type, h) => (type === 'floor' ? [[-h, 0, -h], [h, 0, -h], [h, 0, h], [-h, 0, h]] : [[-h, h, 0], [h, h, 0], [h, -h, 0], [-h, -h, 0]]);

/**
 * Gravity-constrained pose of a square marker. Gravity is known from tracking, so only yaw + translation are free; this
 * removes the classic two-fold flip ambiguity of planar pose. corners: [{x,y}] TL,TR,BR,BL in px; cam = {fx,fy,cx,cy,cam:Matrix4}.
 * Marker local axes: floor: +Y up, -Z = top edge of the print. wall: +Z out of the wall, +Y up.
 * @returns {type,yaw,t:Vector3 (from camera, tracking orientation),err (px rms)} best of both hypotheses
 */
export function solveMarker(corners, K, sizeM, types = ['floor', 'wall']) {
  const e = K.cam.elements, R = [[e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]]]; // rows of world->camera (cam scale 1)
  const n = corners.map((c) => [(c.x - K.cx) / K.fx, -(c.y - K.cy) / K.fy]); let best = null;
  for (const type of types) {
    const P = objPts(type, sizeM / 2);
    const rot = (p, y) => { const c = Math.cos(y), s = Math.sin(y); return [c * p[0] + s * p[2], p[1], -s * p[0] + c * p[2]]; };
    const res = (x, out) => { // x = [yaw, tx, ty, tz]; residuals in px
      let s = 0; for (let i = 0; i < 4; i++) {
        const q = rot(P[i], x[0]), w = [q[0] + x[1], q[1] + x[2], q[2] + x[3]], c = R.map((r) => r[0] * w[0] + r[1] * w[1] + r[2] * w[2]);
        if (c[2] > -1e-3) return 1e9; const du = (c[0] / -c[2] - n[i][0]) * K.fx, dv = (c[1] / -c[2] - n[i][1]) * K.fy; s += du * du + dv * dv; if (out) { out[2 * i] = du; out[2 * i + 1] = dv; }
      } return s;
    };
    const linT = (y) => {
      const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
      for (let i = 0; i < 4; i++) { const q = rot(P[i], y); for (let k = 0; k < 2; k++) {
        const r = [0, 1, 2].map((j) => R[k][j] + n[i][k] * R[2][j]), v = -(r[0] * q[0] + r[1] * q[1] + r[2] * q[2]);
        for (let a = 0; a < 3; a++) { b[a] += r[a] * v; for (let c = 0; c < 3; c++) A[a][c] += r[a] * r[c]; }
      } }
      return solve(A, b);
    };
    let x = null, s0 = Infinity;
    for (let d = 0; d < 360; d += 5) { const y = d * Math.PI / 180, t = linT(y); if (!t) continue; const X = [y, ...t], s = res(X); if (s < s0) { s0 = s; x = X; } }
    if (!x) continue;
    for (let it = 0; it < 12; it++) { // Gauss-Newton with numeric jacobian
      const f = [], J = []; s0 = res(x, f); for (let j = 0; j < 4; j++) { const g = [], z = [...x]; z[j] += 1e-5; res(z, g); J.push(g.map((v, i) => (v - f[i]) / 1e-5)); }
      const A = J.map((a, i) => J.map((b, j) => a.reduce((q, v, k) => q + v * b[k], 0) * (i === j ? 1 + 1e-6 : 1))), g = J.map((a) => -a.reduce((q, v, k) => q + v * f[k], 0)), dx = solve(A, g);
      if (!dx) break; const z = x.map((v, i) => v + dx[i]), s = res(z); if (!(s < s0)) break; x = z; if (Math.hypot(...dx) < 1e-8) break; s0 = s;
    }
    const err = Math.sqrt(res(x) / 4); if (!best || err < best.err) best = { type, yaw: x[0], t: new THREE.Vector3(x[1], x[2], x[3]), err };
  }
  return best;
}

/** Sub-pixel corners: fit a line to the strongest gradient along every edge, then intersect neighbours. */
export function refineCorners(gray, w, h, c) {
  const at = (x, y) => { const i = x | 0, j = y | 0; if (i < 0 || j < 0 || i >= w - 1 || j >= h - 1) return -1; const a = x - i, b = y - j, k = j * w + i; return (gray[k] * (1 - a) + gray[k + 1] * a) * (1 - b) + (gray[k + w] * (1 - a) + gray[k + w + 1] * a) * b; };
  const lines = [];
  for (let e = 0; e < 4; e++) {
    const p = c[e], q = c[(e + 1) % 4], L = Math.hypot(q.x - p.x, q.y - p.y); if (L < 10) return c;
    const ux = (q.x - p.x) / L, uy = (q.y - p.y) / L, nx = -uy, ny = ux, R = Math.min(4, L * 0.07), pts = [];
    for (let k = 0; k <= 20; k++) {
      const s = (0.12 + 0.76 * k / 20) * L, x = p.x + 0.5 + ux * s, y = p.y + 0.5 + uy * s, g = []; // +0.5: work in continuous pixel coordinates
      for (let o = -R; o <= R + 1e-6; o += 0.5) { const a = at(x + nx * (o - 0.75) - 0.5, y + ny * (o - 0.75) - 0.5), b = at(x + nx * (o + 0.75) - 0.5, y + ny * (o + 0.75) - 0.5); g.push(a < 0 || b < 0 ? 0 : Math.abs(b - a)); }
      const m = Math.max(...g); if (m < 18) continue; let sw = 0, so = 0; const im = g.indexOf(m);
      for (let i = Math.max(0, im - 2); i <= Math.min(g.length - 1, im + 2); i++) { const v = g[i] * g[i]; sw += v; so += v * (-R + i * 0.5); }
      pts.push([x + nx * so / sw, y + ny * so / sw]);
    }
    if (pts.length < 8) return c;
    let use = pts, ln = null;
    for (let pass = 0; pass < 2; pass++) {
      const mx = use.reduce((a, v) => a + v[0], 0) / use.length, my = use.reduce((a, v) => a + v[1], 0) / use.length; let xx = 0, xy = 0, yy = 0;
      for (const v of use) { const a = v[0] - mx, b = v[1] - my; xx += a * a; xy += a * b; yy += b * b; }
      const th = 0.5 * Math.atan2(2 * xy, xx - yy); ln = { x: mx, y: my, dx: Math.cos(th), dy: Math.sin(th) };
      use = use.filter((v) => Math.abs((v[0] - mx) * -ln.dy + (v[1] - my) * ln.dx) < 0.7); if (use.length < 6) break;
    }
    lines.push(ln);
  }
  const out = [];
  for (let i = 0; i < 4; i++) { const a = lines[(i + 3) % 4], b = lines[i], d = a.dx * b.dy - a.dy * b.dx; if (Math.abs(d) < 1e-3) return c; const t = ((b.x - a.x) * b.dy - (b.y - a.y) * b.dx) / d, x = a.x + a.dx * t, y = a.y + a.dy * t; if (Math.hypot(x - c[i].x - 0.5, y - c[i].y - 0.5) > 6) return c.map((q) => ({ x: q.x + 0.5, y: q.y + 0.5 })); out.push({ x, y }); }
  return out;
}

let detP = null;
export function loadDetector() { // js-aruco2 are classic scripts: loaded on demand, in order
  return (detP ||= (async () => {
    for (const f of ['cv.js', 'aruco.js']) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = new URL('../../vendor/aruco/' + f, import.meta.url).href; s.onload = ok; s.onerror = () => { detP = null; no(new Error('Falha ao carregar o detector de marcador.')); }; document.head.append(s); });
    return new globalThis.AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12', maxHammingDistance: 5 });
  })());
}
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const median = (a) => { const s = [...a].sort((x, y) => x - y), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
const poseMatrix = (p, yaw) => new THREE.Matrix4().makeRotationY(yaw).setPosition(p);

/** Matrix with origin A, -Z toward B, +Y up. */
export function matrixFromPoints(a, b) { return poseMatrix(new THREE.Vector3(a.x, (a.y + b.y) / 2, a.z), Math.atan2(-(b.x - a.x), -(b.z - a.z))); }

export class Calibrator {
  constructor(session) {
    this.session = session; this.points = []; this.result = null; this.markerWorld = null; this._buf = []; this._off = [];
    this._off.push(session.addTicker(() => { const h = session.floorHit(); const now = performance.now(); if (h) this._buf.push({ t: now, p: h.p.clone() }); while (this._buf.length && now - this._buf[0].t > 350) this._buf.shift(); }));
  }
  dispose() { this.stopMarker(); for (const f of this._off) f(); this._off = []; }

  // ---- (a) two points ----
  reset() { this.points = []; this.result = null; }
  get next() { return this.points.length === 0 ? 'A' : this.points.length === 1 ? 'B' : null; }
  /** Current A->reticle distance, for a live label */
  liveDistance() { const h = this.session.floorHit(); return h && this.points[0] ? h.p.distanceTo(this.points[0]) : null; }
  /** Call on tap, reticle over the physical point. Averages the last 0.35 s. */
  tapPoint() {
    if (this.points.length > 1) this.reset();
    const h = this.session.floorHit(); if (!h) return { ok: false, error: 'Aponte a mira para o chão.' };
    if (this.session.state === 'init') return { ok: false, error: 'Mova o celular devagar, de um lado para o outro, até o ambiente ser reconhecido.' }; // slam: metric scale not known yet
    if (this.session.state === 'lost') return { ok: false, error: 'Rastreamento perdido. Mova o celular devagar.' };
    const near = this._buf.filter((b) => b.p.distanceTo(h.p) < 0.12), p = h.p.clone(); if (near.length > 2) { p.set(0, 0, 0); for (const b of near) p.add(b.p); p.divideScalar(near.length); }
    const jitter = near.length > 2 ? Math.sqrt(near.reduce((a, b) => a + b.p.distanceToSquared(p), 0) / near.length) : 0;
    if (jitter > 0.05) return { ok: false, error: 'Segure o celular mais firme e toque de novo.' };
    if (this.points.length === 1) { const d = Math.hypot(p.x - this.points[0].x, p.z - this.points[0].z); if (d < 1.5) return { ok: false, error: `Os pontos A e B precisam estar a pelo menos 1,5 m um do outro (agora: ${d.toFixed(2)} m).`, distance: d }; }
    this.points.push(p); if (this.points.length === 1) return { ok: true, point: 'A', jitter };
    this._finishPoints(jitter); return { ok: true, point: 'B', distance: this.result.distance, jitter, result: this.result };
  }
  _finishPoints(jitter = 0) {
    const [a, b] = this.points, distance = Math.hypot(b.x - a.x, b.z - a.z);
    this.result = { method: 'points', matrix: matrixFromPoints(a, b), distance, jitter, yawErrDeg: (Math.max(jitter, 0.01) * Math.SQRT2 / distance) * 180 / Math.PI, quality: distance > 2 && jitter < 0.015 ? 'boa' : 'regular' };
    this.session.setArena(this.result.matrix); return this.result;
  }
  /**
   * Compare with the distance measured by the host (or a tape measure). slam/gyro: the tracking scale is corrected when it is
   * off by more than 1.5 %; webxr is metric already, so a large error means a badly aimed point.
   */
  compareDistance(hostDistance) {
    const r = this.result; if (r?.method !== 'points' || !(hostDistance > 0)) return null;
    const mine = r.distance, k = hostDistance / mine, errorPct = Math.abs(k - 1) * 100; let corrected = false; const S = this.session;
    if (errorPct > 1.5 && (S.kind === 'slam' || (S.kind === 'gyro' && errorPct < 20))) { // no giroscópio a escala é a altura do celular: diferença grande é ponto errado
      const foot = new THREE.Vector3(S.camera.position.x, S.floorY, S.camera.position.z), old = S.trackingScale;
      if (S.setTrackingScale(old * k)) { this.points.forEach((p) => (S.kind === 'slam' ? p.multiplyScalar(k) : p.sub(foot).multiplyScalar(k).add(foot))); this._buf = []; this._finishPoints(r.jitter); corrected = true; }
    }
    return { ratio: k, errorPct, corrected, ok: corrected ? errorPct < 60 : errorPct < 5, quality: errorPct < 3 ? 'ótima' : errorPct < 6 || corrected ? 'aceitável' : 'ruim' };
  }

  /** Third physical point: position of the reticle in the arena frame, [x, z] averaged over 0.35 s. */
  checkPoint() {
    const h = this.session.floorHit(), S = this.session; if (!h) return { ok: false, error: 'Aponte a mira para o chão.' };
    if (S.state === 'init' || S.state === 'lost') return { ok: false, error: 'Rastreamento perdido. Mova o celular devagar.' };
    const near = this._buf.filter((b) => b.p.distanceTo(h.p) < 0.12), p = new THREE.Vector3(); if (near.length > 2) { for (const b of near) p.add(b.p); p.divideScalar(near.length); } else p.copy(h.p);
    p.applyMatrix4(this.result.matrix.clone().invert()); return { ok: true, c: [p.x, p.z] };
  }

  // ---- (b) marker ----
  get markerAvailable() { return !!this.session.caps.camera; }
  /** Detect once in the current frame. Must run inside a frame (ticker / onFrame) for webxr. */
  detectOnce({ id = 0, sizeMm = 150, maxW = 960 } = {}) {
    const f = this.session.grabFrame(maxW), D = this._det; if (!f || !D) return null;
    let m; try { m = D.detect({ width: f.width, height: f.height, data: f.data }); } catch { return null; }
    const k = m.find((q) => q.id === id); if (!k) return null;
    const c = refineCorners(D.grey.data, f.width, f.height, k.corners); const side = Math.min(...c.map((p, i) => Math.hypot(p.x - c[(i + 1) % 4].x, p.y - c[(i + 1) % 4].y))); if (side < 14) return { tooFar: true };
    const s = solveMarker(c, f, sizeMm / 1000); if (!s || s.err > Math.max(2.5, side * 0.03)) return null;
    return { ...s, side, cam: f.cam, corners: c, frame: { w: f.width, h: f.height } };
  }
  /**
   * Continuous search. onProgress({seen,count,need,hint}); resolves with the result once `need` consistent sightings are in.
   * opts: id, sizeMm (black side), need=12, timeoutMs=45000, centerHeight (m, only for a marker on a wall: height of its centre)
   */
  async startMarker(opts = {}) {
    const S = this.session; if (!this.markerAvailable) throw Object.assign(new Error('Este modo não dá acesso à imagem da câmera. Use a calibração por dois pontos.'), { code: 'unsupported' });
    this.stopMarker(); let cancelled = false; this._stopM = () => { cancelled = true; }; this._det = await loadDetector();
    if (cancelled || S._stopped) throw Object.assign(new Error('cancelado'), { code: 'cancelled' });
    const { need = 12, timeoutMs = 45000, onProgress = () => {} } = opts; let list = [], last = 0, prevQ = null; const t0 = performance.now();
    return new Promise((ok, no) => {
      const done = (f, v) => { off(); this._stopM = null; f(v); };
      const off = S.addTicker((dt) => {
        const now = performance.now(), q = S.camera.quaternion; const w = prevQ ? prevQ.angleTo(q) / Math.max(dt, 1e-3) : 0; prevQ = (prevQ || new THREE.Quaternion()).copy(q);
        if (now - t0 > timeoutMs) return done(no, Object.assign(new Error('Marcador não encontrado. Aproxime o celular, melhore a luz ou use os dois pontos.'), { code: 'timeout' }));
        if (now - last < 110) return; last = now; if (w > 0.7) return onProgress({ seen: false, count: list.length, need, hint: 'Mova mais devagar' });
        const d = this.detectOnce(opts); if (!d || d.tooFar) return onProgress({ seen: !!d, count: list.length, need, hint: d ? 'Aproxime do marcador' : 'Procure o marcador' });
        const c = new THREE.Vector3().setFromMatrixPosition(d.cam); list.push({ ...d, raw: c.clone().divideScalar(S.trackingScale), p: c.add(d.t) }); if (list.length > 60) list.shift();
        const r = this._consensus(list, need, opts); onProgress({ seen: true, count: Math.min(list.length, need), need, distance: d.t.length() }); if (r) done(ok, r);
      });
      this._stopM = () => done(no, Object.assign(new Error('cancelado'), { code: 'cancelled' }));
    });
  }
  stopMarker() { this._stopM?.(); this._track?.(); this._track = null; }
  _consensus(all, need, opts) {
    const nF = all.filter((d) => d.type === 'floor').length, type = nF * 2 >= all.length ? 'floor' : 'wall'; let L = all.filter((d) => d.type === type); if (L.length < need) return null;
    const S = this.session; let scaleChecked = false;
    if (S.kind === 'slam') { // raw*s + t = const  ->  metric scale when the phone has moved enough
      const n = L.length, mr = new THREE.Vector3(), mt = new THREE.Vector3(); for (const d of L) { mr.add(d.raw); mt.add(d.t); } mr.divideScalar(n); mt.divideScalar(n); let a = 0, b = 0;
      for (const d of L) { const u = d.raw.clone().sub(mr), v = d.t.clone().sub(mt); a += u.dot(u); b -= u.dot(v); }
      const s = b / a; if (Math.sqrt(a / n) * s > 0.12 && s > 0.25 && s < 4) { scaleChecked = true; if (S.setTrackingScale(s)) for (const d of L) d.p.copy(d.raw).multiplyScalar(s).add(d.t); }
    }
    const p = new THREE.Vector3(median(L.map((d) => d.p.x)), median(L.map((d) => d.p.y)), median(L.map((d) => d.p.z))), y0 = L[L.length - 1].yaw, yaw = y0 + median(L.map((d) => angDiff(d.yaw, y0)));
    const dp = L.map((d) => d.p.distanceTo(p)), dy = L.map((d) => Math.abs(angDiff(d.yaw, yaw))), gp = Math.max(0.01, 2.5 * 1.48 * median(dp)), gy = Math.max(0.006, 2.5 * 1.48 * median(dy));
    const I = L.filter((d, i) => dp[i] <= gp && dy[i] <= gy); if (I.length < Math.max(need * 0.6, 4)) return null;
    const P = new THREE.Vector3(); let Y = 0; for (const d of I) { P.add(d.p); Y += angDiff(d.yaw, yaw); } P.divideScalar(I.length); Y = yaw + Y / I.length;
    const spread = Math.sqrt(I.reduce((a, d) => a + d.p.distanceToSquared(P), 0) / I.length); if (spread > 0.06) return null; // still inconsistent: keep looking
    this.markerWorld = { p: P.clone(), yaw: Y, type, id: opts.id ?? 0, sizeMm: opts.sizeMm ?? 150 };
    const o = P.clone(); if (type === 'wall') o.y = opts.centerHeight ? P.y - opts.centerHeight : S.floorY;
    const matrix = poseMatrix(o, Y); S.setArena(matrix);
    return (this.result = { method: 'marker', type, matrix, spread, samples: I.length, rejected: L.length - I.length, reprojPx: median(I.map((d) => d.err)), scaleChecked, trackingScale: S.trackingScale, quality: spread < 0.02 ? 'boa' : 'regular' });
  }
  /** Keep correcting a tier without 6DoF whenever the calibrated marker is in view. Returns a stop function. */
  trackMarker(onSeen) {
    this._track?.(); const S = this.session, M = this.markerWorld; if (!M || S.caps.sixDof) return () => {}; let last = 0;
    return (this._track = S.addTicker(() => {
      const now = performance.now(); if (now - last < 200) return; last = now; const d = this.detectOnce(M); if (!d || d.tooFar || d.type !== M.type) return;
      const dy = angDiff(M.yaw, d.yaw), Y = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, dy), pos = M.p.clone().sub(d.t.clone().applyQuaternion(Y));
      const q = new THREE.Quaternion().setFromRotationMatrix(d.cam).premultiply(Y); S.correctPose(new THREE.Matrix4().compose(pos, q, new THREE.Vector3(1, 1, 1))); onSeen?.({ distance: d.t.length() });
    }));
  }
}
