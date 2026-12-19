import * as THREE from 'three';
import { generate as genSurface, SURFACES, SurfaceKey, TexData } from './texgen';

/**
 * Textures: PBR surface sets generated in Web Workers (see texgen.ts) and small
 * canvas sprites for particles. No downloads, no licenses.
 */

export interface PbrSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

/** Seeded RNG so textures look the same on every load. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clouds = (c: CanvasRenderingContext2D, s: number, R: () => number) => {
  for (let i = 0; i < 40; i++) {
    const x = s * (0.2 + R() * 0.6), y = s * (0.35 + R() * 0.35), r = s * (0.08 + R() * 0.14);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, s, s);
  }
};

/** Small RGBA sprites for particles and decals. */
export function spriteTex(kind: 'smoke' | 'flash' | 'hole' | 'spark' | 'blood' | 'cloud' | 'flame'): THREE.Texture {
  const s = kind === 'cloud' ? 256 : 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const R = rng(kind.length * 7);
  if (kind === 'cloud') {
    clouds(g, s, R);
  } else if (kind === 'smoke') {
    for (let i = 0; i < 14; i++) {
      const x = s / 2 + (R() - 0.5) * s * 0.35, y = s / 2 + (R() - 0.5) * s * 0.35, r = s * (0.15 + R() * 0.2);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.35)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, s, s);
    }
  } else if (kind === 'flash') {
    // the gradient is placed in the translated space, so it's centred on the canvas
    g.translate(s / 2, s / 2);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, s / 2);
    gr.addColorStop(0, 'rgba(255,255,230,1)');
    gr.addColorStop(0.25, 'rgba(255,200,90,0.9)');
    gr.addColorStop(1, 'rgba(255,120,20,0)');
    g.fillStyle = gr;
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      g.beginPath(); g.moveTo(-s * 0.06, 0); g.lineTo(0, -s / 2); g.lineTo(s * 0.06, 0); g.fill();
    }
    g.beginPath(); g.arc(0, 0, s * 0.22, 0, 7); g.fill();
  } else if (kind === 'flame') {
    // tongue of fire: hot core low down, licking up to a soft tip
    for (let i = 0; i < 3; i++) {
      g.save();
      g.translate(s / 2 + (i - 1) * s * 0.12, s * 0.68);
      g.scale(1, 2.1 - i * 0.3);
      const gr = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.26);
      gr.addColorStop(0, 'rgba(255,236,170,0.95)');
      gr.addColorStop(0.35, 'rgba(255,150,40,0.75)');
      gr.addColorStop(0.75, 'rgba(220,60,10,0.3)');
      gr.addColorStop(1, 'rgba(160,30,0,0)');
      g.fillStyle = gr;
      g.beginPath(); g.arc(0, 0, s * 0.26, 0, 7); g.fill();
      g.restore();
    }
  } else if (kind === 'hole') {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(10,8,6,1)');
    gr.addColorStop(0.25, 'rgba(25,22,18,0.95)');
    gr.addColorStop(0.45, 'rgba(60,55,50,0.5)');
    gr.addColorStop(1, 'rgba(60,55,50,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  } else if (kind === 'spark') {
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,240,200,1)');
    gr.addColorStop(0.3, 'rgba(255,180,80,0.8)');
    gr.addColorStop(1, 'rgba(255,120,40,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  } else {
    for (let i = 0; i < 10; i++) {
      const x = s / 2 + (R() - 0.5) * s * 0.5, y = s / 2 + (R() - 0.5) * s * 0.5, r = s * (0.05 + R() * 0.15);
      g.fillStyle = 'rgba(120,10,10,0.8)';
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------- level-5 surfaces, generated off the main thread ----------------


export type SurfaceSet = Record<SurfaceKey, PbrSet>;

function dataTex(data: Uint8Array, size: number, srgb: boolean, aniso: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function toSet(d: TexData, aniso: number): PbrSet {
  return {
    map: dataTex(d.color, d.size, true, aniso),
    normalMap: dataTex(d.normal, d.size, false, aniso),
    roughnessMap: dataTex(d.rough, d.size, false, aniso),
  };
}

/**
 * Photo-scanned CC0 surfaces (Poly Haven / ambientCG, see CREDITS.md) that replace
 * the generated ones. Files live in public/textures/: <name>_c (colour), _n (normal), _r (roughness).
 */
export const PHOTO_SURFACES: Partial<Record<SurfaceKey, { c: string; n: string; r: string }>> = {
  cream: { c: 'cream_c', n: 'cream_n', r: 'cream_r' },
  red: { c: 'red_c', n: 'cream_n', r: 'cream_r' },
  sand: { c: 'sand_c', n: 'sand_n', r: 'sand_r' },
  sandDark: { c: 'sandDark_c', n: 'sandDark_n', r: 'sandDark_r' },
  floor: { c: 'floor_c', n: 'floor_n', r: 'floor_r' },
  metal: { c: 'metal_c', n: 'metal_n', r: 'metal_r' },
};

const texLoader = new THREE.TextureLoader();
function photoTex(name: string, srgb: boolean, aniso: number): Promise<THREE.Texture> {
  return texLoader.loadAsync(new URL(`textures/${name}.jpg`, document.baseURI).href).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = aniso;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  });
}
const photoCache = new Map<string, Promise<PbrSet>>();
function photoSet(key: SurfaceKey, aniso: number): Promise<PbrSet> {
  const f = PHOTO_SURFACES[key]!;
  const id = key + aniso;
  if (!photoCache.has(id)) {
    photoCache.set(id, Promise.all([photoTex(f.c, true, aniso), photoTex(f.n, false, aniso), photoTex(f.r, false, aniso)])
      .then(([map, normalMap, roughnessMap]) => ({ map, normalMap, roughnessMap })));
  }
  return photoCache.get(id)!;
}

/**
 * Generate every surface at the given size using a pool of Web Workers.
 * Falls back to the main thread if workers are unavailable.
 */
export async function loadSurfaces(size: number, aniso: number, onProgress: (done: number, total: number) => void): Promise<SurfaceSet> {
  const all = Object.keys(SURFACES) as SurfaceKey[];
  const photoKeys = all.filter((k) => PHOTO_SURFACES[k]);
  const keys = all.filter((k) => !PHOTO_SURFACES[k]);
  // biggest jobs first so the pool finishes together
  keys.sort((a, b) => (SURFACES[b].max ?? 1e9) - (SURFACES[a].max ?? 1e9));
  const out = {} as SurfaceSet;
  let done = 0;
  const total = all.length;
  onProgress(0, total);
  const finish = (d: TexData & { key: SurfaceKey }) => {
    out[d.key] = toSet(d, aniso);
    onProgress(++done, total);
  };
  const photos = Promise.all(photoKeys.map((k) => photoSet(k, aniso).then((set) => { out[k] = set; onProgress(++done, total); })))
    .catch(() => { for (const k of photoKeys) if (!out[k]) finish({ key: k, ...genSurface(k, size) }); });
  try {
    await generated();
  } finally {
    await photos;
  }
  return out;

  async function generated() {
  let workers: Worker[] = [];
  try {
    const n = Math.max(1, Math.min(keys.length, (navigator.hardwareConcurrency || 4) - 1, 6));
    for (let i = 0; i < n; i++) workers.push(new Worker(new URL('./texworker.ts', import.meta.url), { type: 'module' }));
  } catch {
    workers = [];
  }
  if (!workers.length) {
    for (const key of keys) {
      finish({ key, ...genSurface(key, size) });
      await new Promise((r) => setTimeout(r, 0)); // let the loading bar paint
    }
    return;
  }
  const queue = keys.slice();
  try {
    await Promise.all(workers.map((w) => new Promise<void>((resolve, reject) => {
      const next = () => {
        const key = queue.shift();
        if (!key) { w.terminate(); resolve(); return; }
        w.postMessage({ key, size });
      };
      w.onmessage = (e) => { finish(e.data); next(); };
      w.onerror = (e) => { w.terminate(); reject(e); };
      next();
    })));
  } catch {
    // a worker failed (blocked by the host page, for example): finish the rest here
    for (const key of keys) if (!out[key]) finish({ key, ...genSurface(key, size) });
  }
  }
}
