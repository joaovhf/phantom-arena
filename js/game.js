// Cliente da partida: interpola o estado enviado pela autoridade, desenha, toca som e envia intenções.
import * as THREE from 'three';
import { World } from './sim/world.js';
import { WEAPONS, resolveWeapon } from './sim/weapons.js';
import { createSoldier, createRemotePlayer } from './art/soldiers.js';
import { AimZoom } from './ar/zoom.js';
import { Markers } from './ui/markers.js';
const $ = (s, r = document) => r.querySelector(s);
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerpA = (a, b, t) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };
const v3 = a => new THREE.Vector3(a[0], a[1], a[2]);
const V3 = new THREE.Vector3(), T1 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E1 = new THREE.Euler(0, 0, 0, 'YXZ');
export const CLS = { scout: 'Batedor', assault: 'Assalto', defender: 'Defensor', marksman: 'Atirador', hunter: 'Caçador', heavy: 'Pesado', commander: 'Comandante', boss: 'Chefe' };

export class Game {
  constructor(o) {
    Object.assign(this, o); // session, camera, link, host, myId, cfg, map, audio, vm, fx, loadout, settings, onEnd, onMenu
    this.world = this.host?.match?.world || new World(this.map); this.snaps = []; this.off = null; this.delay = this.host && !this.multi ? 0.07 : 0.14;
    this.bots = new Map(); this.others = new Map(); this.names = {}; this.evN = 0; this.seq = 1; this.rec = { p: 0, y: 0 };
    this.trigger = false; this.lastShot = -9; this.ads = false; this.slot = 0; this.ammo = null; this.now = 0; this.poseT = 0; this.busy = 0;
    this.local = { shots: 0, hits: 0, headshots: 0, bosses: 0 }; this.lastDir = {}; this.wave = 0; this.ownPause = false; this.lost = false; this.speed = 0;
    this.root = new THREE.Group(); this.session.arenaRoot.add(this.root);
    this.marks = new Markers({ root: this.root, world: this.world, camera: this.camera, depth: this.session.caps.depth }); this.zoom = new AimZoom(this.session, this.vm); this.hud = $('#hud'); this.bind(); this.tele = { frames: 0, t: 0 }; this.pose = { p: [0, 1.5, 0], q: [0, 0, 0, 1] }; this.arcs = [];
    this.setWeapon(this.loadout.primary, true);
  }
  /* ---- entrada ---- */
  bind() {
    const ac = this.ac = new AbortController(), s = { signal: ac.signal };
    const press = (el, dn, up) => {
      el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); try { el.setPointerCapture(e.pointerId); } catch { } el.classList.add('on'); dn(); }, s);
      for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, () => { el.classList.remove('on'); up?.(); }, s);
    };
    for (const b of this.hud.querySelectorAll('.b-fire')) press(b, () => { this.trigger = true; this.fresh = true; }, () => { this.trigger = false; });
    press($('#b-ads'), () => this.setAds(this.settings.aimHold ? true : !this.ads), () => { if (this.settings.aimHold) this.setAds(false); }); press($('#b-rel'), () => this.reload()); press($('#b-sw'), () => this.swap());
    $('#b-pause').addEventListener('click', () => this.onMenu(), s);
    addEventListener('keydown', e => {
      if (e.repeat) return;
      if (e.code === 'Space') { this.trigger = this.fresh = true; e.preventDefault(); } else if (e.code === 'KeyR') this.reload(); else if (e.code === 'KeyF') this.setAds(!this.ads); else if (e.code === 'KeyQ') this.swap(); else if (e.code === 'Escape') this.onMenu();
    }, s);
    addEventListener('keyup', e => { if (e.code === 'Space') this.trigger = false; }, s);
    this.beforeSelect = e => { if (e.target.closest?.('button,.panel')) e.preventDefault(); };
    document.addEventListener('beforexrselect', this.beforeSelect, s);
  }
  send(m, rel = true) { this.link.send({ k: 'in', m }, rel); }
  setWeapon(id, instant) {
    if (!WEAPONS[id]) id = 'pistol';
    this.wid = id; this.w = resolveWeapon(id, this.loadout.custom?.[id]) || WEAPONS[id];
    this.vm.setWeapon(id, this.loadout.custom?.[id] || {}, { instant }); this.ammo = null; this.busy = this.now + (instant ? 0 : this.w.switchTime || .6);
    $('#wname').textContent = this.w.name; this.setAds(false);
  }
  zoomFor() { return clamp(78 / (this.w.adsFov || 46), 1.5, 4); }
  setAds(on) { if (on !== this.ads) this.audio.aim?.(on); this.ads = on; this.vm.setADS(on); $('#b-ads').classList.toggle('act', on); this.hud.classList.toggle('ads', on); }
  reload() { const m = this.me; if (m?.alive && !m.reload && m.ammo < this.w.mag && m.reserve !== 0) this.send({ t: 'reload' }); }
  swap() { if (!this.me?.alive || this.now < this.busy) return; this.slot ^= 1; this.send({ t: 'switch', slot: this.slot }); this.audio.ui?.('switch'); this.setWeapon(this.slot ? this.loadout.secondary : this.loadout.primary); }
  setPause(on, why) { if (why === 'menu') this.ownPause = on; else this.lost = on; const p = this.ownPause || this.lost; this.trigger = false; this.send({ t: 'pause', on: p, why: this.lost ? 'tracking' : 'menu' }); $('#lost').hidden = !this.lost; }
  /* ---- rede ---- */
  onMsg(m) {
    if (m.k === 's') {
      const s = m.s, t = this.now, o = t - s.t; this.snapT = t;
      if (this.snaps.length && s.t <= this.snaps.at(-1).t) return;
      // o relógio remoto é seguido pelo menor atraso observado, com lenta correção
      this.off = this.off === null || o < this.off ? o : this.off + (o - this.off) * 0.02;
      if (o - this.off > 1.5) this.off = o;
      this.snaps.push(s); if (this.snaps.length > 40) this.snaps.shift();
      this.last = s; this.me = s.players.find(p => p.id === this.myId);
      for (const p of s.players) this.names[p.id] = p.name;
      for (const b of s.bots) this.names[b.id] = CLS[b.cls] || 'Inimigo';
      const me = this.me;
      if (me) {
        if (this.ammo === null || t - this.lastShot > .45 || me.reload || me.ammo < this.ammo) this.ammo = me.ammo;
        if (me.weapon !== this.wid && this.now > this.busy + .8) { this.slot = me.slot; this.setWeapon(me.weapon); }
      }
    } else if (m.k === 'e') { if (m.n <= this.evN) return; this.evN = m.n; for (const e of m.ev) this.event(e); }
  }
  setMap(map) { this.map = map; this.world = this.host?.match?.world || new World(map); this.marks.world = this.world; this.session.setWorldMap(map, this.world); }
  botAt(id) { return this.bots.get(id)?.s; }
  event(e) {
    const mine = e.by === this.myId, vol = this.audio;
    switch (e.e) {
      case 'shot': {
        if (e.seen) { // jogador contra jogador pela câmera
          const at = id => { const t = this.vision?.tracks.find(t => t.id === id); return t && this.vision.place(t); };
          if (mine && e.why && WHY[e.why[0]] && this.now - (this.whyT || -9) > 1.6) { this.whyT = this.now; this.banner((this.names[e.why[1]] || 'Jogador') + WHY[e.why[0]]); }
          if (!mine) { const f = at(e.by); vol.shot(e.weapon, f ? { pos: f.chest } : {}); if (f) this.fx.muzzleFlash(v3(f.chest), e.weapon); } else { const f = e.target && at(e.target); if (f) { this.vm.getMuzzleWorld(T1); this.fx.tracer(this.root.worldToLocal(T1.clone()), v3(f.chest)); this.fx.bodyHit(v3(f.chest)); } } break;
        }
        const a = v3(e.o), b = v3(e.end);
        if (!mine) {
          const bot = this.botAt(e.by); if (bot) { bot.fire?.(); bot.muzzleWorld?.(a); this.root.worldToLocal(a); this.fx.muzzleFlash(a, e.weapon); }
          vol.shot(e.weapon, { pos: e.o }); this.arc(e.o, 'near'); this.fx.tracer(a, b);
        } else if (Math.random() < .5) { this.vm.getMuzzleWorld(a); this.root.worldToLocal(a); this.fx.tracer(a, b); }
        if (e.pellets) { for (const q of e.pellets) { const z = v3(q.end); q.hit === 'world' ? this.fx.impact(z, q.n ? v3(q.n) : new THREE.Vector3(0, 1, 0), q.kind) : q.hit && this.fx.bodyHit(z); } break; }
        if (e.hit === 'world') { this.fx.impact(b, e.n ? v3(e.n) : new THREE.Vector3(0, 1, 0), e.kind); }
        else if (e.hit) this.fx.bodyHit(b);
        break;
      }
      case 'hit': {
        const dir = new THREE.Vector3();
        const t = this.bots.get(e.target); if (e.from) { const at = t ? t.s.object.position : v3(this.pose.p); dir.set(at.x - e.from[0], 0, at.z - e.from[2]).normalize(); }
        this.lastDir[e.target] = dir;
        t?.s.hit(dir, !!e.head);
        if (mine) { this.local.hits++; this.mark(e.head ? 'head' : ''); vol.hit(); }
        if (e.target === this.myId) { vol.hurt(); this.hurt = 1; this.arc(e.from, 'dmg'); this.buzz(60); }
        break;
      }
      case 'kill': {
        const b = this.bots.get(e.target);
        if (b && !b.s.dead) { b.s.die(this.lastDir[e.target] || new THREE.Vector3(0, 0, 1)); b.dieT = this.now; }
        this.feed(e); if (mine) { this.mark('kill'); vol.kill(); if (e.head) this.local.headshots++; if (b?.cls === 'boss') this.local.bosses++; }
        if (e.target === this.myId) { $('#banner').className = ''; this.buzz([90, 60, 120]); this.trigger = false; }
        break;
      }
      case 'reload': if (e.id === this.myId) { this.setAds(false); this.vm.reload(e.dur); vol.reload(this.wid, e.dur); } break;
      case 'empty': if (e.id === this.myId) vol.empty(); break;
      case 'wave': this.wave = e.n; this.banner('Onda ' + e.n, 'Contato iminente'); vol.radio?.('wave'); break;
      case 'xp': if (e.id === this.myId) this.xp(e); break;
      case 'infect': this.banner((this.names[e.id] || 'Operador') + ' foi infectado'); break;
      case 'objective': this.banner(e.owner ? 'Objetivo sob controle: ' + (e.owner === 'bots' ? 'inimigo' : 'equipe ' + e.owner) : 'Objetivo contestado'); break;
      case 'respawn': if (e.id === this.myId) this.banner('De volta ao combate', 'Proteção por 2 s'); break;
      case 'reject': if (e.id === this.myId) this.rejects = (this.rejects || 0) + 1; break;
    }
  }
  /* ---- disparo ---- */
  aim(d) { E1.set(this.rec.p, this.rec.y, 0); Q1.fromArray(this.pose.q).multiply(Q2.setFromEuler(E1)); return d.set(0, 0, -1).applyQuaternion(Q1); }
  tryFire() {
    const m = this.me, w = this.w;
    if (!m?.alive || this.last.phase !== 'live' || this.cut || m.paused || this.lost || this.ownPause || m.reload || this.now < this.busy) return;
    if (!w.auto && !this.fresh) return;
    if (this.now - this.lastShot < 60 / w.rpm) return;
    this.fresh = false;
    if (this.ammo <= 0) { this.audio.empty(); this.trigger = false; return this.reload(); }
    this.lastShot = this.now; this.ammo--; this.local.shots++;
    const d = this.aim(T1);
    this.send({ t: 'fire', seq: this.seq++, o: this.pose.p, d: d.toArray(), ads: this.ads, ts: this.rt, hits: this.vision ? this.seen(d) : undefined });
    const k = this.ads ? .65 : 1, r = w.recoil || { pitch: .01, yaw: .004 };
    this.rec.p = Math.min(.09, this.rec.p + r.pitch * k); this.rec.y = clamp(this.rec.y + (Math.random() - .5) * 2 * r.yaw * k, -.05, .05);
    this.vm.fire(r); this.audio.shot(this.wid, { self: true }); this.vm.getMuzzleWorld(T1); this.fx.muzzleFlash(this.root.worldToLocal(T1.clone()), this.wid, { self: true });
    this.kick = 1; this.buzz(w.rpm > 500 ? 12 : 28);
  }
  /* sem espaço em comum: quem está na mira é quem a câmera reconhece ali; cada projétil abre no cone da arma */
  seen(d) {
    const w = this.w, s = (this.ads ? w.spreadAds : w.spreadHip) || 0, L = []; let who = 0;
    for (let i = 0; i < (w.pellets || 1); i++) { const a = Math.random() * 6.283, r = Math.min(2, Math.sqrt(-2 * Math.log(1 - Math.random() * .9999))) * s * .5, q = V3.set(Math.cos(a) * r, Math.sin(a) * r, 0).applyQuaternion(Q2.fromArray(this.pose.q)).add(d).normalize(), h = this.vision.hit(q); if (h?.id) L.push({ id: h.id, h: h.head, d: Math.round(h.dist * 10) / 10 }); else if (h) who = 1; }
    if (who && !L.length && this.now - (this.whoT || -9) > 4) { this.whoT = this.now; this.banner('Essa pessoa não joga', 'Sem dano. Se for um jogador, registre de novo na pausa'); } return L;
  }
  buzz(p) { if (this.settings.haptics) try { navigator.vibrate?.(p); } catch { } }
  /* ---- quadro ---- */
  frame(dt) {
    this.now += dt; this.host?.update(this.multi || !(this.ownPause || this.lost) ? dt : 0);
    const pose = this.session.playerPose(); if (pose) {
      const q = this.pose.p, v = Math.hypot(pose.p[0] - q[0], pose.p[2] - q[2]) / Math.max(dt, .001);
      Q1.fromArray(this.pose.q).invert().premultiply(Q2.fromArray(pose.q)); this.ang = [Q1.x * 2 / dt, Q1.y * 2 / dt];
      if (v < 30) this.speed = lerp(this.speed, v, Math.min(1, dt * 3)); this.pose = pose;
    }
    if ((this.poseT += dt) > (this.vision ? .25 : 1 / 31)) { this.poseT = 0; this.send({ t: 'pose', p: this.pose.p, q: this.pose.q }, false); }
    // o estado de pausa do servidor é conferido: se a mensagem se perdeu, vai de novo
    const mp = this.ownPause || this.lost; if (this.me && !!this.me.paused !== mp && this.last.phase !== 'ended') { if ((this.pzT = (this.pzT || 0) + dt) > 1.2) { this.pzT = 0; this.send({ t: 'pause', on: mp, why: this.lost ? 'tracking' : 'menu' }); } } else this.pzT = 0;
    if (this.last) { this.interp(dt); if (this.trigger) this.tryFire(); }
    const rc = (this.w.recoil?.recover || 8) * dt; if (this.now - this.lastShot > .07) { this.rec.p *= Math.max(0, 1 - rc); this.rec.y *= Math.max(0, 1 - rc); }
    // aproximação: segue a subida da arma até a mira; lunetas fortes trocam a arma pela ocular
    const Z = this.zoomFor(), k = this.vm.adsAmount || 0, e = k * k * (3 - 2 * k), z = 1 + (Z - 1) * e, L = this.zoom.lens, sc = Z >= 2 && e > .82 && !L, hide = sc || (L && e > .7);
    if (this.scoped !== sc) { this.scoped = sc; this.hud.classList.toggle('scope', sc); }
    if (this.gunHid !== hide) { this.gunHid = hide; this.vm.object.visible = !hide; } this.zoom.set(z);
    this.vm.update(dt, { moveSpeed: Math.min(2, this.speed), angVel: this.ang }); this.fx.update(dt); this.audio.setListener(this.pose.p, this.pose.q);
    if (this.multi && !this.host) { // sem estado novo do anfitrião: avisa e bloqueia o disparo até voltar
      const q = this.now - (this.snapT ?? this.now) > 1.5 && this.last?.phase !== 'ended'; if (q !== this.cut) { this.cut = q; $('#netl').hidden = !q; if (q) this.trigger = false; }
      if (q) this.set('netm', this.away ? 'O anfitrião saiu do jogo por um momento. A partida está parada.' : 'Tentando reconectar. Fique perto do anfitrião e na mesma rede.');
    }
    this.hudFrame(dt);
  }
  interp(dt) {
    const S = this.snaps, rt = this.rt = this.now - this.off - this.delay;
    let i = S.length - 1; while (i > 0 && S[i].t > rt) i--;
    const a = S[i], b = S[Math.min(i + 1, S.length - 1)], k = b.t > a.t ? clamp((rt - a.t) / (b.t - a.t), 0, 1) : 1, seen = new Set();
    const idx = b._i ||= Object.fromEntries(b.bots.map(x => [x.id, x])), idp = b._p ||= Object.fromEntries(b.players.map(x => [x.id, x]));
    const near = [];
    for (const x of a.bots) {
      const y = idx[x.id] || x; seen.add(x.id);
      let r = this.bots.get(x.id);
      if (!r) {
        if (!x.alive) continue;
        const s = createSoldier({ cls: x.cls, weapon: x.weapon, team: null, uniform: null, seed: +String(x.id).replace(/\D/g, '') || 1, solids: this.world.solids });
        this.root.add(s.object); this.bots.set(x.id, r = { s, cls: x.cls, st: {}, step: 0 });
      }
      const st = Object.assign(r.st, y);
      st.p = [lerp(x.p[0], y.p[0], k), lerp(x.p[1], y.p[1], k), lerp(x.p[2], y.p[2], k)]; st.v = [lerp(x.v[0], y.v[0], k), lerp(x.v[1], y.v[1], k)];
      for (const f of ['yaw', 'aimYaw']) st[f] = lerpA(x[f], y[f], k); for (const f of ['aimPitch', 'crouch', 'lean']) st[f] = lerp(x[f] || 0, y[f] || 0, k);
      if (!y.alive && !r.s.dead && this.last.t - y.t !== 0 && k > .5) { r.s.die(this.lastDir[x.id] || new THREE.Vector3(0, 0, 1)); r.dieT = this.now; }
      if (!r.s.dead) { r.s.object.position.set(...st.p); r.s.object.rotation.y = st.yaw; const sp = Math.hypot(...st.v); r.step += sp * dt; if (r.step > .75) { r.step = 0; this.audio.step?.(st.p); } }
      near.push([Math.hypot(st.p[0] - this.pose.p[0], st.p[2] - this.pose.p[2]), r]);
    }
    near.sort((p, q) => p[0] - q[0]); near.forEach(([d, r], n) => r.s.setLOD?.(d > 7 || n > 5 || this.low ? 1 : 0));
    for (const [id, r] of this.bots) {
      r.s.update(dt, r.st);
      if (r.dieT !== undefined ? this.now - r.dieT > 7 : !seen.has(id)) { this.root.remove(r.s.object); r.s.dispose(); if (r.dieT === undefined || !seen.has(id)) this.bots.delete(id); else r.s = NUL; }
    }
    if (!this.vision) for (const x of a.players) if (x.id !== this.myId) {
      const y = idp[x.id] || x; let r = this.others.get(x.id);
      if (!r) { r = createRemotePlayer({ name: x.name, team: x.team, enemy: this.cfg.mode === 'team' ? x.team !== this.me?.team : ['ffa', 'infection'].includes(this.cfg.mode) }); this.root.add(r.object); this.others.set(x.id, r); }
      r.object.visible = !this.vision && y.conn !== false && !!y.p; if (y.p && x.p) r.update(dt, { ...y, p: x.p.map((v, j) => lerp(v, y.p[j], k)) });
    }
    for (const [id, r] of this.others) if (!idp[id]) { this.root.remove(r.object); this.others.delete(id); }
    this.identify(dt);
    const o = this.last.objective; if (o) {
      if (!this.obj) { this.obj = new THREE.Mesh(new THREE.RingGeometry(.94, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: .75, depthWrite: false })); this.root.add(this.obj); }
      this.obj.position.set(o.p[0], .015, o.p[1]); this.obj.scale.setScalar(o.r); this.obj.material.color.set(o.owner === this.me?.team || o.owner === 'players' ? 0x9fb07a : o.owner ? 0xc8502c : 0xe4dfd0);
    }
  }
  /* identificação acima da cabeça (aliados e inimigos) */
  identify(dt) {
    const L = [], md = this.cfg.mode, me = this.me;
    if (this.vision) { this.marks.maxDrop = 1.5; return this.idSeen(dt, L, md, me); }
    for (const [id, r] of this.bots) {
      if (r.s.dead || !r.st.p) continue; const st = r.st, y = st.p[1] || 0; let h;
      if (r.s.headTop) { r.s.headTop(T1); this.root.worldToLocal(T1); h = T1.toArray(); } else h = [st.p[0], y + 1.82 - (st.crouch || 0) * .6, st.p[2]];
      L.push({ id, ally: false, name: CLS[r.cls] || 'Inimigo', tag: 'HOSTIL', hp: st.hp / st.maxHp, head: h, chest: [st.p[0], y + (h[1] - y) * .68, st.p[2]] });
    }
    for (const x of this.last.players) {
      if (x.id === this.myId || !x.p || !x.alive) continue;
      // posição mais recente + velocidade estimada, para o marcador não ficar atrasado em relação à pessoa real
      const k = (this.pk ||= new Map()), pt = x.pt || this.last.t, age = clamp(this.now - this.off - pt, 0, .3); let e = k.get(x.id);
      if (!e) k.set(x.id, e = { p: x.p, t: pt, v: [0, 0, 0] });
      if (pt > e.t + .02) { const q = pt - e.t; e.v = e.v.map((v, i) => lerp(v, clamp((x.p[i] - e.p[i]) / q, -2.5, 2.5), .5)); e.p = x.p; e.t = pt; }
      const yaw = E1.setFromQuaternion(Q1.fromArray(x.q || [0, 0, 0, 1])).y, c = e.p.map((v, i) => v + e.v[i] * age);
      // o celular fica à frente do rosto: a cabeça está ~32 cm atrás e ~20 cm acima dele
      const h = [c[0] + Math.sin(yaw) * .32, c[1] + .24, c[2] + Math.cos(yaw) * .32];
      const ally = md === 'team' ? x.team === me?.team : md === 'ffa' ? false : md === 'infection' ? !!x.infected === !!me?.infected : true;
      L.push({ id: x.id, ally, name: x.name, tag: x.conn === false ? 'SEM SINAL' : md === 'team' ? 'EQUIPE ' + x.team : ally ? 'ALIADO' : x.infected ? 'INFECTADO' : 'HOSTIL', off: x.conn === false, hp: x.hp / x.maxHp, head: h, chest: [h[0], h[1] - .5, h[2]] });
    }
    this.marks.update(dt, this.pose.p, L);
  }
  /* a placa segue a pessoa na imagem da câmera; atrás de uma parede de verdade ela não é vista, e a placa some */
  idSeen(dt, L, md, me) {
    const ps = this.last.players, key = ps.map(p => p.id + p.conn).join(); if (key !== this.pkey || this.looksV !== this.looks) { this.pkey = key; this.looksV = this.looks; this.vision.setPeople(ps.filter(p => p.id !== this.myId && p.conn !== false).map(p => ({ id: p.id, looks: this.looks?.[p.id] }))); }
    for (const t of this.vision.tracks) {
      if (t.n < 2) continue; const x = ps.find(p => p.id === t.id), q = this.vision.place(t); if (!x) { if (t.n > 2) L.push({ id: t.k, civ: true, name: 'NÃO JOGA', tag: 'SEM DANO', hp: 1, ...q }); continue; }
      const ally = md === 'team' ? x.team === me?.team : md === 'infection' ? !!x.infected === !!me?.infected : false;
      L.push({ id: x.id, ally, name: x.name, tag: !x.alive ? 'ABATIDO' : x.paused && x.why === 'menu' ? 'EM PAUSA' : x.shield > 0 ? 'PROTEGIDO' : md === 'team' ? 'EQUIPE ' + x.team : ally ? 'ALIADO' : x.infected ? 'INFECTADO' : 'HOSTIL', off: !x.alive || x.paused && x.why === 'menu', hp: Math.max(0, x.hp) / x.maxHp, ...q });
    }
    const h = this.vision.hit(this.aim(T1)), x = h && ps.find(p => p.id === h.id), on = !!x?.alive && !(x.paused && x.why === 'menu') && L.some(l => l.id === x.id && !l.ally), civ = !!h && !x; if (civ !== this.civT) { this.civT = civ; $('#cross').classList.toggle('civ', civ); } if (on !== this.onT) { this.onT = on; $('#cross').classList.toggle('on', on); }
    this.marks.update(dt, this.pose.p, L);
  }
  /* ---- HUD ---- */
  set(id, v) { const e = this['$' + id] ||= $('#' + id); if (e._v !== v) { e._v = v; e.textContent = v; } }
  hudFrame(dt) {
    const s = this.last, m = this.me; if (!s) return;
    const f = this.camera.projectionMatrix.elements[5] * innerHeight / 2, x = $('#cross');
    x.style.transform = `translate(${(-Math.tan(this.rec.y) * f).toFixed(1)}px,${(-Math.tan(this.rec.p) * f).toFixed(1)}px)`;
    const spread = (this.ads ? this.w.spreadAds : this.w.spreadHip) || .01; x.style.setProperty('--g', clamp(spread * f + this.rec.p * 160, 4, 46).toFixed(1) + 'px');
    const t = Math.max(0, Math.ceil(s.timeLeft ?? 0)); this.set('time', s.timeLeft == null || !isFinite(s.timeLeft) ? '' : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`);
    const md = this.cfg.mode; this.set('score', md === 'team' ? `A ${s.scores.A}  ·  ${s.scores.B} B` : md === 'survival' ? (s.nextWaveIn > 0 ? `Próxima onda em ${Math.ceil(s.nextWaveIn)} s` : `Onda ${s.wave || 1}  ·  restam ${s.remaining ?? 0}`) : `${m?.kills ?? 0} elim.  ·  ${m?.deaths ?? 0} baixas`);
    if (s.phase === 'countdown') { this.cd = 1; const n = Math.ceil(s.countdown); this.set('count', n > 0 ? n : ''); } else if (this.cd) { this.cd = 0; this.set('count', ''); this.banner(MODES[md]?.name || 'Combate', 'Mova-se devagar'); }
    if (m) {
      const h = Math.max(0, m.hp / m.maxHp); this.set('hpn', Math.ceil(m.hp)); $('#hpb').style.transform = `scaleX(${h})`; $('#arb').style.transform = `scaleX(${m.maxArmor ? m.armor / m.maxArmor : 0})`; this.hud.classList.toggle('low', h < .35);
      this.set('ammo', this.ammo ?? m.ammo); this.set('resv', m.reserve == null || m.reserve < 0 || !isFinite(m.reserve) ? '∞' : m.reserve);
      this.set('team', md === 'team' ? 'Equipe ' + m.team : m.infected ? 'Infectado' : m.shield > 0 ? 'Protegido' : '');
      $('#down').hidden = m.alive; if (!m.alive) this.set('downt', m.respawnIn > 0 ? 'Retorno em ' + Math.ceil(m.respawnIn) + ' s. Fique parado.' : s.lives === 0 ? 'Sem vidas restantes' : 'Retorno na próxima onda');
      $('#rel').style.transform = `scaleX(${m.reload ? clamp(m.reload, 0, 1) : 0})`;
    }
    this.hurt = Math.max(0, (this.hurt || 0) - dt * 1.6); $('#hurt').style.opacity = this.hurt;
    const yaw = E1.setFromQuaternion(Q1.fromArray(this.pose.q)).y;
    this.arcs = this.arcs.filter(a => { a.t -= dt; if (a.t <= 0) { a.el.remove(); return false; } const r = Math.atan2(-(a.p[0] - this.pose.p[0]), -(a.p[2] - this.pose.p[2])) - yaw; a.el.style.transform = `rotate(${(-r).toFixed(3)}rad)`; a.el.style.opacity = Math.min(1, a.t * 1.5); return true; });
    // segurança física: ritmo e obstáculos reais mapeados
    let w = ''; if (this.session.caps.sixDof || this.session.kind === 'sim') { if (this.session.kind !== 'sim' && this.speed > 1.7) w = 'Devagar. Não corra.'; else if (this.map.walls.length + this.map.boxes.length && !this.world.isFree(this.pose.p[0], this.pose.p[2], .32)) w = 'Obstáculo próximo'; }
    this.set('warn', w);
    this.tele.frames++; this.tele.t += dt; if (this.tele.t > .5) { this.fps = this.tele.frames / this.tele.t; this.tele = { frames: 0, t: 0 }; this.onFps?.(this.fps); this.set('ping', this.multi && !this.host ? `${Math.round(this.link.rtt)} ms` : ''); }
  }
  arc(p, c) { if (!p || this.arcs.length > 6) return; const el = document.createElement('i'); el.className = c; $('#arcs').append(el); this.arcs.push({ p, el, t: c === 'dmg' ? 1.6 : .7 }); }
  mark(c) { const e = $('#mark'); e.className = ''; void e.offsetWidth; e.className = 'go ' + c; }
  banner(a, b = '') { const e = $('#banner'); e.replaceChildren(Object.assign(document.createElement('b'), { textContent: a }), Object.assign(document.createElement('span'), { textContent: b })); e.className = ''; void e.offsetWidth; e.className = 'go'; }
  xp(e) { const d = document.createElement('div'); d.textContent = `+${e.amount} ${XPW[e.why] || ''}`; $('#xp').append(d); setTimeout(() => d.remove(), 1500); }
  feed(e) { const d = document.createElement('div'); d.textContent = `${this.names[e.by] || 'Operador'}  ▸  ${this.names[e.target] || 'Inimigo'}${e.head ? '  (cabeça)' : ''}`; if (e.by === this.myId) d.className = 'me'; const f = $('#feed'); f.append(d); if (f.children.length > 4) f.firstChild.remove(); setTimeout(() => d.remove(), 4500); }
  dispose() {
    this.ac.abort(); this.marks.dispose(); this.zoom.dispose(); this.vm.object.visible = true; for (const r of this.bots.values()) r.s.dispose(); this.bots.clear(); this.root.removeFromParent(); this.arcs.forEach(a => a.el.remove());
    for (const i of ['feed', 'xp', 'arcs']) $('#' + i).replaceChildren(); this.set('count', ''); this.set('warn', ''); $('#lost').hidden = $('#netl').hidden = $('#down').hidden = true; $('#hurt').style.opacity = 0; this.hud.classList.remove('low', 'ads', 'scope'); $('#cross').classList.remove('on');
  }
}
const NUL = { object: new THREE.Group(), update() { }, dispose() { }, setLOD() { }, hit() { }, die() { }, fire() { }, dead: true };
const WHY = { paused: ' está em pausa', shield: ' está sob proteção', dead: ' já foi abatido', ally: ' é da sua equipe', conn: ' está sem sinal' };
const XPW = { kill: 'eliminação', head: 'cabeça', headshot: 'cabeça', assist: 'assistência', wave: 'onda concluída', boss: 'chefe', win: 'vitória', objective: 'objetivo', survive: 'sobrevivência', infect: 'infecção', participation: 'participação' };
export const MODES = {
  survival: { name: 'Sobrevivência', d: 'Ondas progressivas de inimigos.', solo: 1 }, ffa: { name: 'Duelo', d: 'Um contra um ou todos contra todos.', multi: 1 }, team: { name: 'Batalha de equipes', d: 'Equipe A contra equipe B.', multi: 1 },
  coop: { name: 'Cooperativo', d: 'Juntos contra os bots.', multi: 1 }, boss: { name: 'Caça ao chefe', d: 'Um alvo blindado e sua escolta.', solo: 1, multi: 1 },
  objective: { name: 'Captura de objetivo', d: 'Conquiste e segure a área marcada.', solo: 1, multi: 1 }, defense: { name: 'Defesa de base', d: 'Proteja a posição das ondas.', solo: 1, multi: 1 }, infection: { name: 'Infecção', d: 'Um infectado converte os demais.', multi: 1 },
};
