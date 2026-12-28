// ============================================================================
// BLACKSITE PROTOCOL — First-person weapon viewmodels
// ============================================================================
// Builds the gun the player sees from the optional CC0 GLB (normalized from
// Quaternius' +X axis to -Z), adds procedural optics, rails, suppressor / box
// magazine details and gloved arms.  If a GLB is missing, a procedural gun is
// assembled instead.  Also builds the unique ballistic shield viewmodel.
// ============================================================================
import * as THREE from 'three';
import { WEAPONS } from '../data/weapons.js';
import { normalizeGunModel } from './assets.js';

const VM_CFG = {
  AR: { length: 0.74, hip: [0.165, -0.155, -0.34], adsZ: -0.255, sight: 'holo' },
  SMG: { length: 0.6, hip: [0.155, -0.15, -0.315], adsZ: -0.24, sight: 'holo' },
  Shotgun: { length: 0.74, hip: [0.165, -0.155, -0.31], adsZ: -0.255, sight: 'iron' },
  DMR: { length: 0.9, hip: [0.155, -0.15, -0.34], adsZ: -0.235, sight: 'scope' },
  LMG: { length: 0.84, hip: [0.175, -0.165, -0.35], adsZ: -0.27, sight: 'holo' },
  Pistol: { length: 0.32, hip: [0.155, -0.145, -0.36], adsZ: -0.33, sight: 'iron' },
  Stim: { length: 0.32, hip: [0.155, -0.145, -0.36], adsZ: -0.33, sight: 'iron' },
  Shield: { length: 0, hip: [0.245, -0.33, -0.52], adsZ: -0.345, sight: 'none' },
};

function mesh(geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.frustumCulled = false;
  return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, len, seg = 14) => { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateX(Math.PI / 2); return g; };

function fallbackGun(def, cfg, mats) {
  const g = new THREE.Group();
  const L = cfg.length;
  g.add(mesh(box(L * 0.5, 0.085, 0.062), mats.body, 0, 0, 0.0));
  g.add(mesh(cyl(0.016, L * 0.46), mats.barrel, 0, 0.012, -L * 0.44));
  g.add(mesh(box(L * 0.22, 0.075, 0.05), mats.body, 0, -0.006, L * 0.31));
  g.add(mesh(box(L * 0.2, 0.09, 0.045), mats.accentDark, 0, -0.008, -L * 0.23));
  g.add(mesh(box(0.034, 0.13, 0.05), mats.body, 0, -0.095, 0.06, 0.22));
  g.add(mesh(box(0.04, 0.15, 0.065), mats.mag, 0, -0.11, -0.04, -0.12));
  return { gun: g, meta: { topY: 0.055, frontZ: -L * 0.68, width: 0.06, height: 0.11 } };
}

function buildShield(def, root) {
  const gunmetal = new THREE.MeshStandardMaterial({ color: 0x222a32, metalness: 0.82, roughness: 0.36, envMapIntensity: 1.2 });
  const edge = new THREE.MeshStandardMaterial({ color: 0x4e5b67, metalness: 0.88, roughness: 0.3, envMapIntensity: 1.2 });
  const pad = new THREE.MeshStandardMaterial({ color: 0x14191e, metalness: 0.2, roughness: 0.85 });
  const visor = new THREE.MeshPhysicalMaterial({ color: 0x77bfe8, metalness: 0.1, roughness: 0.04, transparent: true, opacity: 0.3, envMapIntensity: 1.7, clearcoat: 1, depthWrite: false });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb454).multiplyScalar(2.0), toneMapped: false });
  const glowCyan = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x63ccff).multiplyScalar(1.9), toneMapped: false });
  const plate = new THREE.Group();
  // Lower armor plate, brow plate and side cheeks around the viewport.
  plate.add(mesh(box(0.7, 0.62, 0.036), gunmetal, 0, -0.25, 0));
  plate.add(mesh(box(0.7, 0.16, 0.036), gunmetal, 0, 0.42, 0));
  plate.add(mesh(box(0.16, 0.3, 0.036), gunmetal, -0.27, 0.2, 0));
  plate.add(mesh(box(0.16, 0.3, 0.036), gunmetal, 0.27, 0.2, 0));
  // Angle reinforcements.
  for (const sx of [-1, 1]) {
    plate.add(mesh(box(0.055, 1.0, 0.052), edge, sx * 0.335, 0, 0));
    plate.add(mesh(box(0.6, 0.06, 0.052), edge, 0, 0.475, 0));
    plate.add(mesh(box(0.6, 0.07, 0.052), edge, 0, -0.535, 0));
    plate.add(mesh(box(0.05, 0.42, 0.044), edge, sx * 0.175, -0.24, 0.002));
    plate.add(mesh(box(0.19, 0.05, 0.05), edge, sx * 0.265, 0.045, 0.002));
    plate.add(mesh(box(0.19, 0.05, 0.05), edge, sx * 0.265, 0.355, 0.002));
    plate.add(mesh(box(0.018, 0.2, 0.02), glow, sx * 0.3, -0.28, 0.032));
    plate.add(mesh(box(0.1, 0.016, 0.02), glowCyan, sx * 0.265, 0.52, 0.026));
    // Side hinge blocks + carry handle.
    plate.add(mesh(box(0.06, 0.16, 0.08), edge, sx * 0.38, 0.15, 0.0));
    plate.add(mesh(box(0.07, 0.56, 0.07), edge, sx * 0.335, -0.08, 0.055));
  }
  plate.add(mesh(box(0.57, 0.04, 0.05), edge, 0, 0.05, 0.004));
  plate.add(mesh(box(0.57, 0.04, 0.05), edge, 0, 0.355, 0.004));
  // Viewport glass.
  const glass = mesh(box(0.38, 0.26, 0.012), visor, 0, 0.2, 0.0);
  glass.renderOrder = 5; plate.add(glass);
  // Rivets.
  for (const sx of [-1, 1]) for (const sy of [-0.46, -0.16, 0.14, 0.43]) {
    const rv = mesh(cyl(0.017, 0.064, 10), edge, sx * 0.28, sy, 0.0); rv.rotation.x = 0; rv.rotation.z = Math.PI / 2; plate.add(rv);
  }
  // Grip behind the shield.
  plate.add(mesh(box(0.26, 0.07, 0.08), pad, 0, -0.16, 0.09));
  plate.add(mesh(box(0.07, 0.22, 0.07), pad, -0.12, -0.27, 0.1));
  root.add(plate);
  root.userData.shieldPlate = plate;
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.1, -0.3); root.add(muzzle);
  return { root, muzzle, hipPos: VM_CFG.Shield.hip, adsPos: [0, -0.19, VM_CFG.Shield.adsZ], isShield: true };
}

function addArms(gun, meta, isPistol, def, root) {
  const glove = new THREE.MeshStandardMaterial({ color: 0x14181d, metalness: 0.1, roughness: 0.82, envMapIntensity: 0.6 });
  const glove2 = new THREE.MeshStandardMaterial({ color: 0x222a31, metalness: 0.1, roughness: 0.78, envMapIntensity: 0.6 });
  const sleeve = new THREE.MeshStandardMaterial({ color: 0x1d2832, metalness: 0.05, roughness: 0.92, envMapIntensity: 0.4 });
  const cuff = new THREE.MeshBasicMaterial({ color: new THREE.Color(def.accent).multiplyScalar(0.9), toneMapped: true });
  const topY = meta.topY;
  const bottom = -meta.height * 0.5;

  // Right (trigger) hand.
  gun.add(mesh(box(0.062, 0.095, 0.082), glove, 0.0, bottom - 0.005 + 0.035, isPistol ? 0.055 : 0.075, -0.25, 0, 0));
  const rArm = mesh(box(0.075, 0.08, 0.36), sleeve, 0.065, bottom - 0.085, isPistol ? 0.24 : 0.27, -0.2, -0.24, -0.3);
  gun.add(rArm);
  gun.add(mesh(box(0.085, 0.085, 0.035), cuff, 0.035, bottom - 0.06, isPistol ? 0.11 : 0.14, -0.2, -0.24, -0.3));

  if (isPistol) {
    // Support hand wraps the grip.
    gun.add(mesh(box(0.07, 0.085, 0.075), glove2, -0.038, bottom - 0.02 + 0.025, 0.02, -0.2, 0.25, 0));
    gun.add(mesh(box(0.075, 0.075, 0.32), sleeve, -0.12, bottom - 0.1, 0.22, -0.3, 0.38, 0.35));
  } else {
    // Support hand on the handguard.
    gun.add(mesh(box(0.07, 0.06, 0.095), glove2, -0.012, bottom + 0.012, -0.2));
    gun.add(mesh(box(0.075, 0.075, 0.34), sleeve, -0.12, bottom - 0.085, -0.02, -0.42, 0.42, 0.28));
    gun.add(mesh(box(0.085, 0.085, 0.035), cuff, -0.09, bottom - 0.065, -0.11, -0.42, 0.42, 0.28));
  }
}

export function buildViewmodel(weaponId, glbs = {}) {
  const def = WEAPONS[weaponId];
  const cfg = VM_CFG[def.category] || VM_CFG.AR;
  const root = new THREE.Group();
  root.name = `vm_${weaponId}`;
  if (def.category === 'Shield') return buildShield(def, root);

  const mats = {
    body: new THREE.MeshStandardMaterial({ color: 0x222a31, metalness: 0.82, roughness: 0.38, envMapIntensity: 1.2 }),
    barrel: new THREE.MeshStandardMaterial({ color: 0x101418, metalness: 0.9, roughness: 0.3, envMapIntensity: 1.2 }),
    accentDark: new THREE.MeshStandardMaterial({ color: 0x2c3942, metalness: 0.55, roughness: 0.5, envMapIntensity: 1.0 }),
    mag: new THREE.MeshStandardMaterial({ color: 0x1a2026, metalness: 0.45, roughness: 0.55 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x1b2228, metalness: 0.86, roughness: 0.33, envMapIntensity: 1.2 }),
    rail: new THREE.MeshStandardMaterial({ color: 0x2d363e, metalness: 0.8, roughness: 0.38 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0x7fd2ff, metalness: 0, roughness: 0.04, transparent: true, opacity: 0.18, envMapIntensity: 1.6, depthWrite: false }),
    scopeLens: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2a6b9c).multiplyScalar(0.9), toneMapped: true, transparent: true, opacity: 0.82 }),
    reticle: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb454).multiplyScalar(2.1), toneMapped: false }),
    reticleCyan: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7fe0ff).multiplyScalar(1.6), toneMapped: false }),
    accent: new THREE.MeshBasicMaterial({ color: new THREE.Color(def.accent).multiplyScalar(1.7), toneMapped: false }),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(def.accent).multiplyScalar(2.2), toneMapped: false }),
  };

  let gun, meta;
  if (def.glb && glbs[def.glb]) {
    meta = normalizeGunModel(glbs[def.glb], { targetLength: cfg.length, brighten: def.category === 'Pistol' || def.category === 'Stim' ? 2.3 : 1.95 });
    gun = meta.root;
  } else {
    const fb = fallbackGun(def, cfg, mats);
    gun = fb.gun; meta = fb.meta;
  }
  root.add(gun);

  const topY = meta.topY;
  const sightType = cfg.sight;
  let sightCenterY;
  if (sightType === 'holo') {
    const z = -0.065;
    gun.add(mesh(box(0.06, 0.022, 0.095), mats.rail, 0, topY + 0.011, z)); // rail mount
    for (const sx of [-1, 1]) gun.add(mesh(box(0.013, 0.07, 0.08), mats.steel, sx * 0.039, topY + 0.05, z));
    gun.add(mesh(box(0.09, 0.013, 0.08), mats.steel, 0, topY + 0.086, z));
    gun.add(mesh(box(0.09, 0.014, 0.05), mats.steel, 0, topY + 0.021, z - 0.02));
    const lens = mesh(box(0.064, 0.058, 0.004), mats.lens, 0, topY + 0.052, z - 0.038);
    lens.renderOrder = 6; gun.add(lens);
    gun.add(mesh(box(0.062, 0.05, 0.004), mats.lens, 0, topY + 0.052, z + 0.036));
    // Holographic reticle dot + halo ring.
    gun.add(mesh(new THREE.SphereGeometry(0.0038, 8, 8), mats.glow, 0, topY + 0.052, z + 0.033));
    const ring = mesh(new THREE.TorusGeometry(0.012, 0.0014, 6, 20), mats.glow, 0, topY + 0.052, z + 0.033);
    ring.material = mats.reticle; gun.add(ring);
    sightCenterY = topY + 0.052;
  } else if (sightType === 'scope') {
    const z = -0.03;
    gun.add(mesh(box(0.05, 0.02, 0.2), mats.rail, 0, topY + 0.01, z + 0.02));
    const tube = mesh(cyl(0.036, 0.26, 18), mats.steel, 0, topY + 0.068, z);
    gun.add(tube);
    gun.add(mesh(cyl(0.046, 0.035, 18), mats.steel, 0, topY + 0.068, z + 0.135)); // eyepiece
    gun.add(mesh(cyl(0.043, 0.045, 18), mats.steel, 0, topY + 0.068, z - 0.13)); // objective bell
    gun.add(mesh(cyl(0.018, 0.04, 10), mats.steel, 0, topY + 0.112, z)); // top turret
    gun.children[gun.children.length - 1].rotation.set(0, 0, 0);
    const rearLens = mesh(new THREE.CircleGeometry(0.034, 24), mats.scopeLens, 0, topY + 0.068, z + 0.154);
    gun.add(rearLens);
    const frontLens = mesh(new THREE.CircleGeometry(0.039, 24), mats.scopeLens, 0, topY + 0.068, z - 0.154);
    frontLens.rotation.y = Math.PI; gun.add(frontLens);
    // Etched reticle floating just in front of the rear lens, aimed at camera.
    const rz = z + 0.153;
    const retMat = mats.reticleCyan;
    for (const [dx, dy, w, h] of [[0, 0.021, 0.0011, 0.02], [0, -0.021, 0.0011, 0.02], [0.021, 0, 0.02, 0.0011], [-0.021, 0, 0.02, 0.0011]]) {
      gun.add(mesh(box(w, h, 0.001), retMat, dx, topY + 0.068 + dy, rz));
    }
    gun.add(mesh(new THREE.SphereGeometry(0.0027, 6, 6), mats.glow, 0, topY + 0.068, rz + 0.002));
    sightCenterY = topY + 0.068;
  } else {
    // Iron sights: front post + rear notch.
    gun.add(mesh(box(0.01, 0.03, 0.014), mats.steel, 0, topY + 0.015, meta.frontZ + 0.06));
    for (const sx of [-1, 1]) gun.add(mesh(box(0.013, 0.028, 0.02), mats.steel, sx * 0.015, topY + 0.014, 0.02));
    gun.add(mesh(box(0.043, 0.01, 0.02), mats.steel, 0, topY + 0.003, 0.02));
    sightCenterY = topY + 0.026;
  }

  // Suppressor / box magazine extras.
  let muzzleZ = meta.frontZ - 0.03;
  if (def.suppressor) {
    const sup = mesh(cyl(0.028, 0.19, 16), mats.steel, 0, 0.004, meta.frontZ - 0.09);
    gun.add(sup);
    gun.add(mesh(cyl(0.031, 0.02, 16), mats.rail, 0, 0.004, meta.frontZ - 0.02));
    muzzleZ = meta.frontZ - 0.19;
  }
  if (def.boxMag) {
    const bottom = topY - meta.height;
    gun.add(mesh(box(0.11, 0.18, 0.17), mats.steel, 0, bottom - 0.075, -0.02, 0.06));
    gun.add(mesh(box(0.115, 0.02, 0.18), mats.accent, 0, bottom - 0.168, -0.02, 0.06));
  }
  if (def.stimTint) {
    gun.add(mesh(box(0.02, 0.03, 0.16), mats.accent, meta.width / 2 + 0.008, 0.01, -0.03));
    gun.add(mesh(cyl(0.008, 0.05, 10), mats.accent, 0, 0.03, meta.frontZ - 0.02));
  } else {
    gun.add(mesh(box(0.006, 0.012, 0.17), mats.accent, meta.width / 2 + 0.006, 0.018, -0.06));
  }

  addArms(gun, meta, def.category === 'Pistol' || def.category === 'Stim', def, root);

  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.012, muzzleZ);
  gun.add(muzzle);

  root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; } });
  return {
    root, muzzle,
    hipPos: cfg.hip.slice(),
    adsPos: [0, -sightCenterY + 0.001, cfg.adsZ],
    isShield: false,
    category: def.category,
  };
}

export function disposeViewmodel(vm) {
  if (!vm || !vm.root) return;
  vm.root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
  });
}
