import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildTaser, suppressor } from './gunparts';
import { GUNS, type GunId } from './weapons';

/**
 * Model registry. To swap a model, drop a new .glb into public/models/ and
 * change its path here.
 */
export const MODEL_FILES = {
  soldier: 'models/soldier.glb', // defenders' character + every soldier animation
  soldierAttack: 'models/soldier_attack.glb', // attackers' character (mesh only, same Mixamo rig)
  gloves: 'models/gloves.glb', // first-person gloves and sleeves, our own model (tools/gloves-asset.py)
  knife: 'models/knife_karambit.glb', // karambit (Tyler's model); finishes are models/knife/<skin>_{blade,handle}.webp
} as const;

/**
 * Guns: RETROFLESHED Arsenal 128 (see CREDITS.md), cut down by the asset
 * script: `near` = LOD0 with 1K textures (first person), `far` = LOD2 with
 * 256px textures (bots). The script stores the pack's sockets (grip, muzzle)
 * in the scene extras; guns are moved so the grip sits at the origin. The pack
 * is already in metres with the barrel down -Z.
 */
const GUN_IDS = (Object.keys(GUNS) as GunId[]).filter((id) => id !== 'taser'); // the taser is built in code
const gunFile = (id: GunId, far = false) => `models/gun_${id}${far ? '_far' : ''}.glb`;
/** First-person models the menu needs straight away (they take finishes); the rest load behind it, see gunsReady(). */
export const SKINNABLE: GunId[] = ['ak47', 'scar', 'm4', 'awm', 'mp9', 'mp5', 'm870', 'glock', 'beretta', 'deagle'];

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
  near: THREE.Group; // grip at origin, barrel down -Z, metres (the far model until gunsReady())
  far: THREE.Group;
  muzzle: THREE.Vector3; // muzzle point in that space
  hand: THREE.Vector3 | null; // handguard point in that space, for guns the usual spot doesn't suit
}

export interface LoadedModels {
  soldier: GLTF;
  soldierAttack: GLTF;
  knife: GLTF;
  guns: Record<GunId, LoadedGun>;
  props: Record<PropId, THREE.Object3D>;
  gloves: GLTF;
}

let loaded: LoadedModels | null = null;
let pending: Promise<LoadedModels> | null = null;
let restGuns: Promise<void> | null = null;

export function models(): LoadedModels {
  if (!loaded) throw new Error('models not loaded yet');
  return loaded;
}

type Sockets = Partial<Record<'grip' | 'muzzle' | 'handguard', [number, number, number]>>;

function fitGun(g: GLTF, id: GunId, near: boolean): { g: THREE.Group; muzzle: THREE.Vector3; hand: THREE.Vector3 | null } {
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
  if (GUNS[id].quiet) {
    const can = suppressor(id === 'usp' ? 0.0155 : 0.0175, id === 'usp' ? 0.15 : 0.16, near ? 24 : 10);
    can.position.copy(muzzle);
    out.add(can);
    muzzle = muzzle.clone().add(new THREE.Vector3(0, 0, -can.userData.length));
  }
  const hand = !SKINNABLE.includes(id) && sock.handguard ? new THREE.Vector3().fromArray(sock.handguard).sub(grip) : null;
  return { g: out, muzzle, hand };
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

/** Resolves once every gun's first-person model is in (they load while you're in the menu). */
export const gunsReady = () => loadModels().then(() => restGuns!);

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
  const gunUrls = [...GUN_IDS.map((id) => gunFile(id, true)), ...SKINNABLE.map((id) => gunFile(id))];
  const urls = [...Object.values(MODEL_FILES), ...gunUrls, ...Object.values(PROP_FILES)];
  let done = 0;
  const fetchModel = (u: string) => (__MODEL_EXT__ === '.json' ? loadJsonModel(loader, u) : loader.loadAsync(new URL(u, document.baseURI).href));
  const get = (u: string) => fetchModel(u).then((g) => {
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
    get(MODEL_FILES.gloves),
  ]).then(([soldier, soldierAttack, knife, gunG, propG, gloves]) => {
    const guns = {} as Record<GunId, LoadedGun>;
    GUN_IDS.forEach((id, i) => { const f = fitGun(gunG[i], id, false); guns[id] = { near: f.g, far: f.g, muzzle: f.muzzle, hand: f.hand }; });
    const swapIn = (id: GunId, g: GLTF) => { const f = fitGun(g, id, true); Object.assign(guns[id], { near: f.g, muzzle: f.muzzle, hand: f.hand }); };
    SKINNABLE.forEach((id, i) => swapIn(id, gunG[GUN_IDS.length + i]));
    const taser = buildTaser();
    guns.taser = { near: taser.g, far: taser.g, muzzle: taser.muzzle, hand: null };
    // the other guns' detailed models follow, a few at a time; one that won't load keeps its simple model
    const rest = GUN_IDS.filter((id) => !SKINNABLE.includes(id));
    const next = async (): Promise<void> => {
      for (let id = rest.shift(); id; id = rest.shift()) {
        const gun = id;
        await fetchModel(gunFile(gun)).then((g) => swapIn(gun, g)).catch((e) => console.warn(`${gun}: kept the simple model`, e));
      }
    };
    restGuns = Promise.all([next(), next(), next(), next()]).then(() => {});
    const props = Object.fromEntries(propIds.map((id, i) => [id, propG[i].scene])) as unknown as Record<PropId, THREE.Object3D>;
    loaded = { soldier, soldierAttack, knife, guns, props, gloves };
    return loaded;
  });
  pending.catch(() => (pending = null));
  return pending;
}
