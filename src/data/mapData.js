// ============================================================================
// BLACKSITE PROTOCOL — "MERIDIAN ANNEX" map data
// ============================================================================
// A three-floor research annex on a 2 m grid.  Tile coordinates are derived
// from a 36 m x 28 m footprint (x: -18..18, z: -14..14).  Everything here is
// plain data so new maps can be added without touching the engine.
// ============================================================================

export const MAP_INFO = {
  id: 'meridian',
  name: 'MERIDIAN ANNEX',
  subtitle: 'Research Campus · Sector 7',
  description: 'A three-storey glass-and-concrete annex with a central atrium, two stairwells per wing, and two bomb sites on different floors.',
};

export const LEVELS = 3;
export const FLOOR_H = 3.6;
export const LEVEL_Y = [0, 3.6, 7.2];
export const ROOF_Y = 10.8;
export const SLAB = 0.26;
export const WALL_H = FLOOR_H - SLAB; // 3.34 m of clear wall height
export const BUILDING = { minX: -18, maxX: 18, minZ: -14, maxZ: 14 };
export const APRON = { minX: -25.5, maxX: 25.5, minZ: -20.2, maxZ: 20.2 };
export const CELL = 2;
export const COLS = 18;
export const ROWS = 14;

export const cellCenter = (cx, cz) => ({ x: -18 + cx * 2 + 1, z: -14 + cz * 2 + 1 });

// ---------------------------------------------------------------- floor holes
// W stair hole: x[-18,-14], z[4,10]  |  E stair hole: x[14,18], z[-10,-4]
// Atrium void:  x[-2,2],  z[4,10]   |  C stair hole: x[6,10], z[4,10]
// N stair hole: x[-2,2],  z[-12,-6]
const holeSets = [
  [],
  [
    ...rangeCells([0, 1], [9, 10, 11]),
    ...rangeCells([16, 17], [2, 3, 4]),
    ...rangeCells([8, 9], [9, 10, 11]),
  ],
  [
    ...rangeCells([8, 9], [9, 10, 11]),
    ...rangeCells([12, 13], [9, 10, 11]),
    ...rangeCells([8, 9], [1, 2, 3]),
  ],
];

function rangeCells(cxs, czs) {
  const out = [];
  for (const cx of cxs) for (const cz of czs) out.push(`${cx},${cz}`);
  return out;
}

export const LEVEL_HOLES = holeSets.map((arr) => new Set(arr));

export function cellExists(level, cx, cz) {
  if (cx < 0 || cz < 0 || cx >= COLS || cz >= ROWS) return false;
  return !LEVEL_HOLES[level].has(`${cx},${cz}`);
}

// --------------------------------------------------------------------- ramps
// Geometry AND movement collision.  zBottom is where the ramp meets the lower
// floor, zTop where it meets the upper floor.
export const RAMPS = [
  { id: 'w', xMin: -17.8, xMax: -14.2, zBottom: 10, zTop: 4, yLow: 0, yHigh: 3.6, x: -16, width: 3.6 },
  { id: 'e', xMin: 14.2, xMax: 17.8, zBottom: -10, zTop: -4, yLow: 0, yHigh: 3.6, x: 16, width: 3.6 },
  { id: 'c', xMin: 6.2, xMax: 9.8, zBottom: 10, zTop: 4, yLow: 3.6, yHigh: 7.2, x: 8, width: 3.6 },
  { id: 'n', xMin: -1.8, xMax: 1.8, zBottom: -12, zTop: -6, yLow: 3.6, yHigh: 7.2, x: 0, width: 3.6 },
];

// ----------------------------------------------------------------- sites
export const SITES = [
  {
    id: 'A', name: 'VAULT', level: 0, color: '#ffb454', hex: 0xffb454,
    center: { x: 10.2, z: 0.2 }, plant: { x: 10.2, z: 1.3 },
    bounds: { minX: 7.3, maxX: 13.3, minZ: -3.3, maxZ: 3.5 },
    defenderHolds: [[8.2, 2.6], [12.2, -0.8], [8.0, -0.6], [11.9, -2.5], [15.0, 3.0]],
    attackerHolds: [[8.2, 5.4], [11.0, 5.6], [15.0, 1.0], [7.0, -5.2], [5.2, 1.0]],
  },
  {
    id: 'B', name: 'BIOTECH LAB', level: 1, color: '#58d6ff', hex: 0x58d6ff,
    center: { x: -9.0, z: -2.0 }, plant: { x: -9.3, z: 0.3 },
    bounds: { minX: -11.5, maxX: -6.6, minZ: -5.6, maxZ: 1.5 },
    defenderHolds: [[-8.0, 0.9], [-10.8, -1.4], [-7.2, 0.0], [-10.8, -4.7], [-7.0, -4.8]],
    attackerHolds: [[-4.9, 3.2], [-9.0, 3.2], [-4.9, -1.0], [-4.9, -5.2], [-13.2, -2.9]],
  },
];

// ------------------------------------------------------------ exterior spawns
export const ATTACKER_SPAWNS = [
  { x: -3.0, z: 17.2 }, { x: 3.0, z: 17.2 }, { x: -1.1, z: 18.0 }, { x: 1.1, z: 18.0 }, { x: 0.0, z: 16.4 },
];
export const DEFENDER_SPAWNS = [
  { x: -4.4, z: -10.6 }, { x: -1.2, z: -11.4 }, { x: 1.6, z: -10.6 }, { x: -4.4, z: -7.2 }, { x: 1.6, z: -6.9 },
];

// ------------------------------------------------------------------ walls
// axis 'x' => wall runs along X at z = at.  axis 'z' => runs along Z at x = at.
// chunk: [from, to, type] — 'door' leaves a walk-through opening with a frame.
// Every panel is 2 m wide.  ALL coordinates are grid-aligned multiples of 2.
export const WALL_RUNS = [
  // ============================== LEVEL 0 — OUTER SHELL ====================
  { level: 0, axis: 'x', at: 14, chunks: [[-18, -10, 'hard'], [-10, -4, 'soft'], [-4, -2, 'hard'], [-2, 2, 'door'], [2, 4, 'hard'], [4, 10, 'soft'], [10, 12, 'door'], [12, 18, 'hard']] },
  { level: 0, axis: 'x', at: -14, chunks: [[-18, -10, 'hard'], [-10, -8, 'soft'], [-8, 8, 'hard'], [8, 12, 'soft'], [12, 18, 'hard']] },
  { level: 0, axis: 'z', at: -18, chunks: [[-14, -6, 'hard'], [-6, -2, 'soft'], [-2, 10, 'hard'], [10, 14, 'soft']] },
  { level: 0, axis: 'z', at: 18, chunks: [[-14, -4, 'hard'], [-4, -2, 'soft'], [-2, 8, 'hard'], [8, 12, 'soft'], [12, 14, 'hard']] },

  // ============================== LEVEL 0 — INTERIOR =======================
  // Vault / Site A
  { level: 0, axis: 'z', at: 6, chunks: [[-4, -2, 'soft'], [-2, 0, 'hard'], [0, 2, 'door'], [2, 4, 'hard']] },
  { level: 0, axis: 'x', at: -4, chunks: [[6, 8, 'door'], [8, 10, 'hard'], [10, 12, 'soft'], [12, 14, 'hard']] },
  { level: 0, axis: 'x', at: 4, chunks: [[6, 8, 'hard'], [8, 10, 'soft'], [10, 12, 'door'], [12, 14, 'hard']] },
  { level: 0, axis: 'z', at: 14, chunks: [[-4, 2, 'hard'], [2, 4, 'door']] },
  // Operations room (defender spawn)
  { level: 0, axis: 'x', at: -4, chunks: [[-8, -6, 'hard'], [-6, -4, 'door'], [-4, 0, 'hard'], [0, 2, 'door'], [2, 4, 'hard']] },
  { level: 0, axis: 'z', at: -8, chunks: [[-14, -12, 'hard'], [-12, -10, 'door'], [-10, -8, 'hard'], [-8, -6, 'door'], [-6, -4, 'hard']] },
  { level: 0, axis: 'z', at: 4, chunks: [[-14, -10, 'hard'], [-10, -8, 'door'], [-8, -4, 'hard']] },
  // West wing / break room / storage
  { level: 0, axis: 'x', at: -8, chunks: [[-18, -16, 'hard'], [-16, -14, 'door'], [-14, -8, 'hard']] },
  { level: 0, axis: 'x', at: -4, chunks: [[-18, -16, 'hard'], [-16, -14, 'door'], [-14, -12, 'hard'], [-12, -10, 'soft'], [-10, -8, 'hard']] },
  { level: 0, axis: 'z', at: -6, chunks: [[-4, -2, 'hard'], [-2, 0, 'door'], [0, 4, 'hard'], [4, 6, 'door'], [6, 8, 'soft'], [8, 10, 'hard'], [10, 12, 'door'], [12, 14, 'hard']] },
  // Lobby / south-east hall
  { level: 0, axis: 'z', at: 6, chunks: [[4, 6, 'hard'], [6, 8, 'door'], [8, 10, 'soft'], [10, 12, 'door'], [12, 14, 'hard']] },

  // ============================== LEVEL 1 — OUTER SHELL ====================
  { level: 1, axis: 'x', at: 14, chunks: [[-18, -12, 'hard'], [-12, -10, 'glass'], [-10, -8, 'hard'], [-8, -6, 'glass'], [-6, -2, 'hard'], [-2, 0, 'glass'], [0, 4, 'hard'], [4, 6, 'glass'], [6, 10, 'hard'], [10, 12, 'glass'], [12, 18, 'hard']] },
  { level: 1, axis: 'x', at: -14, chunks: [[-18, -10, 'hard'], [-10, -8, 'glass'], [-8, -4, 'hard'], [-4, -2, 'glass'], [-2, 2, 'hard'], [2, 4, 'glass'], [4, 10, 'hard'], [10, 12, 'glass'], [12, 18, 'hard']] },
  { level: 1, axis: 'z', at: -18, chunks: [[-14, -10, 'hard'], [-10, -8, 'glass'], [-8, -2, 'hard'], [-2, 0, 'glass'], [0, 4, 'hard'], [4, 6, 'glass'], [6, 10, 'glass'], [10, 12, 'glass'], [12, 14, 'hard']] },
  { level: 1, axis: 'z', at: 18, chunks: [[-14, -10, 'hard'], [-10, -8, 'glass'], [-8, -4, 'hard'], [-4, -2, 'glass'], [-2, 0, 'hard'], [0, 2, 'glass'], [2, 6, 'hard'], [6, 8, 'glass'], [8, 12, 'hard'], [12, 14, 'glass']] },

  // ============================== LEVEL 1 — INTERIOR =======================
  // Site B "Biotech Lab" (x -12..-6, z -6..2)
  { level: 1, axis: 'z', at: -6, chunks: [[-6, -4, 'hard'], [-4, -2, 'door'], [-2, 0, 'soft'], [0, 2, 'hard']] },
  { level: 1, axis: 'z', at: -12, chunks: [[-6, -4, 'hard'], [-4, -2, 'door'], [-2, 0, 'hard'], [0, 2, 'hard']] },
  { level: 1, axis: 'x', at: 2, chunks: [[-12, -10, 'hard'], [-10, -8, 'door'], [-8, -6, 'hard']] },
  { level: 1, axis: 'x', at: -6, chunks: [[-12, -10, 'hard'], [-10, -8, 'soft'], [-8, -6, 'hard']] },
  // Archive (x -12..-4, z -12..-6)
  { level: 1, axis: 'z', at: -4, chunks: [[-12, -10, 'hard'], [-10, -8, 'door'], [-8, -6, 'hard']] },
  { level: 1, axis: 'x', at: -12, chunks: [[-12, -10, 'hard'], [-10, -8, 'door'], [-8, -4, 'hard']] },
  // North-east lounge (x 4..14, z -12..-4)
  { level: 1, axis: 'z', at: 4, chunks: [[-12, -10, 'hard'], [-10, -8, 'door'], [-8, -4, 'hard']] },
  { level: 1, axis: 'x', at: -4, chunks: [[4, 6, 'hard'], [6, 8, 'door'], [8, 10, 'hard'], [10, 12, 'soft'], [12, 14, 'hard']] },
  { level: 1, axis: 'x', at: -12, chunks: [[4, 8, 'hard'], [8, 10, 'door'], [10, 14, 'hard']] },
  { level: 1, axis: 'z', at: 14, chunks: [[-12, -4, 'hard']] },
  // East office (x 6..14, z -4..4) + shared east wall
  { level: 1, axis: 'z', at: 6, chunks: [[-4, -2, 'hard'], [-2, 0, 'door'], [0, 2, 'hard'], [2, 4, 'soft']] },
  { level: 1, axis: 'x', at: 4, chunks: [[6, 8, 'hard'], [8, 10, 'door'], [10, 14, 'hard']] },
  { level: 1, axis: 'z', at: 14, chunks: [[-4, -2, 'hard'], [-2, 0, 'door'], [0, 4, 'hard']] },
  // Atrium railings + stairwell rails
  { level: 1, axis: 'x', at: 4, chunks: [[-2, 2, 'rail']] },
  { level: 1, axis: 'x', at: 10, chunks: [[-2, 2, 'rail']] },
  { level: 1, axis: 'z', at: -2, chunks: [[4, 10, 'rail']] },
  { level: 1, axis: 'z', at: 2, chunks: [[4, 10, 'rail']] },
  { level: 1, axis: 'z', at: -14, chunks: [[4, 10, 'rail']] },
  { level: 1, axis: 'z', at: 14, chunks: [[-10, -4, 'rail']] },

  // ============================== LEVEL 2 — OUTER SHELL ====================
  { level: 2, axis: 'x', at: 14, chunks: [[-18, -14, 'hard'], [-14, -12, 'glass'], [-12, -8, 'hard'], [-8, -6, 'glass'], [-6, 0, 'hard'], [0, 2, 'glass'], [2, 6, 'hard'], [6, 8, 'glass'], [8, 12, 'hard'], [12, 14, 'glass'], [14, 18, 'hard']] },
  { level: 2, axis: 'x', at: -14, chunks: [[-18, -12, 'hard'], [-12, -10, 'glass'], [-10, -4, 'hard'], [-4, -2, 'glass'], [-2, 2, 'hard'], [2, 4, 'glass'], [4, 10, 'hard'], [10, 12, 'glass'], [12, 18, 'hard']] },
  { level: 2, axis: 'z', at: -18, chunks: [[-14, -12, 'hard'], [-12, -10, 'glass'], [-10, -6, 'hard'], [-6, -4, 'glass'], [-4, 0, 'hard'], [0, 2, 'glass'], [2, 6, 'hard'], [6, 8, 'glass'], [8, 12, 'hard'], [12, 14, 'glass']] },
  { level: 2, axis: 'z', at: 18, chunks: [[-14, -10, 'hard'], [-10, -8, 'glass'], [-8, -4, 'hard'], [-4, -2, 'glass'], [-2, 2, 'hard'], [2, 4, 'glass'], [4, 8, 'hard'], [8, 10, 'glass'], [10, 12, 'hard'], [12, 14, 'glass']] },

  // ============================== LEVEL 2 — INTERIOR =======================
  // Executive office (x -14..-4, z -10..-2)
  { level: 2, axis: 'z', at: -4, chunks: [[-10, -8, 'hard'], [-8, -6, 'door'], [-6, -2, 'hard']] },
  { level: 2, axis: 'z', at: -14, chunks: [[-10, -8, 'hard'], [-8, -6, 'door'], [-6, -2, 'hard']] },
  { level: 2, axis: 'x', at: -2, chunks: [[-14, -12, 'hard'], [-12, -10, 'door'], [-10, -8, 'soft'], [-8, -4, 'hard']] },
  { level: 2, axis: 'x', at: -10, chunks: [[-14, -12, 'hard'], [-12, -10, 'soft'], [-10, -4, 'hard']] },
  // Overwatch room (x 4..12, z -12..-2)
  { level: 2, axis: 'z', at: 4, chunks: [[-12, -10, 'hard'], [-10, -8, 'door'], [-8, -2, 'hard']] },
  { level: 2, axis: 'z', at: 12, chunks: [[-12, -10, 'hard'], [-10, -8, 'door'], [-8, -2, 'hard']] },
  { level: 2, axis: 'x', at: -2, chunks: [[4, 6, 'hard'], [6, 8, 'door'], [8, 10, 'soft'], [10, 12, 'hard']] },
  { level: 2, axis: 'x', at: -12, chunks: [[4, 8, 'hard'], [8, 10, 'door'], [10, 12, 'soft']] },
  // Atrium railings
  { level: 2, axis: 'x', at: 4, chunks: [[-2, 2, 'rail']] },
  { level: 2, axis: 'x', at: 10, chunks: [[-2, 2, 'rail']] },
  { level: 2, axis: 'z', at: -2, chunks: [[4, 10, 'rail']] },
  { level: 2, axis: 'z', at: 2, chunks: [[4, 10, 'rail']] },
  // C stair opening rails (open on the south landing side)
  { level: 2, axis: 'z', at: 6, chunks: [[4, 10, 'rail']] },
  { level: 2, axis: 'z', at: 10, chunks: [[4, 10, 'rail']] },
  { level: 2, axis: 'x', at: 10, chunks: [[6, 10, 'rail']] },
  // N stair opening rails (open on the south landing side)
  { level: 2, axis: 'z', at: -2, chunks: [[-12, -6, 'rail']] },
  { level: 2, axis: 'z', at: 2, chunks: [[-12, -6, 'rail']] },
  { level: 2, axis: 'x', at: -12, chunks: [[-2, 2, 'rail']] },
];

// ---------------------------------------------------------------- props
// kind, x, z, level, rot (0 or 90 degrees), w, d, h.  Colliders are AABBs and
// follow the rotated footprint.  Keep clear of door lanes and nav choke points.
export const PROPS = [
  // ---- Ground floor: lobby
  { kind: 'reception', x: -2.8, z: 8.6, level: 0, w: 2.8, d: 1.1, h: 1.1 },
  { kind: 'planter', x: -4.8, z: 12.6, level: 0, w: 0.9, d: 0.9, h: 0.95 },
  { kind: 'planter', x: 4.6, z: 12.6, level: 0, w: 0.9, d: 0.9, h: 0.95 },
  { kind: 'crate', x: 3.4, z: 10.0, level: 0, w: 1.3, d: 1.3, h: 1.35, stack: true },
  { kind: 'crate', x: -4.6, z: 1.4, level: 0, w: 1.2, d: 1.2, h: 1.15 },
  { kind: 'vending', x: -5.55, z: 13.25, level: 0, rot: 0, w: 1.0, d: 0.75, h: 1.9 },
  // ---- Ground floor: vault (Site A)
  { kind: 'crate', x: 9.4, z: -1.9, level: 0, w: 1.3, d: 1.3, h: 1.3, stack: true },
  { kind: 'server', x: 13.45, z: -2.6, level: 0, rot: 90, w: 1.2, d: 0.65, h: 2.1 },
  { kind: 'console', x: 12.8, z: 3.2, level: 0, w: 1.1, d: 0.65, h: 1.1 },
  { kind: 'crate', x: 7.0, z: 3.2, level: 0, w: 0.95, d: 0.95, h: 0.95 },
  // ---- Ground floor: operations room
  { kind: 'table', x: -2.0, z: -8.4, level: 0, w: 2.4, d: 1.1, h: 0.95 },
  { kind: 'locker', x: -7.62, z: -5.4, level: 0, rot: 90, w: 1.5, d: 0.55, h: 2.0 },
  { kind: 'console', x: 3.5, z: -5.5, level: 0, rot: 90, w: 1.2, d: 0.65, h: 1.1 },
  { kind: 'crate', x: -6.4, z: -13.0, level: 0, w: 1.4, d: 1.0, h: 1.2 },
  { kind: 'cabinet', x: 2.6, z: -13.35, level: 0, w: 1.0, d: 0.6, h: 1.4 },
  // ---- Ground floor: NE corridor
  { kind: 'crate', x: 8.9, z: -6.4, level: 0, w: 1.3, d: 1.3, h: 1.25 },
  { kind: 'crate', x: 12.9, z: -12.8, level: 0, w: 1.4, d: 1.0, h: 1.3 },
  { kind: 'barrel', x: 5.3, z: -12.8, level: 0, w: 0.7, d: 0.7, h: 1.05 },
  // ---- Ground floor: break room / storage
  { kind: 'table', x: -12.4, z: -6.4, level: 0, w: 2.4, d: 1.0, h: 0.95 },
  { kind: 'vending', x: -17.58, z: -5.0, level: 0, rot: 90, w: 1.0, d: 0.65, h: 1.9 },
  { kind: 'shelf', x: -17.45, z: -11.0, level: 0, rot: 90, w: 2.2, d: 0.55, h: 2.0 },
  { kind: 'crate', x: -10.6, z: -12.9, level: 0, w: 1.3, d: 1.2, h: 1.3 },
  // ---- Ground floor: west wing
  { kind: 'crate', x: -11.8, z: 0.4, level: 0, w: 1.4, d: 1.4, h: 1.35, stack: true },
  { kind: 'crate', x: -11.6, z: 8.4, level: 0, w: 1.3, d: 1.3, h: 1.2 },
  { kind: 'shelf', x: -17.45, z: 2.2, level: 0, rot: 90, w: 2.0, d: 0.55, h: 1.9 },
  { kind: 'crate', x: -12.8, z: 12.2, level: 0, w: 1.4, d: 1.1, h: 1.25 },
  // ---- Ground floor: SE hall + east corridor
  { kind: 'crate', x: 8.4, z: 12.9, level: 0, w: 1.4, d: 1.2, h: 1.3 },
  { kind: 'crate', x: 12.6, z: 8.4, level: 0, w: 1.3, d: 1.3, h: 1.25, stack: true },
  { kind: 'vending', x: 17.58, z: 6.0, level: 0, rot: 90, w: 1.1, d: 0.7, h: 1.9 },
  { kind: 'planter', x: 6.9, z: 5.2, level: 0, w: 0.9, d: 0.9, h: 0.95 },
  // ---- Exterior staging
  { kind: 'barrier', x: -6.8, z: 16.6, level: 0, w: 2.2, d: 0.6, h: 1.05 },
  { kind: 'barrier', x: 6.6, z: 16.6, level: 0, w: 2.2, d: 0.6, h: 1.05 },
  { kind: 'barrier', x: 14.8, z: 16.8, level: 0, rot: 90, w: 2.2, d: 0.6, h: 1.05 },
  { kind: 'barrier', x: -16.8, z: 16.4, level: 0, w: 2.2, d: 0.6, h: 1.05 },
  { kind: 'crate', x: 8.2, z: 17.2, level: 0, w: 1.4, d: 1.2, h: 1.2 },
  { kind: 'crate', x: -9.6, z: 17.1, level: 0, w: 1.4, d: 1.2, h: 1.2, stack: true },
  { kind: 'barrier', x: 0.0, z: -17.0, level: 0, w: 2.2, d: 0.6, h: 1.05 },
  { kind: 'crate', x: 20.8, z: -3.0, level: 0, w: 1.3, d: 1.3, h: 1.2 },

  // ============================== LEVEL 1 PROPS ============================
  // Site B
  { kind: 'labBench', x: -9.0, z: -2.7, level: 1, w: 1.8, d: 0.9, h: 0.98 },
  { kind: 'shelf', x: -11.65, z: -5.0, level: 1, rot: 90, w: 1.8, d: 0.5, h: 2.0 },
  { kind: 'cabinet', x: -6.5, z: 1.15, level: 1, rot: 90, w: 1.2, d: 0.55, h: 1.2 },
  // Archive
  { kind: 'shelf', x: -7.0, z: -11.6, level: 1, w: 2.2, d: 0.55, h: 2.1 },
  { kind: 'crate', x: -7.4, z: -7.0, level: 1, w: 1.3, d: 1.0, h: 1.25 },
  { kind: 'cabinet', x: -4.45, z: -11.0, level: 1, rot: 90, w: 1.4, d: 0.6, h: 1.5 },
  // NE lounge
  { kind: 'sofa', x: 11.6, z: -8.6, level: 1, w: 2.0, d: 0.9, h: 0.85 },
  { kind: 'crate', x: 6.0, z: -6.2, level: 1, w: 1.2, d: 1.2, h: 1.2 },
  { kind: 'vending', x: 13.62, z: -6.0, level: 1, rot: 90, w: 1.0, d: 0.65, h: 1.9 },
  { kind: 'planter', x: 12.9, z: -11.2, level: 1, w: 0.9, d: 0.9, h: 0.95 },
  // East office
  { kind: 'desk', x: 10.2, z: 0.5, level: 1, w: 2.4, d: 1.0, h: 1.0 },
  { kind: 'server', x: 13.55, z: 1.5, level: 1, rot: 90, w: 1.6, d: 0.65, h: 2.0 },
  // West gallery / south wing
  { kind: 'planter', x: -12.9, z: 3.1, level: 1, w: 0.9, d: 0.9, h: 0.95 },
  { kind: 'crate', x: -10.5, z: 7.5, level: 1, w: 1.4, d: 1.3, h: 1.2 },
  { kind: 'sofa', x: -8.6, z: 13.1, level: 1, w: 2.0, d: 0.9, h: 0.85 },
  { kind: 'planter', x: -3.0, z: 12.9, level: 1, w: 0.9, d: 0.9, h: 0.95 },
  // East gallery / corridor
  { kind: 'crate', x: 8.4, z: 9.0, level: 1, w: 1.2, d: 1.2, h: 1.2 },
  { kind: 'planter', x: 17.4, z: 8.0, level: 1, w: 0.9, d: 0.9, h: 0.95 },
  { kind: 'sofa', x: 12.9, z: 12.6, level: 1, w: 2.0, d: 0.9, h: 0.85 },

  // ============================== LEVEL 2 PROPS ============================
  // Executive office
  { kind: 'desk', x: -9.4, z: -6.2, level: 2, w: 2.6, d: 1.1, h: 1.0 },
  { kind: 'shelf', x: -13.62, z: -4.5, level: 2, rot: 90, w: 2.0, d: 0.5, h: 2.1 },
  { kind: 'sofa', x: -7.2, z: -9.3, level: 2, w: 1.8, d: 0.85, h: 0.85 },
  { kind: 'cabinet', x: -4.45, z: -3.3, level: 2, rot: 90, w: 1.4, d: 0.55, h: 1.4 },
  // Overwatch room
  { kind: 'crate', x: 8.0, z: -6.4, level: 2, w: 1.4, d: 1.3, h: 1.3, stack: true },
  { kind: 'console', x: 10.8, z: -2.92, level: 2, w: 1.2, d: 0.55, h: 1.1 },
  { kind: 'shelf', x: 11.7, z: -7.2, level: 2, rot: 90, w: 1.8, d: 0.5, h: 2.0 },
  // Open executive floor
  { kind: 'crate', x: 5.35, z: 7.3, level: 2, w: 1.1, d: 1.1, h: 1.15 },
  { kind: 'crate', x: 15.4, z: 4.6, level: 2, w: 1.4, d: 1.2, h: 1.2 },
  { kind: 'crate', x: 17.25, z: 9.0, level: 2, w: 1.3, d: 1.3, h: 1.2 },
  { kind: 'crate', x: -7.5, z: 12.6, level: 2, w: 1.5, d: 1.2, h: 1.25, stack: true },
  { kind: 'sofa', x: -12.6, z: 6.2, level: 2, w: 2.0, d: 0.9, h: 0.85 },
  { kind: 'planter', x: -16.6, z: 10.6, level: 2, w: 0.9, d: 0.9, h: 0.95 },
  { kind: 'planter', x: 13.4, z: 11.8, level: 2, w: 0.9, d: 0.9, h: 0.95 },
  { kind: 'crate', x: -16.2, z: -2.0, level: 2, w: 1.3, d: 1.2, h: 1.2 },
];

// -------------------------------------------------------------- breach spots
// Scripted angles bots use during the Action phase.  `along` is the centre of
// the 2 m panel on the wall (z for axis 'z', x for axis 'x').
export const BREACH_SPOTS = [
  // Site A — Vault
  { id: 'A_hard_east', site: 'A', type: 'hard', level: 0, stand: [15.3, 1.0], yaw: Math.PI / 2, target: { axis: 'z', at: 14, along: 1.0 } },
  { id: 'A_hard_west', site: 'A', type: 'hard', level: 0, stand: [4.4, -1.0], yaw: -Math.PI / 2, target: { axis: 'z', at: 6, along: -1.0 } },
  { id: 'A_soft_south', site: 'A', type: 'soft', level: 0, stand: [9.0, 5.6], yaw: 0, target: { axis: 'x', at: 4, along: 9.0 } },
  { id: 'A_soft_west', site: 'A', type: 'soft', level: 0, stand: [4.4, -3.0], yaw: -Math.PI / 2, target: { axis: 'z', at: 6, along: -3.0 } },
  // Site B — Biotech Lab
  { id: 'B_hard_east', site: 'B', type: 'hard', level: 1, stand: [-4.2, -5.0], yaw: Math.PI / 2, target: { axis: 'z', at: -6, along: -5.0 } },
  { id: 'B_hard_west', site: 'B', type: 'hard', level: 1, stand: [-13.7, 1.0], yaw: -Math.PI / 2, target: { axis: 'z', at: -12, along: 1.0 } },
  { id: 'B_soft_east', site: 'B', type: 'soft', level: 1, stand: [-4.2, -1.0], yaw: Math.PI / 2, target: { axis: 'z', at: -6, along: -1.0 } },
  { id: 'B_soft_north', site: 'B', type: 'soft', level: 1, stand: [-9.0, -7.5], yaw: Math.PI, target: { axis: 'x', at: -6, along: -9.0 } },
];

// -------------------------------------------------------------- nav waypoints
// Each node: name, x, z, lvl, y (optional; default LEVEL_Y[lvl]), ramp flag.
// Auto edges are generated between same-level nodes when a flat, obstacle-free
// straight line exists.  Ramp nodes are linked manually via NAV_LINKS.
function buildNavNodes() {
  const raw = [];
  const N = (name, x, z, lvl = 0, y = null, ramp = false) => raw.push({ name, x, z, lvl, y: y ?? LEVEL_Y[lvl], ramp });

  // ---------- exterior (level 0 ground)
  N('o0', 0.0, 15.4); N('o1', -3.4, 15.5); N('o2', 3.4, 15.5); N('o3', -8.2, 15.5); N('o4', 8.6, 15.4);
  N('o5', 11.0, 15.3); N('o6', -12.8, 15.7); N('o7', 15.6, 15.6); N('o8', -17.2, 15.7);
  N('o9', -20.4, 12.2); N('o9b', -20.2, 9.0); N('o10', -20.4, 5.0); N('o11', -20.4, -1.0); N('o12', -20.4, -7.0);
  N('o13', -20.4, -12.5); N('o14', -20.4, -16.0); N('o15', -16.0, -16.0); N('o16', -8.0, -16.0);
  N('o17', 0.0, -16.2); N('o18', 8.0, -16.0); N('o19', 16.0, -16.0); N('o19b', 20.4, -16.2);
  N('o20', 20.4, -12.0); N('o21', 20.4, -6.0); N('o_e1', 19.2, -3.0); N('o22', 20.4, 0.0); N('o23', 20.4, 6.0); N('o24', 20.4, 11.0);
  N('o25', 20.4, 15.8); N('o26', 20.2, 16.0); N('o27', -20.3, 16.2);

  // ---------- level 0 interior: lobby
  N('l_s', 0.0, 12.8); N('l_w1', -2.2, 11.4); N('l_mid', 0.0, 9.6); N('l_e1', 3.4, 8.4);
  N('l_e2', 3.2, 5.6); N('l_c1', -1.2, 6.2); N('l_c2', 0.2, 3.2); N('l_n', 0.2, -1.4);
  N('l_wdoor1', -4.9, 5.0); N('l_soft_w_out', -4.9, 7.0); N('l_wdoor2', -4.9, 11.0);
  N('l_edoor1', 4.9, 7.0); N('l_soft_e_out', 4.9, 9.0); N('l_edoor2', 4.9, 11.0);
  N('l_door_w_out', -4.9, -1.0); N('l_ops1_out', -5.0, -3.2); N('l_ops2_out', 1.0, -3.2);
  N('l_vn_out', 7.0, -5.2); N('l_vsw_soft_out', 4.9, -3.0); N('l_vw_out', 4.9, 1.0);
  N('l_nlink_lo', 5.0, -2.4); N('l_nlink_hi', 5.0, -5.4);
  // west wing
  N('w_door_out', -7.4, -1.0); N('w_1', -9.6, 1.2); N('w_2', -9.4, 4.6); N('w_soft_in', -7.4, 7.0);
  N('w_door1_in', -7.4, 5.0); N('w_soft_out', -7.4, 11.0); N('w_3', -9.2, 7.6); N('w_4', -9.2, 10.6);
  N('w_5', -9.2, 12.6); N('sw_hall', -11.3, 11.0); N('w_soft_outer', -16.5, 12.4); N('w_break_out', -15.0, -2.8);
  N('w_break_soft_out', -10.8, -2.8);
  N('w_stair_bottom', -16.0, 10.8, 0, 0);
  N('w_stair_mid', -16.0, 7.0, 0, 1.8, true);
  // break room + storage
  N('br_1', -15.0, -5.2); N('br_soft_in', -10.8, -5.0); N('br_3', -15.0, -6.9); N('br_4', -16.3, -5.0);
  N('st_1', -15.0, -9.2); N('st_2', -15.0, -11.0); N('st_3', -11.6, -11.0); N('st_4', -9.2, -11.0);
  N('st_nsoft_in', -9.0, -12.4);
  // operations
  N('ops_s1_in', -5.0, -5.2); N('ops_s2_in', 1.0, -5.2); N('ops_e_in', 3.0, -9.0);
  N('ops_1', -4.5, -10.6); N('ops_2', -1.2, -11.4); N('ops_3', 1.5, -10.6); N('ops_4', -4.4, -7.2);
  N('ops_5', 1.6, -7.0); N('ops_6', -1.0, -5.6);
  // NE corridor
  N('ne_opsdoor_out', 5.3, -9.0); N('ne_1', 6.8, -8.2); N('ne_2', 8.4, -9.4); N('ne_3', 10.8, -6.4);
  N('ne_4', 11.8, -12.2); N('ne_stair3', 15.8, -12.4);
  N('ne_vn_soft_out', 11.0, -5.0);
  N('e_stair_bottom', 16.0, -10.8, 0, 0);
  N('e_stair_mid', 16.0, -7.0, 0, 1.8, true);
  // vault
  N('v_n_in', 7.2, -2.9); N('v_w_in', 7.2, 1.0); N('v_2', 8.4, -0.4); N('v_3', 11.4, -0.2);
  N('v_sw_soft_in', 9.0, 3.0); N('v_s_in', 11.0, 3.0); N('v_e_in', 12.6, 2.2);
  // SE hall + east corridor
  N('se_1', 8.3, 5.4); N('se_sw_soft_in', 9.0, 5.3); N('se_2', 8.7, 9.0); N('se_3', 14.6, 8.2);
  N('se_4', 14.8, 5.0); N('se_5', 14.8, 11.4); N('se_sdoor_in', 11.0, 12.7); N('se_ecorner', 16.2, 12.9);
  N('east_c2', 16.0, 5.0); N('east_c0', 16.0, -1.2); N('east_stair_out', 15.2, 3.0);
  N('se_vs_out', 11.0, 5.3);

  // ---------- level 1 interior
  N('w_stair_top', -16.0, 3.0, 1);
  N('f2_w_1', -12.0, 3.4, 1); N('f2_w_2', -15.4, -1.0, 1); N('f2_w_3', -15.8, -5.0, 1);
  N('f2_w_4', -15.8, -9.0, 1); N('f2_w_5', -15.8, -12.8, 1); N('f2_w_6', -13.0, -12.9, 1);
  N('sb_w_out', -13.2, -3.0, 1); N('sb_w_in', -11.0, -3.0, 1); N('sb_e_in', -7.0, -3.0, 1);
  N('sb_e_out', -4.9, -3.0, 1); N('sb_esoft_in', -7.0, -1.0, 1); N('sb_esoft_out', -4.9, -1.0, 1);
  N('sb_s_in', -9.0, 0.8, 1); N('sb_s_out', -9.0, 3.2, 1); N('sb_nsoft_in', -9.0, -4.7, 1);
  N('sb_nsoft_out', -9.0, -7.2, 1);
  N('ar_w', -12.6, -9.0, 1); N('ar_1', -9.2, -10.8, 1); N('ar_e_in', -5.2, -9.0, 1);
  N('ar_e_out', -2.9, -9.0, 1); N('ar_s_in', -4.9, -7.3, 1); N('ar_s_out', -4.9, -5.2, 1);
  N('ar_n_out', -9.2, -13.0, 1);
  // north corridor F2
  N('f2_north_1', -12.0, -13.0, 1); N('f2_north_2', -6.0, -13.0, 1); N('f2_north_3', -3.2, -13.0, 1);
  N('f2_n_stair_bottom', 0.0, -12.9, 1); N('f2_north_4', 3.2, -13.0, 1); N('f2_north_5', 6.0, -13.0, 1);
  N('en_n_out', 9.0, -13.0, 1); N('f2_north_6', 12.0, -13.0, 1); N('f2_north_7', 15.8, -13.0, 1);
  N('f2_e_stair_bottom', 16.0, -10.8, 1);
  N('e_stair_top', 16.0, -3.0, 1);
  N('n_stair_mid', 0.0, -9.0, 1, 5.4, true);
  // N stair side passages on F2
  N('n_sw_1', -3.0, -11.2, 1); N('n_sw_2', -3.0, -8.0, 1); N('n_sw_3', -3.0, -5.0, 1);
  N('en_w_out', 3.1, -9.0, 1); N('n_se_1', 3.2, -11.2, 1); N('n_se_2', 3.2, -8.2, 1); N('n_se_3', 3.2, -5.2, 1);
  // central hall / outside site B
  N('c_1', -4.0, 0.6, 1); N('c_2', -4.0, 3.0, 1); N('c_3', 0.0, 2.8, 1); N('c_4', 0.0, 0.2, 1);
  N('c_5', 0.0, -2.8, 1); N('c_6', 3.4, 0.2, 1); N('c_7', 4.9, -1.0, 1); N('c_8', 4.8, 2.9, 1);
  // atrium edges
  N('a_w1', -4.0, 5.2, 1); N('a_w2', -4.0, 8.0, 1); N('a_w3', -4.0, 11.3, 1);
  N('a_e1', 4.0, 5.2, 1); N('a_e2', 4.0, 8.0, 1); N('a_e3', 4.0, 11.3, 1); N('a_s', 0.0, 11.2, 1);
  // west gallery
  N('g_w1', -8.0, 5.2, 1); N('g_w2', -7.8, 8.8, 1); N('g_w3', -7.6, 11.6, 1); N('g_w4', -11.8, 9.4, 1);
  N('g_w5', -11.6, 11.8, 1); N('g_w6', -15.6, 11.6, 1); N('g_w7', -12.8, 6.2, 1);
  // NE lounge
  N('en_w_in', 5.2, -9.0, 1); N('en_n_in', 9.0, -11.0, 1); N('en_1', 6.9, -8.2, 1);
  N('en_2', 9.0, -7.0, 1); N('en_3', 11.2, -6.0, 1); N('en_4', 7.0, -5.1, 1); N('en_soft_s_in', 11.0, -5.2, 1);
  N('en_e_in', 13.5, -9.8, 1);
  // east office
  N('eo_w_in', 7.0, -1.0, 1); N('eo_nw_in', 7.0, -3.0, 1); N('eo_swsoft_in', 7.2, 3.0, 1);
  N('eo_s_in', 9.0, 3.2, 1); N('eo_s_out', 9.0, 5.2, 1); N('eo_softn_in', 11.0, -2.9, 1);
  N('eo_e_in', 13.0, -1.1, 1); N('eo_e_out', 15.0, -1.1, 1); N('eo_mid', 10.2, -1.3, 1);
  N('eo_se', 12.1, 3.0, 1);
  // south / east gallery F2
  N('g_s1', 11.6, 10.8, 1); N('g_s2', 11.4, 6.8, 1); N('g_s3', 14.6, 8.4, 1); N('g_s4', 14.6, 11.6, 1);
  N('f2_c_stair_bottom', 8.0, 10.9, 1);
  N('c_stair_mid', 8.0, 7.0, 1, 5.4, true);
  N('east_f2_1', 16.0, 2.4, 1); N('east_f2_2', 16.0, 6.4, 1); N('east_f2_3', 16.0, 10.4, 1); N('east_f2_4', 15.2, 12.8, 1);

  // ---------- level 2 interior
  N('f3_c_top', 8.0, 3.1, 2); N('f3_c_1', 8.0, 2.3, 2); N('f3_ce_land', 11.2, 2.8, 2);
  N('f3_walk_e1', 5.0, 0.2, 2); N('f3_ov_s_out', 7.0, -0.9, 2); N('f3_ov_soft_out', 9.0, -0.9, 2);
  N('f3_walk_e2', 4.2, 2.8, 2); N('f3_walk_e3', 3.6, 6.4, 2); N('f3_walk_e4', 3.6, 9.4, 2);
  N('f3_walk_e5', 4.2, 11.3, 2);
  N('f3_walk_w1', -3.2, 3.0, 2); N('f3_walk_w2', -3.2, 6.2, 2); N('f3_walk_w3', -3.2, 9.4, 2);
  N('f3_walk_w4', -3.4, 11.4, 2); N('f3_s_mid', 0.0, 11.3, 2); N('f3_c_mid', 0.0, 2.8, 2);
  N('f3_n_mid1', 0.0, 0.3, 2); N('f3_n_mid2', 0.0, -3.2, 2); N('f3_n_side_ne', 3.0, -3.4, 2);
  // north stair F3
  N('f3_n_side_w1', -3.0, -11.2, 2); N('f3_exec_e_out', -3.0, -7.0, 2);
  N('f3_n_side_e1', 3.0, -11.2, 2); N('f3_sv_w_out', 3.0, -9.0, 2); N('f3_n_side_e3', 3.0, -6.4, 2);
  // north corridor F3
  N('f3_nc_1', -16.0, -13.0, 2); N('f3_nc_2', -12.6, -13.0, 2); N('f3_nc_3', -9.0, -13.0, 2);
  N('f3_nc_4', -5.2, -13.0, 2); N('f3_nc_5', 0.0, -13.2, 2); N('f3_nc_6', 5.2, -13.0, 2);
  N('f3_ov_n_out', 9.0, -13.0, 2); N('f3_ov_softn_out', 11.0, -13.0, 2); N('f3_nc_7', 14.5, -13.0, 2);
  N('f3_nc_8', 16.0, -11.0, 2);
  // executive office
  N('f3_ex_e_in', -5.2, -7.0, 2); N('f3_ex_w_in', -12.8, -7.0, 2);
  N('f3_ex_s_in1', -11.0, -3.0, 2); N('f3_ex_s_in2', -9.0, -3.0, 2);
  N('f3_ex_nsoft_in', -9.0, -8.8, 2); N('f3_ex_1', -12.8, -3.2, 2); N('f3_ex_2', -6.0, -3.2, 2);
  N('f3_ex_3', -11.9, -8.7, 2);
  // west perimeter F3
  N('f3_wp_1', -16.0, -9.0, 2); N('f3_exec_w_out', -15.2, -7.0, 2); N('f3_wp_2', -16.0, -3.0, 2);
  N('f3_wp_3', -16.0, 1.2, 2); N('f3_wp_6', -16.0, 12.4, 2);
  N('f3_lw_1', -11.0, -0.9, 2); N('f3_lw_2', -9.0, -0.9, 2); N('f3_lw_3', -12.4, 3.8, 2);
  N('f3_lw_4', -8.2, 3.6, 2); N('f3_lw_5', -8.2, 7.6, 2); N('f3_lw_6', -8.2, 10.8, 2);
  N('f3_lw_7', -12.0, 11.4, 2); N('f3_lw_8', -5.4, 12.4, 2);
  // overwatch room
  N('f3_ov_w_in', 5.2, -9.0, 2); N('f3_ov_e_in', 10.8, -9.0, 2); N('f3_ov_e_out', 13.3, -9.0, 2);
  N('f3_ov_s_in', 7.0, -3.0, 2); N('f3_ov_softs_in', 9.0, -3.0, 2); N('f3_ov_n_in', 9.0, -10.9, 2);
  N('f3_ov_softn_in', 11.0, -10.9, 2); N('f3_ov_1', 6.3, -5.3, 2); N('f3_ov_2', 9.7, -5.2, 2);
  N('f3_ov_3', 6.3, -7.8, 2); N('f3_ov_4', 9.4, -8.2, 2);
  // east gallery F3
  N('f3_eg_1', 11.6, 6.4, 2); N('f3_eg_2', 11.6, 9.4, 2); N('f3_eg_3', 12.6, 12.6, 2);
  N('f3_eg_4', 15.2, 11.8, 2); N('f3_eg_5', 15.2, 8.0, 2); N('f3_eg_6', 15.2, 2.8, 2);
  N('f3_eg_7', 16.0, -2.2, 2); N('f3_eg_8', 16.0, -6.0, 2);
  N('f3_n_stair_top', 0.0, -5.1, 2);

  return raw;
}

export const NAV_NODES = buildNavNodes();
export const NAV_NODE_BY_NAME = Object.fromEntries(NAV_NODES.map((n, i) => [n.name, { ...n, index: i }]));

// Manual edges (ramp chains).  Names must exist in NAV_NODES.
export const NAV_LINKS = [
  ['w_stair_bottom', 'w_stair_mid'], ['w_stair_mid', 'w_stair_top'],
  ['e_stair_bottom', 'e_stair_mid'], ['e_stair_mid', 'e_stair_top'],
  ['f2_c_stair_bottom', 'c_stair_mid'], ['c_stair_mid', 'f3_c_top'],
  ['f2_n_stair_bottom', 'n_stair_mid'], ['n_stair_mid', 'f3_n_stair_top'],
];

// Attacker bot staging order: each bot gets a site-based goal + offensive lane.
export const LANE_SPLIT = {
  A: { main: 0, flank: 1 },
  B: { main: 1, flank: 0 },
};
