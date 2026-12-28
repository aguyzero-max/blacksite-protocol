// ============================================================================
// BLACKSITE PROTOCOL — Arena construction, destructible panels, nav & queries
// ============================================================================
// World responsibilities:
//   • Build the 3-level annex from mapData (instanced floors/ceilings, PBR
//     walls, props, stairs, railings, doors, lighting fixtures, set dressing).
//   • Own all collision AABBs and ray queries (bullets, line-of-sight, bots).
//   • Manage destructible panels, reinforcements, barricades and visual swaps.
//   • Build a waypoint navigation graph and run A* for bot movement.
// ============================================================================
import * as THREE from 'three';
import {
  BUILDING, LEVEL_Y, ROOF_Y, SLAB, WALL_H, CELL, COLS, ROWS, APRON, LEVELS,
  LEVEL_HOLES, cellExists, RAMPS, WALL_RUNS, PROPS, SITES, NAV_NODES, NAV_LINKS,
  NAV_NODE_BY_NAME, FLOOR_H,
} from '../data/mapData.js';
import {
  generateTextureLibrary, makeSiteMarkerTexture, makeLabelTexture, mulberry32,
} from './textures.js';
import { createPropMesh, propColliderHeight } from './props.js';
import { SpatialGrid, rayAABB, clamp } from './physics.js';

const WALL_TEX_NAMES = ['concrete', 'concreteExt', 'drywall', 'steel', 'reinforced', 'wood', 'floorTile', 'carpet', 'asphalt', 'ceiling'];

function std(set, opts = {}) {
  const { normalScale = 1, ...rest } = opts;
  const m = new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap,
    roughness: 1, metalness: 0, ...rest,
  });
  m.normalScale.set(normalScale, normalScale);
  return m;
}

function cloneSet(set, rx, ry) {
  const m = set.map.clone(); m.repeat.set(rx, ry); m.needsUpdate = true;
  const n = set.normalMap.clone(); n.repeat.set(rx, ry); n.needsUpdate = true;
  const r = set.roughnessMap.clone(); r.repeat.set(rx, ry); r.needsUpdate = true;
  return { map: m, normalMap: n, roughnessMap: r };
}

const ceilColor = (hex, mul = 2.2) => new THREE.Color(hex).multiplyScalar(mul);

export class World {
  constructor(scene, glbs = {}, { aniso = 4 } = {}) {
    this.scene = scene;
    this.glbs = glbs;
    this.root = new THREE.Group();
    this.root.name = 'world';
    scene.add(this.root);

    this.aniso = aniso;
    this.panels = [];        // wall panels + active barricades
    this.wallPanels = [];    // original wall panels only (for resets/targeting)
    this.doors = [];         // door anchors (two per 4 m grand entrance)
    this.colliders = [];
    this.floorBoxes = [];    // ray blockers for floors / ceilings / ground
    this.grid = new SpatialGrid(4);
    this.indexDirty = true;
    this.navDirty = true;
    this.nav = { nodes: [], adj: [] };
    this.lightFixtures = [];
    this.holoSprites = [];
    this._panelSeq = 0;
    this._doorSeq = 0;
    this._frameSeq = 0;

    // Hooks assigned by the game layer.
    this.onPanelDestroyed = null;
    this.onPanelReinforced = null;
    this.onPanelDamaged = null;

    this._buildMaterials();
    this.build();
  }

  // ---------------------------------------------------------------- materials
  _buildMaterials() {
    const T = this.T = generateTextureLibrary(this.aniso);
    const M = this.mats = {};

    M.concrete = std(T.concrete, { envMapIntensity: 0.55, normalScale: 1.05 });
    M.concreteExt = std(T.concreteExt, { envMapIntensity: 0.62, normalScale: 1.15 });
    M.drywall = std(T.drywall, { envMapIntensity: 0.32, normalScale: 0.85 });
    M.steel = std(T.steel, { envMapIntensity: 1.15, metalness: 0.86, normalScale: 1.0 });
    M.reinforced = std(T.reinforced, { envMapIntensity: 1.25, metalness: 0.88, color: 0xb8c4cf });
    M.reinforcedLive = std(T.reinforced, {
      envMapIntensity: 1.3, metalness: 0.86, color: 0xa9c9ef,
      emissive: 0x1d7fd6, emissiveIntensity: 1.9,
    });
    M.wood = std(T.wood, { envMapIntensity: 0.4, normalScale: 1.05 });
    M.floorTile = std(T.floorTile, { envMapIntensity: 0.95, metalness: 0.05, normalScale: 0.75 });
    M.carpet = std(T.carpet, { envMapIntensity: 0.15, normalScale: 0.9 });
    M.asphalt = std(T.asphalt, { envMapIntensity: 0.28, normalScale: 1.1 });
    M.ceiling = std(T.ceiling, { envMapIntensity: 0.32, normalScale: 0.6 });
    M.apron = std(cloneSet(T.asphalt, 13, 10), { envMapIntensity: 0.35, normalScale: 1.1, color: 0xb9bfc4 });
    M.ground = std(cloneSet(T.asphalt, 46, 46), { envMapIntensity: 0.25, color: 0x5e666d });
    M.roofMat = std(cloneSet(T.asphalt, 9, 7), { envMapIntensity: 0.3, color: 0x6f7880 });

    // Solid colour / custom PBR helpers.
    const solid = (color, metalness, roughness, extra = {}) => new THREE.MeshStandardMaterial({ color, metalness, roughness, envMapIntensity: 1.0, ...extra });
    M.darkMetal = solid(0x1b2229, 0.82, 0.38);
    M.steelDark = solid(0x303a43, 0.85, 0.36);
    M.steelLight = solid(0xa9b6c1, 0.9, 0.3);
    M.brass = solid(0xb58a45, 0.85, 0.32);
    M.crateWood = std(T.wood, { color: 0xe2c9a0, envMapIntensity: 0.35 });
    M.crateFrame = solid(0x3d2b1c, 0.1, 0.82);
    M.crateMetal = solid(0x46545f, 0.72, 0.42);
    M.crateMetalDark = solid(0x222b33, 0.82, 0.36);
    M.darkStone = solid(0x24282d, 0.25, 0.32);
    M.deskWood = std(T.wood, { color: 0xa98760, envMapIntensity: 0.4 });
    M.hazard = solid(0xd39a27, 0.25, 0.5, { emissive: 0x3b2500, emissiveIntensity: 0.4 });
    M.barrier = std(cloneSet(T.concrete, 1, 1), { color: 0xb3b6b2, envMapIntensity: 0.45 });
    M.reflector = solid(0xff9f2e, 0.2, 0.3, { emissive: 0xff7a10, emissiveIntensity: 1.4 });
    M.soil = solid(0x2a2118, 0.0, 0.95);
    M.foliage = solid(0x3e6b3c, 0.0, 0.85, { flatShading: true });
    M.foliageDark = solid(0x274a30, 0.0, 0.88, { flatShading: true });
    M.paper = solid(0xe6dfce, 0.0, 0.85);
    M.ceramic = solid(0xd9dee0, 0.0, 0.28);
    M.cabinet = solid(0x3b4652, 0.55, 0.48);
    M.lockerDoor = solid(0x5a6672, 0.68, 0.42);
    M.serverFace = solid(0x161e27, 0.6, 0.45);
    M.shelfBoard = solid(0x4c5660, 0.5, 0.5);
    M.labTop = solid(0xd7dde0, 0.2, 0.28);
    M.labDevice = solid(0xcdd4d9, 0.35, 0.36);
    M.labGlass = new THREE.MeshPhysicalMaterial({ color: 0xa9e6ff, metalness: 0, roughness: 0.08, transparent: true, opacity: 0.45, envMapIntensity: 1.3, clearcoat: 1 });
    M.fabric = solid(0x2d3b48, 0.0, 0.95);
    M.fabricLight = solid(0x3c5062, 0.0, 0.92);
    M.teamPillow = solid(0xc27a3a, 0.0, 0.9);
    M.barrelRed = solid(0xa4372c, 0.55, 0.42);
    M.barrelBlue = solid(0x2f5c8f, 0.55, 0.42);
    M.bookA = solid(0x7d3b38, 0.05, 0.75);
    M.bookB = solid(0x2f5b76, 0.05, 0.75);
    M.bookC = solid(0xc39c4a, 0.05, 0.75);
    M.bookD = solid(0x486b4a, 0.05, 0.75);

    // Emissive screens / LEDs (toneMapped false so bloom picks them up).
    const emis = (hex, mul = 1.7) => new THREE.MeshBasicMaterial({ color: ceilColor(hex, mul), toneMapped: false });
    M.screenCyan = emis(0x52c8ff, 1.45);
    M.screenWarm = emis(0xffb35c, 1.35);
    M.ledGreen = emis(0x4dff9a, 2.2);
    M.ledCyan = emis(0x50d8ff, 2.2);
    M.ledAmber = emis(0xffab3d, 2.2);
    M.fixtureWarm = emis(0xffe2bd, 2.6);
    M.fixtureNeutral = emis(0xfff3e2, 2.5);
    M.fixtureCool = emis(0xd3ebff, 2.6);
    M.fixtureAtrium = emis(0xffe6c4, 3.2);
    M.fixtureExterior = emis(0xffc27d, 2.8);

    M.glass = new THREE.MeshPhysicalMaterial({
      color: 0x9ccbe8, metalness: 0.0, roughness: 0.06, transparent: true, opacity: 0.3,
      envMapIntensity: 1.5, clearcoat: 1.0, clearcoatRoughness: 0.04, side: THREE.DoubleSide, depthWrite: false,
    });
    M.railGlass = new THREE.MeshPhysicalMaterial({
      color: 0xa9d8ee, metalness: 0.0, roughness: 0.05, transparent: true, opacity: 0.2,
      envMapIntensity: 1.4, clearcoat: 1.0, side: THREE.DoubleSide, depthWrite: false,
    });
    M.skylight = new THREE.MeshPhysicalMaterial({
      color: 0xbfe0ff, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.22,
      envMapIntensity: 1.4, side: THREE.DoubleSide, depthWrite: false,
      emissive: 0x1a2c48, emissiveIntensity: 0.8,
    });
    M.barricadeWood = std(T.wood, { color: 0xc7a578, envMapIntensity: 0.35, normalScale: 1.2 });
  }

  // ------------------------------------------------------------------- build
  build() {
    this._buildFloorsAndCeilings();
    this._buildWalls();
    this._buildRamps();
    this._buildProps();
    this._buildSites();
    this._buildFixtures();
    this._buildExterior();
    this.ensureIndex();
    this.buildNav();
  }

  _buildFloorsAndCeilings() {
    const dummy = new THREE.Object3D();
    const tileGeo = new THREE.BoxGeometry(CELL, SLAB, CELL);
    const ceilGeo = new THREE.PlaneGeometry(CELL - 0.02, CELL - 0.02);

    const carpetCells = (level, cx, cz) => {
      const { x, z } = { x: -18 + cx * 2 + 1, z: -14 + cz * 2 + 1 };
      if (level === 0) return (x > -8 && x < 4 && z > -14 && z < -4) || (x > -18 && x < -8 && z > -8 && z < -4);
      if (level === 1) return (x > 4 && x < 14 && z > -12 && z < -4) || (x > 6 && x < 14 && z > -4 && z < 4);
      if (level === 2) return (x > -14 && x < -4 && z > -10 && z < -2) || (x > 4 && x < 12 && z > -12 && z < -2);
      return false;
    };

    for (let level = 0; level < LEVELS; level++) {
      const tileList = [], carpetList = [], ceilList = [];
      for (let cz = 0; cz < ROWS; cz++) for (let cx = 0; cx < COLS; cx++) {
        const x = -18 + cx * 2 + 1, z = -14 + cz * 2 + 1;
        if (cellExists(level, cx, cz)) {
          if (carpetCells(level, cx, cz)) carpetList.push([x, z]); else tileList.push([x, z]);
          this.floorBoxes.push(new THREE.Box3(
            new THREE.Vector3(x - 1, LEVEL_Y[level] - SLAB, z - 1),
            new THREE.Vector3(x + 1, LEVEL_Y[level], z + 1),
          ));
        }
        // Ceiling panels: sit under the slab above (roof for level 2).
        let hasCeil = false;
        if (level < LEVELS - 1) hasCeil = cellExists(level + 1, cx, cz);
        else hasCeil = !(cx === 8 || cx === 9) || !(cz === 9 || cz === 10 || cz === 11); // skylight opening
        if (hasCeil) ceilList.push([x, z]);
        // Roof bullet blocker boxes (all cells) for the top slab.
        if (level === LEVELS - 1) {
          this.floorBoxes.push(new THREE.Box3(
            new THREE.Vector3(x - 1, ROOF_Y - SLAB, z - 1),
            new THREE.Vector3(x + 1, ROOF_Y, z + 1),
          ));
        }
      }
      const makeFloorInstances = (list, mat) => {
        if (!list.length) return;
        const inst = new THREE.InstancedMesh(tileGeo, mat, list.length);
        list.forEach(([x, z], i) => {
          dummy.position.set(x, LEVEL_Y[level] - SLAB / 2, z);
          dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.receiveShadow = true; inst.castShadow = true;
        inst.instanceMatrix.needsUpdate = true;
        inst.name = `floor_L${level}_${mat === this.mats.carpet ? 'carpet' : 'tile'}`;
        this.root.add(inst);
      };
      makeFloorInstances(tileList, this.mats.floorTile);
      makeFloorInstances(carpetList, this.mats.carpet);

      // Ceiling instanced planes facing down.
      if (ceilList.length) {
        const inst = new THREE.InstancedMesh(ceilGeo, this.mats.ceiling, ceilList.length);
        const ceilY = (level === LEVELS - 1 ? ROOF_Y : LEVEL_Y[level + 1]) - SLAB - 0.006;
        ceilList.forEach(([x, z], i) => {
          dummy.position.set(x, ceilY, z);
          dummy.rotation.set(Math.PI / 2, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
          inst.setMatrixAt(i, dummy.matrix);
        });
        inst.receiveShadow = true;
        inst.instanceMatrix.needsUpdate = true;
        inst.name = `ceiling_L${level}`;
        this.root.add(inst);
      }
    }

    // Roof slabs around the atrium skylight opening (x -2.2..2.2, z 3.8..10.2).
    const roofY = ROOF_Y - SLAB / 2;
    const roofBoxes = [
      { x: (-18 - 2.2) / 2, z: 0, w: 15.8, d: 28 },
      { x: (18 + 2.2) / 2, z: 0, w: 15.8, d: 28 },
      { x: 0, z: (-14 + 3.8) / 2, w: 4.4, d: 17.8 },
      { x: 0, z: (14 + 10.2) / 2, w: 4.4, d: 3.8 },
    ];
    for (const r of roofBoxes) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(r.w, SLAB, r.d), this.mats.roofMat);
      m.position.set(r.x, roofY, r.z); m.receiveShadow = true; m.castShadow = true;
      this.root.add(m);
    }
    // Parapet.
    const parH = 0.55, parT = 0.28, parY = ROOF_Y + parH / 2;
    for (const [x, z, w, d] of [[0, -14 + parT / 2, 36, parT], [0, 14 - parT / 2, 36, parT], [-18 + parT / 2, 0, parT, 28], [18 - parT / 2, 0, parT, 28]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, parH, d), this.mats.concreteExt);
      m.position.set(x, parY, z); m.castShadow = true; m.receiveShadow = true; this.root.add(m);
    }
    // Skylight glazing + bars.
    const sky = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.05, 6.4), this.mats.skylight);
    sky.position.set(0, ROOF_Y + 0.06, 7.0); this.root.add(sky);
    for (let i = 0; i <= 4; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 6.4), this.mats.darkMetal);
      b.position.set(-2.2 + i * 1.1, ROOF_Y + 0.1, 7.0); this.root.add(b);
    }
    for (let i = 0; i <= 3; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.1, 0.08), this.mats.darkMetal);
      b.position.set(0, ROOF_Y + 0.09, 3.8 + i * 2.133); this.root.add(b);
    }

    // Halo ring pendant suspended in the atrium.
    const ringMat = new THREE.MeshBasicMaterial({ color: ceilColor(0xffd9a8, 2.6), toneMapped: false });
    for (const [r, y] of [[1.55, 6.35], [1.05, 6.75]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.045, 10, 64), ringMat);
      ring.rotation.x = Math.PI / 2; ring.position.set(0, y, 7.0); this.root.add(ring);
    }
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI / 2 + Math.PI / 4;
      const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 4.0, 5), this.mats.darkMetal);
      cable.position.set(Math.cos(a) * 1.55, 8.35, 7.0 + Math.sin(a) * 1.55);
      this.root.add(cable);
    }
    this.lightFixtures.push({ pos: new THREE.Vector3(0, 6.1, 7.0), color: new THREE.Color(0xffe2c0), intensity: 85, distance: 19 });

    // Exterior ground: apron slab + huge under-plane + hazard paint.
    const apronMesh = new THREE.Mesh(new THREE.BoxGeometry(APRON.maxX - APRON.minX, 0.14, APRON.maxZ - APRON.minZ), this.mats.apron);
    apronMesh.position.set((APRON.minX + APRON.maxX) / 2, -0.07, (APRON.minZ + APRON.maxZ) / 2);
    apronMesh.receiveShadow = true; this.root.add(apronMesh);
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), this.mats.ground);
    outer.rotation.x = -Math.PI / 2; outer.position.y = -0.15; outer.receiveShadow = true; this.root.add(outer);
    this.floorBoxes.push(new THREE.Box3(new THREE.Vector3(APRON.minX, -0.5, APRON.minZ), new THREE.Vector3(APRON.maxX, 0, APRON.maxZ)));
    this.floorBoxes.push(new THREE.Box3(new THREE.Vector3(-60, -0.7, -60), new THREE.Vector3(60, -0.15, 60)));
    // Painted entry hazard lines.
    const paint = new THREE.MeshBasicMaterial({ color: 0xd6a336, toneMapped: false });
    for (const [x, z, w, d] of [[-3.0, 14.6, 0.12, 1.1], [3.0, 14.6, 0.12, 1.1], [-3.0, 15.9, 2.2, 0.1], [3.0, 15.9, 2.2, 0.1]]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), paint);
      p.rotation.x = -Math.PI / 2; p.position.set(x, 0.012, z); this.root.add(p);
    }
  }

  // -------------------------------------------------------------------- walls
  _isExterior(axis, at) {
    return (axis === 'x' && (at === BUILDING.minZ || at === BUILDING.maxZ)) ||
           (axis === 'z' && (at === BUILDING.minX || at === BUILDING.maxX));
  }

  _buildWalls() {
    for (const run of WALL_RUNS) {
      const exterior = this._isExterior(run.axis, run.at);
      for (const chunk of run.chunks) {
        const [from, to, type] = chunk;
        if (type === 'door') {
          this._addDoorFrameAndAnchors(run.level, run.axis, run.at, from, to);
          continue;
        }
        for (let a = from; a < to; a += 2) {
          this._addWallPanel(run.level, run.axis, run.at, a, Math.min(to, a + 2), type, exterior);
        }
      }
    }
  }

  _addWallPanel(level, axis, at, from, to, type, exterior) {
    const baseY = LEVEL_Y[level];
    const len = to - from;
    const thick = type === 'rail' ? 0.12 : type === 'hard' ? 0.24 : 0.2;
    const collH = type === 'rail' ? 1.06 : WALL_H;
    const centerAlong = (from + to) / 2;
    const pos = axis === 'x' ? new THREE.Vector3(centerAlong, baseY, at) : new THREE.Vector3(at, baseY, centerAlong);

    const panel = {
      id: 'p' + (++this._panelSeq), kind: 'wall', isBarricade: false, type, level, axis, at, from, to, len,
      centerAlong, baseY, height: WALL_H, thickness: thick, baseThickness: thick,
      center: pos.clone(), hp: type === 'glass' ? 35 : type === 'soft' ? 100 : 9999,
      reinforced: false, electrified: false, destroyed: false, overlay: null, mesh: null, collider: null,
      exterior,
    };
    panel.maxHp = panel.hp;
    panel.mesh = this._createPanelMesh(panel);
    this.root.add(panel.mesh);

    const aabb = this._computePanelAABB(panel, thick, collH);
    panel.baseAABB = aabb.clone();
    const col = {
      aabb, active: true, blocksMove: true, blocksBullet: true, blocksSight: true,
      kind: type === 'rail' ? 'rail' : 'panel', ref: panel, runtime: false,
    };
    panel.collider = col;
    this.colliders.push(col);
    this.panels.push(panel);
    this.wallPanels.push(panel);
  }

  _computePanelAABB(panel, thick, collH) {
    if (panel.axis === 'x') {
      return new THREE.Box3(
        new THREE.Vector3(panel.from, panel.baseY, panel.at - thick / 2),
        new THREE.Vector3(panel.to, panel.baseY + collH, panel.at + thick / 2),
      );
    }
    return new THREE.Box3(
      new THREE.Vector3(panel.at - thick / 2, panel.baseY, panel.from),
      new THREE.Vector3(panel.at + thick / 2, panel.baseY + collH, panel.to),
    );
  }

  _createPanelMesh(panel) {
    const g = new THREE.Group();
    g.name = `panel_${panel.id}_${panel.type}`;
    g.position.copy(panel.center);
    g.rotation.y = panel.axis === 'x' ? 0 : Math.PI / 2;
    const { len, height, thickness: thick, type } = panel;
    const add = (geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, cast = true, receive = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
      m.castShadow = cast; m.receiveShadow = receive;
      g.add(m); return m;
    };

    if (type === 'hard') {
      add(new THREE.BoxGeometry(len, height, thick), panel.exterior ? this.mats.concreteExt : this.mats.concrete, 0, height / 2, 0);
    } else if (type === 'soft') {
      add(new THREE.BoxGeometry(len, height, thick), this.mats.drywall, 0, height / 2, 0);
      // Timber baseboard on both faces makes drywall panels easy to read as breachable.
      for (const sz of [-1, 1]) {
        add(new THREE.BoxGeometry(len, 0.16, 0.035), this.mats.crateFrame, 0, 0.08, sz * (thick / 2 + 0.018));
        add(new THREE.BoxGeometry(len - 0.04, 0.075, 0.022), this.mats.crateFrame, 0, height - 0.045, sz * (thick / 2 + 0.012));
      }
      // Vertical studs at the panel edges.
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.085, height, thick + 0.025), this.mats.crateFrame, sx * (len / 2 - 0.045), height / 2, 0);
    } else if (type === 'glass') {
      const wallMat = panel.exterior ? this.mats.concreteExt : this.mats.concrete;
      const sillH = 0.86, headerY = 2.56;
      add(new THREE.BoxGeometry(len, sillH, thick), wallMat, 0, sillH / 2, 0);
      add(new THREE.BoxGeometry(len, height - headerY, thick), wallMat, 0, headerY + (height - headerY) / 2, 0);
      // Window frame.
      const frameMat = this.mats.steelDark;
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.085, headerY - sillH, thick + 0.02), frameMat, sx * (len / 2 - 0.045), (headerY + sillH) / 2, 0);
      add(new THREE.BoxGeometry(len, 0.065, thick + 0.03), frameMat, 0, sillH + 0.02, 0);
      add(new THREE.BoxGeometry(len, 0.065, thick + 0.03), frameMat, 0, headerY - 0.02, 0);
      add(new THREE.BoxGeometry(0.05, headerY - sillH - 0.08, thick * 0.65), frameMat, 0, (headerY + sillH) / 2, 0);
      const pane = add(new THREE.BoxGeometry(len - 0.16, headerY - sillH - 0.12, 0.025), this.mats.glass, 0, (headerY + sillH) / 2, 0, 0, 0, 0, false, false);
      pane.renderOrder = 2;
    } else if (type === 'rail') {
      const pane = add(new THREE.BoxGeometry(len - 0.1, 0.8, 0.028), this.mats.railGlass, 0, 0.56, 0, 0, 0, 0, false, false);
      pane.renderOrder = 2;
      add(new THREE.BoxGeometry(len, 0.06, 0.095), this.mats.steelDark, 0, 1.03, 0);
      add(new THREE.BoxGeometry(len, 0.08, 0.1), this.mats.steelDark, 0, 0.06, 0);
      for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.06, 1.06, 0.075), this.mats.steelDark, sx * (len / 2 - 0.04), 0.53, 0);
    }

    // Cache original materials for potential state swaps on overlays? (only overlays change).
    return g;
  }

  _addDoorFrameAndAnchors(level, axis, at, from, to) {
    const baseY = LEVEL_Y[level];
    // One frame per opening (including a mid post for wide double openings).
    const frame = new THREE.Group();
    frame.position.set(axis === 'x' ? 0 : at, baseY, axis === 'x' ? at : 0);
    frame.rotation.y = axis === 'x' ? 0 : Math.PI / 2;
    if (from !== undefined) {
      const len = to - from;
      const mid = (from + to) / 2;
      const localX = axis === 'x' ? 0 : 0; // frame positioned separately below
      frame.position.set(axis === 'x' ? mid : at, baseY, axis === 'x' ? at : mid);
      const fm = this.mats.steelDark;
      const posts = [from, to];
      if (len > 2.2) posts.push(mid);
      for (const p of posts) {
        const x = axis === 'x' ? (p - mid) : (p - mid);
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, WALL_H, 0.3), fm);
        m.position.set(x, WALL_H / 2, 0); m.castShadow = true; m.receiveShadow = true; frame.add(m);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(len + 0.12, 0.16, 0.3), fm);
      lintel.position.set(0, WALL_H - 0.08, 0); lintel.castShadow = true; frame.add(lintel);
      const threshold = new THREE.Mesh(new THREE.BoxGeometry(len, 0.02, 0.32), this.mats.steel);
      threshold.position.set(0, 0.012, 0); threshold.receiveShadow = true; frame.add(threshold);
      this.root.add(frame);
    }
    for (let a = from; a < to; a += 2) {
      const door = {
        id: 'door' + (++this._doorSeq), level, axis, at, from: a, to: Math.min(to, a + 2),
        baseY, barricade: null,
        center: axis === 'x' ? new THREE.Vector3((a + a + 2) / 2, baseY, at) : new THREE.Vector3(at, baseY, (a + a + 2) / 2),
      };
      this.doors.push(door);
    }
  }

  // -------------------------------------------------------------------- ramps
  _buildRamps() {
    const treadMat = std(cloneSet(this.T.steel, 2, 4), { color: 0x87919b, metalness: 0.75, envMapIntensity: 1.0, normalScale: 1.2 });
    const stripMat = new THREE.MeshStandardMaterial({ color: 0xd2a130, metalness: 0.2, roughness: 0.6, emissive: 0x3a2500, emissiveIntensity: 0.3 });
    for (const r of RAMPS) {
      const L = Math.abs(r.zTop - r.zBottom);
      const rise = r.yHigh - r.yLow;
      const slopeLen = Math.hypot(L, rise);
      const angle = Math.atan2(rise, L);
      const risingNorth = r.zTop < r.zBottom;
      const g = new THREE.Group();
      g.position.set((r.xMin + r.xMax) / 2, (r.yLow + r.yHigh) / 2, (r.zBottom + r.zTop) / 2);
      g.rotation.x = risingNorth ? angle : -angle;
      const thickness = 0.18;
      const width = r.xMax - r.xMin;
      const slope = new THREE.Mesh(new THREE.BoxGeometry(width, thickness, slopeLen), treadMat);
      slope.position.y = -thickness / 2; slope.castShadow = true; slope.receiveShadow = true; g.add(slope);
      // Anti-slip / step edge strips along the surface.
      const strips = Math.floor(L / 0.55);
      for (let i = 1; i < strips; i++) {
        const z = -slopeLen / 2 + (i / strips) * slopeLen;
        const st = new THREE.Mesh(new THREE.BoxGeometry(width - 0.1, 0.018, 0.06), stripMat);
        st.position.set(0, 0.009, z); st.receiveShadow = true; g.add(st);
      }
      // Side stringers.
      for (const sx of [-1, 1]) {
        const sb = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.24, slopeLen), this.mats.steelDark);
        sb.position.set(sx * (width / 2 - 0.045), -0.11, 0); g.add(sb);
      }
      this.root.add(g);
    }
  }

  // -------------------------------------------------------------------- props
  _buildProps() {
    for (const def of PROPS) {
      const baseY = LEVEL_Y[def.level];
      const rot = ((def.rot || 0) / 90) * Math.PI / 2;
      const mesh = createPropMesh(def, this.mats);
      mesh.position.set(def.x, baseY, def.z);
      mesh.rotation.y = rot;
      mesh.updateMatrixWorld(true);
      this.root.add(mesh);

      const swapped = (def.rot || 0) % 180 !== 0;
      const hw = (swapped ? def.d : def.w) / 2;
      const hd = (swapped ? def.w : def.d) / 2;
      const totalH = propColliderHeight(def);
      const aabb = new THREE.Box3(
        new THREE.Vector3(def.x - hw, baseY, def.z - hd),
        new THREE.Vector3(def.x + hw, baseY + totalH, def.z + hd),
      );
      const col = {
        aabb, active: true, blocksMove: true, blocksBullet: true, blocksSight: true,
        kind: 'prop', ref: { kind: def.kind, level: def.level, x: def.x, z: def.z }, runtime: false,
      };
      this.colliders.push(col);
    }
  }

  // ---------------------------------------------------------- sites & signage
  _buildSites() {
    for (const site of SITES) {
      const baseY = LEVEL_Y[site.level];
      const tex = makeSiteMarkerTexture(site.id, site.color, site.name);
      const mat = new THREE.MeshBasicMaterial({
        map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
        toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2,
      });
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), mat);
      decal.rotation.x = -Math.PI / 2;
      decal.position.set(site.plant.x, baseY + 0.018, site.plant.z);
      decal.renderOrder = 3;
      this.root.add(decal);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9, toneMapped: false,
      }));
      halo.scale.set(1.3, 1.3, 1);
      halo.position.set(site.plant.x, baseY + 2.5, site.plant.z);
      halo.renderOrder = 4;
      this.root.add(halo);
      this.holoSprites.push({ sprite: halo, baseY: baseY + 2.5, phase: site.id === 'A' ? 0 : 1.7 });
    }
  }

  _addSign(lines, { x, y, z, rotY = 0, w = 1.9, h = 0.46, color = '#9fe6ff', font = '700 52px "Arial Narrow", Arial, sans-serif', width = 512, height = 128 } = {}) {
    const tex = makeLabelTexture(lines, { color, font, width, height, bg: 'rgba(5,10,15,0.9)' });
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z); m.rotation.y = rotY;
    this.root.add(m);
    return m;
  }

  _buildFixtures() {
    // Emissive ceiling fixture meshes live everywhere; only the 6 nearest emit
    // real dynamic light via the engine's pooled PointLights.
    const mkFixtureMat = (mat) => mat;
    const fixtures = [
      // level 0
      [0, 6.8, 0, 'warm', 52, 13], [0, 11.6, 0, 'warm', 46, 12], [10.0, 0.0, 0, 'warm', 58, 14, 0xffd29a],
      [-2.0, -8.6, 0, 'cool', 52, 13], [-11.5, 5.0, 0, 'warm', 50, 13], [-11.5, 10.8, 0, 'warm', 46, 12],
      [8.5, -8.6, 0, 'neutral', 44, 12], [15.0, -12.0, 0, 'neutral', 36, 11], [11.0, 8.0, 0, 'neutral', 46, 13],
      [15.2, 12.0, 0, 'warm', 36, 11], [-12.4, -10.5, 0, 'cool', 36, 11], [-12.4, -5.8, 0, 'warm', 42, 11],
      // level 1
      [-9.0, -2.4, 1, 'cool', 64, 14, 0xbfe0ff], [-8.0, 6.6, 1, 'warm', 44, 13], [0.0, 11.6, 1, 'warm', 46, 13],
      [10.0, 0.0, 1, 'neutral', 50, 13], [9.0, -8.2, 1, 'warm', 46, 13], [16.0, 6.6, 1, 'neutral', 38, 12],
      [0.0, -13.0, 1, 'cool', 34, 11], [11.4, 10.4, 1, 'warm', 36, 12],
      // level 2
      [-9.0, -6.0, 2, 'warm', 54, 13], [8.0, -6.8, 2, 'cool', 50, 13], [11.4, 7.6, 2, 'warm', 42, 13],
      [-8.4, 6.6, 2, 'warm', 46, 13], [-9.0, 11.4, 2, 'warm', 38, 12], [0.0, 0.0, 2, 'neutral', 44, 13],
      [-16.0, 1.0, 2, 'cool', 32, 11], [16.0, 8.8, 2, 'cool', 32, 11],
    ];
    const colorHex = { warm: 0xffd6a6, neutral: 0xfff0dd, cool: 0xcfe6ff };
    for (const f of fixtures) {
      const [x, z, level, kind, intensity, distance, customHex] = f;
      const ceilY = (level === LEVELS - 1 ? ROOF_Y : LEVEL_Y[level + 1]) - SLAB - 0.028;
      const mat = kind === 'warm' ? this.mats.fixtureWarm : kind === 'cool' ? this.mats.fixtureCool : this.mats.fixtureNeutral;
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.045, 0.32), this.mats.darkMetal);
      housing.position.set(x, ceilY + 0.015, z); this.root.add(housing);
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.03, 0.22), mat);
      lamp.position.set(x, ceilY - 0.015, z); this.root.add(lamp);
      this.lightFixtures.push({
        pos: new THREE.Vector3(x, LEVEL_Y[level] + WALL_H - 0.45, z),
        color: new THREE.Color(customHex ?? colorHex[kind]), intensity, distance,
      });
    }
    // Exterior entrance + perimeter lights.
    const ext = [
      { pos: new THREE.Vector3(0, 3.35, 15.4), color: new THREE.Color(0xffbe7a), intensity: 58, distance: 17 },
      { pos: new THREE.Vector3(-9, 3.0, 16.0), color: new THREE.Color(0xffc78a), intensity: 32, distance: 14 },
      { pos: new THREE.Vector3(12, 3.0, 16.2), color: new THREE.Color(0xffc78a), intensity: 32, distance: 14 },
      { pos: new THREE.Vector3(0, 3.2, -16.5), color: new THREE.Color(0xffc78a), intensity: 30, distance: 14 },
      { pos: new THREE.Vector3(-21, 3.2, 0), color: new THREE.Color(0xa8ccff), intensity: 28, distance: 14 },
      { pos: new THREE.Vector3(21, 3.2, 0), color: new THREE.Color(0xa8ccff), intensity: 28, distance: 14 },
    ];
    this.lightFixtures.push(...ext);

    // Signage.
    this._addSign(['MERIDIAN ANNEX', 'RESEARCH CAMPUS  ·  SECTOR 7'], {
      x: 0, y: 4.72, z: 14.16, rotY: 0, w: 4.8, h: 1.08, color: '#ffcf8a',
      font: '700 92px "Arial Narrow", Arial, sans-serif', width: 1024, height: 230,
    });
    this._addSign(['VAULT  //  SITE A'], { x: 5.86, y: 2.72, z: 1.0, rotY: -Math.PI / 2, color: '#ffcf8a' });
    this._addSign(['BIOTECH LAB  //  SITE B'], { x: -5.86, y: LEVEL_Y[1] + 2.72, z: -3.0, rotY: Math.PI / 2, color: '#9fe6ff' });
    this._addSign(['OPERATIONS'], { x: -5.0, y: 2.72, z: -3.86, rotY: 0, color: '#9fe6ff' });
    this._addSign(['ARCHIVES'], { x: -3.86, y: LEVEL_Y[1] + 2.72, z: -9.0, rotY: Math.PI / 2, color: '#bfd6e6' });
    this._addSign(['EXECUTIVE SUITE'], { x: -3.86, y: LEVEL_Y[2] + 2.72, z: -7.0, rotY: Math.PI / 2, color: '#ffcf8a' });
    this._addSign(['OVERWATCH'], { x: 12.14, y: LEVEL_Y[2] + 2.72, z: -9.0, rotY: Math.PI / 2, color: '#9fe6ff' });
    this._addSign(['WEST WING'], { x: -5.86, y: 2.72, z: 5.0, rotY: Math.PI / 2, color: '#e6d6bd' });
    this._addSign(['SOUTH GALLERY'], { x: 5.86, y: LEVEL_Y[1] + 2.72, z: 7.0, rotY: -Math.PI / 2, color: '#e6d6bd' });
  }

  // ---------------------------------------------------------------- exterior
  _buildExterior() {
    // Glass entrance canopy.
    const metal = this.mats.steelDark;
    const canopyGlass = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.07, 2.5), this.mats.skylight);
    canopyGlass.position.set(0, 3.82, 15.25); canopyGlass.rotation.x = -0.045; this.root.add(canopyGlass);
    for (const z of [14.05, 15.25, 16.45]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(8.7, 0.09, 0.09), metal);
      beam.position.set(0, 3.76 - (z - 14) * 0.045, z); beam.castShadow = true; this.root.add(beam);
    }
    for (const x of [-4.25, 0, 4.25]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.1, 2.55), metal);
      beam.position.set(x, 3.76, 15.25); beam.rotation.x = -0.045; this.root.add(beam);
    }
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.72, 10), metal);
      post.position.set(sx * 4.25, 1.86, 16.35); post.castShadow = true; this.root.add(post);
    }
    const led = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.045, 0.06), this.mats.fixtureExterior);
    led.position.set(0, 3.66, 16.46); this.root.add(led);

    // Perimeter bollards with amber caps.
    for (const [x, z] of [[-5.6, 13.4], [5.6, 13.4], [-9.6, 13.4], [13.4, 13.4], [-13.4, 13.4], [16.6, 13.4]]) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.85, 10), metal);
      b.position.set(x, 0.425, z); b.castShadow = true; this.root.add(b);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.07, 10), this.mats.fixtureExterior);
      cap.position.set(x, 0.82, z); this.root.add(cap);
    }

    // Low street lamps around the apron (visual + fixture).
    const lampPos = [[-23.9, 13.2], [23.9, 12.8], [-23.9, -11.5], [23.9, -10.5], [-12.0, -18.7], [12.0, -18.7]];
    const lampHead = new THREE.MeshBasicMaterial({ color: ceilColor(0xffc27d, 2.6), toneMapped: false });
    for (const [x, z] of lampPos) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 5.2, 8), metal);
      pole.position.set(x, 2.6, z); pole.castShadow = true; this.root.add(pole);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 0.08), metal);
      arm.position.set(x - Math.sign(x) * 0.55, 5.15, z); this.root.add(arm);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.07, 0.2), lampHead);
      head.position.set(x - Math.sign(x) * 1.05, 5.09, z); this.root.add(head);
    }

    // Distant skyline silhouettes: dark towers with lit window maps.
    const winCanvas = document.createElement('canvas'); winCanvas.width = 128; winCanvas.height = 256;
    const wc = winCanvas.getContext('2d');
    wc.fillStyle = '#070b11'; wc.fillRect(0, 0, 128, 256);
    const rnd = mulberry32(991);
    for (let y = 8; y < 250; y += 12) for (let x = 6; x < 122; x += 10) {
      if (rnd() > 0.55) {
        wc.fillStyle = rnd() > 0.8 ? 'rgba(120,200,255,0.85)' : rnd() > 0.5 ? 'rgba(255,205,130,0.85)' : 'rgba(255,232,190,0.5)';
        wc.fillRect(x + 1, y + 1, 6, 6);
      }
    }
    const winTex = new THREE.CanvasTexture(winCanvas); winTex.colorSpace = THREE.SRGBColorSpace;
    winTex.wrapS = winTex.wrapT = THREE.RepeatWrapping; winTex.repeat.set(2, 3);
    const towerMats = [0x0b1119, 0x111823, 0x0d141d].map((color) => new THREE.MeshStandardMaterial({
      color, roughness: 0.75, metalness: 0.1, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.55, envMapIntensity: 0.3,
    }));
    const towerRnd = mulberry32(4242);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + 0.17;
      const rad = 46 + towerRnd() * 34;
      const w = 8 + towerRnd() * 10, d = 8 + towerRnd() * 10, h = 10 + towerRnd() * 26;
      const t = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), towerMats[i % 3]);
      t.position.set(Math.cos(a) * rad, h / 2 - 0.2, Math.sin(a) * rad);
      t.rotation.y = towerRnd() * 0.7;
      this.root.add(t);
      if (i % 3 === 0) {
        const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.35), new THREE.MeshBasicMaterial({ color: ceilColor(0xff4433, 2.8), toneMapped: false }));
        beacon.position.set(t.position.x, h + 0.2, t.position.z); this.root.add(beacon);
      }
    }
  }

  update(dt, time) {
    for (let i = 0; i < this.holoSprites.length; i++) {
      const h = this.holoSprites[i];
      h.sprite.position.y = h.baseY + Math.sin(time * 1.7 + h.phase) * 0.08;
      h.sprite.material.opacity = 0.72 + Math.sin(time * 2.3 + h.phase) * 0.18;
    }
  }

  // ============================================================== COLLIDERS
  ensureIndex() {
    if (!this.indexDirty) return;
    this.grid.rebuild(this.colliders);
    this.indexDirty = false;
  }

  queryColliders(minX, minZ, maxX, maxZ, out = []) {
    this.ensureIndex();
    return this.grid.query(minX, minZ, maxX, maxZ, out);
  }

  addRuntimeCollider(collider) {
    const c = { active: true, blocksMove: true, blocksBullet: true, blocksSight: true, kind: 'gadget', ref: null, runtime: true, ...collider };
    this.colliders.push(c);
    this.indexDirty = true;
    return c;
  }

  removeRuntimeCollider(c) {
    if (!c) return;
    c.active = false;
    const i = this.colliders.indexOf(c);
    if (i >= 0) this.colliders.splice(i, 1);
    this.indexDirty = true;
    this.navDirty = true;
  }

  _removeCollider(c) {
    c.active = false;
    const i = this.colliders.indexOf(c);
    if (i >= 0) this.colliders.splice(i, 1);
    this.indexDirty = true;
  }

  // ================================================================ SUPPORT
  /** Is (x,z) over a 2 m cell that exists on `level`? */
  floorCellAt(level, x, z) {
    if (level < 0 || level >= LEVELS) return false;
    const cx = Math.floor((x - BUILDING.minX) / CELL);
    const cz = Math.floor((z - BUILDING.minZ) / CELL);
    return cellExists(level, cx, cz);
  }

  rampHeightAt(x, z) {
    for (let i = 0; i < RAMPS.length; i++) {
      const r = RAMPS[i];
      if (x >= r.xMin && x <= r.xMax) {
        const zLo = Math.min(r.zBottom, r.zTop), zHi = Math.max(r.zBottom, r.zTop);
        if (z >= zLo && z <= zHi) {
          const t = (z - r.zBottom) / (r.zTop - r.zBottom);
          return r.yLow + (r.yHigh - r.yLow) * t;
        }
      }
    }
    return null;
  }

  inRampFootprint(x, z) {
    for (let i = 0; i < RAMPS.length; i++) {
      const r = RAMPS[i];
      const zLo = Math.min(r.zBottom, r.zTop), zHi = Math.max(r.zBottom, r.zTop);
      if (x >= r.xMin && x <= r.xMax && z >= zLo && z <= zHi) return true;
    }
    return false;
  }

  /** Highest walkable surface at (x,z) that is not above feetLimit. */
  supportAt(x, z, feetLimit = 999) {
    let best = null;
    // Apron / exterior ground.
    if (x >= APRON.minX && x <= APRON.maxX && z >= APRON.minZ && z <= APRON.maxZ && 0 <= feetLimit) best = 0;
    for (let l = 0; l < LEVELS; l++) {
      const y = LEVEL_Y[l];
      if (y > feetLimit) continue;
      if (this.floorCellAt(l, x, z)) {
        if (best === null || y > best) best = y;
      }
    }
    const rh = this.rampHeightAt(x, z);
    if (rh !== null && rh <= feetLimit && (best === null || rh > best)) best = rh;
    return best;
  }

  /** Coarse floor label for footstep audio + minimap. */
  surfaceAt(x, z, level = 0) {
    if (this.inRampFootprint(x, z)) return 'metal';
    if (level === 0 && (x < BUILDING.minX || x > BUILDING.maxX || z < BUILDING.minZ || z > BUILDING.maxZ)) return 'asphalt';
    return 'tile';
  }

  // ================================================================ RAYCASTS
  /**
   * Ray against world geometry. Returns nearest hit descriptor or null.
   * options: maxDist, ignoreTeam, ignoreFloors, ignoreGadgets, ignoreBarricades
   */
  raycast(origin, dir, maxDist = 80, options = {}) {
    this.ensureIndex();
    let best = null, bestDist = maxDist;
    const colliders = this.colliders;
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.active || !c.blocksBullet) continue;
      if (options.ignoreBarricades && c.ref && c.ref.isBarricade) continue;
      if (options.ignoreGadgets && c.kind === 'gadget') continue;
      if (options.ignoreTeam && c.team && c.team === options.ignoreTeam) continue;
      const hit = rayAABB(origin, dir, c.aabb, bestDist);
      if (hit && hit.distance < bestDist) {
        bestDist = hit.distance;
        best = { distance: hit.distance, nx: hit.nx, ny: hit.ny, nz: hit.nz, collider: c, kind: c.kind, ref: c.ref };
      }
    }
    if (!options.ignoreFloors) {
      const boxes = this.floorBoxes;
      for (let i = 0; i < boxes.length; i++) {
        const hit = rayAABB(origin, dir, boxes[i], bestDist);
        if (hit && hit.distance < bestDist) {
          bestDist = hit.distance;
          best = { distance: hit.distance, nx: hit.nx, ny: hit.ny, nz: hit.nz, collider: null, kind: 'floor', ref: null };
        }
      }
    }
    if (best) {
      best.point = new THREE.Vector3(origin.x + dir.x * best.distance, origin.y + dir.y * best.distance, origin.z + dir.z * best.distance);
    }
    return best;
  }

  /** Line-of-sight test used by bots, cameras, flashbangs, traps. */
  hasLineOfSight(from, to, ignoreTeam = null, maxDist = 60) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.01) return true;
    if (dist > maxDist) return false;
    const dir = { x: dx / dist, y: dy / dist, z: dz / dist };
    const hit = this.raycast(from, dir, dist - 0.2, { ignoreTeam, ignoreGadgets: false });
    return !hit;
  }

  /**
   * Ray against destructible wall panels and barricades.
   * filter(panel) decides which panels can be targeted.
   */
  raycastWall(origin, dir, maxDist, filter = null) {
    let best = null, bestDist = maxDist;
    for (let i = 0; i < this.panels.length; i++) {
      const p = this.panels[i];
      if (p.destroyed || !p.collider || !p.collider.active) continue;
      if (p.type === 'rail') continue;
      if (filter && !filter(p)) continue;
      const hit = rayAABB(origin, dir, p.collider.aabb, bestDist);
      if (hit && hit.distance < bestDist) {
        bestDist = hit.distance;
        best = { panel: p, distance: hit.distance, nx: hit.nx, ny: hit.ny, nz: hit.nz,
          point: new THREE.Vector3(origin.x + dir.x * hit.distance, origin.y + dir.y * hit.distance, origin.z + dir.z * hit.distance) };
      }
    }
    return best;
  }

  // ============================================================= DESTRUCTION
  updatePanelCollider(panel) {
    if (!panel.collider) return;
    const collH = panel.type === 'rail' ? 1.06 : WALL_H;
    const thick = panel.reinforced ? panel.baseThickness + 0.16 : panel.baseThickness;
    panel.collider.aabb.copy(this._computePanelAABB(panel, thick, collH));
    this.indexDirty = true;
  }

  reinforcePanel(panel, silent = false) {
    if (!panel || panel.destroyed || panel.isBarricade || panel.type !== 'soft' || panel.reinforced) return false;
    panel.reinforced = true;
    panel.hp = 9999;
    const g = new THREE.Group();
    g.position.copy(panel.center);
    g.rotation.y = panel.axis === 'x' ? 0 : Math.PI / 2;
    const body = new THREE.Mesh(new THREE.BoxGeometry(panel.len - 0.03, WALL_H - 0.04, panel.baseThickness + 0.15), this.mats.reinforced);
    body.position.y = WALL_H / 2; body.castShadow = true; body.receiveShadow = true; g.add(body);
    // Small amber status bolts at the corners.
    for (const sx of [-1, 1]) for (const sy of [0.34, WALL_H - 0.34]) {
      const bolt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.04), this.mats.hazard);
      bolt.position.set(sx * (panel.len / 2 - 0.2), sy, (panel.baseThickness + 0.15) / 2 + 0.02); g.add(bolt);
    }
    panel.overlay = g;
    this.root.add(g);
    this.updatePanelCollider(panel);
    if (!silent) {
      this.navDirty = true;
      this.onPanelReinforced?.(panel);
    }
    return true;
  }

  setPanelElectrified(panel, on) {
    if (!panel) return;
    panel.electrified = on;
    if (panel.overlay) {
      panel.overlay.traverse((o) => {
        if (o.isMesh && o.material === this.mats.reinforced || o.isMesh && o.material === this.mats.reinforcedLive) {
          o.material = on ? this.mats.reinforcedLive : this.mats.reinforced;
        }
      });
    }
  }

  /** Apply ordinary (non-hard) damage to a panel. */
  damagePanel(panel, amount, opts = {}) {
    if (!panel || panel.destroyed) return { destroyed: false, absorbed: false };
    const cause = opts.cause || 'bullet';
    if (panel.type === 'rail') return { destroyed: false, absorbed: true };
    if (panel.isBarricade) {
      panel.hp -= amount;
      this.onPanelDamaged?.(panel, amount, opts);
      if (panel.hp <= 0) { this.destroyPanel(panel, { ...opts, cause }); return { destroyed: true, absorbed: false }; }
      return { destroyed: false, absorbed: false };
    }
    if (panel.type === 'hard') {
      if (opts.hard) { this.destroyPanel(panel, { ...opts, cause: 'hardbreach', hard: true }); return { destroyed: true, absorbed: false }; }
      this.onPanelDamaged?.(panel, amount, opts);
      return { destroyed: false, absorbed: true };
    }
    if (panel.type === 'soft' && panel.reinforced) {
      if (opts.hard) { this.destroyPanel(panel, { ...opts, cause: 'hardbreach', hard: true }); return { destroyed: true, absorbed: false }; }
      this.onPanelDamaged?.(panel, amount, opts);
      return { destroyed: false, absorbed: true };
    }
    if (panel.type === 'soft' || panel.type === 'glass') {
      panel.hp -= amount;
      this.onPanelDamaged?.(panel, amount, opts);
      if (panel.hp <= 0) { this.destroyPanel(panel, { ...opts, cause }); return { destroyed: true, absorbed: false }; }
      return { destroyed: false, absorbed: false };
    }
    return { destroyed: false, absorbed: true };
  }

  destroyPanel(panel, info = {}) {
    if (!panel || panel.destroyed) return false;
    panel.destroyed = true;
    panel.hp = 0;
    if (panel.mesh && panel.mesh.parent) panel.mesh.parent.remove(panel.mesh);
    if (panel.overlay) {
      if (panel.overlay.parent) panel.overlay.parent.remove(panel.overlay);
      panel.overlay = null;
    }
    if (panel.collider) this._removeCollider(panel.collider);
    if (panel.isBarricade && panel.door) panel.door.barricade = null;
    this.navDirty = true;
    this.onPanelDestroyed?.(panel, info);
    return true;
  }

  /** Hardline Charge effect: one hard panel + adjacent soft/glass panels. */
  breachHard(panel) {
    const targets = [];
    if (!panel.destroyed) targets.push(panel);
    for (const p of this.panels) {
      if (p === panel || p.destroyed || p.isBarricade || p.type === 'rail') continue;
      if (p.level === panel.level && p.axis === panel.axis && p.at === panel.at &&
          Math.abs(p.centerAlong - panel.centerAlong) <= 2.05 && (p.type === 'soft' || p.type === 'glass')) {
        targets.push(p);
      }
    }
    const out = [];
    for (const t of targets) if (this.destroyPanel(t, { cause: 'hardbreach', hard: true })) out.push(t);
    return out;
  }

  /** Soft breach: target + adjacent soft/glass panels — never hard or reinforced. */
  breachSoft(panel) {
    const can = (p) => p && !p.destroyed && !p.reinforced && (p.type === 'soft' || p.type === 'glass' || p.isBarricade);
    const targets = [];
    if (can(panel)) targets.push(panel);
    if (!panel.isBarricade) {
      for (const p of this.panels) {
        if (p === panel || p.isBarricade) continue;
        if (p.level === panel.level && p.axis === panel.axis && p.at === panel.at &&
            Math.abs(p.centerAlong - panel.centerAlong) <= 2.05 && can(p)) targets.push(p);
      }
    }
    const out = [];
    for (const t of targets) if (this.destroyPanel(t, { cause: 'softbreach' })) out.push(t);
    return out;
  }

  // ---------------------------------------------------------------- barricades
  findDoorForBarricade(pos, maxDist = 2.8, level = 0, forward = null) {
    let best = null, bestD = maxDist;
    for (const d of this.doors) {
      if (d.level !== level || d.barricade) continue;
      const dx = d.center.x - pos.x, dz = d.center.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > bestD) continue;
      if (forward && dist > 0.4) {
        const dot = (dx / dist) * forward.x + (dz / dist) * forward.z;
        if (dot < 0.15) continue;
      }
      best = d; bestD = dist;
    }
    return best;
  }

  placeBarricade(door, hp = 160) {
    if (!door || door.barricade) return null;
    const baseY = door.baseY;
    const len = door.to - door.from;
    const thick = 0.18;
    const axis = door.axis, at = door.at, from = door.from, to = door.to;
    const centerAlong = (from + to) / 2;
    const pos = axis === 'x' ? new THREE.Vector3(centerAlong, baseY, at) : new THREE.Vector3(at, baseY, centerAlong);
    const panel = {
      id: 'b' + (++this._panelSeq), kind: 'barricade', isBarricade: true, door, type: 'barricade',
      level: door.level, axis, at, from, to, len, centerAlong, baseY, height: WALL_H, thickness: thick, baseThickness: thick,
      center: pos.clone(), hp, maxHp: hp, reinforced: false, electrified: false, destroyed: false, overlay: null, mesh: null, collider: null,
      exterior: false,
    };
    panel.mesh = this._createBarricadeMesh(panel);
    this.root.add(panel.mesh);
    const aabb = this._computePanelAABB(panel, 0.24, WALL_H);
    panel.baseAABB = aabb.clone();
    const col = { aabb, active: true, blocksMove: true, blocksBullet: true, blocksSight: true, kind: 'barricade', ref: panel, runtime: false };
    panel.collider = col;
    this.colliders.push(col);
    this.panels.push(panel);
    door.barricade = panel;
    this.indexDirty = true;
    this.navDirty = true;
    return panel;
  }

  _createBarricadeMesh(panel) {
    const g = new THREE.Group();
    g.name = `barricade_${panel.id}`;
    g.position.copy(panel.center);
    g.rotation.y = panel.axis === 'x' ? 0 : Math.PI / 2;
    const { len, height } = panel;
    const wood = this.mats.barricadeWood;
    // 6 sturdy horizontal planks with alternating lengths and slight offsets.
    const planks = 6;
    for (let i = 0; i < planks; i++) {
      const ph = height / planks - 0.035;
      const y = 0.06 + (i + 0.5) * (height - 0.1) / planks;
      const m = new THREE.Mesh(new THREE.BoxGeometry(len - 0.1 - (i % 2) * 0.08, ph, 0.065), wood);
      m.position.set((i % 2 ? 0.035 : -0.025), y, (i % 2 ? 0.02 : -0.02)); m.rotation.z = (i % 3 - 1) * 0.006;
      m.castShadow = true; m.receiveShadow = true; g.add(m);
    }
    // Back cross-braces + steel brackets.
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, height - 0.1, 0.09), this.mats.crateFrame);
      post.position.set(sx * (len / 2 - 0.12), height / 2, 0.085); g.add(post);
    }
    const diagLen = Math.hypot(len - 0.32, height - 0.2);
    for (const sz of [-1, 1]) {
      const brace = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.1, 0.05), this.mats.crateFrame);
      brace.position.set(0, height / 2, sz * 0.075); brace.rotation.z = sz * Math.atan2(height - 0.2, len - 0.32); g.add(brace);
    }
    for (const sx of [-1, 1]) for (const sy of [0.22, height - 0.22]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.11), this.mats.steelDark);
      plate.position.set(sx * (len / 2 - 0.12), sy, 0); g.add(plate);
      const rivet = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.13), this.mats.steelLight);
      rivet.position.set(sx * (len / 2 - 0.12), sy, 0); g.add(rivet);
    }
    const strip = new THREE.Mesh(new THREE.BoxGeometry(len * 0.55, 0.09, 0.03), this.mats.reflector);
    strip.position.set(0, height * 0.56, 0.085); g.add(strip);
    return g;
  }

  findBarricadeNear(pos, maxDist = 2.6, level = 0) {
    let best = null, bestD = maxDist;
    for (const p of this.panels) {
      if (!p.isBarricade || p.destroyed || p.level !== level) continue;
      const dx = p.center.x - pos.x, dz = p.center.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d < bestD) { best = p; bestD = d; }
    }
    return best;
  }

  /** Restore all walls/doorways to their pristine round-start state. */
  resetDynamicMap() {
    // Remove runtime gadget colliders.
    for (const c of this.colliders) if (c.runtime) c.active = false;
    this.colliders = this.colliders.filter((c) => !c.runtime);
    // Remove barricades.
    for (let i = this.panels.length - 1; i >= 0; i--) {
      const p = this.panels[i];
      if (p.isBarricade) {
        if (p.mesh && p.mesh.parent) p.mesh.parent.remove(p.mesh);
        if (p.collider) p.collider.active = false;
        if (p.door) p.door.barricade = null;
        this.panels.splice(i, 1);
      }
    }
    for (const p of this.wallPanels) {
      if (p.overlay) { if (p.overlay.parent) p.overlay.parent.remove(p.overlay); p.overlay = null; }
      p.reinforced = false; p.electrified = false;
      p.hp = p.maxHp; p.destroyed = false;
      if (!p.mesh.parent) this.root.add(p.mesh);
      if (p.collider) {
        p.collider.active = true;
        p.collider.aabb.copy(p.baseAABB);
        if (!this.colliders.includes(p.collider)) this.colliders.push(p.collider);
      }
    }
    for (const d of this.doors) d.barricade = null;
    this.indexDirty = true;
    this.navDirty = true;
  }

  // ============================================================ NAVIGATION
  buildNav() {
    this.ensureIndex();
    const nodes = NAV_NODES.map((n) => ({ ...n }));
    const adj = nodes.map(() => []);
    const nameToIdx = new Map(nodes.map((n, i) => [n.name, i]));
    const addEdge = (i, j) => {
      const a = nodes[i], b = nodes[j];
      const w = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      adj[i].push({ to: j, w }); adj[j].push({ to: i, w });
    };
    // Manual ramp links.
    for (const [a, b] of NAV_LINKS) {
      const i = nameToIdx.get(a), j = nameToIdx.get(b);
      if (i === undefined || j === undefined) { console.warn('[nav] bad link', a, b); continue; }
      addEdge(i, j);
    }
    // Auto edges: short, flat, obstacle-free lines on the same level.
    const MAX_D = 8.3;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      if (a.ramp) continue;
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        if (b.ramp || b.lvl !== a.lvl) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        if (dx * dx + dz * dz > MAX_D * MAX_D) continue;
        if (this._navLineClear(a.x, a.z, b.x, b.z, a.y, 0.30)) addEdge(i, j);
      }
    }
    this.nav = { nodes, adj };
    this.navDirty = false;
  }

  _navLineClear(x1, z1, x2, z2, floorY, radius) {
    const dx = x2 - x1, dz = z2 - z1;
    const dist = Math.hypot(dx, dz);
    const steps = Math.max(2, Math.ceil(dist / 0.33));
    const out = [];
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const x = x1 + dx * t, z = z1 + dz * t;
      // A ramp surface only blocks a line when it passes through body height.
      // Below it (walking under a staircase) and above it (walking over) is fine.
      const rh = this.rampHeightAt(x, z);
      if (rh !== null && rh > floorY + 0.55 && rh < floorY + 2.1) return false;
      const sup = this.supportAt(x, z, floorY + 0.55);
      if (sup === null || Math.abs(sup - floorY) > 0.22) return false;
      const cols = this.queryColliders(x - radius - 0.2, z - radius - 0.2, x + radius + 0.2, z + radius + 0.2, out);
      for (let k = 0; k < cols.length; k++) {
        const c = cols[k];
        if (!c.active || !c.blocksMove) continue;
        const a = c.aabb;
        if (a.max.y <= floorY + 0.28 || a.min.y >= floorY + 1.72) continue;
        if (x + radius > a.min.x && x - radius < a.max.x && z + radius > a.min.z && z - radius < a.max.z) return false;
      }
    }
    return true;
  }

  ensureNav() {
    if (this.navDirty) this.buildNav();
  }

  nearestNodeIndex(pos) {
    this.ensureNav();
    const nodes = this.nav.nodes;
    let best = -1, bestD = Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const dx = n.x - pos.x, dy = n.y - pos.y, dz = n.z - pos.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  }

  nearestNodePos(pos) {
    const i = this.nearestNodeIndex(pos);
    return i >= 0 ? this.nav.nodes[i] : null;
  }

  /** A* over the waypoint graph. Returns an array of node objects or null. */
  findPath(fromPos, toPos) {
    this.ensureNav();
    const { nodes, adj } = this.nav;
    const s = this.nearestNodeIndex(fromPos);
    const g = this.nearestNodeIndex(toPos);
    if (s < 0 || g < 0) return null;
    if (s === g) return [nodes[g]];
    const N = nodes.length;
    const gScore = new Float32Array(N).fill(Infinity);
    const fScore = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const open = [s];
    gScore[s] = 0;
    const h = (i) => Math.hypot(nodes[i].x - nodes[g].x, nodes[i].y - nodes[g].y, nodes[i].z - nodes[g].z);
    fScore[s] = h(s);
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (fScore[open[i]] < fScore[open[bi]]) bi = i;
      const cur = open.splice(bi, 1)[0];
      if (cur === g) {
        const path = [];
        let c = cur;
        while (c !== -1) { path.push(nodes[c]); c = came[c]; }
        path.reverse();
        return path;
      }
      closed[cur] = 1;
      for (const e of adj[cur]) {
        if (closed[e.to]) continue;
        const tentative = gScore[cur] + e.w;
        if (tentative < gScore[e.to]) {
          came[e.to] = cur;
          gScore[e.to] = tentative;
          fScore[e.to] = tentative + h(e.to);
          if (!open.includes(e.to)) open.push(e.to);
        }
      }
    }
    return null;
  }

  /** Debug helper: returns connectivity report for the navigation graph. */
  navReport() {
    this.ensureNav();
    const { nodes, adj } = this.nav;
    const start = nodes.findIndex((n) => n.name === 'o0');
    const seen = new Uint8Array(nodes.length);
    const q = [start < 0 ? 0 : start];
    seen[q[0]] = 1;
    while (q.length) {
      const c = q.shift();
      for (const e of adj[c]) if (!seen[e.to]) { seen[e.to] = 1; q.push(e.to); }
    }
    const unreachable = nodes.filter((_, i) => !seen[i]).map((n) => n.name);
    const deg0 = nodes.filter((_, i) => adj[i].length === 0).map((n) => n.name);
    return { nodes: nodes.length, edges: adj.reduce((a, x) => a + x.length, 0) / 2, unreachable, deg0 };
  }

  // ================================================================ SITE UTIL
  siteAt(pos, extra = 0, level = null) {
    for (const s of SITES) {
      if (level !== null && s.level !== level) continue;
      const b = s.bounds;
      if (pos.x >= b.minX - extra && pos.x <= b.maxX + extra && pos.z >= b.minZ - extra && pos.z <= b.maxZ + extra) return s;
    }
    return null;
  }

  /** Find the panel described by a BREACH_SPOTS target descriptor. */
  findPanel(level, target) {
    for (const p of this.wallPanels) {
      if (p.level === level && p.axis === target.axis && p.at === target.at && Math.abs(p.centerAlong - target.along) < 1.05 && !p.destroyed) return p;
    }
    return null;
  }

  dispose() {
    // Not strictly needed for a single-page game, but clean for hot reloads.
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}
