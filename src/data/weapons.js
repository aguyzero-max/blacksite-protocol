// ============================================================================
// BLACKSITE PROTOCOL — Weapon definitions (data-driven)
// ============================================================================
// All spread/recoil values are in DEGREES. Speeds are multipliers on base move.
// `glb` points to an optional CC0 model in /public/assets/models. If a model is
// missing, the viewmodel builder falls back to a procedural gun automatically.
// ============================================================================

export const WEAPON_CATEGORIES = {
  AR: 'ASSAULT RIFLE',
  SMG: 'SUBMACHINE GUN',
  Shotgun: 'SHOTGUN',
  DMR: 'MARKSMAN RIFLE',
  LMG: 'LIGHT MACHINE GUN',
  Pistol: 'PISTOL',
  Shield: 'BALLISTIC SHIELD',
  Stim: 'STIM PISTOL',
};

export const WEAPONS = {
  vk77: {
    id: 'vk77', name: 'VK-77 Carbine', category: 'AR', damage: 28, rpm: 680, auto: true,
    pellets: 1, mag: 30, reserve: 120, reload: 2.15,
    spreadHip: 0.62, spreadAds: 0.12, spreadMove: 1.0, spreadAir: 2.4,
    recoilV: 0.60, recoilH: 0.32, adsZoom: 1.38, adsTime: 0.18,
    range: 85, falloffStart: 26, falloffEnd: 62, noise: 34, moveMul: 0.97,
    structureMul: 1.0, headMul: 2.0, botBurst: 4, sfx: 'ar',
    glb: 'q-guns50-assaultrifle-1', sight: 'holo', accent: 0xffb454,
    desc: 'Balanced 5.56 carbine. Controllable recoil and reliable at every range.',
  },
  ranger: {
    id: 'ranger', name: 'Mk.18 Ranger', category: 'AR', damage: 31, rpm: 610, auto: true,
    pellets: 1, mag: 25, reserve: 125, reload: 2.25,
    spreadHip: 0.68, spreadAds: 0.11, spreadMove: 1.1, spreadAir: 2.6,
    recoilV: 0.72, recoilH: 0.36, adsZoom: 1.42, adsTime: 0.2,
    range: 90, falloffStart: 28, falloffEnd: 65, noise: 36, moveMul: 0.95,
    structureMul: 1.0, headMul: 2.0, botBurst: 4, sfx: 'ar2',
    glb: 'q-guns50-assaultrifle2-1', sight: 'holo', accent: 0x9fe6ff,
    desc: 'Hard-hitting battle rifle with a slower cadence and higher stopping power.',
  },
  viper: {
    id: 'viper', name: 'Viper-9 SMG', category: 'SMG', damage: 21, rpm: 920, auto: true,
    pellets: 1, mag: 34, reserve: 136, reload: 1.85,
    spreadHip: 0.72, spreadAds: 0.22, spreadMove: 0.72, spreadAir: 2.0,
    recoilV: 0.43, recoilH: 0.3, adsZoom: 1.25, adsTime: 0.15,
    range: 50, falloffStart: 13, falloffEnd: 32, noise: 26, moveMul: 1.04,
    structureMul: 0.85, headMul: 1.8, botBurst: 6, sfx: 'smg',
    glb: 'q-guns50-submachinegun-1', sight: 'holo', accent: 0x7dffb2,
    desc: 'High-rate close-quarters SMG. Fast handling, low recoil, steep falloff.',
  },
  kite: {
    id: 'kite', name: 'Kite-45 SMG', category: 'SMG', damage: 24, rpm: 780, auto: true,
    pellets: 1, mag: 30, reserve: 120, reload: 2.0,
    spreadHip: 0.7, spreadAds: 0.19, spreadMove: 0.78, spreadAir: 2.1,
    recoilV: 0.52, recoilH: 0.31, adsZoom: 1.28, adsTime: 0.16,
    range: 55, falloffStart: 16, falloffEnd: 36, noise: 28, moveMul: 1.02,
    structureMul: 0.9, headMul: 1.85, botBurst: 5, sfx: 'smg2',
    glb: 'q-guns50-submachinegun-2', sight: 'holo', accent: 0x8fa8ff,
    desc: 'Heavier-caliber SMG. More punch per round with a slightly slower cycle.',
  },
  m12_breacher: {
    id: 'm12_breacher', name: 'M12 Breacher', category: 'Shotgun', damage: 14, rpm: 82, auto: false,
    pellets: 8, mag: 6, reserve: 36, reload: 2.7,
    spreadHip: 3.7, spreadAds: 2.9, spreadMove: 0.5, spreadAir: 1.0,
    recoilV: 2.6, recoilH: 0.8, adsZoom: 1.1, adsTime: 0.22,
    range: 28, falloffStart: 7, falloffEnd: 20, noise: 40, moveMul: 0.95,
    structureMul: 2.0, headMul: 1.4, botBurst: 1, sfx: 'shotgun',
    glb: 'q-guns50-shotgun-1', sight: 'iron', accent: 0xff8a4c,
    desc: 'Pump-action breaching shotgun. Shreds soft walls and targets up close.',
  },
  sr7: {
    id: 'sr7', name: 'SR-7 Marksman', category: 'DMR', damage: 62, rpm: 235, auto: false,
    pellets: 1, mag: 12, reserve: 60, reload: 2.45,
    spreadHip: 1.05, spreadAds: 0.05, spreadMove: 1.8, spreadAir: 4.0,
    recoilV: 1.9, recoilH: 0.55, adsZoom: 2.05, adsTime: 0.26,
    range: 120, falloffStart: 55, falloffEnd: 110, noise: 44, moveMul: 0.93,
    structureMul: 1.0, headMul: 2.2, botBurst: 1, sfx: 'dmr',
    glb: 'q-guns50-sniperrifle-1', sight: 'scope', accent: 0xc6a8ff,
    desc: 'Semi-automatic marksman rifle. Lethal at range, unforgiving up close.',
  },
  bulwark: {
    id: 'bulwark', name: 'LG-60 Bulwark', category: 'LMG', damage: 27, rpm: 700, auto: true,
    pellets: 1, mag: 80, reserve: 160, reload: 4.3,
    spreadHip: 0.92, spreadAds: 0.2, spreadMove: 1.35, spreadAir: 3.2,
    recoilV: 0.56, recoilH: 0.43, adsZoom: 1.25, adsTime: 0.28,
    range: 95, falloffStart: 30, falloffEnd: 70, noise: 38, moveMul: 0.86,
    structureMul: 1.1, headMul: 1.9, botBurst: 8, sfx: 'lmg',
    glb: 'q-guns50-bullpup-1', sight: 'holo', accent: 0xffd166, boxMag: true,
    desc: 'Belt-fed suppressive weapon. An 80-round drum and heavy recoil.',
  },
  p45: {
    id: 'p45', name: 'P-45 Sidearm', category: 'Pistol', damage: 28, rpm: 390, auto: false,
    pellets: 1, mag: 15, reserve: 60, reload: 1.55,
    spreadHip: 0.68, spreadAds: 0.15, spreadMove: 1.15, spreadAir: 2.8,
    recoilV: 0.95, recoilH: 0.35, adsZoom: 1.18, adsTime: 0.13,
    range: 55, falloffStart: 18, falloffEnd: 42, noise: 28, moveMul: 1.08,
    structureMul: 0.7, headMul: 2.0, botBurst: 2, sfx: 'pistol',
    glb: 'q-guns50-pistol-1', sight: 'iron', accent: 0xdfe7ee,
    desc: 'Service pistol. Accurate, quick to draw, and effective when ammo runs dry.',
  },
  p45s: {
    id: 'p45s', name: 'P-45S Whisper', category: 'Pistol', damage: 24, rpm: 360, auto: false,
    pellets: 1, mag: 15, reserve: 60, reload: 1.65,
    spreadHip: 0.62, spreadAds: 0.13, spreadMove: 1.05, spreadAir: 2.5,
    recoilV: 0.72, recoilH: 0.25, adsZoom: 1.18, adsTime: 0.13,
    range: 50, falloffStart: 16, falloffEnd: 38, noise: 9, moveMul: 1.08,
    structureMul: 0.65, headMul: 1.9, botBurst: 2, sfx: 'pistol_s',
    glb: 'q-guns50-pistol-1', sight: 'iron', accent: 0x7fd8ff, suppressor: true,
    desc: 'Suppressed pistol. Quiet rounds make it hard to locate the shooter.',
  },
  aegis_shield: {
    id: 'aegis_shield', name: 'Aegis Ballistic Shield', category: 'Shield', damage: 0, bash: 34,
    rpm: 80, auto: false, pellets: 0, mag: 0, reserve: 0, reload: 0,
    spreadHip: 0, spreadAds: 0, spreadMove: 0, spreadAir: 0,
    recoilV: 0, recoilH: 0, adsZoom: 1.05, adsTime: 0.2,
    range: 0, falloffStart: 0, falloffEnd: 0, noise: 12, moveMul: 0.82,
    structureMul: 0, headMul: 0, botBurst: 0, sfx: 'shield', hp: 450,
    glb: null, sight: 'none', accent: 0xf5a623,
    desc: 'Deployable front plate. Blocks incoming fire from the front; bash with LMB.',
  },
  stim_pistol: {
    id: 'stim_pistol', name: 'Stim Pistol', category: 'Stim', damage: 0, heal: 45,
    rpm: 95, auto: false, pellets: 0, mag: 4, reserve: 0, reload: 0,
    spreadHip: 0, spreadAds: 0, spreadMove: 0, spreadAir: 0,
    recoilV: 0.3, recoilH: 0.1, adsZoom: 1.15, adsTime: 0.14,
    range: 26, falloffStart: 26, falloffEnd: 26, noise: 8, moveMul: 1.05,
    structureMul: 0, headMul: 0, botBurst: 0, sfx: 'stim', noReload: true,
    glb: 'q-guns50-pistol-1', sight: 'iron', accent: 0x6dffcf, stimTint: true,
    desc: 'Fires bio-stim darts. Heals a targeted ally, or yourself when no ally is in sight.',
  },
};

export function weaponName(id) {
  return WEAPONS[id]?.name || id;
}

export function weaponClass(id) {
  return WEAPON_CATEGORIES[WEAPONS[id]?.category] || '';
}
