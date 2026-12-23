import type { Tint } from './killfx';
import type { Settings } from './settings';

/**
 * Draws the crosshair on a canvas centred on the screen centre. Sizes are crosshair pixels at a
 * 1080-pixel-tall screen (like CS2's cl_crosshair_screen_height), scaled to the real screen and
 * snapped to whole device pixels so lines stay crisp.
 * `spread` is extra gap in screen CSS pixels for dynamic styles. `tint` mixes in another colour (a kill).
 */
export function paintCrosshair(cv: HTMLCanvasElement, s: Settings, spread: number, offX = 0, offY = 0, screenH = innerHeight, tint: { rgb: Tint; k: number } | null = null) {
  const dpr = devicePixelRatio || 1;
  const unit = (screenH * dpr) / 1080; // device pixels per crosshair pixel
  const dyn = s.xStyle === 'dynamic' || s.xStyle === 'circle';
  const gap = Math.round(s.xGap * unit + (dyn ? spread * dpr : 0));
  // a kill also thickens the lines, or red on a thin crosshair is easy to miss
  const heavy = tint ? tint.k : 0;
  const len = Math.round((s.xLength ? s.xLength + 2 * heavy : 0) * unit);
  const th = Math.max(1, Math.round((s.xThickness + 1.5 * heavy) * unit));
  const reach = gap + len + 4 + Math.ceil(Math.max(Math.abs(offX), Math.abs(offY)) * dpr);
  const size = Math.min(2048, 2 * reach + th + 4);
  if (cv.width !== size || cv.height !== size) {
    cv.width = cv.height = size;
    cv.style.width = cv.style.height = `${size / dpr}px`;
  }
  const g = cv.getContext('2d')!;
  g.clearRect(0, 0, size, size);
  // centre on a whole pixel (odd thickness) or between pixels (even), like a game crosshair
  const c = Math.floor(size / 2) + Math.round(offX * dpr);
  const cy = Math.floor(size / 2) + Math.round(offY * dpr);
  const half = Math.floor(th / 2);
  const mix = (own: number, to: number) => (tint ? own + (to - own) * tint.k : own);
  const [tr, tg, tb] = tint?.rgb ?? [0, 0, 0];
  const col = `rgba(${Math.round(mix(s.xR, tr))},${Math.round(mix(s.xG, tg))},${Math.round(mix(s.xB, tb))},${(mix(s.xA, 255) / 255).toFixed(3)})`;
  const rects: [number, number, number, number][] = [];
  if (s.xStyle !== 'dot' && s.xStyle !== 'circle' && len > 0) {
    if (!s.xT) rects.push([c - half, cy - gap - len, th, len]);
    rects.push([c - half, cy + gap + (th % 2 ? 1 : 0), th, len]);
    rects.push([c - gap - len, cy - half, len, th]);
    rects.push([c + gap + (th % 2 ? 1 : 0), cy - half, len, th]);
  }
  if (s.xDot || s.xStyle === 'dot') rects.push([c - half, cy - half, th, th]);
  // outline: one device pixel of black, all round (1) or on the top and left edges only (2)
  if (s.xOutline) {
    g.fillStyle = `rgba(0,0,0,${Math.min(1, (s.xA / 255) * 0.9 * (1 - 0.5 * heavy)).toFixed(3)})`;
    for (const [x, y, w, h] of rects) {
      if (s.xOutline === 1) g.fillRect(x - 1, y - 1, w + 2, h + 2);
      else { g.fillRect(x - 1, y - 1, w + 1, 1); g.fillRect(x - 1, y - 1, 1, h + 1); }
    }
  }
  if (s.xStyle === 'circle') {
    const r = Math.max(th + 2, gap + len / 2);
    g.lineWidth = th;
    if (s.xOutline) { g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = th + 2; g.beginPath(); g.arc(c + 0.5, cy + 0.5, r, 0, Math.PI * 2); g.stroke(); g.lineWidth = th; }
    g.strokeStyle = col;
    g.beginPath(); g.arc(c + 0.5, cy + 0.5, r, 0, Math.PI * 2); g.stroke();
  }
  g.fillStyle = col;
  for (const [x, y, w, h] of rects) g.fillRect(x, y, w, h);
}
