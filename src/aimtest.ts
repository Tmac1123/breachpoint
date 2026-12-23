import { paintCrosshair } from './crosshair';
import { vfov, type Settings } from './settings';

const DEG = Math.PI / 180;
const YAW_PER_COUNT = 0.022 * DEG;

/**
 * A tiny shooting range inside the settings screen: click it, and the mouse turns the view exactly
 * as far as it will in the game, with your own crosshair. Eight plates per run, then your time.
 */
export class AimTest {
  el: HTMLElement;
  private cv: HTMLCanvasElement;
  private cross: HTMLCanvasElement;
  private msg: HTMLElement;
  private yaw = 0;
  private pitch = 0;
  private plate = { yaw: 0.35, pitch: 0.02 };
  private left = 8;
  private hits = 0;
  private shots = 0;
  private t0 = 0;
  private on = false;
  private flash = 0;

  constructor(private s: Settings) {
    this.el = document.createElement('div');
    this.el.className = 'aim';
    this.el.innerHTML = '<div class="aimview" tabindex="0" role="button" aria-label="Aim test: click, then aim with the mouse"><canvas width="720" height="520"></canvas><canvas class="aimx"></canvas></div><p class="aimmsg" role="status"></p>';
    [this.cv, this.cross] = [...this.el.querySelectorAll('canvas')];
    this.msg = this.el.querySelector('.aimmsg')!;
    const v = this.el.querySelector<HTMLElement>('.aimview')!;
    v.addEventListener('mousedown', (e) => { e.preventDefault(); if (this.on) this.shoot(); else this.start(v); });
    v.addEventListener('keydown', (e) => { if (e.code === 'Enter' && !this.on) this.start(v); });
    document.addEventListener('mousemove', this.move);
    document.addEventListener('pointerlockchange', () => {
      const was = this.on;
      this.on = document.pointerLockElement === v;
      if (was && !this.on) this.say(this.left < 8 && this.left > 0 ? 'Click to try again.' : this.last || this.idle);
      if (this.on) this.loop();
    });
    this.say(this.idle);
    this.draw();
  }

  private idle = 'Click the range, then hit the eight plates. Press Esc to stop.';
  private last = '';
  private say(t: string) { this.msg.textContent = t; }

  private async start(v: HTMLElement) {
    this.yaw = this.pitch = 0; this.left = 8; this.hits = this.shots = 0; this.t0 = 0; this.last = '';
    this.next();
    try {
      const r = v.requestPointerLock((this.s.rawInput ? { unadjustedMovement: true } : undefined) as never) as unknown as Promise<void> | undefined;
      await r;
    } catch { try { await (v.requestPointerLock() as unknown as Promise<void>); } catch { this.say('The browser blocked the mouse. Wait a second and click again.'); return; } }
    this.say('Aim and click.');
  }

  private next() {
    // near, far and behind-ish: small corrections and big swings both matter
    const d = (this.left % 3 === 0 ? 75 : this.left % 3 === 1 ? 14 : 34) * DEG * (Math.random() < 0.5 ? -1 : 1);
    this.plate = { yaw: this.yaw + d * (0.8 + Math.random() * 0.4), pitch: (Math.random() * 14 - 5) * DEG };
  }

  private move = (e: MouseEvent) => {
    if (!this.on) return;
    const k = this.s.sensitivity * YAW_PER_COUNT;
    this.yaw -= e.movementX * k;
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - e.movementY * k * (this.s.invertY ? -1 : 1)));
  };

  private shoot() {
    if (!this.t0) this.t0 = performance.now();
    this.shots++;
    this.flash = 1;
    const dx = (this.plate.yaw - this.yaw) * Math.cos(this.pitch), dy = this.plate.pitch - this.pitch;
    if (Math.hypot(dx, dy) > 2.1 * DEG) return;
    this.hits++;
    if (--this.left > 0) { this.next(); return; }
    const t = (performance.now() - this.t0) / 1000;
    this.last = `8 plates in ${t.toFixed(1)} s, ${this.shots - this.hits} ${this.shots - this.hits === 1 ? 'miss' : 'misses'}. Overshooting: go lower. Lifting the mouse a lot: go higher.`;
    document.exitPointerLock();
  }

  private loop = () => {
    if (!this.on || !this.el.isConnected) return;
    this.draw();
    requestAnimationFrame(this.loop);
  };

  /** Repaint (also when the crosshair changes while nobody is aiming). */
  draw() {
    const { cv } = this, W = cv.width, H = cv.height, g = cv.getContext('2d')!;
    const f = H / 2 / Math.tan((vfov(this.s.fov) * DEG) / 2);
    const proj = (yaw: number, pitch: number): [number, number, number] | null => {
      const a = yaw - this.yaw, x = -Math.sin(a) * Math.cos(pitch), z0 = Math.cos(a) * Math.cos(pitch), y0 = Math.sin(pitch);
      const c = Math.cos(this.pitch), s = Math.sin(this.pitch), z = z0 * c + y0 * s, y = y0 * c - z0 * s;
      return z < 0.12 ? null : [W / 2 + (x / z) * f, H / 2 - (y / z) * f, f / z];
    };
    const hor = H / 2 + Math.tan(this.pitch) * f;
    g.fillStyle = '#aebccb'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#b3a488'; g.fillRect(0, hor, W, H);
    // a round yard wall with posts every 15 degrees, so turning reads
    for (let k = -8; k < 8; k++) {
      const base = Math.round(this.yaw / (15 * DEG)) + k, q = [proj(base * 15 * DEG, -0.12), proj((base + 1) * 15 * DEG, -0.12), proj((base + 1) * 15 * DEG, 0.24), proj(base * 15 * DEG, 0.24)];
      if (q.some((p) => !p)) continue;
      g.fillStyle = ((base % 2) + 2) % 2 ? '#d6cab0' : '#cbbd9f';
      g.beginPath(); q.forEach((p, i) => (i ? g.lineTo(p![0], p![1]) : g.moveTo(p![0], p![1]))); g.fill();
      g.strokeStyle = 'rgba(70,58,40,.55)'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(q[0]![0], q[0]![1]); g.lineTo(q[3]![0], q[3]![1]); g.stroke();
    }
    const p = proj(this.plate.yaw, this.plate.pitch);
    if (p && this.left > 0) {
      const r = p[2] * 2.1 * DEG;
      g.fillStyle = '#23262b'; g.beginPath(); g.arc(p[0], p[1], r * 1.12, 0, 7); g.fill();
      g.fillStyle = '#e8b85c'; g.beginPath(); g.arc(p[0], p[1], r, 0, 7); g.fill();
      g.fillStyle = '#23262b'; g.beginPath(); g.arc(p[0], p[1], r * 0.34, 0, 7); g.fill();
    } else if (this.left > 0) {
      // off screen: which way to turn
      const right = Math.sin(this.plate.yaw - this.yaw) < 0;
      g.fillStyle = '#e8b85c'; g.beginPath();
      const x = right ? W - 26 : 26, d = right ? 1 : -1;
      g.moveTo(x + 14 * d, H / 2); g.lineTo(x - 8 * d, H / 2 - 18); g.lineTo(x - 8 * d, H / 2 + 18); g.fill();
    }
    if (this.flash > 0) { g.fillStyle = `rgba(255,255,255,${this.flash * 0.18})`; g.fillRect(0, 0, W, H); this.flash = Math.max(0, this.flash - 0.12); }
    paintCrosshair(this.cross, this.s, 0);
  }
}
