import * as THREE from 'three';
import { placeProps } from './props';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { World } from './physics';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SurfaceSet } from './textures';
import type { SurfaceKey } from './texgen';

/**
 * "Sunhold": an original three-lane sun-baked town map. Attackers spawn west, defenders east.
 * Everything is boxes so collision, line of sight and navigation stay cheap.
 */

export const MAP = { minX: -44, maxX: 44, minZ: -30, maxZ: 30 };

type Mat = 'outer' | 'brick' | 'concrete' | 'wood' | 'contBlue' | 'contRed' | 'contGreen' | 'metal';

interface BoxDef { x: number; z: number; w: number; d: number; h: number; m: Mat; y?: number }

const B = (x: number, z: number, w: number, d: number, h: number, m: Mat, y = 0): BoxDef => ({ x, z, w, d, h, m, y });

const DEFS: BoxDef[] = [
  // outer walls (brick base, plaster upper band with windows)
  B(0, MAP.maxZ + 0.5, 90, 1, 7.5, 'outer'),
  B(0, MAP.minZ - 0.5, 90, 1, 7.5, 'outer'),
  B(MAP.maxX + 0.5, 0, 1, 62, 7.5, 'outer'),
  B(MAP.minX - 0.5, 0, 1, 62, 7.5, 'outer'),

  // lane dividers (gap in the middle links the lanes)
  B(-15, 10, 22, 1, 5, 'brick'), B(15, 10, 22, 1, 5, 'brick'),
  B(-15, -10, 22, 1, 5, 'brick'), B(15, -10, 22, 1, 5, 'brick'),

  // mid
  B(0, 0, 6, 7, 3, 'concrete'),
  // spawn gates: block spawn-to-spawn sightlines
  B(-27, 0, 1, 10, 3.5, 'concrete'), B(27, 0, 1, 10, 3.5, 'concrete'),
  B(-10, 3, 1.6, 1.6, 0.8, 'wood'), B(-10, 3, 1, 1, 0.8, 'wood', 0.8),
  B(10, -3, 1.6, 1.6, 0.8, 'wood'), B(10, -3, 1, 1, 0.8, 'wood', 0.8),
  B(-18, -5, 3, 1.2, 1.2, 'concrete'), B(18, 5, 3, 1.2, 1.2, 'concrete'),
  B(0, 7.5, 1.4, 1.4, 1.4, 'wood'), B(0, -7.5, 1.4, 1.4, 1.4, 'wood'),

  // north lane
  B(-14, 22, 6, 6, 4, 'contGreen'),
  B(-22, 14, 1.5, 1.5, 1.5, 'wood'),
  B(-4, 16, 2, 2, 0.8, 'wood'), B(-3.4, 16.4, 1.2, 1.2, 1.2, 'wood', 0.8),
  B(6, 25, 10, 2.6, 2.8, 'contRed'),
  B(13, 16, 3, 7, 4, 'contBlue'),
  B(22, 22, 1.5, 1.5, 1.5, 'wood'), B(22, 20.5, 1.5, 1.5, 0.8, 'wood'),

  // south lane
  B(-20, -20, 4, 9, 4, 'contRed'),
  B(-8, -14, 1.5, 1.5, 1.5, 'wood'), B(-6.5, -14, 1.5, 1.5, 0.8, 'wood'),
  B(-2, -24, 2.6, 8, 2.8, 'contBlue'),
  B(10, -18, 2, 2, 0.8, 'wood'), B(10.5, -18.4, 1.2, 1.2, 1.2, 'wood', 0.8),
  B(18, -24, 8, 3, 3, 'contGreen'),
  B(24, -14, 1.5, 1.5, 1.5, 'wood'),

  // attacker spawn cover
  B(-34, 6, 2, 2, 1.2, 'wood'), B(-34, -6, 2, 2, 1.2, 'wood'),
  B(-30, 18, 4, 1, 1.2, 'concrete'), B(-30, -18, 4, 1, 1.2, 'concrete'),

  // defender side: low walls and stacks they hold behind
  B(32, 0, 1, 8, 1.2, 'concrete'),
  B(30, 16, 1, 6, 1.2, 'concrete'), B(30, -16, 1, 6, 1.2, 'concrete'),
  B(38, 10, 2, 2, 2, 'wood'), B(38, -10, 2, 2, 2, 'wood'),
  B(28, 26, 2.6, 6, 2.8, 'contBlue'), B(28, -26, 2.6, 6, 2.8, 'contRed'),
];

/** Barrels: [x, z, colorIndex]. Each gets a collision box. */
const BARRELS: [number, number, number][] = [
  [-8, 27.2, 0], [-7.3, 27.7, 1], [-8.7, 27.8, 0],
  [4, -27.2, 2], [4.7, -26.7, 2],
  [-6, -7.6, 1], [-5.3, -8.2, 0],
  [40, 16, 0], [40.7, 16.6, 2], [41, -17, 1], [24.5, 27.4, 0],
  [-41, 14, 2], [-40.4, 14.7, 0], [-41, -15, 1],
];

export const SPAWNS = {
  attack: [[-40, 0], [-40, 3], [-40, -3], [-38, 6.5], [-38, -6.5], [-42, 2], [-42, -2]] as [number, number][],
  defend: [[40, 0], [40, 3], [40, -3], [41, 6], [41, -6], [42, 2], [42, -2]] as [number, number][],
};

/** Charge sites the Breach team plants at. */
export const SITES = [
  { id: 'A', x: 35, z: 19.5, r: 4.5 },
  { id: 'B', x: 35, z: -19.5, r: 4.5 },
] as const;
export type Site = (typeof SITES)[number];

/** Lane routes for attackers (west to east). Points are XZ. */
export const LANES: [number, number][][] = [
  [[-30, 20], [-6, 18], [18, 22], [34, 20], [38, 6]], // north
  [[-24, 6], [-12, -2], [0, 5.1], [12, 2], [24, 6], [38, 0]], // mid
  [[-30, -20], [-10, -22], [8, -20], [22, -18], [34, -20], [38, -6]], // south
];

/** Spots defenders hold, each with the direction (XZ) they watch. */
export const HOLDS: { p: [number, number]; look: [number, number] }[] = [
  { p: [34, 3], look: [-1, 0] }, { p: [34, -3], look: [-1, 0] },
  { p: [32, 18], look: [-1, 0] }, { p: [36, 22], look: [-1, -0.2] },
  { p: [32, -18], look: [-1, 0] }, { p: [36, -22], look: [-1, 0.2] },
  { p: [24, 6], look: [-1, 0] }, { p: [24, -6], look: [-1, 0] },
  { p: [20, 14], look: [-1, 0] }, { p: [20, -14], look: [-1, 0] },
];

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
}

type MatKey = SurfaceKey | 'glass' | 'iron' | 'beam' | 'lamp' | 'pot' | 'leaf' | 'bulb';
const TEX_SCALE: Record<MatKey, number> = { sand: 2.4, sandDark: 2.4, cream: 4, red: 4, floor: 2.4, crate: 0, shutter: 0, door: 0, metal: 1, awning: 2, glass: 1, iron: 1, beam: 1, lamp: 1, pot: 1, leaf: 1, bulb: 1 };

const SIDEWALK = 1.7; // depth of the raised walkway along the north and south houses
const CURB_H = 0.22;

/**
 * Build the map in the level-5 look: weathered sandstone and plaster houses with
 * shuttered windows, cornices, beams, sidewalks, cables, scaffolding and loose stones.
 */
export function buildMap(S: SurfaceSet, extra = true): BuiltMap {
  const root = new THREE.Group();
  const phys = new World();
  const used: Partial<Record<SurfaceKey, THREE.MeshStandardMaterial[]>> = {};
  const texMat = (k: SurfaceKey, o: THREE.MeshStandardMaterialParameters = {}) => {
    const m = new THREE.MeshStandardMaterial({ map: S[k].map, normalMap: S[k].normalMap, roughnessMap: S[k].roughnessMap, roughness: 1, ...o });
    (used[k] ??= []).push(m);
    return m;
  };
  const mats: Record<MatKey, THREE.MeshStandardMaterial> = {
    sand: texMat('sand'), sandDark: texMat('sandDark'), cream: texMat('cream'), red: texMat('red'), floor: texMat('floor'),
    crate: texMat('crate'), shutter: texMat('shutter'), door: texMat('door'), metal: texMat('metal', { metalness: 0.6 }), awning: texMat('awning', { side: THREE.DoubleSide }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.08, metalness: 0.2 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.5, metalness: 0.8 }),
    beam: texMat('door', { color: 0x8a7060 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffc070, emissiveIntensity: 6 }),
    bulb: new THREE.MeshStandardMaterial({ color: 0xfff0c8, emissive: 0xffd890, emissiveIntensity: 5 }),
    pot: new THREE.MeshStandardMaterial({ color: 0xb4583a, roughness: 0.85 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x5a7f34, roughness: 0.9 }),
  };

  const buckets = new Map<MatKey, THREE.BufferGeometry[]>();
  const push = (m: MatKey, g: THREE.BufferGeometry) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv'].includes(k)) ng.deleteAttribute(k);
    if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2));
    if (!buckets.has(m)) buckets.set(m, []);
    buckets.get(m)!.push(ng);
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
  interface Facade { axis: 'x' | 'z'; face: number; out: 1 | -1; a0: number; a1: number; base: number; h: number; m: MatKey; floors: number }
  // put a thin slab against a facade: depth t from the face, along-span [s0, s0+len], height y..y+hh
  const slab = (f: Facade, m: MatKey, t: number, s0: number, len: number, y: number, hh: number) => {
    const p0 = f.out > 0 ? f.face : f.face - t;
    if (f.axis === 'x') box(m, p0, y, s0, t, hh, len);
    else box(m, s0, y, p0, len, hh, t);
  };
  const windowAt = (f: Facade, s: number, y: number, w = 1.1, h = 1.6, isDoor = false) => {
    const fr = 0.14;
    slab(f, isDoor ? 'door' : 'glass', 0.02, s - w / 2, w, y, h);
    slab(f, 'sandDark', 0.1, s - w / 2 - fr, w + 2 * fr, y + h, fr); // lintel
    slab(f, 'sandDark', 0.08, s - w / 2 - fr, fr, y, h);
    slab(f, 'sandDark', 0.08, s + w / 2, fr, y, h);
    if (!isDoor) {
      slab(f, 'sandDark', 0.18, s - w / 2 - fr - 0.05, w + 2 * fr + 0.1, y - 0.1, 0.1); // sill
      slab(f, 'shutter', 0.06, s - w / 2 - fr - w / 2, w / 2, y, h); // open shutters
      slab(f, 'shutter', 0.06, s + w / 2 + fr, w / 2, y, h);
      if (y < 2.5) { // iron bars on ground-floor windows
        for (let b = s - w / 2 + 0.1; b < s + w / 2 - 0.05; b += 0.16) slab(f, 'iron', 0.12, b, 0.022, y, h);
        for (const by of [y + 0.08, y + h - 0.1]) slab(f, 'iron', 0.13, s - w / 2, w, by, 0.025);
      }
    }
  };
  const facades: Facade[] = [];
  const dressFacade = (f: Facade, k: number) => {
    const len = f.a1 - f.a0;
    const fh = f.h / f.floors;
    // windows and a door on the ground floor
    for (let f2 = 0; f2 < f.floors; f2++) {
      for (let s = f.a0 + 2.2; s < f.a1 - 1.5; s += 3.4) {
        const mid = Math.abs(s - (f.a0 + f.a1) / 2) < 1.8;
        if (f2 === 0 && mid) windowAt(f, s, f.base, 1.3, 2.3, true);
        else if (f2 > 0 || ((Math.round(s) * 7 + k) % 5) > 1) windowAt(f, s, f2 * fh + fh * 0.32, 1.1, Math.min(1.7, fh * 0.48));
      }
    }
    slab(f, 'sandDark', 0.12, f.a0, len, f.base, 0.7); // plinth
    for (let i = 1; i < f.floors; i++) slab(f, 'sandDark', 0.14, f.a0, len, fh * i - 0.12, 0.16); // string course
    slab(f, 'sandDark', 0.35, f.a0, len, f.h - 0.3, 0.3); // cornice
    slab(f, 'sandDark', 0.2, f.a0, len, f.h - 0.55, 0.25);
    if (f.m === 'sand') for (let s = f.a0 + 0.6; s < f.a1 - 0.3; s += 1.0) slab(f, 'beam', 0.45, s, 0.18, f.h - 0.85, 0.18); // beam ends
    for (const sc of [f.a0, f.a1 - 0.5]) for (let y = 0.7; y < f.h - 0.6; y += 0.6) // quoins
      slab(f, 'sand', 0.05, sc + (Math.floor(y / 0.6) % 2 ? 0 : 0.1) * (sc === f.a0 ? 1 : -1), 0.5, y, 0.55);
    // lantern
    const ls = (f.a0 + f.a1) / 2 + 2.2;
    slab(f, 'iron', 0.25, ls - 0.025, 0.05, 3.1, 0.05);
    const lp = f.face + f.out * 0.3;
    if (f.axis === 'x') boxC('lamp', lp, 2.95, ls, 0.16, 0.24, 0.16); else boxC('lamp', ls, 2.95, lp, 0.16, 0.24, 0.16);
    facades.push(f);
  };

  // ---- ground and sidewalks
  const fw = MAP.maxX - MAP.minX + 2, fd = MAP.maxZ - MAP.minZ + 2;
  const floorGeo = new THREE.PlaneGeometry(fw, fd);
  floorGeo.rotateX(-Math.PI / 2);
  const fuv = floorGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * fw / TEX_SCALE.floor, fuv.getY(i) * fd / TEX_SCALE.floor);
  const floor = new THREE.Mesh(floorGeo, mats.floor);
  floor.receiveShadow = true;
  root.add(floor);
  phys.add(new THREE.Vector3(MAP.minX - 5, -2, MAP.minZ - 5), new THREE.Vector3(MAP.maxX + 5, 0, MAP.maxZ + 5));
  for (const side of [1, -1]) {
    const z0 = side > 0 ? MAP.maxZ - SIDEWALK : MAP.minZ;
    box('floor', MAP.minX, 0, z0, MAP.maxX - MAP.minX, CURB_H, SIDEWALK);
    box('sandDark', MAP.minX, 0, side > 0 ? z0 - 0.2 : z0 + SIDEWALK, MAP.maxX - MAP.minX, CURB_H + 0.02, 0.2);
    phys.add(new THREE.Vector3(MAP.minX, 0, side > 0 ? z0 - 0.2 : z0), new THREE.Vector3(MAP.maxX, CURB_H + 0.02, side > 0 ? MAP.maxZ : z0 + SIDEWALK + 0.2));
  }

  // ---- map blocks
  let k = 0;
  const houseMats: MatKey[] = ['sand', 'cream', 'red', 'sand', 'cream'];
  for (const b of DEFS) {
    const y0 = b.y ?? 0;
    phys.add(new THREE.Vector3(b.x - b.w / 2, y0, b.z - b.d / 2), new THREE.Vector3(b.x + b.w / 2, y0 + b.h, b.z + b.d / 2));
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
        if (long) box(m, c0, h, out > 0 ? face - 0.25 : face, seg, 0.7, 0.25);
        else box(m, out > 0 ? face - 0.25 : face, h, c0, 0.25, 0.7, seg);
        dressFacade({ axis: long ? 'z' : 'x', face, out, a0: c0, a1: c0 + seg, base, h, m, floors }, k);
        s += seg;
        k++;
      }
      continue;
    }
    if (b.m === 'brick') {
      boxC('sand', b.x, y0 + b.h / 2, b.z, b.w, b.h, b.d);
      boxC('sandDark', b.x, y0 + b.h + 0.1, b.z, b.w + 0.14, 0.2, b.d + 0.2);
      boxC('sandDark', b.x, 0.3, b.z, b.w + 0.1, 0.6, b.d + 0.1);
      continue;
    }
    if (b.m === 'concrete') {
      boxC('sandDark', b.x, y0 + (b.h - 0.12) / 2, b.z, b.w, b.h - 0.12, b.d);
      boxC('sand', b.x, y0 + b.h - 0.06, b.z, b.w + 0.1, 0.12, b.d + 0.1);
      continue;
    }
    if (b.m === 'wood') {
      if (extra) {
        const g = new RoundedBoxGeometry(b.w, b.h, b.d, 3, 0.035);
        g.translate(b.x, y0 + b.h / 2, b.z);
        push('crate', g);
      } else boxC('crate', b.x, y0 + b.h / 2, b.z, b.w, b.h, b.d);
      continue;
    }
    if (b.m.startsWith('cont')) {
      // small houses inside the yard, dressed on their long faces
      const m: MatKey = b.m === 'contRed' ? 'red' : b.m === 'contBlue' ? 'cream' : 'sand';
      boxC(m, b.x, y0 + b.h / 2, b.z, b.w, b.h, b.d);
      boxC('sandDark', b.x, b.h - 0.15, b.z, b.w + 0.5, 0.3, b.d + 0.5); // cornice
      boxC('sandDark', b.x, 0.35, b.z, b.w + 0.16, 0.7, b.d + 0.16); // plinth
      const long = b.w > b.d;
      for (const side of [-1, 1] as const) {
        const f: Facade = long
          ? { axis: 'z', face: b.z + side * b.d / 2, out: side, a0: b.x - b.w / 2, a1: b.x + b.w / 2, base: 0, h: b.h, m, floors: 1 }
          : { axis: 'x', face: b.x + side * b.w / 2, out: side, a0: b.z - b.d / 2, a1: b.z + b.d / 2, base: 0, h: b.h, m, floors: 1 };
        for (let s = f.a0 + 1.4; s < f.a1 - 1.2; s += 2.8) windowAt(f, s, Math.min(1.2, b.h - 1.6), 0.9, Math.min(1.3, b.h - 1.9));
      }
      continue;
    }
    boxC('sand', b.x, y0 + b.h / 2, b.z, b.w, b.h, b.d);
  }

  // ---- arches over the mid connectors (gap x -4..4 in the lane walls)
  for (const z of [10, -10]) {
    const s = new THREE.Shape();
    s.moveTo(-4, 1.8); s.lineTo(4, 1.8); s.lineTo(4, 0);
    s.absellipse(0, 0, 4, 1.25, 0, Math.PI, false);
    s.lineTo(-4, 1.8);
    const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: extra ? 32 : 16 });
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / TEX_SCALE.sand, uv.getY(i) / TEX_SCALE.sand);
    g.translate(0, 3.2, z - 0.5);
    push('sand', g);
    boxC('sandDark', 0, 5.1, z, 8.3, 0.2, 1.2);
    phys.add(new THREE.Vector3(-4, 4.45, z - 0.5), new THREE.Vector3(4, 5, z + 0.5));
  }

  // ---- barrels
  for (const [x, z] of BARRELS) {
    cyl('metal', x, 0, z, 0.32, 0.95, extra ? 28 : 12);
    cyl('iron', x, 0.2, z, 0.335, 0.05, extra ? 28 : 12);
    cyl('iron', x, 0.8, z, 0.335, 0.05, extra ? 28 : 12);
    phys.add(new THREE.Vector3(x - 0.32, 0, z - 0.32), new THREE.Vector3(x + 0.32, 0.95, z + 0.32));
  }

  // ---- awnings over some ground-floor doors on the north and south rows
  for (const f of facades) {
    if (f.axis !== 'z' || (Math.round(f.a0) & 3) !== 0) continue;
    const mid = (f.a0 + f.a1) / 2;
    const g = tiledBox(3.2, 0.05, 1.6, TEX_SCALE.awning);
    g.rotateX(f.out * 0.35);
    g.translate(mid, 3.1, f.face + f.out * 0.75);
    push('awning', g);
  }

  // ---- balcony on a south house, scaffolding on a north house
  {
    const f = facades.find((q) => q.axis === 'z' && q.out > 0 && q.m === 'cream' && q.floors === 3);
    if (f) {
      const zf = f.face;
      const x0 = (f.a0 + f.a1) / 2 - 2;
      box('sandDark', x0, 3.4, zf, 4, 0.15, 1.1);
      for (let x = x0 + 0.1; x <= x0 + 3.9; x += 0.25) box('iron', x, 3.55, zf + 1.0, 0.03, 1.0, 0.03);
      box('iron', x0, 4.53, zf + 0.98, 4, 0.05, 0.06);
    }
  }
  {
    const zf = MAP.maxZ; // north row face
    const xs = 10, xe = 22;
    for (let x = xs; x <= xe; x += 2) {
      cyl('metal', x, CURB_H, zf - 1.4, 0.04, 8.2, 10);
      cyl('metal', x, CURB_H, zf - 0.25, 0.04, 8.2, 10);
    }
    for (const y of [2.6, 5.2, 7.9]) {
      cyl('metal', (xs + xe) / 2, y, zf - 1.4, 0.035, xe - xs + 0.2, 8, 'x');
      cyl('metal', (xs + xe) / 2, y, zf - 0.25, 0.035, xe - xs + 0.2, 8, 'x');
      box('crate', xs - 0.05, y - 0.08, zf - 1.45, xe - xs + 0.1, 0.05, 1.25);
    }
    for (let x = xs; x < xe; x += 4) {
      const g = new THREE.CylinderGeometry(0.03, 0.03, 3.4, 8);
      g.rotateZ(0.65); g.translate(x + 1, 3.9, zf - 1.4);
      push('metal', g);
    }
    phys.add(new THREE.Vector3(xs - 0.1, 0, zf - 1.5), new THREE.Vector3(xe + 0.1, 8.5, zf));
  }

  // ---- overhead cables from the house rows to the lane walls, some with bulbs
  const bulbs: THREE.Vector3[] = [];
  for (const [x, zA, zB, sag, lit] of [[-20, 29.9, 10.5, 1.0, 1], [2, 29.9, 10.5, 1.2, 0], [20, 29.9, 10.5, 0.8, 1], [-14, -29.9, -10.5, 1.1, 1], [12, -29.9, -10.5, 0.9, 0], [32, -29.9, 29.9, 2.2, 1], [-34, 29.9, -29.9, 2.6, 0], [8, 29.9, 10.5, 1.4, 0], [-26, -29.9, -10.5, 1.0, 0], [26, 29.9, 10.5, 1.3, 0], [-2, -29.9, -10.5, 1.5, 0]] as [number, number, number, number, number][]) {
    const yA = 6.2, yB = Math.abs(zB) < 11 ? 5.0 : 6.2;
    const xB = Math.abs(zB) < 11 ? x + 1 : x + 2;
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(x, yA, zA), new THREE.Vector3((x + xB) / 2, (yA + yB) / 2 - sag, (zA + zB) / 2), new THREE.Vector3(xB, yB, zB)]);
    push('iron', new THREE.TubeGeometry(c, 24, 0.015, 5));
    if (lit) for (let t = 0.08; t < 0.95; t += 0.09) bulbs.push(c.getPoint(t).add(new THREE.Vector3(0, -0.08, 0)));
  }
  for (const p of bulbs) {
    const g = new THREE.SphereGeometry(0.05, 8, 6);
    g.translate(p.x, p.y, p.z);
    push('bulb', g);
  }

  // ---- merge static geometry per material: few draw calls keeps laptops happy
  for (const [m, geos] of buckets) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mats[m]);
    mesh.castShadow = m !== 'glass' && m !== 'bulb';
    mesh.receiveShadow = true;
    root.add(mesh);
    geos.forEach((g) => g.dispose());
  }

  // ---- extras: wall-base grime and loose stones (level 5)
  if (extra) {
    const c = document.createElement('canvas'); c.width = 4; c.height = 64;
    const g2 = c.getContext('2d')!;
    const gr = g2.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(60,40,20,0)'); gr.addColorStop(1, 'rgba(60,40,20,0.55)');
    g2.fillStyle = gr; g2.fillRect(0, 0, 4, 64);
    const gm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const grime = (x: number, z: number, len: number, rotY: number, y: number) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.2), gm);
      p.rotation.y = rotY;
      p.position.set(x, y + 0.6, z);
      root.add(p);
    };
    for (const f of facades) {
      const mid = (f.a0 + f.a1) / 2, len = f.a1 - f.a0, off = f.face + f.out * 0.13;
      if (f.axis === 'z') grime(mid, off, len, f.out > 0 ? 0 : Math.PI, f.base);
      else grime(off, mid, len, f.out > 0 ? Math.PI / 2 : -Math.PI / 2, f.base);
    }
    for (const b of DEFS) {
      if (b.m !== 'brick') continue;
      for (const side of [-1, 1]) grime(b.x, b.z + side * (b.d / 2 + 0.06), b.w, side > 0 ? 0 : Math.PI, 0);
    }
    // stones and grit along curbs and wall bases
    const rock = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mats.sandDark, 1800); // tiny: low-poly, no shadow casting
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < rock.count; i++) {
      const r = rnd();
      if (r < 0.6) {
        const side = rnd() < 0.5 ? 1 : -1;
        p.set(MAP.minX + rnd() * (MAP.maxX - MAP.minX), 0, side * (MAP.maxZ - SIDEWALK - 0.2 - rnd() ** 2 * 2.5));
      } else {
        const side = rnd() < 0.5 ? 1 : -1, near = rnd() < 0.5 ? 1 : -1;
        p.set((rnd() < 0.5 ? -1 : 1) * (4 + rnd() * 22), 0, side * (10 + near * (0.55 + rnd() ** 2 * 1.5)));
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

  // ---- team zones painted at each spawn
  const zone = (x: number, color: number) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(6, 14), new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
    p.rotation.x = -Math.PI / 2;
    p.position.set(x, 0.01, 0);
    p.receiveShadow = true;
    root.add(p);
  };
  zone(-40, 0x3d8bff);
  zone(40, 0xff8a3d);

  // ---- site markings: sprayed letter and ring, like a stencil on the dirt
  for (const site of SITES) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g2 = c.getContext('2d')!;
    g2.strokeStyle = 'rgba(214,92,30,0.85)'; g2.fillStyle = 'rgba(214,92,30,0.85)';
    g2.lineWidth = 9; g2.setLineDash([26, 10]);
    g2.beginPath(); g2.arc(128, 128, 112, 0, Math.PI * 2); g2.stroke();
    g2.font = 'bold 150px Arial'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillText(site.id, 128, 136);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(5, 5), new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3 }));
    p.rotation.x = -Math.PI / 2;
    p.rotation.z = -Math.PI / 2;
    p.position.set(site.x, 0.012, site.z);
    p.receiveShadow = true;
    root.add(p);
  }

  placeProps({ root, phys, facades, extra, curbH: CURB_H, sidewalk: SIDEWALK, map: MAP });
  root.add(buildSkyline(mats));
  return { group: root, world: phys, nav: new NavGrid(phys), materials: used };
}

/** Swap in a new texture set (after a quality change) without rebuilding geometry. */
export function applySurfaces(map: BuiltMap, S: SurfaceSet) {
  for (const [k, list] of Object.entries(map.materials) as [SurfaceKey, THREE.MeshStandardMaterial[]][]) {
    for (const m of list) {
      for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t && !Object.values(S).some((s) => s.map === t || s.normalMap === t || s.roughnessMap === t)) t.dispose();
      m.map = S[k].map; m.normalMap = S[k].normalMap; m.roughnessMap = S[k].roughnessMap;
      m.needsUpdate = true;
    }
  }
}

/** Rooftops, a bell tower and a dome beyond the walls. No collision; fog softens the far edge. */
function buildSkyline(mats: Record<MatKey, THREE.MeshStandardMaterial>): THREE.Group {
  const g = new THREE.Group();
  const buckets = new Map<MatKey, THREE.BufferGeometry[]>();
  const add = (m: MatKey, w: number, h: number, d: number, x: number, y: number, z: number) => {
    const b = tiledBox(w, h, d, TEX_SCALE[m] || 2);
    b.translate(x, y, z);
    const ng = b.toNonIndexed();
    if (!buckets.has(m)) buckets.set(m, []);
    buckets.get(m)!.push(ng);
  };
  const ms: MatKey[] = ['sand', 'cream', 'red', 'sandDark'];
  let k = 0;
  const row = (axis: 'x' | 'z', fixed: number, from: number, to: number) => {
    for (let t = from; t < to; t += 8 + (k % 3) * 2) {
      const w = 7 + (k % 3) * 2, h = 12 + ((k * 7) % 5) * 1.8;
      const [x, z] = axis === 'x' ? [t, fixed] : [fixed, t];
      const [bw, bd] = axis === 'x' ? [w, 8] : [8, w];
      add(ms[k % 4], bw, h, bd, x, h / 2, z);
      add('sandDark', bw + 0.5, 0.35, bd + 0.5, x, h + 0.17, z);
      k++;
    }
  };
  row('x', 44, -55, 55); row('x', -44, -55, 55);
  row('z', 58, -42, 42); row('z', -58, -42, 42);
  // bell tower and dome
  add('sand', 6, 28, 6, -30, 14, 52);
  add('sandDark', 6.8, 0.5, 6.8, -30, 28.25, 52);
  add('glass', 1, 3, 0.05, -31.5, 22, 48.97); add('glass', 1, 3, 0.05, -28.5, 22, 48.97);
  add('cream', 14, 9, 14, 30, 4.5, -56);
  {
    const d = new THREE.SphereGeometry(7, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    d.translate(30, 9, -56);
    const ng = d.toNonIndexed();
    buckets.get('cream')!.push(ng);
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

  constructor(world: World) {
    this.w = Math.round((MAP.maxX - MAP.minX) / this.cell);
    this.h = Math.round((MAP.maxZ - MAP.minZ) / this.cell);
    this.blocked = new Uint8Array(this.w * this.h);
    const pad = 0.5;
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const x = MAP.minX + (i + 0.5) * this.cell;
        const z = MAP.minZ + (j + 0.5) * this.cell;
        for (const b of world.boxes) {
          if (b.max.y <= 0.5 || b.min.y > 1.8) continue; // floor, or overhead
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
    return new THREE.Vector3(MAP.minX + (i + 0.5) * this.cell, 0, MAP.minZ + (j + 0.5) * this.cell);
  }

  free(i: number, j: number) {
    return i >= 0 && j >= 0 && i < this.w && j < this.h && !this.blocked[j * this.w + i];
  }

  nearestFree(i: number, j: number): [number, number] {
    if (this.free(i, j)) return [i, j];
    for (let r = 1; r < 6; r++)
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++)
          if (this.free(i + di, j + dj)) return [i + di, j + dj];
    return [i, j];
  }

  /** Walkable straight line between two cells (grid supercover sample). */
  walkLine(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.35);
    for (let s = 1; s < steps; s++) {
      const [i, j] = this.toCell(a.x + (dx * s) / steps, a.z + (dz * s) / steps);
      if (!this.free(i, j)) return false;
    }
    return true;
  }

  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    const [si, sj] = this.nearestFree(...this.toCell(from.x, from.z));
    const [ti, tj] = this.nearestFree(...this.toCell(to.x, to.z));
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
          const ng = g[cur] + (di && dj ? 1.414 : 1);
          if (ng < g[n]) { g[n] = ng; came[n] = cur; heap.push(n, ng + hf(n)); }
        }
      }
    }
    if (!found) return [to.clone()];
    const raw: THREE.Vector3[] = [];
    for (let n = goal; n !== -1; n = came[n]) raw.push(this.center(n % W, Math.floor(n / W)));
    raw.reverse();
    raw[raw.length - 1] = new THREE.Vector3(to.x, 0, to.z);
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
