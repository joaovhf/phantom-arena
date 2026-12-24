// Perfil e progressão. Guardado somente neste aparelho (localStorage).
import { WEAPONS } from './sim/weapons.js';
const KEY = 'phantom-arena-v1';
export const RANKS = ['Recruta', 'Soldado', 'Cabo', '3º Sargento', '2º Sargento', '1º Sargento', 'Subtenente', 'Aspirante', '2º Tenente', '1º Tenente', 'Capitão', 'Major', 'Tenente-Coronel', 'Coronel', 'Comandante Phantom'];
export const xpFor = l => Math.round(280 * Math.pow(l - 1, 1.55)); // XP total para alcançar o nível l
export const levelOf = xp => { let l = 1; while (l < 50 && xp >= xpFor(l + 1)) l++; return l; };
export const rankOf = l => RANKS[Math.min(RANKS.length - 1, Math.floor((l - 1) / 2))];
// c: cores da amostra. price 0: vem com o usuário. Preços em pontos ganhos nas partidas
// m: modelo; cls: equipamento extra; g: grupo na loja; uni: cor de fábrica; arm: braço visto em primeira pessoa, nu (skin) ou com a manga original (c)
export const CHARS = [
  { id: 'fuzileiro', name: 'Fuzileiro', g: 'h', m: 'b', price: 0, uni: 'olive', arm: { c: [.16,.17,.15] } }, { id: 'boina', name: 'Boina vermelha', g: 'h', m: 'pm', price: 0, uni: 'orig', arm: { skin: [.30,.172,.118] } }, { id: 'paisana', name: 'À paisana', g: 'h', m: 'vm', price: 150, uni: 'orig', arm: { skin: [.31,.180,.125] } },
  { id: 'cacador', name: 'Caçador', g: 'h', m: 'e', cls: 'marksman', price: 250, uni: 'selva', arm: { c: [.16,.17,.15] } }, { id: 'elite', name: 'Força de elite', g: 'h', m: 'sm', price: 350, uni: 'orig', arm: { c: [.045,.047,.052] } }, { id: 'blindado', name: 'Blindado', g: 'h', m: 'c', cls: 'boss', price: 700, uni: 'black', arm: { c: [.045,.047,.052] } },
  { id: 'combatente', name: 'Combatente', g: 'm', m: 'mf', price: 0, uni: 'olive', arm: { c: [.16,.17,.15] } }, { id: 'operadora', name: 'Operadora', g: 'm', m: 'sf', price: 0, uni: 'orig', arm: { c: [.040,.041,.045] } }, { id: 'patrulheira', name: 'Patrulheira', g: 'm', m: 'nf', price: 100, uni: 'selva', arm: { c: [.16,.17,.15] } }, { id: 'infiltrada', name: 'Infiltrada', g: 'm', m: 'rf', price: 200, uni: 'orig', arm: { skin: [.30,.180,.122] } },
  { id: 'choque', name: 'Tropa de choque', g: 'c', m: 'cf', price: 400, uni: 'orig', arm: { c: [.040,.042,.047] } }, { id: 'resgate', name: 'Resgate pesado', g: 'c', m: 'bf', price: 500, uni: 'orig', arm: { c: [.33,.205,.095], band: 1 }, noFace: true },
];
export const FACES = [{ id: 'none', name: 'Sem máscara', price: 0 }, { id: 'bala', name: 'Balaclava', price: 0 }, { id: 'lenco', name: 'Lenço tático', price: 100 }, { id: 'meia', name: 'Meia caveira', price: 150 }, { id: 'dentes', name: 'Mandíbula', price: 200 }, { id: 'caveira', name: 'Caveira', price: 300 }, { id: 'sangue', name: 'Caveira vermelha', price: 500 }];
export const charOf = id => CHARS.find(c => c.id === id) || CHARS[0];
export const UNIFORMS = [
  { id: 'orig', name: 'Original', price: 0, c: ['#a9ada6', '#2b2c2e'] },
  { id: 'olive', name: 'Exército', price: 0, c: ['#7d8058', '#5b5f3f'] }, { id: 'selva', name: 'Selva', price: 0, c: ['#6f7048', '#47502f', '#54402b', '#20221b'] }, { id: 'coyote', name: 'Coyote', price: 0, c: ['#a88c66', '#83694a'] }, { id: 'grey', name: 'Urbano', price: 0, c: ['#7c8084', '#5a5e62'] },
  { id: 'navy', name: 'Naval', price: 150, c: ['#4c5768', '#343d4b'] }, { id: 'deserto', name: 'Deserto', price: 200, c: ['#b99b70', '#9a7750', '#cdb68c', '#6d5138'] }, { id: 'black', name: 'Operações especiais', price: 300, c: ['#3b3c3e', '#232426'] }, { id: 'neve', name: 'Neve', price: 400, c: ['#d9dcda', '#b4bab9', '#8b9292', '#4d5355'] },
];
export const PRICES = { pistol: 0, assault: 0, smg: 0, carbine: 300, shotgun: 600, sniper: 1000, lmg: 1500 };
const price = (k, id) => k === 'w' ? PRICES[id] : { u: UNIFORMS, c: CHARS, m: FACES }[k]?.find(u => u.id === id)?.price;
export const owns = (k, id) => price(k, id) === 0 || p.owned[k].includes(id);
export const priceOf = price;
export function buy(k, id) { const c = price(k, id); if (c === undefined || owns(k, id) || p.coins < c) return false; p.coins -= c; p.owned[k].push(id); save(); return true; }
export const ACH = [
  ['first', 'Primeiro contato', 'Elimine 1 adversário', s => s.kills >= 1], ['k50', 'Veterano', 'Elimine 50 adversários', s => s.kills >= 50],
  ['k250', 'Ás de combate', 'Elimine 250 adversários', s => s.kills >= 250], ['hs25', 'Precisão cirúrgica', '25 acertos na cabeça fatais', s => s.headshots >= 25],
  ['w5', 'Linha de defesa', 'Alcance a onda 5 na Sobrevivência', s => s.bestWave >= 5], ['w10', 'Inabalável', 'Alcance a onda 10 na Sobrevivência', s => s.bestWave >= 10],
  ['boss', 'Caça ao chefe', 'Derrote um chefe', s => s.bosses >= 1], ['win10', 'Vitorioso', 'Vença 10 partidas', s => s.wins >= 10], ['mp', 'Mesma sala', 'Conclua uma partida multijogador', s => s.mp >= 1],
];
const rid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const fresh = () => ({
  token: rid(), name: '', setup: false, xp: 0, coins: 0, owned: { w: [], u: [], c: [], m: [] }, stats: { matches: 0, wins: 0, kills: 0, deaths: 0, assists: 0, headshots: 0, shots: 0, hits: 0, bestWave: 0, bosses: 0, mp: 0, time: 0 }, history: [], ach: [],
  loadout: { primary: 'assault', secondary: 'pistol', custom: {}, gloves: 'black', watch: true, uniform: 'olive', char: 'fuzileiro', face: 'none' },
  settings: { volume: .8, quality: 'auto', height: 1.45, haptics: true, occDebug: false, aimHold: false, tracking: 'auto' }, maps: [], safety: false,
});
let p;
// perfil salvo parcialmente corrompido: cada campo com tipo errado volta ao padrão
function mend(o, f) {
  for (const k in f) if (typeof o[k] !== typeof f[k] || o[k] === null || Array.isArray(o[k]) !== Array.isArray(f[k]) || (typeof f[k] === 'number' && !(o[k] >= 0 && isFinite(o[k])))) o[k] = f[k];
  for (const k of ['stats', 'settings']) for (const i in f[k]) if (typeof o[k][i] !== typeof f[k][i] || (typeof f[k][i] === 'number' && !isFinite(o[k][i]))) o[k][i] = f[k][i];
  for (const k of ['w', 'u', 'c', 'm']) o.owned[k] = Array.isArray(o.owned[k]) ? [...new Set(o.owned[k])].filter(id => price(k, id) > 0) : [];
  o.coins = Math.min(1e6, Math.floor(o.coins)); const l = o.loadout, L = f.loadout; for (const i in L) if (typeof l[i] !== typeof L[i] || l[i] === null) l[i] = L[i];
  for (const i of ['primary', 'secondary']) if (!Object.hasOwn(WEAPONS, l[i])) l[i] = L[i];
  for (const i in l.custom) if (!Object.hasOwn(WEAPONS, i) || !l.custom[i] || typeof l.custom[i] !== 'object') delete l.custom[i];
  const has = (k, id) => price(k, id) === 0 || o.owned[k].includes(id);
  for (const [k, i] of [['u', 'uniform'], ['c', 'char'], ['m', 'face']]) if (!has(k, l[i])) l[i] = L[i]; for (const i of ['primary', 'secondary']) if (!has('w', l[i])) l[i] = L[i];
  o.history = o.history.filter(h => h && typeof h === 'object'); o.maps = o.maps.filter(m => m && Array.isArray(m.walls) && Array.isArray(m.boxes));
}
const merge = s => { const f = fresh(), o = { ...f, ...s, stats: { ...f.stats, ...s.stats }, loadout: { ...f.loadout, ...s.loadout }, settings: { ...f.settings, ...s.settings } }; mend(o, f); return o; };
// quem já jogava antes dos pontos mantém as armas do nível que tinha e recebe pontos pelo histórico
function migrate(s) {
  const lv = levelOf(+s.xp || 0), t = s.stats || {}, n = v => Math.max(0, +v || 0); s.coins = Math.min(3000, n(t.matches) * 30 + n(t.wins) * 70 + n(t.kills) * 5);
  s.owned = { w: Object.keys(PRICES).filter(id => WEAPONS[id].unlockLevel <= lv), u: s.loadout?.uniform ? [s.loadout.uniform] : [] }; return s;
}
try { const s = JSON.parse(localStorage.getItem(KEY)); p = s ? merge(s.owned ? s : migrate(s)) : fresh(); } catch { p = fresh(); }
/* cópia do usuário em texto, para abrir em outro celular ou recuperar se o navegador apagar os dados */
const sum = t => { let h = 7; for (let i = 0; i < t.length; i++) h = (Math.imul(h, 31) + t.charCodeAt(i)) >>> 0; return h.toString(36); };
export function backup() {
  const { name, xp, coins, owned, stats, ach, loadout } = p, t = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({ name, xp, coins, owned, stats, ach, loadout })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''); return t + '.' + sum(t);
}
export function readBackup(s) {
  try {
    const m = String(s).match(/(?:perfil=)?([\w-]{40,8000})\.([a-z0-9]{1,8})\s*$/); if (!m || sum(m[1]) !== m[2]) return null;
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)))); if (!o || typeof o !== 'object' || !o.owned) return null;
    const r = {}; for (const k of ['name', 'xp', 'coins', 'owned', 'stats', 'ach', 'loadout']) r[k] = o[k]; const f = merge(r); f.name = f.name.replace(/[<>&"]/g, '').slice(0, 16); f.ach = f.ach.filter(a => ACH.some(x => x[0] === a)); return f;
  } catch { return null; }
}
export function restore(f) { for (const k of ['name', 'xp', 'coins', 'owned', 'stats', 'ach', 'loadout']) p[k] = f[k]; p.history = []; p.setup = true; save(); }
// duas abas no mesmo aparelho precisam de identidades distintas
try { p.session = sessionStorage.getItem(KEY + 't') || rid(); sessionStorage.setItem(KEY + 't', p.session); } catch { p.session = rid(); }
export const profile = p;
export const save = () => { try { const { session, ...o } = p; localStorage.setItem(KEY, JSON.stringify(o)); } catch { } };
export const level = () => levelOf(p.xp);
export const unlocked = x => (x?.unlockLevel || 1) <= level();
export function record({ mode, result, me, multi, wave, local, dur }) {
  const before = level(), r = result.players?.find(x => x.id === me) || {}, s = p.stats;
  const won = !!r.won || result.winner === me || (r.team && result.winner === r.team) || result.winner === 'players' || (result.winner === 'infected' && !!r.infected) || (result.winner === 'survivors' && r.infected === false);
  const xp = Math.max(0, Math.min(5000, Math.round(r.xp || 0)));
  // pontos para a loja: vitória vale mais; partida encerrada logo no início não conta
  const real = dur >= 60 || (r.kills | 0) >= 3, coins = !real ? 0 : (won ? 100 : 30) + Math.min(50, (r.kills | 0) * 5) + (mode === 'survival' ? Math.min(150, (wave | 0) * 10) : 0); p.coins += coins;
  p.xp += xp; s.matches++; s.wins += won ? 1 : 0; s.kills += r.kills | 0; s.deaths += r.deaths | 0; s.assists += r.assists | 0;
  s.headshots += local.headshots | 0; s.shots += local.shots | 0; s.hits += local.hits | 0; s.bosses += local.bosses | 0; s.time += dur | 0; if (multi && result.players?.length > 1) s.mp++;
  if (mode === 'survival') s.bestWave = Math.max(s.bestWave, wave | 0);
  p.history.unshift({ at: Date.now(), mode, won, kills: r.kills | 0, deaths: r.deaths | 0, xp, coins, wave: wave | 0, multi }); p.history.length = Math.min(30, p.history.length);
  const news = ACH.filter(a => !p.ach.includes(a[0]) && a[3](s)); p.ach.push(...news.map(a => a[0]));
  save(); return { xp, coins, won, before, after: level(), news, row: r };
}
