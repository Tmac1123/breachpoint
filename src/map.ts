import * as THREE from 'three';
import { placeProps } from './props';
import { weather } from './weather';
import { cartonStack, Dresser, PAINT, plankGate, shippingContainer } from './facades';
import { D, kitSheet, markSheet, rng, toCell } from './townkit';
import { bakeLight, bakedLight, matt } from './lighting';
import { SUN_DIR } from './graphics';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { World } from './physics';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SurfaceSet } from './textures';
import type { SurfaceKey } from './texgen';
import { STAND_H } from './agent';

import { SUNHOLD } from './maps/sunhold';
import { CISTERN } from './maps/cistern';
import { MILLRACE } from './maps/millrace';
import { TIDEMARK } from './maps/tidemark';
import { parkSurface, type ParkSurface } from './parkkit';
import type { Facade, Kit, MapDef, MatKey, Site } from './maps/types';
import type { Rect, Terrain } from './maps/grid';
export type { Site, MapDef } from './maps/types';

/** Every playable map, in menu order. */
export const MAPS: MapDef[] = [SUNHOLD, TIDEMARK, MILLRACE, CISTERN];

/**
 * Cover (crates, low walls, containers, stalls) was laid out for 2.3 m soldiers; it grows with them,
 * so a crate still hides as much of a player as before. Stacks keep their stacking.
 */
const COVER_K = STAND_H / 2.3;
const COVER = new Set(['wood', 'concrete', 'contBlue', 'contRed', 'contGreen', 'stall']);
// anything low enough to jump onto (CS2's jump is about 1.45 m here) stays jumpable, so boost spots still work
const JUMPABLE = 1.4;
const up = (v: number) => v <= JUMPABLE ? v : v * COVER_K;
for (const m of MAPS) {
  m.defs = m.defs.map((b) => COVER.has(b.m) && b.h <= 3.4 ? { ...b, h: (b.y ?? 0) > 0 ? b.h * COVER_K : up(b.h), y: up(b.y ?? 0), w: b.w * Math.sqrt(COVER_K), d: b.d * Math.sqrt(COVER_K) } : b);
}

// The live map's data. These are module bindings, so importers always see the current map.
export let CURRENT: MapDef = SUNHOLD;
export let MAP = { ...SUNHOLD.bounds };
export let SPAWNS = SUNHOLD.spawns;
export let SITES: Site[] = SUNHOLD.sites;
export let LANES = SUNHOLD.lanes;
export let HOLDS = SUNHOLD.holds;

export function setMap(def: MapDef) {
  CURRENT = def;
  MAP = { ...def.bounds };
  SPAWNS = def.spawns;
  SITES = def.sites;
  LANES = def.lanes;
  HOLDS = def.holds;
}

/** How high the ground is at a point: 0 at street level, negative down by a canal. */
export const floorAt = (x: number, z: number) => CURRENT.terrain?.floorAt(x, z) ?? 0;

/** BoxGeometry with UVs scaled to world size so textures tile at a constant density (0 keeps 0..1 per face). */
function tiledBox(w: number, h: number, d: number, texScale: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (!texScale) return g;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / texScale, uv.getY(i) * dims[f][1] / texScale);
    }
  }
  return g;
}

export interface BuiltMap {
  group: THREE.Group;
  world: World;
  nav: NavGrid;
  /** Materials keyed by surface, so textures can be swapped when quality changes. */
  materials: Partial<Record<SurfaceKey, THREE.MeshStandardMaterial[]>>;
  /** Per-frame animation (water ripples). */
  tick(dt: number): void;
  /** House fronts (roof edges are where pigeons sit). */
  facades: Facade[];
}

/** Window atlas, drawn once: four casements side by side (lace, half-drawn curtain, bare dark room, blind), plus their roughness. */
const WINDOW_KINDS = 4;
function windowTextures(): { map: THREE.Texture; rough: THREE.Texture } {
  const W = 256, H = 512;
  const mk = () => { const c = document.createElement('canvas'); c.width = W * WINDOW_KINDS; c.height = H; return c; };
  const c = mk(), r = mk();
  const g = c.getContext('2d')!, q = r.getContext('2d')!;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < WINDOW_KINDS; k++) {
    const x0 = k * W;
    g.save(); g.beginPath(); g.rect(x0, 0, W, H); g.clip();
    // the room behind: black at the top, a little daylight on the floor
    const room = g.createLinearGradient(0, 0, 0, H);
    room.addColorStop(0, '#0d0e10'); room.addColorStop(0.6, '#1b1a18'); room.addColorStop(1, '#2e2820');
    g.fillStyle = room; g.fillRect(x0, 0, W, H);
    const cloth = (a: number, b: number, y1: number, tone: [number, number, number], alpha: number) => {
      for (let x = a; x < b; x += 2) {
        const f = 0.72 + 0.2 * Math.sin((x - a) * 0.19 + Math.sin(x * 0.05) * 2) + 0.08 * Math.sin(x * 0.53);
        g.fillStyle = `rgba(${tone.map((t) => Math.round(t * f)).join(',')},${alpha})`;
        g.fillRect(x0 + x, 0, 2, y1 + Math.sin(x * 0.11) * 5);
      }
    };
    if (k === 0) { cloth(0, 92, H, [150, 140, 122], 0.85); cloth(164, W, H, [150, 140, 122], 0.85); }
    if (k === 1) cloth(0, 142, H, [112, 62, 46], 0.95);
    if (k === 3) for (let y = 0; y < 300; y += 13) {
      g.fillStyle = `rgb(${128 + rnd() * 14},${116 + rnd() * 12},${94 + rnd() * 10})`; g.fillRect(x0, y, W, 10);
    }
    // sky caught in the panes, then a film of dust that thickens toward the sill
    const sky = g.createLinearGradient(x0, 0, x0 + W, H);
    sky.addColorStop(0, 'rgba(150,178,205,0.34)'); sky.addColorStop(0.42, 'rgba(120,140,160,0.10)'); sky.addColorStop(0.44, 'rgba(120,140,160,0.02)'); sky.addColorStop(1, 'rgba(160,140,110,0.12)');
    g.fillStyle = sky; g.fillRect(x0, 0, W, H);
    const dust = g.createLinearGradient(0, H * 0.55, 0, H);
    dust.addColorStop(0, 'rgba(172,146,108,0)'); dust.addColorStop(1, 'rgba(172,146,108,0.4)');
    g.fillStyle = dust; g.fillRect(x0, 0, W, H);
    q.fillStyle = 'rgb(0,46,0)'; q.fillRect(x0, 0, W, H);
    // painted wooden casement: outer frame, centre stile, two glazing bars a side
    const paint = ['#6f6a5c', '#5d6a63', '#6b5a48', '#77715f'][k];
    const bar = (x: number, y: number, w: number, h: number) => {
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(x0 + x + 3, y + 4, w, h);
      g.fillStyle = paint; g.fillRect(x0 + x, y, w, h);
      g.fillStyle = 'rgba(255,240,210,0.22)'; g.fillRect(x0 + x, y, w > h ? w : 2, w > h ? 2 : h);
      for (let i = 0; i < (w * h) / 260; i++) { // chipped paint
        g.fillStyle = rnd() > 0.5 ? 'rgba(60,44,30,0.55)' : 'rgba(190,176,150,0.35)';
        g.fillRect(x0 + x + rnd() * w, y + rnd() * h, 1 + rnd() * 3, 1 + rnd() * 6);
      }
      q.fillStyle = 'rgb(0,205,0)'; q.fillRect(x0 + x, y, w, h);
    };
    for (const y of [H * 0.32, H * 0.65]) bar(0, y, W, 11);
    bar(0, 0, 18, H); bar(W - 18, 0, 18, H); bar(0, 0, W, 18); bar(0, H - 24, W, 24); bar(W / 2 - 13, 0, 26, H);
    g.restore();
  }
  const map = new THREE.CanvasTexture(c), rough = new THREE.CanvasTexture(r);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = rough.anisotropy = 8;
  return { map, rough };
}

/** Tileable ripple normals for water, drawn once on a canvas (sums of sines, so it wraps). */
function rippleNormals(size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  const waves = [[3, 1, 0.9, 0], [1, 4, 0.7, 1.3], [5, -2, 0.45, 2.1], [-2, 7, 0.3, 0.4], [9, 3, 0.18, 4.2]];
  const T = Math.PI * 2 / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let dx = 0, dy = 0;
    for (const [kx, ky, a, ph] of waves) {
      const cph = Math.cos((kx * x + ky * y) * T + ph) * a;
      dx += cph * kx; dy += cph * ky;
    }
    const n = new THREE.Vector3(-dx * 0.06, -dy * 0.06, 1).normalize();
    const i = (y * size + x) * 4;
    img.data[i] = (n.x * 0.5 + 0.5) * 255; img.data[i + 1] = (n.y * 0.5 + 0.5) * 255; img.data[i + 2] = (n.z * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const TEX_SCALE: Record<MatKey, number> = { sand: 2.4, sandDark: 2.4, cream: 4, red: 4, floor: 7, crate: 0, shutter: 0, door: 0, metal: 1, awning: 2, glass: 1, window: 0, iron: 1, beam: 1, lamp: 1, pot: 1, leaf: 1, bulb: 1, awningB: 2, awningG: 2, water: 8, white: 4, blueDoor: 0, tile: 1.2, bricks: 2, ashlar: 2.4, slate: 2.2, grass: 5, gravel: 3, bed: 4, asphalt: 3, paintRed: 1, paintWhite: 1, grey: 4, ochre: 4, band: 4, mud: 4, kit: 0, mark: 0 };

/** Painted walls all share one material: their colours ride along in the geometry. */
function paintGeo(m: MatKey, g: THREE.BufferGeometry) {
  const p = PAINT[m];
  if (!p) return g;
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!, n = g.attributes.position.count;
  // parapets and lintels up high are one colour: the wall's main one
  const high = min.y > 2, main = m === 'band' ? p.low : p.up;
  const a = new Float32Array(n * 4), b = new Float32Array(n * 4);
  const up = high ? main : p.up, low = high ? main : p.low, split = high || !p.split ? -99 : min.y + (max.y - min.y) * p.split;
  for (let i = 0; i < n; i++) { a.set([...up, split], i * 4); b.set([...low, p.worn], i * 4); }
  g.setAttribute('aPaintA', new THREE.BufferAttribute(a, 4));
  g.setAttribute('aPaintB', new THREE.BufferAttribute(b, 4));
  return g;
}
const bucketOf = (m: MatKey): MatKey => PAINT[m] ? 'cream' : m;

const SIDEWALK = 1.7; // depth of the raised walkway along the north and south houses
const CURB_H = 0.22;

/**
 * Build the map in the level-5 look: weathered sandstone and plaster houses with
 * shuttered windows, cornices, beams, sidewalks, cables, scaffolding and loose stones.
 */
export function buildMap(def: MapDef, S: SurfaceSet, extra = true): BuiltMap {
  setMap(def);
  const root = new THREE.Group();
  root.userData.staticShadow = true; // nothing in here moves: its shadow is drawn once and cached (post.ts ShadowCache)
  const phys = new World();
  const used: Partial<Record<SurfaceKey, THREE.MeshStandardMaterial[]>> = {};
  const texMat = (k: SurfaceKey, o: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.MeshStandardMaterial({ map: S[k].map, normalMap: S[k].normalMap, roughnessMap: S[k].roughnessMap, roughness: 1, ...o });
    (used[k] ??= []).push(m);
    return m;
  };
  // surfaces only some maps use are drawn when one first needs them
  const park = (k: ParkSurface, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ ...(def.terrain ? parkSurface(k) : {}), roughness: 0.95, ...o });
  const win = windowTextures();
  const wall = texMat('cream');
  const mats: Record<MatKey, THREE.MeshStandardMaterial> = {
    sand: texMat('sand'), sandDark: texMat('sandDark'), cream: wall, white: wall, grey: wall, ochre: wall, band: wall, mud: wall, red: texMat('red'), floor: texMat('floor'),
    crate: texMat('crate'), shutter: texMat('shutter'), door: texMat('door'), metal: texMat('metal', { metalness: 0.6 }), awning: texMat('awning', { side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.08, metalness: 0.2 }),
    window: new THREE.MeshStandardMaterial({ map: win.map, roughnessMap: win.rough, roughness: 1, envMapIntensity: 0.9 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.5, metalness: 0.8 }),
    beam: texMat('door', { color: 0xd8c8b4 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffb45c, emissiveIntensity: 1.5 }),
    bulb: new THREE.MeshStandardMaterial({ color: 0xfff0c8, emissive: 0xffcf80, emissiveIntensity: 1.6 }),
    pot: new THREE.MeshStandardMaterial({ color: 0x946650, roughness: 0.85 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x5a7f34, roughness: 0.9 }),
    awningB: texMat('awning', { side: THREE.DoubleSide, color: 0xb9cdea }),
    awningG: texMat('awning', { side: THREE.DoubleSide, color: 0xc9d6b4 }),
    water: new THREE.MeshStandardMaterial({ color: 0x1f5a6e, roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.92 }),
    kit: new THREE.MeshStandardMaterial({ map: kitSheet(), roughness: 0.9, side: THREE.DoubleSide }),
    mark: new THREE.MeshStandardMaterial({ map: markSheet(), roughness: 0.95, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    blueDoor: texMat('door', { color: 0x6f9fe0 }),
    tile: texMat('red', { color: 0xd98a5f }),
    bricks: park('bricks'), ashlar: park('ashlar'), slate: park('slate'), grass: park('grass'), gravel: park('gravel'), bed: park('bed'),
    asphalt: texMat('sandDark', { color: new THREE.Color(0.5, 0.5, 0.52) }),
    paintRed: texMat('cream', { color: new THREE.Color(0.62, 0.2, 0.16) }),
    paintWhite: texMat('cream', { color: new THREE.Color(0.86, 0.85, 0.82) }),
  };
  // dusty, sun-faded palette: plaster and stone a little darker and greyer than the photo
  // textures, so sunlit walls keep their detail instead of glaring white
  const fade: Partial<Record<MatKey, [number, number, number]>> = {
    sand: [0.80, 0.80, 0.82], sandDark: [0.80, 0.77, 0.80],
    red: [0.88, 0.8, 0.72], floor: [0.60, 0.575, 0.55], shutter: [0.9, 0.88, 0.84], door: [0.8, 0.77, 0.74],
    crate: [1, 0.99, 0.97], metal: [0.8, 0.76, 0.74], awning: [0.86, 0.82, 0.78],
  };
  for (const [k, c] of Object.entries(fade) as [MatKey, [number, number, number]][]) mats[k].color.multiply(new THREE.Color(...c));
  for (const [k, hex] of Object.entries(def.tint ?? {}) as [MatKey, number][]) mats[k].color.multiply(new THREE.Color(hex));
  weather(wall, { paint: true, base: 0.4, streaks: 0.36, blotch: 0.9, brick: true });
  weather(mats.beam, { base: 0.1, streaks: 0.1, blotch: 0.6, mute: 0.55 });
  weather(mats.metal, { base: 0.2, streaks: 0.1, blotch: 0.5, mute: 0.6 });
  weather(mats.kit, { base: 0.25, streaks: 0.12, blotch: 0.5 });
  weather(mats.red, { base: 0.4, streaks: 0.3, blotch: 0.9, brick: true });
  weather(mats.sand, { mute: 0.42, base: 0.4, streaks: 0.3, blotch: 0.9 });
  weather(mats.sandDark, { base: 0.22, streaks: 0.1, blotch: 0.35 });
  // paint and planks: sun-faded, dirty toward the ground
  weather(mats.shutter, { base: 0, streaks: 0.25, blotch: 0.8, mute: 0.42 });
  weather(mats.door, { base: 0.25, streaks: 0.2, blotch: 0.7, mute: 0.4 });
  weather(mats.blueDoor, { base: 0.25, streaks: 0.2, blotch: 0.7, mute: 0.4 });
  weather(mats.crate, { base: 0.3, streaks: 0.15, blotch: 0.9, mute: 0.45 });
  for (const m of [mats.awning, mats.awningB, mats.awningG]) weather(m, { base: 0, streaks: 0.2, blotch: 0.9, mute: 0.45 });
  mats.floor.normalScale.set(0.35, 0.35);
  weather(mats.floor, { ground: true, blotch: 0.7, dust: def.dust ?? 0.6 });
  weather(mats.asphalt, { ground: true, blotch: 0.9 });
  if (def.terrain) {
    weather(mats.bricks, { base: 0.35, streaks: 0.35, blotch: 1 });
    weather(mats.ashlar, { base: 0, streaks: 0.4, blotch: 1 });
    weather(mats.slate, { base: 0, streaks: 0, blotch: 0.8 });
    weather(mats.grass, { ground: true, blotch: 1 });
    weather(mats.gravel, { ground: true, blotch: 0.8 });
    weather(mats.bed, { ground: true, blotch: 0.8 });
    mats.water.color.set(0x2c3222); mats.water.opacity = 0.72; mats.water.roughness = 0.16; mats.water.normalScale.set(0.13, 0.13);
  }
  weather(mats.paintRed, { base: 0.5, blotch: 0.8 });
  weather(mats.paintWhite, { base: 0.5, blotch: 0.8 });
  // water: two ripple layers drifting in different directions read as a moving sea
  const ripple = rippleNormals();
  mats.water.normalMap = ripple;
  mats.water.normalScale.set(0.6, 0.6);
  ripple.repeat.set(60, 24);
  let waterT = 0;
  const spinners: { o: THREE.Object3D; v: number }[] = [];
  const tick = (dt: number) => {
    waterT += dt;
    for (const s of spinners) s.o.rotation.x += s.v * dt;
    // the sea drifts; a canal runs one way
    if (def.terrain) ripple.offset.set(-waterT * 0.05, waterT * 0.004); else ripple.offset.set(waterT * 0.012, waterT * 0.007);
  };

  const buckets = new Map<MatKey, THREE.BufferGeometry[]>();
  const push = (m: MatKey, g: THREE.BufferGeometry) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv'].includes(k)) ng.deleteAttribute(k);
    if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2));
    const to = bucketOf(m);
    if (!buckets.has(to)) buckets.set(to, []);
    buckets.get(to)!.push(paintGeo(m, ng));
  };
  /** Box by center and size. */
  const boxC = (m: MatKey, cx: number, cy: number, cz: number, w: number, h: number, d: number, rotY = 0) => {
    const g = tiledBox(w, h, d, TEX_SCALE[m]);
    if (rotY) g.rotateY(rotY);
    g.translate(cx, cy, cz);
    push(m, g);
  };
  /** Box by min corner and size. */
  const box = (m: MatKey, x: number, y: number, z: number, w: number, h: number, d: number) => boxC(m, x + w / 2, y + h / 2, z + d / 2, w, h, d);
  const cyl = (m: MatKey, x: number, y0: number, z: number, r: number, h: number, seg: number, dir: 'y' | 'x' | 'z' = 'y') => {
    const g = new THREE.CylinderGeometry(r, r, h, seg);
    if (dir === 'x') g.rotateZ(Math.PI / 2);
    if (dir === 'z') g.rotateX(Math.PI / 2);
    if (dir === 'y') g.translate(x, y0 + h / 2, z); else g.translate(x, y0, z);
    push(m, g);
  };

  /**
   * A facade face. The face lies in the plane at `face` along axis (x or z), spanning
   * [a0, a1] along the other axis, pointing toward `out` (+1/-1) along the face axis.
   */
  // put a thin slab against a facade: depth t from the face, along-span [s0, s0+len], height y..y+hh
  const slab = (f: Facade, m: MatKey, t: number, s0: number, len: number, y: number, hh: number) => {
    const p0 = f.out > 0 ? f.face : f.face - t;
    if (f.axis === 'x') box(m, p0, y, s0, t, hh, len);
    else box(m, s0, y, p0, len, hh, t);
  };
  const windowAt = (f: Facade, s: number, y: number, w = 1.1, h = 1.6, isDoor = false, shutters = false) => {
    const fr = 0.14;
    slab(f, isDoor ? 'door' : 'window', 0.02, s - w / 2, w, y, h);
    if (!isDoor) { // pick one of the casements in the atlas, different from its neighbours
      const g = buckets.get('window')!.at(-1)!, uv = g.attributes.uv as THREE.BufferAttribute;
      const kind = Math.abs(Math.round(s * 1.7) * 7 + Math.round(y * 3) * 5 + Math.round(f.face) * 3) % WINDOW_KINDS;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (kind + 0.004 + uv.getX(i) * 0.992) / WINDOW_KINDS);
    }
    slab(f, 'sandDark', 0.1, s - w / 2 - fr, w + 2 * fr, y + h, fr); // lintel
    slab(f, 'sandDark', 0.08, s - w / 2 - fr, fr, y, h);
    slab(f, 'sandDark', 0.08, s + w / 2, fr, y, h);
    if (!isDoor) {
      slab(f, 'sandDark', 0.18, s - w / 2 - fr - 0.05, w + 2 * fr + 0.1, y - 0.1, 0.1); // sill
      if (shutters) { slab(f, 'shutter', 0.06, s - w / 2 - fr - w / 2, w / 2, y, h); slab(f, 'shutter', 0.06, s + w / 2 + fr, w / 2, y, h); }
      if (y < 2.5) { // iron bars on ground-floor windows
        for (let b = s - w / 2 + 0.1; b < s + w / 2 - 0.05; b += 0.16) slab(f, 'iron', 0.12, b, 0.022, y, h);
        for (const by of [y + 0.08, y + h - 0.1]) slab(f, 'iron', 0.13, s - w / 2, w, by, 0.025);
      }
    }
  };
  const facades: Facade[] = [];
  const dresser = new Dresser({ box, boxC, cyl, push, phys, extra }, def, slab, (f, s, y, w, h) => windowAt(f, s, y, w, h));
  const dressFacade = (f: Facade, k: number) => { if (dresser.dress(f, k)) facades.push(f); };

  // ---- ground and sidewalks
  const fw = MAP.maxX - MAP.minX + 2, fd = MAP.maxZ - MAP.minZ + 2;
  /** A flat piece of ground, textured by where it lies so neighbours join up. */
  const ground = (m: MatKey, r: Rect, y: number, sx = TEX_SCALE[m], sz = sx) => {
    const g = new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(-Math.PI / 2).translate((r.x0 + r.x1) / 2, y, (r.z0 + r.z1) / 2);
    const p = g.attributes.position, uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / sx, -p.getZ(i) / sz);
    push(m, g);
  };
  if (def.terrain) buildTerrain(def.terrain, phys, ground, box);
  else {
    const floorGeo = new THREE.PlaneGeometry(fw, fd);
    floorGeo.rotateX(-Math.PI / 2);
    const fuv = floorGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * fw / TEX_SCALE.floor, fuv.getY(i) * fd / TEX_SCALE.floor);
    const floor = new THREE.Mesh(floorGeo, mats.floor);
    floor.receiveShadow = true;
    root.add(floor);
    phys.add(new THREE.Vector3(MAP.minX - 5, -2, MAP.minZ - 5), new THREE.Vector3(MAP.maxX + 5, 0, MAP.maxZ + 5));
  }
  for (const side of def.harbor || def.terrain ? [1] : [1, -1]) {
    const z0 = side > 0 ? MAP.maxZ - SIDEWALK : MAP.minZ;
    box('floor', MAP.minX, 0, z0, MAP.maxX - MAP.minX, CURB_H, SIDEWALK);
    box('sandDark', MAP.minX, 0, side > 0 ? z0 - 0.2 : z0 + SIDEWALK, MAP.maxX - MAP.minX, CURB_H + 0.02, 0.2);
    phys.add(new THREE.Vector3(MAP.minX, 0, side > 0 ? z0 - 0.2 : z0), new THREE.Vector3(MAP.maxX, CURB_H + 0.02, side > 0 ? MAP.maxZ : z0 + SIDEWALK + 0.2));
  }

  // ---- asphalt streets with painted curbs (red and white blocks, like an old town's main roads)
  for (const [x0, z0, x1, z1, curbs] of def.roads ?? []) {
    box('asphalt', x0, 0, z0, x1 - x0, 0.025, z1 - z0);
    const alongX = x1 - x0 >= z1 - z0;
    const len = alongX ? x1 - x0 : z1 - z0, n = Math.max(1, Math.round(len / 1.2)), seg = len / n;
    for (const side of [1, 2]) {
      if (!(curbs & side)) continue;
      for (let i = 0; i < n; i++) {
        const m: MatKey = i % 2 ? 'paintRed' : 'paintWhite';
        if (alongX) box(m, x0 + i * seg, 0, side === 1 ? z0 - 0.3 : z1, seg, 0.13, 0.3);
        else box(m, side === 1 ? x0 - 0.3 : x1, 0, z0 + i * seg, 0.3, 0.13, seg);
      }
    }
  }

  /** A pitched slate roof with brick gable ends over a block, ridge along its longer side. */
  const pitched = (x0: number, z0: number, x1: number, z1: number, y: number, wall: MatKey) => {
    const w = x1 - x0, d = z1 - z0, along = w >= d, span = (along ? d : w) / 2, L = along ? w : d, H = Math.min(3.4, span * 0.75), e = 0.3;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, slope = Math.hypot(span, H), k = (span + e) / span, a = Math.atan2(H, span);
    const put3 = (m: MatKey, g: THREE.BufferGeometry) => { if (!along) g.rotateY(Math.PI / 2); g.translate(cx, y, cz); push(m, g); };
    for (const s of [1, -1]) {
      const f = new THREE.BoxGeometry(L + 0.3, 0.1, slope * k), fu = f.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < fu.count; i++) fu.setXY(i, fu.getX(i) * L / TEX_SCALE.slate, fu.getY(i) * slope / TEX_SCALE.slate);
      f.translate(0, 0, s * slope * k / 2).rotateX(s * a).translate(0, H, 0);
      put3('slate', f);
      const t = new THREE.Shape([new THREE.Vector2(-span, 0), new THREE.Vector2(span, 0), new THREE.Vector2(0, H)]);
      const tri = new THREE.ShapeGeometry(t), tu = tri.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < tu.count; i++) tu.setXY(i, tu.getX(i) / (TEX_SCALE[wall] || 2), tu.getY(i) / (TEX_SCALE[wall] || 2));
      tri.rotateY(s * Math.PI / 2).translate(s * L / 2, 0, 0);
      put3(wall, tri);
    }
    // a chimney or two through the ridge
    const R = rng(Math.round(x0 * 7 + z0 * 13) + 900);
    for (let i = 0, n = L > 11 ? 2 : 1; i < n; i++) {
      const o = (i ? 1 : -1) * L * (0.22 + R() * 0.2), [px, pz] = along ? [cx + o, cz] : [cx, cz + o];
      boxC('bricks', px, y + H + 0.3, pz, 0.9, 1.9, 0.7); boxC('ashlar', px, y + H + 1.28, pz, 1.06, 0.12, 0.86);
      for (const q of [-0.22, 0.22]) cyl('pot', px + q, y + H + 1.3, pz, 0.12, 0.42, 8);
    }
  };

  // ---- map blocks
  let k = 0;
  const put = { box, boxC, cyl, push, phys, extra };
  const houseMats = def.houseMats;
  for (const b of def.defs) {
    const y0 = b.y ?? 0;
    phys.add(new THREE.Vector3(b.x - b.w / 2, y0, b.z - b.d / 2), new THREE.Vector3(b.x + b.w / 2, y0 + b.h, b.z + b.d / 2), b.m === 'wood' || b.m === 'stall' ? 3 : 0);
    if (b.m === 'outer') {
      // a row of 2-3 storey houses forming the yard's edge
      const long = b.w > b.d;
      const len = long ? b.w : b.d;
      const th = long ? b.d : b.w;
      const out = (long ? -Math.sign(b.z) : -Math.sign(b.x)) as 1 | -1;
      const face = (long ? b.z : b.x) + out * th / 2;
      const base = long ? CURB_H : 0;
      let s = -len / 2;
      while (s < len / 2 - 0.01) {
        const seg = Math.min(len / 2 - s, 10 + ((k * 7) % 4) * 3);
        const floors = 2 + (k % 2);
        const h = floors === 3 ? 10.5 + (k % 3) * 0.5 : 8 + (k % 2) * 1;
        const m = houseMats[k % houseMats.length];
        const c0 = (long ? b.x : b.z) + s;
        // body extends back away from the yard so roofs read as buildings
        const depth = 8;
        const back = face - out * depth;
        if (long) box(m, c0, 0, Math.min(face, back), seg, h, depth);
        else box(m, Math.min(face, back), 0, c0, depth, h, seg);
        // parapet
        if (def.terrain) { if (long) pitched(c0, Math.min(face, back), c0 + seg, Math.max(face, back), h, m); else pitched(Math.min(face, back), c0, Math.max(face, back), c0 + seg, h, m); }
        else if (long) box(m, c0, h, out > 0 ? face - 0.25 : face, seg, 0.7, 0.25);
        else box(m, out > 0 ? face - 0.25 : face, h, c0, 0.25, 0.7, seg);
        dressFacade({ axis: long ? 'z' : 'x', face, out, a0: c0, a1: c0 + seg, base, h, m, floors }, k);
        s += seg;
        k++;
      }
      continue;
    }
    if (b.m === 'quay') {
      // open water edge: a stone quay with bollards; the collision box stays as an invisible rail
      const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2;
      box('sandDark', x0, -1.6, b.z - b.d / 2 - 0.2, b.w, 1.62, 0.6);
      for (let x = x0 + 2; x < x1; x += 6) { cyl('iron', x, 0, b.z - b.d / 2 + 0.25, 0.16, 0.55, 10); cyl('iron', x, 0.5, b.z - b.d / 2 + 0.25, 0.2, 0.08, 10); }
      for (let x = x0 + 0.5; x < x1; x += 2.5) box('iron', x, 0, b.z - b.d / 2 + 0.05, 0.05, 1.05, 0.05);
      box('iron', x0, 1.0, b.z - b.d / 2 + 0.04, b.w, 0.06, 0.07);
      box('iron', x0, 0.55, b.z - b.d / 2 + 0.05, b.w, 0.03, 0.05);
      const sea = new THREE.PlaneGeometry(400, 160);
      sea.rotateX(-Math.PI / 2);
      sea.translate(b.x, -0.9, b.z - b.d / 2 - 80.2);
      push('water', sea);
      continue;
    }
    if (b.m === 'house') {
      // a block of houses inside the map, dressed on every face
      const m = houseMats[(k + (b.c ?? 0)) % houseMats.length];
      const floors = b.h >= 7 ? 2 : 1;
      box(m, b.x - b.w / 2, 0, b.z - b.d / 2, b.w, b.h, b.d);
      if (def.terrain) pitched(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2, b.h, m);
      else {
        box(m, b.x - b.w / 2, b.h, b.z - b.d / 2, b.w, 0.6, 0.25);
        box(m, b.x - b.w / 2, b.h, b.z + b.d / 2 - 0.25, b.w, 0.6, 0.25);
        for (const px of [b.x - b.w / 2, b.x + b.w / 2 - 0.25]) box(m, px, b.h, b.z - b.d / 2 + 0.25, 0.25, 0.6, b.d - 0.5);
        boxC('tile', b.x, b.h + 0.05, b.z, b.w - 0.6, 0.1, b.d - 0.6);
      }
      const sides: Facade[] = [
        { axis: 'z', face: b.z + b.d / 2, out: 1, a0: b.x - b.w / 2, a1: b.x + b.w / 2, base: 0, h: b.h, m, floors },
        { axis: 'z', face: b.z - b.d / 2, out: -1, a0: b.x - b.w / 2, a1: b.x + b.w / 2, base: 0, h: b.h, m, floors },
        { axis: 'x', face: b.x + b.w / 2, out: 1, a0: b.z - b.d / 2, a1: b.z + b.d / 2, base: 0, h: b.h, m, floors },
        { axis: 'x', face: b.x - b.w / 2, out: -1, a0: b.z - b.d / 2, a1: b.z + b.d / 2, base: 0, h: b.h, m, floors },
      ];
      for (const f of sides) if (f.a1 - f.a0 > 3) dressFacade(f, k++);
      continue;
    }
    if (b.m === 'stall') {
      // market stall: counter (the collision box), four posts and a striped canopy overhead
      const aw: MatKey = (['awning', 'awningB', 'awningG'] as MatKey[])[(b.c ?? k++) % 3];
      boxC('crate', b.x, b.h / 2, b.z, b.w, b.h, b.d);
      boxC('beam', b.x, b.h + 0.03, b.z, b.w + 0.1, 0.06, b.d + 0.1);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) boxC('beam', b.x + sx * (b.w / 2 + 0.05), 1.25, b.z + sz * (b.d / 2 + 0.25), 0.08, 2.5, 0.08);
      const g = tiledBox(b.w + 0.6, 0.04, b.d + 1.1, TEX_SCALE.awning);
      g.rotateX(0.12); g.translate(b.x, 2.55, b.z);
      push(aw, g);
      // goods on the counter
      for (let i = 0; i < 3; i++) boxC(i % 2 ? 'crate' : 'pot', b.x + (i - 1) * b.w * 0.3, b.h + 0.15, b.z, Math.min(0.5, b.w * 0.22), 0.24, Math.min(0.4, b.d * 0.5));
      continue;
    }
    if (b.m === 'brick') {
      boxC('sand', b.x, y0 + b.h / 2, b.z, b.w, b.h, b.d);
      boxC('sandDark', b.x, y0 + b.h + 0.1, b.z, b.w + 0.14, 0.2, b.d + 0.2);
      boxC('sandDark', b.x, 0.3, b.z, b.w + 0.1, 0.6, b.d + 0.1);
      continue;
    }
    if (b.m === 'concrete') {
      boxC(y0 > 1 ? 'grey' : 'mud', b.x, y0 + (b.h - 0.12) / 2, b.z, b.w, b.h - 0.12, b.d);
      boxC('sand', b.x, y0 + b.h - 0.06, b.z, b.w + 0.1, 0.12, b.d + 0.1);
      continue;
    }
    if (b.m === 'wood') {
      if (Math.min(b.w, b.d) < 0.6) { plankGate(put, b.x, y0, b.z, b.w, b.h, b.d); continue; }
      // some cover is cartons on a pallet instead of a crate: the tall blocks, and a few of the others
      if ((y0 === 0 || y0 === -(def.terrain?.depth ?? 0)) && (b.h > 2.1 || (b.h > 1.42 && Math.abs(Math.round(b.x * 3 + b.z * 5)) % 5 < 2))) { cartonStack(put, b.x, y0, b.z, b.w, b.h, b.d, Math.round(b.x * 31 + b.z * 17) + 999); continue; }
      if (extra) {
        const g = new RoundedBoxGeometry(b.w, b.h, b.d, 3, 0.035);
        g.translate(b.x, y0 + b.h / 2, b.z);
        push('crate', g);
      } else boxC('crate', b.x, y0 + b.h / 2, b.z, b.w, b.h, b.d);
      continue;
    }
    if (b.m === 'contBlue' || b.m === 'contGreen') { shippingContainer(put, b.x, y0, b.z, b.w, b.h, b.d, b.m === 'contGreen'); continue; }
    if (b.m === 'contRed') { cartonStack(put, b.x, y0, b.z, b.w, b.h, b.d, Math.round(b.x * 31 + b.z * 17) + 999); continue; }
    boxC('sand', b.x, y0 + b.h / 2, b.z, b.w, b.h, b.d);
  }

  // ---- barrels
  for (const [x, z] of def.barrels) {
    const y = floorAt(x, z);
    cyl('metal', x, y, z, 0.32, 0.95, extra ? 28 : 12);
    cyl('iron', x, y + 0.2, z, 0.335, 0.05, extra ? 28 : 12);
    cyl('iron', x, y + 0.8, z, 0.335, 0.05, extra ? 28 : 12);
    phys.add(new THREE.Vector3(x - 0.32, y, z - 0.32), new THREE.Vector3(x + 0.32, y + 0.95, z + 0.32), 1);
  }

  // ---- the map's own set pieces
  const spin: Kit['spin'] = (m, parts, x, y, z, v) => {
    const o = new THREE.Mesh(mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g)), mats[m]);
    o.position.set(x, y, z); o.receiveShadow = true; o.userData.staticShadow = false;
    spinners.push({ o, v });
    root.add(o);
  };
  const kit: Kit = {
    root, phys, extra, facades, box, boxC, cyl, push, windowAt, dressFacade, ground, spin,
    // thin things a map puts up itself (door leaves, sheets, boards) let bullets through
    block: (x0, y0, z0, x1, y1, z1, pen) => phys.add(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1), pen ?? (Math.min(x1 - x0, z1 - z0) < 0.35 ? 3 : 0)),
  };
  def.decor?.(kit);
  dresser.finish();
  // ---- marks on the ground: broken flagstones, drifts of grit, oil, wheel tracks
  {
    const R = rng(77), W = MAP.maxX - MAP.minX, H = MAP.maxZ - MAP.minZ;
    const kinds: [number, number, number][] = [[D.slabs, 3.4, 0.3], [D.grit, 2.2, 0.3], [D.drift, 5, 0.14], [D.oil, 2.2, 0.12]];
    for (let i = 0, n = 0; i < 900 && n < (extra ? 150 : 80); i++) {
      const x = MAP.minX + R() * W, z = MAP.minZ + R() * H;
      let q = R(), c = 0; while (c < kinds.length - 1 && (q -= kinds[c][2]) > 0) c++;
      const [cell, size] = kinds[c], s = size * (0.75 + R() * 0.6);
      const y = floorAt(x, z);
      if (def.terrain && [-0.5, 0.5].some((o) => floorAt(x + o * s, z) !== y || floorAt(x, z + o * s) !== y || def.terrain!.isWet(x, z))) continue;
      if (phys.overlap(x, y + 0.05, z, s * 0.42, 0.4)) continue;
      push('mark', toCell(new THREE.PlaneGeometry(s, s), cell).rotateX(-Math.PI / 2).rotateY(R() * 6.3).translate(x, y + 0.008 + (n % 5) * 0.001, z)); n++;
    }
    for (const [x0, z0, x1, z1] of def.roads ?? []) push('mark', toCell(new THREE.PlaneGeometry(0.9, 0.9), D.drain).rotateX(-Math.PI / 2).translate(x0 + (x1 - x0) * 0.4, 0.032, (z0 + z1) / 2 + 0.6));
  }

  // ---- overhead cables from the house rows to the lane walls, some with bulbs
  const bulbs: THREE.Vector3[] = [];
  for (const [xA, yA, zA, xB, yB, zB, sag, lit] of def.cables) {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(xA, yA, zA), new THREE.Vector3((xA + xB) / 2, (yA + yB) / 2 - sag, (zA + zB) / 2), new THREE.Vector3(xB, yB, zB)]);
    push('iron', new THREE.TubeGeometry(c, 24, 0.015, 5));
    if (lit) for (let t = 0.08; t < 0.95; t += 0.09) bulbs.push(c.getPoint(t).add(new THREE.Vector3(0, -0.08, 0)));
  }
  for (const p of bulbs) {
    const g = new THREE.SphereGeometry(0.05, 8, 6);
    g.translate(p.x, p.y, p.z);
    push('bulb', g);
  }

  // ---- merge static geometry per material: few draw calls keeps laptops happy
  // (the big ones in blocks of streets, so the half of the town behind you isn't drawn at all)
  for (const [m, geos] of buckets) {
    let verts = 0;
    for (const g of geos) verts += g.attributes.position.count;
    const parts = new Map<number, THREE.BufferGeometry[]>();
    for (const g of geos) {
      let id = 0;
      if (verts > 9000) {
        g.computeBoundingBox();
        const b = g.boundingBox!;
        id = Math.floor(((b.min.x + b.max.x) / 2 - MAP.minX) / 30) * 100 + Math.floor(((b.min.z + b.max.z) / 2 - MAP.minZ) / 40);
      }
      if (!parts.has(id)) parts.set(id, []);
      parts.get(id)!.push(g);
    }
    for (const part of parts.values()) {
      const mesh = new THREE.Mesh(mergeGeometries(part), mats[m]);
      mesh.castShadow = m !== 'glass' && m !== 'window' && m !== 'bulb' && m !== 'water' && m !== 'mark' && m !== 'grass' && m !== 'gravel' && m !== 'bed' && m !== 'floor';
      if (m === 'mark') mesh.renderOrder = 1;
      mesh.receiveShadow = true;
      root.add(mesh);
    }
    geos.forEach((g) => g.dispose());
  }

  // ---- extras: wall-base grime and loose stones (level 5)
  if (extra) {
    // stones and grit along curbs and wall bases
    // its own material copy: one shared by instanced and plain meshes rebuilds shader state every frame
    const rockMat = mats.sandDark.clone();
    (used.sandDark ??= []).push(rockMat);
    const rock = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), rockMat, 900); // tiny: low-poly, no shadow casting
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    let seed = 7;
    const bases = def.defs.filter((b) => b.m === 'brick' || b.m === 'house');
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < rock.count; i++) {
      const r = rnd();
      if (r < 0.6 || !bases.length) {
        const side = def.harbor || def.terrain || rnd() < 0.5 ? 1 : -1;
        const edge = side > 0 ? MAP.maxZ - SIDEWALK - 0.2 : MAP.minZ + SIDEWALK + 0.2;
        p.set(MAP.minX + rnd() * (MAP.maxX - MAP.minX), 0, edge - side * rnd() ** 2 * 2.5);
      } else {
        // along the foot of an inner wall or house
        const b = bases[Math.floor(rnd() * bases.length)];
        const near = rnd() < 0.5 ? 1 : -1, off = 0.15 + rnd() ** 2 * 1.5;
        if (rnd() < 0.5) p.set(b.x + (rnd() - 0.5) * b.w, 0, b.z + near * (b.d / 2 + off));
        else p.set(b.x + near * (b.w / 2 + off), 0, b.z + (rnd() - 0.5) * b.d);
        p.y = floorAt(p.x, p.z);
      }
      const s = 0.012 + rnd() ** 5 * 0.06;
      sc.set(s, s * 0.6, s);
      q.setFromEuler(e.set(rnd() * 3, rnd() * 3, rnd() * 3));
      m4.compose(p, q, sc);
      rock.setMatrixAt(i, m4);
    }
    rock.receiveShadow = true;
    root.add(rock);
  }

  // (no painted spawn zones: the tinted plane read as blue glowing boots wherever a soldier's
  // shadow fell on it; the buy-zone ring already marks spawn)

  // ---- site markings sprayed on the ground: the same worn mark as on the walls round the site
  for (const site of SITES) {
    const g = toCell(new THREE.PlaneGeometry(3.4, 3.4), site.id === 'A' ? D.siteA : D.siteB).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(site.x, floorAt(site.x, site.z) + 0.034, site.z);
    const p = new THREE.Mesh(g, mats.mark);
    p.receiveShadow = true;
    p.renderOrder = 2;
    root.add(p);
  }

  placeProps({ root, phys, facades, extra, curbH: CURB_H, sidewalk: SIDEWALK, map: MAP, layout: def.props, floorAt, park: !!def.terrain });
  root.add(buildSkyline(def, mats));
  mattTown(root, used);
  // rooftops are scenery: nobody climbs onto them, however good the crouch-jump
  for (const b of phys.boxes) {
    if (b.max.y > 3.3 && (b.max.x - b.min.x) * (b.max.z - b.min.z) > 9) phys.clips.push({ min: new THREE.Vector3(b.min.x, b.max.y - 0.3, b.min.z), max: new THREE.Vector3(b.max.x, 60, b.max.z) });
  }
  bakeLight(phys, MAP, SUN_DIR, new THREE.Color(0.62, 0.47, 0.31));
  const nav = new NavGrid(phys);
  // nobody starts a round inside a crate: a spawn point too close to anything moves to the nearest clear spot
  for (const list of [def.spawns.attack, def.spawns.defend]) for (const p of list) {
    if (!phys.overlap(p[0], 0.1, p[1], 0.5, 1.5)) continue;
    let best: [number, number] | null = null, bd = Infinity;
    for (let dx = -4; dx <= 4; dx += 0.5) for (let dz = -4; dz <= 4; dz += 0.5) {
      const x = p[0] + dx, z = p[1] + dz, d = Math.hypot(dx, dz);
      if (d < bd && nav.freeAt(x, z) && !phys.overlap(x, 0.1, z, 0.5, 1.5) && !list.some((q) => q !== p && Math.hypot(q[0] - x, q[1] - z) < 1.2)) { bd = d; best = [x, z]; }
    }
    if (best) [p[0], p[1]] = best;
  }
  return { group: root, world: phys, nav, materials: used, tick, facades };
}

/** Ground on two levels: streets, towpaths, the canal bed and its water, stairs, and the walls between. */
function buildTerrain(t: Terrain, phys: World, ground: Kit['ground'], box: Kit['box']) {
  const deep = -t.depth - 0.35, under = deep - 2;
  phys.bottom = deep;
  const solid = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, stair = false) => {
    phys.add(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
    if (stair) phys.boxes.at(-1)!.stair = true;
  };
  for (const [list, y, m] of [[t.high, 0, 'floor'], [t.low, -t.depth, 'floor'], [t.wet, deep, 'bed']] as const) for (const r of list) {
    ground(m, r, y);
    solid(r.x0, under, r.z0, r.x1, y, r.z1);
  }
  for (const r of t.wet) ground('water', r, t.water, 330, 150);
  // the lip where the towpath meets the water
  for (const r of t.wet) for (const [x0, z0, x1, z1, dx, dz] of [[r.x0, r.z1, r.x1, r.z1, 0, 0.1], [r.x0, r.z0, r.x1, r.z0, 0, -0.1], [r.x0, r.z0, r.x0, r.z1, -0.1, 0], [r.x1, r.z0, r.x1, r.z1, 0.1, 0]]) {
    const alongX = z0 === z1, n = Math.round((alongX ? x1 - x0 : z1 - z0) / 4);
    for (let i = 0; i < n; i++) {
      const x = alongX ? x0 + i * 4 : x0, z = alongX ? z0 : z0 + i * 4;
      if (Math.abs(t.floorAt((alongX ? x + 2 : x) + dx, (alongX ? z : z + 2) + dz) + t.depth) > 0.01) continue;
      if (alongX) { box('ashlar', x, deep, dz > 0 ? z : z - 0.5, 4, -deep - t.depth + 0.035, 0.5); } else box('ashlar', dx > 0 ? x : x - 0.5, deep, z, 0.5, -deep - t.depth + 0.035, 4);
    }
  }
  const N = Math.round(t.depth / 0.29);
  for (const s of t.stairs) {
    const len = s.dx ? s.x1 - s.x0 : s.z1 - s.z0, tread = len / N;
    for (let i = 0; i < N; i++) {
      const top = -t.depth * (i + 0.5) / N, a = i * tread;
      const [x0, x1] = s.dx ? (s.dx > 0 ? [s.x0 + a, s.x0 + a + tread] : [s.x1 - a - tread, s.x1 - a]) : [s.x0, s.x1];
      const [z0, z1] = s.dz ? (s.dz > 0 ? [s.z0 + a, s.z0 + a + tread] : [s.z1 - a - tread, s.z1 - a]) : [s.z0, s.z1];
      solid(x0, under, z0, x1, top, z1, true);
      box('ashlar', x0, -t.depth, z0, x1 - x0, top + t.depth, z1 - z0);
    }
  }
  for (const b of t.banks) {
    const L = b.a1 - b.a0, lo = b.wet ? deep : -t.depth;
    // facing of cut stone, a worn coping along the top, and a parapet where people walk above
    const put = (m: MatKey, from: number, thick: number, y: number, h: number) => {
      const p = b.out > 0 ? b.at + from : b.at - from - thick;
      if (b.axis === 'x') box(m, p, y, b.a0, thick, h, L); else box(m, b.a0, y, p, L, h, thick);
    };
    put('ashlar', -0.3, 0.32, lo, -lo);
    put('sandDark', -0.4, 0.5, -0.16, 0.2);
    if (!b.street) continue;
    put('ashlar', -0.4, 0.36, 0, 1.0); put('sandDark', -0.45, 0.46, 1.0, 0.12);
    const [p0, p1] = b.out > 0 ? [b.at - 0.4, b.at - 0.04] : [b.at + 0.04, b.at + 0.4];
    if (b.axis === 'x') solid(p0, 0, b.a0, p1, 1.12, b.a1); else solid(b.a0, 0, p0, b.a1, 1.12, p1);
  }
}

/** Everything but glass and water becomes matt, and everything reads the baked light. */
function mattTown(root: THREE.Group, used: Partial<Record<SurfaceKey, THREE.MeshStandardMaterial[]>>) {
  const swap = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const one = (m: THREE.Material) => {
      if (swap.has(m)) return swap.get(m)!;
      const s = m as THREE.MeshStandardMaterial;
      const out = s.isMeshStandardMaterial && s.roughness > 0.2 && !(s.roughnessMap && !s.normalMap && s.map) ? matt(s) : m;
      if (s.isMeshStandardMaterial) bakedLight(out);
      swap.set(m, out);
      return out;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(one) : one(mesh.material);
  });
  for (const list of Object.values(used)) list.forEach((m, i) => { list[i] = (swap.get(m) ?? m) as THREE.MeshStandardMaterial; });
}

/** Swap in a new texture set (after a quality change) without rebuilding geometry. */
export function applySurfaces(map: BuiltMap, S: SurfaceSet) {
  for (const [k, list] of Object.entries(map.materials) as [SurfaceKey, THREE.MeshStandardMaterial[]][]) {
    for (const m of list) {
      for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t && !Object.values(S).some((s) => s.map === t || s.normalMap === t || s.roughnessMap === t)) t.dispose();
      m.map = S[k].map; m.normalMap = S[k].normalMap; if (m.isMeshStandardMaterial) m.roughnessMap = S[k].roughnessMap;
      m.needsUpdate = true;
    }
  }
}

/** Rooftops, a bell tower and a dome beyond the walls. No collision; fog softens the far edge. */
function buildSkyline(def: MapDef, mats: Record<MatKey, THREE.MeshStandardMaterial>): THREE.Group {
  const g = new THREE.Group();
  const buckets = new Map<MatKey, THREE.BufferGeometry[]>();
  const add = (m: MatKey, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const b = tiledBox(w, h, d, TEX_SCALE[m] || 2);
    b.translate(x, y, z);
    const to = bucketOf(m);
    if (!buckets.has(to)) buckets.set(to, []);
    buckets.get(to)!.push(paintGeo(m, b.toNonIndexed()));
  };
  const ms: MatKey[] = def.terrain ? ['bricks', 'ashlar', 'bricks', 'cream'] : def.harbor ? ['white', 'ochre', 'grey', 'cream'] : ['grey', 'cream', 'mud', 'grey'];
  let k = 0;
  const row = (axis: 'x' | 'z', fixed: number, from: number, to: number) => {
    for (let t = from; t < to; t += 8 + (k % 3) * 2) {
      const w = 7 + (k % 3) * 2, h = 12 + ((k * 7) % 5) * 1.8;
      const [x, z] = axis === 'x' ? [t, fixed] : [fixed, t];
      const [bw, bd] = axis === 'x' ? [w, 8] : [8, w];
      add(ms[k % 4], bw, h, bd, x, h / 2, z);
      add('sandDark', bw + 0.5, 0.35, bd + 0.5, x, h + 0.17, z);
      // dark window holes on the side that shows above the roofs
      for (let i = 0; i < 4; i++) if ((k * 5 + i * 3) % 7 > 1) {
        const o = (i % 2 ? 1 : -1) * w * 0.24, y = h - 1.9 - Math.floor(i / 2) * 2.6, inn = (fixed > 0 ? -1 : 1) * 4.01;
        if (axis === 'x') add('iron', 0.8, 1.2, 0.04, x + o, y, z + inn); else add('iron', 0.04, 1.2, 0.8, x + inn, y, z + o);
      }
      k++;
    }
  };
  const { minX, maxX, minZ, maxZ } = def.bounds;
  row('x', maxZ + 14, minX - 11, maxX + 11);
  if (!def.harbor) row('x', minZ - 14, minX - 11, maxX + 11);
  row('z', maxX + 14, minZ - 12, maxZ + 12); row('z', minX - 14, minZ - 12, maxZ + 12);
  // bell tower and dome
  if (def.skyline.tower) {
    const [tx, tz] = def.skyline.tower;
    add('sand', 6, 28, 6, tx, 14, tz);
    add('sandDark', 6.8, 0.5, 6.8, tx, 28.25, tz);
    add('glass', 1, 3, 0.05, tx - 1.5, 22, tz - 3.03); add('glass', 1, 3, 0.05, tx + 1.5, 22, tz - 3.03);
  }
  if (def.skyline.dome) {
    const [qx, qz] = def.skyline.dome;
    add('cream', 14, 9, 14, qx, 4.5, qz);
    const d = new THREE.SphereGeometry(7, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    d.translate(qx, 9, qz);
    buckets.get('cream')!.push(paintGeo('cream', d.toNonIndexed()));
  }
  for (const [m, list] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(list), mats[m]);
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
}

/** 1m navigation grid with A* and line-of-sight path smoothing. */
export class NavGrid {
  readonly cell = 1;
  readonly w: number;
  readonly h: number;
  blocked: Uint8Array;
  /** Height of the ground under each cell, and whether it is part of a staircase. */
  private floor: Float32Array;
  private stair: Uint8Array;

  constructor(world: World) {
    this.w = Math.round((MAP.maxX - MAP.minX) / this.cell);
    this.h = Math.round((MAP.maxZ - MAP.minZ) / this.cell);
    this.blocked = new Uint8Array(this.w * this.h);
    this.floor = new Float32Array(this.w * this.h);
    this.stair = new Uint8Array(this.w * this.h);
    const pad = 0.5;
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const x = MAP.minX + (i + 0.5) * this.cell;
        const z = MAP.minZ + (j + 0.5) * this.cell;
        const y = this.floor[j * this.w + i] = floorAt(x, z);
        this.stair[j * this.w + i] = CURRENT.terrain?.stairs.some((s) => x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) ? 1 : 0;
        for (const b of world.boxes) {
          if (b.stair || b.max.y <= y + 0.5 || b.min.y > y + 1.8) continue; // floor, or overhead
          if (x > b.min.x - pad && x < b.max.x + pad && z > b.min.z - pad && z < b.max.z + pad) {
            this.blocked[j * this.w + i] = 1;
            break;
          }
        }
      }
    }
  }

  toCell(x: number, z: number): [number, number] {
    return [
      Math.max(0, Math.min(this.w - 1, Math.floor((x - MAP.minX) / this.cell))),
      Math.max(0, Math.min(this.h - 1, Math.floor((z - MAP.minZ) / this.cell))),
    ];
  }

  center(i: number, j: number): THREE.Vector3 {
    return new THREE.Vector3(MAP.minX + (i + 0.5) * this.cell, this.floor[j * this.w + i], MAP.minZ + (j + 0.5) * this.cell);
  }

  free(i: number, j: number) {
    return i >= 0 && j >= 0 && i < this.w && j < this.h && !this.blocked[j * this.w + i];
  }

  /** Can a body walk between two neighbouring cells: about level, or both on the same stairs. */
  private link(a: number, b: number) {
    const d = Math.abs(this.floor[a] - this.floor[b]);
    return d <= 0.6 || (d <= 1.25 && this.stair[a] === 1 && this.stair[b] === 1);
  }

  freeAt(x: number, z: number) { return this.free(Math.floor((x - MAP.minX) / this.cell), Math.floor((z - MAP.minZ) / this.cell)); }

  nearestFree(i: number, j: number): [number, number] {
    if (this.free(i, j)) return [i, j];
    for (let r = 1; r < 6; r++)
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++)
          if (this.free(i + di, j + dj)) return [i + di, j + dj];
    return [i, j];
  }

  /** The clear cell whose middle is closest to a point. Going by cell order instead could pick one on the far side of a corner. */
  private nearestTo(x: number, z: number): [number, number] {
    const [i, j] = this.toCell(x, z);
    if (this.free(i, j)) return [i, j];
    let best: [number, number] | null = null, bd = Infinity;
    for (let r = 1; r < 6 && !best; r++)
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++) {
          if (!this.free(i + di, j + dj)) continue;
          const d = (MAP.minX + i + di + 0.5 - x) ** 2 + (MAP.minZ + j + dj + 0.5 - z) ** 2;
          if (d < bd) { bd = d; best = [i + di, j + dj]; }
        }
    return best ?? [i, j];
  }

  /** Walkable straight line between two cells (grid supercover sample). */
  walkLine(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.35);
    let [pi, pj] = this.toCell(a.x, a.z);
    for (let s = 1; s <= steps; s++) {
      const [i, j] = this.toCell(a.x + (dx * s) / steps, a.z + (dz * s) / steps);
      if (s < steps && !this.free(i, j)) return false;
      // two blocks that touch corner to corner leave no gap a body fits through
      if (i !== pi && j !== pj && (!this.free(pi, j) || !this.free(i, pj))) return false;
      if ((i !== pi || j !== pj) && !this.link(pj * this.w + pi, j * this.w + i)) return false;
      pi = i; pj = j;
    }
    return true;
  }

  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    const [si, sj] = this.nearestTo(from.x, from.z);
    const [ti, tj] = this.nearestTo(to.x, to.z);
    const W = this.w, N = W * this.h;
    const start = sj * W + si, goal = tj * W + ti;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = new MinHeap();
    const hf = (n: number) => {
      const dx = Math.abs((n % W) - ti), dz = Math.abs(Math.floor(n / W) - tj);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    g[start] = 0;
    heap.push(start, hf(start));
    let found = false;
    while (heap.size) {
      const cur = heap.pop();
      if (cur === goal) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const ci = cur % W, cj = (cur - ci) / W;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (!this.free(ni, nj)) continue;
          if (di && dj && (!this.free(ci + di, cj) || !this.free(ci, cj + dj))) continue; // no corner cutting
          const n = nj * W + ni;
          if (!this.link(cur, n)) continue;
          const ng = g[cur] + (di && dj ? 1.414 : 1);
          if (ng < g[n]) { g[n] = ng; came[n] = cur; heap.push(n, ng + hf(n)); }
        }
      }
    }
    if (!found) return [to.clone()];
    const raw: THREE.Vector3[] = [];
    for (let n = goal; n !== -1; n = came[n]) raw.push(this.center(n % W, Math.floor(n / W)));
    raw.reverse();
    raw[raw.length - 1] = new THREE.Vector3(to.x, floorAt(to.x, to.z), to.z);
    // string pulling
    const out: THREE.Vector3[] = [];
    let anchor = new THREE.Vector3(from.x, 0, from.z);
    let k = 0;
    while (k < raw.length) {
      let far = k;
      for (let m = raw.length - 1; m > k; m--) {
        if (this.walkLine(anchor, raw[m])) { far = m; break; }
      }
      out.push(raw[far]);
      anchor = raw[far];
      k = far + 1;
    }
    return out;
  }
}

class MinHeap {
  private ids: number[] = [];
  private pri: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, p: number) {
    const ids = this.ids, pri = this.pri;
    let i = ids.length;
    ids.push(id); pri.push(p);
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (pri[par] <= p) break;
      ids[i] = ids[par]; pri[i] = pri[par];
      i = par;
    }
    ids[i] = id; pri[i] = p;
  }
  pop(): number {
    const ids = this.ids, pri = this.pri;
    const top = ids[0];
    const lid = ids.pop()!, lp = pri.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && pri[c + 1] < pri[c]) c++;
        if (pri[c] >= lp) break;
        ids[i] = ids[c]; pri[i] = pri[c];
        i = c;
      }
      ids[i] = lid; pri[i] = lp;
    }
    return top;
  }
}
