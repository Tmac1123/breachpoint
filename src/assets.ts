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
  knife: 'models/knife_karambit.glb', // karambit (Tyler's model); finishes are models/knife/<skin>_{blade,handle}.webp
} as const;

/** First-person gloved arms (Unity Asset Store pack Tyler owns). Optional: the game falls back to the soldier's own arms. */
export const FPHANDS_FILE = 'models/fphands.glb';

/**
 * Guns: RETROFLESHED Arsenal 128 (see CREDITS.md), cut down by the asset
 * script: `near` = LOD0 with 1K textures (first person), `far` = LOD2 with
 * 256px textures (bots). The script stores the pack's sockets (grip, muzzle)
 * in the scene extras; guns are moved so the grip sits at the origin. The pack
 * is already in metres with the barrel down -Z.
 */
const GUN_IDS_ALL: GunId[] = ['ak47', 'scar', 'm4', 'awm', 'mp9', 'mp5', 'm870', 'glock', 'beretta', 'deagle'];
export const GUN_FILES = Object.fromEntries(
  GUN_IDS_ALL.map((id) => [id, { near: `models/gun_${id}.glb`, far: `models/gun_${id}_far.glb` }]),
) as Record<GunId, { near: string; far: string }>;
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
  knife: GLTF;
  guns: Record<GunId, LoadedGun>;
  props: Record<PropId, THREE.Object3D>;
  fpHands: GLTF | null;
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

/**
 * Artifact build: models are glTF JSON with the binary as base64. The artifact
 * page refuses fetch() of data: URIs, so decode it here, rebuild a GLB in
 * memory and parse that (images are separate files next to the JSON).
 */
async function loadJsonModel(loader: GLTFLoader, u: string): Promise<GLTF> {
  const url = new URL(servedPath(u), document.baseURI).href;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${u}: HTTP ${res.status}`);
  const json = await res.json();
  const uri: string = json.buffers[0].uri;
  const raw = atob(uri.slice(uri.indexOf(',') + 1));
  delete json.buffers[0].uri;
  const pad4 = (n: number) => (n + 3) & ~3;
  const jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jLen = pad4(jsonBytes.length), bLen = pad4(raw.length);
  const glb = new Uint8Array(12 + 8 + jLen + 8 + bLen);
  const dv = new DataView(glb.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, glb.length, true);
  dv.setUint32(12, jLen, true); dv.setUint32(16, 0x4e4f534a, true);
  glb.set(jsonBytes, 20);
  for (let i = jsonBytes.length; i < jLen; i++) glb[20 + i] = 0x20;
  const b0 = 20 + jLen;
  dv.setUint32(b0, bLen, true); dv.setUint32(b0 + 4, 0x004e4942, true);
  for (let i = 0; i < raw.length; i++) glb[b0 + 8 + i] = raw.charCodeAt(i);
  return loader.parseAsync(glb.buffer, url.slice(0, url.lastIndexOf('/') + 1));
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
  const urls = [...Object.values(MODEL_FILES), ...gunUrls, ...Object.values(PROP_FILES), FPHANDS_FILE];
  let done = 0;
  const get = (u: string) =>
    (__MODEL_EXT__ === '.json' ? loadJsonModel(loader, u) : loader.loadAsync(new URL(u, document.baseURI).href)).then((g) => {
      onProgress?.(++done, urls.length);
      return g;
    });
  const propIds = Object.keys(PROP_FILES) as PropId[];
  pending = Promise.all([
    get(MODEL_FILES.soldier),
    get(MODEL_FILES.soldierAttack),
    get(MODEL_FILES.knife),
    Promise.all(gunUrls.map(get)),
    Promise.all(propIds.map((id) => get(PROP_FILES[id]))),
    // optional: licensed first-person arms, not in the public repo (tools/fphands-asset.mjs)
    get(FPHANDS_FILE).catch(() => { onProgress?.(++done, urls.length); return null; }),
  ]).then(([soldier, soldierAttack, knife, gunG, propG, fpHands]) => {
    const guns = Object.fromEntries(GUN_IDS.map((id, i) => {
      const near = fitGun(gunG[i * 2]), far = fitGun(gunG[i * 2 + 1]);
      return [id, { near: near.g, far: far.g, muzzle: near.muzzle }];
    })) as Record<GunId, LoadedGun>;
    const props = Object.fromEntries(propIds.map((id, i) => [id, propG[i].scene])) as unknown as Record<PropId, THREE.Object3D>;
    loaded = { soldier, soldierAttack, knife, guns, props, fpHands };
    return loaded;
  });
  pending.catch(() => (pending = null));
  return pending;
}
