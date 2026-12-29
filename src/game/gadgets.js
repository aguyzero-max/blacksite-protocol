// ============================================================================
// BLACKSITE PROTOCOL — Gadget & deployable runtime system
// ============================================================================
// Implements every operator gadget plus the shared Fortify Kit:
//   hardline · breach_pack · wasp_drone · aegis_barrier · flashbang ·
//   breach_satchel · smoke · claymore · tripwire · volt_battery · argus_cam ·
//   bio_stim · bulwark_shield · shock_wire · impact
// Deployables are stored as pooled-per-round entities with optional runtime
// colliders (barriers), projectiles (thrown canisters), smoke vision blockers,
// and timers.  Game owns the high-level blast/explosion logic via game.explode.
// ============================================================================
import * as THREE from 'three';
import { LEVEL_Y, SITES } from '../data/mapData.js';
import { forwardFromYawPitch } from './physics.js';
import { makeSmokeTexture } from './textures.js';

const DEG = Math.PI / 180;
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const fwdYaw = (yaw, out = new THREE.Vector3()) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const toVec = (p) => (p.isVector3 ? p.clone() : new THREE.Vector3(p.x, p.y ?? 0, p.z));

function pointSegDist2(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
function segSphereBlocked(a, b, center, radius) {
  // Closest point on segment a->b to sphere centre.
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const l2 = dx * dx + dy * dy + dz * dz || 1e-6;
  const t = Math.max(0, Math.min(1, ((center.x - a.x) * dx + (center.y - a.y) * dy + (center.z - a.z) * dz) / l2));
  const px = a.x + dx * t - center.x, py = a.y + dy * t - center.y, pz = a.z + dz * t - center.z;
  return px * px + py * py + pz * pz < radius * radius;
}

export class GadgetManager {
  constructor(game) {
    this.game = game;
    this.world = game.world;
    this.effects = game.effects;
    this.audio = game.audio;
    this.root = new THREE.Group();
    this.root.name = 'gadgets';
    game.scene.add(this.root);

    this.entities = [];
    this.projectiles = [];
    this.smokes = [];
    this.smokeTex = makeSmokeTexture();
    this._seq = 0;

    const std = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, envMapIntensity: 1.0, ...extra });
    this.mats = {
      body: std(0x252d35, 0.6, 0.45),
      dark: std(0x12171c, 0.5, 0.55),
      plate: std(0x3c4853, 0.7, 0.38),
      teamAtk: std(0xffb454, 0.3, 0.45, { emissive: 0x9a4d00, emissiveIntensity: 0.55 }),
      teamDef: std(0x58d6ff, 0.3, 0.45, { emissive: 0x0d4a70, emissiveIntensity: 0.6 }),
      glassSlit: std(0x9fdcff, 0.4, 0.15, { emissive: 0x4aa6d8, emissiveIntensity: 0.8 }),
      wire: std(0xb8c3cc, 0.9, 0.28),
      wood: std(0x6b533b, 0.05, 0.85),
      smokeShell: std(0x7d8890, 0.45, 0.55),
      flashShell: std(0xd8d2c4, 0.3, 0.5, { emissive: 0x554c33, emissiveIntensity: 0.25 }),
      impactShell: std(0x7a2a20, 0.4, 0.5),
      dart: new THREE.MeshBasicMaterial({ color: 0x9fffe6, toneMapped: false }),
      laser: new THREE.LineBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.9, toneMapped: false }),
      wireLaser: new THREE.LineBasicMaterial({ color: 0x55c8ff, transparent: true, opacity: 0.7, toneMapped: false }),
    };
    this.geos = {
      chargeBody: new THREE.BoxGeometry(0.22, 0.3, 0.075),
      chargeLed: new THREE.BoxGeometry(0.06, 0.035, 0.02),
      barrierPlate: new THREE.BoxGeometry(1.46, 1.62, 0.085),
      barrierBase: new THREE.BoxGeometry(1.3, 0.36, 0.15),
      barrierSlit: new THREE.BoxGeometry(1.1, 0.2, 0.1),
      barrierStrip: new THREE.BoxGeometry(1.5, 0.07, 0.11),
      barrierWing: new THREE.BoxGeometry(0.16, 1.24, 0.09),
      clayBody: new THREE.BoxGeometry(0.26, 0.12, 0.16),
      clayLeg: new THREE.BoxGeometry(0.03, 0.11, 0.03),
      tripPost: new THREE.BoxGeometry(0.075, 0.48, 0.075),
      tripHead: new THREE.BoxGeometry(0.11, 0.09, 0.1),
      wireBase: new THREE.BoxGeometry(2.86, 0.045, 0.5),
      wireRail: new THREE.BoxGeometry(2.86, 0.045, 0.045),
      wireBarb: new THREE.BoxGeometry(0.04, 0.28, 0.04),
      camBody: new THREE.BoxGeometry(0.13, 0.16, 0.08),
      camLens: new THREE.CylinderGeometry(0.045, 0.045, 0.06, 12),
      battBody: new THREE.BoxGeometry(0.36, 0.46, 0.13),
      battCell: new THREE.BoxGeometry(0.28, 0.07, 0.02),
      sphere: new THREE.SphereGeometry(0.075, 10, 8),
      canister: new THREE.CylinderGeometry(0.06, 0.06, 0.17, 10),
      dartGeo: new THREE.SphereGeometry(0.045, 8, 6),
      unitPlane: new THREE.PlaneGeometry(1, 1),
    };
    this._laserGeos = new Map();
  }

  notify(text, kind = 'info') { this.game.notify?.(text, kind); }
  ledMat(color) { return new THREE.MeshBasicMaterial({ color, toneMapped: false }); }
  teamMat(team) { return team === 'attack' ? this.mats.teamAtk : this.mats.teamDef; }

  // ------------------------------------------------------------------ setup
  ensureAgent(agent) {
    if (!agent) return;
    if (!agent.gadgetCounts || agent.gadgetCounts.length !== agent.op.gadgets.length) {
      agent.gadgetCounts = agent.op.gadgets.map((g) => g.count);
      agent.gadgetCooldowns = new Array(agent.op.gadgets.length).fill(0);
    }
    if (agent.fortifyLeft === undefined) agent.fortifyLeft = agent.op.fortify || 0;
  }

  resetRound(agents) {
    for (const e of this.entities.slice()) this._removeEntity(e);
    for (const p of this.projectiles) { this.root.remove(p.mesh); if (p.mesh.material && p.mesh.material.dispose && !p.keepMat) p.mesh.material.dispose(); }
    this.projectiles.length = 0;
    for (const s of this.smokes) this._disposeSmoke(s);
    this.smokes.length = 0;
    this.entities.length = 0;
    for (const a of agents) {
      a.gadgetCounts = a.op.gadgets.map((g) => g.count);
      a.gadgetCooldowns = new Array(a.op.gadgets.length).fill(0);
      a.fortifyLeft = a.op.fortify || 0;
    }
  }

  // ----------------------------------------------------------- vision smoke
  isVisionBlocked(from, to) {
    if (!this.smokes.length) return false;
    for (let i = 0; i < this.smokes.length; i++) {
      const s = this.smokes[i];
      if (s.age < 0.35) continue;
      if (segSphereBlocked(from, to, s.pos, s.radius * 0.84)) return true;
    }
    return false;
  }

  // --------------------------------------------------------------- ray utils
  _rayWall(origin, dir, maxDist, mode) {
    const filter = (p) => {
      if (!p || p.destroyed || p.type === 'rail') return false;
      if (mode === 'hard') return true;
      if (mode === 'soft') return !p.reinforced && (p.type === 'soft' || p.type === 'glass' || p.isBarricade);
      if (mode === 'reinforceable') return p.type === 'soft' && !p.reinforced && !p.isBarricade;
      if (mode === 'battery') return p.type === 'soft' && p.reinforced && !p.electrified;
      if (mode === 'any') return p.type === 'hard' || p.type === 'soft' || p.type === 'glass' || p.isBarricade;
      return true;
    };
    const hit = this.world.raycastWall(origin, dir, maxDist, filter);
    if (!hit) return null;
    // Reject if another wall/prop blocks the line before the panel.
    const block = this.world.raycast(origin, dir, Math.max(0, hit.distance - 0.07), { ignoreGadgets: true });
    if (block) return null;
    return hit;
  }

  _groundPoint(x, z, refY) {
    const w = this.world;
    const rh = w.rampHeightAt(x, z);
    if (rh !== null) return rh;
    const gy = w.supportAt(x, z, refY + 1.05);
    return gy === null ? refY : gy;
  }

  _aheadPoint(agent, dist) {
    const f = fwdYaw(agent.yaw, _v);
    const x = agent.pos.x + f.x * dist, z = agent.pos.z + f.z * dist;
    return new THREE.Vector3(x, this._groundPoint(x, z, agent.pos.y), z);
  }

  _normalForPanel(panel, fromPos) {
    if (panel.axis === 'x') {
      let s = Math.sign(fromPos.z - panel.at); if (!s) s = 1;
      return new THREE.Vector3(0, 0, s);
    }
    let s = Math.sign(fromPos.x - panel.at); if (!s) s = 1;
    return new THREE.Vector3(s, 0, 0);
  }

  _chargePos(panel, fromPos) {
    const n = this._normalForPanel(panel, fromPos);
    return new THREE.Vector3(panel.center.x + n.x * 0.2, panel.baseY + 1.25, panel.center.z + n.z * 0.2);
  }

  _panelCenter(panel, y = 1.4) {
    return new THREE.Vector3(panel.center.x, panel.baseY + y, panel.center.z);
  }

  // ================================================================ PLAYER
  _playerAim() {
    const cam = this.game.engine.camera;
    cam.updateMatrixWorld(true);
    const origin = cam.position.clone();
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    return { origin, dir };
  }

  /** Called by Game when the player presses G / MMB / 3+use. */
  usePlayer() {
    const p = this.game.player, agent = this.game.playerAgent;
    if (!agent.alive || !agent.op.gadgets.length) return false;
    let idx = p.activeGadgetIndex % agent.op.gadgets.length;
    p.activeGadgetIndex = idx;
    this.ensureAgent(agent);
    const gd = agent.op.gadgets[idx];
    if (agent.gadgetCounts[idx] <= 0) { this.notify(`NO ${gd.name.toUpperCase()} LEFT`, 'warn'); this.audio.play('dryfire', { volume: 0.5 }); return false; }
    if (agent.gadgetCooldowns[idx] > 0) { this.notify('GADGET RECHARGING', 'warn'); return false; }
    const { origin, dir } = this._playerAim();
    const yaw = p.lookYaw;
    let ok = false;
    switch (gd.id) {
      case 'hardline':
      case 'breach_pack':
      case 'breach_satchel': {
        const mode = gd.id === 'hardline' ? 'hard' : 'soft';
        const hit = this._rayWall(origin, dir, 6.0, mode);
        if (!hit) {
          this.notify(gd.id === 'hardline' ? 'AIM AT A WALL WITHIN 6 M' : (mode === 'soft' ? 'AIM AT A SOFT WALL, GLASS OR BARRICADE (NOT REINFORCED)' : 'AIM AT A WALL'), 'warn');
          break;
        }
        const pos = hit.point.clone().add(new THREE.Vector3(hit.nx, hit.ny, hit.nz).multiplyScalar(0.13));
        const ent = this._spawnCharge(agent, hit.panel, pos, gd.id);
        ok = !!ent;
        break;
      }
      case 'flashbang': case 'smoke': {
        const eye = origin.clone().addScaledVector(dir, 0.25);
        const vel = dir.clone().multiplyScalar(gd.id === 'smoke' ? 12.6 : 13.6);
        vel.y += 1.9;
        this._throwProjectile(gd.id === 'smoke' ? 'smoke' : 'flash', agent, eye, vel, { fuse: gd.id === 'smoke' ? 1.3 : 1.5 });
        ok = true; break;
      }
      case 'impact': {
        const eye = origin.clone().addScaledVector(dir, 0.25);
        const vel = dir.clone().multiplyScalar(21); vel.y += 1.2;
        this._throwProjectile('impact', agent, eye, vel, { fuse: 4 });
        ok = true; break;
      }
      case 'aegis_barrier': case 'bulwark_shield': {
        const f = fwdYaw(yaw, _v);
        const target = { x: agent.pos.x + f.x * 2.35, z: agent.pos.z + f.z * 2.35 };
        const ent = this._placeBarrier(agent, target, yaw, gd.id);
        if (!ent) this.notify('NO CLEAR SPACE FOR THE BARRIER', 'warn'); else ok = true;
        break;
      }
      case 'claymore': case 'tripwire': case 'shock_wire': {
        const dist = gd.id === 'claymore' ? 1.9 : gd.id === 'tripwire' ? 2.1 : 1.9;
        const pos = this._aheadPoint(agent, dist);
        let ent = null;
        if (gd.id === 'claymore') ent = this._placeClaymore(agent, pos, yaw);
        else if (gd.id === 'tripwire') ent = this._placeTripwire(agent, pos, yaw);
        else ent = this._placeWire(agent, pos, yaw);
        ok = !!ent;
        break;
      }
      case 'argus_cam': {
        const hit = this._rayWall(origin, dir, 8.0, 'any');
        if (hit) {
          const n = new THREE.Vector3(hit.nx, hit.ny, hit.nz);
          const pos = hit.point.clone().addScaledVector(n, 0.12);
          const cy = Math.atan2(n.x, n.z); // face away from the wall
          ok = !!this._placeCamera(agent, pos, cy);
        } else {
          const f = fwdYaw(yaw, _v);
          const x = agent.pos.x + f.x * 2.2, z = agent.pos.z + f.z * 2.2;
          const gy = this._groundPoint(x, z, agent.pos.y);
          ok = !!this._placeCamera(agent, new THREE.Vector3(x, gy + 2.25, z), yaw);
        }
        break;
      }
      case 'volt_battery': {
        const hit = this._rayWall(origin, dir, 6.0, 'battery');
        if (!hit) { this.notify('AIM AT A REINFORCED WALL', 'warn'); break; }
        ok = !!this._attachBattery(agent, hit.panel, origin);
        break;
      }
      case 'bio_stim': {
        // Heal a friendly operator under the crosshair, otherwise heal self.
        let best = null, bestDot = 0.972;
        const fovDot = (a, b) => { const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z; const l = Math.hypot(dx, dy, dz) || 1; return (dx * dir.x + dy * dir.y + dz * dir.z) / l; };
        for (const o of this.game.agents) {
          if (!o.alive || o.team !== agent.team || o === agent) continue;
          const chest = _v.set(o.pos.x, o.pos.y + 1.25, o.pos.z);
          const d = chest.distanceTo(origin); if (d > 18) continue;
          const dot = fovDot(origin, chest); if (dot < bestDot) continue;
          if (!this.world.hasLineOfSight(origin, chest, agent.team, 22)) continue;
          bestDot = dot; best = o;
        }
        if (best) { this._heal(agent, best, 55); ok = true; }
        else if (agent.health < agent.maxHealth) { this._heal(agent, agent, 55); ok = true; }
        else this.notify('HEALTH IS FULL — AIM AT A HURT ALLY', 'warn');
        break;
      }
      case 'wasp_drone': {
        ok = this.game.enterDrone('wasp');
        break;
      }
      default: break;
    }
    if (ok) this._consume(agent, idx, gd);
    return ok;
  }

  _consume(agent, idx, gd) {
    agent.gadgetCounts[idx] = Math.max(0, agent.gadgetCounts[idx] - 1);
    if (gd.cooldown) agent.gadgetCooldowns[idx] = gd.cooldown;
  }

  // ================================================================== BOTS
  botPrepTask(agent, task) {
    this.ensureAgent(agent);
    if (!task) return false;
    const from = new THREE.Vector3(agent.pos.x, agent.pos.y + 1.4, agent.pos.z);
    if (task.type === 'reinforce') {
      return this.fortify(agent, { type: 'reinforce', panel: task.panel });
    }
    if (task.type === 'barricade') {
      return this.fortify(agent, { type: 'barricade', door: task.door });
    }
    if (task.type === 'gadget') {
      return this.botUse(agent, task.gadgetIdx, { prep: true, targetPanel: task.panel, camPos: task.camPos, camYaw: task.camYaw, placePos: task.placePos, placeYaw: task.placeYaw, fromPos: from });
    }
    return false;
  }

  botUse(agent, idx, opts = {}) {
    this.ensureAgent(agent);
    const gd = agent.op.gadgets[idx];
    if (!gd) return false;
    if (agent.gadgetCounts[idx] <= 0 || agent.gadgetCooldowns[idx] > 0) return false;
    const eye = new THREE.Vector3(agent.pos.x, agent.pos.y + 1.5, agent.pos.z);
    const from = opts.fromPos || eye;
    const lookDir = forwardFromYawPitch(opts.aimYaw ?? agent.yaw, opts.aimPitch ?? agent.pitch, new THREE.Vector3());
    let ok = false;
    switch (gd.id) {
      case 'hardline': case 'breach_pack': case 'breach_satchel': {
        let panel = opts.targetPanel;
        if (!panel) { const hit = this._rayWall(eye, lookDir, 6.0, gd.id === 'hardline' ? 'hard' : 'soft'); panel = hit?.panel; }
        if (!panel || panel.destroyed) break;
        if (gd.id !== 'hardline' && (panel.reinforced || panel.type === 'hard')) break;
        const pos = this._chargePos(panel, from);
        const fuse = opts.fuse ?? (gd.id === 'breach_satchel' ? 0.8 : gd.id === 'breach_pack' ? 1.2 : 1.8);
        ok = !!this._spawnCharge(agent, panel, pos, gd.id, fuse);
        break;
      }
      case 'flashbang': case 'smoke': case 'impact': {
        let target = opts.targetPos ? toVec(opts.targetPos) : null;
        if (!target) {
          const bot = agent.bot;
          if (bot?.lastSeenPos && this.game.time - bot.lastSeenTime < 3.5) {
            target = bot.lastSeenPos.clone(); target.y += 1.2;
          } else {
            const f = fwdYaw(agent.yaw, _v);
            target = new THREE.Vector3(agent.pos.x + f.x * 8.5, agent.pos.y + 1.6, agent.pos.z + f.z * 8.5);
          }
        }
        const kind = gd.id === 'flashbang' ? 'flash' : gd.id === 'smoke' ? 'smoke' : 'impact';
        ok = this._throwAt(kind, agent, eye, target, kind === 'impact' ? 19 : 12.8);
        break;
      }
      case 'argus_cam': {
        if (opts.prep) {
          let pos; const yaw = opts.camYaw ?? opts.yaw ?? agent.yaw;
          if (opts.camPos) pos = new THREE.Vector3(opts.camPos[0], opts.camPos[1], opts.camPos[2]);
          else { pos = this._aheadPoint(agent, 1.6); pos.y += 2.2; }
          ok = !!this._placeCamera(agent, pos, yaw);
        } else if (opts.pos) {
          ok = !!this._placeCamera(agent, toVec(opts.pos), opts.yaw ?? agent.yaw);
        } else {
          const hit = this._rayWall(eye, lookDir, 7.0, 'any');
          if (hit) { const n = new THREE.Vector3(hit.nx, hit.ny, hit.nz); ok = !!this._placeCamera(agent, hit.point.clone().addScaledVector(n, 0.12), Math.atan2(n.x, n.z)); }
          else { const p = this._aheadPoint(agent, 1.6); p.y += 2.2; ok = !!this._placeCamera(agent, p, agent.yaw); }
        }
        break;
      }
      case 'volt_battery': {
        let panel = opts.targetPanel && opts.targetPanel.reinforced && !opts.targetPanel.electrified ? opts.targetPanel : null;
        if (!panel) { const hit = this._rayWall(eye, lookDir, 6.0, 'battery'); panel = hit?.panel; }
        if (!panel) break;
        ok = !!this._attachBattery(agent, panel, from);
        break;
      }
      case 'bio_stim': {
        let target = null, worst = 0;
        if (agent.health < agent.maxHealth) { target = agent; worst = agent.maxHealth - agent.health; }
        for (const o of this.game.agents) {
          if (!o.alive || o.team !== agent.team || o === agent) continue;
          if (dist2(o.pos, agent.pos) > 9 || Math.abs(o.pos.y - agent.pos.y) > 1.6) continue;
          const missing = o.maxHealth - o.health;
          if (missing > worst) { worst = missing; target = o; }
        }
        if (target) { this._heal(agent, target, 55); ok = true; }
        break;
      }
      case 'aegis_barrier': case 'bulwark_shield': {
        const yaw = opts.placeYaw ?? opts.yaw ?? agent.yaw;
        let pos;
        if (opts.placePos) { const pp = toVec(opts.placePos); pos = { x: pp.x, z: pp.z }; }
        else { const f = fwdYaw(yaw, _v); pos = { x: agent.pos.x + f.x * 2.2, z: agent.pos.z + f.z * 2.2 }; }
        ok = !!this._placeBarrier(agent, pos, yaw, gd.id);
        break;
      }
      case 'claymore': case 'tripwire': case 'shock_wire': {
        const yaw = opts.placeYaw ?? opts.yaw ?? agent.yaw;
        const pos = opts.placePos ? toVec(opts.placePos) : this._aheadPoint(agent, 1.8);
        pos.y = this._groundPoint(pos.x, pos.z, agent.pos.y);
        let ent = null;
        if (gd.id === 'claymore') ent = this._placeClaymore(agent, pos, yaw);
        else if (gd.id === 'tripwire') ent = this._placeTripwire(agent, pos, yaw);
        else ent = this._placeWire(agent, pos, yaw);
        ok = !!ent;
        break;
      }
      default: break;
    }
    if (ok) this._consume(agent, idx, gd);
    return ok;
  }

  /** Opportunistic combat gadget usage for bots (called from BotController). */
  botCombatUse(agent, ctx = {}) {
    this.ensureAgent(agent);
    const gList = agent.op.gadgets;
    const has = (id) => gList.findIndex((g) => g.id === id);
    const t = ctx.target;
    if (ctx.dist !== undefined && t) {
      const ti = has('impact');
      if (ti >= 0 && agent.gadgetCounts[ti] > 0 && ctx.dist > 6 && ctx.dist < 19) {
        const p = new THREE.Vector3(t.pos.x, t.pos.y + 0.9, t.pos.z);
        if (this.botUse(agent, ti, { targetPos: p })) return true;
      }
      const fi = has('flashbang');
      if (fi >= 0 && agent.gadgetCounts[fi] > 0 && ctx.dist > 6 && ctx.dist < 15) {
        const p = new THREE.Vector3(t.pos.x, t.pos.y + 1.0, t.pos.z);
        if (this.botUse(agent, fi, { targetPos: p })) return true;
      }
      const si = has('smoke');
      if (si >= 0 && agent.gadgetCounts[si] > 0 && ctx.dist > 8 && ctx.dist < 26 && ctx.planted) {
        const p = new THREE.Vector3(t.pos.x, t.pos.y + 0.5, t.pos.z);
        if (this.botUse(agent, si, { targetPos: p })) return true;
      }
    }
    const bi = has('bio_stim');
    if (bi >= 0 && agent.gadgetCounts[bi] > 0 && agent.health < agent.maxHealth * 0.5) {
      if (this.botUse(agent, bi, {})) return true;
    }
    return false;
  }

  // ------------------------------------------------------------ fortification
  fortify(agent, target) {
    this.ensureAgent(agent);
    if (agent.team !== 'defend' || agent.fortifyLeft <= 0) return false;
    if (target.type === 'reinforce') {
      const panel = target.panel;
      if (!panel || panel.type !== 'soft' || panel.reinforced || panel.destroyed || panel.isBarricade) return false;
      if (!this.world.reinforcePanel(panel, false)) return false;
      agent.fortifyLeft--;
      const c = this._panelCenter(panel, 1.5);
      this.audio.playAt('ui_deploy', c, { volume: 0.85, refDistance: 4, maxDistance: 28, rolloff: 1.4 });
      this.effects.dust(c, null, 5, { color: 0xaab4be, speed: 1.0, size: 0.5 });
      this.effects.sparks(c, { x: 0, y: 1, z: 0 }, 6, { color: 0xffc060, speed: 3.4 });
      return true;
    }
    if (target.type === 'barricade') {
      const door = target.door;
      if (!door || door.barricade) return false;
      const b = this.world.placeBarricade(door, 160);
      if (!b) return false;
      agent.fortifyLeft--;
      const c = this._panelCenter(b, 1.5);
      this.audio.playAt('ui_deploy', c, { volume: 0.9, refDistance: 4, maxDistance: 28, rolloff: 1.4 });
      this.effects.dust(c, null, 6, { color: 0xa88f68, speed: 1.2, size: 0.5 });
      return true;
    }
    return false;
  }

  /** Interaction prompt / hold-F target for the player's Fortify Kit. */
  getFortifyTarget(origin, dir, agent) {
    if (agent.team !== 'defend') return null;
    const hit = this._rayWall(origin, dir, 3.5, 'reinforceable');
    if (hit) return { type: 'reinforce', panel: hit.panel, label: 'REINFORCE WALL', point: hit.point };
    const f = new THREE.Vector3(dir.x, 0, dir.z);
    if (f.lengthSq() < 1e-4) return null;
    f.normalize();
    const level = Math.max(0, Math.min(2, Math.round(agent.pos.y / 3.6)));
    const door = this.world.findDoorForBarricade(agent.pos, 3.3, level, f);
    if (door) {
      const dc = new THREE.Vector3(door.center.x, door.center.y + 1.3, door.center.z);
      if (Math.abs(agent.pos.y - door.baseY) < 1.5 && this.world.hasLineOfSight(origin, dc, null, 5)) {
        return { type: 'barricade', door, label: 'BARRICADE DOOR', point: dc };
      }
    }
    return null;
  }

  // ============================================================== ENTITIES
  _spawnCharge(agent, panel, pos, kind, fuse = null) {
    if (!panel || panel.destroyed) return null;
    if (panel.electrified) {
      this.effects.sparks(pos, { x: 0, y: 1, z: 0 }, 14, { color: 0x66d8ff, speed: 4.5 });
      this.audio.playAt('zap', pos, { volume: 0.8, refDistance: 3, maxDistance: 22 });
      this.notify('ELECTRIFIED WALL DESTROYED THE CHARGE', 'warn');
      return null;
    }
    const total = fuse ?? (kind === 'hardline' ? 1.9 : kind === 'breach_pack' ? 1.25 : 0.85);
    const mesh = new THREE.Group();
    const bodyMat = kind === 'hardline' ? this.mats.teamAtk : this.mats.body;
    const body = new THREE.Mesh(this.geos.chargeBody, bodyMat); body.castShadow = true; mesh.add(body);
    const ledMat = this.ledMat(kind === 'hardline' ? 0xffb454 : 0xff5a3c);
    const led = new THREE.Mesh(this.geos.chargeLed, ledMat); led.position.set(0, 0.1, 0.04); mesh.add(led);
    const led2 = led.clone(); led2.position.set(0, 0.1, -0.04); mesh.add(led2);
    mesh.position.copy(pos);
    if (panel.axis === 'z') mesh.rotation.y = Math.PI / 2;
    this.root.add(mesh);
    const ent = {
      id: ++this._seq, type: 'charge', kind, team: agent.team, owner: agent, panel, pos: pos.clone(), mesh,
      fuse: total, totalFuse: total, beep: 0.05, ledMat, alive: true, hp: 20,
    };
    this.entities.push(ent);
    this.audio.playAt('claymore_click', pos, { volume: 0.7, refDistance: 2.5, maxDistance: 16 });
    this.effects.sparks(pos, { x: 0, y: 0.2, z: 0 }, 4, { color: 0xffc060, speed: 2.0 });
    return ent;
  }

  _detonateCharge(ent) {
    const panel = ent.panel;
    const pos = ent.pos.clone().add(new THREE.Vector3(0, 0, 0));
    const hard = ent.kind === 'hardline';
    this._removeEntity(ent);
    if (panel && !panel.destroyed) {
      if (panel.electrified) {
        this.effects.sparks(pos, { x: 0, y: 1, z: 0 }, 20, { color: 0x66d8ff, speed: 5 });
        this.audio.playAt('zap', pos, { volume: 0.9, refDistance: 4, maxDistance: 28 });
        return;
      }
      if (hard) this.world.breachHard(panel); else this.world.breachSoft(panel);
    }
    this.game.explode(pos, {
      radius: hard ? 6.0 : 4.4, damage: hard ? 82 : 30, team: ent.team, source: ent.owner, cause: 'breach',
    });
  }

  _zapCharge(ent) {
    const pos = ent.pos.clone();
    this._removeEntity(ent);
    this.effects.sparks(pos, { x: 0, y: 1, z: 0 }, 18, { color: 0x66d8ff, speed: 5.2 });
    this.effects.shockwave(pos, 1.6, 0x55c8ff);
    this.audio.playAt('zap', pos, { volume: 0.9, refDistance: 4, maxDistance: 30 });
  }

  _placeBarrier(agent, pos, yaw, kind) {
    const heavy = kind === 'bulwark_shield';
    const halfW = heavy ? 0.84 : 0.73, halfD = 0.14;
    const halfX = Math.abs(Math.cos(yaw)) * halfW + Math.abs(Math.sin(yaw)) * halfD;
    const halfZ = Math.abs(Math.sin(yaw)) * halfW + Math.abs(Math.cos(yaw)) * halfD;
    let spot = null;
    for (const k of [1, 0.82, 0.64, 0.48]) {
      const px = agent.pos.x + (pos.x - agent.pos.x) * k, pz = agent.pos.z + (pos.z - agent.pos.z) * k;
      if (dist2({ x: px, z: pz }, agent.pos) < 0.95) continue;
      const gy = this._groundPoint(px, pz, agent.pos.y);
      if (Math.abs(gy - agent.pos.y) > 1.25) continue;
      let blocked = false;
      const cols = this.world.queryColliders(px - halfX - 0.06, pz - halfZ - 0.06, px + halfX + 0.06, pz + halfZ + 0.06);
      for (const c of cols) {
        if (!c.active || !c.blocksMove) continue;
        const a = c.aabb;
        if (a.max.y <= gy + 0.25 || a.min.y >= gy + 1.95) continue;
        if (px + halfX > a.min.x && px - halfX < a.max.x && pz + halfZ > a.min.z && pz - halfZ < a.max.z) { blocked = true; break; }
      }
      if (!blocked) { spot = { x: px, y: gy, z: pz }; break; }
    }
    if (!spot) return null;
    const height = heavy ? 2.08 : 1.94;
    const group = new THREE.Group();
    group.position.set(spot.x, spot.y, spot.z); group.rotation.y = yaw;
    const plateMat = heavy ? this.mats.plate : this.mats.body;
    const plate = new THREE.Mesh(this.geos.barrierPlate, plateMat); plate.position.y = heavy ? 1.04 : 0.98; plate.castShadow = true; plate.receiveShadow = true; group.add(plate);
    if (heavy) { plate.scale.set(1.12, 1.08, 1.15); }
    const base = new THREE.Mesh(this.geos.barrierBase, this.mats.dark); base.position.y = 0.18; base.castShadow = true; group.add(base);
    const slit = new THREE.Mesh(this.geos.barrierSlit, this.mats.glassSlit); slit.position.set(0, heavy ? 1.5 : 1.42, -0.045); slit.scale.set(1, 1, 0.3); group.add(slit);
    const strip = new THREE.Mesh(this.geos.barrierStrip, this.teamMat(agent.team)); strip.position.set(0, heavy ? 1.84 : 1.7, -0.03); if (heavy) strip.scale.x = 1.12; group.add(strip);
    for (const sx of [-1, 1]) {
      const foot = new THREE.Mesh(this.geos.barrierBase, this.mats.plate); foot.scale.set(0.18, 0.7, 1.6); foot.position.set(sx * (heavy ? 0.82 : 0.68), 0.13, 0); group.add(foot);
      if (heavy) { const wing = new THREE.Mesh(this.geos.barrierWing, plateMat); wing.position.set(sx * 0.84, 1.02, 0.02); wing.castShadow = true; group.add(wing); }
    }
    const ledMat = this.ledMat(agent.team === 'attack' ? 0xffb454 : 0x58d6ff);
    const led = new THREE.Mesh(this.geos.chargeLed, ledMat); led.position.set(heavy ? 0.6 : 0.5, heavy ? 1.82 : 1.68, -0.075); group.add(led);
    this.root.add(group);
    const aabb = new THREE.Box3(new THREE.Vector3(spot.x - halfX, spot.y, spot.z - halfZ), new THREE.Vector3(spot.x + halfX, spot.y + height, spot.z + halfZ));
    const ent = {
      id: ++this._seq, type: 'barrier', kind, team: agent.team, owner: agent, pos: new THREE.Vector3(spot.x, spot.y, spot.z), yaw,
      mesh: group, hp: heavy ? 640 : 430, maxHp: heavy ? 640 : 430, height, halfX, halfZ, ledMat, alive: true, collider: null,
    };
    ent.collider = this.world.addRuntimeCollider({
      aabb, kind: 'gadget', blocksMove: true, blocksBullet: true, blocksSight: true, team: agent.team,
      ref: { isGadget: true, entity: ent, kind: 'barrier' },
    });
    this.entities.push(ent);
    this.audio.playAt('ui_deploy', ent.pos, { volume: 0.9, refDistance: 4, maxDistance: 26, rolloff: 1.4 });
    this.effects.dust(new THREE.Vector3(spot.x, spot.y + 0.25, spot.z), null, 6, { color: 0xa9a49c, speed: 1.3, size: 0.55 });
    return ent;
  }

  _placeClaymore(agent, pos, yaw) {
    const gy = this._groundPoint(pos.x, pos.z, agent.pos.y);
    const group = new THREE.Group(); group.position.set(pos.x, gy, pos.z); group.rotation.y = yaw;
    const body = new THREE.Mesh(this.geos.clayBody, this.mats.body); body.position.y = 0.065; body.castShadow = true; group.add(body);
    for (const sx of [-1, 1]) { const leg = new THREE.Mesh(this.geos.clayLeg, this.mats.dark); leg.position.set(sx * 0.08, 0.055, 0.01); leg.rotation.z = sx * 0.35; group.add(leg); }
    const ledMat = this.ledMat(0xff4030);
    const led = new THREE.Mesh(this.geos.chargeLed, ledMat); led.position.set(0, 0.13, -0.02); led.scale.set(0.7, 0.7, 1); group.add(led);
    // Visual detection cone guide lines (red laser fan).
    const lg = new THREE.BufferGeometry();
    const pts = [0, 0.2, 0.05, 0, 0.3, -5.2, 0, 0.2, 0.05, 1.9, 0.3, -4.8, 0, 0.2, 0.05, -1.9, 0.3, -4.8];
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lasers = new THREE.LineSegments(lg, this.mats.laser); group.add(lasers);
    this.root.add(group);
    const ent = { id: ++this._seq, type: 'claymore', team: agent.team, owner: agent, pos: new THREE.Vector3(pos.x, gy, pos.z), yaw, mesh: group, hp: 30, alive: true, triggered: false, fuse: 0, scanTimer: 0, ledMat, lasers };
    this.entities.push(ent);
    this.audio.playAt('claymore_click', ent.pos, { volume: 0.65, refDistance: 2.5, maxDistance: 16 });
    return ent;
  }

  _placeTripwire(agent, pos, yaw) {
    const gy = this._groundPoint(pos.x, pos.z, agent.pos.y);
    const halfLen = 1.6;
    const group = new THREE.Group(); group.position.set(pos.x, gy, pos.z); group.rotation.y = yaw;
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(this.geos.tripPost, this.mats.body); post.position.set(sx * halfLen, 0.24, 0); post.castShadow = true; group.add(post);
      const head = new THREE.Mesh(this.geos.tripHead, this.mats.dark); head.position.set(sx * halfLen, 0.46, 0); group.add(head);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute([-halfLen, 0.38, 0, halfLen, 0.38, 0, -halfLen, 0.26, 0, halfLen, 0.26, 0], 3));
    const lasers = new THREE.LineSegments(lg, this.mats.laser); group.add(lasers);
    const ledMat = this.ledMat(0xff4030);
    const led = new THREE.Mesh(this.geos.chargeLed, ledMat); led.position.set(halfLen, 0.52, -0.03); group.add(led);
    this.root.add(group);
    const ent = { id: ++this._seq, type: 'tripwire', team: agent.team, owner: agent, pos: new THREE.Vector3(pos.x, gy, pos.z), yaw, halfLen, mesh: group, hp: 25, alive: true, triggered: false, fuse: 0, ledMat, lasers };
    this.entities.push(ent);
    this.audio.playAt('claymore_click', ent.pos, { volume: 0.65, refDistance: 2.5, maxDistance: 16 });
    return ent;
  }

  _placeWire(agent, pos, yaw) {
    const gy = this._groundPoint(pos.x, pos.z, agent.pos.y);
    const group = new THREE.Group(); group.position.set(pos.x, gy, pos.z); group.rotation.y = yaw;
    const base = new THREE.Mesh(this.geos.wireBase, this.mats.dark); base.position.y = 0.03; base.receiveShadow = true; group.add(base);
    for (const sz of [-0.25, 0.25]) { const rail = new THREE.Mesh(this.geos.wireRail, this.mats.wire); rail.position.set(0, 0.13, sz); group.add(rail); }
    for (let i = 0; i < 9; i++) {
      const x = -1.28 + i * 0.32;
      const barb = new THREE.Mesh(this.geos.wireBarb, this.mats.wire);
      barb.position.set(x, 0.18, (i % 2 ? 1 : -1) * 0.12); barb.rotation.x = (i % 2 ? 1 : -1) * 0.7; barb.rotation.z = 0.35; group.add(barb);
    }
    const coil = new THREE.Mesh(this.geos.wireRail, this.mats.wire); coil.position.set(0, 0.3, 0); coil.rotation.x = 0.5; coil.scale.set(0.98, 1, 1); group.add(coil);
    const ledMat = this.ledMat(0x55c8ff);
    const strip = new THREE.Mesh(this.geos.chargeLed, ledMat); strip.scale.set(18, 0.35, 1.5); strip.position.set(0, 0.075, -0.2); group.add(strip);
    this.root.add(group);
    const ent = { id: ++this._seq, type: 'wire', team: agent.team, owner: agent, pos: new THREE.Vector3(pos.x, gy, pos.z), yaw, halfW: 1.42, halfD: 1.1, mesh: group, hp: 45, alive: true, ledMat, zapAt: new Map(), sparkTimer: 0 };
    this.entities.push(ent);
    this.audio.playAt('ui_deploy', ent.pos, { volume: 0.6, refDistance: 3, maxDistance: 18 });
    this.effects.sparks(ent.pos.clone().setY(gy + 0.15), null, 6, { color: 0x66d8ff, speed: 2.6 });
    return ent;
  }

  _placeCamera(agent, pos, yaw) {
    const group = new THREE.Group(); group.position.copy(pos); group.rotation.y = yaw;
    const body = new THREE.Mesh(this.geos.camBody, this.mats.body); body.castShadow = true; group.add(body);
    const lens = new THREE.Mesh(this.geos.camLens, this.mats.glassSlit); lens.rotation.x = Math.PI / 2; lens.position.set(0, 0, -0.05); group.add(lens);
    const ledMat = this.ledMat(agent.team === 'attack' ? 0xffb454 : 0x58d6ff);
    const led = new THREE.Mesh(this.geos.chargeLed, ledMat); led.position.set(0, 0.095, -0.03); led.scale.set(0.6, 0.6, 1); group.add(led);
    this.root.add(group);
    const ent = { id: ++this._seq, type: 'camera', team: agent.team, owner: agent, pos: pos.clone(), yaw, mesh: group, hp: 35, alive: true, scanTimer: Math.random() * 0.2, ledMat, pings: 0 };
    this.entities.push(ent);
    this.audio.playAt('camera_ping', ent.pos, { volume: 0.55, refDistance: 3, maxDistance: 18 });
    return ent;
  }

  _attachBattery(agent, panel, fromPos) {
    if (!panel || !panel.reinforced || panel.electrified || panel.destroyed) return null;
    const n = this._normalForPanel(panel, fromPos);
    const pos = new THREE.Vector3(panel.center.x + n.x * 0.27, panel.baseY + 1.72, panel.center.z + n.z * 0.27);
    const group = new THREE.Group(); group.position.copy(pos);
    if (panel.axis === 'x') group.rotation.y = n.z > 0 ? 0 : Math.PI; else group.rotation.y = n.x > 0 ? Math.PI / 2 : -Math.PI / 2;
    const body = new THREE.Mesh(this.geos.battBody, this.mats.body); body.castShadow = true; group.add(body);
    for (let i = 0; i < 3; i++) { const cell = new THREE.Mesh(this.geos.battCell, this.mats.glassSlit); cell.position.set(0, -0.1 + i * 0.1, -0.07); group.add(cell); }
    const ledMat = this.ledMat(0x66d8ff);
    const led = new THREE.Mesh(this.geos.chargeLed, ledMat); led.position.set(0.1, 0.16, -0.075); group.add(led);
    this.root.add(group);
    const ent = { id: ++this._seq, type: 'battery', team: agent.team, owner: agent, panel, pos, mesh: group, hp: 60, alive: true, zapTimer: 0, ledMat };
    this.entities.push(ent);
    this.world.setPanelElectrified(panel, true);
    this.effects.sparks(pos, { x: 0, y: 1, z: 0 }, 10, { color: 0x66d8ff, speed: 4.0 });
    this.audio.playAt('zap', pos, { volume: 0.7, refDistance: 3, maxDistance: 20 });
    // Electrifying a wall destroys breaching charges already placed on it.
    for (const e of this.entities.slice()) {
      if (e.type === 'charge' && e.alive && e.panel === panel) this._zapCharge(e);
    }
    return ent;
  }

  _heal(source, target, amount) {
    const before = target.health;
    target.health = Math.min(target.maxHealth, target.health + amount);
    const healed = target.health - before;
    this.effects.sparks(new THREE.Vector3(target.pos.x, target.pos.y + 1.2, target.pos.z), null, 8, { color: 0x7dffc8, speed: 1.8, gravity: -0.6, life: 0.5 });
    if (target === this.game.playerAgent) {
      this.audio.play('heal', { volume: 0.85 });
      this.notify(`+${Math.round(healed)} HP`, 'heal');
      this.game.onPlayerHeal?.(healed);
    } else {
      this.audio.playAt('heal', new THREE.Vector3(target.pos.x, target.pos.y + 1.2, target.pos.z), { volume: 0.7, refDistance: 3, maxDistance: 20 });
    }
    return healed;
  }

  // ------------------------------------------------------------- projectiles
  _throwAt(kind, agent, origin, target, speed) {
    const dx = target.x - origin.x, dy = target.y - origin.y, dz = target.z - origin.z;
    const hd = Math.hypot(dx, dz);
    const g = kind === 'impact' ? 11 : 12.5;
    const t = Math.max(0.18, Math.min(2.2, hd / speed));
    const vy = dy / t + 0.5 * g * t;
    const vel = new THREE.Vector3(dx / t, vy, dz / t);
    if (kind === 'impact') { vel.x *= 0.85; vel.z *= 0.85; vel.y = dy / Math.max(0.12, hd / speed) + 1.2; }
    return this._throwProjectile(kind, agent, origin, vel, { fuse: kind === 'flash' ? 1.5 : kind === 'smoke' ? 1.3 : 4, gravity: g });
  }

  _throwProjectile(kind, agent, origin, vel, opts = {}) {
    const mesh = new THREE.Group();
    let mat, geo;
    if (kind === 'smoke') { geo = this.geos.canister; mat = this.mats.smokeShell; }
    else if (kind === 'flash') { geo = this.geos.canister; mat = this.mats.flashShell; }
    else { geo = this.geos.sphere; mat = this.mats.impactShell; }
    const m = new THREE.Mesh(geo, mat); m.castShadow = true;
    if (kind !== 'impact') m.rotation.x = Math.PI / 2;
    mesh.add(m);
    const led = new THREE.Mesh(this.geos.chargeLed, this.ledMat(kind === 'smoke' ? 0x9fe6ff : 0xffe08a)); led.position.set(0, 0.11, 0); mesh.add(led);
    mesh.position.copy(origin); this.root.add(mesh);
    const p = {
      kind, team: agent.team, owner: agent, pos: origin.clone(), vel: vel.clone(), mesh, fuse: opts.fuse ?? 1.4, life: 0, bounces: 0,
      gravity: opts.gravity ?? 12.5, alive: true, radius: 0.12, keepMat: true,
    };
    this.projectiles.push(p);
    return p;
  }

  fireWaspDart(origin, dir, owner) {
    const mesh = new THREE.Mesh(this.geos.dartGeo, this.mats.dart);
    mesh.position.copy(origin); this.root.add(mesh);
    this.projectiles.push({
      kind: 'dart', team: owner.team, owner, pos: origin.clone(), vel: dir.clone().multiplyScalar(40), mesh, fuse: 1.1, life: 0, bounces: 0,
      gravity: 0, alive: true, radius: 0.05, keepMat: true,
    });
    this.audio.playAt('zap', origin, { volume: 0.4, refDistance: 2, maxDistance: 16 });
  }

  _segmentAgentHit(prev, cur, team, radius = 0.55) {
    const agents = this.game.agents;
    let best = null, bestT = 2;
    const dx = cur.x - prev.x, dy = cur.y - prev.y, dz = cur.z - prev.z;
    const l2 = dx * dx + dy * dy + dz * dz || 1e-6;
    for (const o of agents) {
      if (!o.alive || o.team === team) continue;
      const cy = o.pos.y + (o.isPlayer ? this.game.player.body.height * 0.55 : 1.0);
      const cx = o.pos.x, cz = o.pos.z;
      const t = Math.max(0, Math.min(1, ((cx - prev.x) * dx + (cy - prev.y) * dy + (cz - prev.z) * dz) / l2));
      const px = prev.x + dx * t, py = prev.y + dy * t, pz = prev.z + dz * t;
      if (Math.hypot(px - cx, pz - cz) < radius && py > o.pos.y - 0.25 && py < o.pos.y + (o.isPlayer ? 1.85 : 1.9)) {
        if (t < bestT) { bestT = t; best = o; }
      }
    }
    return best;
  }

  _updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life += dt;
      p.vel.y -= p.gravity * dt;
      const prev = p.pos.clone();
      const step = _v.copy(p.vel).multiplyScalar(dt);
      const len = step.length();
      let exploded = false;

      // Direct-hit entities (impact grenades & wasp darts).
      if (p.kind === 'impact' || p.kind === 'dart') {
        const cur = _v2.copy(p.pos).add(step);
        const hitAgent = this._segmentAgentHit(prev, cur, p.team, p.kind === 'dart' ? 0.5 : 0.6);
        if (hitAgent) {
          if (p.kind === 'dart') {
            const pt = new THREE.Vector3(hitAgent.pos.x, hitAgent.pos.y + 1.2, hitAgent.pos.z);
            this.game.damageAgent(hitAgent, 26, { source: p.owner, team: p.team, cause: 'wasp_dart', point: pt });
            if (hitAgent.alive) { hitAgent.stunUntil = Math.max(hitAgent.stunUntil || 0, this.game.time + 1.3); hitAgent.slowUntil = Math.max(hitAgent.slowUntil || 0, this.game.time + 1.8); hitAgent.revealedUntil = Math.max(hitAgent.revealedUntil || 0, this.game.time + 3.5); }
            if (hitAgent.bot) hitAgent.bot.stunUntil = Math.max(hitAgent.bot.stunUntil, this.game.time + 1.3);
            this.effects.sparks(pt, { x: 0, y: 1, z: 0 }, 12, { color: 0x7dffe6, speed: 4.2 });
            this.audio.playAt('zap', pt, { volume: 0.7, refDistance: 3, maxDistance: 20 });
            this._removeProjectile(p); continue;
          }
          p.pos.copy(cur); exploded = true;
        } else if (len > 0.0001) {
          const dir = _v.copy(step).divideScalar(len);
          const hit = this.world.raycast(prev, dir, len, { ignoreTeam: p.team });
          if (hit) {
            p.pos.copy(hit.point);
            if (p.kind === 'dart') {
              this.effects.impact(hit.point, { x: hit.nx, y: hit.ny, z: hit.nz }, 'metal');
              this.effects.sparks(hit.point, { x: hit.nx, y: hit.ny, z: hit.nz }, 8, { color: 0x7dffe6, speed: 3.4 });
              this._removeProjectile(p); continue;
            }
            exploded = true;
          } else p.pos.copy(cur);
        }
        if (p.life >= p.fuse) exploded = true;
        p.mesh.position.copy(p.pos);
        if (exploded) {
          const pos = p.pos.clone();
          this._removeProjectile(p);
          this.game.explode(pos, { radius: 4.8, damage: 94, team: p.team, source: p.owner, cause: 'impact', structureRadius: 2.1, structureDamage: 88 });
        }
        continue;
      }

      // Thrown utility (smoke / flash): bounces, detonates on fuse.
      let reflected = false;
      if (len > 0.0001) {
        const dir = _v.copy(step).divideScalar(len);
        const hit = this.world.raycast(prev, dir, len + 0.06, { ignoreTeam: p.team, ignoreGadgets: false });
        if (hit) {
          if (p.bounces < 2) {
            const dot = p.vel.x * hit.nx + p.vel.y * hit.ny + p.vel.z * hit.nz;
            p.vel.x = (p.vel.x - 2 * dot * hit.nx) * 0.38;
            p.vel.y = (p.vel.y - 2 * dot * hit.ny) * 0.38;
            p.vel.z = (p.vel.z - 2 * dot * hit.nz) * 0.38;
            p.pos.set(hit.point.x + hit.nx * 0.05, hit.point.y + hit.ny * 0.05, hit.point.z + hit.nz * 0.05);
            p.bounces++;
            reflected = true;
            this.audio.playAt('claymore_click', hit.point, { volume: 0.32, refDistance: 2, maxDistance: 14, rate: 1.1 });
          } else {
            p.pos.copy(hit.point); p.vel.multiplyScalar(0.15);
          }
        }
      }
      if (!reflected) p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      p.mesh.rotation.x += dt * 6; p.mesh.rotation.z += dt * 4.4;

      if (p.life >= p.fuse) {
        const pos = p.pos.clone();
        const kind = p.kind;
        this._removeProjectile(p);
        if (kind === 'smoke') this._spawnSmoke(pos);
        else this._detonateFlash(pos, p.team, p.owner);
      }
    }
  }

  _removeProjectile(p) {
    const i = this.projectiles.indexOf(p); if (i >= 0) this.projectiles.splice(i, 1);
    if (p.mesh.parent) p.mesh.parent.remove(p.mesh);
  }

  _detonateFlash(pos, team, owner) {
    this.effects.flashbang(pos);
    this.audio.playAt('flashbang', pos, { volume: 1, refDistance: 8, maxDistance: 70, rolloff: 1.1 });
    let playerBlinded = false;
    for (const o of this.game.agents) {
      if (!o.alive || o.team === team) continue;
      const eye = new THREE.Vector3(o.pos.x, o.pos.y + (o.isPlayer ? 1.5 : 1.55), o.pos.z);
      const d = eye.distanceTo(pos);
      if (d > 26) continue;
      if (this.isVisionBlocked(pos, eye)) continue;
      if (!this.world.hasLineOfSight(pos, eye, null, 30)) continue;
      // Looking toward the blast increases the effect.
      const yaw = o.isPlayer ? this.game.player.lookYaw : o.yaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const dx = pos.x - eye.x, dz = pos.z - eye.z; const hd = Math.hypot(dx, dz) || 1;
      const facing = (dx * fx + dz * fz) / hd;
      const near = d < 3.5;
      if (!near && facing < 0.05) continue;
      let dur = (1.3 + 3.0 * (1 - d / 26)) * (0.55 + 0.45 * Math.max(0, facing));
      dur = Math.max(0.7, Math.min(4.6, dur));
      if (o.isPlayer) {
        o.blindUntil = Math.max(o.blindUntil || 0, this.game.time + dur);
        playerBlinded = true;
      } else if (o.bot) {
        o.bot.blindUntil = Math.max(o.bot.blindUntil, this.game.time + dur);
        o.bot.target = null; o.bot.targetVisible = false;
      }
    }
    if (playerBlinded) this.audio.play('flash_ring', { volume: 0.9 });
  }

  _spawnSmoke(pos) {
    const baseY = pos.y;
    const center = new THREE.Vector3(pos.x, baseY + 1.35, pos.z);
    const group = new THREE.Group(); group.position.copy(center);
    const mat = new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xc3cad0, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    const puffs = [];
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.random() * 0.6;
      const r = i < 5 ? 0.4 + Math.random() * 0.9 : 1.3 + Math.random() * 1.15;
      const s = new THREE.Sprite(mat);
      s.position.set(Math.cos(a) * r, -0.95 + Math.random() * 1.9 + (i < 5 ? 0.4 : 0), Math.sin(a) * r);
      const sc = 2.7 + Math.random() * 1.5;
      s.scale.set(sc, sc * 0.85, 1);
      s.material.rotation = Math.random() * 6.28;
      s.renderOrder = 8;
      group.add(s);
      puffs.push({ s, baseY: s.position.y, phase: Math.random() * 6.28, sc });
    }
    this.root.add(group);
    const smoke = { pos: center, radius: 3.75, age: 0, life: 14.5, group, mat, puffs };
    this.smokes.push(smoke);
    this.effects.smokeBurst(center, 3.2, 14, 0xbcc4ca);
    this.audio.playAt('smoke_hiss', center, { volume: 0.9, refDistance: 4, maxDistance: 30 });
    return smoke;
  }

  _disposeSmoke(s) {
    if (s.group.parent) s.group.parent.remove(s.group);
    if (s.mat) s.mat.dispose();
  }

  _updateSmokes(dt) {
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.age += dt;
      const fadeIn = Math.min(1, s.age / 0.8);
      const fadeOut = Math.min(1, Math.max(0, (s.life - s.age) / 2.6));
      s.mat.opacity = 0.86 * fadeIn * fadeOut;
      const grow = 0.72 + 0.28 * Math.min(1, s.age / 1.4);
      for (const p of s.puffs) {
        p.s.scale.set(p.sc * grow, p.sc * 0.85 * grow, 1);
        p.s.position.y = p.baseY + Math.sin(s.age * 0.5 + p.phase) * 0.12;
      }
      if (s.age >= s.life) {
        this._disposeSmoke(s); this.smokes.splice(i, 1);
      }
    }
  }

  // ================================================================ UPDATE
  update(dt) {
    const g = this.game, now = g.time;
    // Tick gadget cooldowns for every agent.
    for (const a of g.agents) {
      if (!a.gadgetCooldowns) continue;
      for (let i = 0; i < a.gadgetCooldowns.length; i++) {
        if (a.gadgetCooldowns[i] > 0) a.gadgetCooldowns[i] = Math.max(0, a.gadgetCooldowns[i] - dt);
      }
    }
    this._updateProjectiles(dt);
    this._updateSmokes(dt);

    // Snapshot: explosions inside the loop can remove several entities at once.
    const snapshot = this.entities.slice();
    for (let i = snapshot.length - 1; i >= 0; i--) {
      const e = snapshot[i];
      if (!e || !e.alive) continue;
      switch (e.type) {
        case 'charge': {
          e.fuse -= dt; e.beep -= dt;
          const blink = Math.sin(now * (12 + (1 - e.fuse / e.totalFuse) * 26)) > 0;
          e.ledMat.color.setHex(blink ? 0xff5a3c : 0x551008);
          if (e.beep <= 0) {
            e.beep = Math.max(0.09, 0.5 * (e.fuse / e.totalFuse) + 0.06);
            this.audio.playAt('beep', e.pos, { volume: 0.6, refDistance: 3, maxDistance: 24, rate: 1.0 + (1 - e.fuse / e.totalFuse) * 0.55 });
          }
          if (e.fuse <= 0) { this._detonateCharge(e); }
          break;
        }
        case 'barrier': {
          e.ledMat.color.setHex(Math.sin(now * 3) > -0.8 ? (e.team === 'attack' ? 0xffb454 : 0x58d6ff) : 0x223038);
          break;
        }
        case 'claymore': {
          if (!e.triggered) {
            e.scanTimer -= dt;
            if (e.scanTimer <= 0) {
              e.scanTimer = 0.09;
              const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
              const from = new THREE.Vector3(e.pos.x, e.pos.y + 0.42, e.pos.z);
              for (const o of g.agents) {
                if (!o.alive || o.team === e.team) continue;
                const dx = o.pos.x - e.pos.x, dz = o.pos.z - e.pos.z;
                if (Math.abs(dx) > 8 || Math.abs(dz) > 8 || Math.abs(o.pos.y - e.pos.y) > 2.4) continue;
                const d = Math.hypot(dx, dz); if (d > 6.8 || d < 0.05) continue;
                if ((dx * fx + dz * fz) / d < 0.45) continue;
                const chest = new THREE.Vector3(o.pos.x, o.pos.y + 1.1, o.pos.z);
                if (!this.world.hasLineOfSight(from, chest, e.team, 10)) continue;
                e.triggered = true; e.fuse = 0.42;
                this.audio.playAt('claymore_click', e.pos, { volume: 0.95, refDistance: 4, maxDistance: 26, rate: 1.5 });
                break;
              }
            }
          } else {
            e.fuse -= dt;
            e.ledMat.color.setHex(Math.sin(now * 45) > 0 ? 0xff6a4a : 0x441008);
            if (e.fuse <= 0) {
              const pos = e.pos.clone().setY(e.pos.y + 0.35);
              const yaw = e.yaw, team = e.team, owner = e.owner;
              this._removeEntity(e);
              g.explode(pos, { radius: 6.6, damage: 138, team, source: owner, cause: 'claymore', cone: { yaw, halfAngle: 0.62 } });
            }
          }
          break;
        }
        case 'tripwire': {
          if (!e.triggered) {
            e.scanTimer = (e.scanTimer || 0) - dt;
            if (e.scanTimer <= 0) {
              e.scanTimer = 0.06;
              const yr = Math.cos(e.yaw), yr2 = -Math.sin(e.yaw); // local X axis = (cos, 0, -sin)
              const ax = e.pos.x - yr * e.halfLen, az = e.pos.z - yr2 * e.halfLen;
              const bx = e.pos.x + yr * e.halfLen, bz = e.pos.z + yr2 * e.halfLen;
              for (const o of g.agents) {
                if (!o.alive || o.team === e.team) continue;
                if (Math.abs(o.pos.y - e.pos.y) > 1.6) continue;
                // local z (perpendicular to the beam)
                const dx = o.pos.x - e.pos.x, dz = o.pos.z - e.pos.z;
                const lz = dx * Math.sin(e.yaw) + dz * Math.cos(e.yaw);
                const lx = dx * Math.cos(e.yaw) - dz * Math.sin(e.yaw);
                if (Math.abs(lx) <= e.halfLen + 0.25 && Math.abs(lz) <= 0.72) {
                  e.triggered = true; e.fuse = 0.3;
                  this.audio.playAt('claymore_click', e.pos, { volume: 0.95, refDistance: 4, maxDistance: 26, rate: 1.9 });
                  break;
                }
              }
            }
          } else {
            e.fuse -= dt;
            e.ledMat.color.setHex(Math.sin(now * 48) > 0 ? 0xff7a50 : 0x441008);
            if (e.fuse <= 0) {
              const pos = e.pos.clone().setY(e.pos.y + 0.45);
              const team = e.team, owner = e.owner;
              this._removeEntity(e);
              g.explode(pos, { radius: 3.9, damage: 92, team, source: owner, cause: 'tripwire' });
            }
          }
          break;
        }
        case 'wire': {
          e.ledMat.color.setHex(Math.sin(now * 9 + e.id) > 0 ? 0x55c8ff : 0x1a4a66);
          const cy = Math.cos(e.yaw), sy = Math.sin(e.yaw);
          for (const o of g.agents) {
            if (!o.alive || o.team === e.team) continue;
            if (Math.abs(o.pos.y - e.pos.y) > 1.5) continue;
            const dx = o.pos.x - e.pos.x, dz = o.pos.z - e.pos.z;
            const lx = dx * cy - dz * sy, lz = dx * sy + dz * cy;
            if (Math.abs(lx) > e.halfW + 0.25 || Math.abs(lz) > e.halfD + 0.2) continue;
            o.slowUntil = Math.max(o.slowUntil || 0, now + 0.45);
            const last = e.zapAt.get(o.id) || -99;
            if (now - last > 0.34) {
              e.zapAt.set(o.id, now);
              g.damageAgent(o, 8, { source: e.owner, team: e.team, cause: 'shock_wire', point: new THREE.Vector3(o.pos.x, o.pos.y + 0.9, o.pos.z) });
              this.effects.sparks(new THREE.Vector3(o.pos.x, o.pos.y + 0.5, o.pos.z), { x: 0, y: 1, z: 0 }, 6, { color: 0x66d8ff, speed: 3.2, life: 0.25 });
            }
          }
          e.sparkTimer -= dt;
          if (e.sparkTimer <= 0) {
            e.sparkTimer = 0.3 + Math.random() * 0.5;
            this.effects.sparks(new THREE.Vector3(e.pos.x + (Math.random() - 0.5) * 2.2 * cy, e.pos.y + 0.25, e.pos.z + (Math.random() - 0.5) * 2.2), null, 3, { color: 0x66d8ff, speed: 1.6, life: 0.3 });
          }
          break;
        }
        case 'camera': {
          e.ledMat.color.setHex(Math.sin(now * 5 + e.id) > 0 ? 0x9fe6ff : 0x1a3a4a);
          e.scanTimer -= dt;
          if (e.scanTimer <= 0) {
            e.scanTimer = 0.18;
            const from = new THREE.Vector3(e.pos.x + Math.sin(e.yaw) * 0.12, e.pos.y, e.pos.z + Math.cos(e.yaw) * 0.12);
            const fx = -Math.sin(e.yaw), fz = -Math.cos(e.yaw);
            let pinged = false;
            for (const o of g.agents) {
              if (!o.alive || o.team === e.team) continue;
              const dx = o.pos.x - from.x, dz = o.pos.z - from.z, dy = o.pos.y + 1.2 - from.y;
              const d = Math.hypot(dx, dz);
              if (d > 19 || Math.abs(dy) > 12) continue;
              if (d > 0.7 && (dx * fx + dz * fz) / d < 0.3) continue;
              const chest = new THREE.Vector3(o.pos.x, o.pos.y + 1.2, o.pos.z);
              if (this.isVisionBlocked(from, chest)) continue;
              if (!this.world.hasLineOfSight(from, chest, e.team, 24)) continue;
              o.revealedUntil = Math.max(o.revealedUntil || 0, now + 1.35);
              if (now - (e.lastPing || -9) > 1.8) { pinged = true; }
            }
            if (pinged) {
              e.lastPing = now;
              this.audio.playAt('camera_ping', from, { volume: 0.45, refDistance: 3, maxDistance: 22, rate: 1.25 });
            }
          }
          break;
        }
        case 'battery': {
          e.ledMat.color.setHex(Math.sin(now * 11 + e.id) > 0 ? 0x9fe6ff : 0x1a4a66);
          e.zapTimer -= dt;
          if (e.zapTimer <= 0) {
            const p = e.panel; if (!p || p.destroyed) { this._removeEntity(e); break; }
            const a = p.collider.aabb;
            let victim = null, bestD = 1.05;
            for (const o of g.agents) {
              if (!o.alive || o.team === e.team) continue;
              const cy = o.pos.y + 1.0;
              if (cy < a.min.y - 0.2 || cy > a.max.y + 0.3) continue;
              const nx = Math.max(a.min.x, Math.min(o.pos.x, a.max.x));
              const nz = Math.max(a.min.z, Math.min(o.pos.z, a.max.z));
              const d = Math.hypot(o.pos.x - nx, o.pos.z - nz);
              if (d < bestD) { bestD = d; victim = o; }
            }
            if (victim) {
              e.zapTimer = 0.55;
              const pt = new THREE.Vector3(victim.pos.x, victim.pos.y + 1.15, victim.pos.z);
              g.damageAgent(victim, 16, { source: e.owner, team: e.team, cause: 'volt_battery', point: pt });
              if (victim.alive) {
                victim.stunUntil = Math.max(victim.stunUntil || 0, now + 0.35);
                victim.slowUntil = Math.max(victim.slowUntil || 0, now + 0.5);
                if (victim.bot) victim.bot.stunUntil = Math.max(victim.bot.stunUntil, now + 0.35);
              }
              this.effects.sparks(pt, { x: 0, y: 1, z: 0 }, 12, { color: 0x66d8ff, speed: 4.4 });
              this.audio.playAt('zap', pt, { volume: 0.7, refDistance: 3, maxDistance: 22 });
            }
          }
          break;
        }
        default: break;
      }
    }
  }

  // ---------------------------------------------------------- bullet / blast
  onWorldHit(hit, shooter) {
    const ent = hit?.ref?.entity;
    if (!ent || !ent.alive) return false;
    if (ent.type === 'barrier') {
      const dmg = 18 + (shooter?.isPlayer ? 4 : 0);
      this.damageEntity(ent, dmg, { source: shooter });
      return true;
    }
    return false;
  }

  damageEntity(ent, amount, info = {}) {
    if (!ent || !ent.alive) return;
    if (ent.hp === undefined) return;
    ent.hp -= amount;
    if (ent.hp <= 0) {
      const pos = ent.pos.clone();
      if (ent.type === 'barrier') {
        this.effects.sparks(new THREE.Vector3(pos.x, pos.y + 1.1, pos.z), null, 16, { color: 0x9fd8ff, speed: 5, life: 0.4 });
        this.effects.dust(new THREE.Vector3(pos.x, pos.y + 0.8, pos.z), null, 6, { color: 0x8d979f, speed: 1.4, size: 0.5 });
        this.audio.playAt('breach', pos, { volume: 0.5, refDistance: 3, maxDistance: 20, rate: 1.5 });
      } else if (ent.type === 'battery' && ent.panel) {
        this.world.setPanelElectrified(ent.panel, false);
        this.effects.sparks(pos, null, 10, { color: 0x66d8ff, speed: 4 });
        this.audio.playAt('zap', pos, { volume: 0.6, refDistance: 3, maxDistance: 18 });
      } else {
        this.effects.sparks(pos.clone().setY(pos.y + 0.2), null, 8, { color: 0xffc060, speed: 3 });
      }
      this._removeEntity(ent);
    }
  }

  onExplosion(pos, radius, team) {
    for (const e of this.entities.slice()) {
      if (!e.alive || e.team === team) continue;
      if (e.type !== 'barrier' && e.type !== 'claymore' && e.type !== 'tripwire' && e.type !== 'camera' && e.type !== 'wire' && e.type !== 'battery') continue;
      const d = e.pos.distanceTo(pos);
      if (d > radius * 0.85) continue;
      if (e.type === 'barrier') {
        // Blast damage falls off with distance; barriers are resilient.
        this.damageEntity(e, 140 * (1 - d / radius), { cause: 'explosion' });
      } else {
        this.damageEntity(e, 999, { cause: 'explosion' });
      }
    }
  }

  _removeEntity(ent) {
    if (!ent) return;
    ent.alive = false;
    const i = this.entities.indexOf(ent); if (i >= 0) this.entities.splice(i, 1);
    if (ent.collider) this.world.removeRuntimeCollider(ent.collider);
    if (ent.type === 'battery' && ent.panel) this.world.setPanelElectrified(ent.panel, false);
    if (ent.mesh) {
      if (ent.mesh.parent) ent.mesh.parent.remove(ent.mesh);
      ent.mesh.traverse((o) => {
        if (o.isLine && o.geometry && !o.geometry.userData?.shared) { o.geometry.dispose(); }
      });
    }
    if (ent.ledMat) ent.ledMat.dispose();
  }

  getMarkers(team) {
    const out = [];
    for (const e of this.entities) {
      if (!e.alive || (team && e.team !== team)) continue;
      out.push({ x: e.pos.x, y: e.pos.y, z: e.pos.z, kind: e.type, team: e.team });
    }
    for (const s of this.smokes) out.push({ x: s.pos.x, y: s.pos.y, z: s.pos.z, kind: 'smoke', team: null });
    return out;
  }

  dispose() {
    this.resetRound([]);
    if (this.root.parent) this.root.parent.remove(this.root);
  }
}
