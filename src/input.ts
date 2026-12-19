/** Keyboard + mouse state with pointer lock. */
export class Input {
  keys = new Set<string>();
  pressed = new Set<string>(); // went down this frame
  mouseDown = false;
  mouseClicked = false;
  dx = 0;
  dy = 0;
  locked = false;
  onLockChange: (locked: boolean) => void = () => {};

  constructor(private el: HTMLElement) {
    addEventListener('keydown', (e) => {
      if (!this.locked) return;
      if (['Tab', 'Space'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.mouseDown = false; });
    el.addEventListener('mousedown', (e) => {
      if (!this.locked) return;
      if (e.button === 0) { this.mouseDown = true; this.mouseClicked = true; }
      if (e.button === 2) this.pressed.add('Mouse2');
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; });
    addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.dx += e.movementX;
      this.dy += e.movementY;
    });
    el.addEventListener('wheel', (e) => {
      if (!this.locked) return;
      this.pressed.add(e.deltaY > 0 ? 'WheelDown' : 'WheelUp');
    }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) { this.keys.clear(); this.mouseDown = false; }
      this.onLockChange(this.locked);
    });
  }

  /** Call from a click handler. Resolves false if the browser refused. */
  async lock(): Promise<boolean> {
    try {
      const r = this.el.requestPointerLock({ unadjustedMovement: true } as never) as unknown as Promise<void> | undefined;
      if (r && typeof r.then === 'function') await r;
      return true;
    } catch {
      try {
        const r = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
        if (r && typeof r.then === 'function') await r;
        return true;
      } catch {
        return false;
      }
    }
  }

  unlock() { if (document.pointerLockElement) document.exitPointerLock(); }

  down(code: string) { return this.keys.has(code); }

  endFrame() {
    this.pressed.clear();
    this.mouseClicked = false;
    this.dx = 0;
    this.dy = 0;
  }
}
