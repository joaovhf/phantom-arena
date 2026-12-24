// Cena 3D dos menus: soldado na tela inicial, arma no arsenal, mãos na área de equipamento.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createSoldier, loadChar, hasModel } from '../art/soldiers.js';
import { createWeaponMesh } from '../art/weapons3d.js';
import { charOf } from '../profile.js';
import { vmLevel } from '../art/vm-light.js';

export class Stage {
  constructor(renderer, box) {
    this.r = renderer; this.box = box; this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(32, 1, .02, 40);
    const pm = new THREE.PMREMGenerator(renderer); this.env = this.scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; this.scene.environmentIntensity = .32;
    this.scene.background = new THREE.Color(0x1b1e16); this.scene.fog = new THREE.Fog(0x1b1e16, 3.5, 9);
    const key = this.key = new THREE.DirectionalLight(0xffe3bd, 3.1); key.position.set(-2.4, 3.2, 1.2); key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0005; key.shadow.normalBias = .02;
    Object.assign(key.shadow.camera, { left: -2, right: 2, top: 2.4, bottom: -1, near: .5, far: 9 });
    const rim = new THREE.DirectionalLight(0xa9b8c4, 2.2); rim.position.set(2.5, 2, -2.6); this.scene.add(key, rim, new THREE.HemisphereLight(0x8c8f80, 0x1a1a12, .5));
    const f = new THREE.Mesh(new THREE.CircleGeometry(12, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a3b31, roughness: .95 })); f.receiveShadow = true; this.floor = f; this.scene.add(f);
    this.root = new THREE.Group(); this.scene.add(this.root); this.t = 0; this.drag = 0; this.rot = -.55;
    const el = document.getElementById('ui'); let x = null;
    el.addEventListener('pointerdown', e => { x = e.clientX; }); addEventListener('pointerup', () => x = null); el.addEventListener('pointermove', e => { if (x !== null) { this.rot += (e.clientX - x) * .008; x = e.clientX; this.hold = 2; } });
  }
  clear() { this.sol?.dispose(); this.sol = null; if (this.vm) { this.cam.remove(this.vm.object); this.vm = null; } this.root.clear(); this.mode = null; this.want = null; }
  home(l) {
    const c = charOf(l.char), face = c.noFace ? 'none' : l.face, u = [l.uniform, c.id, face, l.primary, JSON.stringify(l.custom?.[l.primary] || {})].join(); this.want = u; if (this.mode === 'home' && this.uni === u) return;
    if (!hasModel(c.m)) { this.onLoad?.(true); loadChar(c.m).then(() => { this.onLoad?.(false); if (this.want === u) this.home(l); }, () => { this.onLoad?.(false); if (this.want === u && this.mode !== 'home') this.home({ ...l, char: 'fuzileiro' }); }); if (this.mode !== 'home') { this.clear(); } return; }
    this.clear(); this.want = u; this.mode = 'home'; this.uni = u; this.floor.visible = true;
    this.sol = createSoldier({ cls: c.cls || 'assault', model: c.m, face, weapon: l.primary, uniform: l.uniform, custom: l.custom?.[l.primary] || {}, seed: 4 }); this.root.add(this.sol.object);
  }
  weapon(id, custom) {
    const k = id + JSON.stringify(custom || {}); if (this.mode === 'weapon' && this.k === k) return; this.clear(); this.mode = 'weapon'; this.k = k; this.floor.visible = false;
    this.root.rotation.set(0, 0, 0); const m = createWeaponMesh(id, custom || {}, { lod: 0 }), b = new THREE.Box3().setFromObject(m), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
    m.position.sub(c); this.root.add(m); this.len = Math.max(s.z, .3);
  }
  hands(vm, id, custom, l) { this.clear(); this.mode = 'hands'; this.floor.visible = false; this.vm = vm; this.cam.add(vm.object); this.scene.add(this.cam); vm.setGloves(l.gloves, { watch: l.watch }); vm.setUniform(l.uniform, charOf(l.char).arm); vm.setWeapon(id, custom || {}, { instant: true }); vm.setADS(false); }
  frame(dt) {
    vmLevel(null, false); this.t += dt; this.scene.environmentIntensity = this.mode === 'home' ? .32 : 1.15; const w = innerWidth, h = innerHeight, land = w > h && h < 560; this.cam.aspect = w / h; this.hold = Math.max(0, (this.hold || 0) - dt); this.cam.clearViewOffset();
    if (this.mode === 'home') {
      this.cam.fov = 27; this.cam.position.set(0, 1.42, 3.0); this.cam.lookAt(.02, 1.2, 0); this.root.position.set(-.1 - Math.max(0, w / h - 1.78) * .12, 0, 0); this.root.rotation.y = 0;
      if (this.side && this.zoomFace) { this.fz = Math.min(1, (this.fz || 0) + dt * 3); } else this.fz = Math.max(0, (this.fz || 0) - dt * 3); if (this.fz) { const k = this.fz * this.fz * (3 - 2 * this.fz); this.cam.position.set(0, 1.42 + .2 * k, 3 - 1.45 * k); this.cam.lookAt(.02, 1.2 + .38 * k, 0); }
      if (this.side && land) this.cam.setViewOffset(w, h, w * .2, 0, w, h);
      const s = this.sol; s.object.rotation.y = Math.PI + .45 + Math.sin(this.t * .25) * .06; s.update(dt, { p: [0, 0, 0], v: [0, 0], yaw: s.object.rotation.y, aimYaw: s.object.rotation.y - .2, aimPitch: -.05, crouch: 0, lean: 0, state: 'patrol', alive: true, hp: 100, maxHp: 100 });
    } else if (this.mode === 'weapon') {
      this.cam.fov = 28; if (!this.hold) this.rot += (Math.PI / 2 - .3 + Math.sin(this.t * .35) * .45 - this.rot) * Math.min(1, dt * 1.5); this.root.rotation.y = this.rot; this.root.position.set(0, 0, 0);
      const d = this.len / 2 / Math.tan(this.cam.fov * Math.PI / 360) / (w / h * .5) * 1.16; this.cam.position.set(0, d * .1, d); this.cam.lookAt(0, 0, 0);
      this.cam.setViewOffset(w, h, w * .25, 0, w, h);
    } else if (this.mode === 'hands') { this.cam.fov = 55; this.cam.position.set(0, 1.4, 0); this.cam.rotation.set(0, 0, 0); this.cam.setViewOffset(w, h, w * .33, h * .1, w, h); this.vm.update(dt, { moveSpeed: 0, angVel: [0, 0] }); }
    this.cam.updateProjectionMatrix(); this.r.setClearColor(0x1b1e16, 1); this.r.render(this.scene, this.cam);
  }
}
