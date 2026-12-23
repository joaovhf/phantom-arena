// Fluxo guiado em RA: abrir câmera, alinhar (dois pontos ou marcador), mapear o ambiente, aguardar.
import * as THREE from 'three';
import { createARSession, createReticle } from '../ar/session.js';
import { Calibrator } from '../ar/calibration.js';
import { RoomMapper, KINDS } from '../ar/mapper.js';
import { solvePair } from '../ar/pair.js';
import { PersonVision } from '../ar/vision.js';
import { AutoRoom } from '../ar/roomscan.js';
import { World } from '../sim/world.js';
import { SAMPLE_MAPS } from '../sim/maps.js';
import { profile as P, save } from '../profile.js';
const $ = s => document.querySelector(s), m2 = v => v.toFixed(2).replace('.', ',') + ' m';
const MARK_MM = 150;
const esc = t => String(t).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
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
  /* toda espera por toque fica registrada, para ser encerrada se a câmera fechar no meio */
  pend(f) { if (this.dead) return Promise.resolve(null); return new Promise(ok => { this.res = ok; f(ok); }); }
  ask(h, btns, full) { return this.pend(ok => { this.show(h + btns.map(([k, t, c = '']) => `<button class="btn ${c}" data-k="${k}">${t}</button>`).join(''), full); this.sheet.querySelectorAll('[data-k]').forEach(b => b.onclick = () => ok(b.dataset.k)); }); }
  reticle(on) { let e = $('.ret'); if (on && !e) { e = document.createElement('div'); e.className = 'ret'; $('#overlay').append(e); } else if (!on) e?.remove(); if (on && !this.ret3) this.ret3 = createReticle?.(); }
  /* ---- reconhecimento automático: ninguém marca nada ---- */
  async place() { // origem da arena no chão, sob o jogador, olhando para a frente
    const s = this.s, t0 = performance.now(); this.show('<h3>Reconhecendo o ambiente</h3><p>Aponte para o chão à sua frente e mova o celular devagar.</p>');
    while (!this.dead && (s.state === 'init' || s.state === 'lost' || performance.now() - t0 < 900) && performance.now() - t0 < 12000) await new Promise(r => setTimeout(r, 80));
    if (this.dead) return false; s.camera.updateMatrixWorld(true); const c = s.camera.matrixWorld.elements; s.setArena(new THREE.Matrix4().makeRotationY(Math.atan2(c[8], c[10])).setPosition(c[12], s.floorY, c[14])); return true;
  }
  startScan() { // continua ligado durante a partida
    this.room?.dispose(); this.room = new AutoRoom(this.s, THREE); this.room.onMap = m => { this.found = m; if (this.app.game && this.app.host) this.app.host.updateMap(m); else { this.s.setWorldMap(m); this.onFound?.(m); } }; return this.room.ok;
  }
  async scan() {
    const s = this.s, open = { v: 1, name: 'Espaço aberto', walls: [], boxes: [], bounds: null }; if (this.dead) return null; this.found = null;
    if (!this.startScan()) { const k = await this.ask('<h3>Pronto para jogar</h3><p>Este modo do aparelho não mede o ambiente, então os inimigos aparecem em espaço aberto. Fique parado e gire o corpo.</p>', [['k', 'Começar', 'pri'], ['m', 'Marcar paredes à mão']]); return k === 'm' ? this.edit(null) : k ? open : null; }
    s.setOccluderDebug(true);
    const k = await this.pend(ok => {
      this.show('<h3>Mostre o ambiente</h3><p>Gire devagar, passando a câmera pelas paredes e móveis. O jogo reconhece sozinho e continua aprendendo durante a partida.</p><p id="live" style="font-weight:600">Procurando paredes</p><button class="btn pri c" id="go1">Começar</button><button class="btn c" id="mn">Corrigir à mão</button>');
      this.onFound = m => { const e = $('#live'); if (e) e.textContent = `Reconhecidos: ${m.walls.length} ${m.walls.length === 1 ? 'parede' : 'paredes'}, ${m.boxes.length} ${m.boxes.length === 1 ? 'móvel' : 'móveis'}`; };
      $('#go1').onclick = () => ok('go'); $('#mn').onclick = () => ok('m');
    });
    this.onFound = null; s.setOccluderDebug(P.settings.occDebug); if (!k) return null; if (k === 'm') { this.room.dispose(); return this.edit(this.found); }
    const m = this.found, W = m && new World(m); return W && W.cellArea(W.mainComp) >= 3 ? m : open;
  }
  /* ---- jogador contra jogador: nada para alinhar, cada câmera reconhece as pessoas ---- */
  async free() {
    const s = this.s, a = this.app; if (this.dead) return null; s.setArena(new THREE.Matrix4()); this.show('<h3>Quase lá</h3><p>Preparando o reconhecimento de pessoas. Só demora na primeira vez.</p><div class="bar" id="vb"><i style="transform:scaleX(.4)"></i></div>');
    if (!this.vis) { const v = this.vis = a.vision = new PersonVision(s); try { await v.load(); } catch (e) { console.error(e); throw new Error('Não foi possível carregar o reconhecimento de pessoas. Confira a internet e tente de novo.'); } if (this.dead) return null; s.addTicker(() => v.update()); }
    const t0 = performance.now(); while (!this.dead && !this.vis.seen && performance.now() - t0 < 15000) { if (this.vis.err) break; await new Promise(r => setTimeout(r, 100)); } if (this.dead) return null;
    if (!this.vis.seen) throw new Error('O reconhecimento de pessoas não funcionou neste navegador. Atualize o sistema do celular e tente de novo.'); return { ok: true, dist: null, method: 'free', kind: s.kind };
  }
  /* sala de espera com a câmera aberta: mostra quem está sendo visto e registra roupas quando há três ou mais */
  freeLobby(L) {
    const a = this.app, v = this.vis, on = L.players.filter(p => p.conn), oth = on.filter(p => p.id !== a.id), many = on.length > 2;
    v.setPeople(oth.map(p => ({ id: p.id, looks: p.looks })));
    this.room2(L, { live: true, reg: true, extra: `<p>Aponte a câmera para ${many ? 'cada jogador' : esc(oth[0]?.name || 'o outro jogador')} e toque em Registrar. O jogo guarda só as cores da roupa. Quem não for registrado aparece como NÃO JOGA e não toma dano.${many ? ' Basta uma pessoa registrar cada um.' : ' Cada um registra o outro.'}</p>` });
    this.tick = () => { const e = $('#live'); if (!e) return; const t = v.center(), n = t && (oth.find(p => p.id === t.id)?.name || (oth.some(p => !p.looks?.length) ? 'pessoa ainda não registrada' : 'pessoa que não joga')); const x = t ? `Vendo: ${n}, a ${t.dist.toFixed(1).replace('.', ',')} m` : v.tracks.length ? 'Pessoa fora do centro' : 'Aponte a câmera para o outro jogador'; if (e.textContent !== x) e.textContent = x; };
  }
  /* ---- alinhamento ---- */
  async calibrate() {
    const s = this.s, a = this.app;
    if (s.kind === 'sim') { s.setArena(new THREE.Matrix4()); return { ok: true, dist: null, method: 'sim', kind: 'sim' }; }
    const guest = a.multi && !a.host, ref = a.ref; this.cal ||= new Calibrator(s);
    const c = this.cal;
    if (s.kind === 'gyro') await this.ask('<h3>Modo giroscópio</h3><p>Este aparelho acompanha só a rotação. Fique parado em um ponto durante toda a partida e segure o celular na altura do peito.</p>', [['k', 'Entendi', 'pri']]);
    if (guest && ref?.method === 'auto') return this.pair(ref);
    let how = guest ? ref?.method : null;
    if (!how || how === 'sim') how = await this.ask('<h3>Alinhar com o ambiente</h3><p>No modo automático, cada convidado encosta o celular no seu e vocês andam juntos dois passos. Nenhum ponto para marcar.</p>', [['auto', 'Automático', 'pri'], ['points', 'Dois pontos no chão'], ...(c.markerAvailable ? [['marker', 'Marcador impresso ou em outra tela']] : []), ['x', 'Cancelar']]);
    if (how === 'x' || !how) return null;
    if (how === 'auto') return await this.place() ? { ok: true, dist: null, method: 'auto', kind: s.kind } : null;
    if (how === 'marker' && c.markerAvailable) return this.marker(c, guest ? ref : null);
    if (how === 'marker') a.toast('Este modo não lê o marcador. Use o centro dele como A e o topo como direção B.');
    return this.points(c, guest ? ref : null);
  }
  /* dois celulares encostados fazem o mesmo caminho: daí saem direção, posição e escala */
  async pair(ref) {
    const s = this.s, a = this.app, move = s.caps.sixDof && ref.kind !== 'gyro'; if (!await this.place()) return null; let S = null, n = 0, t0 = 0, last = null;
    return this.pend(ok => {
      const intro = (msg = '') => { S = null; this.show(`<h3>Junte os celulares</h3><p>Segure seu celular encostado em cima do celular do anfitrião, os dois na horizontal e apontando para o mesmo lado, sem tampar as câmeras.${move ? ' Toque em Alinhar e deem dois passos para a frente, juntos e devagar.' : ' Toque em Alinhar e fiquem parados.'}</p><p id="live">${msg}</p><button class="btn pri c" id="pa">Alinhar</button><button class="btn c" id="no">Cancelar</button>`); $('#no').onclick = () => { this.tick = null; ok(null); }; $('#pa').onclick = () => { S = []; t0 = performance.now(); last = null; $('#pa').disabled = true; $('#pa').textContent = move ? 'Andem juntos' : 'Fiquem parados'; }; };
      const end = () => {
        const r = solvePair(S, { sixDof: move, freeScale: s.kind === 'slam', up: .075 }); if (!r) return intro('Poucas leituras. Tentem de novo.'); if (r.error) return intro(r.error); if (move && !r.moved) return intro('Faltou andar. Deem dois passos juntos.');
        const k = s.trackingScale; if (s.kind === 'slam' && Math.abs(r.scale - 1) > .015 && !s.setTrackingScale(k * r.scale)) return intro('O rastreamento ainda não está estável. Tentem de novo.');
        s.setArena(new THREE.Matrix4().makeRotationY(r.yaw).setPosition(...r.t)); this.tick = null; a.toast('Celulares alinhados.'); this.pairInfo = r; ok({ ok: true, dist: null, method: 'pair', kind: s.kind });
      };
      this.tick = () => {
        const e = $('#live'), h = a.hp, now = performance.now(); if (!h || now - h.at > 1500) { const on = a.lob?.players.find(p => p.host)?.calib?.ok; if (e) e.textContent = on ? `A posição do anfitrião não está chegando (${a.link?.via || 'rede'}). Os dois no mesmo Wi-Fi costuma resolver.` : 'O anfitrião ainda não abriu a câmera, ou fechou.'; if (S) intro(); return; }
        if (!S) { if (e && /^(A posição|O anfitrião)/.test(e.textContent)) e.textContent = ''; return; } if (s.state === 'lost') return intro('Rastreamento perdido. Tentem de novo.');
        if (h !== last) { last = h; S.push({ h, g: { p: s.camera.position.toArray(), q: s.camera.quaternion.toArray() } }); if (S.length > 200) S.shift(); }
        let d = 0; for (const x of S) d = Math.max(d, Math.hypot(x.h.p[0] - S[0].h.p[0], x.h.p[2] - S[0].h.p[2])); if (e) e.textContent = move ? `Percorrido: ${m2(d)} de 1 m` : 'Lendo a direção'; const q = now - t0;
        if (move ? (d > .98 && q > 1500) || q > 15000 : q > 2200) end();
      };
      intro();
    });
  }
  points(c, ref) {
    if (this.dead) return null; c.reset(); this.reticle(true);
    return this.pend(ok => {
      const done = v => { this.tick = null; this.reticle(false); ok(v); };
      const draw = (msg = '') => {
        const n = c.next || 'B';
        this.show(`<h3>Ponto ${n}: ${n === 'A' ? 'marque a origem' : 'marque a direção'}</h3><p>${n === 'A' ? 'Escolha um detalhe fácil de achar no chão, como o canto de um tapete ou o pé de um batente.' : 'Escolha outro detalhe do chão, a pelo menos 2 m do primeiro. Quanto mais longe, mais preciso.'} ${ref ? '<b>Use os mesmos pontos do anfitrião.</b>' : ''}</p><p id="live">${msg}</p><button class="btn pri c" id="tap">Marcar ponto ${n}</button><div class="two"><button class="btn c" id="re">Recomeçar</button><button class="btn c" id="no">Cancelar</button></div>`);
        $('#re').onclick = () => { c.reset(); draw(); }; $('#no').onclick = () => done(null);
        $('#tap').onclick = () => {
          const r = c.tapPoint(); if (!r.ok) return draw(r.error); this.app.audio.ui('click'); if (r.point === 'A') return draw();
          let note = `Distância entre A e B: ${m2(r.distance)}.`, q = null;
          if (ref?.dist) { q = c.compareDistance(ref.dist); if (q) note += ` O anfitrião mediu ${m2(ref.dist)}. ${q.corrected ? 'Escala corrigida.' : q.ok ? 'Alinhamento ' + q.quality + '.' : 'A diferença é grande: confira os pontos.'}`; }
          this.show(`<h3>${q && !q.ok ? 'Confira os pontos' : 'Aparelho alinhado'}</h3><p>${note}</p>${q && !q.ok ? '' : '<button class="btn pri c" id="ok">Continuar</button>'}<button class="btn c" id="re">Refazer</button>`);
          $('#re').onclick = () => { c.reset(); draw(); }; if ($('#ok')) $('#ok').onclick = () => { const v = { ok: true, dist: r.distance, method: 'points', kind: this.s.kind }; this.app.multi ? this.verify(c, ref, v, () => { c.reset(); draw(); }, done) : done(v); };
        };
      };
      this.tick = () => { const e = $('#live'); if (!e || !$('#tap')) return; if (this.s.state === 'lost' || this.s.state === 'init') e.textContent = 'Mova o celular devagar para os lados, mostrando o chão, até o ambiente ser reconhecido.'; else if (!this.s.floorHit()) e.textContent = 'Aponte a mira para o chão.'; else if (c.points.length === 1) { const d = c.liveDistance(); if (d) e.textContent = 'Distância até A: ' + m2(d); } else e.textContent = 'Chão encontrado.'; };
      draw();
    });
  }
  /* ponto C: terceira referência física. Só ela revela A e B trocados ou um ponto marcado no lugar errado */
  verify(c, ref, v, redo, done) {
    this.reticle(true);
    const draw = (msg = '') => {
      this.show(`<h3>Ponto C: conferência</h3><p>${ref ? 'Mire no mesmo ponto C que o anfitrião marcou. Assim o jogo confirma que os aparelhos estão alinhados.' : 'Escolha um terceiro detalhe no chão, ao lado da linha entre A e B, a pelo menos 1 m dela. Mostre os três pontos aos outros jogadores.'}</p><p id="live">${msg}</p><button class="btn pri c" id="cc">Marcar ponto C</button><button class="btn c" id="re">Refazer A e B</button>`);
      $('#re').onclick = redo;
      $('#cc').onclick = () => {
        const r = c.checkPoint(); if (!r.ok) return draw(r.error);
        if (!ref) { if (Math.abs(r.c[0]) < .7) return draw('C está quase na linha entre A e B. Escolha um ponto mais para o lado.'); this.app.audio.ui('click'); return done({ ...v, c: r.c }); }
        const e = ref.c ? Math.hypot(r.c[0] - ref.c[0], r.c[1] - ref.c[1]) : 0, cm = Math.round(e * 100);
        if (e > .2) { this.show(`<h3>Fora de alinhamento</h3><p>O ponto C ficou a ${cm} cm de onde o anfitrião marcou. ${e > 1 ? 'Confira se A e B não estão trocados.' : 'Marque de novo com o celular firme.'}</p><button class="btn pri c" id="re">Refazer A e B</button><button class="btn c" id="rc">Marcar C de novo</button>`); $('#re').onclick = redo; $('#rc').onclick = () => draw(); return; }
        this.app.audio.ui('click'); this.app.toast(`Alinhamento conferido: diferença de ${cm} cm.`); done({ ...v, c: r.c });
      };
    };
    draw();
  }
  async marker(c, ref) {
    this.show(`<h3>Aponte para o marcador</h3><p>Imprima a página <b>marcador.html</b> em tamanho real ou abra em outra tela com o quadrado preto medindo 15 cm. Deixe no chão ou na parede.</p><p id="live">Procurando</p><button class="btn c" id="no">Cancelar</button>`);
    $('#no').onclick = () => c.stopMarker();
    try {
      const r = await c.startMarker({ id: 0, sizeMm: MARK_MM, onProgress: p => { const e = $('#live'); if (e) e.textContent = p.seen ? `Lendo o marcador: ${p.count} de ${p.need}` : p.hint || 'Procurando'; } });
      await this.ask(`<h3>Aparelho alinhado</h3><p>Marcador lido com variação de ${(r.spread * 100).toFixed(1).replace('.', ',')} cm.</p>`, [['k', 'Continuar', 'pri']]);
      if (this.dead) return null; if (!this.s.caps.sixDof) c.trackMarker(); const v = { ok: true, dist: null, method: 'marker', kind: this.s.kind }; if (!this.app.multi) return v;
      return this.pend(ok => { const end = x => { this.reticle(false); ok(x); }; this.verify(c, ref, v, () => { this.reticle(false); ok(this.marker(c, ref)); }, end); });
    } catch (e) { if (this.dead) return null; if (e.code !== 'cancelled') this.app.toast(e.message); return this.calibrate(); }
  }
  /* ---- mapeamento ---- */
  async map(cur) {
    const s = this.s;
    if (s.kind === 'sim') { const k = await this.ask('<h3>Escolha o ambiente de treino</h3>', [['apartamento', 'Apartamento', 'pri'], ['sala', 'Sala pequena'], ['galpao', 'Galpão'], ['x', 'Voltar']], true); if (!k) return null; if (k === 'x') { this.app.exitAR(); return null; } const st = { apartamento: [1.2, 1.2], sala: [.9, .1], galpao: [2, 1.4] }[k]; if (s.sim?.p) { s.sim.p[0] = st[0]; s.sim.p[2] = st[1]; } return SAMPLE_MAPS[k]; }
    const saved = P.maps[0];
    const k = await this.ask('<h3>Mapear o ambiente</h3><p>O jogo reconhece paredes e móveis para os inimigos se esconderem atrás deles.</p>', [['auto', 'Reconhecer sozinho', 'pri'], ['new', 'Marcar à mão'], ...(cur ? [['cur', 'Manter o mapa atual']] : []), ...(saved && !cur ? [['old', 'Usar o último mapa (mesmos pontos A e B)']] : []), ['open', 'Jogar em espaço aberto, sem paredes']]);
    if (!k) return null; if (k === 'auto') return this.scan(); if (k === 'cur') return cur; if (k === 'open') return { v: 1, name: 'Espaço aberto', walls: [], boxes: [], bounds: null };
    return this.edit(k === 'old' ? saved : null);
  }
  edit(base) {
    if (this.dead) return null; const M = this.mapper = new RoomMapper(this.s); if (base) M.fromMap(base); this.reticle(true); let tool = 'wall', kind = 'mesa';
    const HELP = { wall: 'Mire no encontro da parede com o chão e marque cada canto em sequência.', door: 'Marque um lado da porta e depois o outro, sobre uma parede já mapeada.', box: 'Marque dois cantos da frente do móvel e depois a profundidade.', col: 'Marque a base da coluna.' };
    return this.pend(ok => {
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
  waiting() { if (!this.app.calib) { this.show('<h3>De volta à sala</h3><p>O alinhamento precisa ser refeito.</p>'); return this.app.recal(); } this.wait = true; this.onLobby(this.app.lob); }
  onLobby(L) {
    if (!this.wait || !L || this.app.game) return; if (this.vis) return this.freeLobby(L); const a = this.app, h = !!a.host;
    this.room2(L, { redo: true, extra: h && a.ref?.method === 'auto' && L.players.some(p => p.conn && !p.calib?.ok) ? '<p>Quem falta alinhar encosta o celular em cima do seu, apontando para o mesmo lado. Depois vocês andam dois passos juntos.</p>' : '' });
  }
  /* sala com a câmera aberta, igual em todos os modos: convidado avisa que está pronto, só o dono inicia */
  room2(L, { live, extra = '', reg, redo }) {
    const a = this.app, h = !!a.host, on = L.players.filter(p => p.conn), me = on.find(p => p.id === a.id), no = h ? a.host.blocked() : null, own = on.find(p => p.host), st = p => p.ready ? ['ok', p.host ? 'dono da sala' : 'pronto'] : ['no', p.calib?.ok ? 'câmera aberta, falta o OK' : p.host ? 'dono da sala, abrindo a câmera' : 'falta abrir a câmera'];
    const title = h ? no ? 'Sua sala' : 'Todos prontos' : me?.ready ? 'Você está pronto' : 'Tudo certo para jogar?', y = this.sheet.querySelector('.panel')?.scrollTop || 0;
    this.show(`<h3>${title}</h3>${live ? '<p id="live"></p>' : ''}<div class="rows">${on.map(p => `<div class="row"><b></b><small class="${st(p)[0]}">${st(p)[1]}</small>${reg && p !== me ? `<button class="btn c ${p.looks?.length ? '' : 'pri'}" data-lk="${p.id}">${p.looks?.length ? 'Registrar de novo' : 'Registrar'}</button>` : ''}</div>`).join('')}</div>
      ${h ? `<button class="btn pri c" id="go" ${no ? 'disabled' : ''}>Iniciar partida</button><p id="why"></p>${no && live && !a.host.blocked(true) ? '<button class="btn c" id="skp">Iniciar sem registrar</button>' : ''}<p>Código da sala: <b>${a.code}</b></p>` : `<button class="btn c ${me?.ready ? '' : 'pri'}" id="rdy" ${me?.calib?.ok ? '' : 'disabled'}>${me?.ready ? 'Não estou pronto' : 'Estou pronto'}</button><p id="why"></p>`}${extra}
      ${redo ? '<div class="two"><button class="btn c" id="rc">Refazer</button><button class="btn c" id="lb">Fechar a câmera</button></div>' : '<button class="btn c" id="lb">Fechar a câmera</button>'}`);
    this.sheet.querySelector('.panel').scrollTop = y; this.sheet.querySelectorAll('.row b').forEach((e, i) => e.textContent = on[i].name + (on[i] === me ? ' (você)' : ''));
    $('#why').textContent = h ? no || 'Só você pode iniciar.' : !me?.calib?.ok ? 'O dono da sala refez o alinhamento. Toque em Refazer.' : me.ready ? `Esperando ${own?.name || 'o dono da sala'} iniciar.` : 'Toque em Estou pronto. Só o dono da sala inicia a partida.';
    if ($('#skp')) $('#skp').onclick = () => { const b = a.host.tryStart(true); if (b) a.toast(b); }; if ($('#go')) $('#go').onclick = () => { const b = a.host.tryStart(); if (b) a.toast(b); }; if ($('#rdy')) $('#rdy').onclick = () => a.link.send({ k: 'me', ready: !me?.ready });
    $('#lb').onclick = () => { this.wait = false; a.exitAR(); }; if ($('#rc')) $('#rc').onclick = () => { this.wait = false; a.recal(); };
    const v = this.vis; this.sheet.querySelectorAll('[data-lk]').forEach(b => b.onclick = () => { a.regLook(b.dataset.lk); });
  }
  setMap() { }
  end() { this.wait = false; this.tick = null; this.reticle(false); const r = this.res; this.res = null; r?.(null); }
  dispose() { this.dead = true; this.vis?.dispose(); if (this.app.vision === this.vis) this.app.vision = null; this.room?.dispose(); this.cal?.stopMarker(); this.end(); this.mapper?.dispose(); this.cal?.dispose(); this.scene?.traverse(o => { if (o.isLight) o.dispose?.(); }); }
}
