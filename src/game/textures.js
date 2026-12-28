// ============================================================================
// BLACKSITE PROTOCOL — Procedural PBR texture foundry
// ============================================================================
// Every texture in the default build is generated at runtime on a 2D canvas,
// so the game ships with zero texture downloads.  Each surface returns an
// albedo map, a derived tangent-space normal map and a roughness map, which are
// fed into MeshStandardMaterial / MeshPhysicalMaterial (true PBR metal/rough).
// Optional HDRI / GLB assets can replace or complement these — see
// src/game/assets.js and README.md.
// ============================================================================
import * as THREE from 'three';

// Deterministic RNG so textures look identical on every run.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(size) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  return c;
}

function configTexture(canvas, { srgb = true, repeat = [1, 1], aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

// Build a tangent-space normal map from the luminance of an albedo canvas.
function normalFromCanvas(src, strength = 2.2) {
  const size = Math.min(src.width, 256);
  const tmp = makeCanvas(size);
  const tctx = tmp.getContext('2d');
  tctx.drawImage(src, 0, 0, size, size);
  const data = tctx.getImageData(0, 0, size, size).data;
  const out = makeCanvas(size);
  const octx = out.getContext('2d');
  const img = octx.createImageData(size, size);
  const lum = (x, y) => {
    const xi = ((x % size) + size) % size;
    const yi = ((y % size) + size) % size;
    const i = (yi * size + xi) * 4;
    return (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (lum(x + 1, y) - lum(x - 1, y)) * strength;
      const dy = (lum(x, y + 1) - lum(x, y - 1)) * strength;
      // Image Y runs down; tangent-space OpenGL normal Y points up.
      let nx = -dx, ny = dy, nz = 1;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      img.data[i] = (nx * 0.5 + 0.5) * 255;
      img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  octx.putImageData(img, 0, 0);
  return out;
}

function roughnessFromCanvas(src, base = 0.7, variance = 0.18) {
  const size = 128;
  const tmp = makeCanvas(size);
  const tctx = tmp.getContext('2d');
  tctx.drawImage(src, 0, 0, size, size);
  const data = tctx.getImageData(0, 0, size, size).data;
  const out = makeCanvas(size);
  const octx = out.getContext('2d');
  const img = octx.createImageData(size, size);
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114) / 255;
    const r = Math.min(1, Math.max(0.04, base + (0.5 - lum) * variance * 2));
    const v = Math.round(r * 255);
    img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  octx.putImageData(img, 0, 0);
  return out;
}

// --------------------------------------------------------------- draw helpers
function speckle(ctx, S, rnd, count, colors, maxR = 1.6, alpha = 0.2) {
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = alpha * (0.3 + rnd() * 0.7);
    ctx.fillStyle = colors[(rnd() * colors.length) | 0];
    const r = 0.3 + rnd() * maxR;
    ctx.beginPath();
    ctx.arc(rnd() * S, rnd() * S, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function crack(ctx, S, rnd, x, y, len, color = 'rgba(20,20,20,0.45)', width = 1) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  let ang = rnd() * Math.PI * 2;
  for (let i = 0; i < len; i++) {
    ang += (rnd() - 0.5) * 0.9;
    x += Math.cos(ang) * (4 + rnd() * 8);
    y += Math.sin(ang) * (4 + rnd() * 8);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
}

// --------------------------------------------------------------- surfaces
const DRAW = {
  concrete(ctx, S, rnd) {
    ctx.fillStyle = '#7d8382';
    ctx.fillRect(0, 0, S, S);
    // Soft clouding.
    for (let i = 0; i < 26; i++) {
      const g = ctx.createRadialGradient(rnd() * S, rnd() * S, 0, rnd() * S, rnd() * S, 80 + rnd() * 130);
      const light = rnd() > 0.5;
      g.addColorStop(0, light ? 'rgba(210,214,212,0.10)' : 'rgba(20,25,28,0.10)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    }
    // Poured slab seams.
    ctx.strokeStyle = 'rgba(24,28,30,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, S * 0.5); ctx.lineTo(S, S * 0.5); ctx.stroke();
    ctx.strokeStyle = 'rgba(230,232,230,0.13)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, S * 0.5 + 2); ctx.lineTo(S, S * 0.5 + 2); ctx.stroke();
    // Form-tie holes.
    for (let ix = 0; ix < 4; ix++) for (let iy = 0; iy < 4; iy++) {
      const x = (ix + 0.5) * S / 4 + (rnd() - 0.5) * 8, y = (iy + 0.5) * S / 4 + (rnd() - 0.5) * 8;
      ctx.fillStyle = 'rgba(25,28,30,0.45)';
      ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill();
    }
    speckle(ctx, S, rnd, 2600, ['#30363a', '#c6cac8', '#5a6062', '#e4e6e2'], 1.5, 0.2);
    for (let i = 0; i < 5; i++) crack(ctx, S, rnd, rnd() * S, rnd() * S, 10, 'rgba(18,22,24,0.4)', 1);
    // Damp streaks near the bottom.
    const g = ctx.createLinearGradient(0, S * 0.75, 0, S);
    g.addColorStop(0, 'rgba(15,20,22,0)'); g.addColorStop(1, 'rgba(15,20,22,0.24)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  },

  concreteExt(ctx, S, rnd) {
    ctx.fillStyle = '#434d56';
    ctx.fillRect(0, 0, S, S);
    // Cladding panel joints.
    ctx.strokeStyle = 'rgba(10,14,18,0.55)'; ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, S - 4, S - 4);
    ctx.beginPath(); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(190,205,215,0.12)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, 5); ctx.lineTo(S, 5); ctx.stroke();
    // Rain streaks.
    for (let i = 0; i < 36; i++) {
      const x = rnd() * S, w = 2 + rnd() * 10, h = 40 + rnd() * 220;
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, 'rgba(12,16,20,0.28)'); g.addColorStop(1, 'rgba(12,16,20,0)');
      ctx.fillStyle = g; ctx.fillRect(x, rnd() * S * 0.5, w, h);
    }
    speckle(ctx, S, rnd, 1800, ['#20272d', '#8b99a3', '#59656f'], 1.8, 0.2);
  },

  drywall(ctx, S, rnd) {
    // Warm painted plaster; clearly lighter than the load-bearing concrete.
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, '#cfc2a8'); g.addColorStop(1, '#b5a58a');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    // Roller texture.
    for (let i = 0; i < 2000; i++) {
      ctx.globalAlpha = 0.06 + rnd() * 0.05;
      ctx.fillStyle = rnd() > 0.5 ? '#fff4dd' : '#6d604d';
      ctx.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 6, 1 + rnd() * 2);
    }
    ctx.globalAlpha = 1;
    // Panel joints at the edges (each 2 m wall panel gets stud seams).
    ctx.fillStyle = 'rgba(62,48,34,0.42)';
    ctx.fillRect(0, 0, 5, S); ctx.fillRect(S - 5, 0, 5, S);
    ctx.fillStyle = 'rgba(255,245,225,0.2)';
    ctx.fillRect(6, 0, 2, S);
    // Scuffs and hairline cracks.
    for (let i = 0; i < 14; i++) {
      ctx.strokeStyle = 'rgba(70,58,44,0.22)'; ctx.lineWidth = 1 + rnd() * 2;
      const x = rnd() * S, y = rnd() * S, a = rnd() * Math.PI;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * (10 + rnd() * 40), y + Math.sin(a) * 6); ctx.stroke();
    }
    // Dado shadow near bottom.
    const g2 = ctx.createLinearGradient(0, S * 0.82, 0, S);
    g2.addColorStop(0, 'rgba(70,55,35,0)'); g2.addColorStop(1, 'rgba(70,55,35,0.28)');
    ctx.fillStyle = g2; ctx.fillRect(0, 0, S, S);
  },

  steel(ctx, S, rnd) {
    ctx.fillStyle = '#5d6771';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) {
      ctx.globalAlpha = 0.05 + rnd() * 0.12;
      ctx.fillStyle = rnd() > 0.5 ? '#b8c4ce' : '#1b2228';
      ctx.fillRect(rnd() * S, rnd() * S, 40 + rnd() * 160, 1);
    }
    ctx.globalAlpha = 1;
    for (let i = 0; i < 10; i++) {
      ctx.strokeStyle = 'rgba(225,235,240,0.16)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(rnd() * S, rnd() * S); ctx.lineTo(rnd() * S, rnd() * S); ctx.stroke();
    }
    speckle(ctx, S, rnd, 500, ['#20262c', '#a7b4bd'], 1.2, 0.2);
  },

  reinforced(ctx, S, rnd) {
    ctx.fillStyle = '#414c58';
    ctx.fillRect(0, 0, S, S);
    // Diamond tread / X-brace plates.
    const g = ctx.createLinearGradient(0, 0, S, S);
    g.addColorStop(0, 'rgba(255,255,255,0.12)'); g.addColorStop(0.5, 'rgba(0,0,0,0.05)'); g.addColorStop(1, 'rgba(255,255,255,0.06)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = 'rgba(15,20,25,0.65)'; ctx.lineWidth = 12;
    ctx.strokeRect(14, 14, S - 28, S - 28);
    ctx.strokeStyle = 'rgba(160,175,190,0.35)'; ctx.lineWidth = 18;
    ctx.beginPath(); ctx.moveTo(34, 34); ctx.lineTo(S - 34, S - 34); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(S - 34, 34); ctx.lineTo(34, S - 34); ctx.stroke();
    ctx.strokeStyle = 'rgba(18,22,28,0.55)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(38, 38); ctx.lineTo(S - 38, S - 38); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(S - 38, 38); ctx.lineTo(38, S - 38); ctx.stroke();
    // Rivets.
    for (let ix = 0; ix < 7; ix++) for (let side = 0; side < 4; side++) {
      const t = 28 + ix * (S - 56) / 6;
      const pts = [[t, 26], [t, S - 26], [26, t], [S - 26, t]];
      const [x, y] = pts[side];
      ctx.fillStyle = 'rgba(12,16,20,0.8)'; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(205,218,228,0.65)'; ctx.beginPath(); ctx.arc(x - 1.2, y - 1.2, 2.2, 0, Math.PI * 2); ctx.fill();
    }
    speckle(ctx, S, rnd, 700, ['#1a2229', '#96a7b5'], 1.1, 0.18);
  },

  wood(ctx, S, rnd) {
    ctx.fillStyle = '#7c5a39';
    ctx.fillRect(0, 0, S, S);
    const planks = 5, ph = S / planks;
    for (let p = 0; p < planks; p++) {
      const shade = 0.86 + rnd() * 0.25;
      ctx.fillStyle = `rgba(${Math.round(124 * shade)},${Math.round(90 * shade)},${Math.round(57 * shade)},0.6)`;
      ctx.fillRect(0, p * ph, S, ph);
      // Grain.
      for (let i = 0; i < 34; i++) {
        ctx.strokeStyle = `rgba(45,28,14,${0.08 + rnd() * 0.16})`;
        ctx.lineWidth = 1 + rnd() * 1.5;
        const y = p * ph + rnd() * ph;
        ctx.beginPath();
        ctx.moveTo(0, y);
        for (let x = 0; x <= S; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.025 + rnd() * 2) * 3);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(20,12,6,0.55)'; ctx.fillRect(0, p * ph, S, 3);
      ctx.fillStyle = 'rgba(255,225,180,0.12)'; ctx.fillRect(0, p * ph + 3, S, 2);
    }
    for (let i = 0; i < 6; i++) {
      ctx.strokeStyle = 'rgba(30,18,8,0.35)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(rnd() * S, rnd() * S, 6 + rnd() * 8, 3 + rnd() * 4, rnd(), 0, Math.PI * 2); ctx.stroke();
    }
  },

  floorTile(ctx, S, rnd) {
    // 2x2 polished terrazzo tiles per canvas; one canvas covers a 2 m floor tile.
    const half = S / 2;
    for (let ix = 0; ix < 2; ix++) for (let iy = 0; iy < 2; iy++) {
      const x = ix * half, y = iy * half;
      const tone = 148 + Math.floor(rnd() * 16);
      ctx.fillStyle = `rgb(${tone},${tone - 5},${tone - 12})`;
      ctx.fillRect(x, y, half, half);
      // Warm-cool variation.
      const g = ctx.createLinearGradient(x, y, x + half, y + half);
      g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(40,45,55,0.10)');
      ctx.fillStyle = g; ctx.fillRect(x, y, half, half);
    }
    ctx.globalAlpha = 0.55;
    speckle(ctx, S, rnd, 1400, ['#3b4046', '#c6c1b6', '#8a6f58', '#5c6c78', '#e6e2d8'], 1.8, 0.3);
    ctx.globalAlpha = 1;
    // Grout lines.
    ctx.fillStyle = '#3d4042';
    ctx.fillRect(half - 2, 0, 4, S); ctx.fillRect(0, half - 2, S, 4);
    ctx.fillRect(0, 0, 2, S); ctx.fillRect(S - 2, 0, 2, S); ctx.fillRect(0, 0, S, 2); ctx.fillRect(0, S - 2, S, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(half + 2, 0, 1, S); ctx.fillRect(0, half + 2, S, 1);
  },

  carpet(ctx, S, rnd) {
    ctx.fillStyle = '#2e3947';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
      ctx.globalAlpha = 0.12 + rnd() * 0.18;
      ctx.fillStyle = rnd() > 0.5 ? '#4a5c70' : '#1b232d';
      ctx.fillRect(rnd() * S, rnd() * S, 2 + rnd() * 3, 1 + rnd() * 2);
    }
    ctx.globalAlpha = 1;
    // Subtle woven stripe.
    for (let y = 0; y < S; y += 32) {
      ctx.fillStyle = 'rgba(255,255,255,0.025)'; ctx.fillRect(0, y, S, 3);
    }
  },

  asphalt(ctx, S, rnd) {
    ctx.fillStyle = '#363b3e';
    ctx.fillRect(0, 0, S, S);
    speckle(ctx, S, rnd, 5000, ['#171a1c', '#8d9498', '#52585c', '#2a2e30'], 2.2, 0.28);
    for (let i = 0; i < 8; i++) crack(ctx, S, rnd, rnd() * S, rnd() * S, 16, 'rgba(8,10,12,0.5)', 1.5 + rnd() * 1.5);
    // Oil stains.
    for (let i = 0; i < 7; i++) {
      const g = ctx.createRadialGradient(rnd() * S, rnd() * S, 0, rnd() * S, rnd() * S, 70 + rnd() * 90);
      g.addColorStop(0, 'rgba(8,10,12,0.25)'); g.addColorStop(1, 'rgba(8,10,12,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
    }
  },

  ceiling(ctx, S, rnd) {
    ctx.fillStyle = '#d7dbde';
    ctx.fillRect(0, 0, S, S);
    const half = S / 2;
    // Acoustic pinhole board.
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = 'rgba(70,76,82,0.22)';
      ctx.fillRect(rnd() * S, rnd() * S, 1.5, 1.5);
    }
    ctx.strokeStyle = '#8b939a'; ctx.lineWidth = 5;
    ctx.strokeRect(2, 2, half - 4, half - 4); ctx.strokeRect(half + 2, 2, half - 4, half - 4);
    ctx.strokeRect(2, half + 2, half - 4, half - 4); ctx.strokeRect(half + 2, half + 2, half - 4, half - 4);
    // Faint water stain.
    const g = ctx.createRadialGradient(S * 0.72, S * 0.3, 4, S * 0.72, S * 0.3, 70);
    g.addColorStop(0, 'rgba(120,104,70,0.16)'); g.addColorStop(1, 'rgba(120,104,70,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  },
};

const SURFACE_SPECS = {
  concrete: { seed: 101, base: 0.82, variance: 0.15, normal: 2.0, draw: DRAW.concrete },
  concreteExt: { seed: 102, base: 0.78, variance: 0.16, normal: 2.6, draw: DRAW.concreteExt },
  drywall: { seed: 103, base: 0.86, variance: 0.1, normal: 1.2, draw: DRAW.drywall },
  steel: { seed: 104, base: 0.34, variance: 0.16, normal: 1.4, draw: DRAW.steel },
  reinforced: { seed: 105, base: 0.32, variance: 0.18, normal: 3.2, draw: DRAW.reinforced },
  wood: { seed: 106, base: 0.72, variance: 0.16, normal: 2.4, draw: DRAW.wood },
  floorTile: { seed: 107, base: 0.24, variance: 0.12, normal: 1.2, draw: DRAW.floorTile },
  carpet: { seed: 108, base: 0.95, variance: 0.08, normal: 1.4, draw: DRAW.carpet },
  asphalt: { seed: 109, base: 0.9, variance: 0.14, normal: 2.8, draw: DRAW.asphalt },
  ceiling: { seed: 110, base: 0.92, variance: 0.06, normal: 0.9, draw: DRAW.ceiling },
};

/**
 * Generate the full set of PBR maps.
 * @param {number} aniso max anisotropy supported by the renderer
 */
export function generateTextureLibrary(aniso = 4) {
  const lib = {};
  for (const [name, spec] of Object.entries(SURFACE_SPECS)) {
    const S = 512;
    const albedo = makeCanvas(S);
    const rnd = mulberry32(spec.seed);
    spec.draw(albedo.getContext('2d'), S, rnd);
    const normal = normalFromCanvas(albedo, spec.normal);
    const rough = roughnessFromCanvas(albedo, spec.base, spec.variance);
    lib[name] = {
      map: configTexture(albedo, { srgb: true, aniso }),
      normalMap: configTexture(normal, { srgb: false, aniso }),
      roughnessMap: configTexture(rough, { srgb: false, aniso }),
    };
  }
  return lib;
}

// ------------------------------------------------------------ sprite textures
export function makeRadialTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)', size = 128, hard = 0.15) {
  const c = makeCanvas(size);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * hard, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner); g.addColorStop(1, outer);
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeFlareTexture() {
  const S = 256;
  const c = makeCanvas(S);
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,240,190,0.9)');
  g.addColorStop(0.45, 'rgba(255,160,60,0.25)');
  g.addColorStop(1, 'rgba(255,120,20,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate((i / 6) * Math.PI * 2 + 0.3);
    const lg = ctx.createLinearGradient(0, 0, S / 2, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0.9)'); lg.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = lg;
    ctx.beginPath(); ctx.moveTo(0, -5); ctx.lineTo(S / 2, 0); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeSmokeTexture() {
  const S = 128;
  const c = makeCanvas(S);
  const ctx = c.getContext('2d');
  const rnd = mulberry32(55);
  for (let i = 0; i < 15; i++) {
    const x = S * 0.5 + (rnd() - 0.5) * S * 0.38, y = S * 0.5 + (rnd() - 0.5) * S * 0.38, r = S * (0.18 + rnd() * 0.2);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(0.6, 'rgba(240,244,248,0.1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeSiteMarkerTexture(id, color = '#ffb454', label = '') {
  const S = 512;
  const c = makeCanvas(S);
  const ctx = c.getContext('2d');
  const col = color;
  // Outer glow ring
  ctx.strokeStyle = col; ctx.lineWidth = 10; ctx.globalAlpha = 0.85;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 222, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 3; ctx.globalAlpha = 0.5;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 198, 0, Math.PI * 2); ctx.stroke();
  // Dashed outer ring
  ctx.setLineDash([22, 16]); ctx.lineWidth = 4; ctx.globalAlpha = 0.65;
  ctx.beginPath(); ctx.arc(S / 2, S / 2, 244, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // Corner brackets
  ctx.globalAlpha = 0.95; ctx.lineWidth = 12; ctx.strokeStyle = col;
  for (let i = 0; i < 4; i++) {
    ctx.save(); ctx.translate(S / 2, S / 2); ctx.rotate(i * Math.PI / 2 + Math.PI / 4);
    ctx.beginPath(); ctx.moveTo(150, 130); ctx.lineTo(150, 150); ctx.lineTo(130, 150); ctx.stroke(); ctx.restore();
  }
  // Crosshair lines
  ctx.globalAlpha = 0.35; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(S / 2, 20); ctx.lineTo(S / 2, 100); ctx.moveTo(S / 2, S - 100); ctx.lineTo(S / 2, S - 20);
  ctx.moveTo(20, S / 2); ctx.lineTo(100, S / 2); ctx.moveTo(S - 100, S / 2); ctx.lineTo(S - 20, S / 2); ctx.stroke();
  // Letter
  ctx.globalAlpha = 0.95; ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '800 250px "Arial Narrow", "Arial", sans-serif';
  ctx.shadowColor = col; ctx.shadowBlur = 36;
  ctx.fillText(id, S / 2, S / 2 - 6);
  ctx.shadowBlur = 0;
  ctx.font = '700 32px "Arial", sans-serif';
  ctx.fillText(label || 'PLANT SITE', S / 2, S / 2 + 142);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function makeLabelTexture(lines, { width = 512, height = 160, color = '#8fe6ff', align = 'left', font = '700 64px "Arial Narrow", Arial, sans-serif', bg = 'rgba(4,10,16,0.86)' } = {}) {
  const c = document.createElement('canvas');
  c.width = width; c.height = height;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.strokeRect(4, 4, width - 8, height - 8);
  ctx.fillStyle = color; ctx.textBaseline = 'middle';
  ctx.font = font;
  const arr = Array.isArray(lines) ? lines : [lines];
  const lh = height / (arr.length + 1);
  arr.forEach((line, i) => {
    ctx.font = i === 0 ? font : font.replace(/\d+px/, '28px');
    ctx.textAlign = align;
    const x = align === 'center' ? width / 2 : 28;
    ctx.fillText(line, x, lh * (i + 1));
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makeAllyTagTexture(name, color = '#ffb454') {
  const w = 256, h = 64;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(4,9,14,0.72)';
  ctx.beginPath(); ctx.roundRect(28, 8, w - 56, 36, 8); ctx.fill();
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '700 26px "Arial Narrow", Arial, sans-serif';
  ctx.fillText(name, w / 2, 27);
  ctx.beginPath(); ctx.moveTo(w / 2 - 9, 46); ctx.lineTo(w / 2 + 9, 46); ctx.lineTo(w / 2, 58); ctx.closePath(); ctx.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
