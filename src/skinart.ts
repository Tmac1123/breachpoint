import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { FIN, STK, type Finish, type Item } from './profile';

/**
 * Weapon finishes, drawn in code: a pattern painted in the gun's texture space, shaded by the
 * gun's own texture so its detail shows through, then worn away by a noise mask that grows with
 * the item's float (Factory New barely marked, Battle-Scarred down to bare metal in places).
 * The pattern seed shifts and turns the pattern, so two copies of one finish look different.
 * Stickers are decals projected onto the side of the gun.
 */

function rng(seed: number) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth value noise on a small lattice, sampled bilinearly (wrapping). */
function noiseField(S: number, cells: number, rand: () => number) {
  const g = new Float32Array(cells * cells);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  const out = new Float32Array(S * S);
  const k = cells / S;
  for (let y = 0; y < S; y++) {
    const fy = y * k, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
    const r0 = (y0 % cells) * cells, r1 = ((y0 + 1) % cells) * cells;
    for (let x = 0; x < S; x++) {
      const fx = x * k, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
      const c0 = x0 % cells, c1 = (x0 + 1) % cells;
      const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * sx;
      const b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * sx;
      out[y * S + x] = a + (b - a) * sy;
    }
  }
  return out;
}

/** Paint one finish's pattern onto a square canvas. */
export function drawPattern(g: CanvasRenderingContext2D, f: Finish, seed: number, S: number) {
  const r = rng(seed * 7919 + f.id.length * 131 + f.id.charCodeAt(0));
  const C = f.colors;
  const pick = (i: number) => C[i % C.length];
  g.save();
  g.fillStyle = C[0];
  g.fillRect(0, 0, S, S);
  // the seed turns and shifts the pattern
  g.translate(S / 2, S / 2);
  g.rotate((r() - 0.5) * 0.8);
  g.translate(-S / 2 + (r() - 0.5) * S * 0.3, -S / 2 + (r() - 0.5) * S * 0.3);
  const big = S * 1.6, o = -S * 0.3;
  switch (f.pattern) {
    case 'solid': {
      const gr = g.createLinearGradient(0, 0, 0, S);
      gr.addColorStop(0, pick(1)); gr.addColorStop(1, C[0]);
      g.fillStyle = gr; g.fillRect(o, o, big, big);
      break;
    }
    case 'camo': {
      for (let ci = 1; ci < C.length; ci++) {
        g.fillStyle = C[ci];
        for (let i = 0; i < 46; i++) {
          const x = o + r() * big, y = o + r() * big, rad = S * (0.03 + r() * 0.07);
          g.beginPath();
          const n = 7 + Math.floor(r() * 5);
          for (let k = 0; k <= n; k++) {
            const a = (k / n) * Math.PI * 2, rr = rad * (0.6 + r() * 0.8);
            const px = x + Math.cos(a) * rr * 1.6, py = y + Math.sin(a) * rr;
            if (k === 0) g.moveTo(px, py); else g.quadraticCurveTo(x + Math.cos(a - 0.3) * rr * 2, y + Math.sin(a - 0.3) * rr * 1.3, px, py);
          }
          g.fill();
        }
      }
      break;
    }
    case 'tiger': {
      g.fillStyle = pick(1); g.fillRect(o, o, big, big);
      g.fillStyle = C[0];
      for (let i = 0; i < 34; i++) {
        const y = o + r() * big, x = o + r() * big, len = S * (0.2 + r() * 0.35), w = S * (0.012 + r() * 0.03);
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x + len * 0.3, y - w * 3, x + len * 0.6, y + w * 3, x + len, y + (r() - 0.5) * w * 4);
        g.bezierCurveTo(x + len * 0.6, y + w * 4.5, x + len * 0.3, y + w * 0.5, x, y + w * 2);
        g.fill();
      }
      if (C[2]) { g.globalAlpha = 0.35; g.fillStyle = C[2]; for (let i = 0; i < 20; i++) g.fillRect(o + r() * big, o + r() * big, S * 0.15 * r(), S * 0.01); g.globalAlpha = 1; }
      break;
    }
    case 'digital': {
      const n = noiseField(64, 8, r), cell = S / 48;
      for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
        const v = n[y * 64 + x] + (r() - 0.5) * 0.18;
        g.fillStyle = C[Math.min(C.length - 1, Math.floor(v * C.length))];
        g.fillRect(o / 2 + x * cell, o / 2 + y * cell, cell + 0.5, cell + 0.5);
      }
      break;
    }
    case 'fade': {
      const a = r() * Math.PI;
      const gr = g.createLinearGradient(S / 2 - Math.cos(a) * S * 0.7, S / 2 - Math.sin(a) * S * 0.7, S / 2 + Math.cos(a) * S * 0.7, S / 2 + Math.sin(a) * S * 0.7);
      C.forEach((c, i) => gr.addColorStop(i / (C.length - 1), c));
      g.fillStyle = gr; g.fillRect(o, o, big, big);
      break;
    }
    case 'hex': {
      const R = S / 22;
      g.lineWidth = S / 300;
      for (let y = o, row = 0; y < o + big; y += R * 1.5, row++) {
        for (let x = o + (row % 2) * R * 0.866; x < o + big; x += R * 1.732) {
          g.beginPath();
          for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; g.lineTo(x + Math.cos(a) * R * 0.95, y + Math.sin(a) * R * 0.95); }
          g.closePath();
          if (C[2] && r() < 0.16) { g.fillStyle = C[2]; g.fill(); }
          g.strokeStyle = pick(1); g.stroke();
        }
      }
      break;
    }
    case 'waves': {
      const bands = 9 + Math.floor(r() * 5), ph = r() * 6;
      for (let i = bands; i >= 0; i--) {
        g.fillStyle = C[i % C.length];
        g.beginPath();
        const base = o + (i / bands) * big;
        g.moveTo(o, o + big);
        for (let x = o; x <= o + big; x += S / 64) g.lineTo(x, base + Math.sin(x / S * 9 + ph + i) * S * 0.035 + Math.sin(x / S * 23 + i * 2) * S * 0.01);
        g.lineTo(o + big, o + big);
        g.fill();
      }
      break;
    }
    case 'marble': {
      g.lineCap = 'round';
      for (let i = 0; i < 70; i++) {
        g.strokeStyle = C[1 + (i % (C.length - 1))];
        g.globalAlpha = 0.25 + r() * 0.6;
        g.lineWidth = S * (0.002 + r() * 0.012);
        g.beginPath();
        let x = o + r() * big, y = o + r() * big;
        g.moveTo(x, y);
        for (let k = 0; k < 8; k++) { const nx = x + (r() - 0.3) * S * 0.18, ny = y + (r() - 0.5) * S * 0.12; g.quadraticCurveTo(x + (r() - 0.5) * S * 0.1, y + (r() - 0.5) * S * 0.1, nx, ny); x = nx; y = ny; }
        g.stroke();
      }
      g.globalAlpha = 1;
      break;
    }
    case 'stripes': {
      const w = S / (8 + Math.floor(r() * 6));
      g.rotate(-0.5);
      for (let i = -40; i < 40; i++) { g.fillStyle = C[((i % C.length) + C.length) % C.length]; g.fillRect(i * w, -S * 2, w + 0.5, S * 4); }
      break;
    }
    case 'geo': {
      const t = S / 12;
      for (let y = o; y < o + big; y += t) for (let x = o; x < o + big; x += t) {
        g.fillStyle = C[Math.floor(r() * C.length)];
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + t, y); g.lineTo(x, y + t); g.fill();
        g.fillStyle = C[Math.floor(r() * C.length)];
        g.beginPath(); g.moveTo(x + t, y); g.lineTo(x + t, y + t); g.lineTo(x, y + t); g.fill();
      }
      break;
    }
    case 'splatter': {
      for (let i = 0; i < 260; i++) {
        g.fillStyle = C[1 + Math.floor(r() * (C.length - 1))];
        g.globalAlpha = 0.5 + r() * 0.5;
        const x = o + r() * big, y = o + r() * big, rad = S * Math.pow(r(), 3) * 0.05 + S * 0.002;
        g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
        if (r() < 0.3) { g.lineWidth = rad * 0.4; g.strokeStyle = g.fillStyle; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * rad * 8, y + (r() - 0.5) * rad * 8); g.stroke(); }
      }
      g.globalAlpha = 1;
      break;
    }
    case 'circuit': {
      g.lineWidth = S / 260;
      g.shadowBlur = S / 120;
      for (let i = 0; i < 90; i++) {
        const c = C[1 + (i % (C.length - 1))];
        g.strokeStyle = c; g.shadowColor = c; g.fillStyle = c;
        let x = o + Math.round(r() * 40) * big / 40, y = o + Math.round(r() * 40) * big / 40;
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 4; k++) { if (r() < 0.5) x += (r() - 0.5) * S * 0.25; else y += (r() - 0.5) * S * 0.25; g.lineTo(x, y); }
        g.stroke();
        g.beginPath(); g.arc(x, y, S / 160, 0, Math.PI * 2); g.fill();
      }
      g.shadowBlur = 0;
      break;
    }
    case 'tile': {
      const t = S / 8;
      for (let y = o, j = 0; y < o + big; y += t, j++) for (let x = o, i = 0; x < o + big; x += t, i++) {
        g.fillStyle = C[(i + j) % 2 === 0 ? 1 % C.length : 0];
        g.fillRect(x, y, t, t);
        g.fillStyle = pick(2 + ((i + j) % 2));
        g.beginPath(); g.moveTo(x + t / 2, y + t * 0.12); g.lineTo(x + t * 0.88, y + t / 2); g.lineTo(x + t / 2, y + t * 0.88); g.lineTo(x + t * 0.12, y + t / 2); g.fill();
        g.fillStyle = C[0];
        g.beginPath(); g.arc(x + t / 2, y + t / 2, t * 0.12, 0, Math.PI * 2); g.fill();
      }
      break;
    }
  }
  g.restore();
}

const SIZE = 1024;
let scratch: HTMLCanvasElement | null = null;
function canvas(S: number) { const c = document.createElement('canvas'); c.width = c.height = S; return c; }

/** Read an image's pixels at S x S (null if it isn't decoded yet). */
function pixels(img: CanvasImageSource | undefined, S: number): Uint8ClampedArray | null {
  const w = (img as { width?: number } | undefined)?.width;
  if (!img || !w) return null;
  scratch ??= canvas(S);
  if (scratch.width !== S) scratch.width = scratch.height = S;
  const g = scratch.getContext('2d', { willReadFrequently: true })!;
  g.clearRect(0, 0, S, S);
  g.drawImage(img, 0, 0, S, S);
  return g.getImageData(0, 0, S, S).data;
}

/**
 * The finished texture: pattern x the gun's own shading, then wear. `base` is the gun's
 * original colour map (null: pattern only).
 */
export function finishCanvas(f: Finish, float: number, seed: number, base: CanvasImageSource | null, S = SIZE): HTMLCanvasElement {
  const out = canvas(S);
  const g = out.getContext('2d', { willReadFrequently: true })!;
  drawPattern(g, f, seed, S);
  const pat = g.getImageData(0, 0, S, S);
  const P = pat.data;
  const B = base ? pixels(base, S) : null;
  // average brightness of the base so dark and light guns shade the same way
  let mean = 0.5;
  if (B) { let t = 0; for (let i = 0; i < B.length; i += 64) t += (B[i] * 0.3 + B[i + 1] * 0.59 + B[i + 2] * 0.11) / 255; mean = Math.max(0.05, t / (B.length / 64)); }
  const r = rng(seed + 17);
  const n1 = noiseField(S, 24, r), n2 = noiseField(S, 96, r), n3 = noiseField(S, 6, r);
  // wear: below the threshold the paint is gone and bare base shows; more float, more bare
  const wear = Math.min(1, float);
  const thresh = wear < 0.07 ? wear * 0.4 : 0.03 + wear * 0.62;
  for (let i = 0, p = 0; p < S * S; p++, i += 4) {
    let shade = 1;
    if (B) {
      const L = (B[i] * 0.3 + B[i + 1] * 0.59 + B[i + 2] * 0.11) / 255;
      shade = Math.min(1.45, Math.max(0.18, 0.3 + 0.75 * (L / mean)));
    }
    let rr = P[i] * shade, gg = P[i + 1] * shade, bb = P[i + 2] * shade;
    // grime and fading grow with wear
    const grime = 1 - wear * 0.28 * n3[p];
    rr *= grime; gg *= grime; bb *= grime;
    const w = n1[p] * 0.65 + n2[p] * 0.35;
    if (w < thresh) {
      // chipped: blend to the bare base (or bright steel without one) at the chip's soft edge
      const k = Math.min(1, (thresh - w) / 0.05);
      const br = B ? B[i] * 1.15 : 150, bg = B ? B[i + 1] * 1.15 : 150, bbb = B ? B[i + 2] * 1.15 : 155;
      rr += (br - rr) * k; gg += (bg - gg) * k; bb += (bbb - bb) * k;
    }
    P[i] = rr; P[i + 1] = gg; P[i + 2] = bb; P[i + 3] = 255;
  }
  g.putImageData(pat, 0, 0);
  return out;
}

const texCache = new Map<string, THREE.Texture>();
/** A finish texture, cached by key. */
export function finishTexture(key: string, f: Finish, float: number, seed: number, base: CanvasImageSource | null, S = SIZE) {
  let t = texCache.get(key);
  if (!t) {
    t = new THREE.CanvasTexture(finishCanvas(f, float, seed, base, S));
    t.flipY = false; // glTF texture space
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    texCache.set(key, t);
  }
  return t;
}

// ------------------------------------------------------------------ stickers

const stickerCache = new Map<string, THREE.Texture>();
/** Sticker art (our own): a die-cut badge with a simple picture or a word. */
export function stickerCanvas(id: string, S = 256): HTMLCanvasElement {
  const d = STK[id];
  const c = canvas(S), g = c.getContext('2d')!;
  if (!d) return c;
  const [c0, c1, c2] = d.colors;
  const m = S / 2;
  // white die-cut border, then the badge
  g.fillStyle = '#f7f4ee';
  g.beginPath(); g.arc(m, m, S * 0.48, 0, Math.PI * 2); g.fill();
  const holo = d.rarity === 'classified' || d.rarity === 'covert';
  if (holo) {
    const gr = g.createLinearGradient(0, 0, S, S);
    gr.addColorStop(0, c0); gr.addColorStop(0.5, c2 ?? c1); gr.addColorStop(1, c0);
    g.fillStyle = gr;
  } else g.fillStyle = c0;
  g.beginPath(); g.arc(m, m, S * 0.43, 0, Math.PI * 2); g.fill();
  g.fillStyle = c1; g.strokeStyle = c1; g.lineWidth = S * 0.035; g.lineCap = 'round'; g.lineJoin = 'round';
  const art = d.art;
  if (art.startsWith('word:')) {
    const w = art.slice(5);
    g.font = `800 ${S * (w.length > 4 ? 0.17 : 0.26)}px 'Chakra Petch', system-ui, sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = S * 0.03; g.strokeStyle = 'rgba(0,0,0,.35)';
    g.strokeText(w, m, m * 1.04);
    g.fillText(w, m, m * 1.04);
  } else if (art === 'sun') {
    g.beginPath(); g.arc(m, m, S * 0.15, 0, Math.PI * 2); g.fill();
    for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; g.beginPath(); g.moveTo(m + Math.cos(a) * S * 0.21, m + Math.sin(a) * S * 0.21); g.lineTo(m + Math.cos(a) * S * 0.33, m + Math.sin(a) * S * 0.33); g.stroke(); }
  } else if (art === 'anchor') {
    g.beginPath(); g.moveTo(m, S * 0.22); g.lineTo(m, S * 0.76); g.stroke();
    g.beginPath(); g.arc(m, S * 0.2, S * 0.05, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.moveTo(m - S * 0.12, S * 0.34); g.lineTo(m + S * 0.12, S * 0.34); g.stroke();
    g.beginPath(); g.arc(m, S * 0.52, S * 0.24, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
  } else if (art === 'fish') {
    g.beginPath(); g.ellipse(m - S * 0.04, m, S * 0.22, S * 0.12, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.moveTo(m + S * 0.14, m); g.lineTo(m + S * 0.32, m - S * 0.12); g.lineTo(m + S * 0.32, m + S * 0.12); g.fill();
    g.fillStyle = c0; g.beginPath(); g.arc(m - S * 0.16, m - S * 0.03, S * 0.025, 0, Math.PI * 2); g.fill();
  } else if (art === 'cactus') {
    g.lineWidth = S * 0.09;
    g.beginPath(); g.moveTo(m, S * 0.78); g.lineTo(m, S * 0.24); g.stroke();
    g.lineWidth = S * 0.06;
    g.beginPath(); g.moveTo(m, S * 0.55); g.lineTo(m - S * 0.15, S * 0.55); g.lineTo(m - S * 0.15, S * 0.36); g.stroke();
    g.beginPath(); g.moveTo(m, S * 0.48); g.lineTo(m + S * 0.14, S * 0.48); g.lineTo(m + S * 0.14, S * 0.3); g.stroke();
  } else if (art === 'pigeon') {
    g.beginPath(); g.ellipse(m, m + S * 0.04, S * 0.2, S * 0.13, -0.2, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(m - S * 0.17, m - S * 0.1, S * 0.08, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#e8a33a'; g.beginPath(); g.moveTo(m - S * 0.25, m - S * 0.1); g.lineTo(m - S * 0.32, m - S * 0.07); g.lineTo(m - S * 0.25, m - S * 0.05); g.fill();
    g.fillStyle = c0; g.beginPath(); g.arc(m - S * 0.19, m - S * 0.12, S * 0.015, 0, Math.PI * 2); g.fill();
  } else if (art === 'lighthouse') {
    g.fillStyle = c1;
    g.beginPath(); g.moveTo(m - S * 0.1, S * 0.78); g.lineTo(m - S * 0.06, S * 0.3); g.lineTo(m + S * 0.06, S * 0.3); g.lineTo(m + S * 0.1, S * 0.78); g.fill();
    g.fillStyle = c0; g.fillRect(m - S * 0.09, S * 0.45, S * 0.18, S * 0.07); g.fillRect(m - S * 0.1, S * 0.62, S * 0.2, S * 0.07);
    g.fillStyle = c2 ?? '#fff'; g.beginPath(); g.moveTo(m, S * 0.28); g.lineTo(m + S * 0.36, S * 0.18); g.lineTo(m + S * 0.36, S * 0.34); g.fill();
  }
  if (holo) {
    // foil sheen
    g.globalCompositeOperation = 'overlay';
    const gr = g.createLinearGradient(0, S, S, 0);
    gr.addColorStop(0.2, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,.55)'); gr.addColorStop(0.8, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(m, m, S * 0.43, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'source-over';
  }
  return c;
}
function stickerTexture(id: string) {
  let t = stickerCache.get(id);
  if (!t) { t = new THREE.CanvasTexture(stickerCanvas(id)); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; stickerCache.set(id, t); }
  return t;
}

// ------------------------------------------------------------------ putting it on a gun

interface Dressed { orig: Map<THREE.Mesh, THREE.Material>; decals: THREE.Mesh[] }

/** Material for one of a gun's meshes wearing a finish. */
function skinMaterial(orig: THREE.MeshStandardMaterial, it: Item): THREE.MeshStandardMaterial {
  const f = FIN[it.def];
  const m = orig.clone();
  m.map = finishTexture(`${orig.uuid}|${it.uid}`, f, it.float ?? 0.2, it.seed ?? 0, orig.map?.image ?? null);
  m.color.setRGB(1, 1, 1);
  if (f.gloss !== undefined) m.roughness = Math.max(0.12, 1 - f.gloss * 0.85);
  if (f.metal !== undefined) m.metalness = Math.max(m.metalness, f.metal * 0.6);
  return m;
}

/**
 * Put an item's finish and stickers on a gun model (or take them off with null). `root` is a
 * clone of the near gun model; its original materials are remembered on first use.
 */
export function dressGun(root: THREE.Object3D, it: Item | null) {
  const st: Dressed = root.userData.dressed ??= { orig: new Map(), decals: [] };
  if (!st.orig.size) root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) st.orig.set(m, m.material as THREE.Material); });
  for (const d of st.decals) { d.removeFromParent(); d.geometry.dispose(); }
  st.decals = [];
  for (const [mesh, mat] of st.orig) mesh.material = it ? skinMaterial(mat as THREE.MeshStandardMaterial, it) : mat;
  if (it?.stickers?.some(Boolean)) addStickers(root, it.stickers, st);
}

const _ray = new THREE.Raycaster();
function addStickers(root: THREE.Object3D, stickers: (string | null)[], st: Dressed) {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const meshes = [...st.orig.keys()];
  // the gun's own box, in its local frame
  const box = new THREE.Box3();
  for (const m of meshes) { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld.clone().premultiply(inv))); }
  const size = box.getSize(new THREE.Vector3());
  const long = size.z > 0.4;
  const s = long ? 0.042 : 0.026;
  stickers.forEach((id, slot) => {
    if (!id) return;
    // along the receiver, from behind the grip toward the muzzle, on the left side (the side you see)
    const t = long ? [0.48, 0.58, 0.68, 0.36][slot] : [0.35, 0.5, 0.65, 0.2][slot];
    const z = box.max.z - size.z * t;
    for (const yk of [0.62, 0.5, 0.72, 0.4]) {
      const y = box.min.y + size.y * yk;
      const from = new THREE.Vector3(box.min.x - 0.2, y, z).applyMatrix4(root.matrixWorld);
      const dir = new THREE.Vector3(1, 0, 0).transformDirection(root.matrixWorld);
      _ray.set(from, dir);
      const hit = _ray.intersectObjects(meshes, false)[0];
      if (!hit) continue;
      const mesh = hit.object as THREE.Mesh;
      const ori = new THREE.Euler().setFromQuaternion(root.getWorldQuaternion(new THREE.Quaternion()).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 2, 0))));
      const geo = new DecalGeometry(mesh, hit.point, ori, new THREE.Vector3(s, s, 0.06));
      if (!geo.attributes.position || geo.attributes.position.count === 0) continue;
      geo.applyMatrix4(inv);
      const mat = new THREE.MeshStandardMaterial({ map: stickerTexture(id), transparent: true, alphaTest: 0.1, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.45, metalness: 0 });
      const d = new THREE.Mesh(geo, mat);
      d.renderOrder = 1;
      root.add(d);
      st.decals.push(d);
      break;
    }
  });
}

/** Knife finish: the blade wears the pattern over the karambit's own blade texture. */
export function knifeFinishTexture(it: Item, bladeBase: CanvasImageSource | null) {
  return finishTexture(`knife|${it.uid}|${bladeBase ? 1 : 0}`, FIN[it.def], it.float ?? 0.1, it.seed ?? 0, bladeBase);
}

/** A butterfly knife's finish: the pattern on the blade, its darkest colour on the handles. */
export function dressButterfly(mats: THREE.MeshStandardMaterial[], it: Item) {
  const f = FIN[it.def];
  mats[0].map = knifeFinishTexture(it, null);
  mats[0].color.set(0xffffff);
  mats[0].metalness = (f.metal ?? 0.8) * 0.75;
  mats[0].roughness = 1 - (f.gloss ?? 0.7) * 0.8;
  mats[0].needsUpdate = true;
  mats[1].color.set(f.colors[0]).lerp(new THREE.Color(0.25, 0.25, 0.27), 0.35);
}
