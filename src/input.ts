import { ACTIONS, type ActionId } from './settings';

/**
 * Keyboard + mouse state with pointer lock.
 * Every key, mouse button and wheel step is a code (KeyW, Mouse1, WheelUp). Binds translate the
 * physical code into the action's canonical code, which is what the game checks, so rebinding
 * needs no changes elsewhere. `raw` keeps the physical codes for menus (buy menu digits).
 */
export class Input {
  keys = new Set<string>();
  pressed = new Set<string>(); // canonical codes that went down this frame
  raw = new Set<string>(); // physical codes that went down this frame
  mouseDown = false;
  mouseClicked = false;
  dx = 0;
  dy = 0;
  locked = false;
  rawInput = true;
  /** While set, the next key or button goes here instead of the game (key capture in settings). */
  capture: ((code: string) => void) | null = null;
  onLockChange: (locked: boolean) => void = () => {};
  private map = new Map<string, string[]>();

  constructor(private el: HTMLElement) {
    this.setBinds(Object.fromEntries(ACTIONS.map((a) => [a.id, a.def])) as Record<ActionId, string[]>);
    addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); const c = this.capture; this.capture = null; c(e.code); return; }
      if (!this.locked) return;
      if (['Tab', 'Space'].includes(e.code) || e.ctrlKey) e.preventDefault();
      if (!e.repeat) this.down_(e.code);
    });
    addEventListener('keyup', (e) => this.up_(e.code));
    addEventListener('blur', () => this.releaseAll());
    const btn = (b: number) => `Mouse${b === 0 ? 1 : b === 2 ? 2 : b === 1 ? 3 : b + 1}`;
    addEventListener('mousedown', (e) => {
      if (this.capture && e.target instanceof HTMLElement && e.target.closest('[data-capture]')) {
        e.preventDefault(); const c = this.capture; this.capture = null; c(btn(e.button)); return;
      }
    }, true);
    el.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      this.down_(btn(e.button));
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mouseup', (e) => this.up_(btn(e.button)));
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
    addEventListener('wheel', (e) => {
      if (this.capture && e.target instanceof HTMLElement && e.target.closest('[data-capture]')) {
        e.preventDefault(); const c = this.capture; this.capture = null; c(e.deltaY > 0 ? 'WheelDown' : 'WheelUp'); return;
      }
      if (!this.locked) return;
      const code = e.deltaY > 0 ? 'WheelDown' : 'WheelUp';
      this.raw.add(code);
      for (const c of this.map.get(code) ?? []) this.pressed.add(c);
    }, { passive: false });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.releaseAll();
      this.onLockChange(this.locked);
    });
  }

  /** Physical code -> canonical codes. A default key that was moved to another action stops doing its old job. */
  setBinds(binds: Record<ActionId, string[]>) {
    this.map.clear();
    for (const a of ACTIONS) for (const code of binds[a.id] ?? []) {
      const l = this.map.get(code) ?? [];
      if (!l.includes(a.canon)) l.push(a.canon);
      this.map.set(code, l);
    }
    // keys that are nobody's bind fall through untouched (Escape, Backspace, digits 5-9 in menus)
    const canon = new Set(ACTIONS.map((a) => a.canon));
    for (const a of ACTIONS) for (const d of a.def) canon.add(d);
    this.passthrough = (code: string) => !canon.has(code);
    this.releaseAll();
  }
  private passthrough = (_code: string) => true;

  private targets(code: string): string[] {
    return this.map.get(code) ?? (this.passthrough(code) ? [code] : []);
  }
  private held = new Map<string, number>(); // canonical code -> how many physical keys hold it
  private down_(code: string) {
    this.raw.add(code);
    for (const c of this.targets(code)) {
      const n = this.held.get(c) ?? 0;
      this.held.set(c, n + 1);
      if (n === 0) {
        this.pressed.add(c);
        this.keys.add(c);
        if (c === 'Mouse1') { this.mouseDown = true; this.mouseClicked = true; }
      }
    }
  }
  private up_(code: string) {
    for (const c of this.targets(code)) {
      const n = (this.held.get(c) ?? 0) - 1;
      if (n > 0) { this.held.set(c, n); continue; }
      this.held.delete(c);
      this.keys.delete(c);
      if (c === 'Mouse1') this.mouseDown = false;
    }
  }
  private releaseAll() {
    this.keys.clear();
    this.held.clear();
    this.mouseDown = false;
  }

  /** Call from a click handler. Resolves false if the browser refused. */
  async lock(): Promise<boolean> {
    const req = (opts?: object) => {
      const r = (opts ? this.el.requestPointerLock(opts as never) : this.el.requestPointerLock()) as unknown as Promise<void> | undefined;
      return r && typeof r.then === 'function' ? r : Promise.resolve();
    };
    try {
      // raw input: the browser skips the operating system's pointer acceleration, like m_rawinput 1
      await req(this.rawInput ? { unadjustedMovement: true } : undefined);
      return true;
    } catch {
      try { await req(); return true; } catch { return false; }
    }
  }

  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  down(code: string) { return this.keys.has(code); }

  /** A menu used this physical key: don't let it also do its game action this frame. */
  consume(code: string) {
    this.raw.delete(code);
    for (const c of this.targets(code)) this.pressed.delete(c);
  }

  endFrame() {
    this.pressed.clear();
    this.raw.clear();
    this.mouseClicked = false;
    this.dx = 0;
    this.dy = 0;
  }
}
