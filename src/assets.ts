import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GunId } from './weapons';

/**
 * Model registry. To swap a model, drop a new .glb into public/models/ and
 * change its path here.
 */
export const MODEL_FILES = {
  soldier: 'models/soldier.glb', // defenders' character + every soldier animation
  soldierAttack: 'models/soldier_attack.glb', // attackers' character (mesh only, same Mixamo rig)
} as const;

/**
 * Guns: RETROFLESHED Arsenal 128 (see CREDITS.md), cut down by the asset
 * script: `near` = LOD0 with 1K textures (first person), `far` = LOD2 with
 * 256px textures (bots). The script stores the pack's sockets (grip, muzzle)
 * in the scene extras; guns are moved so the grip sits at the origin. The pack
 * is already in metres with the barrel down -Z.
 */
export const GUN_FILES: Record<GunId, { near: string; far: string }> = {
  ak47: { near: 'models/gun_ak47.glb', far: 'models/gun_ak47_far.glb' },
  scar: { near: 'models/gun_scar.glb', far: 'models/gun_scar_far.glb' },
  glock: { near: 'models/gun_glock.glb', far: 'models/gun_glock_far.glb' },
  beretta: { near: 'models/gun_beretta.glb', far: 'models/gun_beretta_far.glb' },
  deagle: { near: 'models/gun_deagle.glb', far: 'models/gun_deagle_far.glb' },
};
const GUN_IDS = Object.keys(GUN_FILES) as GunId[];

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

export interface LoadedGun {
  near: THREE.Group; // grip at origin, barrel down -Z, metres
  far: THREE.Group;
  muzzle: THREE.Vector3; // muzzle point in that space
}

export interface LoadedModels {
  soldier: GLTF;
  soldierAttack: GLTF;
  guns: Record<GunId, LoadedGun>;
  props: Record<PropId, THREE.Object3D>;
}

let loaded: LoadedModels | null = null;
let pending: Promise<LoadedModels> | null = null;

export function models(): LoadedModels {
  if (!loaded) throw new Error('models not loaded yet');
  return loaded;
}

type Sockets = Partial<Record<'grip' | 'muzzle', [number, number, number]>>;

function fitGun(g: GLTF) {
  const sock = (g.scene.userData.sockets ?? {}) as Sockets;
  const grip = new THREE.Vector3().fromArray(sock.grip ?? [0, 0, 0]);
  const inner = g.scene;
  inner.position.copy(grip).negate();
  inner.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  const out = new THREE.Group();
  out.add(inner);
  let muzzle: THREE.Vector3;
  if (sock.muzzle) muzzle = new THREE.Vector3().fromArray(sock.muzzle).sub(grip);
  else {
    out.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(out);
    muzzle = new THREE.Vector3(0, (b.min.y + b.max.y) / 2, b.min.z);
  }
  return { g: out, muzzle };
}

/** Load every model once; safe to call repeatedly. */
export function loadModels(onProgress?: (done: number, total: number) => void): Promise<LoadedModels> {
  if (loaded) return Promise.resolve(loaded);
  if (pending) return pending;
  const loader = new GLTFLoader();
  // Load embedded textures through <img> (blob: images are allowed) instead of
  // fetch(blob:), which the artifact page's content policy blocks.
  loader.register((parser) => {
    const tl = new THREE.TextureLoader(parser.options.manager);
    tl.setCrossOrigin(parser.options.crossOrigin);
    (parser as unknown as { textureLoader: THREE.Loader }).textureLoader = tl;
    return { name: 'img_textures' };
  });
  const gunUrls = GUN_IDS.flatMap((id) => [GUN_FILES[id].near, GUN_FILES[id].far]);
  const urls = [...Object.values(MODEL_FILES), ...gunUrls, ...Object.values(PROP_FILES)];
  let done = 0;
  const get = (u: string) =>
    loader.loadAsync(new URL(servedPath(u), document.baseURI).href).then((g) => {
      onProgress?.(++done, urls.length);
      return g;
    });
  const propIds = Object.keys(PROP_FILES) as PropId[];
  pending = Promise.all([
    get(MODEL_FILES.soldier),
    get(MODEL_FILES.soldierAttack),
    Promise.all(gunUrls.map(get)),
    Promise.all(propIds.map((id) => get(PROP_FILES[id]))),
  ]).then(([soldier, soldierAttack, gunG, propG]) => {
    const guns = Object.fromEntries(GUN_IDS.map((id, i) => {
      const near = fitGun(gunG[i * 2]), far = fitGun(gunG[i * 2 + 1]);
      return [id, { near: near.g, far: far.g, muzzle: near.muzzle }];
    })) as Record<GunId, LoadedGun>;
    const props = Object.fromEntries(propIds.map((id, i) => [id, propG[i].scene])) as unknown as Record<PropId, THREE.Object3D>;
    loaded = { soldier, soldierAttack, guns, props };
    return loaded;
  });
  pending.catch(() => (pending = null));
  return pending;
}
