import * as THREE from 'three';
import type { MapDef } from './maps/types';
import { KNIFE_SKINS, type KnifeSkin } from './skins';
import { Sfx } from './audio';
import { Ambient } from './ambient';
import { Effects } from './effects';
import { Graphics, Quality, SUN_DIR } from './graphics';
import { Hud } from './hud';
import { Input } from './input';
import { applySurfaces, buildMap, BuiltMap, MAPS } from './map';
import { drawPlan, nextTip } from './ui';
import { loadSurfaces, type SurfaceSet } from './textures';
import { loadModels } from './assets';
import { Match, WIN_ROUNDS } from './match';
import { loadSettings, saveSettings, keyLabel, ACTIONS, type Settings } from './settings';
import { SettingsUI, type ChangeKind } from './settingsui';
import { setPlayerContrast } from './models';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- settings (remembered per browser, CS2 units: see settings.ts) ----
const settings = loadSettings();
// ?q=low|medium|high|ultra forces a preset (handy for comparisons); ?map=<id> picks a map
const params = new URLSearchParams(location.search);
const forced = params.get('q');
if (forced && ['low', 'medium', 'high', 'ultra'].includes(forced)) settings.quality = forced as Quality;
if (MAPS.some((m) => m.id === params.get('map'))) settings.map = params.get('map')!;
const mapDef = () => MAPS.find((m) => m.id === settings.map) ?? MAPS[0];

const radio = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? '';
const setRadio = (name: string, v: string) => document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((i) => (i.checked = i.value === v));

// knife finishes
$('knifeSkin').innerHTML = KNIFE_SKINS.map((k) => `<label><input type="radio" name="knifeSkin" value="${k.id}" /><i style="background:linear-gradient(135deg,${k.sw[0]} 0 55%,${k.sw[1]} 55%)"></i><span><b>${k.name}</b><small>${k.blurb}</small></span></label>`).join('');
// map cards: plan drawings made from each map's own layout data
$('maps').innerHTML = MAPS.map((m) => `<button class="mapc" role="radio" data-map="${m.id}" aria-checked="false"><canvas width="440" height="275" aria-hidden="true"></canvas><b>${m.name}<i>Selected</i></b><span>${m.blurb}</span></button>`).join('');
const mapCards = [...document.querySelectorAll<HTMLButtonElement>('.mapc')];
function paintCards() {
  for (const c of mapCards) {
    const def = MAPS.find((m) => m.id === c.dataset.map)!;
    c.setAttribute('aria-checked', String(def.id === settings.map));
    drawPlan(c.querySelector('canvas')!, def);
  }
  playBtn.textContent = `Play ${mapDef().name}`;
}

setRadio('difficulty', settings.difficulty);
setRadio('teamSize', String(settings.teamSize));
setRadio('knifeSkin', KNIFE_SKINS.some((k) => k.id === settings.knifeSkin) ? settings.knifeSkin : 'standard');

function readSettings() {
  settings.difficulty = (radio('difficulty') || settings.difficulty) as Settings['difficulty'];
  settings.teamSize = Number(radio('teamSize') || settings.teamSize);
  settings.knifeSkin = (radio('knifeSkin') || settings.knifeSkin) as KnifeSkin;
  saveSettings(settings);
}
document.querySelectorAll('#tab-play input, #tab-loadout input').forEach((i) => i.addEventListener('change', readSettings));

// tabs
const tabs = [...document.querySelectorAll<HTMLButtonElement>('.tab')];
function openTab(name: string) {
  for (const t of tabs) t.setAttribute('aria-selected', String(t.dataset.tab === name));
  document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.id === `tab-${name}`));
  if (name === 'play') paintCards();
}
for (const t of tabs) t.addEventListener('click', () => openTab(t.dataset.tab!));

// ---- world ----
const host = $('game');
const gfx = new Graphics(host);
const scene = gfx.scene;
gfx.opts = videoOpts();
gfx.configure(gfx.opts);
gfx.setQuality(settings.quality);
gfx.autoRes = settings.autoRes;
setPlayerContrast(settings.playerContrast);
const sfx = new Sfx();
sfx.setEq(settings.eq);
sfx.ambienceLevel = settings.ambience;
const input = new Input(host);
input.setBinds(settings.binds);
input.rawInput = settings.rawInput;
function videoOpts() {
  const s = settings;
  return { renderScale: s.renderScale, sharpen: s.sharpen, aa: s.aa, shadows: s.shadows, aniso: s.aniso, ao: s.ao, bloom: s.bloom, haze: s.haze, brightness: s.brightness };
}
let map: BuiltMap | null = null;
let builtId = '';
let fx: Effects | null = null;
let ambient: Ambient | null = null;
let hud: Hud | null = null;
let texSize = 0;
let loading: Promise<void> | null = null;
let surfaces: SurfaceSet | null = null;

const playBtn = $<HTMLButtonElement>('play');

// ---- loading screen: the plan of the map being loaded draws itself in with progress
const load = { on: true, def: mapDef(), target: 0, shown: 0, tipT: 0 };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
function setLoading(text: string | null, frac = 0, what = 'Loading map') {
  load.on = !!text;
  $('loading').classList.toggle('on', load.on);
  playBtn.disabled = !!text;
  if (!text) return;
  if (load.def !== mapDef()) { load.def = mapDef(); load.shown = 0; }
  load.target = frac;
  $('loadwhat').textContent = what;
  $('loadname').textContent = load.def.name;
  $('loadblurb').textContent = load.def.blurb;
  $('loadtext').textContent = text;
  $('loadfill').style.width = `${Math.round(frac * 100)}%`;
}
function tickLoading(dt: number) {
  if (!load.on) return;
  load.shown = calm ? load.target : load.shown + (load.target - load.shown) * Math.min(1, dt * 5);
  drawPlan($<HTMLCanvasElement>('loadplan'), load.def, load.shown);
  load.tipT -= dt;
  if (load.tipT <= 0) { $('loadtip').innerHTML = nextTip(); load.tipT = 6; }
}

function disposeMap(m: BuiltMap) {
  scene.remove(m.group);
  m.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    for (const mat of [mesh.material].flat()) {
      const t = (mat as THREE.MeshStandardMaterial).map;
      if (t instanceof THREE.CanvasTexture) t.dispose();
      mat.dispose();
    }
  });
}

/** Generate textures for the current preset (in workers), then build or update the map. */
function prepareWorld(): Promise<void> {
  const size = gfx.preset.tex;
  const def = mapDef();
  if (map && size === texSize && builtId === def.id) return Promise.resolve();
  const job = (async () => {
    setLoading('Painting the town', 0.02);
    const modelsReady = loadModels();
    if (!surfaces || size !== texSize) {
      surfaces = await loadSurfaces(size, gfx.preset.aniso, (d, t) => setLoading(`Painting the town: ${d} of ${t} surfaces`, 0.05 + 0.75 * (d / t)));
    }
    setLoading('Suiting up', 0.85);
    await modelsReady;
    await new Promise((r) => setTimeout(r, 30)); // let the bar paint before the build blocks
    if (!map || builtId !== mapDef().id) {
      setLoading('Building the streets', 0.92);
      await new Promise((r) => setTimeout(r, 30));
      if (map) disposeMap(map);
      ambient?.dispose();
      map = buildMap(mapDef(), surfaces, gfx.preset.extra);
      builtId = mapDef().id;
      scene.add(map.group);
      fx ??= new Effects(scene);
      ambient = new Ambient(scene, mapDef(), map.world, map.facades, fx.particles, sfx);
      hud = new Hud(map.world.boxes);
      gfx.setQuality(settings.quality); // refresh materials and anisotropy for the new meshes
    } else {
      applySurfaces(map, surfaces);
    }
    texSize = size;
    setLoading('Ready', 1);
    await new Promise((r) => setTimeout(r, calm ? 0 : 350));
    setLoading(null);
  })();
  job.catch((e) => {
    console.error(e);
    const why = e instanceof Error ? e.message : String(e);
    $('loadtext').textContent = `Could not load the game files (${why.slice(0, 120)}). Reload the page to try again.`;
  });
  loading = job.finally(() => { loading = null; });
  return loading;
}

function applyGraphics() {
  gfx.autoRes = settings.autoRes;
  gfx.opts = videoOpts();
  if (gfx.quality !== settings.quality) gfx.setQuality(settings.quality);
  gfx.configure(gfx.opts);
  gfx.scale = 1;
  gfx.resize();
  setPlayerContrast(settings.playerContrast);
  // texture detail needs the map rebuilt: never mid-match, it waits for the menu
  if (!match && !loading) prepareWorld();
}

// ---- settings screen
const settingsUI = new SettingsUI($('tab-settings'), settings, input, (kind: ChangeKind) => {
  saveSettings(settings);
  if (kind === 'video' || kind === 'quality') applyGraphics();
  if (kind === 'audio') { sfx.setVolume(settings.volume); sfx.setAmbience(settings.ambience); sfx.setEq(settings.eq); }
  if (kind === 'binds') { input.setBinds(settings.binds); input.rawInput = settings.rawInput; paintControls(); }
  match?.applySettings(settings);
});
void settingsUI;

/** The controls list shows the keys as they are bound now. */
function paintControls() {
  const k = (id: string) => (settings.binds[id as keyof Settings['binds']] ?? []).map(keyLabel).join(' / ') || 'Unbound';
  const rows: [string, string][] = [
    [`${k('forward')} ${k('left')} ${k('back')} ${k('right')}`, 'Move'],
    ['Mouse', 'Aim'],
    ...ACTIONS.filter((a) => !['forward', 'back', 'left', 'right'].includes(a.id)).map((a) => [k(a.id), a.name] as [string, string]),
    ['Esc', 'Pause, settings'],
  ];
  $('keylist').innerHTML = rows.map(([key, what]) => `<kbd>${key}</kbd><span>${what}</span>`).join('');
}
paintControls();

for (const c of mapCards) c.addEventListener('click', async () => {
  if (settings.map === c.dataset.map) return;
  settings.map = c.dataset.map!;
  saveSettings(settings);
  paintCards();
  if (loading) await loading;
  prepareWorld();
});
paintCards();
prepareWorld();

let match: Match | null = null;
let paused = false;

// slow fly-by camera behind the menu
const menuCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 500);
let menuT = 0;
/** Camera moves for the menu: from as far back along each lane as still sees the site it leads to. */
let shotCache: { id: string; shots: [[number, number], [number, number]][] } | null = null;
function menuShots(def: MapDef): [[number, number], [number, number]][] {
  if (shotCache?.id === def.id + builtId) return shotCache.shots;
  const shots: [[number, number], [number, number]][] = [];
  const eye = new THREE.Vector3(), tgt = new THREE.Vector3();
  for (const l of def.lanes) {
    if (!map) break;
    const to = l[l.length - 1];
    tgt.set(to[0], 3.4, to[1]);
    // farthest open spot with a clear view of the site, preferring wide streets over alleys
    let best: [number, number] | null = null, bestScore = -1;
    const side = new THREE.Vector3();
    const room = (x: number, z: number, sx: number, sz: number) => {
      let r = 0;
      while (r < 8 && map!.world.clear(eye.set(x, 2.4, z), side.set(x + sx * (r + 1), 2.4, z + sz * (r + 1)))) r++;
      return r;
    };
    const roomy = (x: number, z: number) => {
      for (let a = 0; a < 8; a++) {
        const ang = a * Math.PI / 4;
        if (!map!.world.clear(eye.set(x, 2.4, z), side.set(x + Math.cos(ang) * 2.5, 2.4, z + Math.sin(ang) * 2.5))) return false;
      }
      return true;
    };
    for (let i = l.length - 2; i >= 0; i--) {
      const [ax, az] = l[i], [bx, bz] = l[i + 1];
      for (let t = 1; t >= 0; t -= 0.2) {
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const d = Math.hypot(x - to[0], z - to[1]);
        if (d < 9) continue;
        if (!map.world.clear(eye.set(x, 2.4, z), tgt)) continue;
        const nx = -(to[1] - z) / d, nz = (to[0] - x) / d;
        const rl = room(x, z, nx, nz), rr = room(x, z, -nx, -nz);
        // keep two units off any wall so the near plane never cuts a facade
        const score = Math.min(d, 30) + 2 * (rl + rr) + (Math.min(rl, rr) >= 2 && roomy(x, z) ? 100 : 0);
        if (score > bestScore) { bestScore = score; best = [x, z]; }
      }
    }
    if (best) shots.push([best, to]);
  }
  if (!shots.length) for (const s of def.sites) shots.push([[s.x - 14, s.z], [s.x, s.z]]);
  shotCache = { id: def.id + builtId, shots };
  return shots;
}

function show(id: string, on: boolean) { $(id).classList.toggle('on', on); }

async function startMatch() {
  readSettings();
  if (loading) await loading;
  await prepareWorld();
  if (!map || !fx || !hud) return;
  sfx.unlock();
  sfx.setVolume(settings.volume);
  sfx.setEq(settings.eq);
  sfx.setAmbience(settings.ambience);
  match?.dispose();
  const h = hud;
  match = new Match(scene, map, h, fx, sfx, settings, innerWidth / innerHeight);
  match.ambient = ambient;
  ambient?.reset();
  sfx.startAmbience();
  const p = match.player;
  p.vmScene.environment = scene.environment;
  p.vmScene.environmentIntensity = scene.environmentIntensity;
  p.vmSun.position.copy(SUN_DIR);
  gfx.warmup(p.camera, p.vmScene);
  match.onOver = (won) => {
    input.unlock();
    $('overTitle').textContent = won ? 'Victory' : 'Defeat';
    $('overScore').innerHTML = `<span class="a">${match!.score.attack}</span> to <span class="d">${match!.score.defend}</span>`;
    $('overMap').textContent = `Breach against Hold on ${mapDef().name}. First to ${WIN_ROUNDS} rounds.`;
    show('over', true);
    h.show(false);
  };
  show('menu', false);
  show('over', false);
  show('pause', false);
  h.show(true);
  paused = false;
  if (!(await input.lock())) {
    $('hint').textContent = 'Your browser blocked mouse capture. Click the game to try again.';
    pause();
  }
}

function pause() {
  if (!match || match.state === 'over') return;
  paused = true;
  show('pause', true);
}

async function resume() {
  if (await input.lock()) {
    paused = false;
    show('pause', false);
  } else {
    $('pauseHint').textContent = 'The browser needs a second before it gives the mouse back. Try Resume again.';
  }
}

function toMenu() {
  input.unlock();
  sfx.stopAmbience();
  match?.dispose();
  match = null;
  paused = false;
  hud?.show(false);
  show('pause', false);
  show('over', false);
  $('menu').classList.remove('ingame');
  show('menu', true);
  applyGraphics(); // texture detail picked mid-match applies now
}

$('play').addEventListener('click', startMatch);
$('again').addEventListener('click', startMatch);
$('resume').addEventListener('click', resume);
$('quit').addEventListener('click', toMenu);
// settings from the pause menu: the same screen, over the paused game
function openGameSettings() {
  show('pause', false);
  $('menu').classList.add('ingame');
  openTab('settings');
  show('menu', true);
}
function closeGameSettings() {
  $('menu').classList.remove('ingame');
  show('menu', false);
  if (match) show('pause', true);
}
$('psettings').addEventListener('click', openGameSettings);
$('backgame').addEventListener('click', closeGameSettings);
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && $('menu').classList.contains('ingame') && !input.capture) closeGameSettings();
});
$('toMenu').addEventListener('click', toMenu);
host.addEventListener('click', () => { if (match && paused) resume(); });
input.onLockChange = (locked) => {
  if (!locked && match && !paused && match.state !== 'over') pause();
};

addEventListener('resize', () => {
  gfx.resize();
  match?.player.setAspect(innerWidth / innerHeight);
  menuCam.aspect = innerWidth / innerHeight;
  menuCam.updateProjectionMatrix();
});

// ---- main loop ----
const clock = new THREE.Clock();
let capAcc = 0;
function frame() {
  requestAnimationFrame(frame);
  // frame rate limit (fps_max): skip animation frames until enough time has passed
  capAcc += clock.getDelta();
  if (settings.fpsMax > 0 && capAcc < 1 / settings.fpsMax - 0.0015) return;
  const raw = capAcc;
  capAcc = 0;
  const dt = Math.min(0.05, raw);
  tickLoading(dt);
  map?.tick(dt);
  if (match) {
    if (host.style.opacity !== '1') host.style.opacity = '1';
    if (!paused) {
      match.update(dt, input);
      ambient?.update(dt, match.player.camera, match.agents, true);
      fx?.update(dt, match.player.camera.position);
      gfx.adapt(raw);
    }
    hud?.frame(dt);
    const p = match.player;
    gfx.render(p.camera, p.alive ? { scene: p.vmScene, camera: p.vmCamera } : undefined);
  } else {
    // slow street-level dollies along the attack lanes into each site, like a match intro
    menuT += dt;
    const shots = menuShots(mapDef());
    const SHOT = 14;
    const i = Math.floor(menuT / SHOT) % shots.length, k = (menuT % SHOT) / SHOT;
    const [from, to] = shots[i];
    const e = k * k * (3 - 2 * k) * 0.35 + k * 0.65;
    // short push-in (at most 3 units) so the camera never drifts into crates or awnings
    const dl = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1, push = Math.min(3, dl * 0.2) * e / dl;
    menuCam.position.set(from[0] + (to[0] - from[0]) * push, 2.3 + e * 0.25, from[1] + (to[1] - from[1]) * push);
    menuCam.lookAt(to[0], 1.6, to[1]);
    menuCam.updateMatrixWorld();
    // fade through black between shots
    const fade = Math.min(1, Math.min(k, 1 - k) * SHOT / 0.6);
    host.style.opacity = calm ? '1' : fade.toFixed(3);
    ambient?.update(dt, menuCam, [], false);
    fx?.update(dt, menuCam.position);
    gfx.render(menuCam);
  }
  input.endFrame();
}
frame();

// handle for automated smoke tests and debugging in the console
(window as unknown as Record<string, unknown>).__bp = { setPlayerContrast, get shots() { return menuShots(mapDef()); }, set menuT(v: number) { menuT = v; }, get match() { return match; }, get ambient() { return ambient; }, input, get paused() { return paused; }, gfx, get fx() { return fx; }, THREE, previewLoading: (f: number, text = 'Painting the town: 9 of 14 surfaces') => setLoading(text, f) };
