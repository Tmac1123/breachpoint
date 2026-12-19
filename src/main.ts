import * as THREE from 'three';
import { KNIFE_SKINS, type KnifeSkin } from './skins';
import { Sfx } from './audio';
import { Effects } from './effects';
import { Graphics, Quality, SUN_DIR } from './graphics';
import { Hud } from './hud';
import { Input } from './input';
import { applySurfaces, buildMap, BuiltMap } from './map';
import { loadSurfaces } from './textures';
import { loadModels } from './assets';
import { Match, Settings, WIN_ROUNDS } from './match';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- settings (remembered per browser) ----
const KEY = 'breachpoint.settings.v1';
const defaults: Settings = { difficulty: 'normal', teamSize: 5, sensitivity: 1, quality: 'high', autoRes: true, volume: 0.6, knifeSkin: 'standard' };
function loadSettings(): Settings {
  try {
    const s = { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') } as Settings;
    if (!['low', 'medium', 'high', 'ultra'].includes(s.quality)) s.quality = 'high';
    return s;
  } catch { return { ...defaults }; }
}
function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage may be blocked */ }
}
const settings = loadSettings();
// ?q=low|medium|high|ultra forces a preset (handy for comparisons)
const forced = new URLSearchParams(location.search).get('q');
if (forced && ['low', 'medium', 'high', 'ultra'].includes(forced)) settings.quality = forced as Quality;

$<HTMLSelectElement>('difficulty').value = settings.difficulty;
$<HTMLSelectElement>('teamSize').value = String(settings.teamSize);
$<HTMLSelectElement>('quality').value = settings.quality;
$<HTMLSelectElement>('autoRes').value = settings.autoRes ? '1' : '0';
$<HTMLInputElement>('sensitivity').value = String(settings.sensitivity);
$<HTMLInputElement>('volume').value = String(settings.volume);
$('knifeSkin').innerHTML = KNIFE_SKINS.map((k) => `<option value="${k.id}">${k.name}</option>`).join('');
$<HTMLSelectElement>('knifeSkin').value = KNIFE_SKINS.some((k) => k.id === settings.knifeSkin) ? settings.knifeSkin : 'standard';

function readSettings() {
  settings.difficulty = $<HTMLSelectElement>('difficulty').value as Settings['difficulty'];
  settings.teamSize = Number($<HTMLSelectElement>('teamSize').value);
  settings.quality = $<HTMLSelectElement>('quality').value as Quality;
  settings.autoRes = $<HTMLSelectElement>('autoRes').value === '1';
  settings.sensitivity = Number($<HTMLInputElement>('sensitivity').value);
  settings.volume = Number($<HTMLInputElement>('volume').value);
  settings.knifeSkin = $<HTMLSelectElement>('knifeSkin').value as KnifeSkin;
  saveSettings(settings);
  applyGraphics();
}
for (const f of ['difficulty', 'teamSize', 'quality', 'autoRes', 'sensitivity', 'volume', 'knifeSkin']) $(f).addEventListener('change', readSettings);

// ---- world ----
const host = $('game');
const gfx = new Graphics(host);
const scene = gfx.scene;
gfx.setQuality(settings.quality);
gfx.autoRes = settings.autoRes;
const sfx = new Sfx();
const input = new Input(host);
let map: BuiltMap | null = null;
let fx: Effects | null = null;
let hud: Hud | null = null;
let texSize = 0;
let loading: Promise<void> | null = null;

const playBtn = $<HTMLButtonElement>('play');
function setLoading(text: string | null, frac = 0) {
  $('loadbar').style.display = text ? 'block' : 'none';
  $('loadtext').textContent = text ?? '';
  $('loadfill').style.width = `${Math.round(frac * 100)}%`;
  playBtn.disabled = !!text;
}

/** Generate textures for the current preset (in workers), then build or update the map. */
function prepareWorld(): Promise<void> {
  const size = gfx.preset.tex;
  if (map && size === texSize) return Promise.resolve();
  const job = (async () => {
    setLoading('Painting the town…', 0);
    const modelsReady = loadModels();
    const S = await loadSurfaces(size, gfx.preset.aniso, (d, t) => setLoading(`Painting the town… ${d}/${t}`, d / t));
    setLoading('Suiting up…', 1);
    await modelsReady;
    texSize = size;
    if (!map) {
      map = buildMap(S, gfx.preset.extra);
      scene.add(map.group);
      fx = new Effects(scene);
      hud = new Hud(map.world.boxes);
      gfx.setQuality(settings.quality); // refresh materials and anisotropy for the new meshes
    } else {
      applySurfaces(map, S);
    }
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
  if (gfx.quality !== settings.quality) {
    gfx.setQuality(settings.quality);
    if (!loading) prepareWorld();
  }
  gfx.autoRes = settings.autoRes;
  if (!settings.autoRes && gfx.scale !== 1) { gfx.scale = 1; gfx.resize(); }
}
prepareWorld();

let match: Match | null = null;
let paused = false;

// slow fly-by camera behind the menu
const menuCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 500);
let menuT = 0.6;

function show(id: string, on: boolean) { $(id).classList.toggle('on', on); }

async function startMatch() {
  readSettings();
  if (loading) await loading;
  await prepareWorld();
  if (!map || !fx || !hud) return;
  sfx.unlock();
  sfx.setVolume(settings.volume);
  match?.dispose();
  const h = hud;
  match = new Match(scene, map, h, fx, sfx, { ...settings }, innerWidth / innerHeight);
  const p = match.player;
  p.vmScene.environment = scene.environment;
  p.vmScene.environmentIntensity = scene.environmentIntensity;
  p.vmSun.position.copy(SUN_DIR);
  gfx.warmup(p.camera, p.vmScene);
  match.onOver = (won) => {
    input.unlock();
    $('overTitle').textContent = won ? 'Victory' : 'Defeat';
    $('overScore').textContent = `Breach ${match!.score.attack} – ${match!.score.defend} Hold · first to ${WIN_ROUNDS}`;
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
  match?.dispose();
  match = null;
  paused = false;
  hud?.show(false);
  show('pause', false);
  show('over', false);
  show('menu', true);
}

$('play').addEventListener('click', startMatch);
$('again').addEventListener('click', startMatch);
$('resume').addEventListener('click', resume);
$('quit').addEventListener('click', toMenu);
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
function frame() {
  requestAnimationFrame(frame);
  const raw = clock.getDelta();
  const dt = Math.min(0.05, raw);
  if (match) {
    if (!paused) {
      match.update(dt, input);
      fx?.update(dt);
      gfx.adapt(raw);
    }
    hud?.frame(dt);
    const p = match.player;
    gfx.render(p.camera, p.alive ? { scene: p.vmScene, camera: p.vmCamera } : undefined);
  } else {
    menuT += dt * 0.04;
    menuCam.position.set(Math.cos(menuT) * 26, 9 + Math.sin(menuT * 0.7) * 2, Math.sin(menuT) * 18);
    menuCam.lookAt(0, 1.5, 0);
    gfx.render(menuCam);
  }
  input.endFrame();
}
frame();

// handle for automated smoke tests and debugging in the console
(window as unknown as Record<string, unknown>).__bp = { get match() { return match; }, input, get paused() { return paused; }, gfx, fx, THREE };
