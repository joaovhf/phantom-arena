// Identificação acima da cabeça: aliados e inimigos. Sprites 3D ancorados na cabeça.
// Oclusão em duas camadas: teste de profundidade (oclusores mapeados e profundidade real) e linha de visão
// até cabeça, tronco e ombros, com entrada e saída suaves. O teste de profundidade só é usado com profundidade real:
// sem ela, a verga de uma porta cortaria o nome de um inimigo que está à vista. Nunca aparecem através de paredes conhecidas.
import * as THREE from 'three';
const W = 384, H = 116, ALLY = '#a9bd8a', FOE = '#c4452f', INK = '#ece7d8';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/* filtro One-Euro: firme parado, sem atraso perceptível em movimento */
class Euro {
  constructor(min = 1.6, beta = 2.2) { this.min = min; this.beta = beta; }
  a(fc, dt) { const t = 1 / (2 * Math.PI * fc); return 1 / (1 + t / dt); }
  f(v, dt) {
    if (!this.x || Math.hypot(v[0] - this.x[0], v[1] - this.x[1], v[2] - this.x[2]) > 1.5) { this.x = [...v]; this.d = [0, 0, 0]; return this.x; }
    for (let i = 0; i < 3; i++) { const dx = (v[i] - this.x[i]) / dt; this.d[i] += this.a(1, dt) * (dx - this.d[i]); }
    const k = this.a(this.min + this.beta * Math.hypot(...this.d), dt);
    for (let i = 0; i < 3; i++) this.x[i] += k * (v[i] - this.x[i]);
    return this.x;
  }
}
class Marker {
  constructor(root, depth) {
    this.c = document.createElement('canvas'); this.c.width = W; this.c.height = H; this.g = this.c.getContext('2d');
    this.t = new THREE.CanvasTexture(this.c); this.t.colorSpace = THREE.SRGBColorSpace; this.t.generateMipmaps = false; this.t.minFilter = THREE.LinearFilter;
    this.m = new THREE.SpriteMaterial({ map: this.t, transparent: true, opacity: 0, depthTest: depth, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false });
    this.s = new THREE.Sprite(this.m); this.s.center.set(.5, 0); this.s.renderOrder = 20; this.s.visible = false; root.add(this.s);
    this.e = new Euro(); this.o = 0; this.seen = 0; this.hp = 1; this.key = '';
  }
  draw(d) {
    const hp = Math.round(this.hp * 60) / 60, key = [d.name, d.tag, d.dist, hp, d.ally, d.off, d.civ].join('|'); if (key === this.key) return; this.key = key;
    const g = this.g, col = d.civ ? '#b9c6d2' : d.off ? '#8b887c' : d.ally ? ALLY : FOE; g.clearRect(0, 0, W, H);
    const pl = g.createLinearGradient(24, 0, W - 24, 0), k = 'rgba(16,18,12,'; pl.addColorStop(0, k + '0)'); pl.addColorStop(.18, k + '.62)'); pl.addColorStop(.82, k + '.62)'); pl.addColorStop(1, k + '0)'); g.fillStyle = pl; g.fillRect(24, 2, W - 48, 96); // placa discreta: legível em parede clara
    g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = 6; g.textBaseline = 'middle'; g.lineJoin = 'miter';
    g.font = '600 34px "Barlow Condensed", sans-serif';
    let n = d.name; while (g.measureText(n).width > 250 && n.length > 3) n = n.slice(0, -2).trimEnd() + '…';
    const nw = g.measureText(n).width, x = (W - nw - 34) / 2; g.fillStyle = g.strokeStyle = col; g.lineWidth = 5;
    g.beginPath();
    if (d.civ) { g.lineWidth = 4; g.arc(x + 11, 23, 11, 0, 7); g.moveTo(x + 3.5, 30.5); g.lineTo(x + 18.5, 15.5); g.stroke(); } // proibido
    else if (d.ally) { g.moveTo(x, 34); g.lineTo(x + 11, 22); g.lineTo(x + 22, 34); g.moveTo(x, 23); g.lineTo(x + 11, 11); g.lineTo(x + 22, 23); g.stroke(); } // divisa dupla
    else { g.moveTo(x + 11, 9); g.lineTo(x + 23, 22); g.lineTo(x + 11, 35); g.lineTo(x - 1, 22); g.closePath(); g.fill(); } // losango
    g.fillStyle = d.ally || d.civ ? INK : '#f0d9d0'; g.fillText(n, x + 34, 24);
    g.shadowBlur = 0; if (!d.civ) { const bx = 62, bw = W - 124, by = 46;
    g.fillStyle = 'rgba(14,15,11,.72)'; g.fillRect(bx - 2, by - 2, bw + 4, 13); g.fillStyle = col; g.fillRect(bx, by, bw * hp, 9);
    g.fillStyle = 'rgba(14,15,11,.6)'; for (let i = 1; i < 4; i++) g.fillRect(bx + bw * i / 4 - 1, by, 2, 9); }
    g.shadowBlur = 5; g.font = '500 27px "Barlow Condensed", sans-serif'; g.textAlign = 'center'; g.fillStyle = d.civ ? '#b9c6d2' : d.ally ? '#cfe0b8' : '#ffb3a3';
    g.fillText([d.tag, d.dist].filter(Boolean).join('   '), W / 2, d.civ ? 64 : 82); g.textAlign = 'left'; g.shadowBlur = 0;
    g.fillStyle = col; g.beginPath(); g.moveTo(W / 2 - 7, 102); g.lineTo(W / 2 + 7, 102); g.lineTo(W / 2, 111); g.fill();
    this.t.needsUpdate = true;
  }
  dispose() { this.s.removeFromParent(); this.t.dispose(); this.m.dispose(); }
}
const VP = new THREE.Vector3();
export class Markers {
  constructor({ root, world, camera, depth }) { this.depth = !!depth; this.root = root; this.world = world; this.cam = camera; this.map = new Map(); this.n = 0; }
  /** list: [{id,ally,name,tag,hp,head:[x,y,z] topo da cabeça na arena,chest:[..],off}]  eye: posição do jogador na arena */
  update(dt, eye, list) {
    dt = clamp(dt, .001, .1); this.n++;
    const P = this.cam.projectionMatrix.elements, live = new Set();
    list.forEach((d, i) => {
      let m = this.map.get(d.id); if (!m) this.map.set(d.id, m = new Marker(this.root, this.depth)); live.add(d.id);
      const dist = Math.hypot(d.head[0] - eye[0], d.head[1] - eye[1], d.head[2] - eye[2]);
      // visão até a cabeça OU o tronco; refeita a cada 3 quadros por personagem
      if (m.los === undefined || (this.n + i) % 3 === 0) {
        const c = d.chest, k = .2 / (Math.hypot(c[0] - eye[0], c[2] - eye[2]) || 1), sx = (c[2] - eye[2]) * k, sz = (eye[0] - c[0]) * k; // ombros, para quem está meio exposto
        m.los = this.world.los(eye, [d.head[0], d.head[1] - .12, d.head[2]]) || this.world.los(eye, c) || this.world.los(eye, [c[0] + sx, c[1], c[2] + sz]) || this.world.los(eye, [c[0] - sx, c[1], c[2] - sz]);
      }
      m.seen = m.los ? m.seen + dt : 0;
      const target = m.los && m.seen > .08 ? 1 : 0; m.o += clamp(target - m.o, -dt * 7, dt * 6);
      m.hp += (clamp(d.hp, 0, 1) - m.hp) * Math.min(1, dt * 12);
      const p = m.e.f(d.head, dt); m.s.position.set(p[0], p[1] + .1 + Math.min(.12, dist * .012), p[2]);
      m.s.visible = m.o > .02; if (!m.s.visible) return;
      m.m.opacity = m.o * .95; const px = clamp(176 - dist * 6, 120, 168), w = px * 2 / (P[0] * innerWidth); m.s.scale.set(w, w * H / W, 1);
      // muito perto, a placa sairia pelo topo da tela: desce o necessário (até 40 cm)
      VP.copy(m.s.position); this.root.localToWorld(VP); VP.applyMatrix4(this.cam.matrixWorldInverse); const z = -VP.z, lim = 1 - 2 * (px * H / W + 6) / innerHeight;
      if (z > .1) { const ny = (VP.y * P[5]) / z; if (ny > lim) m.s.position.y -= Math.min(this.maxDrop || .4, (ny - lim) * z / P[5]); }
      const r = dist < 10 ? Math.round(dist * 2) / 2 : Math.round(dist); if (m.r === undefined || Math.abs(dist - m.r) > .35) m.r = r;
      m.draw({ ...d, dist: String(m.r).replace('.', ',') + ' m' });
    });
    for (const [id, m] of this.map) if (!live.has(id)) { m.o -= dt * 6; if (m.o <= 0) { m.dispose(); this.map.delete(id); } else m.m.opacity = m.o * .95; }
  }
  state(id) { const m = this.map.get(id); return m ? { visible: m.s.visible, opacity: m.o, pos: m.s.position.toArray() } : null; }
  dispose() { for (const m of this.map.values()) m.dispose(); this.map.clear(); }
}
