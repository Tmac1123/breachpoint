/**
 * Hold to skip: hold the key, or the button on screen, until it fills. Letting go early cancels.
 * Every `.holdskip` on the page shows the same progress, so it can sit in a card, the HUD or a dialog.
 */
import { keyLabel, type ActionId } from './settings';

const HOLD_MS = 1200;

/** X, or the next key along if you've put one of your own actions on it. */
export function skipKey(binds: Record<ActionId, string[]>) {
  const used = new Set(Object.values(binds).flat());
  return ['KeyX', 'KeyK', 'KeyH', 'KeyL'].find((c) => !used.has(c)) ?? 'Backspace';
}

/** What goes inside a `.holdskip`. */
export const skipLabel = (binds: Record<ActionId, string[]>) => `<i></i><span>Hold <kbd>${keyLabel(skipKey(binds))}</kbd> to skip the tutorial</span>`;

export function holdToSkip(h: { binds: () => Record<ActionId, string[]>; active: () => boolean; skip: () => void }) {
  const root = document.documentElement;
  /** What is being held: a key code, or 'pointer'. */
  let by = '', t0 = 0;
  const stop = () => { by = ''; root.classList.remove('skipping'); root.style.removeProperty('--skip'); };
  const tick = () => {
    if (!by) return;
    if (!h.active()) { stop(); return; }
    const k = Math.min(1, (performance.now() - t0) / HOLD_MS);
    root.style.setProperty('--skip', k.toFixed(3));
    if (k < 1) requestAnimationFrame(tick);
    else { stop(); h.skip(); }
  };
  const start = (what: string) => {
    if (by || !h.active()) return;
    by = what;
    t0 = performance.now();
    root.classList.add('skipping');
    tick();
  };
  const on = (e: Event) => e.target instanceof Element && !!e.target.closest('.holdskip');
  // on window, ahead of the tour, which swallows keys pressed outside its card
  addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const press = on(e) && (e.code === 'Enter' || e.code === 'Space');
    if (!e.repeat && (press || e.code === skipKey(h.binds()))) start(e.code);
  }, true);
  addEventListener('keyup', (e) => { if (e.code === by) stop(); }, true);
  addEventListener('pointerdown', (e) => { if (e.button === 0 && on(e)) start('pointer'); }, true);
  for (const t of ['pointerup', 'pointercancel'] as const) addEventListener(t, () => { if (by === 'pointer') stop(); }, true);
  addEventListener('pointermove', (e) => { if (by === 'pointer' && !on(e)) stop(); }, true);
  addEventListener('contextmenu', (e) => { if (on(e)) e.preventDefault(); });
  addEventListener('blur', stop);
}
