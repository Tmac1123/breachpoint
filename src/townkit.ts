import * as THREE from 'three';

/**
 * Everything small that makes the town look lived in, drawn from two texture sheets painted once
 * on a canvas while the map loads: cardboard, pallets, corrugated sheets and signs on one, and
 * see-through marks (stencils, cracks, stains) on the other. Two materials for all of it, so
 * hundreds of details cost a handful of draw calls.
 */

export function rng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cells of the solid sheet. */
export const T = {
  boxA: 0, boxB: 1, boxTop: 2, pallet: 3,
  tin: 4, contBlue: 5, contDoor: 6, planks: 7,
  posterA: 8, posterB: 9, sign: 10, sack: 11,
  block: 12, meter: 13, contGreen: 14, louver: 15,
} as const;
/** Cells of the see-through sheet. */
export const D = {
  siteA: 0, siteB: 1, arrow: 2, crack: 3,
  web: 4, slabs: 5, oil: 6, grit: 7,
  track: 8, soot: 9, tag: 10, drip: 11,
  scraps: 12, pocks: 13, drift: 14, drain: 15,
} as const;

const N = 4;

/** Point a geometry's 0..1 texture coordinates at one cell of a sheet. */
export function toCell(g: THREE.BufferGeometry, cell: number, flip = false, from = 0, count = Infinity) {
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const c = cell % N, r = Math.floor(cell / N), pad = 0.012;
  for (let i = from; i < Math.min(uv.count, from + count); i++) {
    const u = THREE.MathUtils.clamp(uv.getX(i), 0, 1), v = THREE.MathUtils.clamp(uv.getY(i), 0, 1);
    uv.setXY(i, (c + pad + (flip ? 1 - u : u) * (1 - 2 * pad)) / N, 1 - (r + 1 - pad - v * (1 - 2 * pad)) / N);
  }
  return g;
}

/** A box with one picture on its sides and another on its top. */
export function cellBox(w: number, h: number, d: number, side: number, top = side) {
  const g = new THREE.BoxGeometry(w, h, d);
  toCell(g, side, false, 0, 8); toCell(g, top, false, 8, 8); toCell(g, side, false, 16, 8);
  return g;
}

type Ctx = CanvasRenderingContext2D;
const PX = 512;

function sheet(draw: (g: Ctx, cell: number, R: () => number) => void) {
  const c = document.createElement('canvas');
  c.width = c.height = PX * N;
  const g = c.getContext('2d')!;
  for (let i = 0; i < N * N; i++) {
    g.save();
    g.translate((i % N) * PX, Math.floor(i / N) * PX);
    g.beginPath(); g.rect(0, 0, PX, PX); g.clip();
    draw(g, i, rng(i * 97 + 13));
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const rgb = (r: number, g: number, b: number, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
/** Speckle and smears over a whole cell. */
function age(g: Ctx, R: () => number, n: number, dark: string, light: string) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = R() < 0.6 ? dark : light;
    const s = 1 + R() * R() * 5;
    g.fillRect(R() * PX, R() * PX, s, s * (0.4 + R()));
  }
}
function smears(g: Ctx, R: () => number, n: number, col: (a: number) => string, r0 = 30, r1 = 130) {
  for (let i = 0; i < n; i++) {
    const x = R() * PX, y = R() * PX, r = r0 + R() * (r1 - r0);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, col(0.05 + R() * 0.16)); gr.addColorStop(1, col(0));
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

function cardboard(g: Ctx, R: () => number, kind: 0 | 1 | 2) {
  g.fillStyle = rgb(164, 139, 108); g.fillRect(0, 0, PX, PX);
  // the flutes show through as faint lines
  for (let x = 0; x < PX; x += 5) { g.fillStyle = rgb(120, 88, 54, 0.05 + R() * 0.06); g.fillRect(x, 0, 2, PX); }
  smears(g, R, 14, (a) => rgb(96, 68, 40, a)); smears(g, R, 8, (a) => rgb(206, 184, 150, a));
  const edge = (a: number) => { g.strokeStyle = rgb(70, 48, 28, a); };
  g.lineWidth = 14; edge(0.28); g.strokeRect(0, 0, PX, PX);
  g.lineWidth = 5; edge(0.55); g.strokeRect(0, 0, PX, PX);
  // packing tape
  g.fillStyle = rgb(196, 170, 126, 0.75);
  if (kind === 2) { g.fillRect(PX / 2 - 30, 0, 60, PX); g.fillStyle = rgb(60, 40, 24, 0.7); g.fillRect(PX / 2 - 1.5, 0, 3, PX); return age(g, R, 260, rgb(70, 50, 30, 0.25), rgb(230, 205, 165, 0.25)); }
  g.fillRect(PX / 2 - 30, 0, 60, 90);
  const ink = rgb(74, 48, 32, 0.78);
  g.fillStyle = ink; g.strokeStyle = ink;
  if (kind === 0) {
    // "this way up" and a carrier's mark of our own: a sun over three waves
    for (const x of [70, 130]) { g.beginPath(); g.moveTo(x, 330); g.lineTo(x + 24, 372); g.lineTo(x + 8, 372); g.lineTo(x + 8, 430); g.lineTo(x - 8, 430); g.lineTo(x - 8, 372); g.lineTo(x - 24, 372); g.fill(); }
    g.fillRect(44, 440, 114, 7);
    g.beginPath(); g.arc(360, 352, 34, Math.PI, 0); g.fill();
    g.lineWidth = 8;
    for (const y of [372, 392, 412]) { g.beginPath(); for (let x = 300; x <= 420; x += 6) g.lineTo(x, y + Math.sin(x * 0.13) * 5); g.stroke(); }
    g.font = 'bold 26px Arial'; g.textAlign = 'center'; g.fillText('HALDEN FREIGHT', 360, 452);
  } else {
    g.fillStyle = rgb(226, 220, 206, 0.9); g.fillRect(292, 250, 170, 110);
    g.fillStyle = rgb(40, 36, 32, 0.8);
    for (let x = 306; x < 446; x += 3 + R() * 6) g.fillRect(x, 264, 1 + R() * 3, 44);
    for (const y of [320, 334]) g.fillRect(306, y, 80 + R() * 50, 6);
    g.font = 'bold 30px Arial'; g.fillStyle = ink; g.fillText('NET 18 KG', 54, 430);
    g.lineWidth = 4; g.strokeRect(46, 396, 180, 48);
  }
  age(g, R, 260, rgb(70, 50, 30, 0.25), rgb(230, 205, 165, 0.25));
}

function boards(g: Ctx, R: () => number, n: number, vertical: boolean, tone: [number, number, number], gap: string) {
  g.save();
  if (vertical) { g.translate(PX, 0); g.rotate(Math.PI / 2); }
  const w = PX / n;
  for (let i = 0; i < n; i++) {
    const k = 0.78 + R() * 0.4;
    g.fillStyle = rgb(tone[0] * k, tone[1] * k, tone[2] * k); g.fillRect(0, i * w, PX, w);
    for (let j = 0; j < 26; j++) { // grain
      const y = i * w + R() * w;
      g.strokeStyle = R() < 0.65 ? rgb(40, 28, 18, 0.12 + R() * 0.16) : rgb(236, 220, 192, 0.12);
      g.lineWidth = 0.6 + R() * 1.8;
      g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(PX * 0.3, y + R() * 8 - 4, PX * 0.6, y + R() * 8 - 4, PX, y + R() * 6 - 3); g.stroke();
    }
    if (R() < 0.6) { const x = R() * PX, y = i * w + w * (0.3 + R() * 0.4); g.fillStyle = rgb(52, 36, 24, 0.6); g.beginPath(); g.ellipse(x, y, 9, 5, 0, 0, 7); g.fill(); }
    g.fillStyle = gap; g.fillRect(0, i * w - 3, PX, 6);
    for (const x of [22, PX - 26]) { g.fillStyle = rgb(38, 30, 26, 0.8); g.beginPath(); g.arc(x, i * w + w * 0.5, 4, 0, 7); g.fill(); }
  }
  g.restore();
}

function tin(g: Ctx, R: () => number, tone: [number, number, number], ribs: number, rust: number, paint: boolean) {
  const w = PX / ribs;
  for (let i = 0; i < ribs; i++) {
    const gr = g.createLinearGradient(i * w, 0, (i + 1) * w, 0);
    const c = (k: number) => rgb(tone[0] * k, tone[1] * k, tone[2] * k);
    if (paint) { // pressed container wall: flat faces with shaded slopes
      gr.addColorStop(0, c(1.05)); gr.addColorStop(0.36, c(1)); gr.addColorStop(0.42, c(0.55)); gr.addColorStop(0.5, c(0.72)); gr.addColorStop(0.86, c(0.76)); gr.addColorStop(0.92, c(1.25)); gr.addColorStop(1, c(1.05));
    } else { gr.addColorStop(0, c(0.62)); gr.addColorStop(0.45, c(1.12)); gr.addColorStop(1, c(0.6)); }
    g.fillStyle = gr; g.fillRect(i * w, 0, w + 1, PX);
  }
  // rust: blooms that run downwards
  for (let i = 0; i < rust; i++) {
    const x = R() * PX, y = R() * PX, r = 4 + R() * R() * 34, len = r * (1 + R() * 5);
    const gr = g.createLinearGradient(0, y, 0, y + len);
    gr.addColorStop(0, rgb(112, 62, 34, 0.75)); gr.addColorStop(0.3, rgb(134, 82, 48, 0.4)); gr.addColorStop(1, rgb(134, 82, 48, 0));
    g.fillStyle = gr; g.fillRect(x - r / 2, y, r, len);
    if (r > 14) { g.fillStyle = rgb(92, 50, 30, 0.6); g.beginPath(); g.ellipse(x, y + 3, r * 0.55, r * 0.3, 0, 0, 7); g.fill(); }
  }
  smears(g, R, 10, (a) => rgb(60, 48, 38, a)); smears(g, R, 8, (a) => rgb(224, 214, 196, a));
  age(g, R, 500, rgb(66, 42, 28, 0.35), rgb(235, 230, 218, 0.2));
  const base = g.createLinearGradient(0, PX * 0.75, 0, PX);
  base.addColorStop(0, rgb(120, 98, 70, 0)); base.addColorStop(1, rgb(108, 86, 60, 0.45));
  g.fillStyle = base; g.fillRect(0, 0, PX, PX);
}

function solidCell(g: Ctx, cell: number, R: () => number) {
  switch (cell) {
    case T.boxA: return cardboard(g, R, 0);
    case T.boxB: return cardboard(g, R, 1);
    case T.boxTop: return cardboard(g, R, 2);
    case T.pallet: return boards(g, R, 6, false, [168, 144, 112], rgb(30, 22, 16));
    case T.planks: return boards(g, R, 7, true, [142, 130, 114], rgb(34, 28, 22, 0.9));
    case T.tin: return tin(g, R, [150, 150, 146], 16, 46, false);
    case T.contBlue: return tin(g, R, [92, 122, 140], 5, 26, true);
    case T.contGreen: return tin(g, R, [116, 124, 104], 5, 34, true);
    case T.contDoor: {
      tin(g, R, [88, 116, 134], 2, 20, true);
      g.fillStyle = rgb(20, 24, 28, 0.85); g.fillRect(PX / 2 - 4, 0, 8, PX);
      for (const x of [96, 196, 316, 416]) {
        g.fillStyle = rgb(30, 30, 30, 0.45); g.fillRect(x + 6, 0, 10, PX);
        g.fillStyle = rgb(156, 158, 154); g.fillRect(x, 0, 10, PX);
        for (const y of [30, 250, 470]) { g.fillStyle = rgb(120, 120, 116); g.fillRect(x - 9, y, 28, 14); }
      }
      for (const x of [110, 330]) { g.fillStyle = rgb(170, 170, 164); g.fillRect(x, 286, 78, 11); }
      g.fillStyle = rgb(228, 226, 216, 0.85); g.font = 'bold 30px Arial'; g.fillText('HLDU 402 118', 286, 92); g.fillText('4 210 KG', 286, 128);
      return;
    }
    case T.posterA: case T.posterB: {
      const a = cell === T.posterA;
      g.fillStyle = a ? rgb(206, 194, 166) : rgb(178, 190, 186); g.fillRect(0, 0, PX, PX);
      if (a) { // a travel print: sun, dunes and a tower
        g.fillStyle = rgb(196, 112, 66, 0.85); g.beginPath(); g.arc(330, 190, 84, 0, 7); g.fill();
        g.fillStyle = rgb(94, 118, 120, 0.9); g.beginPath(); g.moveTo(0, 330); g.quadraticCurveTo(180, 230, PX, 320); g.lineTo(PX, 420); g.lineTo(0, 420); g.fill();
        g.fillStyle = rgb(70, 60, 52, 0.9); g.fillRect(120, 160, 46, 160); g.beginPath(); g.moveTo(112, 160); g.lineTo(143, 112); g.lineTo(174, 160); g.fill();
        g.fillStyle = rgb(60, 48, 42); g.font = 'bold 58px Georgia'; g.textAlign = 'center'; g.fillText('SUNHOLD', 256, 480);
      } else {
        g.fillStyle = rgb(58, 84, 92, 0.9); g.fillRect(36, 40, 440, 190);
        g.fillStyle = rgb(222, 214, 192); g.font = 'bold 92px Arial'; g.textAlign = 'center'; g.fillText('MARKET', 256, 168);
        g.fillStyle = rgb(60, 56, 52, 0.85); for (let i = 0; i < 7; i++) g.fillRect(60, 270 + i * 30, 220 + R() * 170, 11);
      }
      // torn corners and sun-fade
      smears(g, R, 16, (q) => rgb(228, 222, 206, q * 1.6)); smears(g, R, 8, (q) => rgb(92, 78, 60, q));
      g.fillStyle = rgb(150, 144, 136);
      for (const [x, y] of [[0, 0], [PX, PX], [PX, 0]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + (x ? -1 : 1) * (40 + R() * 110), y); g.lineTo(x, y + (y ? -1 : 1) * (30 + R() * 90)); g.fill(); }
      return age(g, R, 300, rgb(80, 66, 50, 0.3), rgb(240, 236, 224, 0.4));
    }
    case T.sign: {
      g.fillStyle = rgb(44, 78, 82); g.fillRect(0, 0, PX, PX);
      g.strokeStyle = rgb(226, 222, 208); g.lineWidth = 14; g.strokeRect(22, 22, PX - 44, PX - 44);
      g.fillStyle = rgb(230, 226, 212); g.textAlign = 'center';
      g.font = 'bold 118px Georgia'; g.fillText('SALT', 256, 220); g.font = 'bold 118px Georgia'; g.fillText('LANE', 256, 350);
      g.font = 'bold 62px Georgia'; g.fillText('14', 256, 440);
      for (let i = 0; i < 9; i++) { g.fillStyle = rgb(70, 40, 26, 0.8); g.beginPath(); g.ellipse(R() < 0.5 ? R() * 60 : PX - R() * 60, R() * PX, 5 + R() * 18, 4 + R() * 14, R() * 3, 0, 7); g.fill(); }
      return;
    }
    case T.sack: {
      g.fillStyle = rgb(160, 138, 104); g.fillRect(0, 0, PX, PX);
      for (let i = 0; i < PX; i += 6) { g.fillStyle = rgb(78, 60, 38, 0.22); g.fillRect(i, 0, 2, PX); g.fillStyle = rgb(220, 200, 164, 0.16); g.fillRect(0, i, PX, 2); }
      smears(g, R, 24, (a) => rgb(72, 54, 34, a * 1.4));
      return;
    }
    case T.block: {
      g.fillStyle = rgb(146, 142, 134); g.fillRect(0, 0, PX, PX);
      smears(g, R, 18, (a) => rgb(80, 74, 66, a)); age(g, R, 2200, rgb(70, 66, 60, 0.4), rgb(210, 206, 196, 0.35));
      return;
    }
    case T.meter: {
      g.fillStyle = rgb(140, 142, 136); g.fillRect(0, 0, PX, PX);
      g.strokeStyle = rgb(60, 60, 58, 0.8); g.lineWidth = 8; g.strokeRect(26, 26, PX - 52, PX - 52);
      g.fillStyle = rgb(24, 28, 30); g.fillRect(130, 90, 250, 130); g.fillStyle = rgb(200, 204, 196); g.fillRect(160, 126, 190, 40);
      g.fillStyle = rgb(196, 160, 60); g.beginPath(); g.moveTo(256, 270); g.lineTo(330, 398); g.lineTo(182, 398); g.fill();
      g.fillStyle = rgb(30, 28, 24); g.fillRect(248, 316, 16, 46); g.fillRect(248, 370, 16, 14);
      smears(g, R, 10, (a) => rgb(90, 62, 40, a * 1.4)); age(g, R, 300, rgb(80, 50, 32, 0.45), rgb(230, 228, 220, 0.3));
      return;
    }
    default: { // louvred vent
      g.fillStyle = rgb(126, 126, 120); g.fillRect(0, 0, PX, PX);
      for (let y = 30; y < PX - 20; y += 40) { const gr = g.createLinearGradient(0, y, 0, y + 40); gr.addColorStop(0, rgb(24, 24, 24)); gr.addColorStop(0.4, rgb(60, 60, 58)); gr.addColorStop(0.5, rgb(158, 156, 148)); gr.addColorStop(1, rgb(118, 116, 110)); g.fillStyle = gr; g.fillRect(28, y, PX - 56, 40); }
      smears(g, R, 10, (a) => rgb(96, 66, 42, a * 1.5));
    }
  }
}

/** A jagged line that wanders and forks. */
function crackLine(g: Ctx, R: () => number, x: number, y: number, a: number, len: number, w: number) {
  g.lineWidth = w; g.beginPath(); g.moveTo(x, y);
  for (let l = 0; l < len;) {
    const s = 8 + R() * 18; l += s; a += (R() - 0.5) * 0.9;
    x += Math.cos(a) * s; y += Math.sin(a) * s; g.lineTo(x, y);
    if (w > 1.6 && R() < 0.13) { g.stroke(); crackLine(g, R, x, y, a + (R() < 0.5 ? 1 : -1) * (0.5 + R() * 0.8), len * 0.4, w * 0.6); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); }
  }
  g.stroke();
}
/** Rub holes in what's been drawn, so paint looks old. */
function wear(g: Ctx, R: () => number, n: number, big = 10) {
  g.save(); g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < n; i++) { g.fillStyle = rgb(0, 0, 0, 0.3 + R() * 0.7); g.beginPath(); g.ellipse(R() * PX, R() * PX, 1 + R() * R() * big, 1 + R() * R() * big * 0.7, R() * 3, 0, 7); g.fill(); }
  g.restore();
}
/** Fade a cell out toward its edges. */
function feather(g: Ctx, inner = 0.55) {
  g.save(); g.globalCompositeOperation = 'destination-in';
  const gr = g.createRadialGradient(PX / 2, PX / 2, PX * 0.5 * inner, PX / 2, PX / 2, PX * 0.5);
  gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr; g.fillRect(0, 0, PX, PX); g.restore();
}

function markCell(g: Ctx, cell: number, R: () => number) {
  switch (cell) {
    case D.siteA: case D.siteB: {
      // our own site mark: the letter knocked out of a solid hexagon, with stencil bridges
      g.fillStyle = rgb(58, 52, 50, 0.8);
      g.beginPath();
      for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + (i * Math.PI) / 3; g.lineTo(256 + Math.cos(a) * 236, 256 + Math.sin(a) * 236); }
      g.fill();
      g.globalCompositeOperation = 'destination-out';
      g.font = 'bold 330px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#000';
      g.fillText(cell === D.siteA ? 'A' : 'B', 256, 272);
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = rgb(58, 52, 50, 0.8); g.fillRect(246, 100, 20, 330);
      wear(g, R, 900, 16); return wear(g, R, 14, 90);
    }
    case D.arrow: {
      g.fillStyle = rgb(58, 52, 50, 0.78);
      for (const x of [70, 200, 330]) { g.beginPath(); g.moveTo(x, 130); g.lineTo(x + 60, 130); g.lineTo(x + 140, 256); g.lineTo(x + 60, 382); g.lineTo(x, 382); g.lineTo(x + 80, 256); g.fill(); }
      return wear(g, R, 460, 10);
    }
    case D.crack: { g.strokeStyle = rgb(66, 56, 48, 0.42); crackLine(g, R, 40, 60, 0.7, 640, 2.4); g.strokeStyle = rgb(244, 236, 222, 0.22); return; }
    case D.web: { g.strokeStyle = rgb(44, 38, 32, 0.7); for (let i = 0; i < 6; i++) crackLine(g, R, 256, 256, i * 1.05 + R(), 230, 2.8); return feather(g, 0.7); }
    case D.slabs: {
      // broken flagstones coming through the dirt
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        if (R() < 0.12) continue;
        const cx = x * 128 + 64 + (R() - 0.5) * 16 + (y % 2) * 24 - 12, cy = y * 128 + 64 + (R() - 0.5) * 16, k = 0.82 + R() * 0.3;
        const pts: [number, number][] = [];
        for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + 0.3, q = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); const rr = 56 * Math.min(q, 1.22) * (0.9 + R() * 0.14); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
        const path = (o: number) => { g.beginPath(); for (const [a, b] of pts) g.lineTo(a + o, b + o); g.closePath(); };
        path(3); g.fillStyle = rgb(70, 54, 40, 0.5); g.fill();
        path(0); g.fillStyle = rgb(148 * k, 134 * k, 116 * k, 0.8); g.fill();
        g.save(); path(0); g.clip();
        g.strokeStyle = rgb(76, 62, 48, 0.42); if (R() < 0.6) crackLine(g, R, cx - 50, cy + R() * 60 - 30, R() - 0.5, 120, 2);
        for (let i = 0; i < 60; i++) { g.fillStyle = R() < 0.5 ? rgb(70, 58, 44, 0.22) : rgb(214, 202, 182, 0.2); g.fillRect(cx - 64 + R() * 128, cy - 64 + R() * 128, 2 + R() * 7, 2 + R() * 4); }
        g.restore();
      }
      return feather(g, 0.45);
    }
    case D.oil: { for (let i = 0; i < 26; i++) { const x = 256 + (R() - 0.5) * 220, y = 256 + (R() - 0.5) * 200, r = 24 + R() * 76; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgb(50, 40, 32, 0.085)); gr.addColorStop(1, rgb(34, 28, 24, 0)); g.fillStyle = gr; g.fillRect(0, 0, PX, PX); } return; }
    case D.grit: {
      for (let i = 0; i < 520; i++) {
        const a = R() * 7, r = Math.sqrt(R()) * 236, x = 256 + Math.cos(a) * r, y = 256 + Math.sin(a) * r, s = 1.5 + R() * R() * 11, k = 0.6 + R() * 0.7;
        g.fillStyle = rgb(30, 24, 18, 0.5); g.beginPath(); g.ellipse(x + s * 0.3, y + s * 0.35, s, s * 0.7, R() * 3, 0, 7); g.fill();
        g.fillStyle = rgb(158 * k, 142 * k, 120 * k); g.beginPath(); g.ellipse(x, y, s, s * 0.7, R() * 3, 0, 7); g.fill();
      }
      return;
    }
    case D.track: { for (const x of [150, 330]) for (let y = 0; y < PX; y += 14) { g.fillStyle = rgb(46, 36, 28, 0.2 + R() * 0.16); g.fillRect(x + Math.sin(y * 0.01) * 10, y, 44, 8); } wear(g, R, 260, 24); return feather(g, 0.6); }
    case D.soot: { const gr = g.createLinearGradient(0, PX, 0, 0); gr.addColorStop(0, rgb(26, 22, 20, 0.75)); gr.addColorStop(1, rgb(26, 22, 20, 0)); g.fillStyle = gr; g.fillRect(90, 0, 330, PX); wear(g, R, 300, 30); return feather(g, 0.3); }
    case D.tag: {
      // a spray-can squiggle: no letters, just loops and drips
      g.strokeStyle = rgb(122, 44, 36, 0.8); g.lineWidth = 20; g.lineCap = g.lineJoin = 'round';
      g.beginPath(); g.moveTo(60, 330); g.bezierCurveTo(90, 90, 190, 110, 170, 300); g.bezierCurveTo(160, 390, 250, 120, 300, 190); g.bezierCurveTo(340, 250, 240, 370, 330, 340); g.bezierCurveTo(400, 310, 380, 150, 450, 190); g.stroke();
      g.lineWidth = 5; for (const [x, y] of [[172, 300], [330, 342], [448, 196]]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 50 + R() * 70); g.stroke(); }
      return wear(g, R, 200, 7);
    }
    case D.drip: { for (let i = 0; i < 24; i++) { const x = 40 + R() * 430, l = 120 + R() * 360, w = 5 + R() * 24; const gr = g.createLinearGradient(0, 0, 0, l); gr.addColorStop(0, rgb(58, 48, 40, 0.42)); gr.addColorStop(1, rgb(58, 48, 40, 0)); g.fillStyle = gr; g.fillRect(x, 0, w, l); } return; }
    case D.scraps: { for (let i = 0; i < 12; i++) { g.save(); g.translate(70 + R() * 370, 70 + R() * 370); g.rotate((R() - 0.5) * 0.25); const w = 50 + R() * 90, h = 60 + R() * 110; g.fillStyle = rgb(202 + R() * 26, 194 + R() * 24, 174 + R() * 24, 0.85); g.fillRect(-w / 2, -h / 2, w, h); g.fillStyle = rgb(90, 80, 74, 0.5); for (let j = 0; j < 4; j++) g.fillRect(-w / 2 + 8, -h / 2 + 12 + j * 16, w * (0.4 + R() * 0.4), 6); g.restore(); } return wear(g, R, 420, 22); }
    case D.pocks: { for (let i = 0; i < 26; i++) { const x = 60 + R() * 392, y = 60 + R() * 392, r = 5 + R() * 13; g.fillStyle = rgb(196, 188, 176, 0.75); g.beginPath(); g.arc(x, y, r * 1.5, 0, 7); g.fill(); g.fillStyle = rgb(56, 48, 42, 0.9); g.beginPath(); g.arc(x, y, r * 0.62, 0, 7); g.fill(); } return; }
    case D.drift: { for (let i = 0; i < 60; i++) { const x = 256 + (R() - 0.5) * 340, y = 256 + (R() - 0.5) * 300, r = 40 + R() * 90; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, rgb(170, 146, 114, 0.12)); gr.addColorStop(1, rgb(178, 148, 108, 0)); g.fillStyle = gr; g.fillRect(0, 0, PX, PX); } return feather(g, 0.4); }
    default: { // drain cover
      g.fillStyle = rgb(40, 38, 36, 0.95); g.beginPath(); g.arc(256, 256, 210, 0, 7); g.fill();
      g.strokeStyle = rgb(112, 104, 94, 0.95); g.lineWidth = 16; g.beginPath(); g.arc(256, 256, 190, 0, 7); g.stroke();
      g.lineWidth = 12; for (let i = -4; i <= 4; i++) { const h = Math.sqrt(Math.max(0, 170 ** 2 - (i * 38) ** 2)); g.beginPath(); g.moveTo(256 + i * 38, 256 - h); g.lineTo(256 + i * 38, 256 + h); g.stroke(); }
    }
  }
}

let kitTex: THREE.Texture | null = null, markTex: THREE.Texture | null = null;
export const kitSheet = () => (kitTex ??= sheet(solidCell));
export const markSheet = () => (markTex ??= sheet(markCell));
