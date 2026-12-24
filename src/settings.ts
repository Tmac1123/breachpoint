/**
 * Player settings, in the same units Counter-Strike 2 uses where there is an equivalent, so a
 * player's CS2 numbers (sensitivity, crosshair, viewmodel) carry over as they are. Also parses
 * and writes CS2 console lines, so a pasted autoexec or crosshair config can be imported.
 */
import type { Quality } from './graphics';
import type { DifficultyId } from './bot';
import type { KnifeSkin } from './skins';
import { cleanLoadout, DEFAULT_LOADOUT, type Loadout } from './loadout';

export type XStyle = 'static' | 'dynamic' | 'dot' | 'circle';
export type ActionId =
  | 'forward' | 'back' | 'left' | 'right' | 'jump' | 'crouch' | 'walk'
  | 'fire' | 'alt' | 'reload' | 'inspect' | 'use' | 'drop'
  | 'primary' | 'secondary' | 'knife' | 'grenade' | 'lastinv' | 'invnext' | 'invprev'
  | 'buy' | 'scores' | 'sensup' | 'sensdown' | 'rethrow' | 'dummies';

/** Each action has a canonical key: the game code checks that key, the binds decide which keys press it. */
export const ACTIONS: { id: ActionId; name: string; canon: string; cs: string; def: string[] }[] = [
  { id: 'forward', name: 'Move forward', canon: 'KeyW', cs: '+forward', def: ['KeyW'] },
  { id: 'back', name: 'Move back', canon: 'KeyS', cs: '+back', def: ['KeyS'] },
  { id: 'left', name: 'Move left', canon: 'KeyA', cs: '+left', def: ['KeyA'] },
  { id: 'right', name: 'Move right', canon: 'KeyD', cs: '+right', def: ['KeyD'] },
  { id: 'jump', name: 'Jump', canon: 'Space', cs: '+jump', def: ['Space'] },
  { id: 'crouch', name: 'Crouch', canon: 'KeyC', cs: '+duck', def: ['ControlLeft', 'KeyC'] },
  { id: 'walk', name: 'Walk', canon: 'ShiftLeft', cs: '+sprint', def: ['ShiftLeft'] },
  { id: 'fire', name: 'Fire', canon: 'Mouse1', cs: '+attack', def: ['Mouse1'] },
  { id: 'alt', name: 'Scope / heavy stab', canon: 'Mouse2', cs: '+attack2', def: ['Mouse2'] },
  { id: 'reload', name: 'Reload', canon: 'KeyR', cs: '+reload', def: ['KeyR'] },
  { id: 'inspect', name: 'Inspect weapon', canon: 'KeyF', cs: '+lookatweapon', def: ['KeyF'] },
  { id: 'use', name: 'Plant / defuse / swap gun', canon: 'KeyE', cs: '+use', def: ['KeyE'] },
  { id: 'drop', name: 'Drop gun', canon: 'KeyG', cs: 'drop', def: ['KeyG'] },
  { id: 'primary', name: 'Main gun', canon: 'Digit1', cs: 'slot1', def: ['Digit1'] },
  { id: 'secondary', name: 'Pistol', canon: 'Digit2', cs: 'slot2', def: ['Digit2'] },
  { id: 'knife', name: 'Knife / taser', canon: 'Digit3', cs: 'slot3', def: ['Digit3'] },
  { id: 'grenade', name: 'Grenades', canon: 'Digit4', cs: 'slot4', def: ['Digit4'] },
  { id: 'lastinv', name: 'Last weapon', canon: 'KeyQ', cs: 'lastinv', def: ['KeyQ'] },
  { id: 'invnext', name: 'Next weapon', canon: 'WheelDown', cs: 'invnext', def: ['WheelDown'] },
  { id: 'invprev', name: 'Previous weapon', canon: 'WheelUp', cs: 'invprev', def: ['WheelUp'] },
  { id: 'buy', name: 'Buy menu', canon: 'KeyB', cs: 'buymenu', def: ['KeyB'] },
  { id: 'scores', name: 'Scoreboard', canon: 'Tab', cs: '+showscores', def: ['Tab'] },
  { id: 'sensdown', name: 'Aim slower', canon: 'BracketLeft', cs: 'sens_down', def: ['BracketLeft'] },
  { id: 'sensup', name: 'Aim faster', canon: 'BracketRight', cs: 'sens_up', def: ['BracketRight'] },
  { id: 'rethrow', name: 'Practice: rethrow grenade', canon: 'KeyN', cs: 'sv_rethrow_last_grenade', def: ['KeyN'] },
  { id: 'dummies', name: 'Practice: bots on/off', canon: 'KeyJ', cs: 'bot_kick', def: ['KeyJ'] },
];

export type ModeId = 'classic' | 'wingman' | 'deathmatch' | 'armsrace' | 'practice';

export interface Settings {
  difficulty: DifficultyId;
  teamSize: number;
  knifeSkin: KnifeSkin;
  /** Which knife you carry when no knife from a case is equipped. */
  knifeType: 'karambit' | 'butterfly';
  map: string;
  mode: ModeId;
  side: 'attack' | 'defend';
  agentA: string;
  agentD: string;
  /** What the buy menu offers you on each side (Loadout tab). */
  loadout: Loadout;
  killcam: boolean;
  botChat: boolean;
  // mouse (CS2 units: 0.022 degrees per mouse count at sensitivity 1)
  sensitivity: number;
  /** What you aim with ('' until you've said); a trackpad needs about twice the sensitivity. */
  pointer: '' | 'mouse' | 'trackpad';
  /** Mouse DPI, only used to tell you how far a full turn is on the desk. */
  dpi: number;
  sensRev: number;
  /** Go full screen when a match starts (also keeps Ctrl+W from closing the tab). */
  fullscreen: boolean;
  zoomRatio: number;
  invertY: boolean;
  rawInput: boolean;
  /** Low-latency canvas (Chrome 'desynchronized'): less input lag, may tear. Applies after a reload. */
  lowLatency: boolean;
  /** Keep at most one frame queued on the graphics card (cuts input lag when the GPU is the bottleneck). */
  reduceLag: boolean;
  binds: Record<ActionId, string[]>;
  // crosshair (pixels at a 1080-pixel-tall screen, scaled to yours, like CS2's pixel crosshair)
  xStyle: XStyle;
  xLength: number;
  xThickness: number;
  xGap: number;
  xOutline: 0 | 1 | 2;
  xDot: boolean;
  xT: boolean;
  xR: number; xG: number; xB: number; xA: number;
  xRecoil: boolean;
  xSniperWidth: number;
  /** What the crosshair does when you get a kill: red with a burst, red only, or just the small hit mark. */
  killFx: 'full' | 'color' | 'off';
  killSound: number; // 0..1
  // view
  fov: number; // horizontal degrees at 4:3, CS2 uses 90
  vmFov: number; vmX: number; vmY: number; vmZ: number;
  vmLeft: boolean;
  vmBob: boolean;
  // video
  quality: Quality;
  autoRes: boolean;
  renderScale: number; // 0.5..1 of native
  sharpen: number; // 0..1
  aa: boolean;
  shadows: 0 | 1 | 2 | 3;
  aniso: number;
  ao: boolean;
  bloom: boolean;
  /** Bumped when the video options change meaning, so saved ones start over from the new defaults. */
  videoRev: number;
  haze: 0 | 1 | 2;
  brightness: number;
  playerContrast: boolean;
  fpsMax: number; // 0 = unlimited
  showFps: boolean;
  // audio
  volume: number;
  ambience: number;
  eq: 'natural' | 'crisp';
  // hud
  hudScale: number;
  hudColor: string;
  radarRotate: boolean;
  radarZoom: number;
}

export const XCOLORS: { name: string; rgb: [number, number, number] }[] = [
  { name: 'Green', rgb: [50, 250, 50] },
  { name: 'Yellow', rgb: [255, 255, 50] },
  { name: 'Blue', rgb: [50, 50, 255] },
  { name: 'Cyan', rgb: [50, 255, 255] },
  { name: 'Red', rgb: [250, 50, 50] },
  { name: 'White', rgb: [255, 255, 255] },
  { name: 'Pink', rgb: [255, 80, 200] },
];

export const VM_PRESETS = {
  desktop: { name: 'Desktop', vmFov: 60, vmX: 1, vmY: 1, vmZ: -1 },
  couch: { name: 'Couch', vmFov: 53, vmX: 0, vmY: 0, vmZ: -1 },
  classic: { name: 'Classic', vmFov: 54, vmX: 2.5, vmY: 0, vmZ: -1.5 },
} as const;

/** What each video preset sets. Texture size and extras still come from the graphics preset. */
export const VIDEO_PRESETS: Record<Quality, Pick<Settings, 'shadows' | 'aniso' | 'ao' | 'bloom' | 'aa' | 'renderScale' | 'sharpen'>> = {
  low: { shadows: 1, aniso: 2, ao: false, bloom: false, aa: true, renderScale: 1, sharpen: 0 },
  medium: { shadows: 2, aniso: 4, ao: false, bloom: false, aa: true, renderScale: 1, sharpen: 0 },
  high: { shadows: 3, aniso: 8, ao: false, bloom: false, aa: true, renderScale: 1, sharpen: 0 },
  ultra: { shadows: 3, aniso: 16, ao: true, bloom: true, aa: true, renderScale: 1, sharpen: 0.35 },
};

/** Where to start aiming from: CS's own default is 2.5; without the desk space of a mouse you need about double. */
export const START_SENS = { mouse: 3, trackpad: 6.5 } as const;
/** Say what you aim with: moves the sensitivity along unless you had set your own. */
export function setPointer(s: Settings, p: 'mouse' | 'trackpad') {
  if (s.sensitivity === START_SENS.mouse || s.sensitivity === START_SENS.trackpad) s.sensitivity = START_SENS[p];
  s.rawInput = p === 'mouse'; // the system's own acceleration is what makes a trackpad usable
  s.pointer = p;
}

/** Ready-made crosshairs for people who don't want to tune one. */
export const X_PRESETS: { name: string; x: Partial<Settings> }[] = [
  { name: 'Classic', x: { xStyle: 'dynamic', xLength: 8, xThickness: 2, xGap: 4, xOutline: 1, xDot: false, xT: false } },
  { name: 'Small', x: { xStyle: 'static', xLength: 5, xThickness: 2, xGap: 2, xOutline: 1, xDot: false, xT: false } },
  { name: 'Tight', x: { xStyle: 'static', xLength: 4, xThickness: 2, xGap: 0, xOutline: 0, xDot: false, xT: false } },
  { name: 'Dot', x: { xStyle: 'dot', xLength: 0, xThickness: 4, xGap: 0, xOutline: 1, xDot: true, xT: false } },
  { name: 'T', x: { xStyle: 'static', xLength: 7, xThickness: 2, xGap: 3, xOutline: 1, xDot: true, xT: true } },
  { name: 'Circle', x: { xStyle: 'circle', xLength: 6, xThickness: 2, xGap: 7, xOutline: 1, xDot: true, xT: false } },
];

export const defaultBinds = () => Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.def]])) as Record<ActionId, string[]>;

export const DEFAULTS: Settings = {
  difficulty: 'normal', teamSize: 5, knifeSkin: 'standard', knifeType: 'butterfly', map: 'sunhold',
  mode: 'classic', side: 'attack', agentA: 'dustline', agentD: 'sentinel', loadout: DEFAULT_LOADOUT, killcam: true, botChat: true,
  sensitivity: 3, pointer: '', dpi: 800, sensRev: 2, fullscreen: true, zoomRatio: 1, invertY: false, rawInput: true, lowLatency: false, reduceLag: true, binds: defaultBinds(),
  xStyle: 'dynamic', xLength: 8, xThickness: 2, xGap: 4, xOutline: 1, xDot: false, xT: false,
  xR: 50, xG: 250, xB: 50, xA: 255, xRecoil: false, xSniperWidth: 1, killFx: 'full', killSound: 0.8,
  fov: 90, vmFov: 60, vmX: 1, vmY: 1, vmZ: -1, vmLeft: false, vmBob: true,
  quality: 'high', autoRes: true, renderScale: 1, sharpen: 0, aa: true, shadows: 3, aniso: 8, ao: false, bloom: false, videoRev: 2,
  haze: 1, brightness: 1, playerContrast: true, fpsMax: 0, showFps: true,
  volume: 0.6, ambience: 0.8, eq: 'natural',
  hudScale: 1, hudColor: '#ffffff', radarRotate: true, radarZoom: 1,
};

const KEY = 'breachpoint.settings.v2';
const OLD_KEY = 'breachpoint.settings.v1';
/** The first builds turned 0.0022 radians per count; CS2 turns 0.022 degrees (0.000384 rad). */
const OLD_SENS_TO_CS = 0.0022 / (0.022 * Math.PI / 180);

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export function loadSettings(): Settings {
  const s: Settings = { ...DEFAULTS, binds: defaultBinds() };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw) as Partial<Settings>;
      Object.assign(s, saved);
      if (saved.sensRev !== DEFAULTS.sensRev) { // the first default (1.25) was far too slow; a number you picked yourself stays
        if (s.sensitivity === 1.25) s.sensitivity = DEFAULTS.sensitivity;
        s.sensRev = DEFAULTS.sensRev;
      }
      if (saved.videoRev !== DEFAULTS.videoRev) { // saved before the fast renderer: its heavy effects would switch it off
        if (s.quality === 'ultra') s.quality = 'high';
        Object.assign(s, VIDEO_PRESETS[s.quality] ?? {}, { autoRes: true, videoRev: DEFAULTS.videoRev });
      }
    }
    else {
      const old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null');
      if (old) {
        // keep the turn speed people got used to, now written in CS2 units
        for (const k of ['difficulty', 'teamSize', 'knifeSkin', 'map', 'quality', 'autoRes', 'volume'] as const) if (k in old) (s as unknown as Record<string, unknown>)[k] = old[k];
        if (typeof old.sensitivity === 'number') s.sensitivity = +(old.sensitivity * OLD_SENS_TO_CS).toFixed(2);
      }
    }
  } catch { /* storage blocked or bad JSON: defaults */ }
  s.binds = { ...defaultBinds(), ...(s.binds || {}) };
  s.loadout = cleanLoadout(s.loadout);
  if (!['low', 'medium', 'high', 'ultra'].includes(s.quality)) s.quality = 'high';
  return s;
}

export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage may be blocked */ }
}

/** Vertical field of view from CS-style horizontal degrees at 4:3 (90 gives the classic 73.7). */
export const vfov = (h43: number) => 2 * Math.atan(Math.tan((h43 * Math.PI) / 360) * 0.75) * 180 / Math.PI;

// ---------------------------------------------------------------- CS2 console import / export

const STYLE_FROM_CS: Record<number, XStyle> = { 0: 'dynamic', 1: 'circle', 2: 'dynamic', 3: 'circle', 4: 'static', 5: 'dynamic', 6: 'dot', 7: 'dynamic', 8: 'static' };
const STYLE_TO_CS: Record<XStyle, number> = { dynamic: 2, circle: 3, static: 4, dot: 6 };

/** Browser key code to the name CS2 uses in bind lines, and back. */
const CS_KEYS: Record<string, string> = {
  Space: 'space', ShiftLeft: 'shift', ShiftRight: 'rshift', ControlLeft: 'ctrl', ControlRight: 'rctrl', AltLeft: 'alt', AltRight: 'ralt',
  Tab: 'tab', CapsLock: 'capslock', Enter: 'enter', Backspace: 'backspace', Backquote: '`', Minus: '-', Equal: '=',
  BracketLeft: '[', BracketRight: ']', Semicolon: 'semicolon', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\',
  ArrowUp: 'uparrow', ArrowDown: 'downarrow', ArrowLeft: 'leftarrow', ArrowRight: 'rightarrow', Delete: 'del', Insert: 'ins', Home: 'home', End: 'end', PageUp: 'pgup', PageDown: 'pgdn',
  Mouse1: 'mouse1', Mouse2: 'mouse2', Mouse3: 'mouse3', Mouse4: 'mouse4', Mouse5: 'mouse5', WheelUp: 'mwheelup', WheelDown: 'mwheeldown',
};
const FROM_CS = Object.fromEntries(Object.entries(CS_KEYS).map(([k, v]) => [v, k]));

export function csKey(code: string) {
  if (CS_KEYS[code]) return CS_KEYS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return 'kp_' + code.slice(6);
  if (/^F\d+$/.test(code)) return code.toLowerCase();
  return code.toLowerCase();
}
function codeFromCs(k: string): string | null {
  k = k.toLowerCase();
  if (FROM_CS[k]) return FROM_CS[k];
  if (/^[a-z]$/.test(k)) return 'Key' + k.toUpperCase();
  if (/^\d$/.test(k)) return 'Digit' + k;
  if (/^kp_\d$/.test(k)) return 'Numpad' + k.slice(3);
  if (/^f\d+$/.test(k)) return k.toUpperCase();
  return null;
}

/** Display name for a key code in the settings list. */
export function keyLabel(code: string) {
  const n: Record<string, string> = { Mouse1: 'Mouse 1', Mouse2: 'Mouse 2', Mouse3: 'Mouse 3', Mouse4: 'Mouse 4', Mouse5: 'Mouse 5', WheelUp: 'Wheel up', WheelDown: 'Wheel down', Space: 'Space', ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Alt', Tab: 'Tab', CapsLock: 'Caps Lock', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Semicolon: ';', Quote: "'", Backquote: '`' };
  if (n[code]) return n[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Arrow/.test(code)) return code.slice(5) + ' arrow';
  return code;
}

/**
 * Apply CS2 console lines (an autoexec, a config, or settings copied from a crosshair site).
 * Returns what was applied and what was skipped, for the import message.
 */
export function importConsole(s: Settings, text: string): { applied: string[]; skipped: string[] } {
  const applied: string[] = [], skipped: string[] = [];
  const lines = text.replace(/\/\/[^\n]*/g, '').split(/[;\n\r]+/).map((l) => l.trim()).filter(Boolean);
  let legacyHeight = 0; // cl_crosshair_screen_height, if given
  const num = (v: string) => Number(v.replace(/"/g, ''));
  const scaleRef = () => (legacyHeight > 0 ? 1080 / legacyHeight : 1);
  const xr = { r: s.xR, g: s.xG, b: s.xB };
  for (const line of lines) {
    const m = line.match(/^(\S+)\s*(.*)$/);
    if (!m) continue;
    const cmd = m[1].toLowerCase().replace(/"/g, '');
    const arg = m[2].trim();
    const v = num(arg.split(/\s+/)[0] ?? '');
    const ok = (k: string) => applied.push(k);
    const has = Number.isFinite(v);
    switch (cmd) {
      case 'sensitivity': if (has && v > 0) { s.sensitivity = clamp(v, 0.05, 20); ok(cmd); } break;
      case 'zoom_sensitivity_ratio': case 'zoom_sensitivity_ratio_mouse': if (has) { s.zoomRatio = clamp(v, 0.1, 3); ok(cmd); } break;
      case 'm_pitch': if (has) { s.invertY = v < 0; ok(cmd); } break;
      case 'm_rawinput': if (has) { s.rawInput = v !== 0; ok(cmd); } break;
      case 'viewmodel_fov': if (has) { s.vmFov = clamp(v, 54, 68); ok(cmd); } break;
      case 'viewmodel_offset_x': if (has) { s.vmX = clamp(v, -2, 2.5); ok(cmd); } break;
      case 'viewmodel_offset_y': if (has) { s.vmY = clamp(v, -2, 2); ok(cmd); } break;
      case 'viewmodel_offset_z': if (has) { s.vmZ = clamp(v, -2, 2); ok(cmd); } break;
      case 'viewmodel_presetpos': {
        const p = [null, VM_PRESETS.desktop, VM_PRESETS.couch, VM_PRESETS.classic][v];
        if (p) { Object.assign(s, { vmFov: p.vmFov, vmX: p.vmX, vmY: p.vmY, vmZ: p.vmZ }); ok(cmd); }
        break;
      }
      case 'cl_righthand': if (has) { s.vmLeft = v === 0; ok(cmd); } break;
      case 'cl_prefer_lefthanded': if (has) { s.vmLeft = v !== 0; ok(cmd); } break;
      case 'cl_crosshairstyle': if (has && STYLE_FROM_CS[v]) { s.xStyle = STYLE_FROM_CS[v]; ok(cmd); } break;
      case 'cl_crosshair_screen_height': if (has && v > 100) { legacyHeight = v; ok(cmd); } break;
      case 'cl_crosshair_length': if (has) { s.xLength = clamp(v * scaleRef(), 0, 60); ok(cmd); } break;
      case 'cl_crosshair_thickness': if (has) { s.xThickness = clamp(v * scaleRef(), 0.5, 20); ok(cmd); } break;
      case 'cl_crosshair_gap': if (has) { s.xGap = clamp(v * scaleRef(), 0, 40); ok(cmd); } break;
      // the older scale-based values: about 2.25 pixels per unit on a 1080-pixel screen
      case 'cl_crosshairsize': if (has) { s.xLength = clamp(Math.round(v * 2.25 * 2) / 2, 0, 60); ok(cmd); } break;
      case 'cl_crosshairthickness': if (has) { s.xThickness = clamp(Math.max(1, Math.round(v * 2.25)), 0.5, 20); ok(cmd); } break;
      case 'cl_crosshairgap': if (has) { s.xGap = clamp(Math.round((v + 4) * 1.1), 0, 40); ok(cmd); } break;
      case 'cl_crosshair_drawoutline': if (has) { s.xOutline = (v >= 2 ? 2 : v > 0 ? 1 : 0) as 0 | 1 | 2; ok(cmd); } break;
      case 'cl_crosshairdot': if (has) { s.xDot = v !== 0; ok(cmd); } break;
      case 'cl_crosshair_t': if (has) { s.xT = v !== 0; ok(cmd); } break;
      case 'cl_crosshair_recoil': if (has) { s.xRecoil = v !== 0; ok(cmd); } break;
      case 'cl_crosshairalpha': case 'cl_crosshaircolor_a': if (has) { s.xA = clamp(v, 0, 255); ok(cmd); } break;
      case 'cl_crosshaircolor_r': if (has) { xr.r = clamp(v, 0, 255); ok(cmd); } break;
      case 'cl_crosshaircolor_g': if (has) { xr.g = clamp(v, 0, 255); ok(cmd); } break;
      case 'cl_crosshaircolor_b': if (has) { xr.b = clamp(v, 0, 255); ok(cmd); } break;
      case 'cl_crosshaircolor': {
        const preset = [XCOLORS[4], XCOLORS[0], XCOLORS[1], XCOLORS[2], XCOLORS[3]][v];
        if (preset) { [xr.r, xr.g, xr.b] = preset.rgb; ok(cmd); }
        break;
      }
      case 'cl_crosshair_sniper_width': if (has) { s.xSniperWidth = clamp(v, 1, 5); ok(cmd); } break;
      case 'volume': if (has) { s.volume = clamp(v, 0, 1); ok(cmd); } break;
      case 'hud_scaling': if (has) { s.hudScale = clamp(v / 0.85, 0.7, 1.3); ok(cmd); } break;
      case 'cl_radar_rotate': if (has) { s.radarRotate = v !== 0; ok(cmd); } break;
      case 'cl_radar_scale': if (has) { s.radarZoom = clamp(0.7 / Math.max(0.25, v), 0.5, 2); ok(cmd); } break;
      case 'fps_max': if (has) { s.fpsMax = v <= 0 ? 0 : clamp(v, 30, 1000); ok(cmd); } break;
      case 'cl_showfps': if (has) { s.showFps = v !== 0; ok(cmd); } break;
      case 'bind': {
        const bm = arg.match(/^"?([^"\s]+)"?\s+"?([^"]+)"?/);
        const code = bm && codeFromCs(bm[1]);
        const act = bm && ACTIONS.find((a) => a.cs === bm[2].trim().toLowerCase().split(/\s*;\s*/)[0]);
        if (code && act) {
          for (const a of ACTIONS) s.binds[a.id] = s.binds[a.id].filter((c) => c !== code);
          s.binds[act.id] = [code, ...s.binds[act.id]].slice(0, 2);
          ok(`bind ${bm![1]}`);
        } else skipped.push(line);
        break;
      }
      default: skipped.push(line);
    }
  }
  s.xR = xr.r; s.xG = xr.g; s.xB = xr.b;
  return { applied, skipped };
}

/** The same settings written as CS2 console lines (to keep or share). */
export function exportConsole(s: Settings): string {
  const r = (v: number) => +v.toFixed(3);
  return [
    `sensitivity ${r(s.sensitivity)}`, `zoom_sensitivity_ratio ${r(s.zoomRatio)}`,
    `cl_crosshairstyle ${STYLE_TO_CS[s.xStyle]}`, `cl_crosshair_screen_height 1080`,
    `cl_crosshair_length ${r(s.xLength)}`, `cl_crosshair_thickness ${r(s.xThickness)}`, `cl_crosshair_gap ${r(s.xGap)}`,
    `cl_crosshair_drawoutline ${s.xOutline}`, `cl_crosshairdot ${+s.xDot}`, `cl_crosshair_t ${+s.xT}`, `cl_crosshair_recoil ${+s.xRecoil}`,
    `cl_crosshaircolor_r ${s.xR}`, `cl_crosshaircolor_g ${s.xG}`, `cl_crosshaircolor_b ${s.xB}`, `cl_crosshaircolor_a ${s.xA}`,
    `viewmodel_fov ${r(s.vmFov)}`, `viewmodel_offset_x ${r(s.vmX)}`, `viewmodel_offset_y ${r(s.vmY)}`, `viewmodel_offset_z ${r(s.vmZ)}`,
    `cl_prefer_lefthanded ${+s.vmLeft}`,
  ].join('\n');
}
