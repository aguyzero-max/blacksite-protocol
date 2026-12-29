// ============================================================================
// BLACKSITE PROTOCOL — Bot operator models + tactical AI
// ============================================================================
// Bots are fully kinematic like the player: they follow waypoint paths from
// world.findPath() (A*), steer with the shared moveCharacter collision, use
// hitscan weapons through game.fireBullet(), react to noise, blind/stun
// effects, plant/defuse, and execute prep-phase fortification tasks.
//
// Difficulty presets tune reaction time, aim error, burst jitter and damage.
// ============================================================================
import * as THREE from 'three';
import { WEAPONS } from '../data/weapons.js';
import { operatorRatingStats } from '../data/operators.js';
import { LEVEL_Y } from '../data/mapData.js';
import {
  clamp, lerp, damp, dampAngle, wrapAngle, forwardFromYawPitch, spreadDirection,
  moveCharacter, angleTo,
} from './physics.js';
import { makeAllyTagTexture } from './textures.js';

const DEG = Math.PI / 180;
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const _dir = new THREE.Vector3();

export const BOT_DIFFICULTY = {
  recruit: { id: 'recruit', label: 'RECRUIT', reaction: 0.78, aimError: 2.15, jitter: 1.35, damageScale: 0.62, burstMul: 0.85 },
  veteran: { id: 'veteran', label: 'VETERAN', reaction: 0.52, aimError: 1.45, jitter: 0.9, damageScale: 0.8, burstMul: 1.0 },
  elite: { id: 'elite', label: 'ELITE', reaction: 0.33, aimError: 0.95, jitter: 0.6, damageScale: 0.95, burstMul: 1.1 },
};

// ---------------------------------------------------------------- geometry
const G = {
  leg: new THREE.BoxGeometry(0.165, 0.5, 0.19),
  shin: new THREE.BoxGeometry(0.14, 0.42, 0.16),
  boot: new THREE.BoxGeometry(0.165, 0.13, 0.29),
  hips: new THREE.BoxGeometry(0.4, 0.2, 0.24),
  torso: new THREE.BoxGeometry(0.43, 0.52, 0.25),
  vest: new THREE.BoxGeometry(0.49, 0.4, 0.3),
  plate: new THREE.BoxGeometry(0.3, 0.26, 0.05),
  pouch: new THREE.BoxGeometry(0.1, 0.13, 0.07),
  pad: new THREE.BoxGeometry(0.16, 0.14, 0.22),
  backpack: new THREE.BoxGeometry(0.32, 0.36, 0.15),
  neck: new THREE.CylinderGeometry(0.07, 0.08, 0.1, 8),
  head: new THREE.BoxGeometry(0.215, 0.24, 0.225),
  helmet: new THREE.SphereGeometry(0.16, 12, 9, 0, Math.PI * 2, 0, Math.PI * 0.62),
  helmetRim: new THREE.BoxGeometry(0.34, 0.055, 0.34),
  visor: new THREE.BoxGeometry(0.17, 0.055, 0.025),
  arm: new THREE.BoxGeometry(0.125, 0.13, 0.48),
  glove: new THREE.BoxGeometry(0.095, 0.1, 0.13),
  gunBody: new THREE.BoxGeometry(0.06, 0.09, 0.5),
  gunBarrel: new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8),
  gunStock: new THREE.BoxGeometry(0.05, 0.085, 0.2),
  gunMag: new THREE.BoxGeometry(0.04, 0.15, 0.07),
  gunSight: new THREE.BoxGeometry(0.04, 0.045, 0.12),
  gunAccent: new THREE.BoxGeometry(0.008, 0.015, 0.2),
  shieldPlate: new THREE.BoxGeometry(0.54, 0.86, 0.045),
  stripe: new THREE.BoxGeometry(0.09, 0.05, 0.012),
};

const solidMat = (color, metalness, roughness, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, metalness, roughness, envMapIntensity: 0.9, ...extra });

function addPart(parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = shadow; m.receiveShadow = false;
  parent.add(m);
  return m;
}

/**
 * Build a stylised tactical operator silhouette facing -Z.
 * `showTag` adds a floating ally nameplate sprite.
 */
export function buildOperatorModel(agent, showTag = false) {
  const op = agent.op;
  const heavy = op.ratings.armor >= 3;
  const medium = op.ratings.armor === 2;
  const teamCloth = agent.team === 'attack' ? 0x2c3538 : 0x1d2a38;
  const mats = {
    cloth: solidMat(teamCloth, 0.05, 0.9),
    clothDark: solidMat(0x151b20, 0.05, 0.9),
    vest: solidMat(0x222a31, 0.2, 0.72),
    armor: solidMat(0x3a434c, 0.5, 0.48),
    accent: solidMat(op.accentHex, 0.35, 0.45, { emissive: op.accentHex, emissiveIntensity: 0.16 }),
    team: solidMat(agent.team === 'attack' ? 0xff9f3a : 0x4bc8ff, 0.3, 0.45, { emissive: agent.team === 'attack' ? 0x7a3600 : 0x0d4c78, emissiveIntensity: 0.6 }),
    helmet: solidMat(heavy ? 0x2a3138 : 0x343c43, 0.45, 0.48),
    mask: solidMat(0x0d1115, 0.05, 0.88),
    boot: solidMat(0x0c0f12, 0.1, 0.72),
    gun: solidMat(0x171d22, 0.82, 0.38),
    gunGrip: solidMat(0x262f36, 0.35, 0.6),
    visor: new THREE.MeshBasicMaterial({ color: new THREE.Color(op.visor).multiplyScalar(1.8), toneMapped: false }),
  };

  const root = new THREE.Group();
  root.name = `agent_${agent.name}`;
  root.rotation.order = 'YXZ';

  // Legs (pivots at the hips for walk animation).
  const legL = new THREE.Group(); legL.position.set(-0.12, 0.94, 0);
  addPart(legL, G.leg, mats.cloth, 0, -0.25, 0);
  addPart(legL, G.shin, mats.cloth, 0, -0.68, 0);
  addPart(legL, G.boot, mats.boot, 0, -0.885, -0.045);
  if (medium || heavy) addPart(legL, G.plate, mats.armor, 0, -0.3, -0.105, 0, 0, 0, false).scale.set(0.75, 0.75, 0.7);
  root.add(legL);
  const legR = new THREE.Group(); legR.position.set(0.12, 0.94, 0);
  addPart(legR, G.leg, mats.cloth, 0, -0.25, 0);
  addPart(legR, G.shin, mats.cloth, 0, -0.68, 0);
  addPart(legR, G.boot, mats.boot, 0, -0.885, -0.045);
  if (medium || heavy) addPart(legR, G.plate, mats.armor, 0, -0.3, -0.105, 0, 0, 0, false).scale.set(0.75, 0.75, 0.7);
  root.add(legR);

  // Hips + torso + vest.
  addPart(root, G.hips, mats.cloth, 0, 1.0, 0);
  addPart(root, G.torso, mats.cloth, 0, 1.3, 0);
  addPart(root, G.vest, mats.vest, 0, 1.34, 0);
  addPart(root, G.plate, mats.armor, 0, 1.37, -0.165);
  addPart(root, G.stripe, mats.accent, 0, 1.52, -0.168, 0, 0, 0, false);
  addPart(root, G.stripe, mats.team, 0.11, 1.23, -0.17, 0, 0, 0, false).scale.set(0.8, 0.8, 1);
  for (const sx of [-1, 1]) {
    addPart(root, G.pouch, mats.clothDark, sx * 0.16, 1.13, -0.155);
    addPart(root, G.pad, heavy ? mats.armor : mats.vest, sx * 0.3, 1.5 + (heavy ? 0.015 : 0), 0, 0, 0, sx * -0.16);
    if (heavy) addPart(root, G.plate, mats.armor, sx * 0.31, 1.34, 0, 0, 0, sx * -0.08).scale.set(0.45, 0.95, 2.6);
  }
  if (medium || heavy) addPart(root, G.backpack, mats.clothDark, 0, 1.36, 0.215);
  addPart(root, G.neck, mats.mask, 0, 1.6, 0);

  // Head.
  const head = new THREE.Group(); head.position.set(0, 1.76, 0);
  addPart(head, G.head, mats.mask, 0, 0, 0);
  const helm = addPart(head, G.helmet, mats.helmet, 0, 0.025, 0.015);
  helm.scale.set(1.03, heavy ? 1.12 : 1.0, 1.08);
  addPart(head, G.helmetRim, mats.helmet, 0, 0.012, 0.005, 0, 0, 0, false).scale.set(1, 0.7, 1);
  addPart(head, G.visor, mats.visor, 0, 0.0, -0.118, 0, 0, 0, false);
  for (const sx of [-1, 1]) {
    addPart(head, G.pad, mats.armor, sx * 0.118, -0.02, 0.01, 0, 0, 0, false).scale.set(0.45, 0.6, 0.7);
  }
  addPart(head, G.stripe, mats.accent, 0, 0.14, -0.07, -0.45, 0, 0, false).scale.set(1.15, 0.65, 1.2);
  root.add(head);

  // Arms + weapon.
  const arms = new THREE.Group(); arms.position.set(0, 1.47, 0);
  addPart(arms, G.arm, mats.cloth, -0.2, -0.12, -0.22, 0.08, -0.34, 0);
  addPart(arms, G.arm, mats.cloth, 0.25, -0.15, -0.16, 0.04, 0.36, 0);
  addPart(arms, G.glove, mats.mask, -0.03, -0.14, -0.45);
  addPart(arms, G.glove, mats.mask, 0.12, -0.15, -0.28);

  const gun = new THREE.Group(); gun.position.set(0.12, -0.09, -0.46);
  addPart(gun, G.gunBody, mats.gun, 0, 0, -0.14);
  const barrel = addPart(gun, G.gunBarrel, mats.gunGrip, 0, 0.01, -0.55, Math.PI / 2, 0, 0);
  addPart(gun, G.gunStock, mats.gunGrip, 0, -0.015, 0.2);
  addPart(gun, G.gunMag, mats.gunGrip, 0, -0.1, -0.05, 0.18, 0, 0);
  addPart(gun, G.gunSight, mats.gunGrip, 0, 0.07, -0.1, 0, 0, 0, false);
  addPart(gun, G.gunAccent, mats.accent, 0.034, 0.01, -0.16, 0, 0, 0, false);
  if (agent.loadout?.primary === 'sr7') {
    addPart(gun, G.gunSight, mats.gun, 0, 0.105, -0.12, 0, 0, 0, false).scale.set(0.8, 0.9, 2.2);
    addPart(gun, G.gunBarrel, mats.gun, 0, 0.108, -0.16, Math.PI / 2, 0, 0, false).scale.set(0.85, 0.55, 0.85);
  }
  if (agent.loadout?.primary === 'm12_breacher') addPart(gun, G.gunBarrel, mats.gun, 0, -0.04, -0.36, Math.PI / 2, 0, 0, false).scale.set(1.25, 0.55, 1.25);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.01, -0.74); gun.add(muzzle);
  arms.add(gun);
  root.add(arms);

  let nameTag = null;
  if (showTag) {
    const tex = makeAllyTagTexture(agent.name, agent.team === 'attack' ? '#ffb454' : '#58d6ff');
    const sm = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, opacity: 0.92 });
    nameTag = new THREE.Sprite(sm);
    nameTag.scale.set(0.95, 0.24, 1);
    nameTag.position.set(0, 2.24, 0);
    root.add(nameTag);
  }

  root.userData.parts = { legL, legR, arms, head, gun, muzzle, nameTag, mats, barrel };
  return root;
}

// ============================================================================
export class BotController {
  constructor(agent, game) {
    this.agent = agent;
    this.game = game;
    this.world = game.world;
    this.audio = game.audio;
    this.effects = game.effects;
    // Name tags stay hidden in watch mode (no player side; avoids a tag in POV).
    this.model = buildOperatorModel(agent, !game.watchMode && agent.team === game.playerAgent?.team && !agent.isPlayer);
    agent.model = this.model; agent.bot = this;
    this.combatGadgetTimer = 1.4 + Math.random() * 2.2;
    this.parts = this.model.userData.parts;
    this.game.scene.add(this.model);

    this.seed = Math.random() * 10;
    this.weaponDef = (() => {
      const p = WEAPONS[agent.loadout.primary], s = WEAPONS[agent.loadout.secondary];
      return p && p.category !== 'Shield' ? p : s;
    })();
    this.mag = this.weaponDef.mag;
    this.fireCooldown = 0; this.burstLeft = 0; this.burstPause = 0.3;
    this.reloadTimer = 0; this.reloadPending = false;
    this.thinkTimer = Math.random() * 0.1;
    this.target = null; this.targetVisible = false; this.reaction = 0;
    this.lastSeenPos = null; this.lastSeenTime = -99; this.lastHurtTime = -99;
    this.blindUntil = 0; this.stunUntil = 0;
    this.alertPos = null; this.alertUntil = 0;
    this.path = null; this.pathIndex = 0; this.goalKey = ''; this.goalPos = null; this.goalStop = 0.8; this.pathTimer = 0;
    this.moving = false; this.moveSpeed = 0; this.walkPhase = Math.random() * 6; this.stepTimer = 0.2;
    this.stuckTimer = 0; this.stuckCheckPos = new THREE.Vector3(); this.barricadeTimer = 0;
    this.strafeDir = 1; this.strafeTimer = 0.6;
    this.holdSite = 'A'; this.holdSlot = 0; this.attackSite = 'A'; this.attackSlot = 0;
    this.baseFacingYaw = 0;
    this.prepQueue = []; this.prepTask = null; this.prepTimer = 0; this.prepTaskTime = 0; this.prepDone = false;
    this.breachTask = null; this.breachAtSpot = false; this.breachTimer = 0;
    this.deadTimer = 0; this.deathDone = false;
    this.countsAsBot = true;
    this.model.visible = false;
  }

  dispose() {
    if (this.model.parent) this.model.parent.remove(this.model);
    this.model.traverse((o) => { if (o.material && o.material.dispose) o.material.dispose(); });
  }

  resetForRound({ prepQueue = [], holdSite = 'A', holdSlot = 0, attackSite = 'A', attackSlot = 0, holdFacing = 0 } = {}) {
    const a = this.agent;
    this.mag = this.weaponDef.mag; this.reloadTimer = 0; this.reloadPending = false;
    this.fireCooldown = 0; this.burstLeft = 0; this.burstPause = 0.25 + Math.random() * 0.25;
    this.target = null; this.targetVisible = false; this.reaction = 0; this.lastSeenTime = -99; this.lastHurtTime = -99;
    this.blindUntil = 0; this.stunUntil = 0; this.alertPos = null; this.alertUntil = 0;
    this.path = null; this.pathIndex = 0; this.goalKey = ''; this.goalPos = null; this.pathTimer = 0;
    this.moving = false; this.stuckTimer = 0; this.barricadeTimer = 0;
    this.prepQueue = prepQueue.slice(); this.prepTask = null; this.prepTimer = 0; this.prepTaskTime = 0; this.prepDone = false;
    this.breachTask = null; this.breachAtSpot = false; this.breachTimer = 0;
    this.holdSite = holdSite; this.holdSlot = holdSlot; this.attackSite = attackSite; this.attackSlot = attackSlot;
    this.baseFacingYaw = holdFacing;
    this.deadTimer = 0; this.deathDone = false;
    this.model.visible = true;
    this.model.rotation.set(0, a.yaw, 0);
    this.model.position.copy(a.pos);
    if (this.parts.nameTag) this.parts.nameTag.visible = true;
    this.thinkTimer = Math.random() * 0.12;
    this.combatGadgetTimer = 1.4 + Math.random() * 2.4;
    this.stuckCheckPos.copy(a.pos);
  }

  onDeath() {
    this.target = null; this.targetVisible = false;
    this.path = null; this.moving = false;
    this.deadTimer = 0; this.deathDone = false;
    if (this.parts.nameTag) this.parts.nameTag.visible = false;
  }

  onDamaged(source, amount, info = {}) {
    if (!this.agent.alive) return;
    this.lastHurtTime = this.game.time;
    if (source && source.team !== this.agent.team) {
      if (!this.target || !this.targetVisible) {
        this.lastSeenPos = source.pos.clone(); this.lastSeenTime = this.game.time;
        this.alertPos = source.pos.clone(); this.alertUntil = this.game.time + 3.5;
        this.reaction = Math.min(this.reaction || 99, this.game.difficulty.reaction * 0.5);
      }
    }
  }

  hearNoise(pos, radius, kind, source) {
    const a = this.agent;
    if (!a.alive) return;
    if (source && source.team === a.team) return;
    if (this.targetVisible) return;
    const d = Math.hypot(pos.x - a.pos.x, pos.z - a.pos.z);
    if (d > radius) return;
    this.alertPos = pos.clone();
    this.alertUntil = this.game.time + Math.max(2.2, 4.2 - d * 0.08);
  }

  // ------------------------------------------------------------- perception
  _perceive() {
    const a = this.agent, g = this.game;
    this.thinkTimer = 0.11 + Math.random() * 0.05;
    if (g.time < this.blindUntil) {
      this.targetVisible = false; this.target = null; return;
    }
    const eye = _v1.set(a.pos.x, a.pos.y + 1.52, a.pos.z);
    if (!this.eye) this.eye = new THREE.Vector3();
    this.eye.copy(eye);
    const fwd = forwardFromYawPitch(a.yaw, 0, _v2);
    const cosFov = Math.cos(70 * DEG);
    const recentHurt = g.time - this.lastHurtTime < 2.2;
    let best = null, bestScore = Infinity;
    const agents = g.agents;
    for (let i = 0; i < agents.length; i++) {
      const o = agents[i];
      if (!o.alive || o.team === a.team || o.id === a.id) continue;
      const chest = _v3.set(o.pos.x, o.pos.y + (o.isPlayer ? lerp(1.22, 0.98, g.player.crouchT) : 1.22), o.pos.z);
      const dx = chest.x - eye.x, dy = chest.y - eye.y, dz = chest.z - eye.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 46) continue;
      const hLen = Math.hypot(dx, dz) || 1;
      const dot = (dx * fwd.x + dz * fwd.z) / hLen;
      if (o !== this.target && !recentHurt && dist > 3.0 && dot < cosFov) continue;
      if (g.gadgets?.isVisionBlocked(eye, chest)) continue;
      if (!this.world.hasLineOfSight(eye, chest, a.team, 50)) continue;
      const score = dist + (o === this.target ? -3.2 : 0) + (o.isPlayer ? -0.4 : 0) + (o.health < 45 ? -0.8 : 0);
      if (score < bestScore) { bestScore = score; best = o; }
    }
    if (best) {
      const isNew = best !== this.target || !this.targetVisible;
      if (isNew) {
        const dist = eye.distanceTo(_v3.set(best.pos.x, best.pos.y + 1.2, best.pos.z));
        this.reaction = g.difficulty.reaction * (0.82 + Math.random() * 0.36) + clamp(dist - 25, 0, 15) * 0.012;
        if (this.agent.team === 'attack' && this.weaponDef.category === 'Shotgun') this.reaction += 0.08;
      }
      this.target = best; this.targetVisible = true;
      if (!this.lastSeenPos) this.lastSeenPos = new THREE.Vector3();
      this.lastSeenPos.copy(best.pos);
      this.lastSeenTime = g.time;
      best.revealedUntil = Math.max(best.revealedUntil || 0, g.time + 0.65);
    } else {
      this.targetVisible = false;
      if (this.target && g.time - this.lastSeenTime > 4.0) this.target = null;
    }
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    const a = this.agent, g = this.game;
    if (!a.alive) {
      if (!this.deathDone) {
        this.deadTimer += dt;
        const k = Math.min(1, this.deadTimer / 0.42);
        this.model.rotation.x = -k * (Math.PI / 2) * 0.94;
        this.model.position.copy(a.pos);
        this.model.position.y -= k * 0.05;
        if (this.deadTimer > 0.42) this.deathDone = true;
      }
      return;
    }

    // Timers.
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.burstPause = Math.max(0, this.burstPause - dt);
    this.pathTimer -= dt;
    this.barricadeTimer -= dt;
    this.strafeTimer -= dt;
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) { this.mag = this.weaponDef.mag; this.reloadPending = false; this.burstLeft = 0; this.burstPause = 0.15; }
    }
    if (this.targetVisible && this.reaction > 0) this.reaction -= dt;

    this.thinkTimer -= dt;
    if (this.thinkTimer <= 0) this._perceive();

    const phase = g.phase;
    if (phase === 'prep') {
      if (a.team === 'defend') this._updatePrep(dt);
      else this._idleAtSpawn(dt);
      this._updateModel(dt);
      return;
    }
    if (phase === 'ended' || phase === 'menu' || phase === 'roundOver' || phase === 'matchOver') {
      this._idle(dt, a.yaw, dt);
      this._updateModel(dt);
      return;
    }

    // ---------------- ACTION / PLANTED
    const def = this.weaponDef;
    const isCarrier = g.defuser.carrier === a;
    const planted = g.defuser.state === 'planted';

    // Attackers: scripted breach task comes first — even the defuser carrier
    // opens the wall before heading for the plant, otherwise a sealed site
    // leaves the whole attack stranded outside.
    if (a.team === 'attack' && !planted && this.breachTask && !this.breachTask.done) {
      const done = this._doBreachTask(dt);
      if (!done) { this._updateModel(dt); return; }
    }

    // Urgent objectives.
    if (a.team === 'attack') {
      if (isCarrier && !planted) {
        this._doPlant(dt);
        this._updateModel(dt);
        return;
      }
      if (g.defuser.state === 'dropped' && g.defuser.pickupBotId === a.id) {
        const d = Math.hypot(g.defuser.pos.x - a.pos.x, g.defuser.pos.z - a.pos.z) + Math.abs(g.defuser.pos.y - a.pos.y) * 0.5;
        if (d < 2.0) {
          this._stopFace(g.defuser.pos, dt);
          g.pickupByBot(a, dt);
          this._updateModel(dt);
          return;
        }
        this._navigateTo(g.defuser.pos, dt, this._moveSpeed(true), 1.1, 'pickup');
        if (this.targetVisible) this._combat(dt, true);
        this._updateModel(dt);
        return;
      }
    } else if (planted) {
      const du = g.defuser;
      const ch = du.channelAgent;
      const near = Math.hypot(du.pos.x - a.pos.x, du.pos.z - a.pos.z) < 2.25 && Math.abs(du.pos.y - a.pos.y) < 1.6;
      if ((ch === a || !ch || !ch.alive) && near) {
        du.channelAgent = a;
        this._stopFace(du.pos, dt);
        g.defuseByBot(a, dt);
        if (this.targetVisible) this._combat(dt, false);
        this._updateModel(dt);
        return;
      }
      if (!ch || !ch.alive) {
        this._navigateTo(du.pos, dt, this._moveSpeed(true), 1.6, 'defuse_rush');
        if (this.targetVisible) this._combat(dt, true);
        this._updateModel(dt);
        return;
      }
      // Someone else is defusing: guard the defuser.
      this._guardDefuser(dt);
      this._updateModel(dt);
      return;
    }

    // Site push / hold.
    this._doSiteTask(dt);
    this._updateModel(dt);
  }

  _moveSpeed(urgent = false) {
    const a = this.agent;
    let s = 4.15 * (a.stats?.speedMul ?? 1) * (this.weaponDef.moveMul ?? 1);
    if (urgent) s *= 1.12;
    if (this.reloadTimer > 0) s *= 0.88;
    if (this.game.time < this.stunUntil) s *= 0.45;
    return s;
  }

  // ------------------------------------------------------------- navigation
  _navigateTo(goalPos, dt, speed, stopDist = 0.8, key = '') {
    const a = this.agent, w = this.world;
    this.goalStop = stopDist;
    const goalY = goalPos.y ?? a.pos.y;
    const moved = !this.goalPos || Math.hypot(this.goalPos.x - goalPos.x, this.goalPos.z - goalPos.z, (this.goalPos.y ?? 0) - goalY) > Math.max(1.0, stopDist);
    if (key !== this.goalKey || moved || !this.path || this.pathTimer <= 0) {
      this.goalKey = key;
      if (!this.goalPos) this.goalPos = new THREE.Vector3();
      this.goalPos.set(goalPos.x, goalY, goalPos.z);
      // Pick an anchor node that has a clear final approach to the goal; the
      // closest node by straight distance can sit on the other side of a wall.
      w.ensureNav?.();
      const nodes = w.nav?.nodes || [];
      let anchor = null, bestD = Infinity;
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const dxn = n.x - this.goalPos.x, dzn = n.z - this.goalPos.z;
        const d2 = dxn * dxn + dzn * dzn;
        if (d2 >= bestD || Math.abs(n.y - this.goalPos.y) > 0.45) continue;
        if (Math.hypot(dxn, dzn) <= Math.max(1.5, stopDist + 0.6) || w._navLineClear(n.x, n.z, this.goalPos.x, this.goalPos.z, n.y, 0.3)) { anchor = n; bestD = d2; }
      }
      const pathTarget = anchor ? { x: anchor.x, y: anchor.y, z: anchor.z } : this.goalPos;
      const p = w.findPath(a.pos, pathTarget);
      this.path = p || [];
      this.pathIndex = 0;
      this.pathTimer = 2.4 + Math.random() * 0.8;
      if (this.path.length > 1) {
        const n0 = this.path[0];
        if (Math.hypot(n0.x - a.pos.x, n0.z - a.pos.z) < 1.15 && Math.abs(n0.y - a.pos.y) < 0.9) this.pathIndex = 1;
      }
    }
    if (!this.path || this.path.length === 0) {
      // No graph route (collapsed wall, nav rebuild, odd anchor): steer straight
      // at the goal so the bot still makes progress and stuck recovery can fire.
      const gx = this.goalPos.x - a.pos.x, gz = this.goalPos.z - a.pos.z;
      const gd = Math.hypot(gx, gz);
      if (gd < 0.05) { this.moving = false; return true; }
      const ox = a.pos.x, oz = a.pos.z;
      moveCharacter(w, a.body, (gx / gd) * speed * dt, (gz / gd) * speed * dt, dt, { stepUp: 0.55, gravity: 24 });
      a.pos.copy(a.body.pos);
      this.moving = true; this.moveSpeed = speed;
      if (!this.targetVisible || !this.target) a.yaw = dampAngle(a.yaw, Math.atan2(-gx / gd, -gz / gd), 8.5, dt);
      if (Math.hypot(a.pos.x - ox, a.pos.z - oz) < speed * dt * 0.28) this.stuckTimer += dt;
      else this.stuckTimer = Math.max(0, this.stuckTimer - dt * 1.5);
      return false;
    }
    // Advance through reached waypoints.
    while (this.pathIndex < this.path.length) {
      const n = this.path[this.pathIndex];
      const d2 = Math.hypot(n.x - a.pos.x, n.z - a.pos.z);
      if (d2 < 0.58 && Math.abs(n.y - a.pos.y) < 0.95) this.pathIndex++;
      else break;
    }
    let tx, tz, ty, direct = false;
    if (this.pathIndex < this.path.length) {
      const n = this.path[this.pathIndex]; tx = n.x; tz = n.z; ty = n.y;
    } else {
      direct = true; tx = this.goalPos.x; tz = this.goalPos.z; ty = this.goalPos.y;
    }
    const dx = tx - a.pos.x, dz = tz - a.pos.z;
    const hd = Math.hypot(dx, dz);
    if (direct && hd <= stopDist) { this.moving = false; return true; }
    if (hd < 0.08) { this.moving = false; return false; }
    const ux = dx / hd, uz = dz / hd;
    const sp = speed;
    const ox = a.pos.x, oz = a.pos.z, oy = a.pos.y;
    moveCharacter(w, a.body, ux * sp * dt, uz * sp * dt, dt, { stepUp: 0.55, gravity: 24 });
    a.pos.copy(a.body.pos);
    this.moving = true; this.moveSpeed = sp;
    // Face travel direction unless aiming at a visible enemy.
    if (!this.targetVisible || !this.target) {
      a.yaw = dampAngle(a.yaw, Math.atan2(-ux, -uz), 8.5, dt);
      a.pitch = damp(a.pitch, 0, 5, dt);
    }
    // Stuck recovery: barricades get shot open, otherwise force a repath/skip.
    const movedDist = Math.hypot(a.pos.x - ox, a.pos.z - oz);
    if (movedDist < sp * dt * 0.28 && hd > 0.4) {
      this.stuckTimer += dt;
      if (this.stuckTimer > 0.55) {
        const col = a.body.blockedBy;
        const ref = col?.ref;
        if (ref && ref.isBarricade && !ref.destroyed && this.barricadeTimer <= 0) {
          this.barricadeTimer = 0.4;
          const hitPt = new THREE.Vector3(ref.center.x, ref.baseY + 1.35, ref.center.z);
          this.world.damagePanel(ref, 34, { cause: 'bot_breach' });
          this.effects.impact(hitPt, { x: -ux, y: 0.1, z: -uz }, 'wood');
          this.effects.spawnDebris(hitPt, { x: -ux, y: 0.2, z: -uz }, 'wood', 4, { size: 0.09 });
          this.audio.playAt('shot_shotgun', hitPt, { volume: 0.55, refDistance: 3, maxDistance: 28, rolloff: 1.3 });
          this.game.audio.play('breach', { volume: 0.25 });
        }
      }
      if (this.stuckTimer > 1.3) {
        this.pathTimer = 0; this.stuckTimer = 0.55;
        if (this.pathIndex < this.path.length - 1) this.pathIndex++;
        this.path = this.world.findPath(a.pos, this.goalPos) || this.path;
        this.pathIndex = 0;
      }
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 1.5);
    }
    return false;
  }

  _stopFace(targetPos, dt) {
    const a = this.agent;
    const yaw = Math.atan2(-(targetPos.x - a.pos.x), -(targetPos.z - a.pos.z));
    a.yaw = dampAngle(a.yaw, yaw, 10, dt);
    this.moving = false; this.moveSpeed = 0;
  }

  _idle(dt, baseYaw, faceDt = dt) {
    const a = this.agent, g = this.game;
    let desired = baseYaw + Math.sin(g.time * 0.62 + this.seed) * 0.72;
    if (this.alertPos && g.time < this.alertUntil) {
      desired = Math.atan2(-(this.alertPos.x - a.pos.x), -(this.alertPos.z - a.pos.z));
    }
    if (!this.targetVisible) {
      a.yaw = dampAngle(a.yaw, desired, 3.2, faceDt);
      a.pitch = damp(a.pitch, 0, 4, faceDt);
    }
    this.moving = false; this.moveSpeed = 0;
  }

  _idleAtSpawn(dt) {
    const a = this.agent;
    this._idle(dt, 0);
    if (this.targetVisible && this.target) this._combat(dt, false);
  }

  // ------------------------------------------------------------- prep phase
  _updatePrep(dt) {
    const a = this.agent, g = this.game;
    if (!this.prepTask) {
      // On arrival at a task, stop; advance through queue.
      if (this.prepQueue.length) {
        this.prepTask = this.prepQueue.shift();
        this.prepTimer = 0; this.prepTaskTime = 0;
      } else {
        const site = g.siteById(this.holdSite);
        const holds = site.defenderHolds;
        const p = holds[this.holdSlot % holds.length];
        const reached = this._navigateTo({ x: p[0], y: LEVEL_Y[site.level], z: p[1] }, dt, this._moveSpeed(true) * 0.94, 0.55, `hold_${this.holdSite}_${this.holdSlot}`);
        if (reached) {
          const yaw = Math.atan2(-(site.center.x - a.pos.x), -(site.center.z - a.pos.z));
          this._idle(dt, yaw);
        }
        if (this.targetVisible && this.target) this._combat(dt, false);
        return;
      }
    }
    const task = this.prepTask;
    this.prepTaskTime += dt;
    const tp = task.pos;
    const d = Math.hypot(tp.x - a.pos.x, tp.z - a.pos.z) + Math.abs((tp.y ?? a.pos.y) - a.pos.y) * 0.5;
    if (d > 1.35) {
      if (this.prepTaskTime > 10.5) { this.prepTask = null; return; } // give up, move on
      this._navigateTo({ x: tp.x, y: tp.y ?? a.pos.y, z: tp.z }, dt, this._moveSpeed(true) * 0.96, 0.72, 'prep_' + this.prepQueue.length + '_' + Math.round(tp.x * 10) + '_' + Math.round(tp.z * 10));
      return;
    }
    // In position: face target and execute after a short "work" delay.
    this.moving = false; this.moveSpeed = 0;
    if (task.yaw !== undefined) {
      a.yaw = dampAngle(a.yaw, task.yaw, 9, dt);
      a.pitch = damp(a.pitch, 0, 5, dt);
    }
    this.prepTimer += dt;
    if (this.prepTimer >= (task.delay ?? 0.75)) {
      g.gadgets.botPrepTask(a, task);
      this.prepTask = null; this.prepTimer = 0; this.prepTaskTime = 0;
    }
  }

  // ------------------------------------------------------------ site tasks
  _doSiteTask(dt) {
    const a = this.agent, g = this.game;
    let targetPos, key;
    if (a.team === 'defend') {
      const site = g.siteById(this.holdSite);
      const holds = site.defenderHolds;
      const p = holds[this.holdSlot % holds.length];
      targetPos = { x: p[0], y: LEVEL_Y[site.level], z: p[1] };
      key = `def_${this.holdSite}_${this.holdSlot}`;
      // Facing: toward site centre.
      this.baseFacingYaw = Math.atan2(-(site.center.x - p[0]), -(site.center.z - p[1]));
    } else {
      const site = g.siteById(g.defuser.state === 'planted' && g.defuser.site ? g.defuser.site.id : (this.attackSite || g.attackPlan.site));
      const holds = site.attackerHolds;
      const slot = this.attackSlot % holds.length;
      const p = holds[slot];
      // After plant, tighten around the defuser.
      if (g.defuser.state === 'planted') {
        const p2 = holds[(slot + 1) % holds.length];
        targetPos = { x: p2[0], y: LEVEL_Y[site.level], z: p2[1] };
        key = `atk_post_${site.id}_${slot}`;
      } else {
        targetPos = { x: p[0], y: LEVEL_Y[site.level], z: p[1] };
        key = `atk_${site.id}_${slot}`;
      }
      this.baseFacingYaw = Math.atan2(-(site.plant.x - targetPos.x), -(site.plant.z - targetPos.z));
    }

    const engaging = this.target && this.targetVisible && this.reaction <= 0 && g.time >= this.stunUntil;
    let keepMoving = true;
    if (engaging && !(this.weaponDef.category === 'Shotgun' && this._targetDist() > 10)) {
      // Hold position and fight (with a little strafing) unless we still need to reach the site.
      const atGoal = this._nearGoal(targetPos, 1.3);
      if (atGoal) keepMoving = false;
    }
    if (keepMoving) {
      const reached = this._navigateTo(targetPos, dt, this._moveSpeed(a.team === 'attack'), 0.72, key);
      if (reached) {
        this._idle(dt, this.baseFacingYaw);
      }
    } else {
      this._strafe(dt);
    }
    // Shoot at visible enemies even while moving.
    if (this.targetVisible && this.target) this._combat(dt, keepMoving);
    else this._considerReload();
  }

  _guardDefuser(dt) {
    const a = this.agent, g = this.game;
    const pos = g.defuser.pos;
    // Hold a ring 3–5 m around the defuser so guards don't stack on it.
    const site = g.siteById(g.defuser.site?.id || this.holdSite);
    const holds = site.defenderHolds;
    const p = holds[this.holdSlot % holds.length];
    const targetPos = { x: p[0], y: LEVEL_Y[site.level], z: p[1] };
    const engaging = this.target && this.targetVisible && this.reaction <= 0 && g.time >= this.stunUntil;
    const atGoal = this._nearGoal(targetPos, 1.6);
    if (engaging && atGoal) this._strafe(dt);
    else this._navigateTo(targetPos, dt, this._moveSpeed(true), 0.75, `guard_${site.id}_${this.holdSlot}`);
    if (this.targetVisible && this.target) this._combat(dt, !atGoal);
  }

  _nearGoal(p, r) {
    const a = this.agent;
    return Math.hypot(p.x - a.pos.x, p.z - a.pos.z) < r && Math.abs((p.y ?? a.pos.y) - a.pos.y) < 1.2;
  }

  _targetDist() {
    if (!this.target) return 999;
    return Math.hypot(this.target.pos.x - this.agent.pos.x, this.target.pos.z - this.agent.pos.z);
  }

  // ------------------------------------------------------------- objectives
  _doPlant(dt) {
    const a = this.agent, g = this.game;
    const du = g.defuser;
    const site = du.site || g.siteById(this.attackSite || g.attackPlan.site);
    const pp = site.plant;
    const tx = pp.x, tz = pp.z, ty = LEVEL_Y[site.level];
    const d = Math.hypot(tx - a.pos.x, tz - a.pos.z);
    if (d < 1.25 && Math.abs(a.pos.y - ty) < 1.1) {
      this._stopFace({ x: tx, z: tz + 0.1 }, dt);
      a.yaw = dampAngle(a.yaw, Math.atan2(-(tx - a.pos.x), -(tz + 1.2 - a.pos.z)), 8, dt);
      g.plantByBot(a, dt);
    } else {
      this._navigateTo({ x: tx, y: ty, z: tz }, dt, this._moveSpeed(true), 0.75, 'plant');
    }
    if (this.targetVisible && this.target) this._combat(dt, true);
  }

  _doBreachTask(dt) {
    const a = this.agent, g = this.game, w = this.world;
    const bt = this.breachTask;
    const spot = bt.spot;
    const panel = w.findPanel(spot.level, spot.target);
    if (!panel || panel.destroyed) { bt.done = true; this.breachAtSpot = false; return true; }
    const baseY = LEVEL_Y[spot.level];
    const stand = { x: spot.stand[0], y: baseY, z: spot.stand[1] };
    if (!this.breachAtSpot) {
      const d = Math.hypot(stand.x - a.pos.x, stand.z - a.pos.z);
      if (d < 1.15 && Math.abs(a.pos.y - baseY) < 1.2) {
        this.breachAtSpot = true; this.breachTimer = 0; this.moving = false;
      } else {
        const ok = this._navigateTo(stand, dt, this._moveSpeed(true), 0.62, 'breach_' + bt.spot.id);
        if (!ok && Math.hypot(stand.x - a.pos.x, stand.z - a.pos.z) > 4.5 && this.stuckTimer > 1.2) { bt.done = true; return true; }
        if (this.targetVisible && this.target) this._combat(dt, true);
        return false;
      }
    }
    // At the breach point: face wall and trigger the gadget.
    a.yaw = dampAngle(a.yaw, spot.yaw, 11, dt);
    a.pitch = damp(a.pitch, 0, 6, dt);
    this.moving = false;
    if (this.targetVisible && this.target) this._combat(dt, false);
    this.breachTimer += dt;
    if (this.breachTimer >= 0.55) {
      g.gadgets.botUse(a, bt.gadgetIdx, { targetPanel: panel, force: true });
      bt.done = true; this.breachAtSpot = false;
    }
    return false;
  }

  // ---------------------------------------------------------------- combat
  _considerReload() {
    if (this.reloadTimer > 0) return;
    const w = this.weaponDef;
    const passive = this.game.time - this.lastSeenTime > 2.2 && this.target === null;
    if (this.mag <= 0 || (passive && this.mag < w.mag * 0.4)) this._startReload();
  }

  _startReload() {
    if (this.reloadTimer > 0) return;
    const w = this.weaponDef;
    this.reloadTimer = w.reload; this.reloadPending = true; this.burstLeft = 0;
    const a = this.agent;
    this.audio.playAt('reload_' + w.id, new THREE.Vector3(a.pos.x, a.pos.y + 1.2, a.pos.z), { volume: 0.42, refDistance: 2.5, maxDistance: 16, rolloff: 1.5 });
  }

  _strafe(dt) {
    const a = this.agent;
    if (!this.target) return;
    if (this.weaponDef.category === 'Shotgun' && this._targetDist() > 5) {
      // Shotgun bots press in on their target.
      const dx = this.target.pos.x - a.pos.x, dz = this.target.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      moveCharacter(this.world, a.body, (dx / d) * 2.4 * dt, (dz / d) * 2.4 * dt, dt, { stepUp: 0.55 });
      a.pos.copy(a.body.pos);
      this.moving = true; this.moveSpeed = 2.4;
      return;
    }
    if (this.strafeTimer <= 0) {
      this.strafeDir = Math.random() > 0.5 ? 1 : -1;
      this.strafeTimer = 0.65 + Math.random() * 1.1;
    }
    const dx = this.target.pos.x - a.pos.x, dz = this.target.pos.z - a.pos.z;
    const d = Math.hypot(dx, dz) || 1;
    const px = -dz / d, pz = dx / d;
    const sp = 2.15;
    moveCharacter(this.world, a.body, px * this.strafeDir * sp * dt, pz * this.strafeDir * sp * dt, dt, { stepUp: 0.55 });
    a.pos.copy(a.body.pos);
    this.moving = true; this.moveSpeed = sp;
  }

  _combat(dt, moving) {
    const a = this.agent, g = this.game;
    if (!this.target || !this.targetVisible) return;
    if (this.reloadTimer > 0) return;
    if (g.time < this.stunUntil || g.time < this.blindUntil) return;
    const t = this.target, w = this.weaponDef;
    if (!this.eye) this.eye = new THREE.Vector3(a.pos.x, a.pos.y + 1.52, a.pos.z);
    const eye = this.eye;
    const targetY = t.pos.y + (t.isPlayer ? lerp(1.22, 0.98, g.player.crouchT) : 1.24);
    const dx = t.pos.x - eye.x, dy = targetY - eye.y, dz = t.pos.z - eye.z;
    const hd = Math.hypot(dx, dz);
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 48) return;
    const wantYaw = Math.atan2(-dx, -dz);
    const wantPitch = Math.atan2(dy, hd);
    a.yaw = dampAngle(a.yaw, wantYaw, 10.5, dt);
    a.pitch = damp(a.pitch, wantPitch, 9.5, dt);

    if (this.reaction > 0) return;
    this.combatGadgetTimer = (this.combatGadgetTimer ?? 1.4) - dt;
    if (this.combatGadgetTimer <= 0) {
      this.combatGadgetTimer = 2.8 + Math.random() * 3.2;
      g.gadgets.botCombatUse(a, { target: t, dist, planted: g.defuser.state === 'planted' });
    }
    if (this.mag <= 0) { this._startReload(); return; }
    if (this.fireCooldown > 0) return;
    if (w.category === 'Shotgun' && dist > 10.5) return;
    if (Math.abs(wrapAngle(wantYaw - a.yaw)) > 0.09) return;

    if (this.burstLeft <= 0) {
      if (this.burstPause > 0) return;
      this.burstLeft = Math.max(1, Math.round(w.botBurst * (g.difficulty.burstMul || 1)));
      if (w.botBurst > 1 && Math.random() < 0.28) this.burstLeft += 1;
    }
    // Fire one round toward an error-offset aim point.
    this.burstLeft--;
    this.fireCooldown = 60 / w.rpm;
    if (this.burstLeft <= 0) {
      const pauses = { AR: [0.55, 0.95], SMG: [0.48, 0.85], LMG: [0.85, 1.3], DMR: [0.45, 0.85], Shotgun: [0.7, 0.95], Pistol: [0.32, 0.55] };
      const pp = pauses[w.category] || [0.5, 0.8];
      this.burstPause = pp[0] + Math.random() * (pp[1] - pp[0]);
      if (w.auto === false && w.botBurst >= 2) { this.burstLeft = 0; }
    }
    this._fireAt(t, eye, targetY, dist, hd, moving);
  }

  _fireAt(t, eye, targetY, dist, hd, moving) {
    const a = this.agent, g = this.game, w = this.weaponDef;
    this.mag--;
    const diff = g.difficulty;
    const tSpeed = Math.hypot(t.velX || 0, t.velZ || 0);
    let errDeg = diff.aimError * (0.55 + Math.random() * 0.85);
    if (moving) errDeg *= 1.42;
    if (t.isPlayer && (g.player.sprinting || Math.hypot(g.player.moveVel.x, g.player.moveVel.y) > 3)) errDeg *= 1.3;
    if (g.time - this.lastHurtTime < 0.5 && !moving) errDeg *= 0.8;
    if (w.category === 'Shotgun') errDeg *= 1.5;
    const errRad = Math.tan(Math.min(6, errDeg) * DEG);
    const yaw = Math.atan2(-(t.pos.x - eye.x), -(t.pos.z - eye.z));
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const ox = (Math.random() * 2 - 1) * errRad * dist;
    const oy = (Math.random() * 2 - 1) * errRad * dist * 0.85 - errRad * dist * 0.12;
    // Don't accidentally aim so low we hit the floor.
    _v1.set(t.pos.x + rightX * ox, targetY + oy, t.pos.z + rightZ * ox);
    _dir.set(_v1.x - eye.x, _v1.y - eye.y, _v1.z - eye.z).normalize();
    const jitter = diff.jitter * (moving ? 1.25 : 1);
    spreadDirection(_dir, jitter * DEG, Math.random, _dir);

    const muzzle = _v2.copy(eye).addScaledVector(_dir, 0.78);
    muzzle.x += rightX * 0.12; muzzle.y -= 0.16;
    this.effects.muzzleFlash(muzzle, w.category === 'Shotgun' || w.category === 'DMR' ? 1.2 : 0.85, 0xffb060);
    this.audio.gunshot(w.id, { positional: true, pos: muzzle, volume: 1 });
    g.emitNoise(muzzle, w.noise, 'gunshot', a);

    g.fireBullet({
      origin: eye, dir: _dir.clone(), weaponDef: w, shooter: a, maxDist: w.range + 25,
      isBot: true, damageScale: g.difficulty.damageScale, tracerFrom: muzzle.clone(),
    });
    if (this.mag <= 0) this._startReload();
  }

  // --------------------------------------------------------------- animation
  _updateModel(dt) {
    const a = this.agent, p = this.parts;
    this.model.position.copy(a.pos);
    this.model.rotation.y = a.yaw;
    this.model.rotation.x = 0;
    // Aim arms with pitch; slight dip for reloading.
    let aimPitch = a.pitch;
    if (this.reloadTimer > 0) aimPitch -= 0.55;
    p.arms.rotation.x = damp(p.arms.rotation.x, aimPitch, 14, dt);
    p.arms.rotation.z = this.reloadTimer > 0 ? Math.sin(this.game.time * 5) * 0.08 : 0;
    // Walk cycle.
    const moving = this.moving && Math.hypot(this.moveSpeed || 0, 0) > 0.1;
    if (moving) {
      this.walkPhase += dt * (this.moveSpeed || 3) * 2.2;
      const amp = clamp((this.moveSpeed || 3) / 4.2, 0.5, 1.2);
      p.legL.rotation.x = Math.sin(this.walkPhase) * 0.62 * amp;
      p.legR.rotation.x = -Math.sin(this.walkPhase) * 0.62 * amp;
      this.model.position.y += Math.abs(Math.sin(this.walkPhase)) * 0.028;
      this.stepTimer -= dt;
      if (this.stepTimer <= 0 && a.body.grounded) {
        this.stepTimer = 0.36 + Math.random() * 0.12;
        const lvl = clamp(Math.round(a.pos.y / 3.6), 0, 2);
        const surf = this.world.surfaceAt(a.pos.x, a.pos.z, lvl);
        this.audio.footstep(surf, (Math.random() * 4) | 0, { positional: true, pos: a.pos, volume: 0.42, rate: 0.95 + Math.random() * 0.1 });
      }
    } else {
      p.legL.rotation.x = damp(p.legL.rotation.x, 0, 10, dt);
      p.legR.rotation.x = damp(p.legR.rotation.x, 0, 10, dt);
      this.stepTimer = 0.15;
    }
    // Ally nameplate size fades with distance.
    if (p.nameTag && p.nameTag.visible) {
      const cam = this.game.engine.camera.position;
      const d = cam.distanceTo(a.pos);
      const s = clamp(d / 9, 0.65, 1.5);
      p.nameTag.scale.set(0.95 * s, 0.24 * s, 1);
      p.nameTag.material.opacity = clamp(1.7 - d / 26, 0.25, 0.95);
    }
  }
}
