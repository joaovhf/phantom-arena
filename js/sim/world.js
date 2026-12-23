// Static world: oriented boxes, raycasts, navigation grid, A*, cover sampling. No DOM, no three.
// yaw follows three.js rotation.y: local x axis = (cos, -sin), local z axis = (sin, cos) in (x,z).
export const NAV_RADIUS = 0.25;   // clearance used for planning
export const BODY_RADIUS = 0.24;  // hard collision radius
const HEADROOM = 1.7;             // solids whose underside is above this do not block walking

function pointInPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function segDist2(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = px - ax - t * dx, ez = pz - az - t * dz;
  return ex * ex + ez * ez;
}
const num = (v, d) => (Number.isFinite(+v) ? +v : d);

export class World {
  constructor(map) {
    this.map = map = map || { v: 1, name: 'vazio', walls: [], boxes: [], bounds: null };
    this.solids = [];
    this._buildSolids();
    this._buildBounds();
    this._buildNav();
    this._buildCover();
  }

  _add(cx, cy, cz, w, h, d, yaw, kind, id) {
    if (!(w > 0.005 && h > 0.005 && d > 0.005)) return;
    const s = { cx, cy, cz, w, h, d, yaw, kind, id };
    // derived values kept non-enumerable: solids stay plain, serialisable data
    Object.defineProperties(s, {
      c: { value: Math.cos(yaw) }, s: { value: Math.sin(yaw) },
      hw: { value: w / 2 }, hh: { value: h / 2 }, hd: { value: d / 2 },
      br: { value: Math.hypot(w, d) / 2 },
      block: { value: cy - h / 2 < HEADROOM && cy + h / 2 > 0.12 },
    });
    this.solids.push(s);
  }

  _buildSolids() {
    const walls = this.map.walls || [], boxes = this.map.boxes || [];
    const joined = (p, self) => walls.some((o) => o !== self && [o.a, o.b].some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.2));
    walls.forEach((wl, i) => {
      const [ax, az] = wl.a, [bx, bz] = wl.b, L = Math.hypot(bx - ax, bz - az);
      if (!(L > 0.02)) return;
      const ux = (bx - ax) / L, uz = (bz - az) / L, yaw = Math.atan2(-uz, ux);
      const H = num(wl.h, 2.6), T = Math.max(0.04, num(wl.t, 0.12)), id = wl.id ?? 'w' + i;
      const s0 = joined(wl.a, wl) ? -T / 2 : 0, s1 = joined(wl.b, wl) ? L + T / 2 : L; // close outer corner notch
      const seg = (from, to, y0, y1) => {
        const m = (from + to) / 2;
        this._add(ax + ux * m, (y0 + y1) / 2, az + uz * m, to - from, y1 - y0, T, yaw, 'wall', id);
      };
      const doors = (wl.doors || []).map((d) => ({ s: Math.max(0, num(d.s, 0)), e: Math.min(L, num(d.s, 0) + num(d.w, 0.8)), h: Math.min(H, num(d.h, 2.1)) }))
        .filter((d) => d.e - d.s > 0.02).sort((p, q) => p.s - q.s);
      let cur = s0;
      for (const d of doors) {
        const from = Math.max(d.s, cur);
        if (from > cur) seg(cur, from, 0, H);
        if (d.e > from && H - d.h > 0.01) seg(from, d.e, d.h, H);
        cur = Math.max(cur, d.e);
      }
      if (s1 > cur && !(cur >= L)) seg(cur, s1, 0, H);
    });
    boxes.forEach((b, i) => {
      const h = Math.max(0.02, num(b.h, 0.8));
      this._add(+b.x, h / 2, +b.z, num(b.w, 0.5), h, num(b.d, 0.5), num(b.yaw, 0), b.kind || 'movel', b.id ?? 'x' + i);
    });
  }

  _buildBounds() {
    const given = this.map.bounds;
    if (given && given.length >= 3) this.poly = given.map((p) => [+p[0], +p[1]]);
    else {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const s of this.solids) {
        const ex = Math.abs(s.c) * s.hw + Math.abs(s.s) * s.hd, ez = Math.abs(s.s) * s.hw + Math.abs(s.c) * s.hd;
        x0 = Math.min(x0, s.cx - ex); x1 = Math.max(x1, s.cx + ex); z0 = Math.min(z0, s.cz - ez); z1 = Math.max(z1, s.cz + ez);
      }
      x0 = Math.min(x0 - 1.5, -3); x1 = Math.max(x1 + 1.5, 3); z0 = Math.min(z0 - 1.5, -3); z1 = Math.max(z1 + 1.5, 3);
      this.poly = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
    }
    let sg = 0; this.convex = true; this.poly.forEach((p, i, P) => { const q = P[(i + 1) % P.length], r = P[(i + 2) % P.length], c = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]); if (Math.abs(c) > 1e-9) { if (sg && Math.sign(c) !== sg) this.convex = false; sg = Math.sign(c); } });
    const xs = this.poly.map((p) => p[0]), zs = this.poly.map((p) => p[1]);
    this.min = [Math.min(...xs), Math.min(...zs)]; this.max = [Math.max(...xs), Math.max(...zs)];
  }

  // ---- distance queries (2D) -------------------------------------------------
  solidDist(s, x, z) { // signed-ish: negative when inside
    const rx = x - s.cx, rz = z - s.cz;
    const lx = Math.abs(rx * s.c - rz * s.s) - s.hw, lz = Math.abs(rx * s.s + rz * s.c) - s.hd;
    if (lx <= 0 && lz <= 0) return Math.max(lx, lz);
    return Math.hypot(Math.max(lx, 0), Math.max(lz, 0));
  }
  clearance(x, z, cap = 9) { // distance to nearest walking obstacle
    let m = cap;
    for (const s of this.solids) {
      if (!s.block) continue;
      if (Math.hypot(x - s.cx, z - s.cz) - s.br >= m) continue;
      const d = this.solidDist(s, x, z);
      if (d < m) m = d;
    }
    return m;
  }
  edgeDist(x, z) { // distance to playable border, negative outside
    let m = Infinity;
    const P = this.poly;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) m = Math.min(m, segDist2(x, z, P[j][0], P[j][1], P[i][0], P[i][1]));
    m = Math.sqrt(m);
    return pointInPoly(x, z, P) ? m : -m;
  }
  isFree(x, z, r = NAV_RADIUS) { return this.edgeDist(x, z) >= r && this.clearance(x, z, r + 0.01) >= r; }

  // Straight walk from a to b keeping clearance r (exact 2D segment/OBB distance).
  segClear(ax, az, bx, bz, r = NAV_RADIUS) {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, hl = Math.hypot(bx - ax, bz - az) / 2, r2 = r * r;
    for (const s of this.solids) {
      if (!s.block || Math.hypot(mx - s.cx, mz - s.cz) > s.br + hl + r) continue;
      const x0 = (ax - s.cx) * s.c - (az - s.cz) * s.s, z0 = (ax - s.cx) * s.s + (az - s.cz) * s.c;
      const x1 = (bx - s.cx) * s.c - (bz - s.cz) * s.s, z1 = (bx - s.cx) * s.s + (bz - s.cz) * s.c;
      if (this.solidDist(s, ax, az) < r || this.solidDist(s, bx, bz) < r) return false;
      for (let k = 0; k < 4; k++) if (segDist2(k & 1 ? s.hw : -s.hw, k & 2 ? s.hd : -s.hd, x0, z0, x1, z1) < r2) return false;
      // crossing test (2D slab)
      let t0 = 0, t1 = 1; const dx = x1 - x0, dz = z1 - z0; let hit = true;
      if (Math.abs(dx) < 1e-9) { if (Math.abs(x0) > s.hw) hit = false; }
      else { let a = (-s.hw - x0) / dx, b = (s.hw - x0) / dx; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
      if (hit && Math.abs(dz) < 1e-9) { if (Math.abs(z0) > s.hd) hit = false; }
      else if (hit) { let a = (-s.hd - z0) / dz, b = (s.hd - z0) / dz; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
      if (hit && t0 <= t1) return false;
    }
    if (!this.convex) { // concave borders
      const n = Math.max(1, Math.ceil((hl * 2) / 0.2));
      for (let i = 1; i < n; i++) if (this.edgeDist(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n) < r * 0.8) return false;
    }
    return true;
  }

  // Push a circle out of solids and borders. Returns [x,z] or null if it cannot be made valid.
  resolve(x, z, r = BODY_RADIUS) {
    for (let it = 0; it < 6; it++) {
      let moved = false;
      for (const s of this.solids) {
        if (!s.block || Math.hypot(x - s.cx, z - s.cz) > s.br + r) continue;
        const rx = x - s.cx, rz = z - s.cz, lx = rx * s.c - rz * s.s, lz = rx * s.s + rz * s.c;
        const qx = Math.max(-s.hw, Math.min(s.hw, lx)), qz = Math.max(-s.hd, Math.min(s.hd, lz));
        let nx = lx - qx, nz = lz - qz, d = Math.hypot(nx, nz), push;
        if (d >= r) continue;
        if (d > 1e-7) { nx /= d; nz /= d; push = r - d; }
        else { // centre inside the box
          const px = s.hw - Math.abs(lx), pz = s.hd - Math.abs(lz);
          if (px < pz) { nx = lx < 0 ? -1 : 1; nz = 0; push = px + r; } else { nx = 0; nz = lz < 0 ? -1 : 1; push = pz + r; }
        }
        push += 1e-5;
        x += (nx * s.c + nz * s.s) * push; z += (-nx * s.s + nz * s.c) * push; moved = true;
      }
      const e = this.edgeDist(x, z);
      if (e < r) {
        const h = 0.01, gx = this.edgeDist(x + h, z) - this.edgeDist(x - h, z), gz = this.edgeDist(x, z + h) - this.edgeDist(x, z - h), g = Math.hypot(gx, gz);
        if (g < 1e-6) return null;
        x += (gx / g) * (r - e + 1e-5); z += (gz / g) * (r - e + 1e-5); moved = true;
      }
      if (!moved) return [x, z];
    }
    return this.clearance(x, z, r + 0.01) >= r - 1e-3 && this.edgeDist(x, z) >= r - 1e-3 ? [x, z] : null;
  }

  // ---- raycasts (3D) -----------------------------------------------------------
  raycast(o, d, max = 100) {
    const l = Math.hypot(d[0], d[1], d[2]) || 1, dx = d[0] / l, dy = d[1] / l, dz = d[2] / l;
    let best = max, hit = null, axis = 0, sgn = 1;
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i], rx = o[0] - s.cx, rz = o[2] - s.cz;
      const px = rx * s.c - rz * s.s, py = o[1] - s.cy, pz = rx * s.s + rz * s.c;
      const vx = dx * s.c - dz * s.s, vz = dx * s.s + dz * s.c;
      let t0 = -Infinity, t1 = best, ax = 0, sg = 1;
      if (Math.abs(vx) < 1e-10) { if (Math.abs(px) > s.hw) continue; }
      else { const q = vx > 0 ? 1 : -1, a = (-q * s.hw - px) / vx, b = (q * s.hw - px) / vx; if (a > t0) { t0 = a; ax = 0; sg = -q; } if (b < t1) t1 = b; if (t0 > t1) continue; }
      if (Math.abs(dy) < 1e-10) { if (Math.abs(py) > s.hh) continue; }
      else { const q = dy > 0 ? 1 : -1, a = (-q * s.hh - py) / dy, b = (q * s.hh - py) / dy; if (a > t0) { t0 = a; ax = 1; sg = -q; } if (b < t1) t1 = b; if (t0 > t1) continue; }
      if (Math.abs(vz) < 1e-10) { if (Math.abs(pz) > s.hd) continue; }
      else { const q = vz > 0 ? 1 : -1, a = (-q * s.hd - pz) / vz, b = (q * s.hd - pz) / vz; if (a > t0) { t0 = a; ax = 2; sg = -q; } if (b < t1) t1 = b; if (t0 > t1) continue; }
      if (t1 < 0) continue;
      if (t0 < 0) t0 = 0; // starting inside a solid counts as an immediate hit
      if (t0 < best) { best = t0; hit = s; axis = ax; sgn = sg; }
    }
    if (dy < -1e-10) {
      const t = -o[1] / dy;
      if (t >= 0 && t < best) return { t, p: [o[0] + dx * t, 0, o[2] + dz * t], n: [0, 1, 0], id: 'floor', kind: 'floor' };
    }
    if (!hit) return null;
    const n = axis === 1 ? [0, sgn, 0] : axis === 0 ? [hit.c * sgn, 0, -hit.s * sgn] : [hit.s * sgn, 0, hit.c * sgn];
    return { t: best, p: [o[0] + dx * best, o[1] + dy * best, o[2] + dz * best], n, id: hit.id, kind: hit.kind };
  }
  los(a, b) { return this._los(a[0], a[1], a[2], b[0], b[1], b[2]); }
  _los(ox, oy, oz, bx, by, bz) { // allocation free segment test
    const dx = bx - ox, dy = by - oy, dz = bz - oz, mx = (ox + bx) / 2, mz = (oz + bz) / 2, hl = Math.hypot(dx, dz) / 2;
    for (let i = 0; i < this.solids.length; i++) {
      const s = this.solids[i];
      const ex = mx - s.cx, ez = mz - s.cz, rr = s.br + hl;
      if (ex * ex + ez * ez > rr * rr) continue;
      const rx = ox - s.cx, rz = oz - s.cz, px = rx * s.c - rz * s.s, py = oy - s.cy, pz = rx * s.s + rz * s.c;
      const vx = dx * s.c - dz * s.s, vz = dx * s.s + dz * s.c;
      let t0 = 0, t1 = 1, a, b;
      if (Math.abs(vx) < 1e-10) { if (Math.abs(px) > s.hw) continue; }
      else { a = (-s.hw - px) / vx; b = (s.hw - px) / vx; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue; }
      if (Math.abs(dy) < 1e-10) { if (Math.abs(py) > s.hh) continue; }
      else { a = (-s.hh - py) / dy; b = (s.hh - py) / dy; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue; }
      if (Math.abs(vz) < 1e-10) { if (Math.abs(pz) > s.hd) continue; }
      else { a = (-s.hd - pz) / vz; b = (s.hd - pz) / vz; if (a > b) { const q = a; a = b; b = q; } if (a > t0) t0 = a; if (b < t1) t1 = b; if (t0 > t1) continue; }
      return false;
    }
    return true;
  }

  // ---- navigation ---------------------------------------------------------------
  _buildNav() {
    const W = this.max[0] - this.min[0], D = this.max[1] - this.min[1];
    let c = Math.max(W, D) < 11 ? 0.1 : 0.12;
    if (W * D / (c * c) > 60000) c = Math.sqrt((W * D) / 60000);
    this.cell = c; this.nx = Math.ceil(W / c); this.nz = Math.ceil(D / c);
    const N = this.nx * this.nz, dist = (this.dist = new Float32Array(N));
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const x = this.min[0] + (i + 0.5) * c, z = this.min[1] + (j + 0.5) * c;
      const e = this.edgeDist(x, z);
      dist[j * this.nx + i] = e <= 0 ? -1 : Math.min(e, this.clearance(x, z, 1.2));
    }
    this._g = new Float32Array(N); this._from = new Int32Array(N); this._stamp = new Int32Array(N); this._closed = new Int32Array(N); this._as = new Int32Array(N); this._ac = new Float32Array(N); this._gen = 0;
    // connected components for the standard radius
    const comp = (this.comp = new Int32Array(N)); this.compSize = [0];
    const st = [];
    for (let k = 0; k < N; k++) {
      if (comp[k] || dist[k] < NAV_RADIUS) continue;
      const id = this.compSize.length; let n = 0; comp[k] = id; st.push(k);
      while (st.length) {
        const q = st.pop(), qi = q % this.nx, qj = (q / this.nx) | 0; n++;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const i = qi + di, j = qj + dj; if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
          const m = j * this.nx + i; if (!comp[m] && dist[m] >= NAV_RADIUS) { comp[m] = id; st.push(m); }
        }
      }
      this.compSize.push(n);
    }
    let bi = 0; for (let i = 1; i < this.compSize.length; i++) if (this.compSize[i] > (this.compSize[bi] || 0)) bi = i;
    this.mainComp = bi;
  }
  cellArea(comp) { return (this.compSize[comp] || 0) * this.cell * this.cell; }
  _cx(k) { return this.min[0] + ((k % this.nx) + 0.5) * this.cell; }
  _cz(k) { return this.min[1] + (((k / this.nx) | 0) + 0.5) * this.cell; }
  nearestCell(x, z, r = NAV_RADIUS, maxD = 1.2, comp = 0) {
    const ci = Math.floor((x - this.min[0]) / this.cell), cj = Math.floor((z - this.min[1]) / this.cell), R = Math.ceil(maxD / this.cell);
    let best = -1, bd = Infinity;
    for (let ring = 0; ring <= R; ring++) {
      if (best >= 0 && (ring - 1) * this.cell > Math.sqrt(bd)) break;
      for (let dj = -ring; dj <= ring; dj++) for (let di = -ring; di <= ring; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== ring) continue;
        const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue;
        const k = j * this.nx + i; if (this.dist[k] < r || (comp && this.comp[k] !== comp)) continue;
        const d = (this._cx(k) - x) ** 2 + (this._cz(k) - z) ** 2; if (d < bd) { bd = d; best = k; }
      }
    }
    return best;
  }
  compAt(x, z, maxD = 0.8) { const k = this.nearestCell(x, z, NAV_RADIUS, maxD); return k < 0 ? 0 : this.comp[k]; }

  // opts.avoid: [{x,z,r,cost}] raises traversal cost around points (used for flanking / crowding)
  findPath(from, to, r = NAV_RADIUS, opts = null) {
    const s = this.nearestCell(from[0], from[1], r, 0.8);
    if (s < 0) return null;
    const g = this.nearestCell(to[0], to[1], r, 0.8, r === NAV_RADIUS ? this.comp[s] : 0);
    if (g < 0) return null;
    const nx = this.nx, nz = this.nz, dist = this.dist, G = this._g, F = this._from, S = this._stamp, C = this._closed, gen = ++this._gen, AS = this._as, AC = this._ac;
    const gi = g % nx, gj = (g / nx) | 0, avoid = opts && opts.avoid && opts.avoid.length ? opts.avoid : null;
    const hw = avoid ? 1.6 : 1.1; // slightly greedy search keeps worst-case cost low on phones
    const hf = (k) => { const a = Math.abs((k % nx) - gi), b = Math.abs(((k / nx) | 0) - gj); return hw * (a > b ? a + 0.41421 * b : b + 0.41421 * a); };
    const heapK = [s], heapF = [hf(s)];
    const push = (k, f) => { let i = heapK.length; heapK.push(k); heapF.push(f); while (i > 0) { const p = (i - 1) >> 1; if (heapF[p] <= f) break; heapK[i] = heapK[p]; heapF[i] = heapF[p]; i = p; } heapK[i] = k; heapF[i] = f; };
    const pop = () => { const top = heapK[0], k = heapK.pop(), f = heapF.pop(), n = heapK.length; if (n) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && heapF[c + 1] < heapF[c]) c++; if (heapF[c] >= f) break; heapK[i] = heapK[c]; heapF[i] = heapF[c]; i = c; } heapK[i] = k; heapF[i] = f; } return top; };
    G[s] = 0; F[s] = -1; S[s] = gen; let found = false;
    while (heapK.length) {
      const k = pop(); if (C[k] === gen) continue; C[k] = gen;
      if (k === g) { found = true; break; }
      const ki = k % nx, kj = (k / nx) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ki + di, j = kj + dj; if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const m = j * nx + i, dm = dist[m]; if (dm < r || C[m] === gen) continue;
        let cost = 1; if (dm < 0.5) cost += (0.5 - dm) * 2.4; // prefer the middle of passages
        if (avoid) { if (AS[m] !== gen) { AS[m] = gen; let e = 0; const x = this._cx(m), z = this._cz(m); for (const a of avoid) { const q = (x - a.x) ** 2 + (z - a.z) ** 2; if (q < a.r * a.r) e += a.cost; } AC[m] = e; } cost += AC[m]; }
        const ng = G[k] + cost * (di && dj ? 1.41421 : 1);
        if (S[m] !== gen || ng < G[m]) { S[m] = gen; G[m] = ng; F[m] = k; push(m, ng + hf(m)); }
      }
    }
    if (!found) return null;
    const raw = []; for (let k = g; k >= 0; k = F[k]) raw.push([this._cx(k), this._cz(k)]);
    raw.reverse();
    if (this.isFree(to[0], to[1], r)) raw.push([to[0], to[1]]);
    // string pulling with clearance; with avoidance limit shortcuts so the detour is kept
    const out = []; let a = this.isFree(from[0], from[1], r - 0.011) ? [from[0], from[1]] : raw[0], i = 0;
    out.push(a);
    const maxSkip = avoid ? 8 : 1e9;
    while (i < raw.length - 1) {
      let j = i + 1;
      for (let k = i + 2, miss = 0; k < raw.length && k - i <= maxSkip; k++) { if (this.segClear(a[0], a[1], raw[k][0], raw[k][1], r - 0.004)) { j = k; miss = 0; } else if (++miss > 6) break; }
      a = raw[j]; out.push(a); i = j;
    }
    return out;
  }
  pathLength(p) { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }

  // opts: {r, comp, tries, test(x,z)->bool, near:[x,z,rad]}
  randomFree(rng = Math.random, opts = {}) {
    const r = opts.r ?? NAV_RADIUS, comp = opts.comp ?? this.mainComp, tries = opts.tries ?? 400;
    for (let i = 0; i < tries; i++) {
      let x, z;
      if (opts.near) { const a = rng() * 6.2832, q = Math.sqrt(rng()) * opts.near[2]; x = opts.near[0] + Math.cos(a) * q; z = opts.near[1] + Math.sin(a) * q; }
      else { x = this.min[0] + rng() * (this.max[0] - this.min[0]); z = this.min[1] + rng() * (this.max[1] - this.min[1]); }
      if (!this.isFree(x, z, r)) continue;
      if (comp && this.compAt(x, z, 0.3) !== comp) continue;
      if (opts.test && !opts.test(x, z)) continue;
      return [x, z];
    }
    return null;
  }

  // ---- cover map & sweep points --------------------------------------------------
  _buildCover() {
    const taken = (list, x, z, g) => list.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < g * g);
    this.coverSpots = []; this.sweep = [];
    const area = this.cellArea(this.mainComp), gap = Math.max(0.32, Math.sqrt(area) * 0.045), sg = Math.max(0.9, Math.sqrt(area / 60));
    for (let k = 0; k < this.dist.length; k++) {
      const d = this.dist[k]; if (!this.comp[k]) continue;
      const x = this._cx(k), z = this._cz(k);
      if (d <= 0.36 && this.clearance(x, z, 0.4) < 0.37 && !taken(this.coverSpots, x, z, gap)) this.coverSpots.push({ x, z, comp: this.comp[k] });
      if (d >= 0.3 && !taken(this.sweep, x, z, sg)) this.sweep.push({ x, z, comp: this.comp[k] });
    }
  }
  // Protection of a body at (x,z) from an eye point: 0 exposed, 0.5 crouched with only head/shoulders showing (ordinary
  // 0.7-1 m furniture), 1 fully hidden when crouched, 2 fully hidden standing.
  protection(x, z, ex, ey, ez) {
    let dx = ex - x, dz = ez - z; const l = Math.hypot(dx, dz) || 1, px = (-dz / l) * 0.2, pz = (dx / l) * 0.2;
    const v = (h, o) => this._los(ex, ey, ez, x + px * o, h, z + pz * o);
    if (v(0.6, 0) || v(0.3, 1) || v(0.3, -1)) return 0;
    if (v(1.2, 0) || v(0.95, 1) || v(0.95, -1)) return 0.5;
    return v(1.35, 1) || v(1.35, -1) || v(1.75, 0) ? 1 : 2;
  }
}
