// ============================================================================
// BLACKSITE PROTOCOL — Visual effects (particles, debris, tracers, flashes)
// ============================================================================
// Pooled systems keep frame time stable: 1 spark Points system, 1 smoke Points
// system, debris chunk meshes, tracer line segments, impact decals, muzzle
// flash sprites, pooled PointLights for muzzle/explosion flashes, and shock
// rings.  Everything is emitted through small methods on the Effects class.
// ============================================================================
import * as THREE from 'three';
import { makeFlareTexture, mulberry32 } from './textures.js';

const rnd = mulberry32(777);

// -------------------------------------------------------------- particles
class ParticlePool {
  constructor(scene, capacity, additive = true) {
    this.capacity = capacity;
    this.parts = [];
    for (let i = 0; i < capacity; i++) {
      this.parts.push({
        active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, s0: 0.1, s1: 0.0, r0: 1, g0: 1, b0: 1, r1: 1, g1: 1, b1: 1,
        a0: 1, gravity: 0, drag: 0, fadeIn: 0.05, fadePow: 1,
      });
    }
    this.cursor = 0;
    this.positions = new Float32Array(capacity * 3);
    this.colors = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.alphas = new Float32Array(capacity);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.material = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: /* glsl */`
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        varying vec3 vColor; varying float vAlpha;
        uniform float uScale;
        void main() {
          vColor = aColor; vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / max(0.15, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vColor; varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.04, d);
          if (a * vAlpha < 0.003) discard;
          gl_FragColor = vec4(vColor, a * vAlpha);
        }
      `,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 12 : 11;
    this.geometry = geo;
    scene.add(this.points);
  }

  spawn(cfg) {
    // Find a free slot near the cursor (ring allocation).
    let p = null;
    for (let i = 0; i < this.capacity; i++) {
      const idx = (this.cursor + i) % this.capacity;
      if (!this.parts[idx].active) { p = this.parts[idx]; this.cursor = (idx + 1) % this.capacity; break; }
    }
    if (!p) { p = this.parts[this.cursor]; this.cursor = (this.cursor + 1) % this.capacity; }
    p.active = true;
    Object.assign(p, cfg);
    p.maxLife = cfg.life;
    return p;
  }

  update(dt) {
    const pos = this.positions, col = this.colors, sizes = this.sizes, alphas = this.alphas;
    for (let i = 0; i < this.capacity; i++) {
      const p = this.parts[i];
      const i3 = i * 3;
      if (!p.active) { alphas[i] = 0; continue; }
      p.life -= dt;
      if (p.life <= 0) { p.active = false; alphas[i] = 0; continue; }
      p.vy -= p.gravity * dt;
      const dragK = Math.max(0, 1 - p.drag * dt);
      p.vx *= dragK; p.vy *= dragK; p.vz *= dragK;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      pos[i3] = p.x; pos[i3 + 1] = p.y; pos[i3 + 2] = p.z;
      col[i3] = p.r0 + (p.r1 - p.r0) * t;
      col[i3 + 1] = p.g0 + (p.g1 - p.g0) * t;
      col[i3 + 2] = p.b0 + (p.b1 - p.b0) * t;
      sizes[i] = p.s0 + (p.s1 - p.s0) * t;
      let a = p.a0;
      if (p.fadeIn > 0 && t < p.fadeIn) a *= t / p.fadeIn;
      a *= Math.pow(1 - t, p.fadePow);
      alphas[i] = a;
    }
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aSize.needsUpdate = true;
    this.geometry.attributes.aAlpha.needsUpdate = true;
  }
}

// -------------------------------------------------------------- hole texture
function makeHoleTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(4,4,5,1)');
  g.addColorStop(0.32, 'rgba(6,6,7,0.95)');
  g.addColorStop(0.5, 'rgba(22,20,18,0.55)');
  g.addColorStop(0.7, 'rgba(15,14,13,0.18)');
  g.addColorStop(1, 'rgba(10,10,10,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
  // Radial cracks.
  ctx.strokeStyle = 'rgba(0,0,0,0.55)'; ctx.lineWidth = 1.4;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    ctx.beginPath(); ctx.moveTo(32 + Math.cos(a) * 6, 32 + Math.sin(a) * 6);
    ctx.lineTo(32 + Math.cos(a + 0.2) * 20, 32 + Math.sin(a + 0.2) * 20); ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Effects {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.sparksPool = new ParticlePool(scene, 1000, true);
    this.smokePool = new ParticlePool(scene, 420, false);

    // ---- debris chunks
    this.debris = [];
    this.debrisGeo = new THREE.BoxGeometry(1, 1, 1);
    const mats = world.mats;
    this.debrisMats = {
      soft: mats.drywall, hard: mats.concrete, hardExt: mats.concreteExt, wood: mats.barricadeWood,
      glass: mats.glass, metal: mats.steelDark, concrete: mats.barrier,
    };
    for (let i = 0; i < 84; i++) {
      const m = new THREE.Mesh(this.debrisGeo, this.debrisMats.soft);
      m.visible = false; m.castShadow = false; m.receiveShadow = true;
      m.matrixAutoUpdate = true;
      scene.add(m);
      this.debris.push({ mesh: m, active: false, vx: 0, vy: 0, vz: 0, ax: 0, ay: 0, az: 0, life: 0, floorY: 0, size: 0.14 });
    }
    this.debrisCursor = 0;

    // ---- tracers (line segments, additive)
    this.tracers = [];
    for (let i = 0; i < 28; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
      const mat = new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const line = new THREE.Line(geo, mat);
      line.visible = false; line.frustumCulled = false; line.renderOrder = 15;
      scene.add(line);
      this.tracers.push({ line, life: 0, maxLife: 0.08 });
    }
    this.tracerCursor = 0;

    // ---- decals
    const holeTex = makeHoleTexture();
    this.decalMat = new THREE.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, toneMapped: true });
    this.decals = [];
    const decalGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 44; i++) {
      const d = new THREE.Mesh(decalGeo, this.decalMat);
      d.visible = false; d.renderOrder = 4;
      scene.add(d);
      this.decals.push(d);
    }
    this.decalCursor = 0;

    // ---- flash sprites (muzzle / explosion / flashbang)
    this.flareTex = makeFlareTexture();
    this.flashes = [];
    for (let i = 0; i < 10; i++) {
      const mat = new THREE.SpriteMaterial({ map: this.flareTex, color: 0xffc070, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, opacity: 0, toneMapped: false });
      const s = new THREE.Sprite(mat);
      s.visible = false; s.renderOrder = 20;
      scene.add(s);
      this.flashes.push({ sprite: s, life: 0, maxLife: 0.06, scale0: 0.4, scale1: 0.6 });
    }
    this.flashCursor = 0;

    // ---- pooled dynamic flash lights
    this.flashLights = [new THREE.PointLight(0xffb060, 0, 10, 2), new THREE.PointLight(0xffb060, 0, 14, 2)];
    this.flashLights.forEach((l) => scene.add(l));
    this.flashLightCursor = 0;

    // ---- shock rings
    this.rings = [];
    const ringGeo = new THREE.TorusGeometry(1, 0.028, 8, 48);
    ringGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x66d8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      const m = new THREE.Mesh(ringGeo, mat);
      m.visible = false; scene.add(m);
      this.rings.push({ mesh: m, life: 0, maxLife: 0.5, r0: 0.3, r1: 2.0 });
    }
    this.ringCursor = 0;
  }

  _color(c) {
    if (Array.isArray(c)) return c;
    const col = new THREE.Color(c);
    return [col.r, col.g, col.b];
  }

  // -------------------------------------------------------------- emitters
  sparks(pos, normal = null, count = 8, opts = {}) {
    const color = this._color(opts.color ?? 0xffb45c);
    const speed = opts.speed ?? 4.5;
    const spread = opts.spread ?? 0.9;
    for (let i = 0; i < count; i++) {
      const nx = normal ? normal.x : 0, ny = normal ? normal.y : 1, nz = normal ? normal.z : 0;
      let vx = (rnd() - 0.5) * 2 * spread + nx * 0.8;
      let vy = (rnd() - 0.5) * 2 * spread + ny * 0.8 + 0.35;
      let vz = (rnd() - 0.5) * 2 * spread + nz * 0.8;
      const len = Math.hypot(vx, vy, vz) || 1;
      const sp = speed * (0.35 + rnd() * 0.9);
      this.sparksPool.spawn({
        x: pos.x + (rnd() - 0.5) * 0.06, y: pos.y + (rnd() - 0.5) * 0.06, z: pos.z + (rnd() - 0.5) * 0.06,
        vx: nx * 0.9 + (vx / len) * sp, vy: ny * 0.9 + (vy / len) * sp, vz: nz * 0.9 + (vz / len) * sp,
        life: (opts.life ?? 0.38) * (0.5 + rnd() * 0.9),
        s0: opts.size ?? 0.11, s1: 0.015,
        r0: color[0] * 2.2, g0: color[1] * 2.2, b0: color[2] * 2.2,
        r1: color[0] * 0.5, g1: color[1] * 0.25, b1: color[2] * 0.1,
        a0: 1, gravity: opts.gravity ?? 9, drag: 1.2, fadeIn: 0.02, fadePow: 1.2,
      });
    }
  }

  dust(pos, normal = null, count = 6, opts = {}) {
    const color = this._color(opts.color ?? 0x9a968c);
    const speed = opts.speed ?? 1.2;
    for (let i = 0; i < count; i++) {
      const nx = normal ? normal.x : 0, ny = normal ? normal.y : 0.3, nz = normal ? normal.z : 0;
      this.smokePool.spawn({
        x: pos.x + (rnd() - 0.5) * 0.18, y: pos.y + (rnd() - 0.5) * 0.18, z: pos.z + (rnd() - 0.5) * 0.18,
        vx: ((rnd() - 0.5) * 0.9 + nx * 0.6) * speed, vy: (rnd() * 0.7 + ny * 0.6 + 0.15) * speed, vz: ((rnd() - 0.5) * 0.9 + nz * 0.6) * speed,
        life: (opts.life ?? 1.1) * (0.6 + rnd() * 0.8),
        s0: (opts.size ?? 0.45) * 0.6, s1: (opts.size ?? 0.45) * 2.2,
        r0: color[0], g0: color[1], b0: color[2], r1: color[0] * 0.85, g1: color[1] * 0.85, b1: color[2] * 0.85,
        a0: opts.alpha ?? 0.42, gravity: -0.2, drag: 1.8, fadeIn: 0.12, fadePow: 1.4,
      });
    }
  }

  smokeBurst(pos, radius = 3, count = 16, color = 0xcfd6dd) {
    const c = this._color(color);
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * radius;
      this.smokePool.spawn({
        x: pos.x + Math.cos(a) * r, y: pos.y + 0.2 + rnd() * radius * 0.8, z: pos.z + Math.sin(a) * r,
        vx: Math.cos(a) * 0.7, vy: 0.25 + rnd() * 0.5, vz: Math.sin(a) * 0.7,
        life: 1.3 + rnd() * 1.6, s0: radius * 0.6, s1: radius * 1.25,
        r0: c[0], g0: c[1], b0: c[2], r1: c[0] * 0.8, g1: c[1] * 0.8, b1: c[2] * 0.8,
        a0: 0.42, gravity: -0.15, drag: 1.2, fadeIn: 0.15, fadePow: 1.5,
      });
    }
  }

  // ---------------------------------------------------------------- impacts
  impact(point, normal, kind = 'hard') {
    const n = { x: normal.x, y: normal.y, z: normal.z };
    switch (kind) {
      case 'soft':
        this.dust(point, n, 5, { color: 0xcdbfa4, speed: 1.3, size: 0.42 });
        this.sparks(point, n, 2, { color: 0xffd28a, speed: 2.2, life: 0.2, size: 0.06 });
        break;
      case 'glass':
        this.sparks(point, n, 10, { color: 0xbfe9ff, speed: 3.6, life: 0.3, size: 0.08 });
        this.dust(point, n, 2, { color: 0xbfd8ea, speed: 0.8, size: 0.3, alpha: 0.25 });
        break;
      case 'metal':
        this.sparks(point, n, 8, { color: 0xffd27a, speed: 4.8, life: 0.3, size: 0.085 });
        break;
      case 'agent':
        this.sparks(point, n, 6, { color: 0xff5a48, speed: 3.0, life: 0.3, size: 0.085 });
        this.dust(point, n, 2, { color: 0x8a3a32, speed: 0.8, size: 0.28, alpha: 0.35, life: 0.5 });
        break;
      case 'shield':
        this.sparks(point, n, 9, { color: 0x8fd8ff, speed: 4.2, life: 0.28, size: 0.08 });
        break;
      case 'wood':
        this.dust(point, n, 4, { color: 0x9b7a52, speed: 1.2, size: 0.35 });
        this.sparks(point, n, 2, { color: 0xffc27a, speed: 2.0, life: 0.2, size: 0.06 });
        break;
      default:
        this.dust(point, n, 4, { color: 0x9b9b96, speed: 1.2, size: 0.35, alpha: 0.32 });
        this.sparks(point, n, 5, { color: 0xffc46e, speed: 4.0, life: 0.26, size: 0.075 });
    }
    this.decal(point, normal);
  }

  decal(point, normal) {
    const d = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % this.decals.length;
    d.visible = true;
    d.position.set(point.x + normal.x * 0.012, point.y + normal.y * 0.012, point.z + normal.z * 0.012);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(normal.x, normal.y, normal.z));
    const spin = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rnd() * Math.PI * 2);
    d.quaternion.copy(q).multiply(spin);
    const s = 0.09 + rnd() * 0.07;
    d.scale.set(s, s, s);
  }

  tracer(from, to, color = 0xffd7a0, opacity = 0.75) {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    // Start the visible tracer a little forward so it reads as a streak.
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const startFrac = Math.min(0.55, 1.2 / dist);
    const arr = t.line.geometry.attributes.position.array;
    arr[0] = from.x + dx * startFrac; arr[1] = from.y + dy * startFrac; arr[2] = from.z + dz * startFrac;
    arr[3] = to.x; arr[4] = to.y; arr[5] = to.z;
    t.line.geometry.attributes.position.needsUpdate = true;
    t.line.material.color.set(color);
    t.line.material.opacity = opacity;
    t.line.visible = true;
    t.life = 0.075; t.maxLife = 0.075;
  }

  muzzleFlash(pos, scale = 1, color = 0xffb060) {
    const f = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    f.sprite.visible = true;
    f.sprite.position.copy(pos);
    f.sprite.material.color.set(color);
    f.sprite.material.rotation = rnd() * Math.PI * 2;
    f.scale0 = 0.34 * scale; f.scale1 = 0.62 * scale;
    f.life = 0.055; f.maxLife = 0.055;
    f.sprite.scale.setScalar(f.scale0);
    f.sprite.material.opacity = 1;
    this._flashLight(pos, color, 26 * scale, 8);
  }

  _flashLight(pos, color, intensity, distance) {
    const l = this.flashLights[this.flashLightCursor];
    this.flashLightCursor = (this.flashLightCursor + 1) % this.flashLights.length;
    l.position.copy(pos); l.color.set(color); l.intensity = intensity; l.distance = distance;
  }

  explosion(pos, scale = 1, color = 0xffa24a) {
    // Bright core + sparks + rolling smoke + shock ring + flash light.
    const f = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    f.sprite.visible = true; f.sprite.position.copy(pos); f.sprite.material.color.set(0xffc27a);
    f.scale0 = 1.8 * scale; f.scale1 = 3.6 * scale; f.life = 0.16; f.maxLife = 0.16;
    f.sprite.scale.setScalar(f.scale0 / 2); f.sprite.material.opacity = 1;
    this.sparks(pos, { x: 0, y: 1, z: 0 }, Math.round(26 * scale), { color, speed: 8.5 * scale, spread: 1.4, life: 0.55, size: 0.14, gravity: 8 });
    this.smokeBurst(pos, 2.2 * scale, Math.round(10 * scale), 0x6f6a64);
    this.dust(pos, null, 8, { color: 0x59544e, speed: 2.4 * scale, size: 0.9 * scale, life: 1.6, alpha: 0.48 });
    this.shockwave(pos, 4.0 * scale, color);
    this._flashLight(pos, 0xffb060, 520 * scale, 18 * scale);
  }

  flashbang(pos) {
    this.explosion(pos, 0.7, 0xfff0c0);
    const f = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    f.sprite.visible = true; f.sprite.position.copy(pos); f.sprite.material.color.set(0xffffff);
    f.scale0 = 6.5; f.scale1 = 9.0; f.life = 0.34; f.maxLife = 0.34;
    f.sprite.scale.setScalar(1.0); f.sprite.material.opacity = 1;
    this.sparks(pos, null, 24, { color: 0xfff0b0, speed: 7.5, spread: 1.5, life: 0.5, size: 0.13, gravity: 1 });
  }

  shockwave(pos, radius = 3.0, color = 0xffa24a) {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % this.rings.length;
    r.mesh.visible = true;
    r.mesh.position.set(pos.x, (pos.y - 1.0) > 0 ? pos.y - 1.0 : pos.y + 0.05, pos.z);
    r.mesh.material.color.set(color);
    r.r0 = 0.3; r.r1 = radius; r.life = 0.46; r.maxLife = 0.46;
    r.mesh.scale.setScalar(r.r0);
  }

  glassBurst(pos, normal = { x: 0, y: 0, z: 1 }) {
    this.sparks(pos, normal, 26, { color: 0xc8ecff, speed: 4.6, spread: 1.2, life: 0.45, size: 0.09, gravity: 10 });
    this.dust(pos, normal, 5, { color: 0xbfd4e4, speed: 1.3, size: 0.55, alpha: 0.25 });
  }

  // ---------------------------------------------------------------- debris
  spawnDebris(point, normal, type = 'soft', count = 10, opts = {}) {
    let mat = this.debrisMats.soft;
    if (type === 'hard') mat = opts.exterior ? this.debrisMats.hardExt : this.debrisMats.hard;
    else if (type === 'wood') mat = this.debrisMats.wood;
    else if (type === 'glass') mat = this.debrisMats.glass;
    else if (type === 'metal') mat = this.debrisMats.metal;
    else if (type === 'concrete') mat = this.debrisMats.concrete;
    const nx = normal ? normal.x : 0, ny = normal ? normal.y : 0.6, nz = normal ? normal.z : 0;
    for (let i = 0; i < count; i++) {
      const d = this.debris[this.debrisCursor];
      this.debrisCursor = (this.debrisCursor + 1) % this.debris.length;
      d.active = true; d.life = 2.4 + rnd() * 1.6;
      const sx = (opts.size ?? 0.12) * (0.5 + rnd() * 1.2), sy = (opts.size ?? 0.12) * (0.35 + rnd() * 0.8), sz = (opts.size ?? 0.12) * (0.5 + rnd() * 1.0);
      d.size = Math.min(sx, sy, sz);
      d.mesh.material = mat;
      d.mesh.scale.set(sx, sy, sz);
      d.mesh.position.set(point.x + (rnd() - 0.5) * 0.5 + nx * 0.15, point.y + (rnd() - 0.5) * 0.8 + ny * 0.15, point.z + (rnd() - 0.5) * 0.5 + nz * 0.15);
      d.mesh.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      const sp = (opts.speed ?? 3.2) * (0.4 + rnd());
      d.vx = ((rnd() - 0.5) * 1.4 + nx) * sp; d.vy = (rnd() * 0.9 + ny * 0.9 + 0.4) * sp; d.vz = ((rnd() - 0.5) * 1.4 + nz) * sp;
      d.ax = (rnd() - 0.5) * 10; d.ay = (rnd() - 0.5) * 10; d.az = (rnd() - 0.5) * 10;
      d.floorY = 0;
      d.mesh.visible = true;
    }
  }

  // ----------------------------------------------------------------- update
  update(dt, camera) {
    const h = window.innerHeight;
    const fov = camera ? camera.fov : 75;
    const uScale = h / (2 * Math.tan((fov * Math.PI / 180) / 2));
    this.sparksPool.material.uniforms.uScale.value = uScale;
    this.smokePool.material.uniforms.uScale.value = uScale;
    this.sparksPool.update(dt);
    this.smokePool.update(dt);

    // Debris.
    for (const d of this.debris) {
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) { d.active = false; d.mesh.visible = false; continue; }
      d.vy -= 19 * dt;
      d.mesh.position.x += d.vx * dt; d.mesh.position.y += d.vy * dt; d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.ax * dt; d.mesh.rotation.y += d.ay * dt; d.mesh.rotation.z += d.az * dt;
      const floor = this.world.supportAt(d.mesh.position.x, d.mesh.position.z, d.mesh.position.y + 0.6);
      if (floor !== null && d.mesh.position.y - d.size * 0.5 < floor) {
        d.mesh.position.y = floor + d.size * 0.5;
        if (d.vy < 0) d.vy = -d.vy * 0.32;
        d.vx *= 0.62; d.vz *= 0.62; d.ax *= 0.5; d.ay *= 0.5; d.az *= 0.5;
      }
    }

    // Tracers.
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) { t.line.visible = false; t.line.material.opacity = 0; }
      else t.line.material.opacity *= 0.82;
    }

    // Flash sprites.
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.sprite.visible = false; f.sprite.material.opacity = 0; continue; }
      const k = 1 - f.life / f.maxLife;
      f.sprite.scale.setScalar(f.scale0 + (f.scale1 - f.scale0) * k);
      f.sprite.material.opacity = 1 - k * k;
    }

    // Flash lights.
    for (const l of this.flashLights) {
      if (l.intensity > 0.01) l.intensity *= Math.exp(-dt * 17);
      else l.intensity = 0;
    }

    // Shock rings.
    for (const r of this.rings) {
      if (r.life <= 0) continue;
      r.life -= dt;
      if (r.life <= 0) { r.mesh.visible = false; r.mesh.material.opacity = 0; continue; }
      const k = 1 - r.life / r.maxLife;
      const e = 1 - Math.pow(1 - k, 2.2);
      r.mesh.scale.setScalar(r.r0 + (r.r1 - r.r0) * e);
      r.mesh.material.opacity = (1 - k) * 0.85;
    }
  }
}
