// ============================================================================
// BLACKSITE PROTOCOL — Procedural furniture & prop meshes
// ============================================================================
// Every prop in the arena is assembled from primitives with shared PBR
// materials.  `createPropMesh` returns a Group in local space (base at y = 0);
// the World places it and registers an AABB collider from def.w / def.d / def.h.
// ============================================================================
import * as THREE from 'three';

const BOX = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const CYL = (rt, rb, h, s = 12) => new THREE.CylinderGeometry(rt, rb, h, s);
const ICO = (r, detail = 1) => new THREE.IcosahedronGeometry(r, detail);

function part(group, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = shadow;
  m.receiveShadow = true;
  group.add(m);
  return m;
}

function buildCrate(g, def, mats) {
  const { w, d, h } = def;
  const wood = def.metal ? mats.crateMetal : mats.crateWood;
  const frame = def.metal ? mats.crateMetalDark : mats.crateFrame;
  part(g, BOX(w, h, d), wood, 0, h / 2, 0);
  const e = 0.055, t = 0.11;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    part(g, BOX(t, h + 0.02, t), frame, sx * (w / 2 - e), h / 2, sz * (d / 2 - e));
  }
  // Top & bottom frame rails.
  for (const sy of [0.05, h - 0.05]) {
    for (const sz of [-1, 1]) part(g, BOX(w + 0.02, 0.1, 0.09), frame, 0, sy, sz * (d / 2 - 0.03));
    for (const sx of [-1, 1]) part(g, BOX(0.09, 0.1, d + 0.02), frame, sx * (w / 2 - 0.03), sy, 0);
  }
  // Diagonal brace on both broad faces.
  for (const sz of [-1, 1]) {
    part(g, BOX(Math.hypot(w, h) * 0.82, 0.07, 0.045), frame, 0, h / 2, sz * (d / 2 + 0.006), 0, 0, sz * Math.atan2(h, w));
  }
  // Stencil-like hazard label plate.
  part(g, BOX(0.34, 0.22, 0.02), mats.hazard, w * 0.12, h * 0.62, d / 2 + 0.035, 0, 0, -0.1);
  if (def.stack) {
    const sw = w * 0.7, sh = 0.55, sd = d * 0.7, ox = -w * 0.08, oz = d * 0.06;
    part(g, BOX(sw, sh, sd), def.metal ? mats.crateMetal : mats.crateWood, ox, h + sh / 2, oz);
    part(g, BOX(sw + 0.03, 0.08, 0.09), mats.crateFrame, ox, h + 0.04, oz + sd / 2 - 0.03);
    part(g, BOX(0.08, sh, 0.08), mats.crateFrame, ox - sw / 2 + 0.05, h + sh / 2, oz - sd / 2 + 0.05);
    part(g, BOX(0.08, sh, 0.08), mats.crateFrame, ox + sw / 2 - 0.05, h + sh / 2, oz + sd / 2 - 0.05);
  }
}

function buildBarrier(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, 0.34, d), mats.barrier, 0, 0.17, 0);
  part(g, BOX(w * 0.95, h - 0.34, d * 0.58), mats.barrier, 0, 0.34 + (h - 0.34) / 2, 0);
  part(g, BOX(w + 0.02, 0.07, d * 0.66), mats.barrier, 0, h - 0.04, 0);
  for (const sz of [-1, 1]) {
    part(g, BOX(0.34, 0.1, 0.03), mats.reflector, -w * 0.24, h * 0.72, sz * (d * 0.29 + 0.016), 0, 0, 0, false);
    part(g, BOX(0.34, 0.1, 0.03), mats.reflector, w * 0.24, h * 0.72, sz * (d * 0.29 + 0.016), 0, 0, 0, false);
  }
}

function buildPlanter(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, h * 0.8, d), mats.barrier, 0, h * 0.4, 0);
  part(g, BOX(w + 0.07, 0.08, d + 0.07), mats.darkMetal, 0, h * 0.8, 0);
  part(g, BOX(w * 0.84, 0.06, d * 0.84), mats.soil, 0, h * 0.83, 0);
  const rnd = (i) => Math.sin(i * 12.9898 + def.x * 3.1 + def.z * 1.7) * 0.5 + 0.5;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const r = 0.14 + rnd(i) * 0.16;
    const m = part(g, ICO(0.2 + rnd(i + 9) * 0.09, 1), i % 2 ? mats.foliage : mats.foliageDark,
      Math.cos(a) * w * 0.24, h + 0.08 + rnd(i + 3) * 0.24, Math.sin(a) * d * 0.24);
    m.scale.y = 1.25;
  }
  part(g, CYL(0.035, 0.05, 0.36, 6), mats.crateFrame, 0, h + 0.28, 0);
}

function buildReception(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, h - 0.08, d), mats.deskWood, 0, (h - 0.08) / 2, 0);
  part(g, BOX(w + 0.16, 0.08, d + 0.18), mats.darkStone, 0, h - 0.04, 0);
  part(g, BOX(w * 0.92, 0.1, 0.03), mats.darkMetal, 0, 0.08, d / 2 + 0.02);
  part(g, BOX(w * 0.66, 0.035, 0.025), mats.ledAmber, 0, h * 0.62, d / 2 + 0.02, 0, 0, 0, false);
  part(g, BOX(0.55, 0.36, 0.05), mats.darkMetal, -w * 0.2, h + 0.2, -d * 0.12, -0.12);
  part(g, BOX(0.47, 0.28, 0.015), mats.screenCyan, -w * 0.2, h + 0.2, -d * 0.12 + 0.035, -0.12, 0, 0, false);
}

function buildTable(g, def, mats) {
  const { w, d, h } = def;
  const top = mats.deskWood;
  part(g, BOX(w, 0.07, d), top, 0, h - 0.035, 0);
  part(g, BOX(w * 0.9, 0.06, 0.08), mats.darkMetal, 0, h - 0.11, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    part(g, BOX(0.07, h - 0.07, 0.07), mats.darkMetal, sx * (w / 2 - 0.14), (h - 0.07) / 2, sz * (d / 2 - 0.12));
  }
  // Scattered papers / tray for a lived-in look.
  part(g, BOX(0.34, 0.025, 0.45), mats.paper, w * 0.14, h + 0.013, -d * 0.08, 0, 0.22, 0);
  part(g, BOX(0.28, 0.02, 0.38), mats.paper, -w * 0.22, h + 0.011, d * 0.08, 0, -0.32, 0);
  part(g, CYL(0.045, 0.04, 0.1, 10), mats.ceramic, w * 0.32, h + 0.05, d * 0.18);
}

function buildLabBench(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, 0.06, d), mats.labTop, 0, h - 0.03, 0);
  part(g, BOX(w * 0.92, h - 0.1, d * 0.8), mats.cabinet, 0, (h - 0.1) / 2 + 0.02, 0);
  part(g, BOX(w * 0.88, 0.03, 0.02), mats.darkMetal, 0, h * 0.5, d * 0.4 + 0.012);
  part(g, BOX(0.02, h * 0.68, 0.022), mats.darkMetal, -w * 0.1, h * 0.47, d * 0.4 + 0.014);
  // Glassware.
  for (let i = 0; i < 3; i++) {
    part(g, CYL(0.05, 0.06, 0.16 + i * 0.03, 10), mats.labGlass, -w * 0.32 + i * 0.2, h + 0.08 + i * 0.015, -d * 0.06);
  }
  part(g, BOX(0.42, 0.28, 0.22), mats.labDevice, w * 0.27, h + 0.14, 0);
  part(g, BOX(0.25, 0.12, 0.02), mats.screenCyan, w * 0.27, h + 0.17, 0.115, 0, 0, 0, false);
  part(g, BOX(0.05, 0.03, 0.012), mats.ledGreen, w * 0.39, h + 0.07, 0.116, 0, 0, 0, false);
}

function buildDesk(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, 0.065, d), mats.deskWood, 0, h - 0.032, 0);
  for (const sx of [-1, 1]) {
    part(g, BOX(w * 0.3, h - 0.07, d * 0.86), mats.cabinet, sx * (w * 0.31), (h - 0.07) / 2, 0);
    for (let j = 0; j < 2; j++) {
      part(g, BOX(w * 0.25, 0.022, 0.02), mats.darkMetal, sx * (w * 0.31), h * 0.36 + j * 0.3, d * 0.43 + 0.011);
    }
  }
  part(g, BOX(w * 0.3, h * 0.6, 0.04), mats.darkMetal, 0, h * 0.48, -d * 0.26);
  // Monitor + keyboard.
  part(g, BOX(0.12, 0.18, 0.08), mats.darkMetal, 0.06, h + 0.09, -d * 0.22);
  part(g, BOX(0.62, 0.36, 0.04), mats.darkMetal, 0.06, h + 0.36, -d * 0.22);
  part(g, BOX(0.56, 0.3, 0.012), mats.screenCyan, 0.06, h + 0.36, -d * 0.22 + 0.026, 0, 0, 0, false);
  part(g, BOX(0.42, 0.025, 0.15), mats.darkMetal, 0.05, h + 0.013, 0.05);
  part(g, BOX(0.07, 0.03, 0.11), mats.darkMetal, 0.35, h + 0.016, 0.07);
}

function buildConsole(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, h * 0.66, d), mats.cabinet, 0, h * 0.33, 0);
  const angle = -0.55, tiltH = Math.sin(0.55);
  part(g, BOX(w * 0.96, 0.08, d * 1.25), mats.darkMetal, 0, h * 0.78, 0.02, angle);
  for (const sx of [-1, 1]) {
    part(g, BOX(w * 0.4, 0.3, 0.025), mats.darkMetal, sx * w * 0.22, h * 0.94, -d * 0.05, angle);
    part(g, BOX(w * 0.34, 0.23, 0.01), mats.screenCyan, sx * w * 0.22, h * 0.945, -d * 0.05 + 0.018 * tiltH, angle, 0, 0, false);
  }
  for (let i = 0; i < 4; i++) part(g, BOX(0.07, 0.025, 0.04), i === 2 ? mats.ledAmber : mats.ledGreen, -w * 0.3 + i * 0.16, h * 0.66, d / 2 + 0.012, 0, 0, 0, false);
}

function buildServer(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, h, d), mats.cabinet, 0, h / 2, 0);
  part(g, BOX(w * 0.86, h * 0.86, 0.025), mats.serverFace, 0, h / 2, d / 2 + 0.013);
  const rows = Math.max(5, Math.floor(h / 0.28));
  for (let i = 0; i < rows; i++) {
    const y = 0.28 + i * (h - 0.5) / Math.max(1, rows - 1);
    part(g, BOX(w * 0.62, 0.035, 0.012), mats.darkMetal, -w * 0.06, y, d / 2 + 0.03);
    const led = i % 4 === 0 ? mats.ledAmber : i % 3 === 0 ? mats.ledCyan : mats.ledGreen;
    part(g, BOX(0.035, 0.035, 0.016), led, w * 0.32, y, d / 2 + 0.035, 0, 0, 0, false);
    part(g, BOX(0.025, 0.035, 0.016), led, w * 0.27, y, d / 2 + 0.035, 0, 0, 0, false);
  }
  part(g, BOX(w + 0.02, 0.05, d + 0.02), mats.darkMetal, 0, h - 0.03, 0);
}

function buildShelf(g, def, mats) {
  const { w, d, h } = def;
  const t = 0.055;
  for (const sx of [-1, 1]) part(g, BOX(t, h, d), mats.cabinet, sx * (w / 2 - t / 2), h / 2, 0);
  part(g, BOX(w, t, d), mats.cabinet, 0, h - t / 2, 0);
  part(g, BOX(w, 0.09, d), mats.darkMetal, 0, 0.045, 0);
  const levels = 4;
  const bookMats = [mats.bookA, mats.bookB, mats.bookC, mats.bookD, mats.paper];
  for (let i = 0; i < levels; i++) {
    const y = 0.28 + i * (h - 0.58) / (levels - 1);
    part(g, BOX(w - 0.08, 0.045, d * 0.92), mats.shelfBoard, 0, y, 0);
    const n = 2 + ((i + Math.floor(def.x * 3 + def.z)) & 1);
    for (let b = 0; b < n; b++) {
      const bw = 0.16 + ((i * 7 + b * 13 + Math.abs(Math.floor(def.x * 10))) % 13) * 0.005;
      const bh = 0.2 + ((i + b) % 3) * 0.035;
      const mat = bookMats[(i * 3 + b + Math.abs(Math.floor(def.z * 10))) % bookMats.length];
      part(g, BOX(bw, bh, d * 0.62), mat, -w / 2 + 0.22 + b * (bw + 0.045) + (i % 2) * 0.08, y + 0.023 + bh / 2, 0);
    }
    if (i % 2 === 0) part(g, BOX(0.38, 0.26, d * 0.7), mats.crateWood, w / 2 - 0.35, y + 0.023 + 0.13, 0);
  }
}

function buildVending(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, h, d), mats.cabinet, 0, h / 2, 0);
  part(g, BOX(w * 0.7, h * 0.52, 0.03), mats.darkMetal, 0, h * 0.6, d / 2 + 0.014);
  part(g, BOX(w * 0.62, h * 0.46, 0.015), mats.screenWarm, 0, h * 0.6, d / 2 + 0.034, 0, 0, 0, false);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      const mat = [mats.bookA, mats.bookC, mats.ledCyan, mats.foliage][(r + c) % 4];
      part(g, BOX(0.07, 0.17, 0.035), mat, -w * 0.24 + c * 0.16, h * 0.5 + r * 0.23, d / 2 + 0.054, 0, 0, 0, false);
    }
  }
  part(g, BOX(w * 0.74, 0.14, 0.06), mats.darkMetal, 0, h * 0.2, d / 2 + 0.03);
  part(g, BOX(w * 0.08, 0.22, 0.03), mats.darkMetal, w * 0.34, h * 0.55, d / 2 + 0.03);
}

function buildLocker(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, h, d), mats.cabinet, 0, h / 2, 0);
  for (const sx of [-0.25, 0.25]) {
    part(g, BOX(w * 0.44, h * 0.9, 0.025), mats.lockerDoor, sx * w, h / 2, d / 2 + 0.013);
    for (let i = 0; i < 3; i++) part(g, BOX(w * 0.25, 0.035, 0.014), mats.darkMetal, sx * w, h * 0.75 + i * 0.07, d / 2 + 0.03);
    part(g, BOX(0.035, 0.16, 0.035), mats.darkMetal, sx * w + w * 0.15, h * 0.52, d / 2 + 0.035);
  }
  part(g, BOX(w + 0.03, 0.05, d + 0.03), mats.darkMetal, 0, h - 0.02, 0);
}

function buildCabinet(g, def, mats) {
  const { w, d, h } = def;
  part(g, BOX(w, h, d), mats.cabinet, 0, h / 2, 0);
  part(g, BOX(w + 0.05, 0.05, d + 0.05), mats.darkStone, 0, h + 0.025, 0);
  const rows = Math.max(2, Math.round(h / 0.42));
  for (let i = 0; i < rows; i++) {
    const y = (i + 0.5) * (h - 0.08) / rows;
    part(g, BOX(w * 0.88, (h - 0.08) / rows - 0.035, 0.025), mats.lockerDoor, 0, y, d / 2 + 0.014);
    part(g, BOX(w * 0.24, 0.03, 0.035), mats.darkMetal, 0, y, d / 2 + 0.036);
  }
}

function buildSofa(g, def, mats) {
  const { w, d, h } = def;
  const fab = mats.fabric, fab2 = mats.fabricLight;
  part(g, BOX(w, 0.34, d), fab, 0, 0.24, 0);
  part(g, BOX(w, h - 0.34, 0.24), fab, 0, 0.34 + (h - 0.34) / 2, -d / 2 + 0.12);
  for (const sx of [-1, 1]) {
    part(g, BOX(0.2, 0.58, d), fab, sx * (w / 2 - 0.1), 0.3, 0);
    part(g, BOX(0.12, 0.12, 0.12), mats.darkMetal, sx * (w / 2 - 0.12), 0.07, d / 2 - 0.14);
    part(g, BOX(0.12, 0.12, 0.12), mats.darkMetal, sx * (w / 2 - 0.12), 0.07, -d / 2 + 0.14);
  }
  // Seat and back cushions.
  for (const sx of [-1, 1]) {
    part(g, BOX(w * 0.42, 0.15, d * 0.66), fab2, sx * w * 0.23, 0.485, 0.07);
    part(g, BOX(w * 0.42, 0.42, 0.16), fab2, sx * w * 0.23, 0.73, -d / 2 + 0.26, -0.1);
  }
  part(g, BOX(0.36, 0.3, 0.12), mats.teamPillow, -w * 0.28, 0.7, -d * 0.12, -0.25, 0, 0.15);
}

function buildBarrel(g, def, mats) {
  const { w, h } = def;
  const r = w / 2;
  const bodyMat = def.metal ? mats.barrelBlue : mats.barrelRed;
  part(g, CYL(r * 0.95, r, h, 16), bodyMat, 0, h / 2, 0);
  for (const y of [h * 0.22, h * 0.55, h * 0.86]) part(g, CYL(r * 1.02, r * 1.02, 0.055, 16), mats.darkMetal, 0, y, 0);
  part(g, CYL(r * 0.94, r * 0.94, 0.03, 16), mats.darkMetal, 0, h + 0.005, 0);
  part(g, CYL(0.07, 0.07, 0.04, 8), mats.steel, r * 0.45, h + 0.035, 0);
}

const BUILDERS = {
  crate: buildCrate,
  barrier: buildBarrier,
  planter: buildPlanter,
  reception: buildReception,
  table: buildTable,
  labBench: buildLabBench,
  desk: buildDesk,
  console: buildConsole,
  server: buildServer,
  shelf: buildShelf,
  vending: buildVending,
  locker: buildLocker,
  cabinet: buildCabinet,
  sofa: buildSofa,
  barrel: buildBarrel,
};

export function propColliderHeight(def) {
  return def.h + (def.stack ? 0.55 : 0);
}

export function createPropMesh(def, mats) {
  const g = new THREE.Group();
  g.name = `prop_${def.kind}`;
  const builder = BUILDERS[def.kind] || buildCrate;
  builder(g, def, mats);
  return g;
}
