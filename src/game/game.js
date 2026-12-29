// ============================================================================
// BLACKSITE PROTOCOL — Match orchestration
// ============================================================================
// Owns agents, round state machine, defuser logic, hitscan resolution, damage
// & scoring, bot controllers, drone/free-cam/spectate cameras, Fortify Kit
// interaction and HUD state publication.  Engine / World / Effects / Audio /
// Player are created in main.js and handed to this class.
// ============================================================================
import * as THREE from 'three';
import { WEAPONS, weaponName } from '../data/weapons.js';
import { OPERATORS, ATTACKER_IDS, DEFENDER_IDS, BOT_NAMES, operatorRatingStats } from '../data/operators.js';
import { SITES, LEVEL_Y, ATTACKER_SPAWNS, DEFENDER_SPAWNS, BREACH_SPOTS, MAP_INFO } from '../data/mapData.js';
import {
  clamp, lerp, damp, wrapAngle, forwardFromYawPitch, spreadDirection, rayAABB, raySphere, moveCharacter,
} from './physics.js';
import { BOT_DIFFICULTY, BotController } from './bots.js';
import { GadgetManager } from './gadgets.js';
import { makeRadialTexture } from './textures.js';

const DEG = Math.PI / 180;
const _tDir = new THREE.Vector3();
const _tV = new THREE.Vector3();
const _tV2 = new THREE.Vector3();

export const ROUND_CONFIG = {
  prep: 28, action: 150, plant: 3.5, defuse: 4.0, detonate: 40, roundEnd: 5,
  winRounds: 4, fortifyHold: 1.15, pickupHold: 0.45,
};

const PREP_PLANS = {
  A: {
    camPos: [11.9, 2.5, -2.7], barrelStand: [9.0, 2.7], barrierPos: [10.2, 3.05], barrierYaw: Math.PI,
    wireSpots: [[11.0, 3.2, 0.0], [6.75, 1.0, -Math.PI / 2]],
  },
  B: {
    camPos: [-10.7, 5.95, -4.9], barrelStand: [-9.2, 1.0], barrierPos: [-10.7, 0.95], barrierYaw: Math.PI,
    wireSpots: [[-9.0, 1.15, 0.0], [-6.75, -3.0, Math.PI / 2]],
  },
};

// Fixed cameras and one slow aerial orbit used by WATCH MODE (bots only).
// Coordinates are metres in the same space as mapData.js (LEVEL_Y = [0, 3.6, 7.2]).
export const WATCH_CAMERAS = [
  { id: 'orbit', kind: 'orbit', name: 'ANNEX ORBIT', desc: 'Aerial circle around MERIDIAN ANNEX', fov: 55 },
  { id: 'vault', kind: 'fixed', level: 0, name: 'SITE A · VAULT', desc: 'Ground floor · east wing strongroom', pos: [7.05, 3.05, -3.45], look: [10.4, 0.85, 0.9], fov: 74 },
  { id: 'lab', kind: 'fixed', level: 1, name: 'SITE B · BIOTECH LAB', desc: 'Level 1 · west wing laboratory', pos: [-6.75, 6.5, 1.3], look: [-9.3, 4.3, 0.3], fov: 74 },
  { id: 'lobby', kind: 'fixed', level: 0, name: 'ATRIUM · LOBBY', desc: 'Ground floor · central atrium and south entrance', pos: [5.1, 3.05, 13.2], look: [-1.4, 1.0, 5.0], fov: 76 },
  { id: 'yard', kind: 'fixed', level: 0, name: 'EXTERIOR · STAGING', desc: 'South apron · attacker spawn', pos: [0.0, 4.9, 22.6], look: [0.0, 1.5, 15.6], fov: 60 },
  { id: 'overwatch', kind: 'fixed', level: 2, name: 'OVERWATCH ROOM', desc: 'Level 2 · command room above the vault', pos: [4.75, 10.25, -11.25], look: [8.4, 7.9, -4.6], fov: 74 },
];

const CAUSE_NAMES = {
  claymore: 'Sentinel Claymore', tripwire: 'Tripwire Mine', shock_wire: 'Shock Wire',
  volt_battery: 'Voltaic Battery', wasp_dart: 'Wasp Drone', impact: 'Impact Grenade',
  breach: 'Breach Charge', detonation: 'Defuser', shield_bash: 'Shield Bash',
};

const pickBotLoadout = (op) => ({
  primary: op.primary.find((id) => WEAPONS[id].category !== 'Shield') || op.defaultPrimary,
  secondary: op.secondary.includes('p45') ? 'p45' : op.secondary[0],
});

export class Game {
  constructor({ engine, world, effects, audio, player, glbs, canvas, settings }) {
    this.engine = engine; this.scene = engine.scene; this.camera = engine.camera;
    this.world = world; this.effects = effects; this.audio = audio; this.player = player;
    this.glbs = glbs; this.canvas = canvas; this.settings = settings || {};

    this.phase = 'menu'; this.time = 0; this.phaseTime = 0; this.menuTime = 0;
    this.timer = 0; this.phaseMax = 1; this.roundEndTimer = 0; this.paused = false;
    this.roundNumber = 0; this.wins = { attack: 0, defend: 0 };
    this.playerTeam = 'attack'; this.playerSpawnIndex = 4;
    this.playerAgent = null; this.agents = []; this.bots = [];
    this.killFeed = []; this.events = []; this._feedSeq = 0;
    this.roundResult = null; this.matchResult = null;
    this.defuser = this._blankDefuser();
    this.attackPlan = null; this.interact = null; this.hint = '';
    this.difficulty = BOT_DIFFICULTY[this.settings.difficulty] || BOT_DIFFICULTY.veteran;
    this.drone = null; this.freeCam = null;
    this.watchMode = false; this.watch = null;
    this.debugGod = false; this._extraBotCount = 0;
    this.hurtFlash = 0; this.fortifyHold = 0; this.pickupHold = 0;
    this.spectateTarget = null; this.spectateIndex = 0; this.spectateYaw = 0.5; this._spectateInit = false;
    this._lastHitSfx = 0; this._suppressWinCheck = false;
    this._menuLook = new THREE.Vector3(0, 4.4, 0);

    this.gadgets = new GadgetManager(this);
    this._bindWorldCallbacks();
    this._bindPlayerActions();
    this._buildDefuserVisual();
    this.player.setInputEnabled(false);
    this.applySettings(this.settings);
    this._updateMenuCamera(0.016);
  }

  // ================================================================ SETUP
  _blankDefuser() {
    return {
      state: 'none', carrier: null, site: null, pos: new THREE.Vector3(0, 0.2, 0),
      plantProgress: 0, plantAgent: null, plantLastTime: -9,
      defuseProgress: 0, defuseAgent: null, defuseLastTime: -9, channelAgent: null,
      pickupBotId: null, timer: 0, dropTime: 0, plantedBy: null, plantedAt: -9,
    };
  }

  _bindWorldCallbacks() {
    this.world.onPanelDestroyed = (panel, info) => this._onPanelDestroyed(panel, info || {});
    this.world.onPanelReinforced = (panel) => { this.world.ensureNav?.(); };
    this.world.onPanelDamaged = () => {};
  }

  _bindPlayerActions() {
    this.player.actions = {
      fireShot: (shot) => this.playerFireShot(shot),
      fireStim: (shot) => this.playerFireStim(shot),
      shieldBash: (shot) => this.playerShieldBash(shot),
      useGadget: () => this.gadgets.usePlayer(),
      cycleGadget: () => this.playerCycleGadget(),
      onDroneToggle: () => this.toggleDrone(),
      onJump: () => { const a = this.playerAgent; if (a) this.emitNoise(new THREE.Vector3(a.pos.x, a.pos.y + 0.2, a.pos.z), 6, 'jump', a); },
      onLand: (v) => { if (v > 4.5) this.emitNoise(new THREE.Vector3(this.player.body.pos.x, this.player.body.pos.y + 0.2, this.player.body.pos.z), 9, 'land', this.playerAgent); },
      emitNoise: (p, r, k) => this.emitNoise(p, r, k, this.playerAgent),
      onReloadStart: () => {}, onReloadEnd: () => {}, onWeaponSwitchStart: () => {}, onWeaponChanged: () => {},
    };
  }

  applySettings(settings = {}) {
    this.settings = { ...(this.settings || {}), ...settings };
    const s = this.settings;
    if (s.difficulty && BOT_DIFFICULTY[s.difficulty]) this.difficulty = BOT_DIFFICULTY[s.difficulty];
    else if (!this.difficulty) this.difficulty = BOT_DIFFICULTY.veteran;
    this.player.applySettings({ sensitivity: s.sensitivity ?? this.player.sensitivity, fov: s.fov ?? this.player.baseFov, masterVolume: s.masterVolume ?? 0.8 });
    if (this.audio?.setVolumes) this.audio.setVolumes(s.masterVolume ?? 0.8, s.sfxVolume ?? 0.9);
  }

  drainEvents() { const out = this.events; this.events = []; return out; }
  notify(text, kind = 'info') { if (!text) return; this.events.push({ type: 'toast', text, kind }); }
  siteById(id) { return SITES.find((s) => s.id === id) || SITES[0]; }

  // ================================================================ MATCH
  startMatch({ side, operatorId, loadout, settings, watch } = {}) {
    if (settings) this.applySettings(settings);
    this._exitDrone(false, true);
    if (this.freeCam) { this.player.setExternalMode('normal'); this.freeCam = null; }
    this._restoreWatchModels();
    this._disposeBots();
    this.agents = []; this.playerAgent = null; this.bots = [];
    this.watchMode = !!watch;
    this.watch = this.watchMode ? { kind: 'cam', povId: null, camIndex: 0 } : null;
    this.playerTeam = side === 'defend' ? 'defend' : 'attack';
    this.playerSpawnIndex = this.playerTeam === 'attack' ? 4 : 2;
    this.wins = { attack: 0, defend: 0 }; this.roundNumber = 0;
    this.killFeed = []; this.events = []; this.roundResult = null; this.matchResult = null;
    this.debugGod = false; this._extraBotCount = 0; this.debugSpawnCount = 0;
    this.time = 0; this.paused = false;
    if (this.watchMode) {
      // Bots only: both teams are bot controlled and the camera watches them.
      this.playerTeam = 'attack'; this.playerOpId = null; this.playerLoadout = null;
      this._buildAgents();
      this.player.setExternalMode('inactive'); this.player.setAlive(false); this.player.setInputEnabled(false);
      this.player.viewRoot.visible = false;
      this.audio.unlock?.();
      this.audio.startAmbient?.();
      this.engine.menuGrain = 0.015;
      this._beginRound();
      this.events.push({ type: 'matchStart', watch: true });
      return;
    }
    const op = OPERATORS[operatorId] && OPERATORS[operatorId].team === this.playerTeam ? OPERATORS[operatorId] : OPERATORS[this.playerTeam === 'attack' ? 'atlas' : 'snare'];
    this.playerOpId = op.id;
    this.playerLoadout = {
      primary: loadout?.primary && op.primary.includes(loadout.primary) ? loadout.primary : pickBotLoadout(op).primary,
      secondary: loadout?.secondary && op.secondary.includes(loadout.secondary) ? loadout.secondary : op.defaultSecondary,
    };
    this._buildAgents();
    this.player.setupLoadout(this.playerLoadout);
    this.audio.unlock?.();
    this.audio.startAmbient?.();
    this.engine.menuGrain = 0.015;
    this._beginRound();
    this.events.push({ type: 'matchStart', playerTeam: this.playerTeam, op: op.id });
  }

  _makeAgentObj(op, team, isPlayer, suffix, loadout, name) {
    const stats = operatorRatingStats(op);
    return {
      id: isPlayer ? 'player' : `${team[0]}_${suffix}_${op.id}`, name, team, op, isPlayer: !!isPlayer, loadout, stats,
      maxHealth: stats.maxHealth, health: stats.maxHealth, alive: true,
      pos: new THREE.Vector3(), body: { pos: new THREE.Vector3(), velY: 0, grounded: true, radius: 0.33, height: 1.78, stepUp: 0.55, blockedBy: null },
      yaw: team === 'attack' ? 0 : Math.PI, pitch: 0,
      kills: 0, deaths: 0, plants: 0, defuses: 0, score: 0,
      revealedUntil: 0, blindUntil: 0, stunUntil: 0, slowUntil: 0, lastHurtBy: null,
      gadgetCounts: op.gadgets.map((g) => g.count), gadgetCooldowns: new Array(op.gadgets.length).fill(0),
      fortifyLeft: op.fortify || 0, model: null, bot: null,
    };
  }

  _buildAgents() {
    const used = { attack: new Set(), defend: new Set() };
    const addTeam = (team, isPlayerTeam) => {
      const ids = team === 'attack' ? ATTACKER_IDS : DEFENDER_IDS;
      const spawns = team === 'attack' ? ATTACKER_SPAWNS : DEFENDER_SPAWNS;
      const names = BOT_NAMES[team];
      if (isPlayerTeam) {
        const pOp = OPERATORS[this.playerOpId];
        const a = this._makeAgentObj(pOp, team, true, '', this.playerLoadout, 'YOU');
        const sp = spawns[this.playerSpawnIndex]; a.pos.set(sp.x, 0, sp.z); used[team].add(this.playerSpawnIndex);
        this.playerAgent = a; this.agents.push(a);
        let ni = 0, si = 0;
        for (const id of ids) {
          if (id === pOp.id) continue;
          while (used[team].has(si)) si++;
          const b = this._makeAgentObj(OPERATORS[id], team, false, si, pickBotLoadout(OPERATORS[id]), names[ni % names.length]);
          const sp2 = spawns[si]; b.pos.set(sp2.x, 0, sp2.z); used[team].add(si); si++; ni++;
          this.agents.push(b);
        }
      } else {
        ids.forEach((id, i) => {
          const b = this._makeAgentObj(OPERATORS[id], team, false, i, pickBotLoadout(OPERATORS[id]), names[i % names.length]);
          const sp = spawns[i % spawns.length]; b.pos.set(sp.x, 0, sp.z);
          this.agents.push(b);
        });
      }
    };
    if (this.watchMode) { addTeam('attack', false); addTeam('defend', false); }
    else { addTeam(this.playerTeam, true); addTeam(this.playerTeam === 'attack' ? 'defend' : 'attack', false); }
    for (const a of this.agents) {
      if (a.isPlayer) continue;
      a.body.pos.copy(a.pos);
      const ctrl = new BotController(a, this);
      a.bot = ctrl; this.bots.push(ctrl);
    }
  }

  _disposeBots() {
    for (const c of this.bots) c.dispose?.();
    this.bots = [];
  }

  // ============================================================== ROUND FLOW
  _beginRound() {
    this.roundNumber++;
    this._exitDrone(false, true);
    if (this.freeCam) { this.player.setExternalMode('normal'); this.freeCam = null; }
    this.gadgets.resetRound(this.agents);
    this.world.resetDynamicMap();
    this.spectateTarget = null; this._spectateInit = false; this.interact = null; this.hint = '';
    this.fortifyHold = 0; this.pickupHold = 0; this.hurtFlash = 0; this._suppressWinCheck = false;

    // Reset every agent & place them at their team spawn.
    const used = { attack: new Set(), defend: new Set() };
    for (const team of ['attack', 'defend']) {
      const spawns = team === 'attack' ? ATTACKER_SPAWNS : DEFENDER_SPAWNS;
      let k = 0;
      for (const a of this.agents) {
        if (a.team !== team) continue;
        let idx;
        if (a.isPlayer) idx = this.playerSpawnIndex;
        else {
          while (used[team].has(k) || (team === this.playerTeam && k === this.playerSpawnIndex)) k++;
          idx = k++;
        }
        used[team].add(idx);
        const sp = spawns[idx % spawns.length];
        a.alive = true; a.health = a.maxHealth; a.revealedUntil = 0; a.blindUntil = 0; a.stunUntil = 0; a.slowUntil = 0; a.lastHurtBy = null; a.pitch = 0; a.yaw = team === 'attack' ? 0 : Math.PI;
        a.pos.set(sp.x, 0, sp.z); a.body.pos.copy(a.pos); a.body.velY = 0; a.body.grounded = true; a.body.blockedBy = null; a.body.height = team === 'attack' ? 1.78 : 1.78;
      }
    }
    const pa = this.playerAgent;
    if (!this.watchMode) {
      this.player.resetForRound({
        x: pa.pos.x, y: pa.pos.y, z: pa.pos.z, yaw: pa.yaw, pitch: 0, stats: pa.stats,
        boundMode: this.playerTeam === 'attack' ? 'outside' : 'inside',
      });
    }
    this.player.setInputEnabled(false);

    this._assignRoundTasks();
    for (const c of this.bots) {
      const a = c.agent;
      c.resetForRound({
        prepQueue: a._prepQueue || [], holdSite: a._holdSite || 'A', holdSlot: a._holdSlot ?? 0,
        attackSite: this.attackPlan.site, attackSlot: a._attackSlot ?? 0, holdFacing: a._holdFacing ?? 0,
      });
      c.breachTask = a._breachTask || null;
    }

    // Defuser starts with the player (attackers) or the first attacker bot.
    const du = this._blankDefuser();
    du.state = 'carried'; du.site = this.attackPlan.siteObj;
    du.carrier = (this.playerTeam === 'attack' && pa) ? pa : this.agents.find((a) => a.team === 'attack' && !a.isPlayer && a.alive);
    if (du.carrier) du.pos.set(du.carrier.pos.x, du.carrier.pos.y + 1.15, du.carrier.pos.z);
    this.defuser = du;
    this._hideDefuserVisual();

    this.phase = 'prep'; this.phaseTime = 0; this.timer = ROUND_CONFIG.prep; this.phaseMax = ROUND_CONFIG.prep;
    this.paused = false; this.roundResult = null;
    this.engine.setScreenFX({ damage: 0, blind: 0, lowHealth: 0, desat: 0, chroma: 0 });
    this.engine.menuGrain = 0.015;
    if (this.watchMode) {
      this.player.setExternalMode('inactive'); this.player.setAlive(false); this.player.setInputEnabled(false); this.player.clearInputs();
      const wa = this.watch.kind === 'pov' ? this.agents.find((a) => a.id === this.watch.povId) : null;
      if (wa?.model) wa.model.visible = false;
    } else {
      this.player.setExternalMode('normal'); this.player.setAlive(true); this.player.setInputEnabled(true); this.player.clearInputs();
    }
    this.audio.play('round_start', { volume: 0.65 });
    this.events.push({ type: 'roundStart', watch: this.watchMode, round: this.roundNumber, timer: this.timer, playerTeam: this.playerTeam, attackSite: this.attackPlan.site, siteName: this.attackPlan.siteObj.name });
  }

  _startActionPhase() {
    if (this.phase !== 'prep') return;
    this.phase = 'action'; this.phaseTime = 0; this.timer = ROUND_CONFIG.action; this.phaseMax = ROUND_CONFIG.action;
    if (this.playerAgent?.alive) this.player.boundMode = null;
    this.audio.play('round_start', { volume: 0.65, rate: 0.9 });
    this.events.push({ type: 'actionStart', watch: this.watchMode, timer: this.timer, playerTeam: this.playerTeam, attackSite: this.attackPlan.site });
    this.notify(this.watchMode ? `ACTION PHASE — ATTACKERS PUSH SITE ${this.attackPlan.site}` : (this.playerTeam === 'attack' ? `ACTION PHASE — BREACH SITE ${this.attackPlan.site}` : 'ACTION PHASE — DEFEND THE SITES'), 'info');
  }

  _endRound(winner, reason) {
    if (this.phase === 'roundOver' || this.phase === 'matchOver' || this.phase === 'menu') return;
    if (winner !== 'attack' && winner !== 'defend') return;
    if (this.drone) this._exitDrone(false, true);
    if (this.player.inputMode === 'freecam') { this.player.setExternalMode('normal'); this.freeCam = null; }
    this.phase = 'roundOver'; this.phaseTime = 0; this.roundEndTimer = ROUND_CONFIG.roundEnd;
    this.wins[winner] = Math.min(ROUND_CONFIG.winRounds, (this.wins[winner] || 0) + 1);
    this.roundResult = {
      winner, reason, round: this.roundNumber, wins: { ...this.wins }, playerWon: winner === this.playerTeam, watch: this.watchMode,
      matchOver: this.wins[winner] >= ROUND_CONFIG.winRounds, site: this.defuser.site?.id || this.attackPlan?.site || null,
    };
    this.interact = null; this.hint = ''; this._suppressWinCheck = false;
    this.player.setInputEnabled(false); this.player.clearInputs();
    if (!this.watchMode && this.playerAgent?.alive) { this.player.setExternalMode('normal'); this.player._applyCamera(0); this.player.camera.fov = this.player.baseFov; this.player.camera.updateProjectionMatrix(); }
    this.engine.setScreenFX({ damage: 0, blind: 0, lowHealth: 0, desat: 0, chroma: 0 });
    this.audio.play(this.roundResult.playerWon ? 'round_win' : 'round_lose', { volume: 0.8 });
    this.events.push({ type: 'roundEnd', ...this.roundResult });
    this.notify(`${winner === 'attack' ? 'ATTACKERS' : 'DEFENDERS'} WIN THE ROUND`, this.roundResult.playerWon ? 'heal' : 'warn');
  }

  _finishRoundOver() {
    if (this.roundResult?.matchOver) { this._endMatch(this.roundResult.winner); return; }
    this._beginRound();
  }

  _endMatch(winner) {
    this.phase = 'matchOver'; this.matchResult = { winner, wins: { ...this.wins }, playerWon: winner === this.playerTeam, watch: this.watchMode };
    this.interact = null; this.hint = '';
    this.player.setInputEnabled(false); this.player.clearInputs();
    this.engine.setScreenFX({ damage: 0, blind: 0, lowHealth: 0, desat: this.watchMode ? 0 : 0.35, chroma: 0 });
    this.audio.play(winner === this.playerTeam ? 'round_win' : 'round_lose', { volume: 0.9 });
    this.events.push({ type: 'matchEnd', ...this.matchResult });
  }

  endMatchToMenu() {
    this._exitDrone(false, true);
    if (this.freeCam) { this.player.setExternalMode('normal'); this.freeCam = null; }
    this._restoreWatchModels();
    this.watchMode = false; this.watch = null;
    this._disposeBots();
    this.agents = []; this.playerAgent = null; this.bots = [];
    this.gadgets.resetRound([]);
    this.world.resetDynamicMap();
    this._hideDefuserVisual();
    this.phase = 'menu'; this.paused = false; this.roundResult = null; this.matchResult = null;
    this.killFeed = []; this.events = []; this.interact = null; this.hint = '';
    this.player.setInputEnabled(false); this.player.setAlive(false); this.player.setExternalMode('inactive');
    this.engine.setScreenFX({ damage: 0, blind: 0, lowHealth: 0, desat: 0, chroma: 0 });
    this.audio.play('ui_back', { volume: 0.6 });
    this._updateMenuCamera(0.016);
  }

  setPaused(v) {
    if (this.phase === 'menu' || this.phase === 'matchOver') { this.paused = false; return; }
    this.paused = !!v;
    if (this.watchMode) { this.player.setInputEnabled(false); this.player.clearInputs(); return; }
    if (this.paused) { this.player.setInputEnabled(false); this.player.clearInputs(); }
    else if (this.phase === 'prep' || this.phase === 'action' || this.phase === 'planted') this.player.setInputEnabled(true);
  }

  // ============================================================ ROUND TASKS
  _faceYaw(px, pz, tx, tz) { return Math.atan2(-(tx - px), -(tz - pz)); }

  _standPoint(x, z, levelY) {
    const gy = this.world.supportAt(x, z, levelY + 1.05);
    return { x, y: gy === null ? levelY : gy, z };
  }

  _panelStandInfo(panel, site) {
    const side = panel.axis === 'x' ? (Math.sign(site.center.z - panel.at) || 1) : (Math.sign(site.center.x - panel.at) || 1);
    const px = panel.axis === 'x' ? panel.centerAlong : panel.at + side * 1.55;
    const pz = panel.axis === 'x' ? panel.at + side * 1.55 : panel.centerAlong;
    return { pos: { x: px, y: panel.baseY, z: pz }, yaw: this._faceYaw(px, pz, panel.center.x, panel.center.z) };
  }

  _doorStandInfo(door, site) {
    const side = door.axis === 'x' ? (Math.sign(site.center.z - door.at) || 1) : (Math.sign(site.center.x - door.at) || 1);
    const px = door.axis === 'x' ? door.center.x : door.at + side * 1.6;
    const pz = door.axis === 'x' ? door.at + side * 1.6 : door.center.z;
    return { pos: { x: px, y: door.baseY, z: pz }, yaw: this._faceYaw(px, pz, door.center.x, door.center.z) };
  }

  _assignRoundTasks() {
    const site = Math.random() < 0.5 ? 'A' : 'B';
    this.attackPlan = { site, siteObj: this.siteById(site) };
    const attackBots = this.agents.filter((a) => !a.isPlayer && a.team === 'attack');
    attackBots.forEach((a, i) => { a._attackSlot = i; a._breachTask = null; a._prepQueue = []; });
    const spots = BREACH_SPOTS.filter((s) => s.site === site);
    const atlasBot = attackBots.find((a) => a.op.id === 'atlas');
    const emberBot = attackBots.find((a) => a.op.id === 'ember');
    if (atlasBot) {
      const spot = spots.find((s) => s.type === 'hard');
      const gi = atlasBot.op.gadgets.findIndex((g) => g.id === 'hardline');
      if (spot && gi >= 0) atlasBot._breachTask = { spot, gadgetIdx: gi, done: false };
    }
    if (emberBot) {
      const spot = spots.find((s) => s.type === 'soft');
      const gi = emberBot.op.gadgets.findIndex((g) => g.id === 'breach_satchel');
      if (spot && gi >= 0) emberBot._breachTask = { spot, gadgetIdx: gi, done: false, usedByEmber: true };
    }
    const defBots = this.agents.filter((a) => !a.isPlayer && a.team === 'defend');
    const roles = defBots.length >= 5
      ? [['A', 0], ['A', 1], ['B', 2], ['B', 3], ['A', 4]]
      : [['A', 0], ['A', 1], ['B', 2], ['B', 3]];
    defBots.forEach((a, i) => {
      const [sid, slot] = roles[i];
      a._holdSite = sid; a._holdSlot = slot;
      const so = this.siteById(sid); const hp = so.defenderHolds[slot % so.defenderHolds.length];
      a._holdFacing = this._faceYaw(hp[0], hp[1], so.center.x, so.center.z);
      a._prepQueue = [];
    });
    this._buildPrepQueues(defBots);
    this.agents.filter((a) => a.team === 'attack' && !a.isPlayer).forEach((a) => { a._attackSlot = attackBots.indexOf(a); });
  }

  _buildPrepQueues(defBots) {
    const usedPanels = new Set(), usedDoors = new Set();
    const distTo = (site, x, z) => Math.hypot(x - site.center.x, z - site.center.z);
    const softNear = (site) => this.world.wallPanels
      .filter((p) => !p.destroyed && p.type === 'soft' && !p.reinforced && p.level === site.level && distTo(site, p.center.x, p.center.z) <= 7.5)
      .sort((a, b) => distTo(site, a.center.x, a.center.z) - distTo(site, b.center.x, b.center.z));
    const doorsNear = (site) => this.world.doors
      .filter((d) => !d.barricade && d.level === site.level && distTo(site, d.center.x, d.center.z) <= 8.5)
      .sort((a, b) => distTo(site, a.center.x, a.center.z) - distTo(site, b.center.x, b.center.z));
    const takePanel = (site) => { for (const p of softNear(site)) if (!usedPanels.has(p)) { usedPanels.add(p); return p; } return null; };
    const takeDoor = (site) => { for (const d of doorsNear(site)) if (!usedDoors.has(d)) { usedDoors.add(d); return d; } return null; };
    const reinforceTask = (panel, site) => { const st = this._panelStandInfo(panel, site); return { type: 'reinforce', pos: st.pos, yaw: st.yaw, delay: 1.0, panel }; };
    const barricadeTask = (door, site) => { const st = this._doorStandInfo(door, site); return { type: 'barricade', pos: st.pos, yaw: st.yaw, delay: 1.0, door }; };

    for (const a of defBots) {
      const site = this.siteById(a._holdSite); const plan = PREP_PLANS[a._holdSite];
      const levelY = LEVEL_Y[site.level];
      const gid = (id) => a.op.gadgets.findIndex((g) => g.id === id);
      const queue = [];
      if (a.op.id === 'surge') {
        const p1 = takePanel(site);
        if (p1) {
          const st = this._panelStandInfo(p1, site);
          queue.push(reinforceTask(p1, site));
          queue.push({ type: 'gadget', gadgetIdx: gid('volt_battery'), panel: p1, pos: st.pos, yaw: st.yaw, delay: 0.55 });
        }
        const p2 = takePanel(site);
        if (p2 && queue.length < 3) queue.push(reinforceTask(p2, site));
      } else if (a.op.id === 'snare') {
        const w = plan.wireSpots[0];
        const fx = -Math.sin(w[2]), fz = -Math.cos(w[2]);
        const stand = this._standPoint(w[0] + fx * 1.15, w[1] + fz * 1.15, levelY);
        queue.push({ type: 'gadget', gadgetIdx: gid('tripwire'), pos: stand, yaw: w[2], delay: 0.75, placePos: new THREE.Vector3(w[0], levelY, w[1]), placeYaw: w[2] });
        const dr = takeDoor(site); if (dr) queue.push(barricadeTask(dr, site));
      } else if (a.op.id === 'watch') {
        const camPos = plan.camPos.slice();
        const cy = this._faceYaw(camPos[0], camPos[2], site.plant.x, site.plant.z);
        const sp = a._holdSite === 'A' ? [8.4, 0.4] : [-8.0, 0.6];
        const stand = this._standPoint(sp[0], sp[1], levelY);
        queue.push({ type: 'gadget', gadgetIdx: gid('argus_cam'), pos: stand, yaw: cy, delay: 0.75, camPos, camYaw: cy });
        const dr = takeDoor(site); if (dr) queue.push(barricadeTask(dr, site));
        const p = takePanel(site); if (p && queue.length < 3) queue.push(reinforceTask(p, site));
      } else if (a.op.id === 'holdfast') {
        const bStand = this._standPoint(plan.barrelStand[0], plan.barrelStand[1], levelY);
        const bp = plan.barrierPos;
        queue.push({ type: 'gadget', gadgetIdx: gid('bulwark_shield'), pos: bStand, yaw: plan.barrierYaw, delay: 0.85, placePos: new THREE.Vector3(bp[0], levelY, bp[1]), placeYaw: plan.barrierYaw });
        const w = plan.wireSpots[1];
        const fx = -Math.sin(w[2]), fz = -Math.cos(w[2]);
        const wStand = this._standPoint(w[0] + fx * 1.15, w[1] + fz * 1.15, levelY);
        queue.push({ type: 'gadget', gadgetIdx: gid('shock_wire'), pos: wStand, yaw: w[2], delay: 0.7, placePos: new THREE.Vector3(w[0], levelY, w[1]), placeYaw: w[2] });
        const dr = takeDoor(site); if (dr) queue.push(barricadeTask(dr, site));
      } else {
        // Mend and any other defender: barricade, reinforce, barricade.
        const dr = takeDoor(site); if (dr) queue.push(barricadeTask(dr, site));
        const p = takePanel(site); if (p) queue.push(reinforceTask(p, site));
        if (queue.length < 3) { const dr2 = takeDoor(site); if (dr2) queue.push(barricadeTask(dr2, site)); }
      }
      if (queue.length === 0) {
        const p = takePanel(site); if (p) queue.push(reinforceTask(p, site));
        const dr = takeDoor(site); if (dr) queue.push(barricadeTask(dr, site));
      }
      a._prepQueue = queue.slice(0, 3);
    }
  }

  // ================================================================ UPDATE
  update(dt) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    if (this.phase === 'menu') { this.menuTime += dt; this._updateMenuCamera(dt); return; }
    if (this.phase === 'matchOver' || this.phase === 'idle') return;
    if (this.paused) return;
    if (this.phase === 'roundOver') {
      this.phaseTime += dt; this.roundEndTimer -= dt;
      for (const c of this.bots) c.update(dt);
      if (this.watchMode) this._updateWatchCamera(dt);
      this.player.endFrameEdges();
      if (this.roundEndTimer <= 0) this._finishRoundOver();
      return;
    }
    this._step(dt);
  }

  _step(dt) {
    this.time += dt; this.phaseTime += dt;
    const p = this.player, pa = this.playerAgent;
    if (!this.watchMode && !pa) return;
    this.timer -= dt;

    if (this.watchMode) {
      this._updateWatchCamera(dt);
    } else {
      if (pa.alive && p.inputMode === 'normal') pa.pos.copy(p.body.pos);
      this._updatePlayerCamera(dt);
      if (pa.alive && p.inputMode === 'normal') pa.pos.copy(p.body.pos);
      p.slowed = this.time < (pa.slowUntil || 0);
    }

    for (const c of this.bots) c.update(dt);
    this.gadgets.update(dt);
    if (!this.watchMode) this._updatePlayerInteract(dt);
    this._updateDefuserState(dt);
    this._updateDefuserVisual(dt);

    if (this.phase === 'prep') {
      if (this.timer <= 0) this._startActionPhase();
    } else if (this.phase === 'action') {
      if (this.timer <= 0) this._endRound('defend', 'time');
    } else if (this.phase === 'planted') {
      this.defuser.timer = Math.max(0, this.timer);
      if (this.defuser.state === 'planted' && this.timer <= 0) this._detonateDefuser();
    }

    this._updateScreenFX(dt);
    if (!this.watchMode && pa.alive && p.inputMode === 'normal') pa.pos.copy(p.body.pos);
    p.endFrameEdges();
  }

  _updateScreenFX(dt) {
    const pa = this.playerAgent;
    if (this.watchMode || !pa) { this.engine.setScreenFX({ damage: 0, blind: 0, lowHealth: 0, desat: 0, chroma: 0 }); return; }
    const blindRem = Math.max(0, (pa.blindUntil || 0) - this.time);
    const blind = blindRem > 0 ? clamp(0.25 + blindRem / 0.9, 0, 1) : 0;
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 1.9);
    const low = pa.alive ? clamp(1 - pa.health / 36, 0, 1) : 0;
    this.engine.setScreenFX({
      damage: clamp(this.hurtFlash, 0, 1), blind, lowHealth: low,
      desat: pa.alive ? 0 : 0.45, chroma: clamp(this.hurtFlash * 0.55 + (pa.alive && blindRem > 0 ? 0.3 : 0), 0, 1),
    });
  }

  _updateMenuCamera(dt) {
    const cam = this.camera;
    const a = this.menuTime * 0.055 + 0.6;
    const r = 31.5;
    cam.position.set(Math.sin(a) * r, 11.2 + Math.sin(a * 0.63) * 2.2, Math.cos(a) * r);
    cam.lookAt(this._menuLook);
    if (Math.abs(cam.fov - 55) > 0.01) { cam.fov = 55; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
  }

  // ======================================================== CAMERA MODES
  _updatePlayerCamera(dt) {
    const p = this.player, pa = this.playerAgent;
    if (!pa) return;
    if (p.inputMode === 'drone' && this.drone) { this._updateDrone(dt); return; }
    if (p.inputMode === 'freecam' && this.freeCam) { this._updateFreeCam(dt); return; }
    if (!pa.alive) {
      if (p.inputMode !== 'freecam') {
        if (p.inputMode !== 'spectate') p.setExternalMode('spectate');
        this._updateSpectate(dt);
      }
      return;
    }
    if (p.inputMode !== 'normal') p.setExternalMode('normal');
    if (p.inputEnabled && !this.paused) p.update(dt);
  }

  // ------------------------------------------------------------- watch mode
  // Bots-only demonstration. No player agent exists: the camera either rides
  // a living bot in first person (bot POV) or sits on a map camera.
  _restoreWatchModels() {
    for (const a of this.agents) if (a.model) a.model.visible = true;
  }

  _watchViews() {
    const out = [];
    for (const a of this.agents) if (a.alive) out.push({ kind: 'pov', id: a.id });
    WATCH_CAMERAS.forEach((_, i) => out.push({ kind: 'cam', index: i }));
    return out;
  }

  _watchKey(v) { return v.kind === 'pov' ? `pov:${v.id}` : `cam:${v.index}`; }

  _watchCurrent() {
    const w = this.watch; if (!w) return null;
    if (w.kind === 'pov') {
      const agent = this.agents.find((o) => o.id === w.povId && o.alive);
      if (agent) return { kind: 'pov', agent };
    }
    const n = WATCH_CAMERAS.length;
    const index = (((w.camIndex || 0) % n) + n) % n;
    return { kind: 'cam', cam: WATCH_CAMERAS[index], index };
  }

  getWatchInfo() {
    if (!this.watchMode || !this.watch) return null;
    const cur = this._watchCurrent(); if (!cur) return null;
    const views = this._watchViews();
    const key = cur.kind === 'pov' ? `pov:${cur.agent.id}` : `cam:${cur.index}`;
    const idx = Math.max(0, views.findIndex((v) => this._watchKey(v) === key));
    if (cur.kind === 'pov') {
      const a = cur.agent;
      const teamName = a.team === 'attack' ? 'ATTACK' : 'DEFEND';
      const weapon = a.bot?.weaponDef?.name || '';
      const site = this.attackPlan?.site || 'A';
      const job = a.team === 'defend' ? `HOLDING SITE ${a._holdSite || 'A'}` : (this.defuser.carrier === a ? `CARRYING DEFUSER · TARGET SITE ${site}` : `TARGET SITE ${site}`);
      return {
        kind: 'pov', kindLabel: 'BOT POV', title: `${a.op.name} · ${teamName}`,
        sub: `${a.name} · ${Math.max(0, Math.ceil(a.health))} HP · ${weapon} · ${job}`,
        index: idx, total: views.length, agent: a,
      };
    }
    return {
      kind: 'cam', kindLabel: cur.cam.kind === 'orbit' ? 'AERIAL CAMERA' : 'MAP CAMERA',
      title: cur.cam.name, sub: cur.cam.desc || '', index: idx, total: views.length, cam: cur.cam,
    };
  }

  _watchSetView(v) {
    const w = this.watch; if (!w || !v) return;
    if (w.kind === 'pov') {
      const prev = this.agents.find((o) => o.id === w.povId);
      if (prev?.model) prev.model.visible = true;
    }
    if (v.kind === 'pov') {
      const a = this.agents.find((o) => o.id === v.id && o.alive);
      if (a) {
        w.kind = 'pov'; w.povId = a.id;
        if (a.model) a.model.visible = false;
        return;
      }
      v = { kind: 'cam', index: w.camIndex || 0 };
    }
    const n = WATCH_CAMERAS.length;
    w.kind = 'cam'; w.povId = null;
    w.camIndex = (((v.index % n) + n) % n);
  }

  watchNext(dir = 1) {
    if (!this.watchMode || !this.watch || this.phase === 'menu') return;
    dir = dir < 0 ? -1 : 1;
    const cur = this._watchCurrent(), views = this._watchViews();
    if (!cur || !views.length) return;
    const key = cur.kind === 'pov' ? `pov:${cur.agent.id}` : `cam:${cur.index}`;
    let idx = views.findIndex((v) => this._watchKey(v) === key);
    if (idx < 0) idx = dir > 0 ? -1 : 0;
    this._watchSetView(views[(((idx + dir) % views.length) + views.length) % views.length]);
    this.audio.play('ui_click', { volume: 0.35 });
  }

  watchBot(dir = 1) {
    if (!this.watchMode || !this.watch || this.phase === 'menu') return;
    dir = dir < 0 ? -1 : 1;
    const alive = this.agents.filter((o) => o.alive); if (!alive.length) return;
    const cur = this._watchCurrent();
    let idx = cur?.kind === 'pov' ? alive.findIndex((o) => o.id === cur.agent.id) : -1;
    if (idx < 0) idx = dir > 0 ? -1 : 0;
    const pick = alive[(((idx + dir) % alive.length) + alive.length) % alive.length];
    this._watchSetView({ kind: 'pov', id: pick.id });
    this.audio.play('ui_click', { volume: 0.35 });
  }

  watchCam(dir = 1) {
    if (!this.watchMode || !this.watch || this.phase === 'menu') return;
    dir = dir < 0 ? -1 : 1;
    const cur = this._watchCurrent();
    const base = cur?.kind === 'cam' ? cur.index : (this.watch.camIndex || 0);
    this._watchSetView({ kind: 'cam', index: base + dir });
    this.audio.play('ui_click', { volume: 0.35 });
  }

  _watchAutoSwitch() {
    const w = this.watch; if (!w) return;
    const agents = this.agents;
    const ci = agents.findIndex((o) => o.id === w.povId);
    const prev = ci >= 0 ? agents[ci] : null;
    if (prev?.model) prev.model.visible = true;
    // A watched bot died: jump to the next living bot, otherwise a site camera.
    for (let k = 1; k <= agents.length; k++) {
      const a = agents[(((ci + k) % agents.length) + agents.length) % agents.length];
      if (a && a.alive) { this._watchSetView({ kind: 'pov', id: a.id }); return; }
    }
    const siteCam = this.attackPlan?.site === 'B' ? 'lab' : 'vault';
    const idx = WATCH_CAMERAS.findIndex((c) => c.id === siteCam);
    this._watchSetView({ kind: 'cam', index: idx >= 0 ? idx : 0 });
  }

  _watchSetFov(fov) {
    const cam = this.camera;
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
  }

  /** Yaw of the current view (used by the HUD compass). */
  getViewYaw() {
    if (!this.watchMode) return this.player.lookYaw;
    const w = this.watch;
    if (w?.kind === 'pov') { const a = this.agents.find((o) => o.id === w.povId); if (a) return a.yaw; }
    const d = _tV.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    return Math.atan2(-d.x, -d.z);
  }

  _updateWatchCamera(dt) {
    const w = this.watch; if (!w) return;
    const cam = this.camera;
    if (w.kind === 'pov') {
      const a = this.agents.find((o) => o.id === w.povId);
      if (!a || !a.alive) this._watchAutoSwitch();
      else {
        if (a.model && a.model.visible) a.model.visible = false;
        cam.position.set(a.pos.x, a.pos.y + 1.52, a.pos.z);
        cam.rotation.set(clamp(a.pitch || 0, -1.3, 1.3), a.yaw || 0, 0, 'YXZ');
        this._watchSetFov(this.player.baseFov || 78);
        cam.updateMatrixWorld(true);
        return;
      }
    }
    const n = WATCH_CAMERAS.length;
    const c = WATCH_CAMERAS[(((w.camIndex || 0) % n) + n) % n];
    if (c.kind === 'orbit') {
      const ang = this.time * 0.05 + 0.6, r = 31.5;
      cam.position.set(Math.sin(ang) * r, 11.2 + Math.sin(ang * 0.63) * 2.2, Math.cos(ang) * r);
      cam.lookAt(this._menuLook);
      this._watchSetFov(c.fov || 55);
    } else {
      cam.position.set(c.pos[0], c.pos[1], c.pos[2]);
      cam.lookAt(c.look[0], c.look[1], c.look[2]);
      this._watchSetFov(c.fov || 72);
    }
    cam.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------- drones
  toggleDrone() {
    if (this.watchMode) return;
    if (this.drone) { this._exitDrone(); return; }
    if (this.playerAgent?.alive) this.enterDrone('recon');
  }

  enterDrone(kind = 'recon') {
    const p = this.player, pa = this.playerAgent;
    if (this.watchMode || !pa || !pa.alive || this.drone) return false;
    if (this.phase === 'roundOver' || this.phase === 'matchOver' || this.phase === 'menu' || this.paused) return false;
    if (this.freeCam) { this.freeCam = null; }
    const fx = -Math.sin(p.lookYaw), fz = -Math.cos(p.lookYaw);
    const x = clamp(pa.pos.x + fx * 0.7, -25, 25), z = clamp(pa.pos.z + fz * 0.7, -19.6, 19.6);
    const gy = this.world.supportAt(x, z, pa.pos.y + 0.9);
    const y = (gy === null ? pa.pos.y : gy) + 0.34;
    const bodyPos = new THREE.Vector3(x, y, z);
    const d = {
      kind: kind === 'wasp' ? 'wasp' : 'recon', pos: bodyPos,
      body: { pos: bodyPos, velY: 0, grounded: true, radius: 0.2, height: 0.3, stepUp: 0.75, blockedBy: null },
      yaw: p.lookYaw, pitch: -0.14, darts: kind === 'wasp' ? 3 : 0, fireCooldown: 0, scanTimer: 0,
    };
    d.mesh = this._makeDroneMesh(d.kind);
    this.scene.add(d.mesh);
    this.drone = d;
    p.setExternalMode('drone'); p.setInputEnabled(true); p.clearInputs();
    this.audio.play('gadget', { volume: 0.55, rate: kind === 'wasp' ? 1.25 : 1.0 });
    this.notify(kind === 'wasp' ? 'WASP DRONE ONLINE — LMB SHOCK DART · V TO EXIT' : 'RECON DRONE ONLINE — LOOK TO MARK · V TO EXIT', 'info');
    return true;
  }

  _exitDrone(restore = true, keepInput = false) {
    if (!this.drone) return;
    const d = this.drone; this.drone = null;
    if (d.mesh) {
      this.scene.remove(d.mesh);
      d.mesh.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry?.dispose?.();
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => m?.dispose?.());
      });
    }
    const p = this.player;
    if (restore || p.inputMode === 'drone') {
      if (this.playerAgent?.alive) {
        p.setExternalMode('normal');
        p.camera.fov = p.baseFov; p.camera.updateProjectionMatrix();
        p._applyCamera(0);
      } else if (!keepInput) {
        p.setExternalMode('spectate');
      }
    }
    if (!keepInput) {
      this.audio.play('ui_back', { volume: 0.4 });
      p.clearInputs();
    }
  }

  _makeDroneMesh(kind) {
    const g = new THREE.Group();
    const accent = kind === 'wasp' ? 0x7dffb2 : 0x58d6ff;
    const bodyMat = new THREE.MeshStandardMaterial({ color: kind === 'wasp' ? 0x1d2a26 : 0x1c232b, metalness: 0.55, roughness: 0.45 });
    const accMat = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.4, metalness: 0.3, roughness: 0.4 });
    const tyreMat = new THREE.MeshStandardMaterial({ color: 0x0c0f12, roughness: 0.9 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(kind === 'wasp' ? 0.2 : 0.24, 0.075, kind === 'wasp' ? 0.32 : 0.3), bodyMat);
    body.position.y = 0.07; body.castShadow = true; g.add(body);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.06), accMat); strip.position.set(0, 0.115, -0.04); g.add(strip);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.14, 5), bodyMat); antenna.position.set(0.07, 0.17, 0.1); g.add(antenna);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 5), accMat); led.position.set(0.07, 0.245, 0.1); g.add(led);
    const wheelGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.05, 10); wheelGeo.rotateZ(Math.PI / 2);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const w = new THREE.Mesh(wheelGeo, tyreMat); w.position.set(sx * 0.145, 0.06, sz * 0.1); w.castShadow = true; g.add(w);
    }
    if (kind === 'wasp') {
      const emitter = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.12, 8), accMat);
      emitter.rotation.x = Math.PI / 2; emitter.position.set(0, 0.075, -0.2); g.add(emitter);
    }
    return g;
  }

  _updateDrone(dt) {
    const p = this.player, pa = this.playerAgent, d = this.drone;
    if (!pa.alive) { this._exitDrone(false); return; }
    const look = p.consumeLook();
    d.yaw -= look.dx * 0.00075;
    d.pitch = clamp(d.pitch - look.dy * 0.00075, -1.05, 0.85);
    d.fireCooldown = Math.max(0, d.fireCooldown - dt);
    const k = p.keys;
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const s = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const boost = k.has('ShiftLeft') ? 1.5 : 1;
    const sp = (d.kind === 'wasp' ? 6.2 : 4.9) * boost;
    const sinY = Math.sin(d.yaw), cosY = Math.cos(d.yaw);
    let wx = -sinY * f + cosY * s, wz = -cosY * f - sinY * s;
    const wl = Math.hypot(wx, wz); if (wl > 0) { wx /= wl; wz /= wl; }
    moveCharacter(this.world, d.body, wx * sp * dt, wz * sp * dt, dt, { stepUp: 0.75, gravity: 22 });
    d.body.pos.x = clamp(d.body.pos.x, -25, 25);
    d.body.pos.z = clamp(d.body.pos.z, -19.6, 19.6);
    d.pos.copy(d.body.pos);
    d.mesh.position.copy(d.pos);
    d.mesh.rotation.y = d.yaw; d.mesh.rotation.x = clamp(d.pitch * 0.35, -0.3, 0.3);

    const cam = this.camera;
    cam.position.set(d.pos.x, d.pos.y + 0.23, d.pos.z);
    cam.rotation.set(d.pitch, d.yaw, 0, 'YXZ');
    if (Math.abs(cam.fov - 84) > 0.01) { cam.fov = 84; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);

    const eye = cam.position;
    const fwd = forwardFromYawPitch(d.yaw, d.pitch, _tDir);
    d.scanTimer -= dt;
    if (d.scanTimer <= 0) {
      d.scanTimer = 0.1;
      for (const o of this.agents) {
        if (!o.alive || o.team === pa.team) continue;
        const chest = _tV.set(o.pos.x, o.pos.y + (o.isPlayer ? lerp(1.22, 0.98, p.crouchT) : 1.2), o.pos.z);
        const dx = chest.x - eye.x, dy = chest.y - eye.y, dz = chest.z - eye.z;
        const dist = Math.hypot(dx, dy, dz); if (dist > 21) continue;
        const tProj = dx * fwd.x + dy * fwd.y + dz * fwd.z; if (tProj < 0.4 || tProj > 21) continue;
        const perp = Math.hypot(dx - fwd.x * tProj, dy - fwd.y * tProj, dz - fwd.z * tProj);
        if (perp > 1.2 + tProj * 0.045) continue;
        if (this.gadgets.isVisionBlocked(eye, chest)) continue;
        if (!this.world.hasLineOfSight(eye, chest, pa.team, 25)) continue;
        if ((o.revealedUntil || 0) < this.time + 0.7) {
          o.revealedUntil = this.time + 1.5;
          this.audio.play('drone_mark', { volume: 0.32, rate: d.kind === 'wasp' ? 1.25 : 1.0 });
          this.effects.shockwave(chest, 0.8, d.kind === 'wasp' ? 0x7dffd0 : 0x58d6ff);
        }
      }
    }
    if (d.kind === 'wasp' && p.triggerFresh && d.fireCooldown <= 0 && d.darts > 0) {
      p.triggerFresh = false; d.fireCooldown = 0.55; d.darts--;
      this.gadgets.fireWaspDart(eye.clone(), fwd.clone(), pa);
      this.effects.muzzleFlash(eye.clone().addScaledVector(fwd, 0.35), 0.5, 0x7dffe6);
      if (d.darts <= 0) { this.notify('WASP DARTS EMPTY — FEED CLOSED', 'warn'); this._exitDrone(); return; }
    }
    if (p.justPressed.has('KeyV') || p.gadgetFresh || p.justPressed.has('Digit3')) { this._exitDrone(); }
  }

  // ------------------------------------------------------------- free cam
  toggleFreeCam() {
    if (this.watchMode || this.phase === 'menu' || this.phase === 'matchOver') return;
    const p = this.player;
    if (this.freeCam) {
      this.freeCam = null;
      if (p.inputMode === 'freecam') {
        p.setExternalMode(this.playerAgent?.alive ? 'normal' : 'spectate');
        if (this.playerAgent?.alive) { p.camera.fov = p.baseFov; p.camera.updateProjectionMatrix(); p._applyCamera(0); }
      }
      this.notify('FREE CAM OFF', 'info');
    } else {
      if (this.drone) this._exitDrone(false, true);
      this.freeCam = { pos: this.camera.position.clone(), yaw: p.lookYaw, pitch: p.lookPitch };
      p.setExternalMode('freecam'); p.setInputEnabled(true); p.clearInputs();
      this.notify('FREE CAM ON — WASD · SPACE/CTRL · SHIFT · V TO EXIT', 'info');
    }
  }

  _updateFreeCam(dt) {
    const p = this.player, f = this.freeCam; if (!f) return;
    if (p.justPressed.has('KeyV')) { this.toggleFreeCam(); return; }
    const look = p.consumeLook();
    f.yaw -= look.dx * 0.0008; f.pitch = clamp(f.pitch - look.dy * 0.0008, -1.5, 1.5);
    const k = p.keys;
    const fwd = forwardFromYawPitch(f.yaw, f.pitch, _tDir);
    const rx = Math.cos(f.yaw), rz = -Math.sin(f.yaw);
    let sp = k.has('ShiftLeft') ? 24 : 9; if (k.has('AltLeft')) sp *= 0.3;
    const mx = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0), ms = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const my = (k.has('Space') ? 1 : 0) - ((k.has('ControlLeft') || k.has('KeyC')) ? 1 : 0);
    if (mx) { f.pos.x += fwd.x * mx * sp * dt; f.pos.y += fwd.y * mx * sp * dt; f.pos.z += fwd.z * mx * sp * dt; }
    if (ms) { f.pos.x += rx * ms * sp * dt; f.pos.z += rz * ms * sp * dt; }
    if (my) f.pos.y += my * sp * dt;
    const cam = this.camera;
    cam.position.copy(f.pos); cam.rotation.set(f.pitch, f.yaw, 0, 'YXZ');
    if (Math.abs(cam.fov - 70) > 0.01) { cam.fov = 70; cam.updateProjectionMatrix(); }
  }

  // ------------------------------------------------------------- spectate
  _spectateCandidates() {
    const a = this.playerAgent; if (!a) return [];
    const mates = this.agents.filter((o) => o.alive && o.team === a.team && o !== a);
    if (mates.length) return mates;
    return this.agents.filter((o) => o.alive);
  }

  _updateSpectate(dt) {
    const p = this.player;
    const cands = this._spectateCandidates();
    if (p.triggerFresh || p.justPressed.has('Space')) { this.spectateIndex = ((this.spectateIndex || 0) + 1) % Math.max(1, cands.length); this._spectateInit = false; }
    let t = cands.length ? cands[this.spectateIndex % cands.length] : null;
    this.spectateTarget = t;
    const look = p.consumeLook();
    const cam = this.camera;
    if (Math.abs(cam.fov - 74) > 0.01) { cam.fov = 74; cam.updateProjectionMatrix(); }
    if (t) {
      if (look.dx) this.spectateYaw -= look.dx * 0.0009;
      if (!this._spectateInit) {
        this.spectateYaw = 0.55;
        const ang0 = t.yaw + this.spectateYaw;
        cam.position.set(t.pos.x + Math.sin(ang0) * 3.7, t.pos.y + 2.35, t.pos.z + Math.cos(ang0) * 3.7);
        this._spectateInit = true;
      } else {
        const ang = t.yaw + this.spectateYaw;
        const tx = t.pos.x + Math.sin(ang) * 3.7, ty = t.pos.y + 2.35, tz = t.pos.z + Math.cos(ang) * 3.7;
        const k = 1 - Math.exp(-8 * dt);
        cam.position.x += (tx - cam.position.x) * k; cam.position.y += (ty - cam.position.y) * k; cam.position.z += (tz - cam.position.z) * k;
      }
      cam.lookAt(t.pos.x - Math.sin(t.yaw) * 2.2, t.pos.y + 1.25, t.pos.z - Math.cos(t.yaw) * 2.2);
    } else {
      const c = this.defuser?.pos || new THREE.Vector3(0, 1, 0);
      const ang = this.time * 0.35;
      cam.position.set(c.x + Math.sin(ang) * 6.5, Math.max(c.y, 0.5) + 4.4, c.z + Math.cos(ang) * 6.5);
      cam.lookAt(c.x, Math.max(c.y, 0.5) + 0.6, c.z);
    }
  }

  // ================================================================ COMBAT
  playerCycleGadget() {
    const a = this.playerAgent, p = this.player; if (!a) return;
    const n = a.op.gadgets.length; if (!n) return;
    p.activeGadgetIndex = (p.activeGadgetIndex + 1) % n;
    const gd = a.op.gadgets[p.activeGadgetIndex];
    this.audio.play('ui_click', { volume: 0.45 });
    this.notify(`${gd.name.toUpperCase()} SELECTED — ${a.gadgetCounts?.[p.activeGadgetIndex] ?? 0} LEFT`, 'info');
    this.events.push({ type: 'gadgetCycle', index: p.activeGadgetIndex });
  }

  _playerMuzzle(out = new THREE.Vector3()) {
    const m = this.player.currentVM?.muzzle;
    if (m) { this.player.viewRoot.updateMatrixWorld(true); m.getWorldPosition(out); return out; }
    return out.copy(this.player.camera.position);
  }

  playerFireShot(shot) {
    const pa = this.playerAgent, def = shot.def;
    const muzzle = this._playerMuzzle(new THREE.Vector3());
    const pellets = def.pellets || 1;
    for (let i = 0; i < pellets; i++) {
      spreadDirection(shot.baseDir, shot.spreadDeg * DEG, Math.random, _tDir);
      this._resolveBullet(shot.origin, _tDir.clone(), def, pa, {
        isBot: false, damageScale: 1, maxDist: def.range + 34, tracerFrom: muzzle,
        tracer: pellets === 1 ? true : i < 2,
      });
    }
    this.emitNoise(shot.origin, def.noise, 'gunshot', pa);
  }

  playerFireStim(shot) {
    const pa = this.playerAgent, def = shot.def;
    const origin = this.player.camera.position.clone();
    const dir = forwardFromYawPitch(shot.yaw, shot.pitch, new THREE.Vector3());
    let best = null, bestDot = 0.972;
    for (const o of this.agents) {
      if (!o.alive || o.team !== pa.team || o === pa) continue;
      const chest = _tV.set(o.pos.x, o.pos.y + 1.15, o.pos.z);
      const dx = chest.x - origin.x, dy = chest.y - origin.y, dz = chest.z - origin.z;
      const d = Math.hypot(dx, dy, dz); if (d > def.range || d < 0.2) continue;
      const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
      if (dot < bestDot) continue;
      if (!this.world.hasLineOfSight(origin, chest, pa.team, def.range + 2)) continue;
      bestDot = dot; best = o;
    }
    const target = best || pa;
    const healed = this.gadgets._heal(pa, target, def.heal);
    const muzzle = this._playerMuzzle(new THREE.Vector3());
    this.effects.muzzleFlash(muzzle, 0.5, 0x6dffcf);
    this.audio.play('stim', { volume: 0.75 });
    this.events.push({ type: 'stim', healed, targetName: target.name });
  }

  playerShieldBash(shot) {
    const pa = this.playerAgent, def = shot.def;
    const origin = shot.origin;
    const fx = -Math.sin(shot.yaw), fz = -Math.cos(shot.yaw);
    let best = null, bestD = 2.25;
    for (const o of this.agents) {
      if (!o.alive || o.team === pa.team) continue;
      if (Math.abs(o.pos.y - pa.pos.y) > 1.6) continue;
      const dx = o.pos.x - origin.x, dz = o.pos.z - origin.z; const d = Math.hypot(dx, dz);
      if (d > bestD) continue;
      if (d > 0.25 && (dx * fx + dz * fz) / d < 0.3) continue;
      best = o; bestD = d;
    }
    this.emitNoise(origin, 8, 'melee', pa);
    if (best) {
      const pt = new THREE.Vector3(best.pos.x, best.pos.y + 1.15, best.pos.z);
      const dir = _tV.set(best.pos.x - origin.x, 0.1, best.pos.z - origin.z).normalize().clone();
      this.damageAgent(best, def.bash || 34, { source: pa, team: pa.team, weaponDef: def, zone: 'body', cause: 'shield_bash', point: pt, dir });
      this.effects.impact(pt, { x: -dir.x, y: 0.3, z: -dir.z }, 'shield');
      this.audio.play('shield', { volume: 0.85, rate: 1.15 });
    }
  }

  /** Entry point for bot gunfire. */
  fireBullet(opts) {
    const { origin, dir, weaponDef, shooter, maxDist, isBot = true, damageScale = 1, tracerFrom = null } = opts;
    return this._resolveBullet(origin, dir, weaponDef, shooter, {
      isBot, damageScale, maxDist: maxDist ?? (weaponDef.range + 34), tracerFrom, tracer: true,
    });
  }

  _falloff(def, dist) {
    if (dist <= def.falloffStart) return 1;
    if (dist >= def.falloffEnd) return dist > def.range ? Math.max(0.28, 0.42 - (dist - def.range) / 90) : 0.45;
    return lerp(1, 0.45, (dist - def.falloffStart) / Math.max(1, def.falloffEnd - def.falloffStart));
  }

  _raycastAgents(origin, dir, maxDist, shooter) {
    let best = null;
    for (const o of this.agents) {
      if (!o.alive || o.team === shooter.team) continue;
      const isP = o.isPlayer;
      const h = isP ? this.player.body.height : 1.82;
      const r = isP ? 0.3 : 0.32;
      const pos = o.pos;
      const headC = _tV.set(pos.x, pos.y + h - 0.13, pos.z);
      const hs = raySphere(origin, dir, headC, 0.17, maxDist);
      if (hs && (!best || hs.distance < best.dist)) {
        best = { agent: o, dist: hs.distance, zone: 'head', point: _tV2.copy(origin).addScaledVector(dir, hs.distance).clone() };
      }
      const min = new THREE.Vector3(pos.x - r, pos.y + 0.04, pos.z - r);
      const max = new THREE.Vector3(pos.x + r, pos.y + h - 0.2, pos.z + r);
      const box = new THREE.Box3(min, max);
      const bh = rayAABB(origin, dir, box, maxDist);
      if (bh && (!best || bh.distance < best.dist)) {
        best = { agent: o, dist: bh.distance, zone: 'body', point: new THREE.Vector3(origin.x + dir.x * bh.distance, origin.y + dir.y * bh.distance, origin.z + dir.z * bh.distance) };
      }
    }
    return best;
  }

  _resolveBullet(origin, dir, def, shooter, opts = {}) {
    const maxDist = opts.maxDist ?? (def.range + 34);
    const dmgScale = opts.damageScale ?? 1;
    const start = opts.tracerFrom || null;
    const agentHit = this._raycastAgents(origin, dir, maxDist, shooter);
    const limit = agentHit ? agentHit.dist : maxDist;
    const wh = this.world.raycast(origin, dir, limit, { ignoreTeam: shooter.team });

    if (wh && (!agentHit || wh.distance <= agentHit.dist)) {
      const point = wh.point || _tV.copy(origin).addScaledVector(dir, wh.distance);
      let kind = 'hard';
      if ((wh.kind === 'panel' || wh.kind === 'barricade') && wh.ref) {
        const p = wh.ref;
        if (p.isBarricade) kind = 'wood';
        else if (p.type === 'glass') kind = 'glass';
        else if (p.type === 'soft') kind = 'soft';
        else kind = 'hard';
        const fall = this._falloff(def, wh.distance);
        if (def.structureMul) this.world.damagePanel(p, def.damage * dmgScale * def.structureMul * fall, { cause: 'bullet', point: point.clone() });
      } else if (wh.kind === 'gadget') {
        this.gadgets.onWorldHit(wh, shooter, def, dir);
        kind = 'metal';
      } else if (wh.kind === 'prop') {
        const pk = wh.ref?.kind;
        kind = (pk === 'crate' || pk === 'barrel' || pk === 'shelf' || pk === 'desk' || pk === 'table' || pk === 'labBench') ? 'wood' : 'hard';
      } else if (wh.kind === 'rail') kind = 'metal';
      this.effects.impact(point, { x: wh.nx || 0, y: wh.ny || 0, z: wh.nz || 1 }, kind);
      if (start && opts.tracer !== false) this.effects.tracer(start, point, 0xffd7a0, opts.isBot ? 0.5 : 0.72);
      return { hit: 'world', point, kind };
    }

    if (agentHit) {
      const t = agentHit.agent, point = agentHit.point;
      let dmg = def.damage * dmgScale * this._falloff(def, agentHit.dist);
      if (agentHit.zone === 'head') dmg *= def.headMul ?? 1.5;

      // Ballistic shield: blocks hits from the front while raised.
      if (t.isPlayer && this.player.isShieldRaised()) {
        const fx = -Math.sin(this.player.lookYaw), fz = -Math.cos(this.player.lookYaw);
        const tx = origin.x - t.pos.x, tz = origin.z - t.pos.z; const l = Math.hypot(tx, tz) || 1;
        if ((tx * fx + tz * fz) / l > 0.35) {
          this.player.shieldHp = Math.max(0, this.player.shieldHp - dmg * 0.8);
          this.effects.impact(point, { x: -dir.x, y: 0.15, z: -dir.z }, 'shield');
          this.audio.playAt('shield', point, { volume: 0.95, refDistance: 3, maxDistance: 24 });
          if (this.player.shieldHp <= 0) {
            this.notify('BALLISTIC SHIELD BROKEN', 'warn');
            this.audio.play('breach', { volume: 0.5, rate: 1.6 });
            this.player.startSwitch(1);
          }
          if (start && opts.tracer !== false) this.effects.tracer(start, point, 0xffd7a0, 0.65);
          return { hit: 'shield', point };
        }
      }

      const dealt = this.damageAgent(t, dmg, {
        source: shooter, team: shooter.team, weaponDef: def, zone: agentHit.zone, point: point.clone(),
        dir: dir.clone(), cause: 'bullet', isBot: !!opts.isBot,
      });
      this.effects.impact(point, { x: -dir.x, y: -dir.y * 0.5, z: -dir.z }, 'agent');
      if (start && opts.tracer !== false) this.effects.tracer(start, point, 0xffd7a0, opts.isBot ? 0.5 : 0.72);
      return { hit: 'agent', agent: t, zone: agentHit.zone, damage: dealt };
    }

    if (start && opts.tracer !== false) this.effects.tracer(start, _tV.copy(origin).addScaledVector(dir, Math.min(maxDist, 42)), 0xffd7a0, 0.4);
    return null;
  }

  _hitmarker(headshot, kill, shielded = false) {
    const now = performance.now();
    const silent = !shielded && !kill && !headshot && now - this._lastHitSfx < 55;
    this.events.push({ type: 'hitmarker', headshot: !!headshot, kill: !!kill, shielded: !!shielded, silent });
    if (silent) return;
    this._lastHitSfx = now;
    this.audio.play(kill ? 'kill' : headshot ? 'headshot' : 'hit', { volume: kill ? 0.7 : 0.5, rate: shielded ? 1.3 : 1 });
  }

  damageAgent(target, amount, info = {}) {
    if (!target || !target.alive || !(amount > 0)) return 0;
    if (this.phase !== 'action' && this.phase !== 'planted') return 0;
    if (info.team && target.team === info.team && !info.friendlyFire) return 0;
    if (target.isPlayer && this.debugGod) return 0;
    const zone = info.zone || 'body';
    let dmg = amount;
    if (zone !== 'head' && !info.explosive && !String(info.cause || '').startsWith('wasp')) dmg *= (1 - (target.stats?.armorReduction || 0));
    dmg = Math.max(1, dmg);
    const before = target.health;
    target.health = Math.max(0, target.health - dmg);
    const applied = before - target.health;
    target.lastHurtBy = info.source || null;
    const enemySource = info.source && info.source.team !== target.team;
    if (info.source?.isPlayer && enemySource) this._hitmarker(zone === 'head', target.health <= 0, false);
    if (target.isPlayer) {
      this.hurtFlash = Math.min(1, this.hurtFlash + Math.min(0.85, applied / 42));
      this.audio.play('hit', { volume: 0.5, rate: 0.72 });
      this.events.push({ type: 'playerHurt', dir: info.dir ? { x: info.dir.x, z: info.dir.z } : null, amount: applied });
    }
    if (target.health <= 0) this._killAgent(target, { ...info, zone });
    else if (!target.isPlayer) target.bot?.onDamaged(info.source, applied, info);
    return applied;
  }

  explode(pos, opts = {}) {
    const { radius = 4, damage = 50, team = null, source = null, cause = 'explosion', cone = null, structureRadius = 0, structureDamage = 60, hard = false, scale = null } = opts;
    const sc = scale ?? clamp(radius / 4.5, 0.7, 1.7);
    this.effects.explosion(pos, sc, cause === 'flash' ? 0xfff0c0 : 0xffa24a);
    this.effects.shockwave(pos, radius * 0.9, 0xffb060);
    this.audio.playAt('explosion', pos, { volume: 1.0, refDistance: 7, maxDistance: 78, rolloff: 1.05, rate: 0.9 + Math.random() * 0.15 });
    this.emitNoise(pos, 42, 'explosion', source);
    const ccx = pos.x, ccy = pos.y, ccz = pos.z;
    for (const o of this.agents.slice()) {
      if (!o.alive) continue;
      if (team && o.team === team) continue;
      const chestY = o.pos.y + (o.isPlayer ? lerp(1.2, 0.95, this.player.crouchT) : 1.0);
      const dx = o.pos.x - ccx, dz = o.pos.z - ccz, dy = chestY - ccy;
      const d = Math.hypot(dx, dz, dy);
      if (d > radius) continue;
      if (cone) {
        const hd = Math.hypot(dx, dz) || 1;
        const fx = -Math.sin(cone.yaw), fz = -Math.cos(cone.yaw);
        if (hd > 1.0 && (dx * fx + dz * fz) / hd < Math.cos(cone.halfAngle)) continue;
      }
      const fall = clamp(1 - (d / radius) * 0.78, 0.22, 1);
      this.damageAgent(o, damage * fall, { source, team, cause, explosive: true, point: pos.clone(), zone: 'body' });
    }
    if (structureRadius > 0) {
      const candidates = [];
      for (const p of this.world.panels) if (!p.destroyed && !p.isBarricade && p.collider && p.collider.active) candidates.push(p);
      for (const p of candidates) {
        const a = p.collider.aabb;
        const nx = clamp(ccx, a.min.x, a.max.x), ny = clamp(ccy, a.min.y, a.max.y), nz = clamp(ccz, a.min.z, a.max.z);
        const d = Math.hypot(ccx - nx, ccy - ny, ccz - nz);
        if (d > structureRadius) continue;
        const fall = clamp(1 - d / (structureRadius + 0.4), 0.3, 1);
        this.world.damagePanel(p, structureDamage * fall, { cause: 'explosion', hard: !!hard, point: pos.clone() });
      }
    }
    this.gadgets.onExplosion(pos, radius, team || '__none__');
  }

  emitNoise(pos, radius, kind, source = null) {
    if (!this.bots) return;
    for (const c of this.bots) c.hearNoise?.(pos, radius, kind, source);
  }

  _killAgent(victim, info = {}) {
    if (!victim.alive) return;
    victim.alive = false; victim.health = 0; victim.deaths++; victim.deathTime = this.time; victim.revealedUntil = 0; victim.lastHurtBy = info.source || null;
    const killer = info.source && info.source !== victim && info.source.team !== victim.team ? info.source : null;
    const weapon = info.weaponDef ? weaponName(info.weaponDef.id) : (CAUSE_NAMES[info.cause] || 'Explosion');
    if (killer) { killer.kills = (killer.kills || 0) + 1; killer.score = (killer.score || 0) + 100 + (info.zone === 'head' ? 25 : 0); }
    if (victim.isPlayer) {
      const p = this.player;
      p.clearInputs(); p.setAlive(false);
      if (this.drone) this._exitDrone(false, true);
      if (p.inputMode !== 'freecam') {
        p.setExternalMode('spectate'); this.spectateTarget = null; this.spectateIndex = 0; this._spectateInit = false;
      }
      this.hurtFlash = 1;
      this.events.push({ type: 'playerDied', by: killer?.name || CAUSE_NAMES[info.cause] || 'THE BLAST', weapon });
    } else victim.bot?.onDeath();
    if (victim === this.defuser.carrier && this.defuser.state === 'carried') this._dropDefuser(victim);
    const entry = {
      id: ++this._feedSeq, killer: killer ? killer.name : null, killerTeam: killer?.team || null, killerOp: killer?.op.name || null, killerId: killer?.id || null,
      victim: victim.name, victimId: victim.id, victimTeam: victim.team, victimOp: victim.op.name, weapon, headshot: info.zone === 'head', time: this.time,
    };
    this.killFeed.push(entry); if (this.killFeed.length > 8) this.killFeed.shift();
    this.events.push({ type: 'kill', entry });
    this._checkWinConditions();
  }

  // ================================================================ DEFUSER
  aliveCount(team) { let n = 0; for (const a of this.agents) if (a.alive && a.team === team) n++; return n; }

  _inPlantZone(agent, site) {
    if (!site) return false;
    if (Math.abs(agent.pos.y - LEVEL_Y[site.level]) > 1.0) return false;
    const b = site.bounds;
    return agent.pos.x >= b.minX - 0.2 && agent.pos.x <= b.maxX + 0.2 && agent.pos.z >= b.minZ - 0.2 && agent.pos.z <= b.maxZ + 0.2;
  }

  _dropDefuser(carrier) {
    const du = this.defuser;
    if (du.state !== 'carried') return;
    du.state = 'dropped'; du.carrier = null; du.plantProgress = 0; du.plantLastTime = -9; du.dropTime = this.time; du.pickupBotId = null;
    const gy = this.world.supportAt(carrier.pos.x, carrier.pos.z, carrier.pos.y + 1.0);
    du.pos.set(carrier.pos.x, (gy === null ? carrier.pos.y : gy) + 0.22, carrier.pos.z);
    this.notify('DEFUSER DROPPED', 'warn');
    this.events.push({ type: 'defuserDropped', pos: du.pos.clone() });
  }

  _channelPlant(agent, dt) {
    const du = this.defuser;
    if (du.state !== 'carried' || du.carrier !== agent || this.phase !== 'action') return;
    const site = du.site || this.attackPlan?.siteObj;
    if (!this._inPlantZone(agent, site)) return;
    du.site = site; du.plantAgent = agent; du.plantLastTime = this.time; du.plantProgress += dt;
    if (du.plantProgress >= ROUND_CONFIG.plant) this._completePlant(agent);
  }

  plantByBot(agent, dt) {
    if (!agent || !agent.alive || this.defuser.carrier !== agent) return;
    this._channelPlant(agent, dt);
  }

  _completePlant(agent) {
    const du = this.defuser;
    if (du.state !== 'carried') return;
    const site = du.site || this.attackPlan.siteObj;
    du.state = 'planted'; du.site = site; du.plantedBy = agent; du.plantProgress = ROUND_CONFIG.plant;
    du.timer = ROUND_CONFIG.detonate; du.plantedAt = this.time; du.defuseProgress = 0; du.defuseAgent = null; du.defuseLastTime = -9; du.channelAgent = null; du.carrier = null; du.pickupBotId = null;
    du.pos.set(site.plant.x, LEVEL_Y[site.level] + 0.12, site.plant.z);
    agent.plants = (agent.plants || 0) + 1; agent.score = (agent.score || 0) + 200;
    this.phase = 'planted'; this.phaseTime = 0; this.timer = ROUND_CONFIG.detonate; this.phaseMax = ROUND_CONFIG.detonate;
    this.audio.play('plant', { volume: 0.9 });
    this.effects.shockwave(du.pos, 2.6, 0xffb454);
    this.notify(`DEFUSER PLANTED AT SITE ${site.id}`, agent.isPlayer ? 'heal' : 'warn');
    this.events.push({ type: 'planted', site: site.id, by: agent.name, team: agent.team, timer: this.timer });
    this._checkWinConditions();
  }

  _channelDefuse(agent, dt) {
    const du = this.defuser;
    if (this.phase !== 'planted' || du.state !== 'planted' || agent.team !== 'defend') return;
    const d = Math.hypot(agent.pos.x - du.pos.x, agent.pos.z - du.pos.z);
    if (d > 2.35 || Math.abs(agent.pos.y - du.pos.y) > 1.75) return;
    const ch = du.channelAgent;
    if (ch && ch !== agent && ch.alive && this.time - (du.defuseLastTime ?? -9) < 0.3) { if (!agent.isPlayer) return; }
    du.channelAgent = agent; du.defuseAgent = agent; du.defuseLastTime = this.time; du.defuseProgress += dt;
    if (du.defuseProgress >= ROUND_CONFIG.defuse) this._completeDefuse(agent);
  }

  defuseByBot(agent, dt) {
    if (!agent || !agent.alive) return;
    this._channelDefuse(agent, dt);
  }

  _completeDefuse(agent) {
    const du = this.defuser;
    if (du.state !== 'planted') return;
    du.state = 'defused'; du.defuseProgress = ROUND_CONFIG.defuse; du.channelAgent = null;
    agent.defuses = (agent.defuses || 0) + 1; agent.score = (agent.score || 0) + 300;
    this.audio.play('defuse', { volume: 0.9 });
    this.events.push({ type: 'defused', by: agent.name, team: agent.team });
    this._endRound('defend', 'defuse');
  }

  _detonateDefuser() {
    const du = this.defuser;
    if (du.state !== 'planted') return;
    const pos = du.pos.clone();
    du.state = 'detonated'; du.channelAgent = null;
    this.effects.explosion(pos.clone().setY(pos.y + 0.6), 3.2, 0xffc070);
    this.effects.shockwave(pos, 14, 0xffb454); this.effects.shockwave(pos, 9, 0xffffff);
    this.audio.play('explosion', { volume: 1 });
    this.audio.play('round_start', { volume: 0.35, rate: 0.55 });
    this._suppressWinCheck = true;
    for (const o of this.agents.slice()) {
      if (!o.alive) continue;
      const d = Math.hypot(o.pos.x - pos.x, o.pos.z - pos.z) + Math.abs(o.pos.y - pos.y) * 0.6;
      if (d < 11.5) this.damageAgent(o, 180, { source: null, team: null, cause: 'detonation', explosive: true, point: pos.clone(), zone: 'body' });
    }
    this._suppressWinCheck = false;
    this._endRound('attack', 'detonation');
  }

  pickupByBot(agent) {
    const du = this.defuser;
    if (!agent || !agent.alive || du.state !== 'dropped') return false;
    const d = Math.hypot(agent.pos.x - du.pos.x, agent.pos.z - du.pos.z);
    if (d > 2.2) return false;
    du.state = 'carried'; du.carrier = agent; du.pickupBotId = null; du.plantProgress = 0; du.plantLastTime = -9;
    du.pos.set(agent.pos.x, agent.pos.y + 1.15, agent.pos.z);
    agent.score = (agent.score || 0) + 25;
    this.notify(`${agent.name} PICKED UP THE DEFUSER`, 'info');
    this.audio.playAt('gadget', du.pos, { volume: 0.6, refDistance: 3, maxDistance: 20 });
    this.events.push({ type: 'pickup', by: agent.name, team: agent.team });
    return true;
  }

  _pickupByPlayer() {
    const du = this.defuser, a = this.playerAgent;
    if (du.state !== 'dropped') return;
    if (Math.hypot(du.pos.x - a.pos.x, du.pos.z - a.pos.z) > 2.4) return;
    du.state = 'carried'; du.carrier = a; du.pickupBotId = null; du.plantProgress = 0; du.plantLastTime = -9;
    du.pos.set(a.pos.x, a.pos.y + 1.15, a.pos.z);
    a.score = (a.score || 0) + 25;
    this.notify(`DEFUSER PICKED UP — PLANT IT AT SITE ${du.site?.id || this.attackPlan?.site}`, 'heal');
    this.audio.play('gadget', { volume: 0.65 });
    this.events.push({ type: 'pickup', by: a.name, team: a.team });
  }

  _updateDefuserState(dt) {
    const du = this.defuser, now = this.time;
    if (du.state === 'carried') {
      const c = du.carrier;
      if (c && c.alive) {
        du.pos.set(c.pos.x, c.pos.y + 1.15, c.pos.z);
        if (now - du.plantLastTime > 0.25) du.plantProgress = Math.max(0, du.plantProgress - dt * 2.2);
      } else if (du.carrier) this._dropDefuser(du.carrier);
    } else if (du.state === 'dropped') {
      // Sticky assignment: recomputing the nearest bot every frame makes two
      // equally-close bots swap the pickup goal constantly and neither arrives.
      let cur = du.pickupBotId ? this.agents.find((o) => o.id === du.pickupBotId && o.alive && o.team === 'attack' && !o.isPlayer) : null;
      if (!cur) {
        let best = null, bestD = Infinity;
        for (const o of this.agents) {
          if (!o.alive || o.team !== 'attack' || o.isPlayer) continue;
          const d = Math.hypot(o.pos.x - du.pos.x, o.pos.z - du.pos.z) + Math.abs(o.pos.y - du.pos.y) * 0.6;
          if (d < bestD) { bestD = d; best = o; }
        }
        cur = best;
      }
      du.pickupBotId = cur ? cur.id : null;
    } else if (du.state === 'planted') {
      du.timer = Math.max(0, this.timer);
      const ch = du.channelAgent;
      if (ch && (!ch.alive || Math.hypot(ch.pos.x - du.pos.x, ch.pos.z - du.pos.z) > 2.7 || Math.abs(ch.pos.y - du.pos.y) > 1.9)) du.channelAgent = null;
      if (now - du.defuseLastTime > 0.3) {
        du.channelAgent = null;
        du.defuseProgress = Math.max(0, du.defuseProgress - dt * 1.5);
        if (du.defuseProgress <= 0) du.defuseAgent = null;
      }
    }
  }

  _updatePlayerInteract(dt) {
    this.interact = null;
    const p = this.player, a = this.playerAgent;
    if (!a || !a.alive) { this.fortifyHold = 0; this.pickupHold = 0; return; }
    if (this.phase !== 'prep' && this.phase !== 'action' && this.phase !== 'planted') return;
    if (p.inputMode !== 'normal' || !p.inputEnabled) { this.fortifyHold = 0; return; }
    const held = p.isInteractHeld();

    // Prep phase: Fortify Kit (defenders only).
    if (this.phase === 'prep') {
      if (a.team !== 'defend') return;
      const { origin, dir } = this.gadgets._playerAim();
      const target = this.gadgets.getFortifyTarget(origin, dir, a);
      if (!target) { this.fortifyHold = 0; return; }
      if ((a.fortifyLeft || 0) <= 0) { this.interact = { label: 'NO FORTIFY KITS LEFT', key: 'F', progress: null, disabled: true }; this.fortifyHold = 0; return; }
      this.interact = { label: target.label, key: 'F', progress: clamp(this.fortifyHold / ROUND_CONFIG.fortifyHold, 0, 1) };
      if (held) {
        this.fortifyHold += dt;
        if (this.fortifyHold >= ROUND_CONFIG.fortifyHold) {
          const ok = this.gadgets.fortify(a, target);
          this.fortifyHold = 0;
          if (ok) { this.notify(target.type === 'reinforce' ? 'WALL REINFORCED' : 'DOOR BARRICADED', 'heal'); this.events.push({ type: 'fortify', kind: target.type }); }
        }
      } else this.fortifyHold = Math.max(0, this.fortifyHold - dt * 2.4);
      return;
    }
    this.fortifyHold = 0;

    const du = this.defuser;
    if (du.state === 'carried' && du.carrier === a) {
      const site = du.site || this.attackPlan?.siteObj;
      if (site && this._inPlantZone(a, site)) {
        this.interact = { label: `PLANT DEFUSER · SITE ${site.id}`, key: 'F', progress: clamp(du.plantProgress / ROUND_CONFIG.plant, 0, 1) };
        if (held && a.body.grounded) this._channelPlant(a, dt);
      }
      return;
    }
    if (du.state === 'dropped') {
      const d = Math.hypot(du.pos.x - a.pos.x, du.pos.z - a.pos.z) + Math.abs(du.pos.y - a.pos.y) * 0.5;
      if (d < 2.2) {
        this.interact = { label: 'PICK UP DEFUSER', key: 'F', progress: clamp(this.pickupHold / ROUND_CONFIG.pickupHold, 0, 1) };
        if (held) {
          this.pickupHold += dt;
          if (this.pickupHold >= ROUND_CONFIG.pickupHold) { this.pickupHold = 0; this._pickupByPlayer(); }
        } else this.pickupHold = Math.max(0, this.pickupHold - dt * 2);
      } else this.pickupHold = 0;
      return;
    }
    this.pickupHold = 0;
    if (du.state === 'planted') {
      const d = Math.hypot(du.pos.x - a.pos.x, du.pos.z - a.pos.z);
      if (d < 2.2 && Math.abs(du.pos.y - a.pos.y) < 1.9) {
        this.interact = { label: 'DEFUSE DEFUSER', key: 'F', progress: clamp(du.defuseProgress / ROUND_CONFIG.defuse, 0, 1) };
        if (held) this._channelDefuse(a, dt);
      }
    }
  }

  _checkWinConditions() {
    if (this._suppressWinCheck) return;
    if (this.phase !== 'action' && this.phase !== 'planted') return;
    const atk = this.aliveCount('attack'), def = this.aliveCount('defend');
    if (this.phase === 'planted') {
      if (def === 0) this._endRound('attack', 'elimination');
      return;
    }
    if (atk === 0) { this._endRound('defend', 'elimination'); return; }
    if (def === 0) this._endRound('attack', 'elimination');
  }

  // ======================================================== WORLD FX
  _onPanelDestroyed(panel, info = {}) {
    if (!panel) return;
    const c = new THREE.Vector3(panel.center.x, panel.baseY + 1.3, panel.center.z);
    const normal = panel.axis === 'x' ? { x: 0, y: 0, z: 1 } : { x: 1, y: 0, z: 0 };
    if (panel.isBarricade) {
      this.effects.spawnDebris(c, normal, 'wood', 16, { size: 0.16 });
      this.effects.dust(c, normal, 8, { color: 0xa88f68, size: 0.6 });
      this.audio.playAt('breach', c, { volume: 0.9, refDistance: 5, maxDistance: 32, rate: 1.3 });
      this.emitNoise(c, 22, 'breach', null);
    } else if (panel.type === 'glass') {
      this.effects.glassBurst(c, normal);
      this.effects.spawnDebris(c, normal, 'glass', 18, { size: 0.12 });
      this.audio.playAt('breach', c, { volume: 0.85, refDistance: 5, maxDistance: 34, rate: 1.55 });
      this.emitNoise(c, 20, 'breach', null);
    } else if (panel.type === 'soft') {
      this.effects.dust(c, normal, 16, { color: 0xc4b79e, size: 0.8, speed: 1.7 });
      this.effects.spawnDebris(c, normal, 'soft', 22, { size: 0.16 });
      this.audio.playAt('breach', c, { volume: 1.0, refDistance: 6, maxDistance: 42, rate: info.cause === 'softbreach' ? 0.85 : 1.15 });
      this.emitNoise(c, 28, 'breach', null);
    } else {
      this.effects.dust(c, normal, 20, { color: 0x9b9b96, size: 0.9, speed: 2.0 });
      this.effects.spawnDebris(c, normal, 'hard', 24, { size: 0.18, exterior: !!panel.exterior });
      this.audio.playAt('breach', c, { volume: 1.1, refDistance: 6, maxDistance: 46, rate: 0.75 });
      this.emitNoise(c, 34, 'breach', null);
    }
  }

  _buildDefuserVisual() {
    const g = new THREE.Group(); g.visible = false; this.scene.add(g);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.24, 0.2), new THREE.MeshStandardMaterial({ color: 0x222a31, metalness: 0.55, roughness: 0.45 }));
    body.position.y = 0.14; body.castShadow = true; g.add(body);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.025), new THREE.MeshStandardMaterial({ color: 0xffb454, emissive: 0xff8a20, emissiveIntensity: 1.2 }));
    strip.position.set(0, 0.16, -0.11); g.add(strip);
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.05), new THREE.MeshStandardMaterial({ color: 0x0e1216, roughness: 0.7 })); handle.position.y = 0.28; g.add(handle);
    this._defLedMat = new THREE.MeshBasicMaterial({ color: 0xff4030, toneMapped: false });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), this._defLedMat); led.position.set(0.1, 0.27, -0.06); g.add(led);
    const tex = makeRadialTexture('rgba(255,196,96,1)', 'rgba(255,120,30,0)', 128, 0.2);
    this._defBeam = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0.7 }));
    this._defBeam.scale.set(1.9, 1.9, 1); this._defBeam.position.set(0, 0.42, 0); g.add(this._defBeam);
    this._defGroup = g;
  }

  _hideDefuserVisual() { if (this._defGroup) this._defGroup.visible = false; }

  _updateDefuserVisual() {
    const g = this._defGroup, du = this.defuser; if (!g) return;
    const show = du.state === 'dropped' || du.state === 'planted';
    g.visible = show; if (!show) return;
    const t = this.time || 0;
    g.position.copy(du.pos);
    if (du.state === 'planted') {
      g.rotation.y = 0; g.scale.setScalar(1.15);
      this._defLedMat.color.setHex(Math.sin(t * 10) > 0 ? 0xff4030 : 0x551008);
      this._defBeam.material.color.setHex(0xff7a50);
    } else {
      g.rotation.y = t * 0.5; g.scale.setScalar(0.85);
      this._defLedMat.color.setHex(Math.sin(t * 5) > 0 ? 0xffc060 : 0x553008);
      this._defBeam.material.color.setHex(0xffc060);
    }
    this._defBeam.material.opacity = 0.55 + 0.25 * Math.sin(t * 5.5);
  }

  // ================================================================ HUD
  getScoreboard() {
    const mk = (o) => ({
      id: o.id, name: o.name, opId: o.op.id, opName: o.op.name, role: o.op.role, isPlayer: !!o.isPlayer, team: o.team,
      kills: o.kills || 0, deaths: o.deaths || 0, plants: o.plants || 0, defuses: o.defuses || 0, score: o.score || 0,
      alive: o.alive, health: Math.ceil(o.health),
    });
    const byScore = (a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths;
    return {
      attack: this.agents.filter((a) => a.team === 'attack').map(mk).sort(byScore),
      defend: this.agents.filter((a) => a.team === 'defend').map(mk).sort(byScore),
    };
  }

  /** HUD state for WATCH MODE: both teams visible, no player vitals or weapon. */
  _getWatchHudState() {
    const info = this.getWatchInfo();
    const du = this.defuser; const siteObj = this.attackPlan?.siteObj; const site = this.attackPlan?.site || 'A';
    const watched = info?.kind === 'pov' ? info.agent : null;
    const cam = watched ? null : WATCH_CAMERAS[(((this.watch.camIndex || 0) % WATCH_CAMERAS.length) + WATCH_CAMERAS.length) % WATCH_CAMERAS.length];
    const camPos = this.camera.position;
    const self = watched
      ? { x: watched.pos.x, z: watched.pos.z, y: watched.pos.y, yaw: watched.yaw, show: true }
      : { x: camPos.x, z: camPos.z, y: cam?.kind === 'orbit' ? 11 : LEVEL_Y[cam?.level ?? 0], yaw: this.getViewYaw(), show: false };
    const mapAgents = [];
    for (const o of this.agents) {
      if (!o.alive) continue;
      mapAgents.push({ id: o.id, x: o.pos.x, y: o.pos.y, z: o.pos.z, team: o.team, isPlayer: false, op: o.op.id, name: o.name, ally: watched ? o.team === watched.team : false });
    }
    const revealDef = du.state !== 'none' && du.state !== 'defused';
    return {
      watch: info, phase: this.phase, timer: Math.max(0, this.timer), phaseMax: this.phaseMax, round: this.roundNumber,
      wins: { ...this.wins }, winsNeeded: ROUND_CONFIG.winRounds, roundEndTimer: this.roundEndTimer,
      playerTeam: null, team: watched ? watched.team : 'attack', health: 1, maxHealth: 1, alive: true,
      name: '', opId: '', opName: watched ? watched.op.name : '', fortify: 0, isCarrier: false,
      weapon: null, gadgets: [], gadget: null, activeGadgetIndex: 0, weaponSlots: [],
      aliveCounts: { attack: this.aliveCount('attack'), defend: this.aliveCount('defend') },
      spreadDeg: 0, adsT: 0, sprinting: false, crouched: false, fov: this.camera.fov,
      killFeed: this.killFeed.filter((k) => this.time - k.time < 7).slice(-5),
      interact: null, hint: '', layoutHint: '',
      defuser: {
        state: du.state, carrierName: du.carrier?.name || null, carrierIsPlayer: false, site: du.site?.id || null,
        plantSite: du.site?.id || null, timer: du.state === 'planted' ? Math.max(0, this.timer) : 0,
        plantProgress: clamp(du.plantProgress / ROUND_CONFIG.plant, 0, 1), defuseProgress: clamp(du.defuseProgress / ROUND_CONFIG.defuse, 0, 1),
        reveal: revealDef, x: du.pos.x, y: du.pos.y, z: du.pos.z,
      },
      drone: null, spectating: null, god: false, freeCam: false, paused: this.paused,
      attackSite: site, siteName: siteObj?.name || '', sites: SITES, difficulty: this.difficulty, damageFlash: 0,
      minimap: {
        self, agents: mapAgents, markers: this.gadgets.getMarkers(null),
        defuser: { show: revealDef, x: du.pos.x, z: du.pos.z, y: du.pos.y, state: du.state },
      },
      scoreboard: this.getScoreboard(),
    };
  }

  getHudState() {
    if (this.watchMode) return this._getWatchHudState();
    const p = this.player, a = this.playerAgent;
    if (!a) return null;
    const w = p.currentWeapon();
    const nG = Math.max(1, a.op.gadgets.length);
    const gi = p.activeGadgetIndex % nG;
    const gd = a.op.gadgets[gi] || null;
    const mine = a.team;
    const du = this.defuser;
    const siteObj = this.attackPlan?.siteObj;
    let hint = '';
    if (this.phase === 'prep') {
      hint = a.team === 'attack'
        ? `STAGE OUTSIDE — SITE ${this.attackPlan.site} · ${siteObj.name}`
        : `FORTIFY & HOLD — ${a.fortifyLeft || 0} KITS LEFT`;
    } else if (this.phase === 'planted') {
      hint = du.state === 'planted' ? `DEFUSER PLANTED · SITE ${du.site?.id}` : 'DEFUSER PLANTED';
    } else if (this.phase === 'action') {
      hint = a.team === 'attack'
        ? (du.carrier === a ? `PLANT AT SITE ${this.attackPlan.site} · ${siteObj.name}` : `SITE ${this.attackPlan.site} · ${siteObj.name}`)
        : 'DEFEND SITES A + B';
    }
    const mapAgents = [];
    for (const o of this.agents) {
      if (!o.alive) continue;
      const ally = o.team === mine;
      if (!ally && (o.revealedUntil || 0) < this.time) continue;
      mapAgents.push({ id: o.id, x: o.pos.x, y: o.pos.y, z: o.pos.z, team: o.team, isPlayer: !!o.isPlayer, op: o.op.id, name: o.name, ally });
    }
    const defuserShow = mine === 'attack' ? du.state !== 'none' : (du.state === 'planted' || du.state === 'defused');
    const markers = this.gadgets.getMarkers(mine);
    const sb = this.getScoreboard();
    return {
      phase: this.phase, timer: Math.max(0, this.timer), phaseMax: this.phaseMax, round: this.roundNumber,
      wins: { ...this.wins }, winsNeeded: ROUND_CONFIG.winRounds, roundEndTimer: this.roundEndTimer,
      playerTeam: this.playerTeam, team: a.team, health: Math.ceil(a.health), maxHealth: a.maxHealth, alive: a.alive,
      name: a.name, opId: a.op.id, opName: a.op.name, fortify: a.fortifyLeft || 0, isCarrier: du.carrier === a,
      weapon: w ? {
        id: w.def.id, name: w.def.name, category: w.def.category, ammo: w.ammo, reserve: w.reserve, auto: !!w.def.auto,
        mode: w.def.auto ? 'AUTO' : 'SEMI', reloading: p.reloading,
        reloadProgress: p.reloading ? clamp(1 - p.reloadTimer / Math.max(0.01, p.reloadTotal), 0, 1) : 0,
        shieldHp: p.shieldHp, shieldMax: w.def.hp || 0, slot: p.activeSlot,
      } : null,
      gadgets: a.op.gadgets.map((g, i) => ({
        id: g.id, name: g.name, count: a.gadgetCounts?.[i] ?? 0, cooldown: Math.max(0, a.gadgetCooldowns?.[i] || 0),
        active: i === gi, desc: g.desc, icon: g.icon,
      })),
      gadget: gd ? { id: gd.id, name: gd.name, count: a.gadgetCounts?.[gi] ?? 0, desc: gd.desc, index: gi, cooldown: Math.max(0, a.gadgetCooldowns?.[gi] || 0) } : null,
      activeGadgetIndex: gi, weaponSlots: p.weapons.map((x) => x.def.name),
      aliveCounts: { attack: this.aliveCount('attack'), defend: this.aliveCount('defend') },
      spreadDeg: p.getSpreadDeg(), adsT: p.adsT, sprinting: p.sprinting, crouched: p.crouched, fov: this.camera.fov,
      killFeed: this.killFeed.filter((k) => this.time - k.time < 7).slice(-5),
      interact: this.interact, hint, layoutHint: hint,
      defuser: {
        state: du.state, carrierName: du.carrier?.name || null, carrierIsPlayer: du.carrier === a, site: du.site?.id || null,
        plantSite: du.site?.id || null, timer: du.state === 'planted' ? Math.max(0, this.timer) : 0,
        plantProgress: clamp(du.plantProgress / ROUND_CONFIG.plant, 0, 1), defuseProgress: clamp(du.defuseProgress / ROUND_CONFIG.defuse, 0, 1),
        reveal: defuserShow, x: du.pos.x, y: du.pos.y, z: du.pos.z,
      },
      drone: this.drone ? { kind: this.drone.kind, darts: this.drone.darts } : null,
      spectating: p.inputMode === 'spectate' ? (this.spectateTarget?.name || null) : null,
      god: this.debugGod, freeCam: p.inputMode === 'freecam', paused: this.paused,
      attackSite: this.attackPlan?.site || null, siteName: siteObj?.name || '', sites: SITES, difficulty: this.difficulty,
      damageFlash: clamp(this.hurtFlash, 0, 1),
      minimap: {
        self: { x: a.pos.x, z: a.pos.z, y: a.pos.y, yaw: p.lookYaw }, agents: mapAgents, markers,
        defuser: { show: defuserShow, x: du.pos.x, z: du.pos.z, y: du.pos.y, state: du.state },
      },
      scoreboard: sb,
    };
  }

  // ================================================================ DEBUG
  setDebugGod(v) {
    this.debugGod = !!v;
    this.notify(`GOD MODE ${this.debugGod ? 'ON' : 'OFF'}`, this.debugGod ? 'heal' : 'info');
    this.events.push({ type: 'debug', god: this.debugGod });
  }

  toggleDebugGod() { this.setDebugGod(!this.debugGod); }

  debugSpawnBot() {
    if (this.watchMode) return null;
    if (!this.playerAgent || !['prep', 'action', 'planted'].includes(this.phase)) { this.notify('START A MATCH FIRST', 'warn'); return null; }
    if ((this._extraBotCount || 0) >= 5) { this.notify('DEBUG BOT LIMIT REACHED (5)', 'warn'); return null; }
    this._extraBotCount = (this._extraBotCount || 0) + 1;
    const n = this._extraBotCount;
    const team = this.playerTeam === 'attack' ? 'defend' : 'attack';
    const ids = team === 'attack' ? ATTACKER_IDS : DEFENDER_IDS;
    const op = OPERATORS[ids[(n - 1) % ids.length]];
    const agent = this._makeAgentObj(op, team, false, `x${n}`, pickBotLoadout(op), `TESTBOT-${n}`);
    agent.id = `x_${team}_${n}`;
    const sp = team === 'attack' ? ATTACKER_SPAWNS[(n - 1) % ATTACKER_SPAWNS.length] : DEFENDER_SPAWNS[(n - 1) % DEFENDER_SPAWNS.length];
    agent.pos.set(sp.x, 0, sp.z); agent.body.pos.copy(agent.pos); agent.yaw = team === 'attack' ? 0 : Math.PI;
    agent._prepQueue = [];
    const ctrl = new BotController(agent, this);
    agent.bot = ctrl; this.agents.push(agent); this.bots.push(ctrl);
    ctrl.resetForRound({ prepQueue: [], holdSite: 'A', holdSlot: 4, attackSite: this.attackPlan?.site || 'A', attackSlot: 4, holdFacing: Math.PI });
    ctrl.breachTask = null;
    this.notify(`DEBUG: ${agent.name} (${op.name}) SPAWNED — ${team.toUpperCase()}`, 'info');
    this.events.push({ type: 'debugSpawn', name: agent.name });
    return agent;
  }

  dispose() {
    this._exitDrone(false, true);
    this._disposeBots();
    this.gadgets.dispose();
    if (this._defGroup?.parent) this.scene.remove(this._defGroup);
  }
}
