// Visible training room used by the camera-less 'sim' tier. Procedural plaster / concrete / wood, no downloads.
import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function noiseField(n, seed, first = 4) { // tileable fractal value noise 0..1
  const f = new Float32Array(n * n); let amp = 1, sum = 0; const r = rng(seed);
  for (let c = first; c <= n / 2; c *= 2) {
    const g = new Float32Array(c * c).map(() => r());
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = (x / n) * c, v = (y / n) * c, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const i1 = (i + 1) % c, j1 = (j + 1) % c;
      f[y * n + x] += amp * ((g[j * c + i] * (1 - a) + g[j * c + i1] * a) * (1 - b) + (g[j1 * c + i] * (1 - a) + g[j1 * c + i1] * a) * b);
    }
    sum += amp; amp *= 0.6;
  }
  for (let i = 0; i < f.length; i++) f[i] /= sum;
  return f;
}
function tex(n, fn, srgb) {
  const d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const p = fn(x, y), i = (y * n + x) * 4; d[i] = p[0]; d[i + 1] = p[1]; d[i + 2] = p[2]; d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
const normalOf = (f, n, k) => tex(n, (x, y) => {
  const a = f[y * n + ((x + 1) % n)] - f[y * n + ((x + n - 1) % n)], b = f[((y + 1) % n) * n + x] - f[((y + n - 1) % n) * n + x];
  const v = [-a * k, -b * k, 1], l = Math.hypot(...v); return v.map((c) => (c / l * 0.5 + 0.5) * 255);
});

/** Box whose UVs are in metres, so texel density is uniform on every face. */
function metricBox(w, h, d, u0 = 0, v0 = 0) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv, S = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) { const s = S[(i / 4) | 0]; uv.setXY(i, u0 + uv.getX(i) * s[0], v0 + uv.getY(i) * s[1]); }
  return g;
}

export class SimRoom {
  constructor() {
    this.group = new THREE.Group(); this.group.name = 'sim-room';
    const n = 256, a = noiseField(n, 7), b = noiseField(n, 99), c = noiseField(n, 1234), fine = noiseField(n, 77, 32);
    const rep = (t, k) => { t.repeat.set(k, k); return t; };
    const plaster = { map: rep(tex(n, (x, y) => { const v = 196 + (a[y * n + x] - 0.5) * 20 + (c[y * n + x] - 0.5) * 9; return [v, v * 0.985, v * 0.95]; }, true), 0.4), normalMap: rep(normalOf(fine, n, 0.9), 1.6) };
    const concrete = { map: rep(tex(n, (x, y) => { const v = 118 + (a[y * n + x] - 0.5) * 46 + (c[(y * 4 % n) * n + (x * 4 % n)] - 0.5) * 22; return [v, v * 0.985, v * 0.955]; }, true), 0.4), normalMap: rep(normalOf(fine, n, 0.7), 1.2) };
    const wood = { map: rep(tex(n, (x, y) => { const g = Math.sin((x / n) * Math.PI * 24 + b[y * n + x] * 5) * 0.5 + 0.5, v = 0.62 + g * 0.16 + (a[((y >> 3) % n) * n + x] - 0.5) * 0.45; return [134 * v, 100 * v, 70 * v]; }, true), 1), normalMap: rep(normalOf(a, n, 1.5), 1) };
    const fabric = { map: rep(tex(n, (x, y) => { const v = 66 + (a[y * n + x] - 0.5) * 30 + ((x + y) % 4 < 2 ? 6 : 0); return [v * 0.95, v, v * 0.93]; }, true), 2) };
    const M = (o, roughness) => new THREE.MeshStandardMaterial({ ...o, roughness, metalness: 0 });
    this.mats = { wall: M(plaster, 0.94), floor: M(concrete, 0.86), mesa: M(wood, 0.62), armario: M(wood, 0.66), movel: M(wood, 0.7), sofa: M(fabric, 1), coluna: M(concrete, 0.92), skirt: new THREE.MeshStandardMaterial({ color: 0x4a4640, roughness: 0.75 }), ceil: new THREE.MeshStandardMaterial({ color: 0xb9b6ae, roughness: 1, emissive: 0x57544e }), lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f1e6, emissiveIntensity: 1.1 }), dado: M({ ...plaster, color: 0x959986 }, 0.7), slab: M({ ...plaster, color: 0xd8d5cc }, 0.95) };
    this._obj = [];
  }
  _box(w, h, d, x, y, z, yaw, mat) {
    const m = new THREE.Mesh(metricBox(w, h, d, x * Math.cos(yaw || 0) - z * Math.sin(yaw || 0) - w / 2, y - h / 2), mat); m.position.set(x, y, z); m.rotation.y = yaw || 0; m.castShadow = m.receiveShadow = true; this.group.add(m); return m;
  }
  /** @param solids World.solids @param extent [minX,minZ,maxX,maxZ] */
  build(solids, extent) {
    this.clear();
    for (const s of solids) {
      const mat = this.mats[s.kind] || this.mats.movel;
      if (s.kind === 'wall') {
        this._box(s.w, s.h, s.d, s.cx, s.cy, s.cz, s.yaw, mat);
        if (s.cy - s.h / 2 < 0.01) this._box(s.w + 0.004, 0.09, s.d + 0.024, s.cx, 0.045, s.cz, s.yaw, this.mats.skirt), this._box(s.w + 0.002, 1.15, s.d + 0.006, s.cx, 0.575, s.cz, s.yaw, this.mats.dado);
      } else if (s.kind === 'mesa') { // top slab + solid modesty panel: silhouette stays equal to the collision box
        this._box(s.w, 0.045, s.d, s.cx, s.cy + s.h / 2 - 0.0225, s.cz, s.yaw, mat);
        this._box(s.w - 0.05, s.h - 0.045, s.d - 0.05, s.cx, s.cy - 0.0225, s.cz, s.yaw, mat);
      } else this._box(s.w, s.h, s.d, s.cx, s.cy, s.cz, s.yaw, mat);
    }
    const [x0, z0, x1, z1] = extent, W = x1 - x0, D = z1 - z0;
    this._box(W, 0.1, D, (x0 + x1) / 2, -0.05, (z0 + z1) / 2, 0, this.mats.floor).castShadow = false;
    // outer shell so the player never sees the void
    const H = 3.0, t = 0.2, sh = (...a) => { const m = this._box(...a); m.castShadow = false; const [w, , d, x, , z, yaw] = a; this._box(w, 1.15, d + 0.006, x, 0.575, z, yaw, this.mats.dado).castShadow = false; };
    sh(W, H, t, (x0 + x1) / 2, H / 2, z0 - t / 2, 0, this.mats.wall); sh(W, H, t, (x0 + x1) / 2, H / 2, z1 + t / 2, 0, this.mats.wall);
    sh(D, H, t, x0 - t / 2, H / 2, (z0 + z1) / 2, Math.PI / 2, this.mats.wall); sh(D, H, t, x1 + t / 2, H / 2, (z0 + z1) / 2, Math.PI / 2, this.mats.wall);
    this._box(W, 0.1, D, (x0 + x1) / 2, H + 0.05, (z0 + z1) / 2, 0, this.mats.ceil).castShadow = false;
    for (let x = x0 + 1.4; x < x1 - 0.6; x += 2.8) for (let z = z0 + 1.2; z < z1 - 0.6; z += 2.4) this._box(0.24, 0.03, 1.2, x, H - 0.015, z, 0, this.mats.lamp).castShadow = false;
  }
  static generic() { // shown until a map is given
    return { v: 1, walls: [{ id: 'g1', a: [-1.6, -3], b: [3.2, -3], h: 2.7, t: 0.14, doors: [{ s: 1.2, w: 0.95, h: 2.1 }] }, { id: 'g2', a: [-3, -0.6], b: [-3, -4.6], h: 2.7, t: 0.14, doors: [] }],
      boxes: [{ id: 'gb1', x: 1.5, z: -1.7, yaw: 0.1, w: 1.5, d: 0.7, h: 0.75, kind: 'mesa' }, { id: 'gb2', x: -2.2, z: -4.4, yaw: 0, w: 0.9, d: 0.45, h: 1.9, kind: 'armario' }, { id: 'gb3', x: 2.7, z: -5, yaw: 0, w: 0.42, d: 0.42, h: 2.7, kind: 'coluna' }], bounds: null };
  }
  clear() { for (const c of [...this.group.children]) { c.geometry.dispose(); this.group.remove(c); } }
  dispose() { this.clear(); for (const m of Object.values(this.mats)) { m.map?.dispose(); m.normalMap?.dispose(); m.dispose(); } this.group.removeFromParent(); }
}
