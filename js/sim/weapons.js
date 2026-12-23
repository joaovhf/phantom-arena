// Fictional weapons. Spread and recoil are radians; ranges metres; times seconds; adsFov degrees.
const w = (id, name, cat, o) => ({ id, name, cat, ...o });
export const WEAPONS = {
  pistol: w('pistol', 'P9 Sentinela', 'Pistola', { dmg: 30, headMul: 2, rpm: 360, auto: false, mag: 15, reserve: 90, reload: 1.5, range: 30, falloff: [8, 22, 0.55], spreadHip: 0.016, spreadAds: 0.005, recoil: { pitch: 0.016, yaw: 0.005, recover: 9 }, pellets: 1, adsFov: 55, switchTime: 0.45, unlockLevel: 1 }),
  assault: w('assault', 'AR-7 Vanguarda', 'Rifle de assalto', { dmg: 27, headMul: 1.8, rpm: 660, auto: true, mag: 30, reserve: 180, reload: 2.2, range: 60, falloff: [14, 40, 0.65], spreadHip: 0.022, spreadAds: 0.005, recoil: { pitch: 0.011, yaw: 0.004, recover: 8 }, pellets: 1, adsFov: 46, switchTime: 0.7, unlockLevel: 1 }),
  smg: w('smg', 'MP-4 Víbora', 'Submetralhadora', { dmg: 21, headMul: 1.6, rpm: 840, auto: true, mag: 32, reserve: 192, reload: 1.9, range: 35, falloff: [7, 20, 0.5], spreadHip: 0.02, spreadAds: 0.009, recoil: { pitch: 0.008, yaw: 0.004, recover: 10 }, pellets: 1, adsFov: 50, switchTime: 0.55, unlockLevel: 3 }),
  carbine: w('carbine', 'CR-5 Patrulha', 'Carabina', { dmg: 36, headMul: 1.9, rpm: 450, auto: false, mag: 20, reserve: 140, reload: 2.0, range: 65, falloff: [18, 45, 0.7], spreadHip: 0.02, spreadAds: 0.0035, recoil: { pitch: 0.014, yaw: 0.004, recover: 8.5 }, pellets: 1, adsFov: 42, switchTime: 0.65, unlockLevel: 5 }),
  shotgun: w('shotgun', 'ST-12 Aríete', 'Escopeta tática', { dmg: 15, headMul: 1.3, rpm: 85, auto: false, mag: 7, reserve: 42, reload: 3.0, range: 20, falloff: [4, 12, 0.3], spreadHip: 0.05, spreadAds: 0.038, recoil: { pitch: 0.045, yaw: 0.01, recover: 6 }, pellets: 8, adsFov: 52, switchTime: 0.75, unlockLevel: 7 }),
  sniper: w('sniper', 'SR-10 Horizonte', 'Rifle de precisão', { dmg: 105, headMul: 2.2, rpm: 48, auto: false, mag: 5, reserve: 35, reload: 2.9, range: 120, falloff: [60, 110, 0.85], spreadHip: 0.045, spreadAds: 0.0008, recoil: { pitch: 0.05, yaw: 0.008, recover: 5 }, pellets: 1, adsFov: 22, switchTime: 0.95, unlockLevel: 10 }),
  lmg: w('lmg', 'ML-6 Bastião', 'Arma de suporte', { dmg: 29, headMul: 1.6, rpm: 600, auto: true, mag: 80, reserve: 240, reload: 4.4, range: 70, falloff: [16, 45, 0.7], spreadHip: 0.034, spreadAds: 0.009, recoil: { pitch: 0.013, yaw: 0.006, recover: 6 }, pellets: 1, adsFov: 48, switchTime: 1.05, unlockLevel: 13 }),
};
// mods are multipliers on the weapon fields ('recoil' scales pitch and yaw); values > 1 on spread/reload/switch are drawbacks.
const a = (id, name, unlockLevel, mods = {}) => ({ id, name, unlockLevel, mods });
export const ATTACHMENTS = {
  optic: [a('iron', 'Mira de ferro', 1), a('reddot', 'Ponto vermelho', 2, { spreadAds: 0.88, switchTime: 1.04 }), a('holo', 'Holográfica', 5, { spreadAds: 0.8, spreadHip: 0.96, switchTime: 1.1 }), a('scope', 'Luneta 4x', 9, { spreadAds: 0.62, adsFov: 0.6, spreadHip: 1.12, switchTime: 1.18 })],
  grip: [a('none', 'Sem empunhadura', 1), a('vertical', 'Vertical', 3, { recoil: 0.82, switchTime: 1.08 }), a('angled', 'Angular', 6, { switchTime: 0.85, recoil: 0.94, spreadHip: 1.05 }), a('stubby', 'Curta', 8, { spreadHip: 0.82, spreadAds: 1.08 })],
  mag: [a('std', 'Padrão', 1), a('fast', 'Troca rápida', 4, { reload: 0.78, reserve: 0.85 }), a('ext', 'Estendido', 7, { mag: 1.4, reload: 1.18, switchTime: 1.08 })],
  finish: [a('black', 'Preto fosco', 1), a('tan', 'Areia', 2), a('olive', 'Verde-oliva', 4), a('grey', 'Cinza urbano', 6), a('worn', 'Aço gasto', 10)],
};
export function resolveWeapon(id, custom = {}) {
  const b = WEAPONS[id] || WEAPONS.assault;
  const r = { ...b, falloff: [...b.falloff], recoil: { ...b.recoil }, custom: {} };
  for (const slot of Object.keys(ATTACHMENTS)) {
    const list = ATTACHMENTS[slot], att = list.find((x) => x.id === (custom || {})[slot]) || list[0];
    r.custom[slot] = att.id;
    for (const k in att.mods) {
      const m = att.mods[k];
      if (k === 'recoil') { r.recoil.pitch *= m; r.recoil.yaw *= m; }
      else if (k === 'range') { r.range *= m; r.falloff[0] *= m; r.falloff[1] *= m; }
      else r[k] *= m;
    }
  }
  r.mag = Math.round(r.mag); r.reserve = Math.round(r.reserve);
  return r;
}
export function falloffMul(wp, dist) {
  const [n, f, m] = wp.falloff;
  return dist <= n ? 1 : dist >= f ? m : 1 + ((m - 1) * (dist - n)) / (f - n);
}
