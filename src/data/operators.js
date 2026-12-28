// ============================================================================
// BLACKSITE PROTOCOL — Operator roster (original designs, data-driven)
// ============================================================================
// Each operator has: role archetype, ratings (1–3), loadout options, a list of
// gadget definitions (counts / cooldowns), and defender fortify charges.
// Gadget ids are implemented in src/game/gadgets.js.
// ============================================================================

export const TEAMS = {
  attack: { id: 'attack', label: 'ATTACKERS', short: 'ATK', color: '#ffb454', hex: 0xffb454 },
  defend: { id: 'defend', label: 'DEFENDERS', short: 'DEF', color: '#58d6ff', hex: 0x58d6ff },
};

export const OPERATORS = {
  // ---------------------------------------------------------------- ATTACKERS
  atlas: {
    id: 'atlas', team: 'attack', name: 'ATLAS', role: 'BREACH',
    tagline: 'Make your own door.',
    bio: 'Ex-demolition engineer. Atlas opens reinforced walls and creates firing lanes where the defense thought it was safe.',
    accent: '#ffb454', accentHex: 0xffb454, visor: 0xffa030,
    ratings: { health: 2, speed: 1, armor: 3 },
    primary: ['vk77', 'm12_breacher'], defaultPrimary: 'vk77',
    secondary: ['p45', 'p45s'], defaultSecondary: 'p45',
    gadgets: [
      { id: 'hardline', name: 'Hardline Charge', count: 2, cooldown: 0, icon: 'charge',
        desc: 'Sticks to any wall. After a short fuse it blasts through hard, soft, or reinforced panels in a wide hole.' },
      { id: 'breach_pack', name: 'Breach Pack', count: 2, cooldown: 0, icon: 'pack',
        desc: 'A compact soft-wall charge. Opens drywall, glass, and barricades — but not reinforced panels.' },
    ],
    fortify: 0,
  },
  kestrel: {
    id: 'kestrel', team: 'attack', name: 'KESTREL', role: 'SCOUT',
    tagline: 'See first. Strike first.',
    bio: 'Recon specialist who controls the information war with a weaponized Wasp drone.',
    accent: '#7dffb2', accentHex: 0x7dffb2, visor: 0x50ffb0,
    ratings: { health: 1, speed: 3, armor: 1 },
    primary: ['viper', 'vk77'], defaultPrimary: 'viper',
    secondary: ['p45s', 'p45'], defaultSecondary: 'p45s',
    gadgets: [
      { id: 'wasp_drone', name: 'Wasp Drone', count: 2, cooldown: 0, icon: 'drone',
        desc: 'Deploys a fast recon drone. LMB fires a shock dart that damages, stuns, and marks a target. V toggles the feed.' },
    ],
    fortify: 0,
  },
  bastion: {
    id: 'bastion', team: 'attack', name: 'BASTION', role: 'ANCHOR',
    tagline: 'Walk through the storm.',
    bio: 'Point man. Bastion carries a ballistic shield or a heavy SMG and a deployable barrier to lock down a plant.',
    accent: '#6fa8ff', accentHex: 0x6fa8ff, visor: 0x6fb8ff,
    ratings: { health: 3, speed: 1, armor: 3 },
    primary: ['aegis_shield', 'viper'], defaultPrimary: 'aegis_shield',
    secondary: ['p45'], defaultSecondary: 'p45',
    gadgets: [
      { id: 'aegis_barrier', name: 'Aegis Barrier', count: 1, cooldown: 0, icon: 'shield',
        desc: 'Deploys a tall, bulletproof barricade in front of you. Blocks movement and gunfire; can be destroyed.' },
    ],
    fortify: 0,
  },
  ember: {
    id: 'ember', team: 'attack', name: 'EMBER', role: 'FLASH',
    tagline: 'Light the room. Take the room.',
    bio: 'Breach-and-clear specialist. Ember blinds defenders, then steps through the opening.',
    accent: '#ff8460', accentHex: 0xff8460, visor: 0xff6a40,
    ratings: { health: 2, speed: 2, armor: 1 },
    primary: ['ranger', 'sr7'], defaultPrimary: 'ranger',
    secondary: ['p45'], defaultSecondary: 'p45',
    gadgets: [
      { id: 'flashbang', name: 'Flashbang', count: 2, cooldown: 0, icon: 'flash',
        desc: 'Thrown stun grenade. Blinds enemies who have line of sight to the blast for several seconds.' },
      { id: 'breach_satchel', name: 'Breach Satchel', count: 1, cooldown: 0, icon: 'pack',
        desc: 'Quick-fuse soft-wall charge. Opens drywall, glass, and barricades.' },
    ],
    fortify: 0,
  },
  vesper: {
    id: 'vesper', team: 'attack', name: 'VESPER', role: 'SUPPORT',
    tagline: 'Own the space between.',
    bio: 'Overwatch gunner. Vesper cuts sightlines with smoke and protects the defuser with a directional trap.',
    accent: '#d6b3ff', accentHex: 0xd6b3ff, visor: 0xc39bff,
    ratings: { health: 2, speed: 1, armor: 2 },
    primary: ['bulwark', 'vk77'], defaultPrimary: 'bulwark',
    secondary: ['p45'], defaultSecondary: 'p45',
    gadgets: [
      { id: 'smoke', name: 'Smoke Canister', count: 2, cooldown: 0, icon: 'smoke',
        desc: 'Throws a canister that builds a dense smoke screen. Blocks vision for both teams.' },
      { id: 'claymore', name: 'Sentinel Claymore', count: 1, cooldown: 0, icon: 'mine',
        desc: 'Places a directional proximity charge. Detonates when an enemy enters its cone.' },
    ],
    fortify: 0,
  },

  // ---------------------------------------------------------------- DEFENDERS
  snare: {
    id: 'snare', team: 'defend', name: 'SNARE', role: 'TRAP',
    tagline: 'Every doorway is a warning.',
    bio: 'Improvised explosives expert. Snare turns windows and chokepoints into lethal tripwires.',
    accent: '#ffcf5c', accentHex: 0xffcf5c, visor: 0xffc030,
    ratings: { health: 2, speed: 2, armor: 1 },
    primary: ['viper', 'm12_breacher'], defaultPrimary: 'viper',
    secondary: ['p45'], defaultSecondary: 'p45',
    gadgets: [
      { id: 'tripwire', name: 'Tripwire Mine', count: 2, cooldown: 0, icon: 'laser',
        desc: 'Places a laser tripwire across your position. The first enemy to cross it triggers an explosive charge.' },
    ],
    fortify: 4,
  },
  surge: {
    id: 'surge', team: 'defend', name: 'SURGE', role: 'REINFORCER',
    tagline: 'Steel with a heartbeat.',
    bio: 'Electrical warfare specialist. Surge supercharges reinforced walls and carries extra fortification kits.',
    accent: '#62c8ff', accentHex: 0x62c8ff, visor: 0x40b8ff,
    ratings: { health: 2, speed: 2, armor: 2 },
    primary: ['kite'], defaultPrimary: 'kite',
    secondary: ['p45'], defaultSecondary: 'p45',
    gadgets: [
      { id: 'volt_battery', name: 'Voltaic Battery', count: 2, cooldown: 0, icon: 'volt',
        desc: 'Attaches to a reinforced panel. Electrifies that wall: zaps intruders and drones, and destroys breaching charges.' },
    ],
    fortify: 6,
  },
  watch: {
    id: 'watch', team: 'defend', name: 'WATCH', role: 'INTEL',
    tagline: 'Nothing moves unseen.',
    bio: 'Signals intelligence operator. Watch seeds the building with sticky cameras that tag attackers for the whole team.',
    accent: '#8ef0e0', accentHex: 0x8ef0e0, visor: 0x70ffe8,
    ratings: { health: 1, speed: 3, armor: 1 },
    primary: ['kite', 'm12_breacher'], defaultPrimary: 'kite',
    secondary: ['p45'], defaultSecondary: 'p45',
    gadgets: [
      { id: 'argus_cam', name: 'Argus Camera', count: 3, cooldown: 0, icon: 'camera',
        desc: 'Throws a sticky sensor camera. It marks any attacker in its field of view on your HUD and minimap.' },
    ],
    fortify: 4,
  },
  mend: {
    id: 'mend', team: 'defend', name: 'MEND', role: 'MEDIC',
    tagline: 'The fight continues.',
    bio: 'Combat medic. Mend keeps the line standing with stim darts and trauma kits.',
    accent: '#6dffcf', accentHex: 0x6dffcf, visor: 0x50ffd0,
    ratings: { health: 1, speed: 2, armor: 1 },
    primary: ['kite'], defaultPrimary: 'kite',
    secondary: ['stim_pistol', 'p45'], defaultSecondary: 'stim_pistol',
    gadgets: [
      { id: 'bio_stim', name: 'Trauma Kit', count: 2, cooldown: 0, icon: 'heal',
        desc: 'Injects a trauma stim: heals you for 55 HP, or a nearby ally under your crosshair. The Stim Pistol (slot 2) fires healing darts.' },
    ],
    fortify: 4,
  },
  holdfast: {
    id: 'holdfast', team: 'defend', name: 'HOLDFAST', role: 'ANCHOR',
    tagline: 'Not one step back.',
    bio: 'Fortification anchor. Holdfast layers shields, wire, and explosives to make a site impossible to rush.',
    accent: '#ff9bac', accentHex: 0xff9bac, visor: 0xff7090,
    ratings: { health: 3, speed: 1, armor: 3 },
    primary: ['m12_breacher', 'viper'], defaultPrimary: 'm12_breacher',
    secondary: ['p45'], defaultSecondary: 'p45',
    gadgets: [
      { id: 'bulwark_shield', name: 'Bulwark Shield', count: 1, cooldown: 0, icon: 'shield',
        desc: 'Deploys a heavy ballistic barricade in front of you. Great for sealing a site angle.' },
      { id: 'shock_wire', name: 'Shock Wire', count: 2, cooldown: 0, icon: 'wire',
        desc: 'Deploys a coil of electrified razor wire. Slows and damages enemies who walk through it.' },
      { id: 'impact', name: 'Impact Grenade', count: 2, cooldown: 0, icon: 'grenade',
        desc: 'Throws a grenade that explodes on impact. Opens soft walls and punishes grouped attackers.' },
    ],
    fortify: 4,
  },
};

export const ATTACKER_IDS = ['atlas', 'kestrel', 'bastion', 'ember', 'vesper'];
export const DEFENDER_IDS = ['snare', 'surge', 'watch', 'mend', 'holdfast'];

export const BOT_NAMES = {
  attack: ['HALCYON', 'RAVEN', 'TALON', 'MAKO', 'JACKAL', 'CINDER', 'ORBIT'],
  defend: ['ONYX', 'KILO', 'VAULT', 'ECHO', 'SABLE', 'RIDGE', 'CIPHER'],
};

// ------------------------------------------------------------------ helpers
export function getOperatorsByTeam(team) {
  return (team === 'attack' ? ATTACKER_IDS : DEFENDER_IDS).map((id) => OPERATORS[id]);
}

export function operatorRatingStats(op) {
  const r = op.ratings;
  return {
    maxHealth: 100 + (r.health - 2) * 10,
    speedMul: 1 + (r.speed - 2) * 0.035,
    // Body-shot damage reduction from armor (headshots ignore armor).
    armorReduction: Math.max(0, (r.armor - 1) * 0.055),
  };
}

export function getGadgetDef(op, gadgetIndex) {
  return op.gadgets[gadgetIndex];
}

export function defaultLoadout(op) {
  return {
    primary: op.defaultPrimary || op.primary[0],
    secondary: op.defaultSecondary || op.secondary[0],
  };
}
