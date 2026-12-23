// Perfil e progressão. Guardado somente neste aparelho (localStorage).
import { WEAPONS } from './sim/weapons.js';
const KEY = 'phantom-arena-v1';
export const RANKS = ['Recruta', 'Soldado', 'Cabo', '3º Sargento', '2º Sargento', '1º Sargento', 'Subtenente', 'Aspirante', '2º Tenente', '1º Tenente', 'Capitão', 'Major', 'Tenente-Coronel', 'Coronel', 'Comandante Phantom'];
export const xpFor = l => Math.round(280 * Math.pow(l - 1, 1.55)); // XP total para alcançar o nível l
export const levelOf = xp => { let l = 1; while (l < 50 && xp >= xpFor(l + 1)) l++; return l; };
export const rankOf = l => RANKS[Math.min(RANKS.length - 1, Math.floor((l - 1) / 2))];
export const UNIFORMS = [{ id: 'olive', name: 'Oliva', unlockLevel: 1 }, { id: 'coyote', name: 'Coyote', unlockLevel: 2 }, { id: 'grey', name: 'Cinza urbano', unlockLevel: 4 }, { id: 'navy', name: 'Azul naval', unlockLevel: 6 }];
export const ACH = [
  ['first', 'Primeiro contato', 'Elimine 1 adversário', s => s.kills >= 1], ['k50', 'Veterano', 'Elimine 50 adversários', s => s.kills >= 50],
  ['k250', 'Ás de combate', 'Elimine 250 adversários', s => s.kills >= 250], ['hs25', 'Precisão cirúrgica', '25 acertos na cabeça fatais', s => s.headshots >= 25],
  ['w5', 'Linha de defesa', 'Alcance a onda 5 na Sobrevivência', s => s.bestWave >= 5], ['w10', 'Inabalável', 'Alcance a onda 10 na Sobrevivência', s => s.bestWave >= 10],
  ['boss', 'Caça ao chefe', 'Derrote um chefe', s => s.bosses >= 1], ['win10', 'Vitorioso', 'Vença 10 partidas', s => s.wins >= 10], ['mp', 'Mesma sala', 'Conclua uma partida multijogador', s => s.mp >= 1],
];
const rid = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
const fresh = () => ({
  token: rid(), name: '', xp: 0, stats: { matches: 0, wins: 0, kills: 0, deaths: 0, assists: 0, headshots: 0, shots: 0, hits: 0, bestWave: 0, bosses: 0, mp: 0, time: 0 }, history: [], ach: [],
  loadout: { primary: 'assault', secondary: 'pistol', custom: {}, gloves: 'black', watch: true, uniform: 'olive' },
  settings: { volume: .8, quality: 'auto', height: 1.45, haptics: true, occDebug: false, aimHold: false, tracking: 'auto' }, maps: [], safety: false,
});
let p;
// perfil salvo parcialmente corrompido: cada campo com tipo errado volta ao padrão
function mend(o, f) {
  for (const k in f) if (typeof o[k] !== typeof f[k] || o[k] === null || Array.isArray(o[k]) !== Array.isArray(f[k]) || (typeof f[k] === 'number' && !(o[k] >= 0 && isFinite(o[k])))) o[k] = f[k];
  for (const k of ['stats', 'settings']) for (const i in f[k]) if (typeof o[k][i] !== typeof f[k][i] || (typeof f[k][i] === 'number' && !isFinite(o[k][i]))) o[k][i] = f[k][i];
  const l = o.loadout, L = f.loadout; for (const i in L) if (typeof l[i] !== typeof L[i] || l[i] === null) l[i] = L[i];
  for (const i of ['primary', 'secondary']) if (!Object.hasOwn(WEAPONS, l[i])) l[i] = L[i];
  for (const i in l.custom) if (!Object.hasOwn(WEAPONS, i) || !l.custom[i] || typeof l.custom[i] !== 'object') delete l.custom[i];
  if (!UNIFORMS.some(u => u.id === l.uniform)) l.uniform = L.uniform;
  o.history = o.history.filter(h => h && typeof h === 'object'); o.maps = o.maps.filter(m => m && Array.isArray(m.walls) && Array.isArray(m.boxes));
}
try { const s = JSON.parse(localStorage.getItem(KEY)); const f = fresh(); p = s ? { ...f, ...s, stats: { ...f.stats, ...s.stats }, loadout: { ...f.loadout, ...s.loadout }, settings: { ...f.settings, ...s.settings } } : f; if (s) mend(p, f); } catch { p = fresh(); }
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
  p.xp += xp; s.matches++; s.wins += won ? 1 : 0; s.kills += r.kills | 0; s.deaths += r.deaths | 0; s.assists += r.assists | 0;
  s.headshots += local.headshots | 0; s.shots += local.shots | 0; s.hits += local.hits | 0; s.bosses += local.bosses | 0; s.time += dur | 0; if (multi && result.players?.length > 1) s.mp++;
  if (mode === 'survival') s.bestWave = Math.max(s.bestWave, wave | 0);
  p.history.unshift({ at: Date.now(), mode, won, kills: r.kills | 0, deaths: r.deaths | 0, xp, wave: wave | 0, multi }); p.history.length = Math.min(30, p.history.length);
  const news = ACH.filter(a => !p.ach.includes(a[0]) && a[3](s)); p.ach.push(...news.map(a => a[0]));
  save(); return { xp, won, before, after: level(), news, row: r };
}
