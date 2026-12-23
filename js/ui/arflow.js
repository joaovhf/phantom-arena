// Fluxo guiado em RA: abrir câmera, alinhar (dois pontos ou marcador), mapear o ambiente, aguardar.
import * as THREE from 'three';
import { createARSession, createReticle } from '../ar/session.js';
import { Calibrator } from '../ar/calibration.js';
import { RoomMapper, KINDS } from '../ar/mapper.js';
import { World } from '../sim/world.js';
import { SAMPLE_MAPS } from '../sim/maps.js';
import { profile as P, save } from '../profile.js';
const $ = s => document.querySelector(s), m2 = v => v.toFixed(2).replace('.', ',') + ' m';
const MARK_MM = 150;
export class ARFlow {
  constructor(app, kind) { this.app = app; this.kind = kind || 'auto'; this.sheet = $('#sheet'); }
  async open() {
    const a = this.app, r = a.renderer; r.setClearColor(0, 0);
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, .02, 60); this.scene.add(this.camera);
    if (a.stage) { this.scene.environment = a.stage.env; this.scene.environmentIntensity = .75; }
    this.show('<h3>Abrindo a câmera</h3><p>Permita o acesso à câmera e aos sensores de movimento quando o navegador pedir.</p>');
    const s = this.s = await createARSession({ kind: this.kind, renderer: r, scene: this.scene, camera: this.camera, overlayRoot: $('#overlay'), videoParent: $('#view') });
    s.scene ||= this.scene; a.session = s; s.setCameraHeight?.(P.settings.height); window.__session = s;
    s.start(dt => { try { a.game ? a.game.frame(dt) : this.tick?.(dt); } catch (e) { if (!this.err) { this.err = e; console.error(e); } } });
    s.onState((st, why) => { if (st === 'lost' && why === 'ended' && a.session === s) { a.toast('A sessão da câmera foi encerrada.'); a.exitAR(); } });
  }
  show(h, full) { this.sheet.className = full ? 'full' : ''; this.sheet.innerHTML = `<div class="panel">${h}</div>`; }
  ask(h, btns, full) { return new Promise(ok => { this.show(h + btns.map(([k, t, c = '']) => `<button class="btn ${c}" data-k="${k}">${t}</button>`).join(''), full); this.sheet.querySelectorAll('[data-k]').forEach(b => b.onclick = () => ok(b.dataset.k)); }); }
  reticle(on) { let e = $('.ret'); if (on && !e) { e = document.createElement('div'); e.className = 'ret'; $('#overlay').append(e); } else if (!on) e?.remove(); if (on && !this.ret3) this.ret3 = createReticle?.(); }
  /* ---- alinhamento ---- */
  async calibrate() {
    const s = this.s, a = this.app;
    if (s.kind === 'sim') { s.setArena(new THREE.Matrix4()); return { ok: true, dist: null, method: 'sim', kind: 'sim' }; }
    const guest = a.multi && !a.host, ref = a.ref; this.cal ||= new Calibrator(s);
    const c = this.cal;
    if (s.kind === 'gyro') await this.ask('<h3>Modo giroscópio</h3><p>Este aparelho acompanha só a rotação. Fique parado em um ponto durante toda a partida e segure o celular na altura do peito.</p>', [['k', 'Entendi', 'pri']]);
    let how = guest ? ref?.method : null;
    if (!how || how === 'sim') how = await this.ask('<h3>Alinhar com o ambiente</h3><p>Escolha uma referência física. Em grupo, todos precisam usar a mesma.</p>', [['points', 'Dois pontos no chão', 'pri'], ...(c.markerAvailable ? [['marker', 'Marcador impresso ou em outra tela']] : []), ['x', 'Cancelar']]);
    if (how === 'x') return null;
    if (how === 'marker' && c.markerAvailable) return this.marker(c);
    if (how === 'marker') a.toast('Este modo não lê o marcador. Use o centro dele como A e o topo como direção B.');
    return this.points(c, guest ? ref : null);
  }
  points(c, ref) {
    c.reset(); this.reticle(true);
    return new Promise(ok => {
      const done = v => { this.tick = null; this.reticle(false); ok(v); };
      const draw = (msg = '') => {
        const n = c.next || 'B';
        this.show(`<h3>Ponto ${n}: ${n === 'A' ? 'marque a origem' : 'marque a direção'}</h3><p>${n === 'A' ? 'Escolha um detalhe fácil de achar no chão, como o canto de um tapete ou o pé de um batente.' : 'Escolha outro detalhe do chão, a pelo menos 1 m do primeiro. De preferência 2 m ou mais.'} ${ref ? '<b>Use os mesmos pontos do anfitrião.</b>' : ''}</p><p id="live">${msg}</p><button class="btn pri c" id="tap">Marcar ponto ${n}</button><div class="two"><button class="btn c" id="re">Recomeçar</button><button class="btn c" id="no">Cancelar</button></div>`);
        $('#re').onclick = () => { c.reset(); draw(); }; $('#no').onclick = () => done(null);
        $('#tap').onclick = () => {
          const r = c.tapPoint(); if (!r.ok) return draw(r.error); this.app.audio.ui('click'); if (r.point === 'A') return draw();
          let note = `Distância entre A e B: ${m2(r.distance)}.`, q = null;
          if (ref?.dist) { q = c.compareDistance(ref.dist); if (q) note += ` O anfitrião mediu ${m2(ref.dist)}. ${q.corrected ? 'Escala corrigida.' : q.ok ? 'Alinhamento ' + q.quality + '.' : 'A diferença é grande: confira os pontos.'}`; }
          this.show(`<h3>${q && !q.ok ? 'Confira os pontos' : 'Aparelho alinhado'}</h3><p>${note}</p><button class="btn pri c" id="ok">Continuar</button><button class="btn c" id="re">Refazer</button>`);
          $('#re').onclick = () => { c.reset(); draw(); }; $('#ok').onclick = () => done({ ok: true, dist: ref?.dist || r.distance, method: 'points', kind: this.s.kind });
        };
      };
      this.tick = () => { const e = $('#live'); if (!e || !$('#tap')) return; if (this.s.state === 'lost' || this.s.state === 'init') e.textContent = 'Mova o celular devagar para os lados, mostrando o chão, até o ambiente ser reconhecido.'; else if (!this.s.floorHit()) e.textContent = 'Aponte a mira para o chão.'; else if (c.points.length === 1) { const d = c.liveDistance(); if (d) e.textContent = 'Distância até A: ' + m2(d); } else e.textContent = 'Chão encontrado.'; };
      draw();
    });
  }
  async marker(c) {
    this.show(`<h3>Aponte para o marcador</h3><p>Imprima a página <b>marcador.html</b> em tamanho real ou abra em outra tela com o quadrado preto medindo 15 cm. Deixe no chão ou na parede.</p><p id="live">Procurando</p><button class="btn c" id="no">Cancelar</button>`);
    $('#no').onclick = () => c.stopMarker();
    try {
      const r = await c.startMarker({ id: 0, sizeMm: MARK_MM, onProgress: p => { const e = $('#live'); if (e) e.textContent = p.seen ? `Lendo o marcador: ${p.count} de ${p.need}` : p.hint || 'Procurando'; } });
      await this.ask(`<h3>Aparelho alinhado</h3><p>Marcador lido com variação de ${(r.spread * 100).toFixed(1).replace('.', ',')} cm.</p>`, [['k', 'Continuar', 'pri']]);
      if (!this.s.caps.sixDof) c.trackMarker(); return { ok: true, dist: null, method: 'marker', kind: this.s.kind };
    } catch (e) { if (e.code !== 'cancelled') this.app.toast(e.message); return this.calibrate(); }
  }
  /* ---- mapeamento ---- */
  async map(cur) {
    const s = this.s;
    if (s.kind === 'sim') { const k = await this.ask('<h3>Escolha o ambiente de treino</h3>', [['apartamento', 'Apartamento', 'pri'], ['sala', 'Sala pequena'], ['galpao', 'Galpão'], ['x', 'Voltar']], true); if (k === 'x') { this.app.exitAR(); return null; } const st = { apartamento: [1.2, 1.2], sala: [.9, .1], galpao: [2, 1.4] }[k]; if (s.sim?.p) { s.sim.p[0] = st[0]; s.sim.p[2] = st[1]; } return SAMPLE_MAPS[k]; }
    const saved = P.maps[0];
    const k = await this.ask('<h3>Mapear o ambiente</h3><p>Marque paredes, portas e móveis. É isso que permite aos inimigos se esconder atrás deles e sair pelas portas. Leva cerca de um minuto.</p>', [['new', 'Mapear agora', 'pri'], ...(cur ? [['cur', 'Manter o mapa atual']] : []), ...(saved && !cur ? [['old', 'Usar o último mapa (mesmos pontos A e B)']] : []), ['open', 'Jogar em espaço aberto, sem paredes']]);
    if (k === 'cur') return cur; if (k === 'open') return { v: 1, name: 'Espaço aberto', walls: [], boxes: [], bounds: null };
    return this.edit(k === 'old' ? saved : null);
  }
  edit(base) {
    const M = this.mapper = new RoomMapper(this.s); if (base) M.fromMap(base); this.reticle(true); let tool = 'wall', kind = 'mesa';
    const HELP = { wall: 'Mire no encontro da parede com o chão e marque cada canto em sequência.', door: 'Marque um lado da porta e depois o outro, sobre uma parede já mapeada.', box: 'Marque dois cantos da frente do móvel e depois a profundidade.', col: 'Marque a base da coluna.' };
    return new Promise(ok => {
      const done = v => { this.tick = null; this.reticle(false); M.dispose(); this.mapper = null; if (v?.walls.length + v?.boxes.length) { P.maps = [v]; save(); } ok(v); };
      const draw = (msg = '') => {
        const n = M.s.walls.length, b = M.s.boxes.length, T = [['wall', 'Parede'], ['door', 'Porta'], ['box', 'Móvel'], ['col', 'Coluna']], pl = this.s.caps.planes;
        this.show(`<div class="seg">${T.map(([k, t]) => `<button data-t="${k}" class="${k === tool ? 'sel' : ''}" ${k === 'door' && !n ? 'disabled' : ''}>${t}</button>`).join('')}</div>
        ${tool === 'box' ? `<div class="seg">${Object.entries(KINDS).filter(([k]) => k !== 'coluna').map(([k, o]) => `<button data-kd="${k}" class="${k === kind ? 'sel' : ''}">${o.name}</button>`).join('')}</div>` : ''}
        <p>${msg || HELP[tool]}</p><p id="live"></p><button class="btn pri c" id="tap">Marcar</button>
        <div class="two"><button class="btn c" id="un">Desfazer</button>${tool === 'wall' && M.s.chain.length ? `<button class="btn c" id="ec">${M.s.chain.length > 2 ? 'Fechar sala' : 'Encerrar parede'}</button>` : pl ? '<button class="btn c" id="au">Detectar sozinho</button>' : `<button class="btn c" id="cl">Limpar</button>`}</div>
        <button class="btn c" id="fin">Concluir: ${n} ${n === 1 ? 'parede' : 'paredes'}, ${b} ${b === 1 ? 'objeto' : 'objetos'}</button>`);
        this.sheet.querySelectorAll('[data-t]').forEach(e => e.onclick = () => { if (tool === 'wall') M.endChain(); tool = e.dataset.t; draw(); }); this.sheet.querySelectorAll('[data-kd]').forEach(e => e.onclick = () => { kind = e.dataset.kd; draw(); });
        $('#tap').onclick = () => { const r = tool === 'wall' ? M.addWallPoint() : tool === 'door' ? M.addDoor() : tool === 'box' ? M.addBox(undefined, { kind }) : M.addColumn(); if (r.ok) this.app.audio.ui('click'); draw(r.error || (r.closed ? 'Sala fechada. Marque as portas e os móveis.' : r.wall && r.length ? `Parede de ${m2(r.length)}.` : r.pending ? 'Agora o próximo ponto.' : '')); };
        $('#un').onclick = () => { M.undo(); draw(); }; $('#fin').onclick = () => { M.endChain(); const v = M.toMap(), W = new World(v); if (W.cellArea && W.cellArea(W.mainComp) < 3) return draw('Sobrou pouco espaço livre para os inimigos (menos de 3 m²). Corrija as marcações ou use o espaço aberto.'); done(v); };
        if ($('#ec')) $('#ec').onclick = () => { if (M.s.chain.length > 2) { const r = M.closeLoop(); draw(r.error || 'Sala fechada. Marque as portas e os móveis.'); } else { M.endChain(); draw(); } };
        if ($('#au')) $('#au').onclick = () => { const r = M.addAutoPlanes(); draw(r.walls + r.boxes ? `Encontrados: ${r.walls} paredes e ${r.boxes} superfícies. Confira o contorno.` : 'Nenhuma superfície encontrada ainda. Mostre as paredes à câmera e tente de novo.'); };
        if ($('#cl')) $('#cl').onclick = () => { M.clear(); draw(); };
      };
      this.tick = () => { const e = $('#live'); if (e) e.textContent = this.s.state === 'lost' ? 'Rastreamento perdido. Volte devagar para onde estava.' : !M.aim() ? 'Aponte a mira para o chão.' : M.ghostLength > .05 ? 'Comprimento: ' + m2(M.ghostLength) : ''; }; draw();
    });
  }
  /* ---- espera ---- */
  waiting() { this.wait = true; this.onLobby(this.app.lob); }
  onLobby(L) {
    if (!this.wait || !L || this.app.game) return; const a = this.app, on = L.players.filter(p => p.conn), ok = on.every(p => p.calib?.ok), h = !!a.host;
    this.show(`<h3>${ok ? 'Todos alinhados' : 'Aguardando os outros'}</h3><div class="rows">${on.map(p => `<div class="row"><b></b><small class="${p.calib?.ok ? 'ok' : 'no'}">${p.calib?.ok ? 'alinhado' : 'falta alinhar'}</small></div>`).join('')}</div>${h ? `<button class="btn pri c" id="go" ${ok ? '' : 'disabled'}>Iniciar partida</button>` : '<p>O anfitrião inicia a partida.</p>'}<div class="two"><button class="btn c" id="rc">Refazer</button><button class="btn c" id="lb">Voltar à sala</button></div>`);
    this.sheet.querySelectorAll('.row b').forEach((e, i) => e.textContent = on[i].name);
    if ($('#go')) $('#go').onclick = () => a.host.start();
    $('#lb').onclick = () => { this.wait = false; a.exitAR(); }; $('#rc').onclick = () => { this.wait = false; a.recal(); };
  }
  setMap() { }
  end() { this.wait = false; this.tick = null; this.reticle(false); }
  dispose() { this.end(); this.mapper?.dispose(); this.cal?.dispose(); this.scene?.traverse(o => { if (o.isLight) o.dispose?.(); }); }
}
