// ============================================================================
// BLACKSITE PROTOCOL — Optional external asset loading (GLB / GLTF / HDRI)
// ============================================================================
// The default build is fully self-contained: procedural guns, barricades,
// textures and environment lighting.  This module adds real GLTF support:
//
//   • public/assets/models/*.glb  — CC0 weapon models from the "Shooter Asset
//     Library" (https://github.com/Touhid-HZ/shooter-asset-library, itself a
//     redistribution of Quaternius Guns50 / Kenney packs, all CC0).
//   • public/assets/hdri/env.hdr  — optional CC0 HDRI from Poly Haven
//     (https://polyhaven.com/hdris). If absent, RoomEnvironment IBL is used.
//
// To add a new gun model: drop a .glb into public/assets/models, set its file
// name (without extension) on the weapon definition's `glb` field, and it will
// be auto-loaded and normalized into a first-person viewmodel.  If a model is
// missing, the procedural fallback gun is used instead.
// ============================================================================
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

const BASE = import.meta.env.BASE_URL || '/';

// Models shipped with the game. Extra files can be added freely.
export const MODEL_FILES = [
  'q-guns50-assaultrifle-1',
  'q-guns50-assaultrifle2-1',
  'q-guns50-submachinegun-1',
  'q-guns50-submachinegun-2',
  'q-guns50-shotgun-1',
  'q-guns50-sniperrifle-1',
  'q-guns50-bullpup-1',
  'q-guns50-pistol-1',
  // 'k-building-barricade-doorway-a' ships in public/assets/models but is not
  // preloaded: it points at an external "Textures/colormap.png" palette that is
  // not part of the bundle, and the game builds its barricades procedurally.
];

/**
 * Load all GLB models in parallel. Missing files resolve to null so the game
 * can always fall back to procedural meshes.
 * @returns {Promise<Record<string, THREE.Group|null>>}
 */
export async function loadModels(onProgress = null) {
  const loader = new GLTFLoader();
  const out = {};
  let done = 0;
  await Promise.all(MODEL_FILES.map(async (name) => {
    try {
      const gltf = await loader.loadAsync(`${BASE}assets/models/${name}.glb`);
      gltf.scene.name = name;
      out[name] = gltf.scene;
    } catch (err) {
      console.warn(`[assets] Optional model "${name}" not found — using procedural fallback.`);
      out[name] = null;
    } finally {
      done++;
      if (onProgress) onProgress(done / MODEL_FILES.length);
    }
  }));
  return out;
}

/**
 * Attempt to load an optional HDRI. Returns null when no HDR is present.
 */
export async function loadOptionalHDRI(renderer) {
  try {
    const loader = new RGBELoader();
    const tex = await loader.loadAsync(`${BASE}assets/hdri/env.hdr`);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromEquirectangular(tex).texture;
    tex.dispose();
    pmrem.dispose();
    return env;
  } catch {
    return null;
  }
}

/**
 * Normalize a loaded gun GLB so it points down -Z, sits around the local
 * origin, and is roughly `targetLength` metres long. Returns a wrapper Group
 * plus metadata used by the viewmodel builder.
 */
export function normalizeGunModel(source, { targetLength = 0.78, brighten = 1.9 } = {}) {
  const root = new THREE.Group();
  const model = source.clone(true);
  // Guns50 models run along +X. Rotate +X → -Z.
  model.rotation.y = Math.PI / 2;
  const holder = new THREE.Group();
  holder.add(model);
  root.add(holder);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const size = box.getSize(new THREE.Vector3());
  const scale = targetLength / Math.max(0.001, size.z);
  holder.scale.setScalar(scale);
  root.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(holder);
  const center = box2.getCenter(new THREE.Vector3());
  holder.position.sub(center); // center at local origin
  root.updateMatrixWorld(true);
  const finalBox = new THREE.Box3().setFromObject(holder);

  // Lift the dark source materials into a readable PBR gunmetal range.
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.receiveShadow = false;
    o.frustumCulled = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = mats.map((m) => {
      const nm = m.clone();
      if (nm.color) {
        nm.color.multiplyScalar(brighten);
        nm.color.r += 0.012;
      }
      nm.metalness = Math.min(1, Math.max(0.55, nm.metalness ?? 0.6));
      nm.roughness = Math.min(0.62, Math.max(0.28, nm.roughness ?? 0.42));
      nm.envMapIntensity = 1.35;
      nm.side = THREE.FrontSide;
      return nm;
    });
    o.material = Array.isArray(o.material) ? cloned : cloned[0];
  });
  return {
    root,
    length: finalBox.max.z - finalBox.min.z,
    height: finalBox.max.y - finalBox.min.y,
    width: finalBox.max.x - finalBox.min.x,
    topY: finalBox.max.y,
    frontZ: finalBox.min.z,
  };
}

/**
 * Recursively dispose a cloned object's geometries/materials (used when
 * cleaning up temporary models).
 */
export function disposeObject(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const arr = Array.isArray(o.material) ? o.material : [o.material];
      arr.forEach((m) => m.dispose && m.dispose());
    }
  });
}
