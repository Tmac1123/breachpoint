/**
 * Procedural texture generators (ported from the graphics quality lab, level 5).
 * Pure functions with no DOM or Three.js, so they run inside a Web Worker.
 */

// ---------------------------------------------------------------- noise
function hash(x: number, y: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, px: number, py: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px;
  const y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Tileable fbm over u,v in [0,1). */
function fbm(u: number, v: number, fx: number, fy: number, oct: number, s: number) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(u * fx, v * fy, fx, fy, s + i * 17);
    norm += amp; fx *= 2; fy *= 2; amp *= 0.5;
  }
  return sum / norm;
}
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------- procedural textures
export interface Px { r: number; g: number; b: number; h: number; ro: number }
export type Gen = (u: number, v: number, o: Px) => void;

/** Big ashlar sandstone blocks, 4 rows x 2 blocks per tile. */
const sandstone = (tint: [number, number, number], seed: number): Gen => (u, v, o) => {
  const rows = 4, cols = 2;
  const row = Math.floor(v * rows), fy = v * rows - row;
  const cx = u * cols + (row % 2) * 0.5, col = Math.floor(cx), fx = cx - col;
  const id = hash(((col % cols) + cols) % cols, row, seed);
  const n = fbm(u, v, 6, 6, 5, seed + 1);
  const fine = fbm(u, v, 48, 48, 2, seed + 3);
  const wob = (fbm(u, v, 24, 24, 2, seed + 5) - 0.5) * 0.02;
  const dEdge = Math.min(Math.min(fx, 1 - fx) / cols, Math.min(fy, 1 - fy) / rows) + wob;
  const block = sstep(0.004, 0.014, dEdge);
  const pit = sstep(0.62, 0.7, fbm(u, v, 20, 20, 3, seed + 7));
  const shade = (0.86 + 0.22 * id) * (0.86 + 0.28 * n) * (1 - 0.18 * pit) * (0.95 + 0.1 * fine);
  o.r = mix(0.62, tint[0] * shade, block);
  o.g = mix(0.55, tint[1] * shade, block);
  o.b = mix(0.44, tint[2] * shade, block);
  o.h = block * (0.7 + 0.3 * n) - pit * 0.15 + fine * 0.08;
  o.ro = 0.78 + 0.18 * fine;
};

/** Painted plaster with patches where it fell off and shows brick. */
const plaster = (c: [number, number, number], seed: number): Gen => (u, v, o) => {
  const n = fbm(u, v, 4, 4, 5, seed);
  const fine = fbm(u, v, 64, 64, 2, seed + 2);
  const m = fbm(u, v, 3, 3, 5, seed + 4);
  const patch = sstep(0.64, 0.665, m);
  const streak = fbm(u, v, 12, 2, 3, seed + 6);
  const s = (0.9 + 0.18 * n) * (0.97 + 0.06 * fine) * (1 - 0.12 * sstep(0.55, 0.8, streak));
  // brick under the plaster
  const br = 24, bc = 8;
  const row = Math.floor(v * br), fy = v * br - row;
  const bx = u * bc + (row % 2) * 0.5, fx = bx - Math.floor(bx);
  const mortar = sstep(0.04, 0.09, Math.min(fy, 1 - fy)) * sstep(0.015, 0.035, Math.min(fx, 1 - fx));
  const bid = hash(Math.floor(bx) % bc, row, seed + 9);
  const bs = (0.8 + 0.3 * bid) * mortar + 0.55 * (1 - mortar);
  o.r = mix(c[0] * s, 0.74 * bs, patch);
  o.g = mix(c[1] * s, 0.56 * bs, patch);
  o.b = mix(c[2] * s, 0.42 * bs, patch);
  o.h = mix(0.75 + 0.06 * n + 0.03 * fine, 0.35 * mortar + 0.1, patch);
  o.ro = mix(0.88, 0.92, patch);
};

/** Square stone floor slabs, 2x2 per tile, with wear and cracks. */
const slabs: Gen = (u, v, o) => {
  const k = 2;
  const ix = Math.floor(u * k), iy = Math.floor(v * k);
  const fx = u * k - ix, fy = v * k - iy;
  const id = hash(ix, iy, 31);
  const wob = (fbm(u, v, 16, 16, 2, 33) - 0.5) * 0.012;
  const d = Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy)) / k + wob;
  const slab = sstep(0.004, 0.012, d);
  const n = fbm(u, v, 8, 8, 5, 35);
  const fine = fbm(u, v, 64, 64, 2, 37);
  const crack = sstep(0.006, 0.0, Math.abs(fbm(u, v, 5, 5, 4, 39) - 0.5)) * sstep(0.5, 0.65, fbm(u, v, 3, 3, 2, 41));
  const s = (0.84 + 0.2 * id) * (0.88 + 0.24 * n) * (0.95 + 0.1 * fine) * (1 - 0.45 * crack);
  o.r = mix(0.46, 0.76 * s, slab);
  o.g = mix(0.40, 0.66 * s, slab);
  o.b = mix(0.32, 0.52 * s, slab);
  o.h = slab * (0.8 + 0.1 * n) - crack * 0.3 + fine * 0.05;
  o.ro = 0.7 + 0.2 * n;
};

/** Crate faces: planks, frame and a diagonal brace. */
const crate: Gen = (u, v, o) => {
  const planks = 5, p = Math.floor(v * planks), fy = v * planks - p;
  const grain = fbm(u, v, 2, 40, 4, 50 + p);
  const id = hash(p, 0, 51);
  const gap = sstep(0.0, 0.06, Math.min(fy, 1 - fy));
  const fr = Math.min(Math.min(u, 1 - u), Math.min(v, 1 - v));
  const frame = fr < 0.09 ? 1 : 0;
  const diag = Math.abs(u - v) < 0.07 ? 1 : 0;
  const board = Math.max(frame, diag);
  const s = (0.8 + 0.25 * id) * (0.8 + 0.35 * grain);
  const sb = (0.75 + 0.3 * grain);
  // old pine, gone grey-tan in the sun
  o.r = board ? 0.66 * sb : 0.62 * s * gap + 0.16 * (1 - gap);
  o.g = board ? 0.56 * sb : 0.52 * s * gap + 0.13 * (1 - gap);
  o.b = board ? 0.42 * sb : 0.38 * s * gap + 0.10 * (1 - gap);
  o.h = board ? 0.9 : 0.55 * gap + grain * 0.06;
  o.ro = 0.8;
};

/** Painted wooden slats (shutters, doors). */
const slats = (c: [number, number, number]): Gen => (u, v, o) => {
  const k = 8, f = u * k - Math.floor(u * k);
  const peel = sstep(0.62, 0.66, fbm(u, v, 4, 4, 4, 60));
  const grain = fbm(u, v, 40, 3, 3, 61);
  const gap = sstep(0.0, 0.08, Math.min(f, 1 - f));
  const s = 0.85 + 0.2 * grain;
  o.r = mix(c[0] * s, 0.50 * s, peel) * (0.5 + 0.5 * gap);
  o.g = mix(c[1] * s, 0.42 * s, peel) * (0.5 + 0.5 * gap);
  o.b = mix(c[2] * s, 0.33 * s, peel) * (0.5 + 0.5 * gap);
  o.h = 0.6 * gap - peel * 0.1;
  o.ro = mix(0.55, 0.85, peel);
};

const metal: Gen = (u, v, o) => {
  const rust = sstep(0.6, 0.75, fbm(u, v, 6, 6, 5, 70));
  const n = fbm(u, v, 32, 32, 3, 71);
  o.r = mix(0.42, 0.45, rust) * (0.9 + 0.2 * n) + rust * 0.15;
  o.g = mix(0.43, 0.25, rust) * (0.9 + 0.2 * n);
  o.b = mix(0.45, 0.14, rust) * (0.9 + 0.2 * n);
  o.h = 0.5 + rust * 0.2 * n;
  o.ro = mix(0.45, 0.9, rust);
};

const canvasStripes: Gen = (u, v, o) => {
  const s = Math.floor(u * 8) % 2;
  const n = fbm(u, v, 8, 8, 3, 80);
  const k = 0.88 + 0.16 * n;
  o.r = (s ? 0.75 : 0.92) * k; o.g = (s ? 0.2 : 0.86) * k; o.b = (s ? 0.16 : 0.72) * k;
  o.h = 0.5 + 0.05 * n; o.ro = 0.9;
};


// ---------------------------------------------------------------- registry
export type SurfaceKey = 'sand' | 'sandDark' | 'cream' | 'red' | 'floor' | 'crate' | 'shutter' | 'door' | 'metal' | 'awning';

export const SURFACES: Record<SurfaceKey, { gen: () => Gen; normal: number; max?: number }> = {
  sand: { gen: () => sandstone([0.86, 0.70, 0.48], 1), normal: 3 },
  sandDark: { gen: () => sandstone([0.74, 0.58, 0.40], 2), normal: 3 },
  cream: { gen: () => plaster([0.93, 0.84, 0.66], 10), normal: 2 },
  red: { gen: () => plaster([0.78, 0.30, 0.22], 20), normal: 2 },
  floor: { gen: () => slabs, normal: 3 },
  crate: { gen: () => crate, normal: 3, max: 1024 },
  shutter: { gen: () => slats([0.70, 0.69, 0.63]), normal: 2, max: 512 },
  door: { gen: () => slats([0.50, 0.37, 0.26]), normal: 2, max: 512 },
  metal: { gen: () => metal, normal: 1, max: 512 },
  awning: { gen: () => canvasStripes, normal: 1, max: 512 },
};

export interface TexData { size: number; color: Uint8Array; normal: Uint8Array; rough: Uint8Array }

/** Albedo, normal and roughness (green channel, as three.js reads it) for one surface. */
export function generate(key: SurfaceKey, requested: number): TexData {
  const def = SURFACES[key];
  const size = Math.min(requested, def.max ?? requested);
  const gen = def.gen();
  const n = size * size;
  const color = new Uint8Array(n * 4), h = new Float32Array(n), ro = new Float32Array(n);
  const o: Px = { r: 0, g: 0, b: 0, h: 0, ro: 0.8 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      o.h = 0.5; o.ro = 0.85;
      gen(x / size, y / size, o);
      const i = y * size + x;
      color[i * 4] = Math.min(255, Math.max(0, o.r * 255));
      color[i * 4 + 1] = Math.min(255, Math.max(0, o.g * 255));
      color[i * 4 + 2] = Math.min(255, Math.max(0, o.b * 255));
      color[i * 4 + 3] = 255;
      h[i] = o.h; ro[i] = o.ro;
    }
  }
  const normal = new Uint8Array(n * 4), rough = new Uint8Array(n * 4);
  const k = def.normal * size / 256;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
      const d = h[((y - 1 + size) % size) * size + x], u = h[((y + 1) % size) * size + x];
      let nx = (l - r) * k, ny = (d - u) * k, nz = 1;
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      normal[i * 4] = (nx * 0.5 + 0.5) * 255; normal[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; normal[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; normal[i * 4 + 3] = 255;
      rough[i * 4 + 1] = Math.min(255, ro[i] * 255); rough[i * 4 + 3] = 255;
    }
  }
  return { size, color, normal, rough };
}
