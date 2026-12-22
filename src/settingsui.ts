/**
 * The settings screen, laid out like CS2's: sub-tabs across the top, named rows with a slider and
 * an editable number (or a choice) on the right, a live crosshair preview, key binding capture,
 * and import/export of CS2 console lines.
 */
import { paintCrosshair } from './crosshair';
import type { Input } from './input';
import {
  ACTIONS, DEFAULTS, VIDEO_PRESETS, VM_PRESETS, XCOLORS, defaultBinds, exportConsole, importConsole, keyLabel,
  type ActionId, type Settings,
} from './settings';

type Key = keyof Settings;
type Ctl =
  | { k: Key; t: 'range'; min: number; max: number; step: number; dec?: number }
  | { k: Key; t: 'seg'; opts: [string | number | boolean, string][] }
  | { t: 'html'; build: () => HTMLElement };
interface Row { label: string; note?: string; ctl: Ctl; cs?: string }
interface Section { title: string; rows: Row[] }
interface Page { id: string; name: string; sections: Section[]; preview?: boolean }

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
  private page = 'game';
  private root: HTMLElement;
  private body: HTMLElement;
  private preview: HTMLCanvasElement | null = null;
  private refreshers: (() => void)[] = [];

  constructor(host: HTMLElement, private s: Settings, private input: Input, private onChange: (kind: ChangeKind, key: Key) => void) {
    this.root = host;
    host.innerHTML = '';
    host.classList.add('settings');
    const head = document.createElement('div');
    head.className = 'sethead';
    head.innerHTML = `<h2>Settings</h2><nav class="subtabs" role="tablist"></nav>`;
    host.append(head);
    this.body = document.createElement('div');
    this.body.className = 'setbody';
    host.append(this.body);
    const nav = head.querySelector('nav')!;
    for (const p of this.pages()) {
      const b = document.createElement('button');
      b.className = 'subtab';
      b.setAttribute('role', 'tab');
      b.dataset.page = p.id;
      b.textContent = p.name;
      b.addEventListener('click', () => this.show(p.id));
      nav.append(b);
    }
    this.show(this.page);
    addEventListener('resize', () => this.paintPreview());
  }

  show(id: string) {
    this.page = id;
    this.root.querySelectorAll<HTMLButtonElement>('.subtab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.page === id)));
    this.render();
    this.body.scrollTop = 0;
  }

  /** Re-read every control from the settings (after an import or a reset). */
  refresh() { for (const r of this.refreshers) r(); this.paintPreview(); }

  private set<K extends Key>(k: K, v: Settings[K]) {
    this.s[k] = v;
    this.paintPreview();
    this.onChange(KIND[k] ?? (String(k).startsWith('x') ? 'view' : String(k).startsWith('vm') || k === 'fov' || k === 'sensitivity' || k === 'zoomRatio' || k === 'invertY' || String(k).startsWith('hud') || String(k).startsWith('radar') || k === 'showFps' ? 'view' : 'other'), k);
  }

  private render() {
    const page = this.pages().find((p) => p.id === this.page)!;
    this.refreshers = [];
    this.body.innerHTML = '';
    const cols = document.createElement('div');
    cols.className = page.preview ? 'setcols withprev' : 'setcols';
    const list = document.createElement('div');
    list.className = 'setlist';
    for (const sec of page.sections) {
      const h = document.createElement('h3');
      h.textContent = sec.title;
      list.append(h);
      for (const row of sec.rows) list.append(this.row(row));
    }
    cols.append(list);
    if (page.preview) {
      const box = document.createElement('div');
      box.className = 'xprev';
      box.innerHTML = `<div class="xbg" data-bg="street"><canvas></canvas></div><div class="seg xbgpick" role="radiogroup" aria-label="Preview background">
        ${['street', 'sky', 'shade'].map((b, i) => `<label><input type="radio" name="xbg" value="${b}" ${i ? '' : 'checked'}><span>${b[0].toUpperCase() + b.slice(1)}</span></label>`).join('')}</div>
        <p class="xnote">Shown at the size it will have in the game on this screen.</p>`;
      box.querySelectorAll<HTMLInputElement>('input[name=xbg]').forEach((i) => i.addEventListener('change', () => { (box.querySelector('.xbg') as HTMLElement).dataset.bg = i.value; }));
      this.preview = box.querySelector('canvas');
      cols.append(box);
    } else this.preview = null;
    this.body.append(cols);
    this.paintPreview();
  }

  private paintPreview() {
    if (!this.preview) return;
    // a dynamic crosshair shown slightly open, the way it looks while walking
    paintCrosshair(this.preview, this.s, this.s.xStyle === 'dynamic' || this.s.xStyle === 'circle' ? 6 : 0);
  }

  private row(r: Row): HTMLElement {
    const el = document.createElement('div');
    el.className = 'srow';
    const lab = document.createElement('div');
    lab.className = 'slab';
    lab.innerHTML = `<span>${r.label}</span>${r.note ? `<small>${r.note}</small>` : ''}`;
    if (r.cs) lab.title = `CS2: ${r.cs}`;
    el.append(lab);
    const c = r.ctl;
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
    const names: [Settings['quality'], string][] = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Very high']];
    const inputs: HTMLInputElement[] = [];
    for (const [q, n] of names) {
      const l = document.createElement('label');
      const i = document.createElement('input');
      i.type = 'radio'; i.name = 's_quality'; i.value = q;
      i.addEventListener('change', () => {
        // a preset sets every advanced option below, like CS2's overall preset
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
      for (const k of keys) (this.s as unknown as Record<string, unknown>)[k] = structuredClone(DEFAULTS[k]);
      this.onChange('video', keys[0]); this.onChange('view', keys[0]); this.onChange('audio', keys[0]);
      this.refresh();
    });
    return b;
  }

  // ------------------------------------------------------------------ the pages

  private pages(): Page[] {
    const sensNote = 'Same scale as CS2: type your CS2 sensitivity here. At the same mouse DPI it turns the same distance.';
    return [
      {
        id: 'game', name: 'Game', sections: [
          { title: 'Mouse', rows: [
            { label: 'Sensitivity', note: sensNote, cs: 'sensitivity', ctl: { k: 'sensitivity', t: 'range', min: 0.05, max: 8, step: 0.01, dec: 2 } },
            { label: 'Zoom sensitivity ratio', note: 'Scoped sensitivity, as in CS2. 1 keeps the same feel per screen distance.', cs: 'zoom_sensitivity_ratio', ctl: { k: 'zoomRatio', t: 'range', min: 0.1, max: 3, step: 0.01, dec: 2 } },
            { label: 'Raw input', note: 'Ignores the operating system\u2019s pointer speed and acceleration. Applies the next time the mouse is captured.', cs: 'm_rawinput', ctl: { k: 'rawInput', t: 'seg', opts: offOn } },
            { label: 'Invert mouse', cs: 'm_pitch', ctl: { k: 'invertY', t: 'seg', opts: yesNo } },
            { label: 'Reduce input lag', note: 'Stops the graphics card from falling behind your mouse. On a laptop this removes most of the delay between moving and seeing the view turn.', ctl: { k: 'reduceLag', t: 'seg', opts: offOn } },
            { label: 'Low-latency display', note: 'Shows each frame without waiting for the browser\u2019s compositor: roughly one frame less input lag in Chrome, but the picture can tear. Applies after you reload the page.', ctl: { k: 'lowLatency', t: 'seg', opts: offOn } },
          ] },
          { title: 'Hud', rows: [
            { label: 'HUD scale', cs: 'hud_scaling', ctl: { k: 'hudScale', t: 'range', min: 0.7, max: 1.3, step: 0.05, dec: 2 } },
            { label: 'HUD colour', note: 'Colour of the health, armour and ammo numbers.', cs: 'cl_hud_color', ctl: { k: 'hudColor', t: 'seg', opts: [['#ffffff', 'White'], ['#e8d3a2', 'Sand'], ['#9fd2ff', 'Light blue'], ['#a6f0a6', 'Green'], ['#ffd27a', 'Yellow']] } },
            { label: 'Show frame rate', cs: 'cl_showfps', ctl: { k: 'showFps', t: 'seg', opts: yesNo } },
          ] },
          { title: 'Radar', rows: [
            { label: 'Rotate radar', note: 'On: your view always points up. Off: north stays up.', cs: 'cl_radar_rotate', ctl: { k: 'radarRotate', t: 'seg', opts: yesNo } },
            { label: 'Radar zoom', cs: 'cl_radar_scale', ctl: { k: 'radarZoom', t: 'range', min: 0.5, max: 2, step: 0.05, dec: 2 } },
          ] },
          { title: 'Import from CS2', rows: [
            { label: 'Console lines', note: 'Paste lines from your CS2 config or autoexec: sensitivity, crosshair, viewmodel and binds carry over.', ctl: { t: 'html', build: () => this.consoleBox() } },
          ] },
        ],
      },
      {
        id: 'keys', name: 'Keyboard / mouse', sections: [
          { title: 'Key bindings', rows: [{ label: '', ctl: { t: 'html', build: () => this.binds() } }] },
        ],
      },
      {
        id: 'crosshair', name: 'Crosshair', preview: true, sections: [
          { title: 'Crosshair', rows: [
            { label: 'Style', cs: 'cl_crosshairstyle', ctl: { k: 'xStyle', t: 'seg', opts: [['static', 'Static'], ['dynamic', 'Dynamic'], ['circle', 'Circle'], ['dot', 'Dot only']] } },
            { label: 'Follow recoil', note: 'The crosshair moves to where your shots will land while spraying.', cs: 'cl_crosshair_recoil', ctl: { k: 'xRecoil', t: 'seg', opts: yesNo } },
            { label: 'Length', note: 'In pixels on a 1080-pixel-tall screen, scaled to yours, like CS2.', cs: 'cl_crosshair_length', ctl: { k: 'xLength', t: 'range', min: 0, max: 30, step: 0.5, dec: 1 } },
            { label: 'Thickness', cs: 'cl_crosshair_thickness', ctl: { k: 'xThickness', t: 'range', min: 0.5, max: 10, step: 0.5, dec: 1 } },
            { label: 'Gap', cs: 'cl_crosshair_gap', ctl: { k: 'xGap', t: 'range', min: 0, max: 20, step: 0.5, dec: 1 } },
            { label: 'Centre dot', cs: 'cl_crosshairdot', ctl: { k: 'xDot', t: 'seg', opts: yesNo } },
            { label: 'T style', note: 'Leaves out the top line.', cs: 'cl_crosshair_t', ctl: { k: 'xT', t: 'seg', opts: yesNo } },
            { label: 'Outline', cs: 'cl_crosshair_drawoutline', ctl: { k: 'xOutline', t: 'seg', opts: [[0, 'Off'], [1, 'Full'], [2, 'Half']] } },
          ] },
          { title: 'Colour', rows: [
            { label: 'Colour', cs: 'cl_crosshaircolor_r/g/b', ctl: { t: 'html', build: () => this.colorPicker() } },
            { label: 'Red', ctl: { k: 'xR', t: 'range', min: 0, max: 255, step: 1 } },
            { label: 'Green', ctl: { k: 'xG', t: 'range', min: 0, max: 255, step: 1 } },
            { label: 'Blue', ctl: { k: 'xB', t: 'range', min: 0, max: 255, step: 1 } },
            { label: 'Alpha', cs: 'cl_crosshaircolor_a', ctl: { k: 'xA', t: 'range', min: 0, max: 255, step: 1 } },
          ] },
          { title: 'Scope', rows: [
            { label: 'Sniper line width', cs: 'cl_crosshair_sniper_width', ctl: { k: 'xSniperWidth', t: 'range', min: 1, max: 5, step: 1 } },
            { label: '', ctl: { t: 'html', build: () => this.resetBtn(['xStyle', 'xLength', 'xThickness', 'xGap', 'xOutline', 'xDot', 'xT', 'xR', 'xG', 'xB', 'xA', 'xRecoil', 'xSniperWidth'], 'Reset crosshair') } },
          ] },
        ],
      },
      {
        id: 'view', name: 'Viewmodel', sections: [
          { title: 'View', rows: [
            { label: 'Field of view', note: 'Horizontal degrees on a 4:3 screen. CS2 is fixed at 90; wider screens see more at the sides.', ctl: { k: 'fov', t: 'range', min: 80, max: 110, step: 1 } },
          ] },
          { title: 'Viewmodel', rows: [
            { label: 'Preset', note: 'The three CS2 viewmodel presets.', cs: 'viewmodel_presetpos', ctl: { t: 'html', build: () => this.vmPresets() } },
            { label: 'Viewmodel field of view', note: 'Higher shows more of the gun and arms, as in CS2.', cs: 'viewmodel_fov', ctl: { k: 'vmFov', t: 'range', min: 54, max: 68, step: 0.5, dec: 1 } },
            { label: 'Offset X', note: 'Left and right.', cs: 'viewmodel_offset_x', ctl: { k: 'vmX', t: 'range', min: -2, max: 2.5, step: 0.1, dec: 1 } },
            { label: 'Offset Y', note: 'Toward and away from you.', cs: 'viewmodel_offset_y', ctl: { k: 'vmY', t: 'range', min: -2, max: 2, step: 0.1, dec: 1 } },
            { label: 'Offset Z', note: 'Up and down.', cs: 'viewmodel_offset_z', ctl: { k: 'vmZ', t: 'range', min: -2, max: 2, step: 0.1, dec: 1 } },
            { label: 'Left hand', cs: 'cl_prefer_lefthanded', ctl: { k: 'vmLeft', t: 'seg', opts: yesNo } },
            { label: 'Weapon bob', note: 'The gun sways with your steps.', ctl: { k: 'vmBob', t: 'seg', opts: offOn } },
          ] },
        ],
      },
      {
        id: 'video', name: 'Video', sections: [
          { title: 'Display', rows: [
            { label: 'Brightness', ctl: { k: 'brightness', t: 'range', min: 0.7, max: 1.4, step: 0.05, dec: 2 } },
            { label: 'Frame rate limit', cs: 'fps_max', ctl: { k: 'fpsMax', t: 'seg', opts: [[0, 'None'], [60, '60'], [120, '120'], [144, '144'], [240, '240']] } },
          ] },
          { title: 'Quality', rows: [
            { label: 'Overall preset', note: 'Sets everything below. Texture detail changes after the next map load.', ctl: { t: 'html', build: () => this.qualityPresets() } },
            { label: 'Boost player contrast', note: 'Players skip the distance haze, so far enemies stay sharp against the walls.', ctl: { k: 'playerContrast', t: 'seg', opts: offOn } },
            { label: 'Render scale', note: '100% renders at your screen\u2019s full resolution. Lower is faster but softer.', ctl: { k: 'renderScale', t: 'seg', opts: [[1, '100%'], [0.85, '85%'], [0.77, '77%'], [0.67, '67%'], [0.5, '50%']] } },
            { label: 'Auto quality', note: 'Lowers the resolution step by step when your graphics card can\u2019t keep up, and raises it again when it can. Off keeps the picture exactly as set.', ctl: { k: 'autoRes', t: 'seg', opts: offOn } },
            { label: 'Sharpening', note: 'Crisper edges. Slower: adds full-screen passes, like the next two.', ctl: { k: 'sharpen', t: 'range', min: 0, max: 1, step: 0.05, dec: 2 } },
            { label: 'Anti-aliasing', note: 'Smooth edges. Changes after a page reload.', ctl: { k: 'aa', t: 'seg', opts: offOn } },
            { label: 'Shadow quality', ctl: { k: 'shadows', t: 'seg', opts: [[0, 'Off'], [1, 'Low'], [2, 'Medium'], [3, 'High']] } },
            { label: 'Texture filtering', note: 'Higher keeps ground and walls sharp at a glancing angle.', ctl: { k: 'aniso', t: 'seg', opts: [[1, 'Bilinear'], [2, '2x'], [4, '4x'], [8, '8x'], [16, '16x']] } },
            { label: 'Ambient occlusion', note: 'Finer corner shading on top of the baked kind. Slow.', ctl: { k: 'ao', t: 'seg', opts: offOn } },
            { label: 'Bloom', note: 'Glow on lamps, muzzle flashes and fire. Slow.', ctl: { k: 'bloom', t: 'seg', opts: offOn } },
            { label: 'Distance haze', ctl: { k: 'haze', t: 'seg', opts: [[0, 'Off'], [1, 'Clear'], [2, 'Atmospheric']] } },
          ] },
        ],
      },
      {
        id: 'audio', name: 'Audio', sections: [
          { title: 'Audio', rows: [
            { label: 'Master volume', cs: 'volume', ctl: { k: 'volume', t: 'range', min: 0, max: 1, step: 0.01, dec: 2 } },
            { label: 'Ambience', note: 'Wind, sea, fountain, birds.', ctl: { k: 'ambience', t: 'range', min: 0, max: 1, step: 0.05, dec: 2 } },
            { label: 'EQ profile', note: 'Crisp lifts footsteps and reloads; Natural leaves the sound as made.', ctl: { k: 'eq', t: 'seg', opts: [['natural', 'Natural'], ['crisp', 'Crisp']] } },
          ] },
        ],
      },
    ];
  }
}

export type { ActionId };
