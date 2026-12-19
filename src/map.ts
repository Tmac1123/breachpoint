import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { World } from './physics';
import { makeSurfaces, PbrSet, spriteTex } from './textures';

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
  [-8, 27.6, 0], [-7.3, 28.3, 1], [-8.7, 28.4, 0],
  [4, -28, 2], [4.7, -27.4, 2],
  [-6, -7.6, 1], [-5.3, -8.2, 0],
  [40, 16, 0], [40.7, 16.6, 2], [41, -17, 1], [24.5, 28, 0],
  [-41, 14, 2], [-40.4, 14.7, 0], [-41, -15, 1],
];

export const SPAWNS = {
  attack: [[-40, 0], [-40, 3], [-40, -3], [-38, 6.5], [-38, -6.5], [-42, 2], [-42, -2]] as [number, number][],
  defend: [[40, 0], [40, 3], [40, -3], [41, 6], [41, -6], [42, 2], [42, -2]] as [number, number][],
};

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
}

/** Building tints for stucco blocks (the old container slots). */
const TINT: Record<'contBlue' | 'contRed' | 'contGreen', number> = { contRed: 0xe0806a, contBlue: 0xf0cf98, contGreen: 0xfff1dc };

function stripeTex(a: string, b: string) {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 8;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(i * 8, 0, 8, 8); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildMap(): BuiltMap {
  const S = makeSurfaces(512, 8);
  const world = new THREE.Group();
  const phys = new World();
  const std = (set: PbrSet, extra: THREE.MeshStandardMaterialParameters = {}) =>
    new THREE.MeshStandardMaterial({ map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap, ...extra });

  const mats = {
    ground: std(S.paving, { normalScale: new THREE.Vector2(0.9, 0.9) }),
    stone: std(S.sandstone),
    stucco: std(S.stucco, { color: 0xfff4e2 }),
    stuccoRed: std(S.stucco, { color: TINT.contRed }),
    stuccoOchre: std(S.stucco, { color: TINT.contBlue }),
    stuccoCream: std(S.stucco, { color: TINT.contGreen }),
    trimStone: std(S.sandstone, { color: 0xf4e6cc }),
    wood: std(S.wood),
    shutter: new THREE.MeshStandardMaterial({ color: 0x3f7a7c, roughness: 0.7, map: S.wood.map, normalMap: S.wood.normalMap }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x2a2826, metalness: 0.75, roughness: 0.5 }),
    window: new THREE.MeshStandardMaterial({ color: 0x15191d, metalness: 0.3, roughness: 0.15 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff2d0, emissive: 0xffd9a0, emissiveIntensity: 2.2 }),
    pot: new THREE.MeshStandardMaterial({ color: 0xb4583a, roughness: 0.85 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x4f7a32, roughness: 0.9 }),
    awningA: new THREE.MeshStandardMaterial({ map: stripeTex('#c8452f', '#f1e6d2'), roughness: 0.9, side: THREE.DoubleSide }),
    awningB: new THREE.MeshStandardMaterial({ map: stripeTex('#2f6a8a', '#f1e6d2'), roughness: 0.9, side: THREE.DoubleSide }),
  };
  const contMat = { contRed: mats.stuccoRed, contBlue: mats.stuccoOchre, contGreen: mats.stuccoCream };

  const geos = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const put = (m: THREE.Material, g: THREE.BufferGeometry) => {
    if (!geos.has(m)) geos.set(m, []);
    geos.get(m)!.push(g);
  };
  const boxAt = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, tex = 2) => {
    const g = tiledBox(w, h, d, tex);
    g.translate(x, y, z);
    put(m, g);
  };

  /** Window with sill, frame and two shutters, on a face pointing along +normal. */
  const windowAt = (x: number, y: number, z: number, nx: number, nz: number, w = 1.1, h = 1.4) => {
    const alongX = nz !== 0; // face is perpendicular to z, so the window spans x
    const o = 0.03;
    const sx = alongX ? w : 0.08, sz = alongX ? 0.08 : w;
    boxAt(mats.window, alongX ? w : 0.04, h, alongX ? 0.04 : w, x + nx * o, y, z + nz * o, 1);
    boxAt(mats.trimStone, sx + 0.2, 0.1, sz + 0.2, x + nx * 0.08, y - h / 2 - 0.05, z + nz * 0.08, 1); // sill
    boxAt(mats.trimStone, alongX ? w + 0.24 : 0.06, 0.12, alongX ? 0.06 : w + 0.24, x + nx * 0.05, y + h / 2 + 0.06, z + nz * 0.05, 1); // lintel
    for (const side of [-1, 1]) {
      const off = side * (w / 2 + w * 0.27);
      boxAt(mats.shutter, alongX ? w * 0.5 : 0.05, h, alongX ? 0.05 : w * 0.5, x + (alongX ? off : nx * 0.06), y, z + (alongX ? nz * 0.06 : off), 1);
    }
  };

  // ground
  const fw = MAP.maxX - MAP.minX + 2, fd = MAP.maxZ - MAP.minZ + 2;
  const floorGeo = new THREE.PlaneGeometry(fw, fd);
  floorGeo.rotateX(-Math.PI / 2);
  const fuv = floorGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * fw / 5, fuv.getY(i) * fd / 5);
  const floor = new THREE.Mesh(floorGeo, mats.ground);
  floor.receiveShadow = true;
  world.add(floor);
  phys.add(new THREE.Vector3(MAP.minX - 5, -2, MAP.minZ - 5), new THREE.Vector3(MAP.maxX + 5, 0, MAP.maxZ + 5));

  for (const b of DEFS) {
    const y0 = b.y ?? 0;
    phys.add(new THREE.Vector3(b.x - b.w / 2, y0, b.z - b.d / 2), new THREE.Vector3(b.x + b.w / 2, y0 + b.h, b.z + b.d / 2));
    if (b.m === 'outer') {
      // town houses lining the yard: stone base, stucco above, windows with shutters
      const split = 2.4;
      const long = b.w > b.d;
      const len = long ? b.w : b.d;
      const inward = long ? -Math.sign(b.z) : -Math.sign(b.x);
      const nx = long ? 0 : inward, nz = long ? inward : 0;
      const th = long ? b.d : b.w; // wall thickness
      boxAt(mats.stone, b.w, split, b.d, b.x, split / 2, b.z, 3);
      // split the upper band into house fronts of different colours and heights
      const fronts = [mats.stucco, mats.stuccoOchre, mats.stuccoCream, mats.stuccoRed];
      let t = -len / 2, k = Math.abs(Math.round(b.x + b.z));
      while (t < len / 2 - 0.01) {
        const seg = Math.min(len / 2 - t, 9 + ((k * 5) % 4) * 2);
        const top = b.h + ((k * 3) % 3) * 0.9;
        const cx = long ? b.x + t + seg / 2 : b.x, cz = long ? b.z : b.z + t + seg / 2;
        const [sw, sd] = long ? [seg, th] : [th, seg];
        boxAt(fronts[k % 4], sw, top - split, sd, cx, split + (top - split) / 2, cz, 3);
        boxAt(mats.trimStone, sw + (long ? 0 : 0.3), 0.22, sd + (long ? 0.3 : 0), cx, top + 0.11, cz, 2); // cornice
        for (let wpos = 2; wpos < seg - 1.5; wpos += 3.2) {
          const along = t + wpos;
          const wx = long ? b.x + along : b.x + inward * (th / 2), wz = long ? b.z + inward * (th / 2) : b.z + along;
          windowAt(wx, 4.4, wz, nx, nz);
          if (top > 8) windowAt(wx, 7.2, wz, nx, nz);
        }
        t += seg;
        k++;
      }
      boxAt(mats.trimStone, b.w + 0.16, 0.16, b.d + 0.16, b.x, split, b.z, 2); // string course
      // lanterns
      for (let s = -len / 2 + 8; s <= len / 2 - 8; s += 15) {
        const lx = long ? b.x + s + 1.6 : b.x + inward * (th / 2 + 0.25);
        const lz = long ? b.z + inward * (th / 2 + 0.25) : b.z + s + 1.6;
        boxAt(mats.darkMetal, long ? 0.08 : 0.5, 0.08, long ? 0.5 : 0.08, lx, 3.2, lz, 1);
        const hx = long ? lx : lx + inward * 0.25, hz = long ? lz + inward * 0.25 : lz;
        boxAt(mats.darkMetal, 0.26, 0.4, 0.26, hx, 3.0, hz, 1);
        boxAt(mats.lamp, 0.2, 0.3, 0.2, hx, 3.0, hz, 1);
      }
      continue;
    }
    if (b.m === 'brick') {
      boxAt(mats.stone, b.w, b.h, b.d, b.x, y0 + b.h / 2, b.z, 3);
      boxAt(mats.trimStone, b.w + 0.12, 0.2, b.d + 0.2, b.x, y0 + b.h + 0.1, b.z, 2); // coping
      continue;
    }
    if (b.m === 'concrete') {
      // low walls and planters: stucco with a stone cap
      boxAt(mats.stucco, b.w, b.h - 0.12, b.d, b.x, y0 + (b.h - 0.12) / 2, b.z, 3);
      boxAt(mats.trimStone, b.w + 0.1, 0.12, b.d + 0.1, b.x, y0 + b.h - 0.06, b.z, 2);
      continue;
    }
    if (b.m === 'wood') {
      boxAt(mats.wood, b.w, b.h, b.d, b.x, y0 + b.h / 2, b.z, 0);
      continue;
    }
    if (b.m.startsWith('cont')) {
      // small buildings: stucco body, stone plinth, cornice, shuttered windows on the long faces
      const m = contMat[b.m as 'contRed'];
      boxAt(m, b.w, b.h, b.d, b.x, y0 + b.h / 2, b.z, 3);
      boxAt(mats.stone, b.w + 0.08, 0.5, b.d + 0.08, b.x, 0.25, b.z, 3);
      boxAt(mats.trimStone, b.w + 0.3, 0.2, b.d + 0.3, b.x, y0 + b.h + 0.1, b.z, 2);
      if (b.h >= 2.8) {
        const long = b.w > b.d;
        const len = long ? b.w : b.d;
        for (const side of [-1, 1]) {
          for (let s = -len / 2 + 1.6; s <= len / 2 - 1.6; s += 3) {
            const wx = long ? b.x + s : b.x + side * (b.w / 2), wz = long ? b.z + side * (b.d / 2) : b.z + s;
            windowAt(wx, Math.min(b.h - 1, 2.2), wz, long ? 0 : side, long ? side : 0, 0.9, 1.1);
          }
        }
      }
      continue;
    }
    boxAt(mats.stone, b.w, b.h, b.d, b.x, y0 + b.h / 2, b.z, 2);
  }

  // arches over the two mid connectors (gap x -4..4 in the lane walls)
  const archShape = new THREE.Shape();
  archShape.moveTo(-4, 1.8); archShape.lineTo(4, 1.8); archShape.lineTo(4, 0);
  archShape.absellipse(0, 0, 4, 1.25, 0, Math.PI, false);
  archShape.lineTo(-4, 1.8);
  for (const z of [10, -10]) {
    const g = new THREE.ExtrudeGeometry(archShape, { depth: 1, bevelEnabled: false, curveSegments: 16 });
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, uv.getY(i) / 3);
    g.translate(0, 3.2, z - 0.5);
    put(mats.stone, g);
    boxAt(mats.trimStone, 8.3, 0.2, 1.2, 0, 5.1, z, 2);
    phys.add(new THREE.Vector3(-4, 4.45, z - 0.5), new THREE.Vector3(4, 5, z + 0.5));
  }

  // barrels (instanced: one draw call per color)
  const barrelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.9, 16);
  barrelGeo.translate(0, 0.45, 0);
  const ringGeo = new THREE.CylinderGeometry(0.315, 0.315, 0.05, 16);
  const barrelMats = [0x6b4a2b, 0x5a3c22, 0x7a5532].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, map: S.wood.map, normalMap: S.wood.normalMap }));
  for (let ci = 0; ci < 3; ci++) {
    const list = BARRELS.filter((b) => b[2] === ci);
    const inst = new THREE.InstancedMesh(barrelGeo, barrelMats[ci], list.length);
    const m4 = new THREE.Matrix4();
    list.forEach(([x, z], i) => {
      m4.makeRotationY(x * 7.1 + z);
      m4.setPosition(x, 0, z);
      inst.setMatrixAt(i, m4);
      for (const y of [0.15, 0.75]) {
        const r = ringGeo.clone();
        r.translate(x, y, z);
        put(mats.darkMetal, r);
      }
    });
    inst.castShadow = inst.receiveShadow = true;
    world.add(inst);
  }
  for (const [x, z] of BARRELS) phys.add(new THREE.Vector3(x - 0.3, 0, z - 0.3), new THREE.Vector3(x + 0.3, 0.9, z + 0.3));

  // potted plants along walls (decor, small collision)
  for (const [x, z] of [[-20, 29.3], [-2, 29.3], [16, 29.3], [-18, -29.3], [2, -29.3], [43.3, 20], [-43.3, -22], [-26, 9.3], [26, -9.3]]) {
    const pot = new THREE.CylinderGeometry(0.32, 0.24, 0.6, 12);
    pot.translate(x, 0.3, z);
    put(mats.pot, pot);
    const bush = new THREE.IcosahedronGeometry(0.5, 1);
    bush.scale(1, 0.9, 1);
    bush.translate(x, 0.95, z);
    put(mats.leaf, bush);
    phys.add(new THREE.Vector3(x - 0.32, 0, z - 0.32), new THREE.Vector3(x + 0.32, 0.6, z + 0.32));
  }

  // pallets on the ground (decor, below step height)
  for (const [x, z, r] of [[-25, 26, 0.2], [15, -28, 1.4], [-36, 25, 0.6], [36, -25, 2.1], [-12, -27, 0.1]]) {
    for (const dz of [-0.45, 0, 0.45]) {
      const g = new THREE.BoxGeometry(1.2, 0.1, 0.12);
      g.translate(0, 0.05, dz); g.rotateY(r); g.translate(x, 0, z);
      put(mats.wood, g);
    }
    for (const dz of [-0.5, -0.25, 0, 0.25, 0.5]) {
      const g = new THREE.BoxGeometry(0.16, 0.03, 1.2);
      g.translate(dz * 2, 0.115, 0); g.rotateY(r); g.translate(x, 0, z);
      put(mats.wood, g);
    }
  }

  // striped awnings over a few windows on the outer houses
  for (const [x, z, m] of [[-30, 29.9, 0], [-6, 29.9, 1], [20, 29.9, 0], [-14, -29.9, 1], [10, -29.9, 0], [34, -29.9, 1]] as [number, number, number][]) {
    const g = new THREE.PlaneGeometry(3, 1.3);
    const inward = -Math.sign(z);
    g.rotateX(-Math.PI / 2 + inward * -0.5);
    g.translate(x, 3.6, z + inward * 0.55);
    put(m ? mats.awningB : mats.awningA, g);
  }

  // merge static geometry per material: few draw calls keeps laptops happy
  for (const [m, list] of geos) {
    const mesh = new THREE.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))), m);
    mesh.castShadow = m !== mats.window && m !== mats.lamp;
    mesh.receiveShadow = true;
    world.add(mesh);
    list.forEach((g) => g.dispose());
  }

  // team zones painted at each spawn
  const zone = (x: number, color: number) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(6, 14), new THREE.MeshStandardMaterial({ color, transparent: true, opacity: 0.2, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
    p.rotation.x = -Math.PI / 2;
    p.position.set(x, 0.01, 0);
    p.receiveShadow = true;
    world.add(p);
  };
  zone(-40, 0x3d8bff);
  zone(40, 0xff8a3d);

  world.add(buildSkyline(mats));
  return { group: world, world: phys, nav: new NavGrid(phys) };
}

/** Town rooftops, a bell tower with scaffolding, and clouds. No collision; fog softens the far edge. */
function buildSkyline(mats: Record<string, THREE.Material>): THREE.Group {
  const g = new THREE.Group();
  const geos = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const add = (m: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, tex = 4) => {
    const b = tiledBox(w, h, d, tex);
    b.translate(x, y, z);
    if (!geos.has(m)) geos.set(m, []);
    geos.get(m)!.push(b);
  };
  const tints = [mats.stucco, mats.stuccoOchre, mats.stuccoCream, mats.stuccoRed];
  // rows of houses behind every wall
  let k = 0;
  const row = (axis: 'x' | 'z', fixed: number, from: number, to: number, depth: number) => {
    for (let t = from; t < to; t += 7 + (k % 3) * 2) {
      const w = 6 + (k % 3) * 2, h = 9 + ((k * 7) % 5) * 1.6;
      const [x, z] = axis === 'x' ? [t, fixed] : [fixed, t];
      const [bw, bd] = axis === 'x' ? [w, depth] : [depth, w];
      add(tints[k % 4], bw, h, bd, x, h / 2, z, 3);
      add(mats.trimStone, bw + 0.4, 0.3, bd + 0.4, x, h + 0.15, z, 2);
      k++;
    }
  };
  row('x', 36, -50, 50, 8); row('x', -36, -50, 50, 8);
  row('z', 51, -36, 36, 10); row('z', -51, -36, 36, 10);
  // bell tower with scaffolding near the north-west corner
  const [tx, tz] = [-30, 40];
  add(mats.stuccoCream, 6, 22, 6, tx, 11, tz, 3);
  add(mats.trimStone, 6.6, 0.5, 6.6, tx, 22.25, tz, 2);
  add(mats.stuccoCream, 4, 5, 4, tx, 25, tz, 3);
  add(mats.stuccoRed, 4.6, 0.6, 4.6, tx, 27.8, tz, 2);
  for (let y = 2; y < 24; y += 3) add(mats.wood, 7.6, 0.12, 0.12, tx, y, tz - 3.9, 1);
  for (const dx of [-3.6, -1.2, 1.2, 3.6]) add(mats.wood, 0.12, 24, 0.12, tx + dx, 12, tz - 3.9, 1);
  for (let y = 2; y < 24; y += 3) add(mats.wood, 7.6, 0.06, 1.2, tx, y + 0.05, tz - 3.4, 1);
  for (const [m, list] of geos) {
    const mesh = new THREE.Mesh(mergeGeometries(list), m);
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  // clouds
  const cloudMat = new THREE.SpriteMaterial({ map: spriteTex('cloud'), transparent: true, depthWrite: false, fog: false, opacity: 0.85 });
  const R = (n: number) => Math.sin(n * 91.7) * 0.5 + 0.5;
  for (let i = 0; i < 12; i++) {
    const s = new THREE.Sprite(cloudMat);
    const a = (i / 12) * Math.PI * 2 + R(i) * 0.4;
    s.position.set(Math.cos(a) * 190, 70 + R(i + 3) * 40, Math.sin(a) * 190);
    s.scale.set(110 + R(i + 7) * 60, 45 + R(i + 9) * 20, 1);
    g.add(s);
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
