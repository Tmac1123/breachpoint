import * as THREE from 'three';
import { models, type PropId } from './assets';
import type { World } from './physics';
import { weather } from './weather';
import type { PropLayout } from './maps/types';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Facade info the map hands over so wall props line up with windows. */
export interface PropFacade { axis: 'x' | 'z'; face: number; out: 1 | -1; a0: number; a1: number; base: number; h: number; floors: number }

export interface PropCtx {
  root: THREE.Object3D;
  phys: World;
  facades: PropFacade[];
  extra: boolean; // high/ultra: grass tufts and skyline palms
  curbH: number;
  sidewalk: number;
  map: { minX: number; maxX: number; minZ: number; maxZ: number };
  layout: PropLayout;
}

interface Place { x: number; y: number; z: number; ry?: number; s?: number }

const instMats = new WeakMap<THREE.Material, THREE.Material>();
function instMat(m: THREE.Material, plant: boolean, car = false) {
  let c = instMats.get(m);
  if (!c) {
    instMats.set(m, (c = m.clone()));
    // leaves and bark dusty and sun-dried, not garden green
    if (car) { weather(c as THREE.MeshStandardMaterial, { base: 0.5, streaks: 0.3, blotch: 1, mute: 0.35 }); (c as THREE.MeshStandardMaterial).color.multiplyScalar(0.72); }
    if (plant) weather(c as THREE.MeshStandardMaterial, { base: 0, streaks: 0, blotch: 0.3, mute: 0.5 });
  }
  return c;
}
const PLANTS = new Set<PropId>(['tree', 'bush', 'grass', 'palm']);

/** One InstancedMesh per sub-mesh of the prop: a whole row of AC units is a couple of draw calls. */
function instanced(id: PropId, places: Place[], root: THREE.Object3D, shadow = true) {
  if (!places.length) return;
  const src = models().props[id];
  src.updateMatrixWorld(true);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  src.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry.clone();
    // quantized (int16) attributes can't hold baked transforms: widen to float first
    for (const name of ['position', 'normal']) {
      const a = geo.getAttribute(name) as THREE.BufferAttribute | undefined;
      if (!a || (a.array instanceof Float32Array && !a.normalized)) continue;
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(i, k);
      geo.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
    }
    geo.applyMatrix4(mesh.matrixWorld);
    // its own copy of the material: sharing one between instanced and plain meshes makes three
    // rebuild the shader parameters every frame as it flips between the two program variants
    const inst = new THREE.InstancedMesh(geo, Array.isArray(mesh.material) ? mesh.material.map((o) => instMat(o, PLANTS.has(id), id.startsWith('car'))) : instMat(mesh.material, PLANTS.has(id), id.startsWith('car')), places.length);
    places.forEach((pl, i) => {
      q.setFromAxisAngle(up, pl.ry ?? 0);
      m.compose(p.set(pl.x, pl.y, pl.z), q, s.setScalar(pl.s ?? 1));
      inst.setMatrixAt(i, m);
    });
    inst.castShadow = shadow;
    inst.receiveShadow = true;
    inst.computeBoundingSphere();
    root.add(inst);
  });
}

function mergeParts(parts: [THREE.BufferGeometry, number, number, number, number?, number?, number?][]) {
  return mergeGeometries(parts.map(([g, x, y, z, rx = 0, ry = 0, rz = 0]) => {
    const c = g.index ? g.toNonIndexed() : g;
    c.deleteAttribute('uv');
    return c.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
  }))!;
}

function instancedGeo(geo: THREE.BufferGeometry, mat: THREE.Material, places: Place[], root: THREE.Object3D) {
  const inst = new THREE.InstancedMesh(geo, mat, places.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  places.forEach((pl, i) => inst.setMatrixAt(i, m.compose(p.set(pl.x, pl.y, pl.z), q.setFromAxisAngle(up, pl.ry ?? 0), s.setScalar(pl.s ?? 1))));
  inst.castShadow = true;
  inst.receiveShadow = true;
  inst.computeBoundingSphere();
  root.add(inst);
}

/** Rotation that turns a prop's +Z front to face out of a facade. */
const faceRot = (f: PropFacade) => (f.axis === 'z' ? (f.out > 0 ? 0 : Math.PI) : f.out > 0 ? Math.PI / 2 : -Math.PI / 2);

export function placeProps(c: PropCtx) {
  const { root, phys, map } = c;
  const block = (x: number, z: number, hw: number, hd: number, h: number, y = 0) =>
    phys.add(new THREE.Vector3(x - hw, y, z - hd), new THREE.Vector3(x + hw, y + h, z + hd));

  // AC units on upper floors, in the gap between two windows (windows sit every 3.4m from a0 + 2.2)
  const ac: Place[] = [];
  c.facades.forEach((f, i) => {
    if (f.floors < 2 || i % 3 === 1) return;
    const fh = f.h / f.floors;
    const slots: number[] = [];
    for (let s = f.a0 + 2.2 + 1.7; s < f.a1 - 1.9; s += 3.4) slots.push(s);
    if (!slots.length) return;
    const s = slots[(i * 5) % slots.length];
    const y = fh * (1 + (i % (f.floors - 1))) + fh * 0.18;
    const n = f.face;
    ac.push(f.axis === 'z' ? { x: s, y, z: n, ry: faceRot(f) } : { x: n, y, z: s, ry: faceRot(f) });
  });
  instanced('acunit', ac, root);

  // stone planters with flowering bushes on the sidewalks and by the lane walls
  const pl = c.layout.planters;
  const planters: Place[] = [], bushes: Place[] = [];
  for (const [x, z] of pl) {
    const y = z > map.maxZ - c.sidewalk || z < map.minZ + c.sidewalk ? c.curbH : 0;
    planters.push({ x, y, z, s: 0.72, ry: Math.abs(x) > 40 ? Math.PI / 2 : 0 });
    bushes.push({ x, y: y + 0.36, z, s: 0.62, ry: x * 1.7 });
    block(x, z, 0.72, 0.72, y + 0.45);
  }
  instanced('planter', planters, root);
  instanced('bush', bushes, root);

  // shade trees in railed planters in both spawns
  const trees: Place[] = [], rails: Place[] = [];
  for (const [x, z] of c.layout.trees) {
    rails.push({ x, y: 0, z, s: 1.1 });
    trees.push({ x, y: 0.3, z, s: 0.95, ry: x + z });
    block(x, z, 1.05, 0.95, 0.55);
    block(x, z, 0.28, 0.28, 4); // trunk
  }
  instanced('railplanter', rails, root);
  instanced('tree', trees, root);

  // street lamps along the curbs
  const lamps: Place[] = [];
  for (const [x, side] of c.layout.lamps) {
    const z = side > 0 ? map.maxZ - c.sidewalk + 0.35 : map.minZ + c.sidewalk - 0.35;
    lamps.push({ x, y: c.curbH, z, s: 4, ry: side > 0 ? 0 : Math.PI });
    block(x, z, 0.16, 0.16, 4.4, c.curbH);
  }
  instanced('lamp', lamps, root);

  // parked cars along the curbs: cover in the lanes
  for (const [id, x, z, ry] of c.layout.cars) {
    instanced(id, [{ x, y: 0, z, ry }], root);
    const long = Math.abs(Math.sin(ry)) > 0.7;
    const L = id === 'car1' ? 2.1 : 1.65, W = id === 'car1' ? 0.9 : 0.82;
    block(x, z, long ? L : W, long ? W : L, 1.15);
  }

  // satellite dishes and TV antennas on the rooftops, a few dishes on walls
  const dishGeo = mergeParts([
    [new THREE.SphereGeometry(0.42, 12, 3, 0, Math.PI * 2, 0, 0.55), 0, 0, 0, Math.PI / 2],
    [new THREE.CylinderGeometry(0.012, 0.012, 0.42, 5), 0, 0, 0.2, Math.PI / 2],
    [new THREE.BoxGeometry(0.06, 0.06, 0.1), 0, 0, 0.42],
    [new THREE.CylinderGeometry(0.025, 0.025, 0.8, 6), 0, -0.4, -0.12],
  ]);
  const antGeo = mergeParts([
    [new THREE.CylinderGeometry(0.02, 0.025, 2.4, 6), 0, 1.2, 0],
    [new THREE.CylinderGeometry(0.008, 0.008, 1.0, 4), 0, 2.2, 0, 0, 0, Math.PI / 2],
    [new THREE.CylinderGeometry(0.008, 0.008, 0.8, 4), 0, 2.0, 0, 0, 0, Math.PI / 2],
    [new THREE.CylinderGeometry(0.008, 0.008, 0.6, 4), 0, 1.8, 0, 0, 0, Math.PI / 2],
    [new THREE.CylinderGeometry(0.006, 0.006, 0.9, 4), 0.25, 2.0, 0, 0, 0, 0],
  ]);
  const dishes: Place[] = [], ants: Place[] = [];
  c.facades.forEach((f, i) => {
    const back = f.face - f.out * (1.2 + (i % 3) * 0.9);
    const along = f.a0 + (f.a1 - f.a0) * (0.25 + ((i * 37) % 50) / 100);
    const at = (a: number, b: number, y: number, ry: number): Place => (f.axis === 'z' ? { x: a, y, z: b, ry } : { x: b, y, z: a, ry });
    const roof = f.h + 0.4;
    if (i % 2 === 0) dishes.push(at(along, back, roof + 0.8, faceRot(f) + 0.5));
    if (i % 3 !== 2) ants.push(at(along + 1.6, back - f.out * 1.2, f.h, 0));
    if (f.floors >= 2 && i % 4 === 3) dishes.push(at(f.a0 + 1.2, f.face + f.out * 0.45, f.h / f.floors + 1.6, faceRot(f)));
  });
  const dishMat = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.55, metalness: 0.3 });
  const antMat = new THREE.MeshStandardMaterial({ color: 0x3c3b38, roughness: 0.6, metalness: 0.6 });
  instancedGeo(dishGeo, dishMat, dishes, root);
  instancedGeo(antGeo, antMat, ants, root);

  if (!c.extra) return;
  // palms rising behind the rooftops
  const palms: Place[] = [];
  for (const [x, z, s] of c.layout.palms) palms.push({ x, y: 0, z, s, ry: x * 0.37 });
  instanced('palm', palms, root, false);
  // tall grass tufts at wall bases
  const grass: Place[] = [];
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 34; i++) {
    const r = rnd();
    const zr = (map.maxZ - map.minZ) / 2 - 4, zc = (map.maxZ + map.minZ) / 2;
    if (r < 0.4) grass.push({ x: map.minX + 2 + rnd() * (map.maxX - map.minX - 4), y: 0, z: map.maxZ - c.sidewalk - 0.35, s: 0.35 + rnd() * 0.25, ry: rnd() * 6 });
    else grass.push({ x: (rnd() < 0.5 ? map.minX + 0.6 : map.maxX - 0.6), y: 0, z: zc + (rnd() * 2 - 1) * zr, s: 0.35 + rnd() * 0.3, ry: rnd() * 6 });
  }
  instanced('grass', grass, root, false);
}
