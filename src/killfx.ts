/**
 * The moment you get a kill: the crosshair snaps to bright red and swells for an instant while four
 * marks burst out from it. Headshots burst harder and throw a ring. Shared by the game and the
 * preview on the crosshair settings page.
 */
import type { Settings } from './settings';

export type Tint = [number, number, number];
const RED: Tint = [255, 32, 32];
const WHITE: Tint = [255, 255, 255];
/** Seconds the crosshair stays fully red, then how long it takes to turn back. */
const HOLD = 0.36, FADE = 0.3;
const HEAD_HOLD = 0.5;
const BURST = 0.6;
const out3 = (k: number) => 1 - (1 - k) ** 3;

export class KillFx {
  /** Seconds since the kill; past `end` nothing is showing. */
  private t = 99;
  private head = false;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  /** Mix of crosshair colour to paint now, or null for your own colour. */
  tint: { rgb: Tint; k: number } | null = null;

  constructor(private cross: HTMLElement, private burst: HTMLCanvasElement) {}

  get on() { return this.t < 99; }

  fire(head: boolean) { this.t = 0; this.head = head; }

  stop() {
    this.t = 99;
    this.tint = null;
    this.cross.style.scale = '';
    this.burst.style.display = 'none';
  }

  /** Move on by dt seconds. Returns true while the crosshair needs repainting. */
  step(dt: number, s: Settings, screenH = innerHeight): boolean {
    if (!this.on) return false;
    const t = this.t;
    this.t += dt;
    const hold = this.head ? HEAD_HOLD : HOLD, end = Math.max(hold + FADE, BURST);
    if (s.killFx === 'off' || t >= end) { this.stop(); return true; }
    // a crosshair that is red already flashes white, or nothing would change
    const red = s.xR > 190 && s.xG < 110 && s.xB < 110;
    this.tint = { rgb: red ? WHITE : RED, k: t < hold ? 1 : Math.max(0, 1 - (t - hold) / FADE) };
    const full = s.killFx === 'full';
    const pop = full && !this.calm.matches ? Math.max(0, 1 - t / 0.16) ** 2 * (this.head ? 0.6 : 0.4) : 0;
    this.cross.style.scale = pop > 0.004 ? (1 + pop).toFixed(3) : '';
    if (full) this.draw(t, s, screenH);
    return true;
  }

  private draw(t: number, s: Settings, screenH: number) {
    const cv = this.burst, dpr = devicePixelRatio || 1, u = (screenH * dpr) / 1080;
    const size = Math.ceil(210 * u);
    if (cv.width !== size) { cv.width = cv.height = size; cv.style.width = cv.style.height = `${size / dpr}px`; }
    cv.style.display = 'block';
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, size, size);
    const k = Math.min(1, t / BURST);
    if (k >= 1) { cv.style.display = 'none'; return; }
    const go = this.calm.matches ? 0.6 : out3(Math.min(1, t / 0.22));
    const a = k < 0.45 ? 1 : 1 - (k - 0.45) / 0.55;
    // clear of your own crosshair, whatever size it is
    const inner = Math.min(34, Math.max(13, s.xGap + s.xLength * 0.7)) * u;
    const from = inner + go * (this.head ? 20 : 13) * u;
    const len = (this.head ? 28 : 20) * u * (1 - 0.4 * k);
    const w = (this.head ? 7.5 : 6) * u * (1 - 0.3 * k);
    g.translate(size / 2, size / 2);
    g.globalAlpha = a;
    g.rotate(Math.PI / 4);
    for (let i = 0; i < 4; i++) {
      g.rotate(Math.PI / 2);
      // a wedge, thick near the middle: dark edge first so it reads on sand and on sky
      for (const [grow, col] of [[1.3 * u, 'rgba(0,0,0,.5)'], [0, t < 0.05 ? '#fff' : '#ff1c1c']] as const) {
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(from - grow, -w / 2 - grow);
        g.lineTo(from + len + grow * 2, 0);
        g.lineTo(from - grow, w / 2 + grow);
        g.closePath();
        g.fill();
      }
    }
    if (this.head && !this.calm.matches) {
      const r = Math.min(1, t / 0.34);
      if (r < 1) {
        g.globalAlpha = (1 - r) * 0.95;
        g.lineWidth = Math.max(1, (1 - r) * 6 * u);
        g.strokeStyle = '#ff3a2a';
        g.beginPath(); g.arc(0, 0, (22 + out3(r) * 68) * u, 0, Math.PI * 2); g.stroke();
      }
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
  }
}
