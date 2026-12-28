// ============================================================================
// BLACKSITE PROTOCOL — Procedural audio engine (Web Audio + Three.js Audio)
// ============================================================================
// Zero audio files are required: every sound is synthesised once into an
// AudioBuffer at startup.  Playback uses:
//   • THREE.AudioListener attached to the camera (3D listener follows view)
//   • THREE.PositionalAudio pool for world sounds (gunfire, explosions, steps,
//     gadget beeps) with distance rolloff and HRTF panners
//   • THREE.Audio pool for UI / first-person / non-positional feedback
// All buffers are procedural, so licensing is clean and loading is instant.
// ============================================================================
import * as THREE from 'three';
import { WEAPONS } from '../data/weapons.js';
import { mulberry32 } from './textures.js';

const TAU = Math.PI * 2;

// ------------------------------------------------------------- synth helpers
function attack(ctx, dur, o) {
  const sr = ctx.sampleRate, n = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  const rnd = mulberry32(o.seed || 1);
  let lp = 0, lpSlow = 0, brown = 0, phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const w = rnd() * 2 - 1;
    lp += (w - lp) * o.lp;
    lpSlow += (w - lpSlow) * (o.lpSlow ?? 0.06);
    brown += (w - brown) * 0.05;
    const e = Math.exp(-t * o.decay);
    const eSlow = Math.exp(-t * o.decay * 0.2);
    // Main noise body (low-passed) + airy top + rumbling brown tail.
    let s = lp * o.noiseAmt * (0.72 + 0.28 * eSlow) * e;
    s += (w - lp) * (o.air ?? 0.25) * Math.exp(-t * (o.airDecay ?? 90));
    s += brown * (o.brownAmt ?? 0.35) * eSlow * 0.6;
    // Low thump with falling pitch.
    const f = o.thumpF * (0.55 + 0.45 * Math.exp(-t * (o.thumpDrop ?? 20)));
    phase += (TAU * f) / sr;
    s += Math.sin(phase) * Math.exp(-t * o.thumpDecay) * o.thumpAmt;
    s += Math.sin(phase * 0.5) * Math.exp(-t * o.thumpDecay * 1.2) * o.thumpAmt * 0.25;
    // Initial crack.
    s += w * (o.crack ?? 0.25) * Math.exp(-t * (o.crackDecay ?? 190));
    // Room reflection.
    s += lpSlow * (o.tail ?? 0.15) * eSlow;
    d[i] = Math.tanh(s * (o.drive ?? 1.5)) * (o.gain ?? 0.9);
  }
  // Tiny fade in/out to avoid clicks.
  applyFades(d, sr, 0.001, 0.02);
  return buf;
}

function applyFades(d, sr, fadeIn = 0.002, fadeOut = 0.02) {
  const fi = Math.min(d.length, Math.floor(sr * fadeIn));
  const fo = Math.min(d.length, Math.floor(sr * fadeOut));
  for (let i = 0; i < fi; i++) d[i] *= i / fi;
  for (let i = 0; i < fo; i++) d[d.length - 1 - i] *= i / fo;
}

function addTone(d, sr, start, dur, f0, f1, amp = 0.5, decay = 12, shape = 'sine') {
  const s0 = Math.floor(start * sr), n = Math.floor(dur * sr);
  let phase = 0;
  for (let i = 0; i < n && s0 + i < d.length; i++) {
    const t = i / sr, k = i / n;
    const f = f0 + (f1 - f0) * k;
    phase += (TAU * f) / sr;
    let v;
    if (shape === 'saw') v = 2 * ((phase / TAU) % 1) - 1;
    else if (shape === 'square') v = Math.sin(phase) >= 0 ? 1 : -1;
    else if (shape === 'tri') v = (2 / Math.PI) * Math.asin(Math.sin(phase));
    else v = Math.sin(phase);
    const env = Math.min(1, t / 0.004) * Math.exp(-t * decay);
    d[s0 + i] = Math.tanh(d[s0 + i] + v * env * amp);
  }
}

function addNoiseClick(d, sr, start, dur, amp = 0.4, lp = 0.4, seed = 1, decay = 60) {
  const s0 = Math.floor(start * sr), n = Math.floor(dur * sr);
  const rnd = mulberry32(seed);
  let state = 0;
  for (let i = 0; i < n && s0 + i < d.length; i++) {
    const t = i / sr, w = rnd() * 2 - 1;
    state += (w - state) * lp;
    d[s0 + i] = Math.tanh(d[s0 + i] + state * Math.exp(-t * decay) * amp);
  }
}

function makeBuffer(ctx, dur, fn) {
  const sr = ctx.sampleRate, n = Math.floor(sr * dur);
  const buf = ctx.createBuffer(1, n, sr), d = buf.getChannelData(0);
  fn(d, sr, n);
  applyFades(d, sr, 0.001, 0.015);
  return buf;
}

function synthStep(ctx, surface, seed) {
  const dur = surface === 'carpet' ? 0.13 : 0.18;
  const p = {
    concrete: { low: 0.12, thudF: 95, thudA: 0.45, amp: 0.45, ring: 0, grit: 0.25 },
    tile: { low: 0.2, thudF: 120, thudA: 0.4, amp: 0.5, ring: 0.0, grit: 0.45 },
    metal: { low: 0.34, thudF: 150, thudA: 0.32, amp: 0.5, ring: 0.32, grit: 0.2 },
    asphalt: { low: 0.22, thudF: 105, thudA: 0.38, amp: 0.42, ring: 0, grit: 0.55 },
    carpet: { low: 0.08, thudF: 80, thudA: 0.45, amp: 0.35, ring: 0, grit: 0.06 },
  }[surface] || {};
  const rnd = mulberry32(seed * 31 + 7);
  const rnd2 = mulberry32(seed * 53 + 3);
  return makeBuffer(ctx, dur, (d, sr, n) => {
    let lp = 0, hp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, w = rnd() * 2 - 1, w2 = rnd2() * 2 - 1;
      lp += (w - lp) * (p.low + p.grit * 0.35);
      hp += (w2 - lp) * 0.45;
      let s = lp * Math.exp(-t * 46) * p.amp;
      s += Math.sin(TAU * p.thudF * t + Math.sin(t * 70) * 0.2) * Math.exp(-t * 34) * p.thudA;
      s += (w2 - lp) * Math.exp(-t * 75) * p.grit * 0.5;
      if (p.ring > 0) s += Math.sin(TAU * (410 + rnd() * 40) * t) * Math.exp(-t * 24) * p.ring;
      d[i] = Math.tanh(s * 1.25);
    }
  });
}

function synthReload(ctx, weapon) {
  const dur = weapon.reload;
  const rnd = mulberry32(17 + dur * 13);
  const heavy = weapon.category === 'LMG';
  const shotgun = weapon.category === 'Shotgun';
  const pistol = weapon.category === 'Pistol';
  return makeBuffer(ctx, dur + 0.1, (d, sr, n) => {
    const click = (t, amp, lp, tone, td = 0.05) => {
      addNoiseClick(d, sr, t, 0.05, amp, lp, Math.floor(rnd() * 1000), 70);
      if (tone) addTone(d, sr, t, 0.07, tone, tone * 0.82, amp * 0.35, 45, 'tri');
    };
    if (shotgun) {
      for (let i = 0; i < 4; i++) click(0.22 + i * 0.42, 0.32, 0.35, 220 + i * 25, 0.04);
      addNoiseClick(d, sr, dur - 0.42, 0.12, 0.4, 0.25, 99, 22);
      addNoiseClick(d, sr, dur - 0.2, 0.1, 0.42, 0.3, 101, 24);
      addTone(d, sr, dur - 0.42, 0.14, 140, 90, 0.18, 28, 'tri');
    } else if (heavy) {
      click(0.28, 0.45, 0.25, 130);
      click(dur * 0.5, 0.5, 0.25, 110);
      addNoiseClick(d, sr, dur * 0.7, 0.22, 0.45, 0.2, 51, 24);
      for (let i = 0; i < 5; i++) click(dur - 1.0 + i * 0.11, 0.28, 0.35, 190 + i * 20, 0.04);
      addNoiseClick(d, sr, dur - 0.3, 0.18, 0.42, 0.25, 77, 22);
    } else if (pistol) {
      click(0.12, 0.35, 0.4, 280, 0.03);
      click(dur * 0.55, 0.42, 0.35, 200, 0.04);
      click(dur - 0.28, 0.4, 0.3, 330, 0.05);
      addNoiseClick(d, sr, dur - 0.12, 0.08, 0.32, 0.4, 33, 32);
    } else {
      click(weapon.category === 'DMR' ? 0.26 : 0.2, 0.4, 0.4, 250, 0.035);
      click(dur * 0.56, 0.45, 0.32, 190, 0.04);
      addNoiseClick(d, sr, dur - 0.55, 0.1, 0.36, 0.3, 41, 26);
      click(dur - 0.3, 0.4, 0.35, 320, 0.05);
      click(dur - 0.14, 0.34, 0.4, 280, 0.03);
    }
  });
}

function synthAmbient(ctx) {
  const dur = 6;
  const rnd = mulberry32(31337);
  return makeBuffer(ctx, dur, (d, sr, n) => {
    let lp = 0, lp2 = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, w = rnd() * 2 - 1;
      lp += (w - lp) * 0.012;
      lp2 += (lp - lp2) * 0.02;
      const hum = Math.sin(TAU * 60 * t) * 0.035 + Math.sin(TAU * 120 * t) * 0.018 + Math.sin(TAU * 89 * t) * 0.012;
      const swell = 0.75 + 0.25 * Math.sin(TAU * t / dur);
      d[i] = (lp2 * 4.2 + hum) * swell * 0.75;
    }
    // Crossfade end → start to make the loop seamless.
    const xf = Math.floor(sr * 0.5);
    for (let i = 0; i < xf; i++) {
      const k = i / xf;
      d[i] = d[i] * k + d[n - xf + i] * (1 - k);
    }
  });
}

// ============================================================================
export class AudioEngine {
  constructor(camera, scene) {
    this.listener = new THREE.AudioListener();
    camera.add(this.listener);
    this.ctx = this.listener.context;
    this.scene = scene;
    this.master = 0.8;
    this.sfx = 0.85;
    this.gain = this.master * this.sfx;
    this.buffers = null;
    this.ready = false;
    this._ambient = null;
    this._uiCursor = 0;
    this._posCursor = 0;

    // Non-positional pool.
    this.uiPool = [];
    for (let i = 0; i < 10; i++) {
      const a = new THREE.Audio(this.listener);
      this.uiPool.push(a);
    }
    // Positional pool (each source gets its own holder in the scene).
    this.posPool = [];
    for (let i = 0; i < 20; i++) {
      const src = new THREE.PositionalAudio(this.listener);
      src.setRefDistance(5); src.setRolloffFactor(1.1); src.setDistanceModel('inverse');
      const holder = new THREE.Object3D();
      holder.add(src);
      scene.add(holder);
      this.posPool.push({ holder, src });
    }
    // Defer synthesis until the context is unlocked (keeps startup instant).
    this._pendingStart = false;
  }

  unlock() {
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    this._ensureBuffers();
    if (this._pendingStart && !this._ambient) this.startAmbient();
  }

  /** Build all synthesized buffers once; never let an audio failure break gameplay. */
  _ensureBuffers() {
    if (this.buffers) return true;
    try { this._buildBuffers(); } catch (err) {
      console.warn('[audio] synthesis failed — running silent', err);
      if (!this.buffers) this.buffers = {};
    }
    return !!this.buffers;
  }

  setVolumes(master, sfx) {
    this.master = master; this.sfx = sfx;
    this.gain = master * sfx;
    if (this._ambient) this._ambient.setVolume(0.3 * this.gain);
  }

  // -------------------------------------------------------------- synthesis
  _buildBuffers() {
    const ctx = this.ctx;
    const B = {};

    B.shot_ar = attack(ctx, 0.36, { seed: 11, lp: 0.42, noiseAmt: 1.0, air: 0.42, brownAmt: 0.35, thumpF: 96, thumpDecay: 25, thumpAmt: 0.95, crack: 0.45, crackDecay: 160, tail: 0.17, decay: 20, drive: 1.6 });
    B.shot_ar2 = attack(ctx, 0.4, { seed: 12, lp: 0.36, noiseAmt: 1.0, air: 0.36, brownAmt: 0.42, thumpF: 82, thumpDecay: 21, thumpAmt: 1.05, crack: 0.42, crackDecay: 140, tail: 0.2, decay: 17, drive: 1.7 });
    B.shot_smg = attack(ctx, 0.24, { seed: 13, lp: 0.5, noiseAmt: 0.9, air: 0.5, brownAmt: 0.22, thumpF: 128, thumpDecay: 34, thumpAmt: 0.7, crack: 0.5, crackDecay: 210, tail: 0.1, decay: 27, drive: 1.5 });
    B.shot_smg2 = attack(ctx, 0.26, { seed: 14, lp: 0.44, noiseAmt: 0.95, air: 0.4, brownAmt: 0.26, thumpF: 112, thumpDecay: 30, thumpAmt: 0.8, crack: 0.45, crackDecay: 190, tail: 0.11, decay: 24, drive: 1.55 });
    B.shot_shotgun = attack(ctx, 0.62, { seed: 15, lp: 0.26, noiseAmt: 1.05, air: 0.32, brownAmt: 0.6, thumpF: 64, thumpDecay: 12, thumpAmt: 1.25, crack: 0.5, crackDecay: 110, tail: 0.24, decay: 10, drive: 1.9 });
    B.shot_dmr = attack(ctx, 0.55, { seed: 16, lp: 0.34, noiseAmt: 1.0, air: 0.55, brownAmt: 0.45, thumpF: 78, thumpDecay: 15, thumpAmt: 1.2, crack: 0.7, crackDecay: 230, tail: 0.24, decay: 12, drive: 1.85 });
    B.shot_lmg = attack(ctx, 0.46, { seed: 17, lp: 0.34, noiseAmt: 1.05, air: 0.36, brownAmt: 0.48, thumpF: 74, thumpDecay: 18, thumpAmt: 1.1, crack: 0.42, crackDecay: 150, tail: 0.2, decay: 15, drive: 1.7 });
    B.shot_pistol = attack(ctx, 0.24, { seed: 18, lp: 0.46, noiseAmt: 0.9, air: 0.45, brownAmt: 0.25, thumpF: 124, thumpDecay: 30, thumpAmt: 0.72, crack: 0.46, crackDecay: 200, tail: 0.12, decay: 26, drive: 1.55 });
    B.shot_pistol_s = attack(ctx, 0.11, { seed: 19, lp: 0.3, noiseAmt: 0.65, air: 0.2, brownAmt: 0.1, thumpF: 160, thumpDecay: 55, thumpAmt: 0.34, crack: 0.22, crackDecay: 260, tail: 0.03, decay: 52, drive: 1.25, gain: 0.75 });
    B.explosion = makeBuffer(ctx, 1.6, (d, sr, n) => {
      const rnd = mulberry32(901);
      let lp = 0, lp2 = 0, phase = 0, brown = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, w = rnd() * 2 - 1;
        lp += (w - lp) * 0.09; lp2 += (lp - lp2) * 0.025; brown += (w - brown) * 0.02;
        const f = 78 * (0.45 + 0.55 * Math.exp(-t * 5));
        phase += (TAU * f) / sr;
        let s = lp2 * Math.exp(-t * 4.5) * 5.0 + brown * Math.exp(-t * 2.2) * 3.0;
        s += Math.sin(phase) * Math.exp(-t * 6.5) * 1.1 + w * Math.exp(-t * 65) * 0.75;
        s += lp * Math.exp(-t * 11) * (0.5 + 0.5 * Math.sin(t * 160 + Math.sin(t * 500))) * 0.9;
        d[i] = Math.tanh(s * 1.5) * 0.95;
      }
    });
    B.breach = makeBuffer(ctx, 1.25, (d, sr, n) => {
      const rnd = mulberry32(902);
      let lp = 0, lp2 = 0, phase = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, w = rnd() * 2 - 1;
        lp += (w - lp) * 0.13; lp2 += (lp - lp2) * 0.03;
        phase += (TAU * 86 * (0.5 + 0.5 * Math.exp(-t * 8))) / sr;
        let s = lp * Math.exp(-t * 9) * 2.1 + lp2 * Math.exp(-t * 3.6) * 3.4 + Math.sin(phase) * Math.exp(-t * 9) * 0.85 + w * Math.exp(-t * 80) * 0.55;
        // Debris crackle after the blast.
        if (t > 0.12) s += (rnd() * 2 - 1) * Math.exp(-(t - 0.12) * 4.5) * 0.32 * (rnd() > 0.72 ? 1 : 0.15);
        d[i] = Math.tanh(s * 1.45) * 0.95;
      }
    });
    B.flashbang = makeBuffer(ctx, 1.3, (d, sr, n) => {
      const rnd = mulberry32(903);
      let phase = 0, phase2 = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, w = rnd() * 2 - 1;
        phase += (TAU * (2900 * Math.exp(-t * 3.2) + 480)) / sr;
        phase2 += (TAU * 62) / sr;
        let s = w * Math.exp(-t * 55) * 1.15 + Math.sin(phase) * Math.exp(-t * 4.5) * 0.42 + Math.sin(phase2) * Math.exp(-t * 12) * 0.95;
        d[i] = Math.tanh(s * 1.4) * 0.9;
      }
    });
    B.flash_ring = makeBuffer(ctx, 2.6, (d, sr, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const env = Math.min(1, t / 0.03) * Math.exp(-t * 1.35);
        d[i] = (Math.sin(TAU * 3650 * t) * 0.22 + Math.sin(TAU * 3720 * t) * 0.14 + Math.sin(TAU * 7300 * t) * 0.05) * env;
      }
    });
    B.smoke_hiss = makeBuffer(ctx, 1.15, (d, sr, n) => {
      const rnd = mulberry32(904); let lp = 0, hp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, w = rnd() * 2 - 1;
        lp += (w - lp) * 0.45; hp += (w - hp) * 0.02;
        const env = Math.min(1, t / 0.04) * Math.exp(-t * 2.4) * (0.75 + 0.25 * Math.sin(t * 35));
        d[i] = (w - lp) * 0.28 * env + hp * 0.14 * env;
      }
    });
    B.zap = makeBuffer(ctx, 0.32, (d, sr, n) => {
      const rnd = mulberry32(905); let lp = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr, w = rnd() * 2 - 1;
        lp += (w - lp) * 0.55;
        const env = Math.exp(-t * 11) * (0.5 + 0.5 * Math.sign(Math.sin(TAU * 57 * t)));
        d[i] = Math.tanh((lp * 0.85 + Math.sin(TAU * 190 * t) * 0.22 + Math.sin(TAU * 1240 * t) * 0.18) * env * 1.5) * 0.75;
      }
    });
    B.beep = makeBuffer(ctx, 0.18, (d, sr) => { addTone(d, sr, 0, 0.16, 1320, 1320, 0.6, 16, 'square'); addTone(d, sr, 0, 0.16, 2640, 2640, 0.18, 24, 'sine'); });
    B.hardline = makeBuffer(ctx, 0.11, (d, sr) => { addTone(d, sr, 0, 0.09, 1760, 1760, 0.55, 22, 'square'); });
    B.gadget = makeBuffer(ctx, 0.28, (d, sr) => {
      addNoiseClick(d, sr, 0, 0.04, 0.5, 0.35, 201, 80);
      addTone(d, sr, 0.04, 0.2, 520, 840, 0.35, 16, 'tri');
      addNoiseClick(d, sr, 0.14, 0.035, 0.32, 0.4, 202, 90);
    });
    B.plant = makeBuffer(ctx, 0.8, (d, sr) => {
      addTone(d, sr, 0, 0.5, 420, 880, 0.35, 6, 'tri');
      addTone(d, sr, 0.1, 0.6, 620, 1240, 0.25, 6, 'sine');
      addNoiseClick(d, sr, 0, 0.08, 0.35, 0.3, 301, 30);
    });
    B.defuse = makeBuffer(ctx, 0.32, (d, sr) => { addTone(d, sr, 0, 0.14, 880, 660, 0.5, 22, 'sine'); addTone(d, sr, 0.14, 0.16, 660, 440, 0.42, 18, 'sine'); });
    B.heal = makeBuffer(ctx, 0.55, (d, sr) => { addTone(d, sr, 0, 0.5, 420, 1180, 0.45, 6, 'sine'); addTone(d, sr, 0.08, 0.4, 840, 1760, 0.2, 8, 'tri'); });
    B.drone_mark = makeBuffer(ctx, 0.22, (d, sr) => { addTone(d, sr, 0, 0.2, 980, 1320, 0.4, 14, 'sine'); });
    B.hit = makeBuffer(ctx, 0.07, (d, sr) => { addTone(d, sr, 0, 0.045, 1680, 1520, 0.7, 70, 'square'); addNoiseClick(d, sr, 0, 0.025, 0.35, 0.6, 401, 130); });
    B.headshot = makeBuffer(ctx, 0.1, (d, sr) => { addTone(d, sr, 0, 0.06, 2350, 2150, 0.72, 60, 'square'); addTone(d, sr, 0.03, 0.07, 3200, 3000, 0.42, 55, 'sine'); });
    B.kill = makeBuffer(ctx, 0.22, (d, sr) => { addTone(d, sr, 0, 0.08, 1480, 1420, 0.65, 45, 'square'); addTone(d, sr, 0.075, 0.13, 2220, 2140, 0.6, 38, 'square'); });
    B.dryfire = makeBuffer(ctx, 0.06, (d, sr) => { addNoiseClick(d, sr, 0, 0.035, 0.45, 0.5, 501, 110); addTone(d, sr, 0, 0.03, 720, 640, 0.25, 80, 'square'); });
    B.empty = makeBuffer(ctx, 0.1, (d, sr) => { addNoiseClick(d, sr, 0, 0.04, 0.35, 0.4, 502, 90); });
    B.ui_click = makeBuffer(ctx, 0.07, (d, sr) => { addTone(d, sr, 0, 0.05, 880, 780, 0.55, 55, 'tri'); addNoiseClick(d, sr, 0, 0.02, 0.22, 0.5, 601, 120); });
    B.ui_hover = makeBuffer(ctx, 0.05, (d, sr) => { addTone(d, sr, 0, 0.035, 620, 660, 0.28, 70, 'sine'); });
    B.ui_back = makeBuffer(ctx, 0.09, (d, sr) => { addTone(d, sr, 0, 0.07, 560, 360, 0.45, 45, 'tri'); });
    B.ui_deploy = makeBuffer(ctx, 1.1, (d, sr) => {
      addTone(d, sr, 0, 0.35, 220, 440, 0.34, 5, 'saw');
      addTone(d, sr, 0.18, 0.5, 440, 880, 0.3, 4, 'tri');
      addNoiseClick(d, sr, 0.35, 0.3, 0.25, 0.25, 602, 12);
      addTone(d, sr, 0.72, 0.3, 660, 660, 0.4, 9, 'sine');
      addTone(d, sr, 0.72, 0.3, 990, 990, 0.22, 9, 'sine');
    });
    B.round_start = makeBuffer(ctx, 1.4, (d, sr) => {
      addTone(d, sr, 0, 0.36, 196, 196, 0.38, 4, 'saw');
      addTone(d, sr, 0.3, 0.36, 294, 294, 0.36, 4, 'saw');
      addTone(d, sr, 0.6, 0.7, 392, 392, 0.42, 3.4, 'tri');
      addTone(d, sr, 0.6, 0.7, 587, 587, 0.25, 4, 'sine');
      addNoiseClick(d, sr, 0.6, 0.4, 0.18, 0.2, 701, 8);
    });
    B.round_win = makeBuffer(ctx, 1.5, (d, sr) => {
      [392, 523, 659, 784].forEach((f, i) => addTone(d, sr, i * 0.14, 0.62, f, f, 0.34, 4.2, 'tri'));
    });
    B.round_lose = makeBuffer(ctx, 1.6, (d, sr) => {
      [330, 294, 247, 196].forEach((f, i) => addTone(d, sr, i * 0.17, 0.62, f, f, 0.34, 4.2, 'saw'));
    });
    B.claymore_click = makeBuffer(ctx, 0.1, (d, sr) => { addNoiseClick(d, sr, 0, 0.03, 0.4, 0.4, 801, 100); addTone(d, sr, 0.035, 0.05, 1400, 1500, 0.35, 50, 'square'); });
    B.camera_ping = makeBuffer(ctx, 0.45, (d, sr) => { addTone(d, sr, 0, 0.4, 1560, 1480, 0.35, 9, 'sine'); addTone(d, sr, 0.04, 0.36, 2340, 2260, 0.16, 10, 'sine'); });
    B.shield = makeBuffer(ctx, 0.3, (d, sr) => { addNoiseClick(d, sr, 0, 0.12, 0.5, 0.12, 802, 26); addTone(d, sr, 0, 0.26, 84, 58, 0.7, 16, 'tri'); addTone(d, sr, 0.04, 0.18, 560, 480, 0.18, 24, 'square'); });
    B.stim = makeBuffer(ctx, 0.28, (d, sr) => { addNoiseClick(d, sr, 0, 0.04, 0.4, 0.45, 803, 90); addTone(d, sr, 0.03, 0.22, 720, 1240, 0.32, 14, 'sine'); });

    // Weapon reloads, one buffer per weapon id.
    for (const w of Object.values(WEAPONS)) {
      if (w.reload > 0) B['reload_' + w.id] = synthReload(ctx, w);
    }
    // Footstep variants (4 per surface).
    for (const surf of ['concrete', 'tile', 'metal', 'asphalt', 'carpet']) {
      for (let v = 0; v < 4; v++) B[`step_${surf}_${v}`] = synthStep(ctx, surf, v + 1);
    }
    B.ambient = synthAmbient(ctx);
    this.buffers = B;
    this.ready = true;
  }

  // ---------------------------------------------------------------- playback
  play(name, { volume = 1, rate = 1 } = {}) {
    this._ensureBuffers();
    const buf = this.buffers[name];
    if (!buf) return;
    const a = this.uiPool[this._uiCursor];
    this._uiCursor = (this._uiCursor + 1) % this.uiPool.length;
    try {
      if (a.isPlaying) a.stop();
      a.setBuffer(buf); a.setVolume(Math.min(1, volume * this.gain)); a.setPlaybackRate(rate); a.play();
    } catch { /* AudioContext not unlocked yet */ }
  }

  playAt(name, pos, { volume = 1, rate = 1, refDistance = 5, maxDistance = 55, rolloff = 1.2 } = {}) {
    this._ensureBuffers();
    const buf = this.buffers[name];
    if (!buf) return;
    // Prefer a free voice; otherwise steal in round-robin order.
    let slot = null;
    for (let i = 0; i < this.posPool.length; i++) {
      const p = this.posPool[this._posCursor];
      this._posCursor = (this._posCursor + 1) % this.posPool.length;
      if (!p.src.isPlaying) { slot = p; break; }
      if (!slot) slot = p;
    }
    if (!slot) return;
    try {
      if (slot.src.isPlaying) slot.src.stop();
      slot.holder.position.set(pos.x, pos.y, pos.z);
      slot.src.setBuffer(buf);
      slot.src.setVolume(Math.min(1, volume * this.gain));
      slot.src.setPlaybackRate(rate);
      slot.src.setRefDistance(refDistance);
      slot.src.setMaxDistance(maxDistance);
      slot.src.setRolloffFactor(rolloff);
      slot.src.play();
    } catch { /* AudioContext not unlocked yet */ }
  }

  // --------------------------------------------------------------- shortcuts
  gunshot(weaponId, { positional = false, pos = null, suppressed = false, volume = 1 } = {}) {
    const w = WEAPONS[weaponId];
    if (!w) return;
    const name = suppressed || w.suppressed ? 'shot_pistol_s' : 'shot_' + w.sfx;
    const vol = (w.category === 'Shotgun' ? 1.0 : w.category === 'Pistol' ? 0.72 : w.category === 'DMR' ? 0.95 : 0.82) * volume;
    if (positional && pos) {
      this.playAt(name, pos, { volume: vol, refDistance: w.noise > 30 ? 7 : 4, maxDistance: 78, rolloff: 1.05, rate: 0.96 + Math.random() * 0.08 });
    } else {
      this.play(name, { volume: vol, rate: 0.97 + Math.random() * 0.06 });
    }
  }

  footstep(surface, variant = 0, { volume = 0.5, rate = 1, positional = false, pos = null } = {}) {
    const name = `step_${surface}_${variant & 3}`;
    if (positional && pos) this.playAt(name, pos, { volume, rate, refDistance: 2.2, maxDistance: 20, rolloff: 1.5 });
    else this.play(name, { volume, rate });
  }

  reload(weaponId) {
    const name = `reload_${weaponId}`;
    if (this.buffers && this.buffers[name]) this.play(name, { volume: 0.8 });
    else if (this.buffers) {
      // Fallback: start a generic reload click.
      this.play('gadget', { volume: 0.6 });
    }
  }

  startAmbient() {
    this._pendingStart = true;
    if (!this._ensureBuffers()) return;
    if (!this._ambient) {
      const a = new THREE.Audio(this.listener);
      a.setBuffer(this.buffers.ambient); a.setLoop(true); a.setVolume(0.3 * this.gain);
      this._ambient = a;
    }
    if (this.ctx.state !== 'running') return;
    try { if (!this._ambient.isPlaying) this._ambient.play(); } catch { /* ignore */ }
  }

  stopAmbient() {
    this._pendingStart = false;
    try { if (this._ambient && this._ambient.isPlaying) this._ambient.stop(); } catch { /* ignore */ }
  }
}
