import * as THREE from 'three';
import { Sfx } from './audio';
import { Effects } from './effects';
import { Hud } from './hud';
import { Input } from './input';
import { buildMap } from './map';
import { Match, Settings, WIN_ROUNDS } from './match';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- settings (remembered per browser) ----
const KEY = 'breachpoint.settings.v1';
const defaults: Settings = { difficulty: 'normal', teamSize: 5, sensitivity: 1, quality: 'high', volume: 0.6 };
function loadSettings(): Settings {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { ...defaults }; }
}
function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage may be blocked */ }
}
const settings = loadSettings();
const fields = ['difficulty', 'teamSize', 'quality', 'sensitivity', 'volume'] as const;
for (const f of fields) ($(f) as HTMLInputElement).value = String(settings[f]);
function readSettings() {
  settings.difficulty = ($('difficulty') as HTMLSelectElement).value as Settings['difficulty'];
  settings.teamSize = Number(($('teamSize') as HTMLSelectElement).value);
  settings.quality = ($('quality') as HTMLSelectElement).value as Settings['quality'];
  settings.sensitivity = Number(($('sensitivity') as HTMLInputElement).value);
  settings.volume = Number(($('volume') as HTMLInputElement).value);
  saveSettings(settings);
}
for (const f of fields) $(f).addEventListener('change', readSettings);

// ---- renderer and scene ----
const host = $('game');
let renderer: THREE.WebGLRenderer;
let rendererQuality = '';
function makeRenderer() {
  if (rendererQuality === settings.quality) return;
  if (renderer) { renderer.dispose(); renderer.domElement.remove(); }
  const high = settings.quality === 'high';
  renderer = new THREE.WebGLRenderer({ antialias: high, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, high ? 1.5 : 1));
  renderer.setSize(innerWidth, innerHeight);
  renderer.autoClear = false;
  renderer.shadowMap.enabled = high;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);
  rendererQuality = settings.quality;
  sun.castShadow = high;
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | undefined;
    if (m) m.needsUpdate = true;
  });
}

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc3e0);
scene.fog = new THREE.Fog(0x9fc3e0, 70, 160);
scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b5a45, 1.7));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
sun.position.set(30, 55, 18);
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 40, bottom: -40, near: 10, far: 140 });
sun.shadow.bias = -0.0008;
scene.add(sun);

const map = buildMap(true);
scene.add(map.group);
const fx = new Effects(scene);
const hud = new Hud(map.world.boxes);
const sfx = new Sfx();
const input = new Input(host);
makeRenderer();

let match: Match | null = null;
let paused = false;

// a slow menu fly-by camera behind the menu
const menuCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 300);
let menuT = 0;

function show(id: string, on: boolean) { $(id).classList.toggle('on', on); }

async function startMatch() {
  readSettings();
  makeRenderer();
  sfx.unlock();
  sfx.setVolume(settings.volume);
  match?.dispose();
  match = new Match(scene, map, hud, fx, sfx, { ...settings }, innerWidth / innerHeight);
  match.onOver = (won) => {
    input.unlock();
    $('overTitle').textContent = won ? 'Victory' : 'Defeat';
    $('overScore').textContent = `Breach ${match!.score.attack} – ${match!.score.defend} Hold · first to ${WIN_ROUNDS}`;
    show('over', true);
    hud.show(false);
  };
  show('menu', false);
  show('over', false);
  show('pause', false);
  hud.show(true);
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
  hud.show(false);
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
  renderer.setSize(innerWidth, innerHeight);
  match?.player.setAspect(innerWidth / innerHeight);
  menuCam.aspect = innerWidth / innerHeight;
  menuCam.updateProjectionMatrix();
});

// ---- main loop ----
const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, clock.getDelta());
  renderer.clear();
  if (match) {
    if (!paused) {
      match.update(dt, input);
      fx.update(dt);
    }
    hud.frame(dt);
    renderer.render(scene, match.player.camera);
    if (match.player.alive) {
      renderer.clearDepth();
      renderer.render(match.player.vmScene, match.player.vmCamera);
    }
  } else {
    menuT += dt * 0.05;
    menuCam.position.set(Math.cos(menuT) * 30, 16, Math.sin(menuT) * 22);
    menuCam.lookAt(0, 0, 0);
    renderer.render(scene, menuCam);
  }
  input.endFrame();
}
frame();

// handle for automated smoke tests and debugging in the console
(window as unknown as Record<string, unknown>).__bp = { get match() { return match; }, input, get paused() { return paused; } };
