import * as THREE from 'three';
import { HOLD } from './viewarms';
import type { MapDef } from './maps/types';
import { KNIFE_SKINS, type KnifeSkin } from './skins';
import { Sfx } from './audio';
import { Ambient } from './ambient';
import { Effects } from './effects';
import { Graphics, LOOK, Quality } from './graphics';
import { Hud } from './hud';
import { Input } from './input';
import { applySurfaces, buildMap, BuiltMap, floorAt, MAPS } from './map';
import { drawPlan, nextTip } from './ui';
import { loadSurfaces, type SurfaceSet } from './textures';
import { gunsReady, loadModels } from './assets';
import { ITEM } from './economy';
import { DEFAULT_LOADOUT, GROUPS, optionsFor, setSlot, type SlotGroup } from './loadout';
import { itemThumbs } from './thumbs';
import { Match, type HalfCarry } from './match';
import { loadSettings, saveSettings, keyLabel, setPointer, ACTIONS, type Settings } from './settings';
import { SettingsUI, type ChangeKind } from './settingsui';
import { setPlayerContrast } from './models';
import { awardMatch, checkAchievements, FIN, FINISHES, makeSkin, levelOf, loadProfile, RARITY, rarityOf, XP_PER_LEVEL, type Item, type MatchResult } from './profile';
import { InventoryUI, fullName, inspectLabel, wearLine } from './inventoryui';
import { paintBadge, paintProfile } from './profileui';
import { LADDER, MODES, modeInfo } from './modes';
import { AGENTS } from './agents';
import { drawAgent, drawItem } from './preview';
import { stickerCanvas } from './skinart';
import type { GunId } from './weapons';
import type { ModeId } from './settings';
import { Lobby, inviteCode } from './lobby';
import type { MpSetup } from './mp';
import { Tour } from './tour';
import { Coach } from './coach';
import { holdToSkip, skipLabel } from './skip';
import { canRemember, loadProgress, saveProgress } from './tutorial';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---- settings (remembered per browser, CS2 units: see settings.ts) ----
const settings = loadSettings();
// ?q=low|medium|high|ultra forces a preset (handy for comparisons); ?map=<id> picks a map
const params = new URLSearchParams(location.search);
const forced = params.get('q');
if (forced && ['low', 'medium', 'high', 'ultra'].includes(forced)) settings.quality = forced as Quality;
if (MODES.some((m) => m.id === params.get('mode'))) settings.mode = params.get('mode') as ModeId;
if (MAPS.some((m) => m.id === params.get('map'))) settings.map = params.get('map')!;
const mapDef = () => MAPS.find((m) => m.id === settings.map) ?? MAPS[0];

const radio = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? '';
const setRadio = (name: string, v: string) => document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`).forEach((i) => (i.checked = i.value === v));

// knife finishes
$('knifeSkin').innerHTML = KNIFE_SKINS.map((k) => `<label><input type="radio" name="knifeSkin" value="${k.id}" /><i style="background:linear-gradient(135deg,${k.sw[0]} 0 55%,${k.sw[1]} 55%)"></i><span><b>${k.name}</b><small>${k.blurb}</small></span></label>`).join('');
// ---- profile: level, points, inventory (kept in this browser)
const profile = loadProfile();
const paintTop = () => paintBadge($('badge'), profile);
paintTop();

// mode cards
$('modes').innerHTML = MODES.map((m) => `<button class="modec" role="radio" data-mode="${m.id}" aria-checked="false" title="${m.blurb}"><b>${m.name}</b><span>${m.blurb}</span></button>`).join('');
const modeCards = [...document.querySelectorAll<HTMLButtonElement>('.modec')];
/** Which maps a mode can use: Wingman only on Wingman maps, Classic only on full maps. */
const mapsFor = (mode: ModeId) => MAPS.filter((m) => (mode === 'wingman' ? m.wingman : mode === 'classic' ? !m.wingman : true));

// map cards: plan drawings made from each map's own layout data
$('maps').innerHTML = MAPS.map((m) => `<button class="mapc" role="radio" data-map="${m.id}" aria-checked="false"><canvas width="440" height="275" aria-hidden="true"></canvas><b>${m.name}<i>Selected</i></b><span>${m.blurb}</span></button>`).join('');
const mapCards = [...document.querySelectorAll<HTMLButtonElement>('.mapc')];
function paintCards() {
  const ok = mapsFor(settings.mode);
  if (!ok.some((m) => m.id === settings.map)) { settings.map = ok[0].id; saveSettings(settings); if (!loading) prepareWorld(); }
  for (const c of modeCards) c.setAttribute('aria-checked', String(c.dataset.mode === settings.mode));
  for (const c of mapCards) {
    const def = MAPS.find((m) => m.id === c.dataset.map)!;
    c.hidden = !ok.includes(def);
    c.setAttribute('aria-checked', String(def.id === settings.map));
    drawPlan(c.querySelector('canvas')!, def);
  }
  $('fsTeam').hidden = !!modeInfo(settings.mode).team;
  $('fsSide').hidden = settings.mode === 'practice';
  playBtn.textContent = `Play ${modeInfo(settings.mode).name} on ${mapDef().name}`;
}
for (const c of modeCards) c.addEventListener('click', () => {
  settings.mode = c.dataset.mode as ModeId;
  saveSettings(settings);
  paintCards();
});

setRadio('difficulty', settings.difficulty);
setRadio('teamSize', String(settings.teamSize));
setRadio('side', settings.side);
setRadio('killcam', settings.killcam ? '1' : '0');
setRadio('botChat', settings.botChat ? '1' : '0');
setRadio('knifeType', settings.knifeType);
setRadio('knifeSkin', KNIFE_SKINS.some((k) => k.id === settings.knifeSkin) ? settings.knifeSkin : 'standard');

function readSettings() {
  settings.difficulty = (radio('difficulty') || settings.difficulty) as Settings['difficulty'];
  settings.teamSize = Number(radio('teamSize') || settings.teamSize);
  settings.side = (radio('side') || settings.side) as Settings['side'];
  if (radio('killcam')) settings.killcam = radio('killcam') === '1';
  if (radio('botChat')) settings.botChat = radio('botChat') === '1';
  settings.knifeType = (radio('knifeType') || settings.knifeType) as Settings['knifeType'];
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
  if (name === 'inventory') inventory.render();
  if (name === 'profile') paintProfile($('tab-profile'), profile);
  if (name === 'loadout') paintLoadout();
}
for (const t of tabs) t.addEventListener('click', () => openTab(t.dataset.tab!));

// ---- world ----
const host = $('game');
const gfx = new Graphics(host, settings.lowLatency, settings.aa);
const scene = gfx.scene;
gfx.opts = videoOpts();
gfx.configure(gfx.opts);
gfx.setQuality(settings.quality);
gfx.autoRes = settings.autoRes;
// playing without the graphics card is the one slowdown no setting can fix: say so, and how to turn it on
$('gpuwarn').hidden = !gfx.software;
gfx.onContext = (lost) => { $('gpulost').classList.toggle('on', lost); };
setPlayerContrast(settings.playerContrast);
const sfx = new Sfx();
sfx.preload();
sfx.setEq(settings.eq);
sfx.ambienceLevel = settings.ambience;
const input = new Input(host);
const inventory = new InventoryUI($('tab-inventory'), profile, sfx, () => paintTop());

/** Loadout: the guns each side's buy menu offers. */
const ld = { side: 'attack' as 'attack' | 'defend', open: null as { g: SlotGroup; i: number } | null };
function paintGuns() {
  const pics = itemThumbs(), lo = settings.loadout[ld.side];
  const names: Record<SlotGroup, string> = { pistols: 'Pistols', mid: 'Mid-tier', rifles: 'Rifles' };
  const btn = (id: GunId, attrs: string, on: boolean, note: string) => `<button class="gunb" ${attrs} aria-pressed="${on}"><img src="${pics[id] ?? ''}" alt="">${ITEM[id].name}${note ? `<small>${note}</small>` : ''}<span>${note && attrs.includes('data-slot') ? 'Free' : '$' + ITEM[id].price}</span></button>`
    .replace(/(alt="">)(.*?)(<span>)/, '$1<div>$2</div>$3');
  $('ldcols').innerHTML = GROUPS.map((g) => `<div><h3>${names[g]}</h3>${lo[g].map((id, i) => btn(id, `data-slot="${g}:${i}"`, ld.open?.g === g && ld.open.i === i, g === 'pistols' && i === 0 ? 'You start with this' : '')).join('')}</div>`).join('');
  const o = ld.open, box = $('ldpick');
  box.hidden = !o;
  if (o) {
    const opts = optionsFor(ld.side, o.g, o.i);
    box.innerHTML = `<p>${o.g === 'pistols' && o.i === 0 ? 'Starting pistol' : `${names[o.g]}, slot ${o.i + 1}`}</p><div class="opts">${opts.map((id) => btn(id, `data-gun="${id}"`, lo[o.g][o.i] === id, ITEM[id].desc)).join('')}</div>`;
  }
}
$('tab-loadout').addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('.gunb,#ldReset');
  if (!b) return;
  if (b.id === 'ldReset') { settings.loadout[ld.side] = structuredClone(DEFAULT_LOADOUT[ld.side]); ld.open = null; }
  else if (b.dataset.slot) {
    const [g, i] = b.dataset.slot.split(':');
    ld.open = ld.open?.g === g && ld.open.i === +i ? null : { g: g as SlotGroup, i: +i };
  } else if (ld.open) { setSlot(settings.loadout, ld.side, ld.open.g, ld.open.i, b.dataset.gun as GunId); ld.open = null; }
  saveSettings(settings);
  paintGuns();
});
for (const r of document.querySelectorAll<HTMLInputElement>('input[name=ldSide]')) r.addEventListener('change', () => { ld.side = r.value as 'attack' | 'defend'; ld.open = null; paintGuns(); });

/** Loadout: guns, agent picker per side, and what's equipped. */
function paintLoadout() {
  gunsReady().then(paintGuns);
  const sideRow = (team: 'attack' | 'defend') => `<div class="agrow"><p class="lbl">${team === 'attack' ? 'Breach' : 'Hold'}</p><div class="agcards">${AGENTS.filter((a) => a.team === team).map((a) => {
    const on = (team === 'attack' ? settings.agentA : settings.agentD) === a.id;
    return `<button class="agc" data-agent="${a.id}" data-team="${team}" aria-pressed="${on}" style="--band:#${a.band.toString(16).padStart(6, '0')}"><canvas width="200" height="260"></canvas><b>${a.name}</b><small>${a.blurb}</small></button>`;
  }).join('')}</div></div>`;
  $('agents').innerHTML = sideRow('attack') + sideRow('defend');
  const cards = [...document.querySelectorAll<HTMLButtonElement>('.agc')];
  for (const c of cards) c.addEventListener('click', () => {
    if (c.dataset.team === 'attack') settings.agentA = c.dataset.agent!; else settings.agentD = c.dataset.agent!;
    saveSettings(settings);
    for (const o of cards) if (o.dataset.team === c.dataset.team) o.setAttribute('aria-pressed', String(o === c));
  });
  loadModels().then(() => { let i = 0; const next = () => { const c = cards[i++]; if (!c) return; drawAgent(c.querySelector('canvas')!, c.dataset.agent!, c.dataset.team as 'attack' | 'defend'); requestAnimationFrame(next); }; next(); });
  const eq = Object.entries(profile.equipped).map(([, uid]) => profile.items.find((i) => i.uid === uid)).filter((i): i is Item => !!i);
  $('eqlist').innerHTML = eq.length ? eq.map((it) => `<div style="--rc:${RARITY[rarityOf(it)].color}"><b>${fullName(it)}</b><small>${wearLine(it)}</small></div>`).join('') : '<p class="empty">Nothing equipped yet: stock finishes on everything.</p>';
}

/** Equipped inventory items, by gun or 'knife'. */
function equippedItems() {
  const out: Partial<Record<GunId | 'knife', Item>> = {};
  for (const [g, uid] of Object.entries(profile.equipped)) {
    const it = profile.items.find((i) => i.uid === uid);
    if (it && FIN[it.def]) out[g as GunId] = it;
  }
  return out;
}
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
      gfx.fitSun(mapDef().bounds, map.world.bottom);
      gfx.applyLook({ ...LOOK, ...mapDef().look });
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
}, (head) => { sfx.unlock(); sfx.kill(head, 0, settings.killSound); });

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
  const shots: [[number, number], [number, number]][] = [], spare: typeof shots = [];
  const eye = new THREE.Vector3(), tgt = new THREE.Vector3();
  for (const l of def.lanes) {
    if (!map) break;
    const to = l[l.length - 1];
    tgt.set(to[0], floorAt(to[0], to[1]) + 3.4, to[1]);
    // farthest open spot with a clear view of the site, preferring wide streets over alleys
    let best: [number, number] | null = null, bestScore = -1;
    const side = new THREE.Vector3();
    const room = (x: number, z: number, sx: number, sz: number) => {
      let r = 0;
      while (r < 8 && map!.world.clear(eye.set(x, floorAt(x, z) + 2.4, z), side.set(x + sx * (r + 1), floorAt(x, z) + 2.4, z + sz * (r + 1)))) r++;
      return r;
    };
    const roomy = (x: number, z: number) => {
      for (let a = 0; a < 8; a++) {
        const ang = a * Math.PI / 4;
        if (!map!.world.clear(eye.set(x, floorAt(x, z) + 2.4, z), side.set(x + Math.cos(ang) * 2.5, floorAt(x, z) + 2.4, z + Math.sin(ang) * 2.5))) return false;
      }
      return true;
    };
    const openView = (x: number, z: number, fx: number, fz: number) => {
      for (let a = -0.7; a <= 0.71; a += 0.175) {
        const c = Math.cos(a), s = Math.sin(a), dx = fx * c - fz * s, dz = fx * s + fz * c;
        for (const [y, r] of [[2.4, 8], [1.0, 5]]) if (!map!.world.clear(eye.set(x, y, z), side.set(x + dx * r, y, z + dz * r))) return false;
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
        // keep two units off any wall so the near plane never cuts a facade, and keep the
        // picture itself free: nothing in the cone the camera looks down for the first 8 units
        const score = Math.min(d, 30) + 2 * (rl + rr) + (Math.min(rl, rr) >= 2 && roomy(x, z) ? 100 : 0) + (openView(x, z, (to[0] - x) / d, (to[1] - z) / d) ? 200 : 0);
        if (score > bestScore) { bestScore = score; best = [x, z]; }
      }
    }
    // a lane with no clean picture anywhere along it (a narrow alley) is left out of the intro
    if (best && bestScore >= 200) shots.push([best, to]);
    else if (best) spare.push([best, to]);
  }
  if (shots.length < 2) shots.push(...spare.slice(0, 2 - shots.length));
  if (!shots.length) for (const s of def.sites) shots.push([[s.x - 14, s.z], [s.x, s.z]]);
  shotCache = { id: def.id + builtId, shots };
  return shots;
}

/** Full screen, and with it the keys browsers otherwise keep for themselves (Ctrl+W closes a tab). */
function goFull() {
  if (!settings.fullscreen || document.fullscreenElement || !document.fullscreenEnabled) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => {
    const kb = (navigator as unknown as { keyboard?: { lock?: (k: string[]) => Promise<void> } }).keyboard;
    kb?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'KeyG', 'KeyE', 'KeyQ', 'KeyN', 'KeyT', 'Tab', 'Space', 'ControlLeft', 'ShiftLeft']).catch(() => {});
  }).catch(() => { /* not allowed here (an embedded page): windowed is fine */ });
}

function show(id: string, on: boolean) { $(id).classList.toggle('on', on); }

/** The multiplayer setup of the match being played (null offline). */
let mpNow: MpSetup | null = null;

/** Dress and connect a match that was just made (a new one, or the second half of one). */
function setUp(m: Match) {
  match = m;
  lobby.sync = m.net;
  m.ambient = ambient;
  ambient?.reset();
  sfx.startAmbience();
  const p = m.player;
  const eqd = equippedItems();
  p.setSkins(eqd, settings.knifeSkin);
  for (const [g, it] of Object.entries(eqd)) m.skinLabels[g] = inspectLabel(it!);
  p.vmScene.environment = gfx.vmEnv;
  p.vmScene.environmentIntensity = scene.environmentIntensity;
  gfx.onEnv = (t) => { if (match) match.player.vmScene.environment = t; };
  // everything this side can buy, ready to hold; anything picked up from the other side is set up on the spot
  const lo = settings.loadout[p.team];
  p.readyGuns(m.mode.id === 'armsrace' ? LADDER.filter((g) => g !== 'knife') : [...new Set([p.sidearm, ...lo.pistols, ...lo.mid, ...lo.rifles])]);
  gfx.warmup(p.camera, p.vmScene, p.vmCamera);
  m.onHalf = (carry) => {
    // half time: same people, other sides
    if (m.net) { changeSides(m, lobby.nextHalf(m.net, carry), carry); return; }
    const side = p.team === 'attack' ? 'defend' : 'attack';
    m.dispose();
    setUp(new Match(scene, map!, hud!, fx!, sfx, { ...settings, side }, innerWidth / innerHeight, undefined, carry));
    match!.settings = settings;
  };
  m.onOver = (won) => {
    input.unlock();
    $('again').textContent = mpNow ? 'Back to the room' : 'Play again';
    showResults(m, won);
    show('over', true);
    hud?.show(false);
  };
}

/** Friends' matches: everyone's game sets up the next half from the host's new teams. */
function changeSides(m: Match, mp: MpSetup, carry: HalfCarry) {
  mpNow = mp;
  m.dispose();
  setUp(new Match(scene, map!, hud!, fx!, sfx, { ...settings, mode: mp.mode, difficulty: mp.difficulty, killcam: false }, innerWidth / innerHeight, mp, carry));
}

async function startMatch(mp?: MpSetup) {
  if (mp) {
    // the host decides the map; load it if it isn't the one on screen
    if (match) { match.dispose(); match = null; }
    settings.map = mp.map;
    show('over', false);
  } else {
    if (lobby.role) { $('hint').textContent = 'Leave your friends room first (Play with friends tab).'; return; }
    readSettings();
    paintCards(); // makes sure the map suits the mode
  }
  mpNow = mp ?? null;
  if (loading) await loading;
  await prepareWorld();
  if (!map || !fx || !hud) return;
  // the detailed guns load behind the menu; on a slow connection, wait for the last of them here
  let gunsIn = false;
  const guns = gunsReady().then(() => { gunsIn = true; });
  await new Promise((r) => setTimeout(r, 0));
  if (!gunsIn) { setLoading('Unpacking the guns', 0.95); await guns; setLoading(null); }
  if (mp && mpNow !== mp) return; // the room went away while loading
  sfx.unlock();
  sfx.setVolume(settings.volume);
  sfx.setEq(settings.eq);
  sfx.setAmbience(settings.ambience);
  match?.dispose();
  const h = hud;
  setUp(new Match(scene, map, h, fx, sfx, mp ? { ...settings, mode: mp.mode, difficulty: mp.difficulty, killcam: false } : settings, innerWidth / innerHeight, mp));
  show('menu', false);
  show('over', false);
  show('pause', false);
  h.show(true);
  paused = false;
  if (await input.lock()) goFull();
  else {
    $('hint').textContent = 'Your browser blocked mouse capture. Click the game to try again.';
    pause();
  }
}

/** Results: the score, your line, then XP, level, points, a drop and new achievements. */
function showResults(m: Match, won: boolean) {
  const p = m.player;
  const mode = m.mode;
  const mine = m.score[p.team], theirs = m.score[p.team === 'attack' ? 'defend' : 'attack'];
  let score = `${mine} to ${theirs}`;
  if (mode.id === 'deathmatch') {
    const rank = 1 + m.agents.filter((a) => a.score > p.score).length;
    score = `#${rank} of ${m.agents.length}, ${p.score} points`;
  } else if (mode.id === 'armsrace') score = `Level ${Math.min(p.level + 1, LADDER.length)} of ${LADDER.length}`;
  const draw = m.result.draw;
  $('overTitle').textContent = draw ? 'Draw' : won ? 'Victory' : 'Defeat';
  $('overScore').innerHTML = mode.respawn ? score : `<span class="${p.team === 'attack' ? 'a' : 'd'}">${mine}</span> to <span class="${p.team === 'attack' ? 'd' : 'a'}">${theirs}</span>`;
  $('overMap').textContent = `${mode.name} on ${mapDef().name}. ${m.result.reason}.`;
  const rounds = mode.respawn ? Math.max(1, Math.round(m.roundClock / 30)) : Math.max(1, m.round);
  const adr = mode.respawn ? Math.round(p.damageDealt) : Math.round(p.damageDealt / rounds);
  const hs = p.kills ? Math.round((p.headKills / p.kills) * 100) : 0;
  $('overStats').innerHTML = `<dl class="mystats"><div><dt>Kills</dt><dd>${p.kills}</dd></div><div><dt>Assists</dt><dd>${p.assists}</dd></div><div><dt>Deaths</dt><dd>${p.deaths}</dd></div><div><dt>${mode.respawn ? 'Damage' : 'ADR'}</dt><dd>${adr}</dd></div><div><dt>HS%</dt><dd>${hs}</dd></div><div><dt>MVPs</dt><dd>${p.mvps}</dd></div></dl>`;
  const r: MatchResult = {
    won, draw, kills: p.kills, deaths: p.deaths, assists: p.assists, mvps: p.mvps, damage: p.damageDealt, rounds, headshots: p.headKills,
    mode: mode.id, map: mapDef().id, score: mode.respawn ? score : `${mine}-${theirs}`, bestRound: p.bestRound, events: [...m.events], flawless: !mode.respawn && theirs === 0,
  };
  const lvl0 = levelOf(profile.xp);
  const rw = awardMatch(profile, r);
  const ach = checkAchievements(profile, r);
  const lvl1 = levelOf(profile.xp);
  const el = $('overReward');
  el.innerHTML = `<div class="xp"><div class="lines">${rw.lines.filter(([, v]) => v > 0).map(([k, v]) => `<span>${k}</span><b>+${v}</b>`).join('')}<span class="tot">Total XP</span><b class="tot">+${rw.xp}</b></div>
    <div class="lvbar"><span class="lvl">${lvl1.level}</span><i><b style="width:${(lvl0.level === lvl1.level ? lvl0.into : 0) / XP_PER_LEVEL * 100}%"></b></i><small>${rw.levelAfter > rw.levelBefore ? `Level up! Now level ${rw.levelAfter}, +200 bonus points` : `${XP_PER_LEVEL - lvl1.into} XP to level ${lvl1.level + 1}`}</small></div>
    <p class="pts">+${rw.points} points <small>(${profile.points.toLocaleString()} total, spend them on cases in Inventory)</small></p></div>
    ${rw.drop ? `<div class="drop" style="--rc:${RARITY[rarityOf(rw.drop)].color}"><canvas width="240" height="120"></canvas><div><small>Match drop</small><b>${fullName(rw.drop)}</b></div></div>` : ''}
    ${ach.length ? `<div class="newach"><small>Achievement${ach.length > 1 ? 's' : ''} unlocked</small>${ach.map((a) => `<b>${a.name}</b>`).join('')}</div>` : ''}`;
  requestAnimationFrame(() => { const b = el.querySelector<HTMLElement>('.lvbar i b'); if (b) b.style.width = `${(lvl1.into / XP_PER_LEVEL) * 100}%`; });
  const dc = el.querySelector<HTMLCanvasElement>('.drop canvas');
  if (dc && rw.drop) {
    if (rw.drop.kind === 'skin') drawItem(dc, rw.drop);
    else if (rw.drop.kind === 'sticker') dc.getContext('2d')!.drawImage(stickerCanvas(rw.drop.def, 120), 60, 0);
    else { const g = dc.getContext('2d')!; g.fillStyle = rw.drop.def === 'capsule' ? '#7a4dd8' : rw.drop.def === 'market' ? '#c2772b' : '#2a7d9c'; g.fillRect(70, 20, 100, 80); g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(70, 52, 100, 8); }
  }
  paintTop();
}

function pause() {
  if (!match || match.state === 'over' || match.coach?.finished) return;
  paused = true;
  // the first training has hold to skip instead of Quit, unless the browser won't give us the mouse
  $('quit').hidden = !!match.coach && !tut.done && !lockFailed;
  $('pauseskip').hidden = !$('quit').hidden;
  $('pauseskip').innerHTML = skipLabel(settings.binds);
  $('pauseHint').textContent = mpNow ? 'Multiplayer: the match keeps running while you\u2019re here. Click Resume to grab the mouse again.' : 'Click Resume to grab the mouse again.';
  show('pause', true);
}

async function resume() {
  sfx.unlock();
  if (await input.lock()) {
    lockFailed = false;
    goFull();
    paused = false;
    show('pause', false);
  } else {
    if (++lockFails > 3) { lockFailed = true; $('quit').hidden = false; $('pauseskip').hidden = true; }
    $('pauseHint').textContent = 'The browser needs a second before it gives the mouse back. Try Resume again.';
  }
}

function toMenu() {
  if (mpNow) {
    // leaving a multiplayer match: quitting mid-match ends it for everyone (host) or leaves the room (friend)
    const quit = !!match && match.state !== 'over';
    mpNow = null;
    lobby.matchClosed(quit);
    closeMatch();
    openTab('friends');
    return;
  }
  closeMatch();
}

function closeMatch() {
  show('tutdone', false);
  if (wasMap) { settings.map = wasMap; wasMap = ''; }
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

// ---- the tutorial: a tour of the menu, then training. Once, for new players; holding a key skips it
const tut = loadProgress(!!settings.pointer || profile.matches > 0 || profile.xp > 0);
if (params.has('tutorial')) Object.assign(tut, { done: false, part: 'menu', step: 0 });
let tour: Tour | null = null;
/** The browser refused the mouse again and again: then training must have a way out. */
let lockFailed = false, lockFails = 0;
/** The map you had picked, while a replay of the training borrows Sunhold. */
let wasMap = '';

function startTour(from = 0) {
  tour?.stop();
  tour = new Tour({
    settings, openTab, invited: !!inviteCode() && !tut.done,
    pointer: (p) => { setPointer(settings, p); input.rawInput = settings.rawInput; saveSettings(settings); settingsUI.refresh(); },
    reached: (i) => { if (!tut.done) { tut.part = 'menu'; tut.step = i; saveProgress(tut); } },
    finish: () => { tour?.stop(); tour = null; startTraining(0); },
    leave: tut.done ? { label: 'Leave the tutorial', go: () => { tour?.stop(); tour = null; } }
      : canRemember ? null : { label: 'I\u2019ve played before', go: () => { tour?.stop(); tour = null; tut.done = true; } },
  });
  tour.start(from);
}

async function startTraining(from: number) {
  sfx.unlock();
  if (settings.map !== 'sunhold') { wasMap = settings.map; settings.map = 'sunhold'; }
  mpNow = null;
  if (loading) await loading;
  await prepareWorld();
  if (!map || !fx || !hud) return;
  setLoading('Unpacking the guns', 0.95);
  await gunsReady();
  setLoading(null);
  sfx.setVolume(settings.volume);
  sfx.setEq(settings.eq);
  sfx.setAmbience(settings.ambience);
  match?.dispose();
  const m = new Match(scene, map, hud, fx, sfx, { ...settings, mode: 'practice', killcam: false, botChat: false, loadout: structuredClone(DEFAULT_LOADOUT) }, innerWidth / innerHeight);
  setUp(m);
  m.hud.message('', '');
  m.hud.practice(null);
  m.coach = new Coach(m, from, (i) => { if (!tut.done) { tut.part = 'field'; tut.step = i; saveProgress(tut); } }, trainingDone);
  show('menu', false);
  hud.show(true);
  paused = false;
  if (await input.lock()) goFull();
  else { pause(); $('pauseHint').textContent = 'Click Resume to start. The browser only hands over the mouse after a click.'; }
}

/** Out of the tutorial for good, from wherever you are in it. */
function skipTutorial() {
  tut.done = true;
  saveProgress(tut);
  tour?.stop();
  tour = null;
  show('tutback', false);
  closeMatch(); // also lets go of the mouse, which the aim range may be holding
  openTab(inviteCode() ? 'friends' : 'play');
}
holdToSkip({
  binds: () => settings.binds,
  active: () => !input.capture && (!!tour || $('tutback').classList.contains('on') || (!!match?.coach && !match.coach.finished)),
  skip: skipTutorial,
});

function trainingDone() {
  tut.done = true;
  saveProgress(tut);
  paused = true;
  $('tutfriend').hidden = !inviteCode();
  show('tutdone', true);
  input.unlock();
}
$('tutplay').addEventListener('click', () => {
  closeMatch();
  settings.mode = 'classic';
  setRadio('difficulty', 'easy');
  startMatch();
});
$('tutmenu').addEventListener('click', () => { closeMatch(); openTab('play'); });
$('tutfriend').addEventListener('click', () => { closeMatch(); openTab('friends'); });
$('tutagain').addEventListener('click', () => { openTab('play'); startTour(); });

// the first match ever: ask what you aim with, so the first minute isn't spent dragging the view round
$('play').addEventListener('click', () => { if (settings.pointer) startMatch(); else show('aimask', true); });
document.querySelectorAll<HTMLButtonElement>('#aimask [data-p]').forEach((b) => b.addEventListener('click', () => {
  setPointer(settings, b.dataset.p as 'mouse' | 'trackpad');
  input.rawInput = settings.rawInput;
  saveSettings(settings);
  settingsUI.refresh();
  show('aimask', false);
  startMatch();
}));
$('again').addEventListener('click', () => { if (mpNow) toMenu(); else startMatch(); });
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
host.addEventListener('click', () => { if (match && paused && !match.coach?.finished) resume(); });
input.onLockChange = (locked) => {
  if (!locked && match && !paused && match.state !== 'over') pause();
};

addEventListener('resize', () => {
  gfx.resize();
  match?.player.setAspect(innerWidth / innerHeight);
  menuCam.aspect = innerWidth / innerHeight;
  menuCam.updateProjectionMatrix();
});

// ---- friends: the room, and keeping a multiplayer match running in a background tab
const lobby = new Lobby($('tab-friends'), settings, {
  start: (setup) => { startMatch(setup); },
  half: (setup, carry) => {
    if (match) changeSides(match, setup, { ...carry, events: match.events });
    else startMatch(setup); // still loading the map: go straight into the new half
  },
  endMatch: (why) => {
    mpNow = null;
    closeMatch();
    openTab('friends');
    void why; // the room screen shows the reason
  },
  inMatch: () => !!match && !!mpNow,
});
// opened from a friend's invite link: go straight to the room screen with the code filled in
if (inviteCode()) openTab('friends');
addEventListener('pagehide', () => lobby.leave());
// a stray Ctrl+W (crouching while walking) asks first instead of throwing the match away
addEventListener('beforeunload', (e) => { if (match && match.state !== 'over' && !paused) e.preventDefault(); });
// browsers stop animation frames in hidden tabs; a worker's timer keeps the match (and the host's
// snapshots to everyone else) going at 30 Hz until the tab is visible again
let lastFrameAt = performance.now();
let lastTick = performance.now();
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 33)'], { type: 'text/javascript' })));
  w.onmessage = () => {
    const t = performance.now();
    const dt = Math.min(0.1, (t - lastTick) / 1000);
    lastTick = t;
    if (!match?.net || !document.hidden || t - lastFrameAt < 200) return;
    match.update(Math.min(0.05, dt), input);
  };
} catch { /* no workers: the match pauses in a hidden tab */ }

// ---- main loop ----
const clock = new THREE.Clock();
let capAcc = 0, sinceFrame = 0;
// input lag: browsers let the GPU run two or three frames behind the page, and when the GPU is the
// bottleneck (laptops) each queued frame is another 20-40 ms between moving the mouse and seeing it.
// Fences tell us how far behind it is. One unfinished frame is normal (waiting for that one too would
// halve the frame rate on a GPU that needs 14 of every 16.7 ms); with two, skip this animation frame
// so the view is drawn from the newest mouse input instead of joining a queue.
const gl2 = gfx.renderer.getContext() as WebGL2RenderingContext;
const fences: WebGLSync[] = [];
let fenceWait = 0;
function gpuBusy() {
  if (!settings.reduceLag || typeof gl2.fenceSync !== 'function') return false;
  while (fences.length && gl2.getSyncParameter(fences[0], gl2.SYNC_STATUS) !== gl2.UNSIGNALED) gl2.deleteSync(fences.shift()!);
  if (fences.length < 2) { fenceWait = 0; return false; }
  if (++fenceWait < 6) return true;
  while (fences.length) gl2.deleteSync(fences.pop()!);
  fenceWait = 0;
  return false;
}
function fenceFrame() {
  if (!settings.reduceLag || typeof gl2.fenceSync !== 'function') return;
  const f = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (f) fences.push(f);
  gl2.flush();
}
/** Longest game step (s). A slower frame runs several, so a slow computer still plays at full speed. */
const MAX_STEP = 0.04;
function frame() {
  requestAnimationFrame(frame);
  // frame rate limit (fps_max): skip animation frames until enough time has passed
  const d = clock.getDelta();
  capAcc += d;
  sinceFrame += d;
  if (settings.fpsMax > 0) {
    const step = 1 / settings.fpsMax;
    if (capAcc < step - 0.0015) return;
    // keep the remainder: resetting to 0 made a 60 cap on a 144 Hz screen run at 48
    capAcc = Math.min(capAcc - step, step);
  } else capAcc = 0;
  if (gpuBusy()) return;
  const raw = sinceFrame;
  sinceFrame = 0;
  const dt = Math.min(0.2, raw);
  const started = performance.now();
  tickLoading(dt);
  map?.tick(dt);
  if (match) {
    if (host.style.opacity !== '1') host.style.opacity = '1';
    lastFrameAt = performance.now();
    // aim speed on the fly
    const turn = (input.pressed.has('BracketRight') ? 1 : 0) - (input.pressed.has('BracketLeft') ? 1 : 0);
    if (turn) {
      settings.sensitivity = Math.max(0.1, Math.min(12, +(settings.sensitivity * (turn > 0 ? 1.1 : 1 / 1.1)).toFixed(2)));
      saveSettings(settings);
      match.applySettings(settings);
      settingsUI.refresh();
      hud?.notice(`Sensitivity ${settings.sensitivity.toFixed(2)}`);
    }
    if (!paused || match.net) {
      const steps = Math.ceil(dt / MAX_STEP - 1e-6) || 1;
      for (let i = 0; i < steps && match; i++) {
        match.update(dt / steps, input);
        if (i < steps - 1) input.endFrame(); // a key press or mouse move counts once
      }
      if (!match) { input.endFrame(); return; }
      ambient?.update(dt, match.player.camera, match.agents, true);
      fx?.update(dt, match.player.camera.position);
    }
    hud?.frame(dt);
    const p = match.player;
    const view = match.view();
    gfx.render(view.camera, view.vm ? { scene: p.vmScene, camera: p.vmCamera } : undefined);
    fenceFrame();
    match.afterRender();
    if (!paused || match.net) gfx.adapt(raw, (performance.now() - started) / 1000);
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
    menuCam.position.set(from[0] + (to[0] - from[0]) * push, floorAt(from[0], from[1]) + 2.3 + e * 0.25, from[1] + (to[1] - from[1]) * push);
    menuCam.lookAt(to[0], floorAt(to[0], to[1]) + 1.6, to[1]);
    menuCam.updateMatrixWorld();
    // fade through black between shots
    const fade = Math.min(1, Math.min(k, 1 - k) * SHOT / 0.6);
    host.style.opacity = calm ? '1' : fade.toFixed(3);
    ambient?.update(dt, menuCam, [], false);
    fx?.update(dt, menuCam.position);
    gfx.render(menuCam);
    fenceFrame();
    if (!load.on && !document.hidden) gfx.adapt(raw, (performance.now() - started) / 1000); // settle the quality before the first match
  }
  input.endFrame();
}
frame();
if (!tut.done) {
  const go = () => { if (tut.part === 'field') { $('tutbackskip').innerHTML = skipLabel(settings.binds); show('tutback', true); } else startTour(tut.step); };
  (loading ?? Promise.resolve()).then(go, () => {});
}
$('tutgo').addEventListener('click', () => { show('tutback', false); startTraining(tut.step); });

// handle for automated smoke tests and debugging in the console
(window as unknown as Record<string, unknown>).__bp = { sfx, profile, openTab, makeSkin, FINISHES, settings, tut, setPlayerContrast, get shots() { return menuShots(mapDef()); }, set menuT(v: number) { menuT = v; }, get match() { return match; }, lobby, get ambient() { return ambient; }, input, get paused() { return paused; }, gfx, get fx() { return fx; }, THREE, HOLD, previewLoading: (f: number, text = 'Painting the town: 9 of 14 surfaces') => setLoading(text, f) };
