// ============================================================================
// BLACKSITE PROTOCOL — First-person controller, weapons & custom pointer-lock
// ============================================================================
// Implements a custom pointer-lock FPS camera (no OrbitControls):
//   WASD · Shift sprint · Ctrl/C crouch · Space jump · Q/E lean · RMB ADS ·
//   LMB fire · R reload · 1/2 weapons · 3 cycle gadget · G / MMB gadget ·
//   F interact (held) · V drone · Alt walk · wheel switch · Tab scoreboard
// Movement uses the shared kinematic capsule in physics.js; hitscan and damage
// are resolved in game.js via the callbacks on `this.actions`.
// ============================================================================
import * as THREE from 'three';
import { WEAPONS } from '../data/weapons.js';
import {
  clamp, lerp, damp, forwardFromYawPitch, spreadDirection, moveCharacter,
  wrapAngle,
} from './physics.js';
import { buildViewmodel, disposeViewmodel } from './viewmodel.js';

const SWITCH_TIME = 0.34;
const DEG = Math.PI / 180;
const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export class Player {
  constructor({ camera, engine, world, audio, effects, glbs, canvas, actions }) {
    this.camera = camera;
    this.engine = engine;
    this.world = world;
    this.audio = audio;
    this.effects = effects;
    this.glbs = glbs;
    this.canvas = canvas;
    this.actions = actions || {};

    // Kinematic capsule (feet at pos.y).
    this.body = {
      pos: new THREE.Vector3(0, 0, 17.4), velY: 0, grounded: true,
      radius: 0.32, height: 1.78, stepUp: 0.55, blockedBy: null,
    };
    this.moveVel = new THREE.Vector2();

    // View state.
    this.lookYaw = 0; this.lookPitch = 0;
    this.recoilPitch = 0; this.recoilYaw = 0;
    this.lean = 0; this.leanApplied = 0; this.crouchT = 0; this.crouched = false; this.crouchToggle = false;
    this.adsT = 0; this.sprinting = false; this.walking = false;
    this.bobPhase = 0; this.landBob = 0; this.stepAccum = 0; this.stepVariant = 0;
    this.viewTime = 0; this.time = 0; this.lastShotTime = -10; this.vmKick = 0;
    this.swayX = 0; this.swayY = 0; this.lookDX = 0; this.lookDY = 0;

    // Combat state.
    this.alive = false; this.inputMode = 'inactive'; this.inputEnabled = false;
    this.boundMode = null; this.slowed = false;
    this.weapons = []; this.activeSlot = 0; this.pendingSlot = 0;
    this.switchTimer = 0; this.switchDone = true;
    this.reloading = false; this.reloadTimer = 0; this.reloadTotal = 1;
    this.fireCooldown = 0; this.triggerHeld = false; this.triggerFresh = false; this.adsHeld = false; this.gadgetFresh = false;
    this.shieldHp = 0; this.activeGadgetIndex = 0; this.stats = null;

    // Settings (updated from Settings menu).
    this.sensitivity = 2.4; this.baseFov = 78; this.masterVolume = 0.8;

    // Input.
    this.keys = new Set(); this.justPressed = new Set();
    this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0;

    // Viewmodel root attached to camera (scene owns camera).
    this.viewRoot = new THREE.Group();
    this.viewRoot.name = 'viewRoot';
    this.viewRoot.visible = false;
    camera.add(this.viewRoot);
    this.vmCache = {}; this.currentVM = null; this.currentVMId = null;

    this._bindInput();
  }

  // ================================================================== INPUT
  _bindInput() {
    const canvas = this.canvas;
    const gameKeys = new Set([
      'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyF', 'KeyG', 'KeyV', 'KeyC',
      'Digit1', 'Digit2', 'Digit3', 'ShiftLeft', 'ControlLeft', 'ControlRight', 'AltLeft', 'Space', 'Tab',
    ]);
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (gameKeys.has(e.code) && this.inputEnabled) e.preventDefault();
      if (!this.inputEnabled) return;
      if (e.code === 'Tab') e.preventDefault();
      if (!e.repeat) {
        this.keys.add(e.code);
        this.justPressed.add(e.code);
        if (e.code === 'KeyC') this.crouchToggle = !this.crouchToggle;
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => this.clearInputs());

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (!this.inputEnabled || document.pointerLockElement !== canvas) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });
    document.addEventListener('mousedown', (e) => {
      if (!this.inputEnabled || document.pointerLockElement !== canvas) return;
      if (e.button === 0) { this.triggerHeld = true; this.triggerFresh = true; e.preventDefault(); }
      else if (e.button === 2) { this.adsHeld = true; e.preventDefault(); }
      else if (e.button === 1) { this.gadgetFresh = true; e.preventDefault(); }
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.triggerHeld = false;
      else if (e.button === 2) this.adsHeld = false;
    });
    canvas.addEventListener('wheel', (e) => {
      if (!this.inputEnabled || document.pointerLockElement !== canvas) return;
      e.preventDefault();
      this.wheel += Math.sign(e.deltaY);
    }, { passive: false });
  }

  setInputEnabled(v) {
    this.inputEnabled = v;
    if (!v) {
      this.triggerHeld = false; this.adsHeld = false;
      this.keys.clear(); this.justPressed.clear();
      this.triggerFresh = false; this.gadgetFresh = false;
      this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0;
    }
  }

  clearInputs() {
    this.keys.clear(); this.justPressed.clear();
    this.triggerHeld = false; this.triggerFresh = false; this.adsHeld = false; this.gadgetFresh = false;
    this.wheel = 0; this.mouseDX = 0; this.mouseDY = 0;
  }

  consumeLook() {
    const dx = this.mouseDX, dy = this.mouseDY;
    this.mouseDX = 0; this.mouseDY = 0;
    return { dx, dy };
  }

  endFrameEdges() {
    this.justPressed.clear();
    this.triggerFresh = false;
    this.gadgetFresh = false;
    this.wheel = 0;
    this.mouseDX = 0; this.mouseDY = 0;
  }

  isInteractHeld() { return this.inputEnabled && this.keys.has('KeyF'); }

  // ================================================================ LOADOUT
  setupLoadout(loadout) {
    for (const id of [loadout.primary, loadout.secondary]) {
      if (!this.vmCache[id]) {
        const vm = buildViewmodel(id, this.glbs);
        vm.root.visible = false;
        this.viewRoot.add(vm.root);
        this.vmCache[id] = vm;
      }
    }
    const mk = (id) => {
      const def = WEAPONS[id];
      return { id, def, ammo: def.mag, reserve: def.reserve };
    };
    this.weapons = [mk(loadout.primary), mk(loadout.secondary)];
    this.activeSlot = 0; this.pendingSlot = 0; this.switchTimer = 0; this.switchDone = true;
    this.reloading = false;
    this._showActiveVM();
  }

  _showActiveVM() {
    const w = this.weapons[this.activeSlot];
    if (!w) return;
    for (const key of Object.keys(this.vmCache)) this.vmCache[key].root.visible = false;
    const vm = this.vmCache[w.id];
    if (vm) { vm.root.visible = true; this.currentVM = vm; this.currentVMId = w.id; }
    else { this.currentVM = null; this.currentVMId = null; }
  }

  resetForRound({ x, y, z, yaw = 0, pitch = 0, stats, boundMode = null }) {
    this.stats = stats;
    this.body.pos.set(x, y, z); this.body.velY = 0; this.body.grounded = true;
    this.body.height = 1.78; this.body.blockedBy = null;
    this.moveVel.set(0, 0);
    this.lookYaw = yaw; this.lookPitch = pitch;
    this.recoilPitch = 0; this.recoilYaw = 0; this.lastShotTime = -10;
    this.lean = 0; this.leanApplied = 0; this.crouchT = 0; this.crouched = false; this.crouchToggle = false;
    this.adsT = 0; this.sprinting = false; this.walking = false;
    this.bobPhase = 0; this.landBob = 0; this.stepAccum = 0; this.vmKick = 0;
    this.swayX = 0; this.swayY = 0; this.lookDX = 0; this.lookDY = 0;
    for (const w of this.weapons) { w.ammo = w.def.mag; w.reserve = w.def.reserve; }
    this.activeSlot = 0; this.pendingSlot = 0; this.switchTimer = 0; this.switchDone = true;
    this.reloading = false; this.reloadTimer = 0; this.fireCooldown = 0;
    this.triggerHeld = false; this.triggerFresh = false; this.adsHeld = false; this.gadgetFresh = false;
    this.activeGadgetIndex = 0;
    this.shieldHp = this.weapons[0].def.category === 'Shield' ? this.weapons[0].def.hp : 0;
    this.boundMode = boundMode; this.slowed = false;
    this.alive = true; this.inputMode = 'normal';
    this._showActiveVM();
    this.viewRoot.visible = true;
    this.clearInputs();
    this.camera.fov = this.baseFov; this.camera.updateProjectionMatrix();
    this._applyCamera();
  }

  setExternalMode(mode) {
    this.inputMode = mode;
    if (mode !== 'normal') {
      this.viewRoot.visible = false;
      this.triggerHeld = false; this.adsHeld = false;
    } else if (this.alive) {
      this.viewRoot.visible = true;
      this._showActiveVM();
    }
  }

  setAlive(alive) {
    this.alive = alive;
    if (!alive) this.viewRoot.visible = false;
  }

  applySettings({ sensitivity, fov, masterVolume }) {
    if (sensitivity !== undefined) this.sensitivity = sensitivity;
    if (fov !== undefined) this.baseFov = fov;
    if (masterVolume !== undefined) this.masterVolume = masterVolume;
  }

  teleport(x, y, z, yaw = this.lookYaw, pitch = this.lookPitch) {
    this.body.pos.set(x, y, z); this.body.velY = 0; this.body.grounded = true;
    this.moveVel.set(0, 0);
    this.lookYaw = yaw; this.lookPitch = pitch;
    this.recoilPitch = 0; this.recoilYaw = 0;
    this._applyCamera();
  }

  // ================================================================ WEAPONS
  startSwitch(slot) {
    if (slot === this.activeSlot || slot < 0 || slot > 1 || this.switchTimer > 0) return;
    this.pendingSlot = slot; this.switchDone = false; this.switchTimer = SWITCH_TIME;
    this.reloading = false; this.reloadTimer = 0;
    this.actions.onWeaponSwitchStart?.();
  }

  startReload() {
    const w = this.weapons[this.activeSlot]; if (!w) return;
    const d = w.def;
    if (this.reloading || this.switchTimer > 0 || d.noReload || d.category === 'Shield' || w.ammo >= d.mag || w.reserve <= 0) return;
    this.reloading = true; this.reloadTimer = d.reload; this.reloadTotal = d.reload;
    this.audio.reload(d.id);
    this.actions.onReloadStart?.(w);
  }

  _finishReload() {
    const w = this.weapons[this.activeSlot];
    if (w) {
      const need = w.def.mag - w.ammo;
      const take = Math.min(need, w.reserve);
      w.ammo += take; w.reserve -= take;
      this.actions.onReloadEnd?.(w);
    }
    this.reloading = false; this.reloadTimer = 0;
  }

  getSpreadDeg() {
    const w = this.weapons[this.activeSlot]; if (!w) return 1;
    const d = w.def;
    const base = lerp(d.spreadHip, d.spreadAds, smooth(this.adsT));
    const speedRatio = Math.min(1.7, Math.hypot(this.moveVel.x, this.moveVel.y) / 4.7);
    let sp = base + d.spreadMove * speedRatio * (1 - 0.3 * this.adsT);
    if (!this.body.grounded) sp += d.spreadAir;
    if (this.crouched) sp *= 0.72;
    if (this.walking) sp *= 0.86;
    if (this.sprinting) sp *= 1.45;
    return sp;
  }

  isAds() { return this.adsT > 0.55; }
  isShieldRaised() { return this.alive && this.weapons[this.activeSlot]?.def.category === 'Shield' && this.shieldHp > 0 && !this.sprinting; }
  currentWeapon() { return this.weapons[this.activeSlot]; }

  getMuzzleWorld(out = new THREE.Vector3()) {
    const m = this.currentVM?.muzzle;
    if (m) { this.viewRoot.updateMatrixWorld(true); m.getWorldPosition(out); return out; }
    return out.copy(this.camera.position);
  }

  _tryFire(def, activeW) {
    if (this.fireCooldown > 0 || this.reloading || this.switchTimer > 0) return;
    if (def.category === 'Shield') {
      if (!this.triggerFresh) return;
      this.triggerFresh = false;
      this.fireCooldown = 60 / def.rpm;
      this.vmKick = 1.1;
      this.audio.play('shield', { volume: 0.75, rate: 0.95 + Math.random() * 0.1 });
      this.actions.shieldBash?.({ origin: this.camera.position.clone(), yaw: this.lookYaw + this.recoilYaw, pitch: this.lookPitch + this.recoilPitch, def });
      return;
    }
    if (activeW.ammo <= 0) {
      if (this.triggerFresh) {
        this.triggerFresh = false;
        if (activeW.reserve > 0) this.startReload();
        else { this.audio.play('dryfire', { volume: 0.55 }); this.fireCooldown = 0.22; }
      }
      return;
    }
    if (!def.auto && !this.triggerFresh) return;
    this.triggerFresh = false;
    activeW.ammo--;
    this.fireCooldown = 60 / def.rpm;
    this.lastShotTime = this.time;
    const ads = this.adsT > 0.55;
    const adsK = ads ? 0.78 : 1;
    this.recoilPitch = Math.min(0.42, this.recoilPitch + def.recoilV * DEG * adsK * (this.crouched ? 0.82 : 1));
    this.recoilYaw += (Math.random() * 2 - 1) * def.recoilH * DEG * (ads ? 0.72 : 1);
    this.vmKick = Math.min(1.6, this.vmKick + (def.category === 'Shotgun' ? 1.5 : def.category === 'DMR' ? 1.25 : def.category === 'LMG' ? 0.75 : 0.62));
    const spreadDeg = this.getSpreadDeg();
    const yaw = this.lookYaw + this.recoilYaw, pitch = this.lookPitch + this.recoilPitch;
    const origin = this.camera.position.clone();
    const baseDir = forwardFromYawPitch(yaw, pitch);

    if (def.category === 'Stim') {
      this.actions.fireStim?.({ origin, yaw, pitch, def, spreadDeg });
    } else {
      // Muzzle flash + sound + hitscan callbacks.
      if (def.suppressed) this.audio.play('shot_pistol_s', { volume: 0.62 });
      else this.audio.gunshot(def.id, { positional: false, volume: 1 });
      this.camera.updateMatrixWorld(true);
      this.viewRoot.updateMatrixWorld(true);
      const mz = new THREE.Vector3();
      if (this.currentVM?.muzzle) this.currentVM.muzzle.getWorldPosition(mz); else mz.copy(origin).addScaledVector(baseDir, 0.6);
      if (!def.suppressed) this.effects.muzzleFlash(mz, def.category === 'Shotgun' || def.category === 'DMR' ? 1.35 : def.category === 'Pistol' ? 0.7 : def.category === 'LMG' ? 1.15 : 0.95, def.category === 'DMR' ? 0xffd9a8 : 0xffb060);
      this.actions.fireShot?.({ origin, yaw, pitch, baseDir, def, spreadDeg, ads, adsT: this.adsT, moving: Math.hypot(this.moveVel.x, this.moveVel.y) > 1.3, crouched: this.crouched, sneaking: this.walking, slot: this.activeSlot });
    }
    // Auto reload on empty after a short delay.
    if (activeW.ammo === 0 && activeW.reserve > 0 && def.category !== 'Stim') {
      setTimeout(() => {
        if (this.alive && this.weapons[this.activeSlot] === activeW && activeW.ammo === 0 && !this.reloading && this.switchTimer <= 0 && this.triggerHeld) this.startReload();
      }, 260);
    }
  }

  _footstep() {
    const p = this.body.pos;
    const lvl = clamp(Math.round(p.y / 3.6), 0, 2);
    const surface = this.world.surfaceAt(p.x, p.z, lvl);
    this.stepVariant = (this.stepVariant + 1 + ((Math.random() * 2) | 0)) & 3;
    const sprint = this.sprinting, walk = this.walking, crouch = this.crouched;
    const volume = sprint ? 0.82 : crouch ? 0.22 : walk ? 0.34 : 0.58;
    const rate = sprint ? 1.08 : crouch ? 0.86 : walk ? 0.94 : 1.0;
    this.audio.footstep(surface, this.stepVariant, { volume, rate });
    const radius = sprint ? 16 : crouch ? 2.5 : walk ? 5.5 : 10;
    this.actions.emitNoise?.(p, radius, 'step');
  }

  // ================================================================== UPDATE
  update(dt) {
    if (!this.alive || this.inputMode !== 'normal' || !this.inputEnabled) return;
    this.time += dt; this.viewTime += dt;
    const k = this.keys, jp = this.justPressed;

    // --- mouse look (consumed before camera math)
    const look = this.consumeLook();
    this.lookDX = look.dx; this.lookDY = look.dy;
    const wNow = this.weapons[this.activeSlot];
    const zoomNow = wNow?.def.adsZoom ?? 1;
    if (this.inputEnabled) {
      const sens = this.sensitivity * 0.00085 / lerp(1, zoomNow, this.adsT);
      this.lookYaw -= look.dx * sens;
      this.lookPitch -= look.dy * sens;
      this.lookPitch = clamp(this.lookPitch, -1.48, 1.48);
    }

    // --- weapon selection / gadget cycle
    if (jp.has('Digit1') && this.activeSlot !== 0) this.startSwitch(0);
    if (jp.has('Digit2') && this.activeSlot !== 1) this.startSwitch(1);
    if (jp.has('Digit3')) this.actions.cycleGadget?.();
    if (this.wheel !== 0 && this.switchTimer <= 0) this.startSwitch(this.activeSlot === 0 ? 1 : 0);
    if (jp.has('KeyV')) { this.actions.onDroneToggle?.(); if (this.inputMode !== 'normal') return; }

    // --- reload
    if (this.reloading) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) this._finishReload();
    } else if (jp.has('KeyR')) {
      this.startReload();
    }

    // --- weapon switch animation / commit
    if (this.switchTimer > 0) {
      this.switchTimer -= dt;
      if (!this.switchDone && this.switchTimer <= SWITCH_TIME * 0.5) {
        this.switchDone = true;
        this.activeSlot = this.pendingSlot;
        this._showActiveVM();
        this.actions.onWeaponChanged?.(this.activeSlot);
      }
      if (this.switchTimer < 0) this.switchTimer = 0;
    }

    // --- gadget use
    if (this.currentVMId && (this.gadgetFresh || jp.has('KeyG'))) {
      this.gadgetFresh = false;
      if (this.switchTimer <= 0) this.actions.useGadget?.();
    }

    // --- movement wish
    const w = this.weapons[this.activeSlot];
    const def = w?.def;
    const shieldActive = def?.category === 'Shield';
    const f = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    const s = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const crouchHeld = k.has('ControlLeft') || k.has('ControlRight');
    this.crouched = crouchHeld || this.crouchToggle;

    const adsAllowed = this.adsHeld && !this.reloading && this.switchTimer <= 0;
    this.adsT = damp(this.adsT, adsAllowed ? 1 : 0, 13, dt);
    if (this.adsT < 0.002) this.adsT = 0;

    this.sprinting = k.has('ShiftLeft') && f > 0 && this.body.grounded && !this.crouched && !adsAllowed &&
      !shieldActive && !this.reloading && this.switchTimer <= 0 && !this.triggerHeld && s === 0;
    this.walking = k.has('AltLeft') || k.has('AltRight');

    let speed = 4.7 * (this.stats?.speedMul ?? 1);
    if (this.activeSlot === 0 && def) speed *= def.moveMul ?? 1;
    if (this.slowed) speed *= 0.58;
    if (shieldActive) speed *= 0.86;
    if (this.sprinting) speed *= 1.42;
    else if (this.walking) speed *= 0.56;
    if (this.crouched) speed *= 0.52;
    if (adsAllowed) speed *= shieldActive ? 0.6 : 0.62;
    if (Math.abs(this.lean) > 0.25) speed *= 0.8;
    if (f < 0) speed *= 0.86;

    const sinY = Math.sin(this.lookYaw), cosY = Math.cos(this.lookYaw);
    let wx = -sinY * f + cosY * s;
    let wz = -cosY * f - sinY * s;
    const wl = Math.hypot(wx, wz);
    if (wl > 0) { wx /= wl; wz /= wl; }
    const accel = this.body.grounded ? 14 : 3.2;
    this.moveVel.x = damp(this.moveVel.x, wx * speed, accel, dt);
    this.moveVel.y = damp(this.moveVel.y, wz * speed, accel, dt);

    // --- lean
    const leanTarget = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    this.lean = damp(this.lean, leanTarget, 9, dt);
    if (Math.abs(this.lean) < 0.002) this.lean = 0;

    // --- jump
    if (jp.has('Space') && this.body.grounded && !this.crouched && this.switchTimer <= 0) {
      this.body.grounded = false; this.body.velY = 6.6;
      this.actions.onJump?.();
    }

    // --- capsule & movement
    this.crouchT = damp(this.crouchT, this.crouched ? 1 : 0, 12, dt);
    this.body.height = lerp(1.78, 1.14, this.crouchT);
    const wasGrounded = this.body.grounded;
    const preVelY = this.body.velY;
    moveCharacter(this.world, this.body, this.moveVel.x * dt, this.moveVel.y * dt, dt, { stepUp: 0.55, gravity: 24 });
    if (!wasGrounded && this.body.grounded) {
      this.landBob = Math.min(0.14, 0.04 + Math.abs(preVelY) * 0.007);
      this.actions.onLand?.(Math.abs(preVelY));
    }
    if (this.boundMode === 'outside') {
      if (this.body.pos.x > -18.25 && this.body.pos.x < 18.25 && this.body.pos.z < 14.35) this.body.pos.z = 14.35;
    } else if (this.boundMode === 'inside') {
      this.body.pos.x = clamp(this.body.pos.x, -17.5, 17.5);
      this.body.pos.z = clamp(this.body.pos.z, -13.5, 13.5);
    }

    // --- footsteps / bob
    const hs = Math.hypot(this.moveVel.x, this.moveVel.y);
    const actualSpeed = this.body.grounded ? hs : 0;
    if (actualSpeed > 0.8) {
      this.stepAccum += actualSpeed * dt;
      const interval = this.sprinting ? 2.25 : this.walking ? 2.9 : this.crouched ? 3.1 : 2.55;
      if (this.stepAccum >= interval) { this.stepAccum = 0; this._footstep(); }
    } else if (actualSpeed < 0.4) {
      this.stepAccum = Math.min(this.stepAccum, 1.2);
    }
    this.bobPhase += actualSpeed * dt * (this.sprinting ? 1.55 : 1.15) * 2.55;
    this.landBob = damp(this.landBob, 0, 9, dt);

    // --- recoil recovery
    if (this.time - this.lastShotTime > 0.1) {
      this.recoilPitch = damp(this.recoilPitch, 0, 6.2, dt);
      this.recoilYaw = damp(this.recoilYaw, 0, 6.2, dt);
    }

    // --- cooldown & trigger
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    // --- camera transform (+ lean collision)
    this._applyCamera(dt);

    // --- viewmodel pose (needs camera world matrices for muzzle)
    this._updateViewmodel(dt, def, shieldActive);
    this.camera.updateMatrixWorld(true);
    this.viewRoot.updateMatrixWorld(true);

    // --- firing
    if (this.triggerHeld && this.switchTimer <= 0 && !this.sprinting) {
      this._tryFire(def, w);
    }
  }

  _applyCamera(dt = 0) {
    const p = this.body.pos;
    const eye = lerp(1.62, 1.05, this.crouchT) - (this.landBob || 0) * 0.6;
    const rightX = Math.cos(this.lookYaw), rightZ = -Math.sin(this.lookYaw);
    const hs = Math.hypot(this.moveVel.x, this.moveVel.y);
    const bobAmp = this.body.grounded ? Math.min(1, hs / 4.7) : 0;
    const adsFactor = 1 - this.adsT * 0.74;
    const crouchFactor = 1 - this.crouchT * 0.35;
    const bobY = Math.sin(this.bobPhase * 2) * 0.021 * bobAmp * adsFactor * crouchFactor + Math.sin(this.viewTime * 1.7) * 0.004;
    const bobX = Math.cos(this.bobPhase) * 0.016 * bobAmp * adsFactor * crouchFactor;

    // Lean collision: step back toward the centre if the head would clip a wall.
    const maxLean = 0.43;
    let factor = 0;
    if (Math.abs(this.lean) > 0.01) {
      for (const f of [1, 0.8, 0.6, 0.4, 0.2, 0]) {
        const ox = rightX * this.lean * maxLean * f, oz = rightZ * this.lean * maxLean * f;
        if (!this._leanBlocked(p.x + ox, p.y, p.z + oz)) { factor = f; break; }
      }
    }
    this.leanApplied = this.lean * factor;
    const ax = rightX * (this.leanApplied * maxLean + bobX);
    const az = rightZ * (this.leanApplied * maxLean + bobX);
    this.camera.position.set(p.x + ax, p.y + eye + bobY, p.z + az);
    this.camera.rotation.set(this.lookPitch + this.recoilPitch, this.lookYaw + this.recoilYaw, -this.leanApplied * 0.115, 'YXZ');

    // FOV: ADS zoom + slight sprint kick.
    const w = this.weapons[this.activeSlot];
    const zoom = w ? w.def.adsZoom : 1;
    const targetFov = (this.baseFov + (this.sprinting ? 4.5 : 0)) / lerp(1, zoom, smooth(this.adsT));
    const nf = dt > 0 ? damp(this.camera.fov, targetFov, 15, dt) : targetFov;
    if (Math.abs(nf - this.camera.fov) > 0.001) {
      this.camera.fov = nf;
      this.camera.updateProjectionMatrix();
    }
  }

  _leanBlocked(px, py, pz) {
    const r = 0.2;
    const top = py + this.body.height + 0.06, lo = py + 0.35;
    const cols = this.world.queryColliders(px - r - 0.4, pz - r - 0.4, px + r + 0.4, pz + r + 0.4);
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (!c.active || !c.blocksMove) continue;
      const a = c.aabb;
      if (a.max.y <= lo || a.min.y >= top) continue;
      if (px + r > a.min.x && px - r < a.max.x && pz + r > a.min.z && pz - r < a.max.z) return true;
    }
    return false;
  }

  _updateViewmodel(dt, def, shieldActive) {
    if (!this.currentVM) return;
    const vm = this.currentVM;
    const adsEase = smooth(this.adsT);
    const hip = vm.hipPos, ads = vm.adsPos;
    let px = lerp(hip[0], ads[0], adsEase) + this.leanApplied * 0.03 * (1 - adsEase);
    let py = lerp(hip[1], ads[1], adsEase);
    let pz = lerp(hip[2], ads[2], adsEase);
    let rx = 0, ry = 0, rz = this.leanApplied * 0.04 * (1 - adsEase * 0.5);

    // Sway from mouse movement.
    const swayK = 1 - adsEase * 0.78;
    const tx = clamp(-this.lookDX * 0.00042, -0.032, 0.032) * swayK;
    const ty = clamp(this.lookDY * 0.00042, -0.028, 0.028) * swayK;
    this.swayX = damp(this.swayX, tx, 10, dt);
    this.swayY = damp(this.swayY, ty, 10, dt);
    px += this.swayX; py += this.swayY; ry += this.swayX * 1.3; rx += this.swayY * 0.9;

    // Walk bob.
    const hs = Math.hypot(this.moveVel.x, this.moveVel.y);
    const bobAmt = (this.body.grounded ? Math.min(1, hs / 4.7) : 0.2) * (1 - adsEase * 0.84) * (this.sprinting ? 1.5 : 1);
    px += Math.cos(this.bobPhase) * 0.011 * bobAmt;
    py += Math.abs(Math.sin(this.bobPhase)) * 0.011 * bobAmt;
    // Idle breathing.
    py += Math.sin(this.viewTime * 1.6) * 0.0032 * (1 - adsEase * 0.6);

    // Recoil kick.
    this.vmKick = damp(this.vmKick, 0, 14, dt);
    pz += this.vmKick * (shieldActive ? 0.018 : 0.042) * (1 - adsEase * 0.35);
    rx += this.vmKick * (shieldActive ? 0.015 : 0.055) * (1 - adsEase * 0.4);

    // Sprint pose (gun pulled low & tilted); shields stay braced.
    if (this.sprinting && !shieldActive) {
      py -= 0.065; px += 0.025; rz += 0.32; rx -= 0.2; ry += 0.1;
    }
    // Weapon switch drop.
    if (this.switchTimer > 0) {
      const sK = Math.sin((this.switchTimer / SWITCH_TIME) * Math.PI);
      py -= sK * 0.34; px += sK * 0.05; rx -= sK * 0.55; rz += sK * 0.18;
    }
    // Reload tilt.
    if (this.reloading && def && !def.noReload) {
      const rt = clamp(1 - this.reloadTimer / this.reloadTotal, 0, 1);
      const rK = Math.sin(Math.min(1, rt * 1.12) * Math.PI);
      py -= rK * 0.15; px += rK * 0.015; rz += rK * 0.38; rx -= rK * 0.22;
    }
    vm.root.position.set(px, py, pz);
    vm.root.rotation.set(rx, ry, rz);
  }
}
