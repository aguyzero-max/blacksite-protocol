// ============================================================================
// BLACKSITE PROTOCOL — Lightweight custom physics & math helpers
// ============================================================================
// No rigid-body solver: the game uses a responsive kinematic capsule (AABB in
// XZ, ray tests for bullets) plus axis-aligned colliders and ramp support
// planes.  This keeps hitscan and movement deterministic and cheap — the right
// trade-off for a competitive-feel browser FPS.  (cannon-es could be dropped in
// later for debris, but player/bullet logic should stay kinematic.)
// ============================================================================
import * as THREE from 'three';
import { APRON } from '../data/mapData.js';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const damp = (current, target, lambda, dt) => lerp(current, target, 1 - Math.exp(-lambda * dt));
export const TAU = Math.PI * 2;

export function wrapAngle(a) {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

export function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

export function dampAngle(current, target, lambda, dt) {
  return current + wrapAngle(target - current) * (1 - Math.exp(-lambda * dt));
}

// Forward vector for a camera yaw/pitch. yaw=0 looks toward -Z (north);
// positive yaw turns left, positive pitch looks up.
export function forwardFromYawPitch(yaw, pitch, out = new THREE.Vector3()) {
  const cp = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp);
}

export function yawPitchTo(from, to, out = { yaw: 0, pitch: 0 }) {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
  out.yaw = Math.atan2(-dx, -dz);
  out.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  return out;
}

export function angleTo(from, to) {
  const dx = to.x - from.x, dz = to.z - from.z;
  return Math.atan2(-dx, -dz);
}

// Random direction inside a cone of half-angle `angle` (radians) around `dir`.
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
export function spreadDirection(dir, angle, rnd = Math.random, out = new THREE.Vector3()) {
  if (angle <= 0) return out.copy(dir);
  // Build an orthonormal basis around dir.
  _u.crossVectors(dir, Math.abs(dir.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : _up).normalize();
  _v.crossVectors(dir, _u).normalize();
  const r = angle * Math.sqrt(rnd());
  const theta = rnd() * TAU;
  out.copy(dir)
    .addScaledVector(_u, Math.cos(theta) * r)
    .addScaledVector(_v, Math.sin(theta) * r)
    .normalize();
  return out;
}

// ------------------------------------------------------------- ray casting
/**
 * Ray vs AABB (slab method). Returns the hit distance, point normal, or null.
 */
export function rayAABB(origin, dir, box, maxDist) {
  let tmin = 0, tmax = maxDist;
  let axis = -1, sign = 0;
  for (let a = 0; a < 3; a++) {
    const o = a === 0 ? origin.x : a === 1 ? origin.y : origin.z;
    const d = a === 0 ? dir.x : a === 1 ? dir.y : dir.z;
    const mn = a === 0 ? box.min.x : a === 1 ? box.min.y : box.min.z;
    const mx = a === 0 ? box.max.x : a === 1 ? box.max.y : box.max.z;
    if (Math.abs(d) < 1e-9) {
      if (o < mn || o > mx) return null;
    } else {
      let t1 = (mn - o) / d, t2 = (mx - o) / d, s = -1;
      if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; s = 1; }
      if (t1 > tmin) { tmin = t1; axis = a; sign = s; }
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return null;
    }
  }
  if (axis === -1) return null; // origin inside or only grazing maxDist
  return {
    distance: tmin,
    nx: axis === 0 ? sign : 0,
    ny: axis === 1 ? sign : 0,
    nz: axis === 2 ? sign : 0,
  };
}

export function raySphere(origin, dir, center, radius, maxDist) {
  const ox = origin.x - center.x, oy = origin.y - center.y, oz = origin.z - center.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t < 0) t = -b + sq;
  if (t < 0 || t > maxDist) return null;
  return { distance: t };
}

// ------------------------------------------------------------- spatial grid
export class SpatialGrid {
  constructor(cellSize = 4) {
    this.cellSize = cellSize;
    this.cells = new Map();
    this.stamp = 1;
  }
  clear() { this.cells.clear(); }
  _range(minX, minZ, maxX, maxZ) {
    const s = this.cellSize;
    return [Math.floor(minX / s), Math.floor(maxX / s), Math.floor(minZ / s), Math.floor(maxZ / s)];
  }
  insert(collider) {
    const a = collider.aabb;
    const [x0, x1, z0, z1] = this._range(a.min.x, a.min.z, a.max.x, a.max.z);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const k = ix + '|' + iz;
      let arr = this.cells.get(k);
      if (!arr) { arr = []; this.cells.set(k, arr); }
      arr.push(collider);
    }
  }
  rebuild(colliders) {
    this.clear();
    for (const c of colliders) if (c.active) this.insert(c);
  }
  query(minX, minZ, maxX, maxZ, out = []) {
    out.length = 0;
    const stamp = ++this.stamp;
    const [x0, x1, z0, z1] = this._range(minX, minZ, maxX, maxZ);
    for (let ix = x0; ix <= x1; ix++) for (let iz = z0; iz <= z1; iz++) {
      const arr = this.cells.get(ix + '|' + iz);
      if (!arr) continue;
      for (let i = 0; i < arr.length; i++) {
        const c = arr[i];
        if (c._qstamp !== stamp) { c._qstamp = stamp; out.push(c); }
      }
    }
    return out;
  }
}

// ------------------------------------------------------- kinematic character
// body = { pos:Vector3, velY, grounded, radius, height, stepUp, blockedBy }
function moveAxis(world, body, dx, dz) {
  if (dx === 0 && dz === 0) return;
  const p = body.pos, r = body.radius, h = body.height;
  p.x += dx; p.z += dz;
  const cols = world.queryColliders(p.x - r - 0.6, p.z - r - 0.6, p.x + r + 0.6, p.z + r + 0.6);
  const bodyLo = p.y + 0.28, bodyHi = p.y + h;
  for (let i = 0; i < cols.length; i++) {
    const c = cols[i];
    if (!c.active || !c.blocksMove) continue;
    const a = c.aabb;
    if (a.max.y <= bodyLo || a.min.y >= bodyHi) continue;
    if (dx !== 0) {
      if (p.x + r > a.min.x && p.x - r < a.max.x && p.z + r > a.min.z && p.z - r < a.max.z) {
        if (dx > 0) p.x = Math.min(p.x, a.min.x - r - 0.001); else p.x = Math.max(p.x, a.max.x + r + 0.001);
        body.blockedBy = c;
      }
    } else {
      if (p.z + r > a.min.z && p.z - r < a.max.z && p.x + r > a.min.x && p.x - r < a.max.x) {
        if (dz > 0) p.z = Math.min(p.z, a.min.z - r - 0.001); else p.z = Math.max(p.z, a.max.z + r + 0.001);
        body.blockedBy = c;
      }
    }
  }
}

/**
 * Move a character body with collision, ramp support and gravity.
 * `dx`, `dz` are desired displacements for this tick (metres, already dt-scaled).
 */
export function moveCharacter(world, body, dx, dz, dt, opts = {}) {
  const stepUp = opts.stepUp ?? 0.55;
  const gravity = opts.gravity ?? 24;
  const maxStepDown = opts.maxStepDown ?? 0.6;
  body.blockedBy = null;
  moveAxis(world, body, dx, 0);
  moveAxis(world, body, 0, dz);

  // Support query slightly above the feet so small ledges/ramps can be climbed.
  const support = world.supportAt(body.pos.x, body.pos.z, body.pos.y + stepUp);
  if (body.grounded) {
    if (support === null || body.pos.y - support > maxStepDown) {
      body.grounded = false;
    } else {
      body.pos.y = support;
      body.velY = 0;
    }
  }
  if (!body.grounded) {
    body.velY -= gravity * dt;
    body.pos.y += body.velY * dt;
    const land = world.supportAt(body.pos.x, body.pos.z, body.pos.y + stepUp);
    if (land !== null && body.pos.y <= land + 0.002 && body.velY <= 0) {
      body.pos.y = land;
      body.velY = 0;
      body.grounded = true;
    }
  }
  // Keep everybody on the playable apron / inside the outer boundary.
  body.pos.x = clamp(body.pos.x, APRON.minX + 0.4, APRON.maxX - 0.4);
  body.pos.z = clamp(body.pos.z, APRON.minZ + 0.4, APRON.maxZ - 0.4);
}
