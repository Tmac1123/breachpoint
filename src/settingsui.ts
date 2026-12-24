/**
 * The settings screen: pages down the left with a search box, named rows in the middle, and next to
 * the mouse and crosshair pages something to try them on (a small aim range, the crosshair itself).
 * "Quick setup" holds the few things worth setting before a first match. Numbers use CS2's scales,
 * and CS2 console lines can be imported.
 */
import { AimTest } from './aimtest';
import { paintCrosshair } from './crosshair';
import type { Input } from './input';
import { KillFx } from './killfx';
import {
  ACTIONS, DEFAULTS, VIDEO_PRESETS, VM_PRESETS, X_PRESETS, XCOLORS, defaultBinds, exportConsole, importConsole, keyLabel, setPointer,
  type ActionId, type Settings,
} from './settings';

type Key = keyof Settings;
type Ctl =
  | { k: Key; t: 'range'; min: number; max: number; step: number; dec?: number }
  | { k: Key; t: 'seg'; opts: [string | number | boolean, string][] }
  | { t: 'html'; build: () => HTMLElement };
interface Row { label: string; note?: string; ctl: Ctl; cs?: string; /** settings a custom control changes, for the page reset */ keys?: Key[] }
interface Section { title: string; rows: Row[] }
interface Page { id: string; name: string; sections: Section[] }

const yesNo: [boolean, string][] = [[false, 'No'], [true, 'Yes']];
const offOn: [boolean, string][] = [[false, 'Off'], [true, 'On']];

/** Which change needs which follow-up in the game. */
export type ChangeKind = 'video' | 'quality' | 'view' | 'audio' | 'binds' | 'other';
const KIND: Partial<Record<Key, ChangeKind>> = {
  quality: 'quality', autoRes: 'video', renderScale: 'video', sharpen: 'video', aa: 'video', shadows: 'video', aniso: 'video', ao: 'video',
  bloom: 'video', haze: 'video', brightness: 'video', playerContrast: 'video', fpsMax: 'other',
  volume: 'audio', ambience: 'audio', eq: 'audio', binds: 'binds', rawInput: 'binds', lowLatency: 'other', reduceLag: 'other',
};

export class SettingsUI {
  private page = 'quick';
  private root: HTMLElement;
  private body: HTMLElement;
  private side: HTMLElement;
  private nav: HTMLElement;
  private find: HTMLInputElement;
  private preview: HTMLCanvasElement | null = null;
  private refreshers: (() => void)[] = [];
  private aim: AimTest;

  constructor(host: HTMLElement, private s: Settings, private input: Input, private onChange: (kind: ChangeKind, key: Key) => void, private onKillTry: (head: boolean) => void = () => {}) {
    this.root = host;
    host.innerHTML = `<div class="setnav"><h2>Settings</h2><input type="search" class="setfind" placeholder="Find a setting" aria-label="Find a setting"><nav role="tablist" aria-orientation="vertical"></nav></div><div class="setbody"></div><aside class="setside"></aside>`;
    host.classList.add('settings');
    this.body = host.querySelector('.setbody')!;
    this.side = host.querySelector('.setside')!;
    this.nav = host.querySelector('nav')!;
    this.find = host.querySelector('.setfind')!;
    this.aim = new AimTest(s);
    for (const p of this.pages()) {
      const b = document.createElement('button');
      b.className = 'subtab';
      b.setAttribute('role', 'tab');
      b.dataset.page = p.id;
      b.textContent = p.name;
      b.addEventListener('click', () => { this.find.value = ''; this.show(p.id); });
      this.nav.append(b);
    }
    this.find.addEventListener('input', () => this.render());
    this.show(this.page);
    addEventListener('resize', () => this.paintPreview());
  }

  show(id: string) {
    this.page = id;
    this.render();
    this.body.scrollTop = 0;
  }

  /** Re-read every control from the settings (after an import or a reset). */
  refresh() { for (const r of this.refreshers) r(); this.paintPreview(); }

  private set<K extends Key>(k: K, v: Settings[K]) {
    this.s[k] = v;
    this.changed(k);
  }

  private changed(k: Key) {
    this.paintPreview();
    this.marks.forEach((m) => m());
    this.onChange(KIND[k] ?? (/^(x|vm|hud|radar)/.test(String(k)) || ['fov', 'sensitivity', 'zoomRatio', 'invertY', 'showFps'].includes(String(k)) ? 'view' : 'other'), k);
  }

  /** Per-row "back to default" buttons, shown only on rows you changed. */
  private marks: (() => void)[] = [];

  private render() {
    const q = this.find.value.trim().toLowerCase();
    const all = this.pages();
    // searching looks through every page's names, notes and CS2 command names
    const sections = q
      ? all.filter((p) => p.id !== 'quick').flatMap((p) => p.sections.map((x) => ({ title: `${p.name}: ${x.title.toLowerCase()}`, rows: x.rows.filter((r) => r.label && `${r.label} ${r.note ?? ''} ${r.cs ?? ''}`.toLowerCase().includes(q)) }))).filter((x) => x.rows.length)
      : all.find((p) => p.id === this.page)!.sections;
    this.nav.querySelectorAll<HTMLButtonElement>('.subtab').forEach((b) => b.setAttribute('aria-selected', String(!q && b.dataset.page === this.page)));
    this.refreshers = [];
    this.marks = [];
    this.body.innerHTML = '';
    const list = document.createElement('div');
    list.className = 'setlist';
    for (const sec of sections) {
      const h = document.createElement('h3');
      h.textContent = sec.title;
      list.append(h);
      for (const row of sec.rows) list.append(this.row(row));
    }
    if (!sections.length) list.innerHTML = `<p class="setnone">Nothing called that. Try \u201csensitivity\u201d, \u201cshadows\u201d or a CS2 command such as cl_crosshairgap.</p>`;
    const keys = sections.flatMap((x) => x.rows).flatMap((r) => ('k' in r.ctl ? [r.ctl.k] : r.keys ?? []));
    if (!q && keys.length && this.page !== 'keys') list.append(this.resetBtn(keys, 'Reset this page'));
    this.body.append(list);
    this.sidePanel(q ? '' : this.page);
    this.paintPreview();
  }

  /** What sits next to the options: the aim test, or the crosshair on a few backgrounds. */
  private sidePanel(page: string) {
    this.preview = null;
    this.side.innerHTML = '';
    this.root.classList.toggle('hasside', ['quick', 'mouse', 'crosshair'].includes(page));
    if (page === 'quick' || page === 'mouse') { this.side.append(this.aim.el); this.aim.draw(); }
    if (page === 'crosshair') {
      const box = document.createElement('div');
      box.className = 'xprev';
      box.innerHTML = `<div class="xbg" data-bg="street"><canvas></canvas><canvas class="killx"></canvas></div><div class="trykill"><button type="button" class="ghost" data-head="0">Kill</button><button type="button" class="ghost" data-head="1">Headshot</button></div><div class="seg xbgpick" role="radiogroup" aria-label="Preview background">
        ${['street', 'sky', 'shade'].map((b, i) => `<label><input type="radio" name="xbg" value="${b}" ${i ? '' : 'checked'}><span>${b[0].toUpperCase() + b.slice(1)}</span></label>`).join('')}</div>
        <p class="aimmsg">The size it will have in the game on this screen.</p>`;
      box.querySelectorAll<HTMLInputElement>('input[name=xbg]').forEach((i) => i.addEventListener('change', () => { (box.querySelector('.xbg') as HTMLElement).dataset.bg = i.value; }));
      this.preview = box.querySelector('canvas');
      this.killFx = new KillFx(this.preview!, box.querySelector('.killx')!);
      box.querySelectorAll<HTMLButtonElement>('.trykill button').forEach((b) => b.addEventListener('click', () => this.tryKill(b.dataset.head === '1')));
      this.side.append(box);
    }
  }

  private killFx: KillFx | null = null;
  /** Play the kill effect on the preview crosshair. */
  private tryKill(head: boolean) {
    const fx = this.killFx;
    if (!fx) return;
    const running = fx.on;
    fx.fire(head);
    this.onKillTry(head);
    if (running) return;
    let last = performance.now();
    const tick = (now: number) => {
      if (fx !== this.killFx || !this.preview?.isConnected) return;
      fx.step(Math.min(0.05, Math.max(0, now - last) / 1000), this.s);
      last = now;
      this.paintPreview();
      if (fx.on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private paintPreview() {
    if (this.aim?.el.isConnected) this.aim.draw();
    if (!this.preview) return;
    // a dynamic crosshair shown slightly open, the way it looks while walking
    paintCrosshair(this.preview, this.s, this.s.xStyle === 'dynamic' || this.s.xStyle === 'circle' ? 6 : 0, 0, 0, innerHeight, this.killFx?.tint ?? null);
  }

  private row(r: Row): HTMLElement {
    const el = document.createElement('div');
    el.className = 'srow';
    const lab = document.createElement('div');
    lab.className = 'slab';
    el.dataset.row = r.label;
    lab.innerHTML = `<span>${r.label}</span>${r.note ? `<small>${r.note}</small>` : ''}`;
    if (r.cs) lab.title = `CS2: ${r.cs}`;
    el.append(lab);
    const c = r.ctl;
    if (c.t !== 'html') {
      const back = document.createElement('button');
      back.className = 'undo';
      back.textContent = 'Undo';
      back.title = 'Back to the default';
      back.setAttribute('aria-label', `${r.label}: back to the default`);
      back.addEventListener('click', () => { this.set(c.k, structuredClone(DEFAULTS[c.k]) as never); this.refresh(); });
      const mark = () => { back.hidden = this.s[c.k] === DEFAULTS[c.k] || c.k === 'pointer'; };
      mark();
      this.marks.push(mark);
      this.refreshers.push(mark);
      lab.firstElementChild!.after(back);
    }
    if (c.t === 'html') { el.append(c.build()); return el; }
    if (c.t === 'range') {
      const wrap = document.createElement('div');
      wrap.className = 'sctl range';
      const rng = document.createElement('input');
      rng.type = 'range'; rng.min = String(c.min); rng.max = String(c.max); rng.step = String(c.step);
      rng.setAttribute('aria-label', r.label);
      const num = document.createElement('input');
      num.type = 'number'; num.min = String(c.min); num.max = String(c.max); num.step = String(c.step);
      num.setAttribute('aria-label', r.label + ' value');
      const dec = c.dec ?? (c.step < 0.01 ? 3 : c.step < 0.1 ? 2 : c.step < 1 ? 1 : 0);
      const read = () => { const v = this.s[c.k] as number; rng.value = String(v); num.value = (+v).toFixed(dec); };
      rng.addEventListener('input', () => { this.set(c.k, Number(rng.value) as never); num.value = Number(rng.value).toFixed(dec); });
      // typed values may go past the slider's step (sensitivity 1.37 from CS2), within the range
      num.addEventListener('change', () => {
        const v = Math.min(c.max, Math.max(c.min, Number(num.value)));
        if (!Number.isFinite(v)) { read(); return; }
        this.set(c.k, v as never); read();
      });
      wrap.append(rng, num);
      read();
      this.refreshers.push(read);
      el.append(wrap);
      return el;
    }
    const seg = document.createElement('div');
    seg.className = 'sctl seg';
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-label', r.label);
    const name = `s_${String(c.k)}`;
    const inputs: HTMLInputElement[] = [];
    for (const [v, txt] of c.opts) {
      const l = document.createElement('label');
      const i = document.createElement('input');
      i.type = 'radio'; i.name = name; i.value = String(v);
      i.addEventListener('change', () => this.set(c.k, v as never));
      const sp = document.createElement('span');
      sp.textContent = txt;
      l.append(i, sp);
      seg.append(l);
      inputs.push(i);
    }
    const read = () => inputs.forEach((i, n) => (i.checked = c.opts[n][0] === this.s[c.k]));
    read();
    this.refreshers.push(read);
    el.append(seg);
    return el;
  }

  // ------------------------------------------------------------------ custom controls

  private colorPicker(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'sctl xcols';
    const draw = () => {
      box.innerHTML = '';
      for (const c of XCOLORS) {
        const b = document.createElement('button');
        b.className = 'xcol';
        b.style.background = `rgb(${c.rgb.join(',')})`;
        b.title = c.name;
        b.setAttribute('aria-label', c.name);
        b.setAttribute('aria-pressed', String(c.rgb[0] === this.s.xR && c.rgb[1] === this.s.xG && c.rgb[2] === this.s.xB));
        b.addEventListener('click', () => { [this.s.xR, this.s.xG, this.s.xB] = c.rgb; this.set('xR', c.rgb[0]); this.refresh(); });
        box.append(b);
      }
      const pick = document.createElement('input');
      pick.type = 'color';
      pick.setAttribute('aria-label', 'Custom colour');
      pick.value = '#' + [this.s.xR, this.s.xG, this.s.xB].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
      pick.addEventListener('input', () => {
        const h = pick.value;
        this.s.xR = parseInt(h.slice(1, 3), 16); this.s.xG = parseInt(h.slice(3, 5), 16); this.s.xB = parseInt(h.slice(5, 7), 16);
        this.set('xR', this.s.xR);
        this.refreshers.forEach((r) => r());
      });
      box.append(pick);
    };
    draw();
    this.refreshers.push(() => { if (!box.contains(document.activeElement)) draw(); });
    return box;
  }

  private pointerPick(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'sctl seg';
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', 'What you aim with');
    const inputs: HTMLInputElement[] = [];
    for (const [v, txt] of [['mouse', 'Mouse'], ['trackpad', 'Trackpad']] as const) {
      const l = document.createElement('label'), i = document.createElement('input'), sp = document.createElement('span');
      i.type = 'radio'; i.name = 's_pointer'; i.value = v; sp.textContent = txt;
      i.addEventListener('change', () => { setPointer(this.s, v); this.onChange('binds', 'rawInput'); this.changed('sensitivity'); this.refresh(); });
      l.append(i, sp); box.append(l); inputs.push(i);
    }
    const read = () => inputs.forEach((i) => (i.checked = i.value === (this.s.pointer || 'mouse')));
    read(); this.refreshers.push(read);
    return box;
  }

  /** What the sensitivity number means on the desk. */
  private turnNote(): HTMLElement {
    const p = document.createElement('div');
    p.className = 'sctl turn';
    const read = () => {
      const counts = 360 / (0.022 * this.s.sensitivity);
      p.textContent = this.s.pointer === 'trackpad' ? `${Math.round(counts).toLocaleString()} steps of the pointer` : `${((counts / this.s.dpi) * 2.54).toFixed(0)} cm at ${this.s.dpi} DPI`;
    };
    read(); this.refreshers.push(read); this.marks.push(read);
    return p;
  }

  private xPresets(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'sctl xpre';
    const btns: [HTMLButtonElement, HTMLCanvasElement, Partial<Settings>][] = [];
    for (const p of X_PRESETS) {
      const b = document.createElement('button'), cv = document.createElement('canvas'), n = document.createElement('small');
      n.textContent = p.name;
      b.append(cv, n);
      b.addEventListener('click', () => { Object.assign(this.s, p.x); this.changed('xStyle'); this.refresh(); });
      box.append(b); btns.push([b, cv, p.x]);
    }
    const read = () => { for (const [b, cv, x] of btns) {
      paintCrosshair(cv, { ...this.s, ...x }, 0, 0, 0, 900);
      b.setAttribute('aria-pressed', String(Object.entries(x).every(([k, v]) => this.s[k as Key] === v)));
    } };
    read(); this.refreshers.push(read); this.marks.push(read);
    return box;
  }

  private vmPresets(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'sctl seg';
    for (const p of Object.values(VM_PRESETS)) {
      const b = document.createElement('button');
      b.className = 'segbtn';
      b.textContent = p.name;
      b.addEventListener('click', () => {
        Object.assign(this.s, { vmFov: p.vmFov, vmX: p.vmX, vmY: p.vmY, vmZ: p.vmZ });
        this.set('vmFov', p.vmFov);
        this.refresh();
      });
      box.append(b);
    }
    return box;
  }

  private qualityPresets(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'sctl seg';
    box.setAttribute('role', 'radiogroup');
    box.setAttribute('aria-label', 'Preset');
    const names: [Settings['quality'], string][] = [['low', 'Fastest'], ['medium', 'Balanced'], ['high', 'Sharp'], ['ultra', 'Everything']];
    const inputs: HTMLInputElement[] = [];
    for (const [q, n] of names) {
      const l = document.createElement('label');
      const i = document.createElement('input');
      i.type = 'radio'; i.name = 's_quality'; i.value = q;
      i.addEventListener('change', () => {
        // a preset sets every option under Video, like CS2's overall preset
        Object.assign(this.s, VIDEO_PRESETS[q]);
        this.set('quality', q);
        this.refresh();
      });
      const sp = document.createElement('span'); sp.textContent = n;
      l.append(i, sp); box.append(l); inputs.push(i);
    }
    const read = () => inputs.forEach((i) => (i.checked = i.value === this.s.quality));
    read(); this.refreshers.push(read);
    return box;
  }

  private binds(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'binds';
    const draw = () => {
      box.innerHTML = '';
      for (const a of ACTIONS) {
        const r = document.createElement('div');
        r.className = 'bindrow';
        r.innerHTML = `<span>${a.name}</span>`;
        for (let slot = 0; slot < 2; slot++) {
          const b = document.createElement('button');
          b.className = 'keybtn';
          b.dataset.capture = '1';
          const code = this.s.binds[a.id][slot];
          b.textContent = code ? keyLabel(code) : '';
          b.setAttribute('aria-label', `${a.name}, ${slot ? 'second' : 'first'} key: ${code ? keyLabel(code) : 'none'}`);
          b.addEventListener('click', (e) => {
            e.preventDefault();
            b.textContent = 'Press a key';
            b.classList.add('wait');
            this.input.capture = (got) => {
              b.classList.remove('wait');
              if (got === 'Escape') { draw(); return; }
              const list = [...this.s.binds[a.id]];
              if (got === 'Backspace' || got === 'Delete') list.splice(slot, 1);
              else {
                // a key does one job: take it off any other action first
                for (const o of ACTIONS) this.s.binds[o.id] = this.s.binds[o.id].filter((c) => c !== got);
                const mine = this.s.binds[a.id];
                list.length = 0; list.push(...mine);
                list[slot] = got;
              }
              this.s.binds[a.id] = list.filter(Boolean).slice(0, 2);
              this.set('binds', this.s.binds);
              draw();
            };
          });
          r.append(b);
        }
        box.append(r);
      }
      const foot = document.createElement('div');
      foot.className = 'bindfoot';
      foot.innerHTML = '<small>Click a box, then press a key, mouse button or scroll. Backspace clears it, Esc cancels.</small>';
      const reset = document.createElement('button');
      reset.className = 'ghost';
      reset.textContent = 'Reset keys';
      reset.addEventListener('click', () => { this.s.binds = defaultBinds(); this.set('binds', this.s.binds); draw(); });
      foot.append(reset);
      box.append(foot);
    };
    draw();
    this.refreshers.push(draw);
    return box;
  }

  private consoleBox(): HTMLElement {
    const box = document.createElement('div');
    box.className = 'console';
    box.innerHTML = `<textarea rows="6" spellcheck="false" aria-label="CS2 console lines" placeholder="sensitivity 1.1; zoom_sensitivity_ratio 1&#10;cl_crosshairstyle 4; cl_crosshair_length 8; cl_crosshair_gap 3&#10;viewmodel_fov 68; viewmodel_offset_x 2.5&#10;bind &quot;mouse4&quot; &quot;+duck&quot;"></textarea>
      <div class="btns"><button class="imp">Import</button><button class="ghost exp">Show my settings as CS2 lines</button></div><p class="msg" role="status"></p>`;
    const ta = box.querySelector('textarea')!, msg = box.querySelector('.msg')!;
    box.querySelector('.imp')!.addEventListener('click', () => {
      const { applied, skipped } = importConsole(this.s, ta.value);
      msg.textContent = applied.length
        ? `Imported ${applied.length} setting${applied.length > 1 ? 's' : ''}.` + (skipped.length ? ` Skipped ${skipped.length} line${skipped.length > 1 ? 's' : ''} this game has no match for.` : '')
        : 'Nothing to import. Paste lines like "sensitivity 1.2" or "cl_crosshair_gap 3".';
      if (applied.length) { this.onChange('video', 'binds'); this.onChange('binds', 'binds'); this.onChange('view', 'sensitivity'); this.refresh(); }
    });
    box.querySelector('.exp')!.addEventListener('click', async () => {
      ta.value = exportConsole(this.s);
      try { await navigator.clipboard.writeText(ta.value); msg.textContent = 'Copied. These lines also work in the CS2 console.'; }
      catch { msg.textContent = 'Select the lines and copy them. They also work in the CS2 console.'; }
    });
    return box;
  }

  private resetBtn(keys: Key[], label: string): HTMLElement {
    const b = document.createElement('button');
    b.className = 'ghost resetb';
    b.textContent = label;
    b.addEventListener('click', () => {
      if (keys.includes('quality')) Object.assign(this.s, VIDEO_PRESETS[DEFAULTS.quality]);
      for (const k of keys) (this.s as unknown as Record<string, unknown>)[k] = structuredClone(DEFAULTS[k]);
      this.onChange('video', keys[0]); this.onChange('view', keys[0]); this.onChange('audio', keys[0]);
      this.refresh();
    });
    return b;
  }

  // ------------------------------------------------------------------ the pages

  private pages(): Page[] {
    const sens: Row = { label: 'Sensitivity', note: 'CS2\u2019s scale: your CS2 number turns the same distance here.', cs: 'sensitivity', ctl: { k: 'sensitivity', t: 'range', min: 0.1, max: 12, step: 0.05, dec: 2 } };
    const device: Row = { label: 'You aim with', ctl: { t: 'html', build: () => this.pointerPick() } };
    const turn: Row = { label: 'A full turn takes', ctl: { t: 'html', build: () => this.turnNote() } };
    const preset: Row = { label: 'Graphics', note: 'Sharp suits most laptops. If it stutters, go left.', keys: ['quality'], ctl: { t: 'html', build: () => this.qualityPresets() } };
    const volume: Row = { label: 'Volume', cs: 'volume', ctl: { k: 'volume', t: 'range', min: 0, max: 1, step: 0.01, dec: 2 } };
    const full: Row = { label: 'Play in full screen', note: 'Also stops Ctrl+W from closing the tab while you crouch and walk.', ctl: { k: 'fullscreen', t: 'seg', opts: offOn } };
    const xpre: Row = { label: 'Crosshair', ctl: { t: 'html', build: () => this.xPresets() } };
    return [
      { id: 'quick', name: 'Quick setup', sections: [
        { title: 'Aim', rows: [device, { ...sens, note: 'Try it on the range. In a match, [ and ] change it.' }, turn, xpre] },
        { title: 'Picture and sound', rows: [preset, full, volume] },
      ] },
      { id: 'mouse', name: 'Mouse', sections: [
        { title: 'Aim', rows: [
          device, sens,
          { label: 'Scoped sensitivity', note: '1 keeps the same feel through a scope.', cs: 'zoom_sensitivity_ratio', ctl: { k: 'zoomRatio', t: 'range', min: 0.1, max: 3, step: 0.05, dec: 2 } },
          { label: 'Mouse DPI', note: 'Only used for the line below.', ctl: { k: 'dpi', t: 'range', min: 200, max: 6400, step: 50 } },
          turn,
          { label: 'Raw input', note: 'On ignores the system\u2019s pointer acceleration. Keep it off for a trackpad.', cs: 'm_rawinput', ctl: { k: 'rawInput', t: 'seg', opts: offOn } },
          { label: 'Invert up and down', cs: 'm_pitch', ctl: { k: 'invertY', t: 'seg', opts: yesNo } },
        ] },
        { title: 'Delay', rows: [
          { label: 'Reduce input lag', note: 'Keeps the graphics card from falling behind your mouse.', ctl: { k: 'reduceLag', t: 'seg', opts: offOn } },
          { label: 'Low-latency display', note: 'About one frame quicker in Chrome, but the picture can tear. Needs a page reload.', ctl: { k: 'lowLatency', t: 'seg', opts: offOn } },
        ] },
      ] },
      { id: 'keys', name: 'Keys', sections: [{ title: 'Keys', rows: [{ label: '', ctl: { t: 'html', build: () => this.binds() } }] }] },
      { id: 'crosshair', name: 'Crosshair', sections: [
        { title: 'Shape', rows: [
          { ...xpre, label: 'Start from' },
          { label: 'Style', note: 'Dynamic opens while you move and shoot.', cs: 'cl_crosshairstyle', ctl: { k: 'xStyle', t: 'seg', opts: [['static', 'Static'], ['dynamic', 'Dynamic'], ['circle', 'Circle'], ['dot', 'Dot']] } },
          { label: 'Length', cs: 'cl_crosshair_length cl_crosshairsize', ctl: { k: 'xLength', t: 'range', min: 0, max: 30, step: 0.5, dec: 1 } },
          { label: 'Thickness', cs: 'cl_crosshair_thickness', ctl: { k: 'xThickness', t: 'range', min: 0.5, max: 10, step: 0.5, dec: 1 } },
          { label: 'Gap', cs: 'cl_crosshair_gap cl_crosshairgap', ctl: { k: 'xGap', t: 'range', min: 0, max: 20, step: 0.5, dec: 1 } },
          { label: 'Centre dot', cs: 'cl_crosshairdot', ctl: { k: 'xDot', t: 'seg', opts: yesNo } },
          { label: 'Leave out the top line', cs: 'cl_crosshair_t', ctl: { k: 'xT', t: 'seg', opts: yesNo } },
          { label: 'Outline', cs: 'cl_crosshair_drawoutline', ctl: { k: 'xOutline', t: 'seg', opts: [[0, 'Off'], [1, 'Full'], [2, 'Half']] } },
          { label: 'Follow recoil', note: 'Moves to where the next shot lands while you spray.', cs: 'cl_crosshair_recoil', ctl: { k: 'xRecoil', t: 'seg', opts: yesNo } },
          { label: 'Scope line width', cs: 'cl_crosshair_sniper_width', ctl: { k: 'xSniperWidth', t: 'range', min: 1, max: 5, step: 1 } },
        ] },
        { title: 'When you get a kill', rows: [
          { label: 'Crosshair', note: 'Full turns it red with a burst, bigger for headshots.', ctl: { k: 'killFx', t: 'seg', opts: [['off', 'Hit mark'], ['color', 'Red'], ['full', 'Full']] } },
          { label: 'Kill sound', note: '0 is off. Quick kills in a row sound higher.', ctl: { k: 'killSound', t: 'range', min: 0, max: 1, step: 0.05, dec: 2 } },
        ] },
        { title: 'Colour', rows: [
          { label: 'Colour', cs: 'cl_crosshaircolor', keys: ['xR', 'xG', 'xB'], ctl: { t: 'html', build: () => this.colorPicker() } },
          { label: 'Strength', note: '255 is solid.', cs: 'cl_crosshaircolor_a cl_crosshairalpha', ctl: { k: 'xA', t: 'range', min: 40, max: 255, step: 5 } },
        ] },
      ] },
      { id: 'view', name: 'View and hands', sections: [
        { title: 'View', rows: [
          { label: 'Field of view', note: 'CS2 is fixed at 90. Higher shows more at the sides and makes everyone smaller.', ctl: { k: 'fov', t: 'range', min: 80, max: 110, step: 1 } },
        ] },
        { title: 'Hands and gun', rows: [
          { label: 'Position', cs: 'viewmodel_presetpos', keys: ['vmFov', 'vmX', 'vmY', 'vmZ'], ctl: { t: 'html', build: () => this.vmPresets() } },
          { label: 'How much you see', cs: 'viewmodel_fov', ctl: { k: 'vmFov', t: 'range', min: 54, max: 68, step: 0.5, dec: 1 } },
          { label: 'Left and right', cs: 'viewmodel_offset_x', ctl: { k: 'vmX', t: 'range', min: -2, max: 2.5, step: 0.1, dec: 1 } },
          { label: 'Near and far', cs: 'viewmodel_offset_y', ctl: { k: 'vmY', t: 'range', min: -2, max: 2, step: 0.1, dec: 1 } },
          { label: 'Up and down', cs: 'viewmodel_offset_z', ctl: { k: 'vmZ', t: 'range', min: -2, max: 2, step: 0.1, dec: 1 } },
          { label: 'Hold the gun', cs: 'cl_prefer_lefthanded cl_righthand', ctl: { k: 'vmLeft', t: 'seg', opts: [[false, 'Right-handed'], [true, 'Left-handed']] } },
          { label: 'Sway with your steps', ctl: { k: 'vmBob', t: 'seg', opts: offOn } },
        ] },
      ] },
      { id: 'video', name: 'Video', sections: [
        { title: 'Display', rows: [
          full,
          { label: 'Brightness', ctl: { k: 'brightness', t: 'range', min: 0.7, max: 1.4, step: 0.05, dec: 2 } },
          { label: 'Frame rate limit', cs: 'fps_max', ctl: { k: 'fpsMax', t: 'seg', opts: [[0, 'None'], [60, '60'], [120, '120'], [144, '144'], [240, '240']] } },
        ] },
        { title: 'Quality', rows: [
          { ...preset, label: 'Preset', note: 'Sets everything below. Texture detail follows at the next map load.' },
          { label: 'Auto quality', note: 'Drops the resolution in steps when the graphics card can\u2019t keep up, and brings it back.', ctl: { k: 'autoRes', t: 'seg', opts: offOn } },
          { label: 'Resolution', note: 'Lower is faster and softer.', ctl: { k: 'renderScale', t: 'seg', opts: [[1, '100%'], [0.85, '85%'], [0.77, '77%'], [0.67, '67%'], [0.5, '50%']] } },
          { label: 'Shadows', ctl: { k: 'shadows', t: 'seg', opts: [[0, 'Off'], [1, 'Low'], [2, 'Medium'], [3, 'High']] } },
          { label: 'Smooth edges', note: 'Anti-aliasing. Needs a page reload.', ctl: { k: 'aa', t: 'seg', opts: offOn } },
          { label: 'Texture filtering', note: 'Keeps the ground sharp into the distance.', ctl: { k: 'aniso', t: 'seg', opts: [[1, 'Off'], [2, '2x'], [4, '4x'], [8, '8x'], [16, '16x']] } },
          { label: 'Clearer players', note: 'Enemies skip the distance haze, so they stay dark and sharp far away.', ctl: { k: 'playerContrast', t: 'seg', opts: offOn } },
          { label: 'Distance haze', ctl: { k: 'haze', t: 'seg', opts: [[0, 'Off'], [1, 'Light'], [2, 'Heavy']] } },
        ] },
        { title: 'Extras for strong graphics cards', rows: [
          { label: 'Corner shading', note: 'Ambient occlusion. Slow.', ctl: { k: 'ao', t: 'seg', opts: offOn } },
          { label: 'Glow', note: 'Bloom on lamps, fire and muzzle flashes. Slow.', ctl: { k: 'bloom', t: 'seg', opts: offOn } },
          { label: 'Sharpening', note: 'Slow.', ctl: { k: 'sharpen', t: 'range', min: 0, max: 1, step: 0.05, dec: 2 } },
        ] },
      ] },
      { id: 'hud', name: 'HUD and radar', sections: [
        { title: 'HUD', rows: [
          { label: 'Size', cs: 'hud_scaling', ctl: { k: 'hudScale', t: 'range', min: 0.7, max: 1.3, step: 0.05, dec: 2 } },
          { label: 'Colour of the numbers', cs: 'cl_hud_color', ctl: { k: 'hudColor', t: 'seg', opts: [['#ffffff', 'White'], ['#e8d3a2', 'Sand'], ['#9fd2ff', 'Blue'], ['#a6f0a6', 'Green'], ['#ffd27a', 'Yellow']] } },
          { label: 'Show frame rate', cs: 'cl_showfps', ctl: { k: 'showFps', t: 'seg', opts: yesNo } },
        ] },
        { title: 'Radar', rows: [
          { label: 'Turns with you', note: 'Off keeps north at the top.', cs: 'cl_radar_rotate', ctl: { k: 'radarRotate', t: 'seg', opts: yesNo } },
          { label: 'Zoom', cs: 'cl_radar_scale', ctl: { k: 'radarZoom', t: 'range', min: 0.5, max: 2, step: 0.05, dec: 2 } },
        ] },
      ] },
      { id: 'audio', name: 'Sound', sections: [
        { title: 'Sound', rows: [
          volume,
          { label: 'Surroundings', note: 'Wind, sea, fountain, birds.', ctl: { k: 'ambience', t: 'range', min: 0, max: 1, step: 0.05, dec: 2 } },
          { label: 'Footsteps', note: 'Louder lifts steps and reloads over gunfire.', cs: 'snd_eq', ctl: { k: 'eq', t: 'seg', opts: [['natural', 'Natural'], ['crisp', 'Louder']] } },
        ] },
      ] },
      { id: 'import', name: 'Copy from CS2', sections: [
        { title: 'Copy from CS2', rows: [
          { label: 'Console lines', note: 'Paste lines from your CS2 config: sensitivity, crosshair, viewmodel and binds carry over.', cs: 'autoexec config import', ctl: { t: 'html', build: () => this.consoleBox() } },
        ] },
      ] },
    ];
  }
}

export type { ActionId };
