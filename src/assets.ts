import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Model registry. To swap a model, drop a new .glb into public/models/ and
 * change its path here. Guns are auto-fitted: give the real-world length in
 * metres and which way the barrel points in the file; the grip is assumed to
 * sit at the file's origin (nudge with `offset` if it doesn't).
 */
export const MODEL_FILES = {
  soldier: 'models/soldier.glb',
  rifle: 'models/rifle.glb',
  pistol: 'models/pistol.glb',
} as const;

/** Props placed by src/props.ts (all CC0, see CREDITS.md). Same rule: swap the file, keep the name. */
export const PROP_FILES = {
  acunit: 'models/acunit.glb',
  planter: 'models/planter.glb',
  railplanter: 'models/railplanter.glb',
  lamp: 'models/lamp.glb',
  palm: 'models/palm.glb',
  bush: 'models/bush.glb',
  tree: 'models/tree.glb',
  grass: 'models/grass.glb',
  car1: 'models/car1.glb',
  car2: 'models/car2.glb',
} as const;
export type PropId = keyof typeof PROP_FILES;

declare const __MODEL_EXT__: string; // '.json' in the artifact build (glTF JSON copy of each .glb)
const servedPath = (u: string) => (__MODEL_EXT__ === '.glb' ? u : u.replace(/\.glb$/, __MODEL_EXT__));

type Axis = '+x' | '-x' | '+z' | '-z';
export interface GunFit {
  length: number; // metres, muzzle to stock
  muzzle: Axis; // direction the barrel points in the source file
  offset?: [number, number, number]; // metres, applied after fitting (grip to origin)
  /** Mesh names that get the orange neon accent in first person. */
  neon?: string[];
}

export const GUN_FIT: Record<'rifle' | 'pistol', GunFit> = {
  rifle: { length: 0.9, muzzle: '+x', offset: [0, 0, 0], neon: ['DarkWood', 'Wood'] },
  pistol: { length: 0.21, muzzle: '+x', offset: [0, 0, 0], neon: ['Wood'] },
};

export interface LoadedModels {
  soldier: GLTF;
  rifle: THREE.Group; // fitted: grip at origin, barrel down -Z, metres
  pistol: THREE.Group;
  muzzle: Record<'rifle' | 'pistol', THREE.Vector3>; // muzzle point in fitted space
  props: Record<PropId, THREE.Object3D>;
}

let loaded: LoadedModels | null = null;
let pending: Promise<LoadedModels> | null = null;

export function models(): LoadedModels {
  if (!loaded) throw new Error('models not loaded yet');
  return loaded;
}

const ROT_Y: Record<Axis, number> = { '+x': Math.PI / 2, '-x': -Math.PI / 2, '+z': Math.PI, '-z': 0 };

function fitGun(src: THREE.Object3D, fit: GunFit) {
  const inner = src;
  inner.rotation.set(0, ROT_Y[fit.muzzle], 0);
  inner.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(inner);
  const k = fit.length / Math.max(1e-6, box.max.z - box.min.z);
  const g = new THREE.Group();
  inner.scale.multiplyScalar(k);
  if (fit.offset) inner.position.fromArray(fit.offset);
  g.add(inner);
  g.updateMatrixWorld(true);
  // muzzle: average of vertices within the front 3% of the gun
  const b2 = new THREE.Box3().setFromObject(g);
  const front = b2.min.z + fit.length * 0.03;
  const sum = new THREE.Vector3();
  let n = 0;
  const v = new THREE.Vector3();
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = true;
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      if (v.z <= front) { sum.add(v); n++; }
    }
  });
  const muzzle = n ? sum.divideScalar(n) : new THREE.Vector3(0, 0.05, b2.min.z);
  muzzle.z = b2.min.z;
  return { g, muzzle };
}

/** Load every model once; safe to call repeatedly. */
export function loadModels(onProgress?: (done: number, total: number) => void): Promise<LoadedModels> {
  if (loaded) return Promise.resolve(loaded);
  if (pending) return pending;
  const loader = new GLTFLoader();
  const urls = [...Object.values(MODEL_FILES), ...Object.values(PROP_FILES)];
  let done = 0;
  const get = (u: string) =>
    loader.loadAsync(new URL(servedPath(u), document.baseURI).href).then((g) => {
      onProgress?.(++done, urls.length);
      return g;
    });
  const propIds = Object.keys(PROP_FILES) as PropId[];
  pending = Promise.all([
    Promise.all([get(MODEL_FILES.soldier), get(MODEL_FILES.rifle), get(MODEL_FILES.pistol)]),
    Promise.all(propIds.map((id) => get(PROP_FILES[id]))),
  ]).then(([[soldier, r, p], propG]) => {
    const rifle = fitGun(r.scene, GUN_FIT.rifle);
    const pistol = fitGun(p.scene, GUN_FIT.pistol);
    const props = Object.fromEntries(propIds.map((id, i) => [id, propG[i].scene])) as unknown as Record<PropId, THREE.Object3D>;
    loaded = { soldier, rifle: rifle.g, pistol: pistol.g, muzzle: { rifle: rifle.muzzle, pistol: pistol.muzzle }, props };
    return loaded;
  });
  pending.catch(() => (pending = null));
  return pending;
}
