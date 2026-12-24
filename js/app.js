// Direção do aplicativo: telas, fluxo de sala, entrada em RA e ciclo de partida.
import * as THREE from 'three';
import { CHARS, FACES, charOf, profile as P, save, level, levelOf, xpFor, rankOf, unlocked, UNIFORMS, ACH, record, PRICES, owns, priceOf, buy, backup, readBackup, restore } from './profile.js';
import { WEAPONS, ATTACHMENTS, resolveWeapon } from './sim/weapons.js';
import { loadWeaponAssets } from './art/weapons3d.js';
import { loadSoldierAssets, createSoldier } from './art/soldiers.js';
import { createViewModel } from './art/viewmodel.js';
import { createFX } from './art/fx.js';
import { createAudio } from './art/audio.js';
import { Stage } from './ui/stage.js';
import { ARFlow } from './ui/arflow.js';
import { Game, MODES } from './game.js';
import { HostServer, isFree } from './host.js';
import { HostNet, ClientNet, cleanCode } from './net/net.js';
import { probe, loadXR8, askMotion } from './ar/session.js';

const $ = s => document.querySelector(s), ui = $('#ui'), sheet = $('#sheet');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const BACK = '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>';
const DIFF = ['Muito fácil', 'Fácil', 'Normal', 'Difícil', 'Muito difícil'];
const app = window.__app = { caps: {}, cfg: { mode: 'survival', difficulty: 1, timeLimit: 300 }, multi: false, screen: 'boot' };
let toastT; export const toast = m => { const t = $('#toast'), ov = $('#overlay'); (ov.hidden ? document.body : ov).append(t); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3200); };
app.toast = toast;

/* ---------- renderizador único ---------- */
const renderer = app.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
$('#view').append(renderer.domElement);
const Q = { low: 1, mid: 1.5, high: 2 };
app.pr = () => Math.min(devicePixelRatio, Q[P.settings.quality] || (matchMedia('(pointer:coarse)').matches ? 1.35 : 1.75));
const fit = () => { if (!app.session) { renderer.setPixelRatio(app.pr()); renderer.setSize(innerWidth, innerHeight, false); } }; addEventListener('resize', fit); fit();
let lastT = 0; const loop = t => { app.raf = requestAnimationFrame(loop); const dt = Math.min(.1, (t - lastT) / 1000 || .016); lastT = t; if (app.stage && !app.session) try { app.stage.frame(dt); } catch (e) { console.error(e); } };
const loopOn = () => { cancelAnimationFrame(app.raf); app.raf = requestAnimationFrame(loop); };

/* ---------- telas ---------- */
const head = (t, to = 'home') => `<div class="hd"><button data-go="${to}" aria-label="Voltar">${BACK}</button><h2>${t}</h2></div>`;
const seg = (k, list, v) => `<div class="seg">${list.map(([id, n, dis]) => `<button data-set="${k}" data-v="${id}" class="${String(id) === String(v) ? 'sel' : ''}" ${dis ? 'disabled' : ''}>${n}</button>`).join('')}</div>`;
const pts = n => `${n.toLocaleString('pt-BR')} pontos`;
const uniName = id => UNIFORMS.find(u => u.id === id)?.name || UNIFORMS[0].name;
const shop = (k, id) => { const c = priceOf(k, id), d = c - P.coins; return d > 0 ? `<button class="btn" disabled>Faltam ${pts(d)}</button>` : `<button class="btn pri c" data-act="buy" data-k="${k}" data-id="${id}">Comprar por ${pts(c)}</button>`; };
const S = {
  home() {
    const l = level(), a = xpFor(l), b = xpFor(l + 1);
    return `<div class="home"><div><h1>Phantom<br>Arena</h1><p class="sub">Combate tático em realidade aumentada, na sua sala.</p><p class="note">Versão 9</p></div>
    <div><button class="who" data-go="profile"><span><b>${esc(P.name || 'Operador')}</b><small>Nível ${l}, ${rankOf(l)}, ${pts(P.coins)}</small></span><span class="bar"><i style="transform:scaleX(${Math.min(1, (P.xp - a) / (b - a))})"></i></span></button>
    <div class="acts"><button class="btn pri" data-go="solo">Jogar contra bots</button><button class="btn" data-go="create">Criar partida</button><button class="btn" data-go="join">Entrar</button></div>
    <div class="nav"><button data-act="kit">Personagem</button><button data-go="armory">Arsenal</button><button data-go="gear">Equipamento</button><button data-go="settings">Ajustes</button></div></div></div>`;
  },
  /* escolha de quem você é: nome, personagem, máscara, cor e arma. Abre sozinha na primeira vez */
  kit() {
    const l = P.loadout, k = app.kt ||= { tab: 'c' }, first = !P.setup, T = { c: 'Personagem', m: 'Máscara', u: 'Cor da roupa', w: 'Arma' }, FL = { c: 'char', m: 'face', u: 'uniform', w: 'primary' }, f = FL[k.tab], cur = k[k.tab] ||= l[f], C = charOf(k.c || l.char);
    const st = (id, p) => owns(k.tab, id) ? l[f] === id ? 'em uso' : 'liberado' : pts(p), opt = (id, n, p, pic = '') => `<button class="opt ${pic ? 'sw' : ''} ${cur === id ? 'sel' : ''}" data-set="kt-${k.tab}" data-v="${id}">${pic}<span><b>${n}</b><small>${st(id, p)}</small></span></button>`;
    const img = n => `<img src="assets/soldiers/x/t_${n}.webp" alt="" loading="lazy">`, chars = (g, n) => `<p class="lab">${n}</p><div class="opts kit pic">${CHARS.filter(c => c.g === g).map(c => opt(c.id, c.name, c.price, img(c.id))).join('')}</div>`;
    const body = k.tab === 'c' ? chars('m', 'Mulheres') + chars('h', 'Homens') + chars('c', 'Rosto coberto') : k.tab === 'm' ? `${C.noFace ? `<p class="note">${C.name} já usa máscara de ar. A sua escolha aparece nos outros personagens.</p>` : ''}<div class="opts kit pic">${FACES.map(x => opt(x.id, x.name, x.price, img('m_' + x.id))).join('')}</div>`
      : k.tab === 'u' ? `<div class="opts kit">${UNIFORMS.map(x => opt(x.id, x.name, x.price, `<i style="background:linear-gradient(135deg,${x.c.map((c, i) => `${c} ${i * 100 / x.c.length}% ${(i + 1) * 100 / x.c.length}%`).join(',')})"></i>`)).join('')}</div>`
      : `<div class="opts kit">${Object.values(WEAPONS).filter(w => w.id !== 'pistol').map(w => opt(w.id, w.cat, PRICES[w.id])).join('')}</div><p class="note">Você leva também a pistola. Miras e acessórios ficam no Arsenal.</p>`;
    return `<div class="page see">${first ? '<div class="hd"><h2>Seu soldado</h2></div>' : head('Seu soldado', 'back').replace('data-go="back"', 'data-act="kitok"')}<div class="gap3d"></div>${first ? name() : ''}
    <div class="seg tabs">${Object.entries(T).map(([id, n]) => `<button data-set="ktab" data-v="${id}" class="${k.tab === id ? 'sel' : ''}">${n}</button>`).join('')}</div>${body}
    <div class="cta stick">${owns(k.tab, cur) ? '' : shop(k.tab, cur)}<button class="btn ${owns(k.tab, cur) ? 'pri' : ''}" data-act="kitok">${first ? 'Salvar e continuar' : 'Pronto'}</button></div><p class="note">Você tem <b>${pts(P.coins)}</b>. Vitória vale 100, partida concluída 30, cada eliminação 5.</p>${first ? '<p class="note">Já tem um usuário em outro celular? <button data-go="profile" style="text-decoration:underline;min-height:44px">Trazer meu usuário</button></p>' : ''}</div>`;
  },
  solo() { return `<div class="page">${head('Contra bots')}${modes('solo')}<p class="lab">Dificuldade</p>${seg('difficulty', DIFF.map((n, i) => [i, n]), app.cfg.difficulty)}${time()}
    <div class="cta"><button class="btn pri" data-act="solo-ar" ${app.caps.camera && app.caps.secure ? '' : 'disabled'}>Jogar com a câmera</button><button class="btn" data-act="solo-sim">Treinar sem câmera</button></div>${capNote()}</div>`; },
  create() { return `<div class="page">${head('Criar partida')}${name()}${modes('multi')}<p class="lab">Dificuldade dos bots</p>${seg('difficulty', DIFF.map((n, i) => [i, n]), app.cfg.difficulty)}${['ffa', 'team', 'infection', 'objective'].includes(app.cfg.mode) ? `<p class="lab">Bots na partida</p>${seg('bots', [[0, 'Nenhum'], [2, '2'], [4, '4'], [6, '6']], app.cfg.bots || 0)}` : ''}${time()}
    <div class="cta"><button class="btn pri" data-act="host">Abrir sala</button></div><p class="note">Partidas presenciais: todos no mesmo ambiente e, de preferência, na mesma rede Wi‑Fi. Este aparelho será o anfitrião. Mantenha o jogo aberto nele.</p></div>`; },
  join() { return `<div class="page">${head('Entrar em partida')}${name()}<p class="lab">Código da sala</p><input class="fld code" id="code" maxlength="6" autocomplete="off" autocapitalize="characters" spellcheck="false" value="${esc(app.code || '')}">
    <div class="cta"><button class="btn pri" data-act="join">Entrar na sala</button></div><p class="note">O código aparece no aparelho de quem criou a partida.</p></div>`; },
  lobby() {
    const L = app.lob, host = !!app.host, me = L?.players.find(p => p.id === app.id), tm = app.cfg.mode === 'team', ok = me?.calib?.ok;
    return `<div class="page">${head('Sala', 'leave')}<div class="two"><div><div class="qr"><div id="qr"></div><div><small class="note">Código</small><br><b>${app.code}</b></div></div>
    <div class="cta" style="margin-top:8px"><button class="btn" data-act="share">Enviar convite</button></div><p class="note">Todos no mesmo ambiente e, de preferência, na mesma rede Wi‑Fi.</p></div><div>
    <p class="lab" style="margin-top:0">${MODES[app.cfg.mode].name}, ${DIFF[app.cfg.difficulty].toLowerCase()}</p>
    <div class="rows">${(L?.players || []).map(p => `<div class="row"><b>${esc(p.name)}${p.id === app.id ? ' (você)' : ''}<br><small>${charOf(p.chr).name}, ${WEAPONS[p.gun]?.cat.toLowerCase() || ''}</small></b><small>${tm ? 'Equipe ' + esc(p.team) + ', ' : ''}<span class="${p.calib?.ok ? 'ok' : 'no'}">${!p.conn ? 'sem sinal' : p.calib?.ok ? app.cfg.free ? 'pronto' : 'alinhado' : app.cfg.free ? 'falta abrir a câmera' : p.calib?.err > .2 ? `desalinhado ${Math.round(p.calib.err * 100)} cm` : 'falta alinhar'}</span></small></div>`).join('')}</div>
    <div class="cta" style="margin-top:8px"><button class="btn" data-act="kit" ${L?.phase === 'live' ? 'disabled' : ''}>Trocar personagem e arma</button></div>
    ${tm ? `<p class="lab">Sua equipe</p>${seg('team', [['A', 'Equipe A'], ['B', 'Equipe B']], me?.team)}` : ''}
    ${host && !app.cfg.free ? `<p class="lab">Ambiente</p><div class="rows"><div class="row"><b>${L?.hasMap ? 'Mapeado' : 'Ainda não mapeado'}</b><small>${L?.hasMap ? app.host.map.walls.length + ' paredes, ' + app.host.map.boxes.length + ' objetos' : 'reconhecido pela câmera ao abrir'}</small></div></div>` : ''}
    <div class="cta"><button class="btn ${ok ? '' : 'pri'}" data-act="calib">${app.cfg.free ? 'Abrir a câmera' : ok ? 'Refazer alinhamento' : host ? 'Abrir a câmera' : 'Alinhar com o anfitrião'}</button>
</div>
    <p class="note">${app.cfg.free ? (L?.phase === 'live' ? 'A partida já começou. Abra a câmera para entrar.' : host ? 'Abra a câmera. Quando todos estiverem prontos, só você inicia a partida.' : 'Abra a câmera e toque em Estou pronto. O dono da sala inicia a partida.') : host ? 'Abra a câmera. Quando todos estiverem prontos, só você inicia a partida.' : !L?.ref ? 'Aguarde o anfitrião abrir a câmera.' : ok ? 'Aguardando o anfitrião iniciar.' : L.ref.method === 'auto' ? 'Fique ao lado do anfitrião: os dois celulares vão se alinhar encostados.' : 'Use os mesmos pontos do anfitrião.'}</p></div></div></div>`;
  },
  armory() {
    const w = app.aw ||= P.loadout.primary, W = WEAPONS[w], c = P.loadout.custom[w] ||= {}, r = resolveWeapon(w, c), on = owns('w', w);
    const bar = (n, v) => `<span>${n}</span><span class="bar"><i style="transform:scaleX(${Math.max(.04, Math.min(1, v)).toFixed(2)})"></i></span>`, slot = w === 'pistol' ? 'secondary' : 'primary', eq = P.loadout[slot] === w;
    const sl = { optic: 'Mira', grip: 'Empunhadura', mag: 'Carregador', finish: 'Acabamento' };
    return `<div class="page see">${head('Arsenal')}<div class="gap3d"></div>${seg('aw', Object.values(WEAPONS).map(x => [x.id, x.cat]), w)}
    <div class="row" style="background:none;padding:14px 0"><b style="font-size:28px">${W.name}</b>${on ? eq ? '<small class="ok">Equipada</small>' : `<button class="btn" data-act="equip">Equipar</button>` : `<small>${pts(PRICES[w])}</small>`}</div>${on ? '' : `<div class="cta">${shop('w', w)}</div>`}
    <div class="spec">${bar('Dano', r.dmg * r.pellets / 120)}${bar('Cadência', r.rpm / 900)}${bar('Precisão', 1 - r.spreadAds / .02)}${bar('Controle', 1 - r.recoil.pitch / .05)}${bar('Alcance', r.range / 120)}${bar('Recarga', 1 - r.reload / 5)}</div><p class="note">${r.mag} tiros por carregador, recarga em ${r.reload.toFixed(1).replace('.', ',')} s</p>
    ${Object.entries(sl).map(([k, n]) => `<p class="lab">${n}</p>${seg('att-' + k, ATTACHMENTS[k].map(x => [x.id, x.name + (unlocked(x) ? '' : `, nv. ${x.unlockLevel}`), !unlocked(x) || !on]), c[k] || ATTACHMENTS[k][0].id)}`).join('')}</div>`;
  },
  gear() {
    const G = app.vm?.GLOVES || [], l = P.loadout, it = (k, L) => seg(k, L.map(x => [x.id, x.name + (unlocked(x) ? '' : `, nv. ${x.unlockLevel}`), !unlocked(x)]), l[k]);
    return `<div class="page see">${head('Equipamento')}<div class="gap3d"></div><p class="lab">Luvas</p>${it('gloves', G)}<p class="lab">Relógio de pulso</p>${seg('watch', [['1', 'Usar'], ['', 'Sem relógio']], l.watch ? '1' : '')}</div>`;
  },
  profile() {
    const s = P.stats, l = level(), n = (v, t) => `<div><b>${v}</b><small>${t}</small></div>`;
    return `<div class="page">${head('Perfil')}${name()}<p class="lab">Nível ${l}, ${rankOf(l)}</p><div class="bar"><i style="transform:scaleX(${(P.xp - xpFor(l)) / (xpFor(l + 1) - xpFor(l))})"></i></div><p class="note">${P.xp} XP. Próximo nível em ${xpFor(l + 1) - P.xp} XP.</p>
    <p class="lab">${pts(P.coins)}</p><p class="note">Use os pontos para comprar personagens, máscaras, roupas e armas. Vitória vale 100, partida concluída 30, cada eliminação 5.</p>
    <p class="lab">Seu usuário</p><p class="note">Fica salvo neste navegador: nome, nível, pontos, personagens, armas e roupas. Guarde uma cópia para usar em outro celular ou recuperar se os dados do navegador forem apagados.</p>
    <div class="cta"><button class="btn" data-act="bkp">Guardar cópia</button></div><p class="lab">Trazer um usuário salvo</p><input class="fld" id="bk" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Cole aqui o link da cópia"><div class="cta"><button class="btn" data-act="rst">Trazer usuário</button></div>
    <p class="lab">Estatísticas</p><div class="st">${n(s.matches, 'Partidas')}${n(s.wins, 'Vitórias')}${n(s.kills, 'Eliminações')}${n(s.deaths ? (s.kills / s.deaths).toFixed(1).replace('.', ',') : s.kills, 'Elim. por baixa')}${n(s.shots ? Math.min(100, Math.round(s.hits / s.shots * 100)) + '%' : '0%', 'Precisão')}${n(s.bestWave, 'Melhor onda')}</div>
    <p class="lab">Conquistas</p><div class="rows">${ACH.map(a => `<div class="row"><span><b>${a[1]}</b><br><small>${a[2]}</small></span>${P.ach.includes(a[0]) ? '<span class="ok">Concluída</span>' : ''}</div>`).join('')}</div>
    <p class="lab">Últimas partidas</p>${P.history.length ? `<div class="rows">${P.history.slice(0, 15).map(h => `<div class="row"><span><b>${MODES[h.mode]?.name || h.mode}</b><br><small>${new Date(h.at).toLocaleDateString('pt-BR')}, ${h.kills} elim., ${h.deaths} baixas</small></span><small>+${h.xp} XP</small></div>`).join('')}</div>` : '<p class="note">Nenhuma partida concluída ainda.</p>'}</div>`;
  },
  restore() {
    const f = app.bk, n = o => `<div class="row"><b>${esc(o.name || 'Operador')}</b><small>Nível ${levelOf(o.xp)}, ${pts(o.coins)}, ${o.stats.wins} vitórias</small></div>`;
    return `<div class="page">${head('Trazer usuário')}<p class="lab">Usuário da cópia</p><div class="rows">${n(f)}</div><p class="lab">Usuário deste celular, que será substituído</p><div class="rows">${n(P)}</div>
    <div class="cta"><button class="btn pri" data-act="rstok">Usar o da cópia</button><button class="btn" data-go="home">Manter o atual</button></div></div>`;
  },
  settings() {
    const s = P.settings, c = app.caps;
    return `<div class="page">${head('Ajustes')}<p class="lab">Rastreamento</p>${seg('s-tracking', [['auto', 'Automático'], ['webxr', 'WebXR', !c.webxr], ['slam', 'Visual (SLAM)', !c.slam], ['gyro', 'Giroscópio', !c.gyro]], s.tracking)}<p class="note">Automático escolhe o melhor modo do aparelho. O giroscópio só acompanha rotação: jogue parado no lugar.</p>
    <p class="lab">Altura do celular ao jogar</p>${seg('s-height', [[1.2, '1,20 m'], [1.35, '1,35 m'], [1.45, '1,45 m'], [1.6, '1,60 m']], s.height)}<p class="lab">Qualidade gráfica</p>${seg('s-quality', [['auto', 'Automática'], ['low', 'Baixa'], ['mid', 'Média'], ['high', 'Alta']], s.quality)}
    <p class="lab">Volume</p>${seg('s-volume', [[0, 'Mudo'], [.4, 'Baixo'], [.8, 'Médio'], [1, 'Alto']], s.volume)}<p class="lab">Botão de mira</p>${seg('s-aimHold', [['', 'Tocar para alternar'], ['1', 'Segurar para mirar']], s.aimHold ? '1' : '')}<p class="lab">Vibração</p>${seg('s-haptics', [['1', 'Ligada'], ['', 'Desligada']], s.haptics ? '1' : '')}<p class="lab">Contorno dos obstáculos na partida</p>${seg('s-occDebug', [['1', 'Mostrar'], ['', 'Ocultar']], s.occDebug ? '1' : '')}
    <p class="lab">Privacidade</p><p class="note">A imagem da câmera é processada só neste aparelho. Nada é gravado nem enviado. Entre os aparelhos circulam apenas posição, disparos, vida, pontuação, o mapa simplificado do ambiente e, com três ou mais jogadores, as cores da roupa em números, para saber quem é quem. O progresso fica salvo neste navegador.</p>
    <p class="lab">Créditos</p><p class="note"><a href="assets/CREDITS.md" target="_blank" style="color:inherit">Modelos, sons e bibliotecas</a>. Rastreamento visual: XR Engine © 2026 Niantic Spatial, Inc., <a href="vendor/xr8/LICENSE" target="_blank" style="color:inherit">licença e isenção de garantias</a>.</p></div>`;
  },
};
const modes = k => `<p class="lab">Modo</p><div class="opts">${Object.entries(MODES).filter(([, m]) => m[k]).map(([id, m]) => `<button class="opt ${app.cfg.mode === id ? 'sel' : ''}" data-set="mode" data-v="${id}"><b>${m.name}</b><small>${m.d}</small></button>`).join('')}</div>`;
const time = () => `<p class="lab">Duração</p>${seg('timeLimit', [[180, '3 min'], [300, '5 min'], [600, '10 min']], app.cfg.timeLimit)}`;
const name = () => `<p class="lab">Seu codinome</p><input class="fld" id="name" maxlength="16" autocomplete="off" value="${esc(P.name)}" placeholder="Operador">`;
const capNote = () => { const c = app.caps; return `<p class="note ${c.camera ? '' : 'warn'}">${!c.secure ? 'A câmera exige conexão segura (https).' : !c.camera ? 'Este navegador não oferece acesso à câmera.' : c.webxr ? 'Este aparelho tem WebXR: movimento completo e, quando disponível, profundidade real.' : c.slam ? 'Rastreamento visual do ambiente pela câmera.' : 'Rastreamento por giroscópio: jogue parado, girando o corpo.'}</p>`; };

app.go = (s) => {
  if (s === 'leave') { leave(); s = 'home'; } if (s === 'back') s = app.back || 'home'; if (s === 'home' && !P.setup) s = 'kit';
  if (s === 'kit' && app.screen !== 'kit') app.kt = null; // a prévia começa sempre no que está em uso
  const same = app.screen === s, y = ui.scrollTop; app.screen = s; if (s === 'create' && !MODES[app.cfg.mode].multi) app.cfg.mode = 'ffa'; if (s === 'solo' && !MODES[app.cfg.mode].solo) app.cfg.mode = 'survival';
  ui.innerHTML = S[s](); ui.scrollTop = same ? y : 0; ui.hidden = false;
  const l = P.loadout; if (app.stage) app.stage.side = s === 'kit'; if (app.stage) if (s === 'armory') app.stage.weapon(app.aw, l.custom[app.aw]); else if (s === 'gear') app.stage.hands(app.vm, l.primary, l.custom[l.primary], l); else { app.stage.zoomFace = s === 'kit' && app.kt?.tab === 'm'; const k = s === 'kit' && app.kt || {}; app.stage.home({ ...l, primary: k.w || l.primary, uniform: k.u || l.uniform, char: k.c || l.char, face: k.m || l.face }); }
  if (s === 'lobby') qr();
};
const redraw = s => { if (app.screen === s && !app.session && !app.flow && !app.opening) app.go(s); }; // com a câmera abrindo, a sala não pode voltar por cima
const inviteUrl = () => { const u = new URL(location.href); u.search = ''; u.hash = ''; u.searchParams.set('sala', app.code); return u.href; };
async function qr() { try { if (!window.qrcode) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/qrcode.js'; s.onload = ok; s.onerror = no; document.head.append(s); }); const q = window.qrcode(0, 'M'); q.addData(inviteUrl()); q.make(); const e = $('#qr'); if (e) e.innerHTML = q.createSvgTag({ cellSize: 4, margin: 8, scalable: true }); } catch (e) { console.warn(e); } }

ui.addEventListener('input', e => { if (e.target.id === 'name') { P.name = e.target.value.replace(/[<>&"]/g, '').slice(0, 16); save(); } if (e.target.id === 'code') { e.target.value = app.code = cleanCode(e.target.value); } });
ui.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return; app.audio?.ui('click');
  const { go, act, set, v } = b.dataset; if (go) return app.go(go); if (act) { if (act === 'calib' || act === 'solo-ar') askMotion().catch(() => { }); return ACT[act](b); } // o iPhone só pergunta sobre os sensores dentro do toque
  if (set) {
    if (set === 'team') return app.link?.send({ k: 'me', team: v });
    if (set === 'ktab') { app.kt.tab = v; app.screen = null; app.kt = { ...app.kt }; const k = app.kt; for (const [i, f] of [['c', 'char'], ['m', 'face'], ['u', 'uniform'], ['w', 'primary']]) if (k[i] && !owns(i, k[i])) k[i] = P.loadout[f]; app.screen = 'kit'; }
    else if (set.startsWith('kt-')) pick(set[3], v);
    else if (set === 'aw') app.aw = v; else if (set.startsWith('att-')) P.loadout.custom[app.aw][set.slice(4)] = v;
    else if (set.startsWith('s-')) { const k = set.slice(2); P.settings[k] = ['height', 'volume'].includes(k) ? +v : ['haptics', 'occDebug', 'aimHold'].includes(k) ? !!v : v; if (app.audio) app.audio.volume = P.settings.volume; fit(); }
    else if (set === 'gloves') P.loadout[set] = v; else if (set === 'watch') P.loadout.watch = !!v;
    else app.cfg[set] = ['difficulty', 'timeLimit', 'bots'].includes(set) ? +v : v;
    save(); app.go(app.screen);
  }
});
for (const n of ['touchend', 'pointerup', 'click', 'keydown']) addEventListener(n, () => app.audio?.unlock(), true); // no iPhone só o fim do toque libera som; // o iOS suspende o som após ligações e troca de aplicativo
const guard = f => async b => { if (app.busy) return; app.busy = true; try { await f(b); } catch (e) { console.error(e); toast(e.message || 'Algo deu errado. Tente de novo.'); if (app.session && !app.game) exitAR(); } finally { app.busy = false; } };
/* escolha na loja: mostra sempre; só passa a usar o que já é do jogador. Trocar de personagem traz a roupa dele */
const pick = (k, id) => {
  const l = P.loadout, t = app.kt ||= { tab: k }; t[k] = id; if (owns(k, id)) l[{ c: 'char', m: 'face', u: 'uniform', w: 'primary' }[k]] = id;
  if (k === 'c') { const u = charOf(id).uni; t.u = u; if (owns(k, id)) l.uniform = owns('u', u) ? u : 'orig'; }
};
const takeBackup = t => { const f = readBackup(t); if (!f) return toast('Essa cópia não é válida ou está incompleta.'); app.bk = f; app.go('restore'); };
const ACT = {
  kit() { app.back = app.screen; app.go('kit'); },
  kitok() { P.setup = true; save(); if (app.link) { if (app.lob?.phase !== 'live') { app.sent = structuredClone(P.loadout); app.link.send({ k: 'me', loadout: app.sent }); } } app.go('back'); },
  buy(b) {
    const { k, id } = b.dataset; if (!buy(k, id)) return toast('Pontos insuficientes.');
    pick(k, id); save(); app.audio?.ui('confirm'); toast(`${{ w: WEAPONS, u: UNIFORMS, c: CHARS, m: FACES }[k][id]?.cat || { u: UNIFORMS, c: CHARS, m: FACES }[k].find(x => x.id === id).name}: comprado e em uso.`); app.go(app.screen);
  },
  bkp: guard(async () => {
    const u = new URL(location.href); u.search = ''; u.hash = 'perfil=' + backup(); if (navigator.share) try { return await navigator.share({ title: 'Meu usuário do Phantom Arena', text: u.href }); } catch (e) { if (e.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(u.href); toast('Link copiado. Guarde em um lugar seguro.'); } catch { $('#bk').value = u.href; $('#bk').select(); toast('Copie o link do campo abaixo.'); }
  }),
  rst() { takeBackup($('#bk').value.trim()); },
  rstok() { restore(app.bk); app.bk = null; app.aw = null; toast('Usuário carregado.'); app.go(app.code && !app.link ? 'join' : 'home'); },
  equip() { P.loadout[app.aw === 'pistol' ? 'secondary' : 'primary'] = app.aw; save(); app.go('armory'); },
  'solo-ar': guard(() => solo(P.settings.tracking)), 'solo-sim': guard(() => solo('sim')),
  host: guard(async () => {
    app.cfg.free = isFree(app.cfg) && P.settings.tracking !== 'sim'; toast('Abrindo sala'); const net = new HostNet(); app.code = await net.open(); app.multi = true;
    app.host = new HostServer({ net, cfg: app.cfg }); attach(app.host.local()); app.go('lobby');
  }),
  join: guard(async () => {
    app.code = cleanCode(app.code); if (app.code.length !== 6) throw new Error('Digite os 6 caracteres do código.');
    toast('Procurando a sala'); const c = new ClientNet(app.code); app.multi = true; app.host = null;
    c.onState = s => { if (s === 'on' && app.link) hello(); else if (s === 'lost') toast('Conexão perdida. Reconectando'); else if (s === 'dead') { toast('Não foi possível reconectar.'); endAll(); } };
    await c.connect(); attach(c); app.go('lobby');
  }),
  async share() { const u = inviteUrl(), t = `Entre na minha partida do Phantom Arena. Código: ${app.code}`; try { if (navigator.share) await navigator.share({ title: 'Phantom Arena', text: t, url: u }); else { await navigator.clipboard.writeText(u); toast('Link copiado'); } } catch { } },
  calib: guard(async () => { const free = app.cfg.free; if (!free && !app.host && !app.lob?.ref) throw new Error('Aguarde o anfitrião abrir a câmera.'); await enterAR(free ? 'gyro' : P.settings.tracking); if (!app.link) return exitAR(); await flow(); }),
};

/* ---------- sessão / protocolo ---------- */
/* guarda a roupa de um jogador: quatro leituras em dois segundos, da mesma pessoa no centro da câmera */
app.regLook = async id => {
  const v = app.vision, t = v?.center(); if (!t) return toast('Aponte a câmera para a pessoa e tente de novo.'); const n = app.lob?.players.find(p => p.id === id)?.name || 'Jogador'; toast(`Registrando ${n}. Continue apontando.`);
  for (let i = 0; i < 4; i++) { if (i) await new Promise(r => setTimeout(r, 550)); if (app.vision !== v || !v.tracks.includes(t)) break; app.link?.send({ k: 'look', id, look: [...t.look], first: !i }); } if (app.vision === v) toast(`${n}: registro pronto.`);
};
const hello = () => app.link.send({ k: 'hello', token: P.session, name: P.name || 'Operador', level: level(), loadout: app.sent = structuredClone(P.loadout), calib: app.calib || null });
function setCalib(c) { app.calib = c; app.link?.send({ k: 'me', calib: c || { ok: false } }); }
// nada que venha da rede é usado sem conferência de tipo
function okCfg(c) { const o = {}, n = (k, a, b) => { if (Number.isFinite(c?.[k])) o[k] = Math.max(a, Math.min(b, c[k])); }; if (typeof c?.mode === 'string' && Object.hasOwn(MODES, c.mode)) o.mode = c.mode; n('difficulty', 0, 4); n('timeLimit', 30, 3600); n('bots', 0, 8); if (typeof c?.free === 'boolean') o.free = c.free; return o; }
function attach(link) { app.link = link; link.onMessage = onMsg; hello(); }
function onMsg(m) {
  switch (m.k) {
    case 'welcome': app.id = m.id; Object.assign(app.cfg, okCfg(m.cfg)); app.map = m.map; app.ref = m.ref;
      if (app.game) { // voltou depois que a partida acabou: mostra o resultado ou retorna à sala
        app.game.myId = m.id; if (m.phase === 'ended' && m.result) { if (!app.shown) result(m.result); } else if (m.phase === 'lobby') { stopGame(); sheet.innerHTML = ''; app.flow?.waiting(); }
      } break;
    case 'hp': if ([...(m.p || []), ...(m.q || [])].filter(Number.isFinite).length === 7) app.hp = { p: m.p, q: m.q, at: performance.now() }; break;
    case 'away': if (app.game) app.game.away = !!m.on; break;
    case 'lobby': app.lob = m; app.ref = m.ref; if (!app.host) Object.assign(app.cfg, okCfg(m.cfg)); if (app.game) app.game.looks = looks(m); redraw('lobby'); app.flow?.onLobby(m); break;
    case 'map': app.map = m.map; if (app.game) app.game.setMap(m.map); break;
    case 'start': app.map = m.map; Object.assign(app.cfg, okCfg(m.cfg)); if (app.session && app.calib) play(); else toast(app.cfg.free ? 'A partida começou. Abra a câmera para entrar.' : 'A partida começou. Alinhe o aparelho para entrar.'); break;
    case 'full': toast('A sala está cheia (8 jogadores).'); endAll(); break;
    case 'closed': toast('O anfitrião encerrou a sala.'); endAll(); break;
    case 'result': result(m.r); break;
    case 'relobby': stopGame(); if (app.session) app.flow?.waiting(); else app.go('lobby'); break;
    default: app.game?.onMsg(m);
  }
}
async function assets() {
  if (app.loaded) return; $('#overlay').hidden = false; sheet.className = 'full'; sheet.innerHTML = '<div class="panel"><h2>Preparando o equipamento</h2><div class="bar" id="ldb"><i></i></div><p>Só na primeira vez. Depois fica guardado no aparelho.</p></div>';
  try { await app.loadP; } catch { throw new Error('Não foi possível baixar os modelos. Verifique a internet e recarregue a página.'); } finally { sheet.innerHTML = ''; }
}
function safety() {
  if (P.safety) return Promise.resolve();
  return new Promise((ok, no) => {
    $('#overlay').hidden = false; sheet.className = 'full'; sheet.innerHTML = `<div class="panel"><h2>Antes de jogar</h2><p><b>Câmera:</b> usada para mostrar seu ambiente e posicionar os adversários virtuais. A imagem fica no aparelho e não é gravada.</p><p><b>Espaço:</b> jogue só em ambiente privado e seguro, longe de escadas, vidros e objetos frágeis. Olhe por onde anda.</p><p><b>Ritmo:</b> ande devagar. Não corra nem faça movimentos bruscos. O jogo não exige velocidade.</p><p><b>Pare</b> se alguém entrar na área ou se o local deixar de ser seguro. Crianças, só com um adulto por perto.</p><div class="two"><button class="btn c" id="sno">Voltar</button><button class="btn pri c" id="sok">Entendi</button></div></div>`;
    $('#sok').onclick = () => { P.safety = true; save(); sheet.innerHTML = ''; ok(); }; $('#sno').onclick = () => { sheet.innerHTML = ''; $('#overlay').hidden = true; no(new Error('Partida cancelada.')); };
  });
}
/* só horizontal: trava onde o navegador permite; onde não permite, a tela .rot bloqueia e a partida pausa */
const portrait = matchMedia('(orientation:portrait) and (pointer:coarse)');
async function landscape() { try { if (!document.fullscreenElement && document.documentElement.requestFullscreen && matchMedia('(pointer:coarse)').matches) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); } catch { } try { await screen.orientation?.lock?.('landscape'); } catch { } }
portrait.addEventListener('change', () => { if (app.game) app.game.setPause(portrait.matches || app.session.state === 'lost', 'tracking'); });
async function enterAR(kind) {
  app.opening = true; try { await safety(); await assets(); } catch (e) { app.opening = false; app.go(app.screen); throw e; }
  if (app.session) { app.opening = false; return; } if (kind === 'sim' || kind === 'gyro') landscape();
  $('#overlay').hidden = false; ui.hidden = true; sheet.className = ''; cancelAnimationFrame(app.raf);
  try { app.flow = new ARFlow(app, kind); await app.flow.open(); prewarm(); } catch (e) { app.session = null; app.opening = false; exitAR(); throw e; } finally { app.opening = false; }
}
async function flow() {
  const F = app.flow, ref = app.ref?.ref || 0; if (!F) return; setCalib(null);
  if (app.cfg.free) { let c; try { c = await F.free(); } catch (e) { exitAR(); throw e; } if (app.flow !== F || app.game) return; if (!c) return exitAR(); setCalib(c); return app.lob?.phase === 'live' || app.host?.phase === 'live' ? play() : F.waiting(); }
  const cal = await F.calibrate(); if (app.flow !== F || app.game) return; if (!cal) return exitAR();
  setCalib({ ...cal, ref });
  if (app.host) { let bt = 0; app.session.addTicker(() => { const n = performance.now(); if (n - bt > (app.host?.net?.relayInUse ? 125 : 60) && app.host && app.multi) { bt = n; app.host.beacon(app.session.playerPose()); } }); const map = cal.method === 'auto' ? await F.scan() : await F.map(app.host.map); if (app.flow !== F || !app.host) return; if (map) app.host.setMap(map); }
  if (app.multi) app.host?.phase === 'live' || app.lob?.phase === 'live' ? play() : app.flow.waiting(); 
}
async function solo(kind) {
  app.multi = false; await enterAR(kind);
  app.host = new HostServer({ cfg: { ...app.cfg } }); attach(app.host.local());
  if (app.session.kind === 'sim') await flow();
  else { const F = app.flow, h = app.host; if (!await F.place()) return; setCalib({ ok: true, method: 'auto', kind: app.session.kind }); const m = await F.scan(); if (app.flow !== F || app.host !== h) return; if (!m) return exitAR(); h.setMap(m); }
  if (app.session) app.host.start();
}
function exitAR() {
  stopGame(); app.wl?.release?.()?.catch?.(() => { }); app.wl = null; if (app.calib) setCalib(null); try { app.session?.stop(); } catch (e) { console.error(e); } app.flow?.dispose(); app.flow = app.session = null; sheet.innerHTML = ''; $('#overlay').hidden = true;
  renderer.setAnimationLoop(null); fit(); loopOn(); if (!app.multi) { app.host = app.link = null; } app.go(app.multi && app.link ? 'lobby' : app.multi ? 'home' : 'solo');
}
app.exitAR = exitAR; app.recal = guard(flow);
function leave() { app.link?.send({ k: 'bye' }); app.host?.close(); const l = app.link; setTimeout(() => l?.close?.(), 200); app.link = app.host = app.lob = app.map = null; app.multi = false; }
function endAll() { const s = app.session; app.link?.close?.(); app.host?.close(); app.link = app.host = app.lob = app.map = null; app.multi = false; if (s) exitAR(); app.go('home'); }
const looks = L => Object.fromEntries((L?.players || []).filter(p => p.looks?.length).map(p => [p.id, p.looks]));
function stopGame() { if (!app.game) return; app.offSt?.(); app.offSt = null; app.game.dispose(); app.fx?.dispose?.(); app.session?.detachViewModel(app.vm.object); app.fx = null; app.game = null; $('#hud').hidden = true; app.stage?.clear(); }
function play() {
  stopGame(); ui.hidden = true; $('#overlay').hidden = false; app.stage?.clear(); sheet.innerHTML = ''; sheet.className = ''; const s = app.session; app.flow.end();
  s.setWorldMap(app.map); s.setOccluderDebug(P.settings.occDebug); $('#hud').hidden = false;
  const l = app.sent || P.loadout; app.vm.setGloves(l.gloves, { watch: l.watch }); app.vm.setUniform(l.uniform, charOf(l.char).arm); app.vm.light = s.light; app.vm.resetTest?.(); s.onRendered = s.kind === 'webxr' ? null : () => app.vm.selfTest?.(renderer); if (app.cfg.free && s.sun) s.sun.castShadow = false; s.attachViewModel(app.vm.object); app.shown = false;
  app.vm.setWeapon(l.secondary, l.custom[l.secondary] || {}, { instant: true }); // prepara a segunda arma na carga, não na primeira troca
  app.fx ||= createFX(s.arenaRoot, s.camera); app.audio.volume = P.settings.volume;
  app.game = new Game({ session: s, camera: s.camera, link: app.link, host: app.host, multi: app.multi, vision: app.cfg.free ? app.vision : null, looks: looks(app.lob), myId: app.id, cfg: { ...app.cfg }, map: app.map, audio: app.audio, vm: app.vm, fx: app.fx, loadout: l, settings: P.settings, onMenu: menu, onFps: tune });
  if (portrait.matches) app.game.setPause(true, 'tracking'); app.t0 = Date.now(); app.offSt = s.onState(st => { const off = st === 'lost' || portrait.matches; if (app.game && app.game.lost !== off) app.game.setPause(off, 'tracking'); });
  if (!app.wl || app.wl.released) try { navigator.wakeLock?.request('screen').then(w => app.wl = w).catch(() => { }); } catch { }
}
/* qualidade dinâmica: baixa a resolução antes de deixar cair a fluidez */
let slow = 0, fast = 0; const LOW = Math.min(1, devicePixelRatio);
const shadowsOff = () => { const s = app.session?.sun; if (s) s.castShadow = false; };
/* tudo o que o combate usa é enviado à placa de vídeo antes de começar, para não travar no primeiro inimigo */
async function prewarm() {
  const s = app.session; if (!s || app.warm === s) return; app.warm = s; const L = [];
  try {
    for (const cls of app.cfg.free ? [] : ['assault', 'scout', 'heavy']) { const o = createSoldier({ cls, weapon: 'assault', team: null, uniform: null, seed: 3 }); o.object.position.set(0, 0, -4); s.arenaRoot.add(o.object); L.push(o); }
    s.scene.traverse(o => { for (const m of [].concat(o.material || [])) for (const k of ['map', 'normalMap', 'roughnessMap', 'aoMap']) if (m[k]?.image) renderer.initTexture(m[k]); });
    await Promise.race([renderer.compileAsync(s.scene, s.camera), new Promise(r => setTimeout(r, 2500))]);
  } catch (e) { console.warn('prewarm', e); } finally { for (const o of L) { o.object.removeFromParent(); o.dispose(); } }
}
function tune(fps) {
  const g = app.game, xs = app.session; if (!g) return; g.low = fps < 32;
  if (P.settings.quality !== 'auto') return;
  if (xs.kind === 'webxr') { slow = fps < 28 ? slow + 1 : 0; fast = fps > 50 ? fast + 1 : 0; const v = xs.vscale || 1; if (slow > 1) { slow = 0; if (v > .55) xs.vscale = Math.max(.5, v * .82); else shadowsOff(); app.fx.setQuality(0); } else if (fast > 16 && v < 1) { fast = 0; xs.vscale = Math.min(1, v * 1.12); } return; }
  slow = fps < 27 ? slow + 1 : 0; fast = fps > 52 ? fast + 1 : 0; const pr = renderer.getPixelRatio();
  if (slow > 1 && pr > LOW) { renderer.setPixelRatio(Math.max(LOW, pr * .82)); slow = 0; app.game.low = true; app.fx.setQuality(0); } else if (fast > 16 && pr < app.pr()) { renderer.setPixelRatio(Math.min(app.pr(), pr * 1.12)); fast = 0; app.game.low = false; app.fx.setQuality(2); }
  if (slow > 2 && pr <= LOW) { shadowsOff(); slow = 0; }
}
function menu() {
  const g = app.game; if (!g || sheet.children.length) return; g.setPause(true, 'menu'); app.session.pauseCamera?.(false);
  sheet.className = 'full'; sheet.innerHTML = `<div class="panel"><h2>Pausa</h2><p>${app.multi ? 'Os outros continuam jogando. Em pausa você não atira nem é atingido, por no máximo 2 minutos.' : 'A partida está parada.'}</p><p class="note" id="diag">${{ webxr: 'WebXR', slam: 'Rastreamento visual', gyro: 'Giroscópio', sim: 'Treino' }[app.session.kind]}, ${Math.round(g.fps || 0)} quadros por segundo${app.vm?.safe ? ', luz simplificada' : ''}, ${app.vision ? `detector ${Math.round(app.vision.ms)} ms, ${app.vision.tracks.length} ${app.vision.tracks.length === 1 ? 'pessoa' : 'pessoas'} na câmera${app.vision.err ? ', erro no detector' : ''}` : `${app.map.walls.length} paredes e ${app.map.boxes.length} móveis reconhecidos`}</p>${app.multi ? `<p class="note">Conexão: ${app.host ? [...app.host.net.conns.values()].map(c => c.via).join(', ') || 'ninguém' : `${app.link.via}, ${Math.round(app.link.rtt)} ms`}</p>` : ''}<p class="note">Som: ${!P.settings.volume ? 'mudo nos ajustes' : app.audio.context?.state === 'running' ? 'ligado' : 'bloqueado, toque na tela'}. Tiros ${g.local.shots}, acertos ${g.local.hits}</p><button class="btn pri" id="m1">Continuar</button>${app.vision ? app.lob.players.filter(p => p.conn && p.id !== app.id).map(p => `<button class="btn" data-lk="${p.id}">Registrar ${esc(p.name)} de novo</button>`).join('') : ''}<button class="btn" id="m3">${P.settings.occDebug ? 'Ocultar' : 'Mostrar'} contorno dos obstáculos</button><button class="btn" id="m2">${app.multi && app.host ? 'Encerrar a partida para todos' : 'Encerrar e desligar a câmera'}</button></div>`;
  sheet.querySelectorAll('[data-lk]').forEach(b => b.onclick = () => { const id = b.dataset.lk; $('#m1').click(); toast('Aponte a câmera para a pessoa.'); setTimeout(() => app.regLook(id), 1800); });
  $('#m1').onclick = () => { sheet.innerHTML = ''; sheet.className = ''; g.setPause(false, 'menu'); }; $('#m3').onclick = () => { P.settings.occDebug = !P.settings.occDebug; save(); app.session.setOccluderDebug(P.settings.occDebug); $('#m1').click(); };
  $('#m2').onclick = () => { sheet.innerHTML = ''; if (app.multi) { const a = app.host; if (a) { a.finish(); } else { leave(); exitAR(); app.go('home'); } } else exitAR(); };
}
function result(r) {
  const g = app.game; if (!g || !Array.isArray(r?.players)) return; app.shown = true; g.trigger = false; const rec = record({ mode: app.cfg.mode, result: r, me: app.id, multi: app.multi, wave: g.wave, local: g.local, dur: (Date.now() - app.t0) / 1000 }), me = rec.row;
  const list = [...(r.players || [])].sort((a, b) => (b.score || 0) - (a.score || 0) || b.kills - a.kills); app.lastResult = r;
  $('#hud').hidden = true; sheet.className = 'full'; sheet.innerHTML = `<div class="panel"><h2>${rec.won ? 'Vitória' : app.cfg.mode === 'survival' ? `Você chegou à onda ${g.wave || 1}` : r.winner ? 'Derrota' : 'Fim da partida'}</h2>
    <div class="rows">${list.map(p => `<div class="row"><b>${esc(p.name || g.names[p.id] || p.id)}${app.cfg.mode === 'team' && p.team ? ', equipe ' + esc(p.team) : ''}</b><small>${p.kills | 0} elim., ${p.deaths | 0} baixas</small></div>`).join('')}</div>
    <p><b>+${pts(rec.coins)}</b>, total ${pts(P.coins)}. +${rec.xp} XP.${rec.coins ? '' : ' Partidas encerradas logo no início não valem pontos.'}${rec.after > rec.before ? ` Subiu para o nível ${rec.after}, ${rankOf(rec.after)}.` : ''}${rec.news.length ? ' Conquista: ' + rec.news.map(a => a[1]).join(', ') + '.' : ''}</p>
    ${app.host ? '<button class="btn pri" id="r1">Jogar de novo</button>' : '<p>Aguardando o anfitrião.</p>'}<button class="btn" id="r2">Sair</button></div>`;
  if ($('#r1')) $('#r1').onclick = () => { sheet.innerHTML = ''; app.host.toLobby(); if (!app.multi) app.host.start(); };
  $('#r2').onclick = () => { sheet.innerHTML = ''; if (app.multi) { leave(); exitAR(); app.go('home'); } else exitAR(); };
}
addEventListener('pagehide', () => { app.host?.net?.broadcast({ k: 'closed' }); });
document.addEventListener('visibilitychange', () => { app.audio?.unlock?.(); if (app.multi && app.host) app.host.away(document.hidden); if (!app.game) return; if (document.hidden) app.game.setPause(true, 'tracking'); else if (app.session.state !== 'lost' && !portrait.matches) app.game.setPause(false, 'tracking'); });

/* zoom acidental: dois polegares na tela viram gesto de pinça no iPhone, e a página ficava ampliada e cortada */
for (const n of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(n, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (e.scale && e.scale !== 1) || (app.session && !e.target.closest?.('#sheet .panel'))) if (e.cancelable) e.preventDefault(); }, { passive: false });
document.addEventListener('dblclick', e => e.preventDefault());
{ // se mesmo assim o navegador ampliar, a página inteira encolhe na mesma medida e volta a caber na tela
  const vv = window.visualViewport, B = document.body.style, fix = () => {
    const z = vv.scale || 1; if (z < 1.02 || (!app.session && document.activeElement?.tagName === 'INPUT')) { if (B.transform) B.transform = B.transformOrigin = ''; if (app.session && (scrollX || scrollY)) scrollTo(0, 0); return; }
    B.transformOrigin = '0 0'; B.transform = `translate(${vv.pageLeft ?? vv.offsetLeft}px,${vv.pageTop ?? vv.offsetTop}px) scale(${1 / z})`;
  }; if (vv) { vv.addEventListener('resize', fix); vv.addEventListener('scroll', fix); app.fixZoom = fix; }
}
/* ---------- carga ---------- */
(async () => {
  const prog = app.prog = [0, 0], up = () => { const b = $('#ldb i') || $('#bootb'); if (b) b.style.transform = `scaleX(${.05 + .85 * (prog[0] + prog[1]) / 2})`; };
  try {
    app.caps = await probe(); await Promise.race([document.fonts?.load('600 20px "Barlow Condensed"'), new Promise(r => setTimeout(r, 1200))]);
    // o menu aparece já; modelos e texturas chegam em segundo plano e o jogo só espera por eles ao entrar na partida
    app.loadP = (async () => {
      await Promise.all([loadWeaponAssets(v => { prog[0] = v; up(); }), loadSoldierAssets(v => { prog[1] = v; up(); })]);
      app.audio = createAudio(); app.audio.volume = P.settings.volume; app.vm = await createViewModel(); app.stage = new Stage(renderer, $('#view')); app.stage.onLoad = on => { $('#chl')?.remove(); if (on) { const d = document.createElement('div'); d.id = 'chl'; d.textContent = 'Carregando personagem'; document.body.append(d); } }; app.loaded = true; app.ready = true;
      $('#ldb')?.remove(); if (!app.session && ui.children.length) { const l = P.loadout; if (app.screen === 'home') app.stage.home(l); else if (['armory', 'gear', 'kit'].includes(app.screen)) app.go(app.screen); else app.stage.home(l); }
      if (app.caps.slam && !app.caps.webxr && P.settings.tracking !== 'gyro') loadXR8().then(x => x.loadChunk?.('slam')).catch(() => { }); // motor de rastreamento do iPhone já fica pronto
    })(); app.loadP.catch(e => { console.error(e); app.loadErr = e; });
    const c = cleanCode(new URLSearchParams(location.search).get('sala')); if (c.length === 6) app.code = c;
    const bk = /perfil=/.test(location.hash) ? location.hash : null; if (bk) history.replaceState(null, '', location.pathname + location.search);
    if (bk && readBackup(bk)) takeBackup(bk); else { if (bk) toast('Essa cópia não é válida ou está incompleta.'); if (!P.setup) { app.back = c.length === 6 ? 'join' : 'home'; app.go('kit'); } else app.go(c.length === 6 ? 'join' : 'home'); }
    navigator.storage?.persist?.().catch(() => { });
    loopOn(); app.menu = performance.now(); if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  } catch (e) { console.error(e); $('#bootp').textContent = 'Não foi possível carregar o jogo. Recarregue a página. (' + e.message + ')'; }
})();
