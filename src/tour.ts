/**
 * The first half of the tutorial: a walk through the menu. Everything is darkened except the thing
 * being explained, clicks land only there, and each step waits until it is done.
 */
import type { Settings } from './settings';
import { skipLabel } from './skip';

interface Step {
  title: string;
  text: string | (() => string);
  /** What stays lit and clickable. The first one is where the card sits next to. */
  at?: string[];
  /** Only to look at: clicks on the lit part do nothing. */
  look?: boolean;
  /** How far across a big lit part the card sits (0 left, 1 right), where the part has room to spare. */
  across?: number;
  /** Button that moves on. Without one, the step waits for `done`. */
  next?: string;
  done?: () => boolean;
  /** Two buttons in the card itself (what you aim with). */
  pick?: [string, () => void][];
}

const $ = (q: string) => document.querySelector<HTMLElement>(q);
const tabOpen = (t: string) => () => $(`.tab[data-tab=${t}]`)?.getAttribute('aria-selected') === 'true';

export interface TourHooks {
  settings: Settings;
  openTab: (name: string) => void;
  pointer: (p: 'mouse' | 'trackpad') => void;
  /** Called with each step reached, so a reload picks up there. */
  reached: (i: number) => void;
  finish: () => void;
  /** Only on a replay, or when this browser can't remember that you've done it. Otherwise: hold to skip. */
  leave: { label: string; go: () => void } | null;
  invited: boolean;
}

export class Tour {
  private i = 0;
  private dim: HTMLElement;
  private card: HTMLElement;
  private steps: Step[];
  private key = '';
  private raf = 0;

  constructor(private h: TourHooks) {
    this.dim = document.createElement('div');
    this.dim.className = 'tourdim';
    this.card = document.createElement('div');
    this.card.className = 'tourcard';
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-live', 'polite');
    this.steps = [
      { title: 'Welcome to Breachpoint', text: `Two teams. Breach plants a charge at a site, Hold stops them. First a quick look round the menu, then training on a real map. About five minutes in all${h.invited ? ', then you join your friend' : ''}.<b>What are you aiming with?</b>`,
        pick: [['Mouse', () => h.pointer('mouse')], ['Trackpad', () => h.pointer('trackpad')]] },
      { title: 'Open Settings', text: 'Everything you can change is in here. Click it.', at: ['.tab[data-tab=settings]'], done: tabOpen('settings') },
      { title: 'Set your aim speed', text: () => ($('.setside .aim')?.offsetParent ? 'Click the range on the right and hit a few plates, then press Esc. If you swing past them, drag Sensitivity left. If you keep running out of room, drag it right.' : 'Leave it for now if you\u2019re not sure: you can change it with two keys while you train.'), at: ['[data-row="Sensitivity"]', '.setside .aim'], next: 'It feels right' },
      { title: 'Pick a crosshair', text: 'It marks where your shots go. The Crosshair page on the left has more shapes and colours.', at: ['[data-row="Crosshair"]'], next: 'Next' },
      { title: 'If the game stutters', text: 'Move this one step left. You can change it at any time, even in a match: press Esc, then Settings.', at: ['[data-row="Graphics"]'], next: 'Next' },
      { title: 'Now open Keys', text: 'This list has every page of settings. The box above it finds any setting by name.', at: ['.subtab[data-page=keys]', '.setfind'], done: () => $('.subtab[data-page=keys]')?.getAttribute('aria-selected') === 'true' },
      { title: 'Your keys', text: 'To change one, click it and press the new key. The ones already set are fine to start with, and you\u2019ll learn them in training.', at: ['.setbody'], across: 0.4, next: 'Next' },
      { title: 'Open Loadout', text: 'Your guns, your agent and your knife.', at: ['.tab[data-tab=loadout]'], done: tabOpen('loadout') },
      { title: 'What your buy menu sells', text: 'In a match you buy guns with money you earn. These are the ones on offer, and each side has its own. Click a slot here any time to swap it.', at: ['#ldcols', '.ldtop'], look: true, next: 'Next' },
      { title: 'Open Inventory', text: 'Finishes and cases.', at: ['.tab[data-tab=inventory]'], done: tabOpen('inventory') },
      { title: 'Finishes are for looks', text: 'Every match earns XP and points. Points open cases, cases hold gun and knife finishes. They never make you stronger, and nothing costs real money.', at: ['#tab-inventory'], look: true, across: 0.38, next: 'Next' },
      { title: 'Open Play with friends', text: 'For a match with real people.', at: ['.tab[data-tab=friends]'], done: tabOpen('friends') },
      { title: 'Playing together', text: 'One of you creates a room and shares the link or the code. Bots fill the empty places.', at: ['#tab-friends'], look: true, next: 'Next' },
      { title: 'Back to Play vs AI', text: 'This is where matches start.', at: ['.tab[data-tab=play]'], done: tabOpen('play') },
      { title: 'Choose a mode', text: 'Classic is the real thing: rounds, money and the charge. Deathmatch is best for a warm-up, and Practice lets you try guns and grenades alone.', at: ['#modes'], next: 'Next' },
      { title: 'Choose how good the bots are', text: 'Start on Easy. Move up when you win comfortably.', at: ['#difficulty'], next: 'Next' },
      { title: 'That\u2019s the menu', text: 'Now the game itself. Training teaches moving, shooting, buying, grenades and the charge. Your browser will hide the mouse pointer; Esc gives it back.', next: 'Start training' },
    ];
  }

  get last() { return this.steps.length - 1; }

  start(i = 0) {
    document.body.append(this.dim, this.card);
    for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick', 'wheel'] as const) document.addEventListener(t, this.guard, { capture: true, passive: false });
    document.addEventListener('keydown', this.guard, true);
    document.addEventListener('focusin', this.focus, true);
    this.go(Math.min(Math.max(0, i), this.last));
    const loop = () => { this.raf = requestAnimationFrame(loop); this.place(); if (this.steps[this.i].done?.()) this.go(this.i + 1); };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
    for (const t of ['pointerdown', 'mousedown', 'click', 'dblclick', 'wheel'] as const) document.removeEventListener(t, this.guard, true);
    document.removeEventListener('keydown', this.guard, true);
    document.removeEventListener('focusin', this.focus, true);
    document.querySelectorAll('.tourring').forEach((e) => e.remove());
    this.dim.remove();
    this.card.remove();
  }

  private lit() { return (this.steps[this.i].at ?? []).map((q) => $(q)).filter((e): e is HTMLElement => !!e); }
  private allowed(t: EventTarget | null) {
    const n = t as Node | null;
    // while the aim range holds the mouse, every click is a shot at the plates
    return !!document.pointerLockElement || (!!n && (this.card.contains(n) || !this.steps[this.i].look && this.lit().some((e) => e.contains(n))));
  }
  private guard = (e: Event) => {
    if (this.allowed(e.target)) return;
    // the browser's own shortcuts still work
    if (e instanceof KeyboardEvent && (e.key === 'Tab' || e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key))) return;
    e.preventDefault();
    e.stopPropagation();
  };
  private focus = (e: Event) => { if (!this.allowed(e.target)) this.card.querySelector('button')?.focus(); };

  private go(i: number) {
    if (i > this.last) return;
    this.i = i;
    this.key = '';
    this.h.reached(i);
    const s = this.steps[i];
    // after a reload the page a step talks about may not be the one showing
    const page = s.at?.[0].startsWith('.tab[') ? null
      : i >= 2 && i <= 6 ? 'settings' : i === 8 ? 'loadout' : i === 10 ? 'inventory' : i === 12 ? 'friends' : i >= 14 ? 'play' : null;
    if (page && !tabOpen(page)()) this.h.openTab(page);
    if (i >= 2 && i <= 6) {
      const want = i === 6 ? 'keys' : 'quick', b = $(`.subtab[data-page=${want}]`);
      if (b?.getAttribute('aria-selected') !== 'true') b?.click();
    }
    const n = this.steps.length;
    this.card.innerHTML = `<small>Menu, ${i + 1} of ${n}</small><i class="tourbar"><b style="width:${((i + 1) / n) * 100}%"></b></i><h2>${s.title}</h2><p>${typeof s.text === 'function' ? s.text() : s.text}</p><div class="tourbtns"></div>`;
    const box = this.card.querySelector('.tourbtns')!;
    const add = (label: string, cls: string, f: () => void) => { const b = document.createElement('button'); b.textContent = label; b.className = cls; b.addEventListener('click', f); box.append(b); };
    for (const [label, f] of s.pick ?? []) add(label, 'sun', () => { f(); this.go(this.i + 1); });
    if (s.next) add(s.next, 'sun', () => (this.i === this.last ? this.h.finish() : this.go(this.i + 1)));
    if (this.h.leave) add(this.h.leave.label, 'quiet', this.h.leave.go);
    else { add('', 'holdskip', () => {}); box.lastElementChild!.innerHTML = skipLabel(this.h.settings.binds); }
    this.lit()[0]?.scrollIntoView({ block: 'nearest' });
    this.place();
    // a step that waits for a click puts the keyboard on what to press
    (box.querySelector<HTMLElement>('.sun') ?? this.lit()[0])?.focus({ preventScroll: true });
  }

  /** Cut the lit parts out of the dark (holes let clicks through) and put the card beside them. */
  private place() {
    const W = innerWidth, H = innerHeight, pad = 6;
    const lit = this.lit();
    const rs = lit.map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height)
      .map((r) => ({ x0: Math.max(0, r.left - pad), y0: Math.max(0, r.top - pad), x1: Math.min(W, r.right + pad), y1: Math.min(H, r.bottom + pad) }));
    const cw = this.card.offsetWidth, ch = this.card.offsetHeight;
    const key = JSON.stringify([rs, W, H, cw, ch]);
    if (key === this.key) return;
    this.key = key;
    this.dim.style.clipPath = `path(evenodd, "M0 0H${W}V${H}H0Z${rs.map((r) => `M${r.x0} ${r.y0}H${r.x1}V${r.y1}H${r.x0}Z`).join('')}")`;
    this.dim.innerHTML = '';
    document.querySelectorAll('.tourring').forEach((e) => e.remove());
    for (const r of rs) {
      const e = document.createElement('i');
      e.className = 'tourring';
      e.style.cssText = `left:${r.x0}px;top:${r.y0}px;width:${r.x1 - r.x0}px;height:${r.y1 - r.y0}px`;
      this.card.before(e);
    }
    let x = (W - cw) / 2, y = (H - ch) / 2;
    const r = rs[0];
    if (r) {
      const g = 16, cl = (v: number, m: number) => Math.min(Math.max(12, v), Math.max(12, m - 12));
      const cx = cl((r.x0 + r.x1 - cw) / 2, W - cw), cy = cl((r.y0 + r.y1 - ch) / 2, H - ch);
      const spots: [number, number][] = [[cx, r.y1 + g], [r.x1 + g, cy], [r.x0 - g - cw, cy], [cx, r.y0 - g - ch]];
      const over = ([a, b]: [number, number]) => {
        let s = 0;
        for (const q of rs) s += Math.max(0, Math.min(a + cw, q.x1) - Math.max(a, q.x0)) * Math.max(0, Math.min(b + ch, q.y1) - Math.max(b, q.y0));
        return s + (a < 0 || b < 0 || a + cw > W || b + ch > H ? 1e7 : 0);
      };
      // a lit part that fills the screen leaves no room beside it: sit in its bottom right corner
      const a = this.steps[this.i].across;
      spots.push([cl(a === undefined ? r.x1 - cw - 22 : r.x0 + (r.x1 - r.x0 - cw) * a, W - cw), cl(r.y1 - ch - 22, H - ch)]);
      [x, y] = spots.reduce((a, b) => (over(b) < over(a) ? b : a));
    }
    this.card.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
}
