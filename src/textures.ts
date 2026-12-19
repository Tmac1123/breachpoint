import * as THREE from 'three';

/**
 * Procedural PBR textures. Each surface is drawn as albedo + height on canvases,
 * then a normal map and a roughness map are derived from them. No downloads, no licenses.
 */

export interface PbrSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

type Draw = (c: Ctx) => void;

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

class Ctx {
  a: CanvasRenderingContext2D; // albedo
  h: CanvasRenderingContext2D; // height (gray)
  r: CanvasRenderingContext2D; // roughness (gray)
  rand: () => number;
  constructor(public s: number, seed: number) {
    const mk = () => {
      const c = document.createElement('canvas');
      c.width = c.height = s;
      return c.getContext('2d', { willReadFrequently: true })!;
    };
    this.a = mk();
    this.h = mk();
    this.r = mk();
    this.rand = rng(seed);
  }
  fill(albedo: string, height: number, rough: number) {
    this.a.fillStyle = albedo; this.a.fillRect(0, 0, this.s, this.s);
    this.h.fillStyle = gray(height); this.h.fillRect(0, 0, this.s, this.s);
    this.r.fillStyle = gray(rough); this.r.fillRect(0, 0, this.s, this.s);
  }
  /** Speckle noise on albedo and height. Draws wrapped so tiles stay seamless. */
  grain(n: number, size: number, aAmt: number, hAmt: number) {
    for (let i = 0; i < n; i++) {
      const x = this.rand() * this.s, y = this.rand() * this.s, r = size * (0.4 + this.rand());
      const v = this.rand() < 0.5 ? 0 : 255;
      this.a.fillStyle = `rgba(${v},${v},${v},${this.rand() * aAmt})`;
      this.h.fillStyle = `rgba(${v},${v},${v},${this.rand() * hAmt})`;
      wrapRect(this.a, x, y, r, r, this.s);
      wrapRect(this.h, x, y, r, r, this.s);
    }
  }
  /** Soft blotches (stains, dirt). */
  blotch(n: number, rad: number, color: string, alpha: number, roughDelta = 0) {
    for (let i = 0; i < n; i++) {
      const x = this.rand() * this.s, y = this.rand() * this.s, r = rad * (0.5 + this.rand());
      for (const [dx, dy] of wrapOffsets(x, y, r, this.s)) {
        const g = this.a.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        g.addColorStop(0, rgba(color, alpha * this.rand()));
        g.addColorStop(1, rgba(color, 0));
        this.a.fillStyle = g;
        this.a.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
        if (roughDelta) {
          const gr = this.r.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
          const v = roughDelta > 0 ? 255 : 0;
          gr.addColorStop(0, `rgba(${v},${v},${v},${Math.abs(roughDelta)})`);
          gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
          this.r.fillStyle = gr;
          this.r.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
        }
      }
    }
  }
  /** Thin random crack lines, dark in albedo and carved in height. */
  cracks(n: number, len: number) {
    for (let i = 0; i < n; i++) {
      let x = this.rand() * this.s, y = this.rand() * this.s;
      let ang = this.rand() * Math.PI * 2;
      const pts: [number, number][] = [[x, y]];
      for (let k = 0; k < 8; k++) {
        ang += (this.rand() - 0.5) * 1.2;
        x += Math.cos(ang) * len / 8; y += Math.sin(ang) * len / 8;
        pts.push([x, y]);
      }
      for (const [ctx, col] of [[this.a, 'rgba(20,18,16,0.55)'], [this.h, 'rgba(0,0,0,0.9)']] as const) {
        ctx.strokeStyle = col; ctx.lineWidth = 1.2;
        ctx.beginPath(); pts.forEach(([px, py], j) => (j ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.stroke();
      }
    }
  }
}

function gray(v: number) { const c = Math.round(v * 255); return `rgb(${c},${c},${c})`; }
function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
function wrapOffsets(x: number, y: number, r: number, s: number): [number, number][] {
  const out: [number, number][] = [[0, 0]];
  const xs = x - r < 0 ? [s] : x + r > s ? [-s] : [];
  const ys = y - r < 0 ? [s] : y + r > s ? [-s] : [];
  for (const dx of xs) out.push([dx, 0]);
  for (const dy of ys) out.push([0, dy]);
  for (const dx of xs) for (const dy of ys) out.push([dx, dy]);
  return out;
}
function wrapRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, s: number) {
  for (const [dx, dy] of wrapOffsets(x + w / 2, y + h / 2, Math.max(w, h), s)) ctx.fillRect(x + dx, y + dy, w, h);
}

/** Sobel normal map from height canvas. */
function normalFromHeight(h: CanvasRenderingContext2D, s: number, strength: number): HTMLCanvasElement {
  const src = h.getImageData(0, 0, s, s).data;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const d = img.data;
  const H = (x: number, y: number) => src[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) {
    for (let x = 0; x < s; x++) {
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
      const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
      let nx = -dx * strength, ny = dy * strength, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      const i = (y * s + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function tex(c: HTMLCanvasElement, srgb: boolean, aniso: number): THREE.Texture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function build(size: number, seed: number, strength: number, aniso: number, draw: Draw): PbrSet {
  const c = new Ctx(size, seed);
  draw(c);
  return {
    map: tex(c.a.canvas, true, aniso),
    normalMap: tex(normalFromHeight(c.h, size, strength), false, aniso),
    roughnessMap: tex(c.r.canvas, false, aniso),
  };
}

// ---------------- surfaces ----------------

const ground: Draw = (c) => {
  const s = c.s;
  c.fill('#7d7a73', 0.6, 0.85);
  c.grain(9000, 1.6, 0.18, 0.35);
  c.blotch(14, s * 0.12, '#3d3a35', 0.35, 0.1);
  c.blotch(5, s * 0.08, '#1d1b1a', 0.45, -0.35); // oil stains are glossier
  // slab joints
  for (const ctx of [c.a, c.h]) {
    ctx.strokeStyle = ctx === c.a ? 'rgba(35,32,28,0.75)' : '#000';
    ctx.lineWidth = ctx === c.a ? 3 : 4;
    ctx.beginPath();
    ctx.moveTo(0, 1); ctx.lineTo(s, 1); ctx.moveTo(1, 0); ctx.lineTo(1, s);
    ctx.moveTo(0, s / 2); ctx.lineTo(s, s / 2); ctx.moveTo(s / 2, 0); ctx.lineTo(s / 2, s);
    ctx.stroke();
  }
  c.cracks(7, s * 0.25);
};

const brick: Draw = (c) => {
  const s = c.s;
  c.fill('#8a8378', 0.3, 0.95); // mortar
  const rows = 10, cols = 4, bh = s / rows, bw = s / cols;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? bw / 2 : 0;
    for (let k = -1; k < cols; k++) {
      const x = k * bw + off + 2, y = r * bh + 2, w = bw - 4, h = bh - 4;
      const tone = 0.75 + c.rand() * 0.3;
      const base = [168, 96, 70].map((v) => Math.round(v * tone));
      c.a.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
      wrapRect(c.a, x, y, w, h, s);
      c.h.fillStyle = gray(0.75 + c.rand() * 0.1);
      wrapRect(c.h, x, y, w, h, s);
      c.r.fillStyle = gray(0.75 + c.rand() * 0.15);
      wrapRect(c.r, x, y, w, h, s);
    }
  }
  c.grain(6000, 1.4, 0.15, 0.3);
  c.blotch(10, s * 0.15, '#2d2a26', 0.3); // grime
  // soot gradient toward the bottom
  const g = c.a.createLinearGradient(0, s * 0.6, 0, s);
  g.addColorStop(0, 'rgba(30,28,25,0)');
  g.addColorStop(1, 'rgba(30,28,25,0.22)');
  c.a.fillStyle = g; c.a.fillRect(0, 0, s, s);
};

const concrete: Draw = (c) => {
  const s = c.s;
  c.fill('#a3a29c', 0.5, 0.9);
  c.grain(12000, 1.2, 0.14, 0.4);
  c.blotch(18, s * 0.1, '#6d6b66', 0.3);
  c.blotch(6, s * 0.18, '#c9c7c0', 0.25);
  // form-tie holes and panel seams
  for (const [x, y] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
    c.a.fillStyle = 'rgba(40,40,40,0.7)';
    c.a.beginPath(); c.a.arc(x * s, y * s, s * 0.012, 0, 7); c.a.fill();
    c.h.fillStyle = '#000';
    c.h.beginPath(); c.h.arc(x * s, y * s, s * 0.012, 0, 7); c.h.fill();
  }
  for (const ctx of [c.a, c.h]) {
    ctx.strokeStyle = ctx === c.a ? 'rgba(60,58,55,0.6)' : '#111';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, s - 2, s - 2);
  }
  c.cracks(4, s * 0.2);
};

const wood: Draw = (c) => {
  const s = c.s;
  c.fill('#9b6d3e', 0.6, 0.75);
  const planks = 4, ph = s / planks;
  for (let p = 0; p < planks; p++) {
    const tone = 0.85 + c.rand() * 0.25;
    c.a.fillStyle = `rgb(${Math.round(158 * tone)},${Math.round(110 * tone)},${Math.round(62 * tone)})`;
    c.a.fillRect(0, p * ph + 2, s, ph - 4);
    // grain lines
    for (let k = 0; k < 18; k++) {
      const y = p * ph + 4 + c.rand() * (ph - 8);
      c.a.strokeStyle = `rgba(70,40,15,${0.15 + c.rand() * 0.2})`;
      c.h.strokeStyle = `rgba(0,0,0,${0.2 + c.rand() * 0.2})`;
      for (const ctx of [c.a, c.h]) {
        ctx.lineWidth = 1 + c.rand();
        ctx.beginPath(); ctx.moveTo(0, y);
        for (let x = 0; x <= s; x += s / 8) ctx.lineTo(x, y + Math.sin(x * 0.05 + k) * 2);
        ctx.stroke();
      }
    }
    // gaps between planks
    c.h.fillStyle = '#000'; c.h.fillRect(0, p * ph, s, 3);
    c.a.fillStyle = 'rgba(40,22,8,0.9)'; c.a.fillRect(0, p * ph, s, 3);
  }
  // frame and diagonal brace
  const fw = s * 0.09;
  c.a.fillStyle = '#6e4a24';
  c.a.fillRect(0, 0, s, fw); c.a.fillRect(0, s - fw, s, fw); c.a.fillRect(0, 0, fw, s); c.a.fillRect(s - fw, 0, fw, s);
  c.h.fillStyle = gray(0.95);
  c.h.fillRect(0, 0, s, fw); c.h.fillRect(0, s - fw, s, fw); c.h.fillRect(0, 0, fw, s); c.h.fillRect(s - fw, 0, fw, s);
  for (const [ctx, col] of [[c.a, '#6e4a24'], [c.h, gray(0.95)]] as const) {
    ctx.strokeStyle = col; ctx.lineWidth = fw * 0.9;
    ctx.beginPath(); ctx.moveTo(fw, fw); ctx.lineTo(s - fw, s - fw); ctx.stroke();
  }
  // nails
  for (const [x, y] of [[0.045, 0.045], [0.955, 0.045], [0.045, 0.955], [0.955, 0.955]]) {
    c.a.fillStyle = '#444'; c.a.beginPath(); c.a.arc(x * s, y * s, s * 0.012, 0, 7); c.a.fill();
  }
  c.grain(3000, 1.2, 0.12, 0.2);
};

const corrugated = (paint: string): Draw => (c) => {
  const s = c.s;
  c.fill(paint, 0.5, 0.55);
  // ribs: smooth sine in height
  const ribs = 8;
  for (let x = 0; x < s; x++) {
    const v = 0.5 + 0.5 * Math.sin((x / s) * ribs * Math.PI * 2);
    c.h.fillStyle = gray(0.2 + v * 0.6);
    c.h.fillRect(x, 0, 1, s);
    c.a.fillStyle = `rgba(255,255,255,${v * 0.06})`;
    c.a.fillRect(x, 0, 1, s);
  }
  c.grain(5000, 1, 0.1, 0.05);
  // rust streaks from the top and patches
  for (let i = 0; i < 14; i++) {
    const x = c.rand() * s, w = 2 + c.rand() * 6, h = s * (0.1 + c.rand() * 0.4);
    const g = c.a.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(110,52,22,0.55)');
    g.addColorStop(1, 'rgba(110,52,22,0)');
    c.a.fillStyle = g; c.a.fillRect(x, 0, w, h);
    c.r.fillStyle = 'rgba(255,255,255,0.25)'; c.r.fillRect(x, 0, w, h * 0.6);
  }
  c.blotch(10, s * 0.06, '#6b3418', 0.5, 0.3);
  c.blotch(8, s * 0.1, '#2a2522', 0.25);
  // top and bottom rails
  for (const y of [0, s - s * 0.05]) {
    c.a.fillStyle = 'rgba(20,20,20,0.35)'; c.a.fillRect(0, y, s, s * 0.05);
    c.h.fillStyle = gray(0.9); c.h.fillRect(0, y, s, s * 0.05);
  }
};

const metal: Draw = (c) => {
  c.fill('#4a4d52', 0.5, 0.45);
  c.grain(8000, 1, 0.12, 0.15);
  c.blotch(10, c.s * 0.1, '#2c2e31', 0.4, 0.2);
  c.blotch(6, c.s * 0.05, '#6b3418', 0.35, 0.3);
};

const plaster: Draw = (c) => {
  // the warehouse wall upper band
  c.fill('#c9bfae', 0.5, 0.9);
  c.grain(9000, 1.5, 0.12, 0.3);
  c.blotch(12, c.s * 0.15, '#8f8576', 0.25);
  c.cracks(5, c.s * 0.2);
};


const paving: Draw = (c) => {
  // large sun-bleached limestone pavers in running bond
  const s = c.s;
  c.fill('#8f8578', 0.2, 0.95); // grout
  const rows = 4, cols = 2, h = s / rows, w = s / cols;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? w / 2 : 0;
    for (let k = -1; k < cols; k++) {
      const x = k * w + off + 3, y = r * h + 3, ww = w - 6, hh = h - 6;
      const t = 0.88 + c.rand() * 0.18;
      c.a.fillStyle = `rgb(${Math.round(214 * t)},${Math.round(196 * t)},${Math.round(164 * t)})`;
      wrapRect(c.a, x, y, ww, hh, s);
      c.h.fillStyle = gray(0.7 + c.rand() * 0.1); wrapRect(c.h, x, y, ww, hh, s);
      c.r.fillStyle = gray(0.7 + c.rand() * 0.15); wrapRect(c.r, x, y, ww, hh, s);
    }
  }
  c.grain(9000, 1.5, 0.12, 0.3);
  c.blotch(10, s * 0.12, '#7a6a52', 0.25);
  c.blotch(6, s * 0.1, '#f2e6cc', 0.3);
  c.cracks(5, s * 0.12);
};

const sandstone: Draw = (c) => {
  // ashlar blocks: big warm stones with soft mortar lines
  const s = c.s;
  c.fill('#b9a07c', 0.35, 0.95);
  const rows = 6, cols = 3, bh = s / rows, bw = s / cols;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? bw / 2 : 0;
    for (let k = -1; k < cols; k++) {
      const x = k * bw + off + 2, y = r * bh + 2, w = bw - 4, h = bh - 4;
      const t = 0.86 + c.rand() * 0.2;
      c.a.fillStyle = `rgb(${Math.round(226 * t)},${Math.round(200 * t)},${Math.round(158 * t)})`;
      wrapRect(c.a, x, y, w, h, s);
      c.h.fillStyle = gray(0.72 + c.rand() * 0.12); wrapRect(c.h, x, y, w, h, s);
      c.r.fillStyle = gray(0.82 + c.rand() * 0.12); wrapRect(c.r, x, y, w, h, s);
    }
  }
  c.grain(10000, 1.6, 0.14, 0.35);
  c.blotch(14, s * 0.1, '#8a6f4c', 0.22);
  c.blotch(8, s * 0.12, '#fff3d8', 0.25);
};

const stucco: Draw = (c) => {
  // near-white render; tinted per building with material color
  const s = c.s;
  c.fill('#efe6d8', 0.5, 0.92);
  c.grain(14000, 1.8, 0.1, 0.45);
  c.blotch(16, s * 0.14, '#b8a990', 0.22);
  c.blotch(8, s * 0.2, '#ffffff', 0.3);
  // patches where the render fell off showing stone
  for (let i = 0; i < 3; i++) {
    const x = c.rand() * s, y = c.rand() * s, w = s * (0.08 + c.rand() * 0.1), h = s * (0.05 + c.rand() * 0.06);
    c.a.fillStyle = 'rgba(160,130,95,0.85)'; wrapRect(c.a, x, y, w, h, s);
    c.h.fillStyle = gray(0.3); wrapRect(c.h, x, y, w, h, s);
  }
  c.cracks(6, s * 0.18);
  // dirt rising from the bottom
  const g = c.a.createLinearGradient(0, s * 0.75, 0, s);
  g.addColorStop(0, 'rgba(120,95,65,0)');
  g.addColorStop(1, 'rgba(120,95,65,0.25)');
  c.a.fillStyle = g; c.a.fillRect(0, 0, s, s);
};

const clouds = (c: CanvasRenderingContext2D, s: number, R: () => number) => {
  for (let i = 0; i < 40; i++) {
    const x = s * (0.2 + R() * 0.6), y = s * (0.35 + R() * 0.35), r = s * (0.08 + R() * 0.14);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, s, s);
  }
};

export type SurfaceId = 'ground' | 'paving' | 'sandstone' | 'stucco' | 'brick' | 'concrete' | 'wood' | 'containerBlue' | 'containerRed' | 'containerGreen' | 'metal' | 'plaster';

export function makeSurfaces(size: number, aniso: number): Record<SurfaceId, PbrSet> {
  return {
    ground: build(size, 1, 2.5, aniso, ground),
    paving: build(size, 11, 3, aniso, paving),
    sandstone: build(size, 12, 3.5, aniso, sandstone),
    stucco: build(size, 13, 2.5, aniso, stucco),
    brick: build(size, 2, 4, aniso, brick),
    concrete: build(size, 3, 2.5, aniso, concrete),
    wood: build(Math.min(size, 256), 4, 3, aniso, wood),
    containerBlue: build(Math.min(size, 256), 5, 5, aniso, corrugated('#2c5f7c')),
    containerRed: build(Math.min(size, 256), 6, 5, aniso, corrugated('#9a3b26')),
    containerGreen: build(Math.min(size, 256), 7, 5, aniso, corrugated('#3f6a3a')),
    metal: build(Math.min(size, 256), 8, 2, aniso, metal),
    plaster: build(Math.min(size, 256), 9, 2, aniso, plaster),
  };
}

/** Small RGBA sprites for particles and decals. */
export function spriteTex(kind: 'smoke' | 'flash' | 'hole' | 'spark' | 'blood' | 'cloud'): THREE.Texture {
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
    const gr = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, 'rgba(255,255,230,1)');
    gr.addColorStop(0.25, 'rgba(255,200,90,0.9)');
    gr.addColorStop(1, 'rgba(255,120,20,0)');
    g.fillStyle = gr;
    g.translate(s / 2, s / 2);
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      g.beginPath(); g.moveTo(-s * 0.06, 0); g.lineTo(0, -s / 2); g.lineTo(s * 0.06, 0); g.fill();
    }
    g.beginPath(); g.arc(0, 0, s * 0.22, 0, 7); g.fill();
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
