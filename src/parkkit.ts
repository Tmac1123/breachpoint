import * as THREE from 'three';
import { rng } from './townkit';

/**
 * Surfaces for the green, brick-built map: brickwork, cut stone, slate, turf and gravel. Drawn on
 * canvases the first time a map needs them (nothing to download), each with a normal map worked
 * out from its own height drawing.
 */
export type ParkSurface = 'bricks' | 'ashlar' | 'slate' | 'grass' | 'gravel' | 'bed';

const S = 512;
type Ctx = CanvasRenderingContext2D;
const canvas = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
const grey = (v: number) => { const q = Math.max(0, Math.min(255, Math.round(v))); return `rgb(${q},${q},${q})`; };
const rgb = (c: number[], k = 1) => `rgb(${c.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))).join(',')})`;

function normals(h: HTMLCanvasElement, strength: number) {
  const src = h.getContext('2d')!.getImageData(0, 0, S, S).data, c = canvas(), g = c.getContext('2d')!, img = g.createImageData(S, S);
  const at = (x: number, y: number) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y + 1) - at(x, y - 1)) * strength, l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    img.data[i] = (dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (0.5 / l + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Courses of blocks, every other row shifted by half: used for bricks, cut stone and slates. */
function courses(g: Ctx, h: Ctx, R: () => number, cols: number, rows: number, gap: number, tones: number[][], joint: number[], ragged = 0) {
  g.fillStyle = rgb(joint); g.fillRect(0, 0, S, S);
  h.fillStyle = grey(60); h.fillRect(0, 0, S, S);
  const w = S / cols, d = S / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = (c + (r % 2) * 0.5) * w, y = r * d, tone = tones[Math.floor(R() * tones.length)], k = 0.86 + R() * 0.26, drop = R() * ragged, lift = 170 + R() * 50;
    for (const o of [0, -S]) {
      g.fillStyle = rgb(tone, k); g.fillRect(x + o + gap / 2, y + gap / 2, w - gap, d - gap + drop);
      g.fillStyle = 'rgba(255,240,220,0.10)'; g.fillRect(x + o + gap / 2, y + gap / 2, w - gap, 1.5);
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x + o + gap / 2, y + d - gap / 2 - 1.5 + drop, w - gap, 1.5);
      h.fillStyle = grey(lift); h.fillRect(x + o + gap / 2, y + gap / 2, w - gap, d - gap + drop);
    }
  }
}
function speckle(g: Ctx, R: () => number, n: number, tones: string[], min: number, max: number, wrap = true) {
  for (let i = 0; i < n; i++) {
    const x = R() * S, y = R() * S, s = min + R() * (max - min);
    g.fillStyle = tones[Math.floor(R() * tones.length)];
    for (const ox of wrap ? [0, -S] : [0]) for (const oy of wrap ? [0, -S] : [0]) { g.beginPath(); g.ellipse(x + ox + s, y + oy + s, s, s * (0.6 + R() * 0.4), R() * 3, 0, 7); g.fill(); }
  }
}

const done = new Map<ParkSurface, { map: THREE.Texture; normalMap: THREE.Texture }>();
export function parkSurface(kind: ParkSurface) {
  const had = done.get(kind);
  if (had) return had;
  const R = rng(kind.length * 131 + kind.charCodeAt(0)), c = canvas(), hc = canvas(), g = c.getContext('2d')!, h = hc.getContext('2d')!;
  let bump = 2;
  if (kind === 'bricks') { courses(g, h, R, 8, 24, 3, [[132, 92, 74], [142, 100, 80], [122, 86, 72], [152, 112, 88], [110, 82, 72], [138, 104, 88]], [142, 134, 120]); speckle(g, R, 700, ['rgba(40,24,18,0.18)', 'rgba(220,190,160,0.12)'], 0.5, 2); }
  else if (kind === 'ashlar') { courses(g, h, R, 3, 6, 4, [[134, 130, 118], [142, 137, 122], [126, 124, 114], [148, 141, 126]], [84, 82, 74]); speckle(g, R, 1500, ['rgba(60,62,50,0.12)', 'rgba(225,220,200,0.10)', 'rgba(70,80,48,0.10)'], 1, 5); speckle(h, R, 900, ['rgba(120,120,120,0.35)', 'rgba(230,230,230,0.25)'], 1, 4); }
  else if (kind === 'slate') { courses(g, h, R, 7, 9, 2, [[72, 78, 86], [80, 85, 92], [64, 70, 78], [86, 88, 90]], [38, 41, 45], 5); bump = 3; }
  else if (kind === 'grass') {
    g.fillStyle = '#5c6640'; g.fillRect(0, 0, S, S); h.fillStyle = grey(110); h.fillRect(0, 0, S, S);
    speckle(g, R, 90, ['rgba(96,112,54,0.25)', 'rgba(58,78,34,0.28)', 'rgba(128,122,70,0.16)'], 18, 60);
    for (let i = 0; i < 15000; i++) { // blades
      const x = R() * S, y = R() * S, a = R() * 6.28, l = 4 + R() * 8, k = 0.72 + R() * 0.6;
      g.strokeStyle = rgb(R() < 0.12 ? [142, 134, 90] : [92, 104, 60], k); h.strokeStyle = grey(110 * k + 30);
      for (const q of [g, h]) { q.lineWidth = 1.1; q.beginPath(); q.moveTo(x, y); q.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); q.stroke(); }
    }
    bump = 1.2;
  } else {
    const wet = kind === 'bed';
    g.fillStyle = wet ? '#4a4d3a' : '#9a8d74'; g.fillRect(0, 0, S, S); h.fillStyle = grey(70); h.fillRect(0, 0, S, S);
    for (let i = 0; i < 5200; i++) {
      const x = R() * S, y = R() * S, s = 1.5 + R() ** 2 * (wet ? 11 : 5), k = 0.75 + R() * 0.45, a = R() * 3;
      g.fillStyle = rgb(wet ? [92, 94, 72] : [164, 150, 124], k); h.fillStyle = grey(120 + R() * 110);
      for (const q of [g, h]) for (const ox of [0, S, -S]) for (const oy of [0, S, -S]) {
        if (x + ox < -14 || x + ox > S + 14 || y + oy < -14 || y + oy > S + 14) continue;
        q.beginPath(); q.ellipse(x + ox, y + oy, s, s * 0.7, a, 0, 7); q.fill();
      }
    }
  }
  const tex = (cv: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const out = { map: tex(c, true), normalMap: tex(normals(hc, bump), false) };
  done.set(kind, out);
  return out;
}
