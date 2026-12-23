// Assisted room mapping: aim the reticle at the foot of walls / furniture and tap. All coordinates are arena space.
import * as THREE from 'three';
import { solidsFromMap } from './occlusion.js';

export const KINDS = { mesa: { h: 0.75, name: 'Mesa' }, sofa: { h: 0.8, name: 'Sofá' }, armario: { h: 1.9, name: 'Armário' }, movel: { h: 1.0, name: 'Móvel' }, coluna: { h: null, name: 'Coluna' } };
const SNAP = 0.2, ORTHO = 13 * Math.PI / 180;
const r3 = (v) => Math.round(v * 1000) / 1000, dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const empty = () => ({ walls: [], boxes: [], bounds: null, chain: [], door: null, box: [] });

/** Nearest point on a wall: {s along, d distance, L} */
export function projectOnWall(w, p) { const ux = w.b[0] - w.a[0], uz = w.b[1] - w.a[1], L = Math.hypot(ux, uz), s = ((p[0] - w.a[0]) * ux + (p[1] - w.a[1]) * uz) / L, d = Math.abs(-(p[0] - w.a[0]) * uz + (p[1] - w.a[1]) * ux) / L; return { s, d: s < 0 ? dist(p, w.a) : s > L ? dist(p, w.b) : d, L }; }

export class RoomMapper {
  constructor(session, { wallHeight = 2.6, thickness = 0.12 } = {}) {
    this.session = session; this.wallHeight = wallHeight; this.thickness = thickness; this.s = empty(); this._hist = []; this._id = 0; this.name = 'Meu ambiente';
    this.preview = new THREE.Group(); this.preview.name = 'mapper-preview'; session.arenaRoot.add(this.preview);
    this.meshes = new THREE.Group(); this.preview.add(this.meshes);
    this.mFill = new THREE.MeshBasicMaterial({ color: 0x9c9a86, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }); this.mEdge = new THREE.LineBasicMaterial({ color: 0xd9d0ae, transparent: true, opacity: 0.9 }); this.mPt = new THREE.MeshBasicMaterial({ color: 0xc98a3a });
    this.ghost = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xc98a3a, depthTest: false })); this.ghost.frustumCulled = false; this.ghost.visible = false; this.ghost.renderOrder = 940; this.preview.add(this.ghost);
    this._off = session.addTicker(() => this._ghost());
  }
  dispose() { this._off(); this._wipe(); this.preview.removeFromParent(); for (const m of [this.mFill, this.mEdge, this.mPt, this.ghost.material]) m.dispose(); this.ghost.geometry.dispose(); }
  /** Reticle floor point in arena coordinates [x,z] or null */
  aim() { const h = this.session.floorHit(); if (!h) return null; const p = this.session.toArena(h.p); return [p.x, p.z]; }
  _get(p) { return p ? (Array.isArray(p) ? [...p] : [p.x, p.z]) : this.aim(); }
  _save() { this._hist.push(JSON.stringify(this.s)); if (this._hist.length > 80) this._hist.shift(); }
  _nid(k) { return k + ++this._id; }
  static fail(m) { return { ok: false, error: m }; }

  // ---- walls ----
  _corners() { const c = this.s.walls.flatMap((w) => [w.a, w.b]); return this.s.chain.length ? [...c, ...this.s.chain] : c; }
  _refAngle() { const c = this.s.chain, n = c.length; if (n > 1) return Math.atan2(c[n - 1][1] - c[n - 2][1], c[n - 1][0] - c[n - 2][0]); const w = this.s.walls[0]; return w ? Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]) : null; }
  snap(p) {
    const last = this.s.chain.at(-1); let best = null, bd = SNAP;
    for (const c of this._corners()) { const d = dist(c, p); if (d < bd && c !== last) { bd = d; best = c; } }
    if (best) return { p: [...best], how: 'canto' };
    if (last) {
      const ref = this._refAngle(), L = dist(last, p);
      if (ref !== null && L > 0.05) { const a = Math.atan2(p[1] - last[1], p[0] - last[0]), k = Math.round((a - ref) / (Math.PI / 2)) * (Math.PI / 2) + ref, d = Math.atan2(Math.sin(a - k), Math.cos(a - k)); if (Math.abs(d) < ORTHO) { const l = L * Math.cos(d); return { p: [last[0] + Math.cos(k) * l, last[1] + Math.sin(k) * l], how: 'esquadro' }; } }
      return { p, how: null };
    }
    for (const w of this.s.walls) { const q = projectOnWall(w, p); if (q.d < SNAP && q.s > 0 && q.s < q.L) return { p: [w.a[0] + (w.b[0] - w.a[0]) * q.s / q.L, w.a[1] + (w.b[1] - w.a[1]) * q.s / q.L], how: 'parede' }; } // T junction
    return { p, how: null };
  }
  /** Tap at the foot of consecutive corners; each tap after the first adds a wall. */
  addWallPoint(at) {
    const raw = this._get(at); if (!raw) return RoomMapper.fail('Aponte a mira para o encontro da parede com o chão.');
    const { p, how } = this.snap(raw), c = this.s.chain, last = c.at(-1); if (last && dist(last, p) < 0.15) return RoomMapper.fail('Ponto muito perto do anterior.');
    this._save(); let wall = null;
    if (last) { wall = { id: this._nid('w'), a: last.map(r3), b: p.map(r3), h: this.wallHeight, t: this.thickness, doors: [] }; this.s.walls.push(wall); }
    const closed = c.length >= 3 && dist(p, c[0]) < 0.01; if (closed) this.s.chain = []; else c.push(p);
    this._draw(); return { ok: true, wall, snapped: how, closed, length: wall ? dist(last, p) : 0 };
  }
  endChain() { if (this.s.chain.length) { this._save(); this.s.chain = []; this._draw(); } }
  closeLoop() { return this.s.chain.length >= 3 ? this.addWallPoint(this.s.chain[0]) : RoomMapper.fail('São necessários pelo menos três cantos para fechar.'); }

  // ---- doors: tap both jambs ----
  addDoor(at, { h = 2.1 } = {}) {
    const p = this._get(at); if (!p) return RoomMapper.fail('Aponte a mira para o pé do batente.');
    let best = null; for (const w of this.s.walls) { if (this.s.door && w.id !== this.s.door.id) continue; const q = projectOnWall(w, p); if (q.d < 0.5 && (!best || q.d < best.q.d)) best = { w, q }; }
    if (!best) return RoomMapper.fail(this.s.door ? 'O segundo batente precisa estar na mesma parede.' : 'Nenhuma parede mapeada perto deste ponto.');
    const s = Math.max(0, Math.min(best.q.L, best.q.s));
    if (!this.s.door) { this._save(); this.s.door = { id: best.w.id, s }; this._draw(); return { ok: true, pending: true }; }
    const a = Math.min(s, this.s.door.s), b = Math.max(s, this.s.door.s); if (b - a < 0.4) return RoomMapper.fail('Abertura muito estreita (mínimo 0,40 m).');
    if (best.w.doors.some((d) => a < d.s + d.w && b > d.s)) return RoomMapper.fail('Já existe uma porta neste trecho.');
    this._save(); const door = { s: r3(a), w: r3(b - a), h: Math.min(h, best.w.h) }; best.w.doors.push(door); best.w.doors.sort((x, y) => x.s - y.s); this.s.door = null; this._draw(); return { ok: true, door, wall: best.w };
  }
  // ---- furniture: corner, corner along the edge, depth ----
  addBox(at, { kind = 'movel', h } = {}) {
    const p = this._get(at); if (!p) return RoomMapper.fail('Aponte a mira para o chão junto ao móvel.');
    const b = this.s.box; if (b.length === 1 && dist(b[0], p) < 0.15) return RoomMapper.fail('Marque o outro canto da mesma lateral.');
    if (b.length < 2) { this._save(); b.push(p); this._draw(); return { ok: true, pending: 3 - b.length }; }
    const ux = b[1][0] - b[0][0], uz = b[1][1] - b[0][1], w = Math.hypot(ux, uz), nx = -uz / w, nz = ux / w, dep = (p[0] - b[0][0]) * nx + (p[1] - b[0][1]) * nz; if (Math.abs(dep) < 0.1) return RoomMapper.fail('Marque a profundidade do móvel (lado oposto).');
    this._save(); const box = { id: this._nid('b'), x: r3((b[0][0] + b[1][0]) / 2 + nx * dep / 2), z: r3((b[0][1] + b[1][1]) / 2 + nz * dep / 2), yaw: r3(Math.atan2(-uz, ux)), w: r3(w), d: r3(Math.abs(dep)), h: h ?? KINDS[kind]?.h ?? this.wallHeight, kind };
    this.s.boxes.push(box); this.s.box = []; this._draw(); return { ok: true, box };
  }
  addColumn(at, { size = 0.35, h = this.wallHeight } = {}) {
    const p = this._get(at); if (!p) return RoomMapper.fail('Aponte a mira para a base da coluna.');
    this._save(); const f = Array.isArray(at) ? [0, 0] : this._away(p), a = this._refAngle(); // the tap is on the near face: the axis is half a side further
    const box = { id: this._nid('c'), x: r3(p[0] + f[0] * size / 2), z: r3(p[1] + f[1] * size / 2), yaw: a === null ? 0 : r3(-a), w: size, d: size, h, kind: 'coluna' }; this.s.boxes.push(box); this._draw(); return { ok: true, box };
  }
  _away(p) { const c = this.session.playerPose().p, x = p[0] - c[0], z = p[1] - c[2], l = Math.hypot(x, z) || 1; return [x / l, z / l]; }
  setBoxHeight(id, h) { const b = this.s.boxes.find((q) => q.id === id); if (b) { this._save(); b.h = r3(h); this._draw(); } }
  remove(id) { this._save(); this.s.walls = this.s.walls.filter((w) => w.id !== id); this.s.boxes = this.s.boxes.filter((b) => b.id !== id); this._draw(); }

  // ---- WebXR planes ----
  /** Adds walls / tables from detected planes; skips what is already mapped. @returns {walls,boxes} counts */
  addAutoPlanes(planes = this.session.detectedPlanes()) {
    const before = JSON.stringify(this.s), nw = this.s.walls.length, nb = this.s.boxes.length, doors = [];
    for (const pl of planes) {
      const P = pl.polygon; if (P.length < 3) continue; const ys = P.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys), pts = P.map((p) => [p[0], p[2]]);
      if (pl.orientation === 'vertical') {
        let a = pts[0], b = pts[1], m = 0; for (const p of pts) for (const q of pts) if (dist(p, q) > m) { m = dist(p, q); a = p; b = q; }
        if (/door/.test(pl.label)) { doors.push([a, b, y1]); continue; }
        if (m < 0.6 || y1 - y0 < 0.4 || y0 > 1.2 || /window|art|screen|shelf/.test(pl.label)) continue;
        const cx = pts.reduce((q, p) => q + p[0], 0) / pts.length, cz = pts.reduce((q, p) => q + p[1], 0) / pts.length, ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const dup = this.s.walls.some((w) => { const wa = Math.atan2(w.b[1] - w.a[1], w.b[0] - w.a[0]); return Math.abs(Math.sin(wa - ang)) < 0.2 && projectOnWall(w, [cx, cz]).d < 0.25; }); if (dup) continue;
        this.s.walls.push({ id: this._nid('w'), a: a.map(r3), b: b.map(r3), h: Math.max(this.wallHeight, r3(y1)), t: this.thickness, doors: [] });
      } else if (y0 > 0.25 && y1 < 1.5 && !/ceiling|floor/.test(pl.label)) {
        const o = minRect(pts); if (!o || o.w < 0.3 || o.d < 0.25 || o.w * o.d > 8) continue; if (this.s.boxes.some((b) => Math.hypot(b.x - o.x, b.z - o.z) < Math.max(b.w, b.d) / 2)) continue;
        this.s.boxes.push({ id: this._nid('b'), ...o, h: r3((y0 + y1) / 2), kind: /couch|sofa/.test(pl.label) ? 'sofa' : 'mesa' });
      }
    }
    // close gaps between near-perpendicular walls
    for (const w of this.s.walls.slice(nw)) for (const v of this.s.walls) { if (v === w) continue; const x = lineX(w, v); if (!x) continue; for (const [o, k] of [[w, 'a'], [w, 'b']]) { if (dist(o[k], x) < 0.5 && projectOnWall(v, x).d < 0.5) { o[k] = x.map(r3); const e = dist(v.a, x) < 0.5 ? 'a' : dist(v.b, x) < 0.5 ? 'b' : null; if (e && !v.doors.length) v[e] = x.map(r3); } } }
    for (const [a, b, h] of doors) for (const w of this.s.walls) { const p = projectOnWall(w, a), q = projectOnWall(w, b); if (p.d < 0.3 && q.d < 0.3) { const s = Math.max(0, Math.min(p.s, q.s)), e = Math.min(p.L, Math.max(p.s, q.s)); if (e - s > 0.4 && !w.doors.some((d) => s < d.s + d.w && e > d.s)) w.doors.push({ s: r3(s), w: r3(e - s), h: r3(Math.min(h, w.h)) }); break; } }
    if (JSON.stringify(this.s) !== before) { this._hist.push(before); this._draw(); }
    return { walls: this.s.walls.length - nw, boxes: this.s.boxes.length - nb };
  }

  // ---- state ----
  undo() { const h = this._hist.pop(); if (!h) return false; this.s = JSON.parse(h); this._draw(); return true; }
  clear() { this._save(); this.s = empty(); this._draw(); }
  get pending() { return this.s.door ? 'door' : this.s.box.length ? 'box' : this.s.chain.length ? 'wall' : null; }
  toMap() { return { v: 1, name: this.name, walls: JSON.parse(JSON.stringify(this.s.walls)), boxes: JSON.parse(JSON.stringify(this.s.boxes)), bounds: this.s.bounds }; }
  fromMap(m) {
    this._save(); this.name = m.name || this.name; this.s = { ...empty(), walls: JSON.parse(JSON.stringify(m.walls || [])), boxes: JSON.parse(JSON.stringify(m.boxes || [])), bounds: m.bounds || null };
    for (const w of this.s.walls) { w.doors ||= []; w.id ||= this._nid('w'); } for (const b of this.s.boxes) b.id ||= this._nid('b');
    this._id = Math.max(this._id, ...[...this.s.walls, ...this.s.boxes].map((o) => +(/\d+$/.exec(o.id)?.[0] || 0))); this._draw();
  }

  // ---- preview ----
  _wipe() { for (const c of [...this.meshes.children]) { c.geometry.dispose(); this.meshes.remove(c); } }
  _draw() {
    this._wipe(); if (this.s.walls.length || this.s.boxes.length) for (const s of solidsFromMap(this.toMap())) { const g = new THREE.BoxGeometry(s.w, s.h, s.d), m = new THREE.Mesh(g, this.mFill), l = new THREE.LineSegments(new THREE.EdgesGeometry(g), this.mEdge); for (const o of [m, l]) { o.position.set(s.cx, s.cy, s.cz); o.rotation.y = s.yaw; this.meshes.add(o); } }
    const dot = (p) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 16), this.mPt); m.position.set(p[0], 0.006, p[1]); this.meshes.add(m); };
    this.s.chain.forEach(dot); this.s.box.forEach(dot); if (this.s.door) { const w = this.s.walls.find((q) => q.id === this.s.door.id); if (w) { const k = this.s.door.s / dist(w.a, w.b); dot([w.a[0] + (w.b[0] - w.a[0]) * k, w.a[1] + (w.b[1] - w.a[1]) * k]); } }
  }
  _ghost() { // line from the last tap to where the next one would land
    const from = this.s.box.at(-1) || this.s.chain.at(-1), p = from && this.preview.visible ? this.aim() : null; this.ghost.visible = !!p; if (!p) { this.ghostLength = 0; return; }
    const q = this.s.box.length ? p : this.snap(p).p, a = this.ghost.geometry.attributes.position; a.setXYZ(0, from[0], 0.01, from[1]); a.setXYZ(1, q[0], 0.01, q[1]); a.needsUpdate = true; this.ghostLength = dist(from, q);
  }
}
function lineX(u, v) { const a = [u.b[0] - u.a[0], u.b[1] - u.a[1]], b = [v.b[0] - v.a[0], v.b[1] - v.a[1]], k = a[0] * b[1] - a[1] * b[0]; if (Math.abs(k) < 0.5 * Math.hypot(...a) * Math.hypot(...b)) return null; const t = ((v.a[0] - u.a[0]) * b[1] - (v.a[1] - u.a[1]) * b[0]) / k; return [u.a[0] + a[0] * t, u.a[1] + a[1] * t]; }
function minRect(pts) {
  let best = null; for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], L = dist(a, b); if (L < 0.02) continue; const ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const p of pts) { const u = p[0] * ux + p[1] * uz, v = -p[0] * uz + p[1] * ux; x0 = Math.min(x0, u); x1 = Math.max(x1, u); z0 = Math.min(z0, v); z1 = Math.max(z1, v); }
    const A = (x1 - x0) * (z1 - z0); if (!best || A < best.A) { const u = (x0 + x1) / 2, v = (z0 + z1) / 2; best = { A, x: r3(u * ux - v * uz), z: r3(u * uz + v * ux), w: r3(x1 - x0), d: r3(z1 - z0), yaw: r3(Math.atan2(-uz, ux)) }; }
  } if (best) delete best.A; return best;
}
