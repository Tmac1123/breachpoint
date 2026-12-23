import * as THREE from 'three';
import type { World } from './physics';
import type { Facade, MapDef } from './maps/types';
import { floorAt } from './map';
import type { Sfx, Surface } from './audio';
import { FRAME, type Particles } from './particles';

/**
 * Ambient life, the small things that make a map feel lived in:
 *  - pigeons on roof edges, wires and the ground that take off when you run past or shoot,
 *    circle, and land somewhere quieter; gulls wheeling over the harbour,
 *  - laundry and bunting on the street wires that sway with the wind and jump at blasts,
 *  - bottles, jugs and tin cans on crates that break or fly when shot,
 *  - drifting sand and litter on the wind, and a quiet sound bed (wind, sea, fountain,
 *    birdsong, a far bell or ship's horn).
 * Everything is instanced or merged (four draw calls) and the simulation is a few dozen objects.
 */

/** What moves around the map that birds should be wary of. */
export interface Mover { pos: THREE.Vector3; vel: THREE.Vector3; alive: boolean }

const S = 1.17; // world units per metre (soldiers are 2.1 tall)
const BIRD = 1.05; // birds read a touch larger than life at game distances
const PIGEON = 0x6f7684, GULL = 0xf1f1ee;

// --------------------------------------------------------------------------- birds

interface Slot { p: THREE.Vector3; yaw: number }
interface Site { slots: Slot[]; c: THREE.Vector3; ground: boolean; busy: boolean }
interface Bird {
  p: THREE.Vector3; v: THREE.Vector3; yaw: number; pitch: number; roll: number;
  perched: boolean; slot: number; t: number; peck: number; flapPh: number; glide: number; idx: number;
}
interface Flock { birds: Bird[]; site: Site | null; flying: boolean; landing: boolean; t: number; c: THREE.Vector3; r: number; ang: number; gull: boolean; startled: number }

function birdGeometry() {
  const pos: number[] = [], col: number[] = [], wing: number[] = [], nrm: number[] = [];
  const tri = (a: number[], b: number[], c: number[], w: [number, number, number], shade: [number, number, number]) => {
    pos.push(...a, ...b, ...c);
    wing.push(...w);
    const n = new THREE.Vector3().crossVectors(new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2])).normalize();
    for (let i = 0; i < 3; i++) { nrm.push(n.x, n.y, n.z); col.push(...shade); }
  };
  // body, neck and head: smooth low-poly spheres (forward is +z)
  const part = (g: THREE.BufferGeometry, shade: [number, number, number]) => {
    const n = g.toNonIndexed();
    const P = n.attributes.position, N = n.attributes.normal;
    for (let i = 0; i < P.count; i++) { pos.push(P.getX(i), P.getY(i), P.getZ(i)); nrm.push(N.getX(i), N.getY(i), N.getZ(i)); col.push(...shade); wing.push(0); }
  };
  const L = 0.17;
  part(new THREE.SphereGeometry(1, 10, 7).scale(0.072, 0.068, 0.155), [1, 1, 1]);
  part(new THREE.SphereGeometry(0.046, 8, 6).translate(0, 0.042, 0.1), [0.72, 0.86, 0.8]);
  part(new THREE.SphereGeometry(0.038, 8, 6).translate(0, 0.078, 0.14), [0.78, 0.8, 0.86]);
  part(new THREE.ConeGeometry(0.008, 0.032, 4).rotateX(Math.PI / 2).translate(0, 0.072, 0.185), [0.25, 0.22, 0.2]);
  // tail fan
  const tailC: [number, number, number] = [0.6, 0.62, 0.66];
  tri([0, 0.015, -L * 0.6], [-0.05, 0.02, -L * 1.5], [0.05, 0.02, -L * 1.5], [0, 0, 0], tailC);
  // wings: root at the shoulder, tips swept back; aWing = signed span fraction
  for (const s of [-1, 1]) {
    const span = 0.36, root0 = 0.06, root1 = -0.07, tip0 = -0.06, tip1 = -0.15;
    const r0 = [s * 0.03, 0.035, root0], r1 = [s * 0.03, 0.035, root1], m0 = [s * span * 0.5, 0.04, (root0 + tip0) / 2 + 0.01], m1 = [s * span * 0.5, 0.04, (root1 + tip1) / 2], t0 = [s * span, 0.04, tip0], t1 = [s * span, 0.04, tip1];
    const inner: [number, number, number] = [0.95, 0.95, 0.98], outer: [number, number, number] = [0.42, 0.42, 0.46];
    const ws = (p: number[]) => s * Math.abs(p[0]) / span;
    const add = (a: number[], b: number[], c: number[], sh: [number, number, number]) => {
      if (s > 0) tri(a, b, c, [ws(a), ws(b), ws(c)], sh); else tri(a, c, b, [ws(a), ws(c), ws(b)], sh);
    };
    add(r0, m0, r1, inner); add(r1, m0, m1, inner);
    add(m0, t0, m1, outer); add(m1, t0, t1, outer);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aWing', new THREE.Float32BufferAttribute(wing, 1));
  g.scale(S * BIRD, S * BIRD, S * BIRD);
  return g;
}

// --------------------------------------------------------------------------- cloth

/** Shared sway code for the cloth colour pass and its shadow pass. */
function clothShader(u: Record<string, THREE.IUniform>) {
  return (sh: THREE.WebGLProgramParametersWithUniforms) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime; uniform float uWind; uniform vec4 uBlast;
attribute float aDrop; attribute vec3 aNrm; attribute float aPh;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  // a pendulum around the wire: the swing angle comes from the wind, a gust wobble and blasts
  float th = (uWind * 0.55 + 0.06) * (0.6 + 0.4 * sin(uTime * 1.1 + aPh))
           + 0.1 * (0.3 + uWind) * sin(uTime * (2.6 + uWind * 2.0) + aPh * 3.0);
  vec3 bp = position - uBlast.xyz;
  float bk = uBlast.w * max(0.0, 1.0 - length(bp) / 16.0);
  th += sign(dot(bp, aNrm) + 0.001) * bk * 1.3 * (0.75 + 0.25 * sin(uTime * 13.0 + aPh));
  th = clamp(th, -1.3, 1.3);
  transformed += aNrm * aDrop * sin(th);
  transformed.y += aDrop * (1.0 - cos(th));
  // ripple across the cloth
  transformed += aNrm * aDrop * 0.05 * (0.2 + uWind) * sin(uTime * 7.0 + position.x * 3.1 + position.z * 2.7 + aPh);
}`);
  };
}

const LAUNDRY = [0xd8d4c8, 0xcfc8b8, 0x8496a8, 0xa8705c, 0xc4b080, 0x77866f, 0xdedcd4, 0xa9b2ba, 0x8a4c40];
const BUNTING = [0x96503f, 0xae8848, 0x4a706c, 0xcfc6b0, 0x46506c, 0xa06a50];

// --------------------------------------------------------------------------- breakables

type Kind = 0 | 1 | 2; // bottle, jug, can
interface Item { kind: Kind; home: THREE.Vector3; p: THREE.Vector3; v: THREE.Vector3; rot: THREE.Euler; spin: THREE.Vector3; broken: boolean; flying: boolean; floor: number; rest: number; idx: number; yaw: number }
const ITEM_R = [0.06 * S, 0.12 * S, 0.06 * S];
const ITEM_H = [0.3 * S, 0.27 * S, 0.12 * S];

function lathe(profile: [number, number][], seg: number) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r * S, y * S)), seg);
  return g;
}

// --------------------------------------------------------------------------- the module

export class Ambient {
  /** 0 calm .. 1 strong gust; drives cloth, drifting sand and the wind sound. */
  wind = 0.3;
  private time = 0;
  private gust = 0.3;
  private gustT = 0;
  private root = new THREE.Group();
  private rnd: () => number;
  private ground: Surface;
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private m4 = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private sc = new THREE.Vector3();
  // birds
  private sites: Site[] = [];
  private flocks: Flock[] = [];
  private birdMesh: THREE.InstancedMesh;
  private flapAttr: THREE.InstancedBufferAttribute;
  private foldAttr: THREE.InstancedBufferAttribute;
  private checkT = 0;
  // cloth
  private clothU = { uTime: { value: 0 }, uWind: { value: 0.3 }, uBlast: { value: new THREE.Vector4(0, -99, 0, 0) } };
  // breakables
  private items: Item[] = [];
  private itemMesh: THREE.InstancedMesh[] = [];
  private dirty = new Set<number>();
  // sound timers
  private chirpT = 3;
  private cooT = 5;
  private callT = 20;
  private gullT = 4;

  constructor(private scene: THREE.Scene, private def: MapDef, private world: World, facades: Facade[], private fx: Particles, private sfx: Sfx) {
    let seed = 0;
    for (const ch of def.id) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647;
    seed = seed || 11;
    this.rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.ground = def.harbor || def.terrain ? 'stone' : 'sand';
    this.root.name = 'ambient';
    scene.add(this.root);

    // ---- bird mesh
    const geo = birdGeometry();
    const N = 30;
    this.flapAttr = new THREE.InstancedBufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage);
    this.foldAttr = new THREE.InstancedBufferAttribute(new Float32Array(N), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iFlap', this.flapAttr);
    geo.setAttribute('iFold', this.foldAttr);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aWing; attribute float iFlap; attribute float iFold;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
if (aWing != 0.0) {
  const float SB = ${(S * BIRD).toFixed(3)};
  float sx = sign(aWing), span = abs(transformed.x);
  float root = 0.03 * SB;
  float u = clamp((span - root) / (0.33 * SB), 0.0, 1.0);
  vec3 open = vec3(sx * (root + (span - root) * cos(iFlap)), transformed.y + (span - root) * sin(iFlap), transformed.z);
  // folded: a narrow plate along each side of the back, tips crossing over the tail
  vec3 folded = vec3(sx * (0.07 - u * 0.045) * SB, transformed.y + (0.008 - u * 0.004) * SB, transformed.z * 0.4 - u * 0.17 * SB);
  transformed = mix(open, folded, iFold);
}`);
    };
    mat.customProgramCacheKey = () => 'bird';
    this.birdMesh = new THREE.InstancedMesh(geo, mat, N);
    this.birdMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.birdMesh.frustumCulled = false;
    this.birdMesh.count = 0;
    this.root.add(this.birdMesh);
    this.buildSites(facades);
    this.buildFlocks();

    // ---- cloth on the wires
    this.buildCloth();
    // ---- bottles, jugs and cans
    this.buildItems();
  }

  // ------------------------------------------------------------------ setup

  private topAt(x: number, z: number) {
    const t = this.world.ray(this.v.set(x, 40, z), this.v2.set(0, -1, 0), 60);
    return t === Infinity ? 0 : 40 - t;
  }

  private buildSites(facades: Facade[]) {
    const r = this.rnd;
    // roof edges: a short run of slots along the top of a house front, birds looking at the street
    for (const f of facades) {
      if (f.a1 - f.a0 < 5 || r() < 0.45) continue;
      const s0 = f.a0 + 1 + r() * (f.a1 - f.a0 - 4.5);
      const slots: Slot[] = [];
      const yaw = f.axis === 'z' ? (f.out > 0 ? 0 : Math.PI) : (f.out > 0 ? Math.PI / 2 : -Math.PI / 2);
      for (let i = 0; i < 7; i++) {
        const s = s0 + i * 0.42 + (r() - 0.5) * 0.12;
        const x = f.axis === 'z' ? s : f.face - f.out * 0.1;
        const z = f.axis === 'z' ? f.face - f.out * 0.1 : s;
        const y = Math.max(f.h + 0.7, this.topAt(x, z));
        slots.push({ p: new THREE.Vector3(x, y, z), yaw: yaw + (r() - 0.5) * 0.5 });
      }
      this.addSite(slots, false);
    }
    // wires
    for (const [xA, yA, zA, xB, yB, zB, sag] of this.def.cables) {
      if (r() < 0.4) continue;
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(xA, yA, zA), new THREE.Vector3((xA + xB) / 2, (yA + yB) / 2 - sag, (zA + zB) / 2), new THREE.Vector3(xB, yB, zB)]);
      const len = c.getLength();
      const t0 = 0.2 + r() * 0.3;
      const yaw = Math.atan2(xB - xA, zB - zA) + Math.PI / 2 * (r() < 0.5 ? 1 : -1);
      const slots: Slot[] = [];
      for (let i = 0; i < 6; i++) {
        const p = c.getPoint(Math.min(0.9, t0 + (i * 0.38) / len));
        slots.push({ p: p.add(this.v.set(0, 0.015, 0)), yaw: yaw + (r() - 0.5) * 0.3 });
      }
      this.addSite(slots, false);
    }
    // open ground: pecking at crumbs in squares and lanes
    const b = this.def.bounds;
    let tries = 0, made = 0;
    while (made < 7 && tries++ < 300) {
      const x = b.minX + 6 + r() * (b.maxX - b.minX - 12), z = b.minZ + 4 + r() * (b.maxZ - b.minZ - 8);
      if (this.world.overlap(x, 0.05, z, 2.2, 1)) continue;
      if (Math.abs(this.topAt(x, z)) > 0.05) continue;
      if (this.def.spawns.attack.concat(this.def.spawns.defend).some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 10)) continue;
      if (this.sites.some((s) => s.ground && s.c.distanceTo(this.v.set(x, 0, z)) < 12)) continue;
      const slots: Slot[] = [];
      for (let i = 0; i < 7; i++) {
        const a = r() * Math.PI * 2, d = 0.3 + r() * 1.3;
        slots.push({ p: new THREE.Vector3(x + Math.cos(a) * d, 0.01, z + Math.sin(a) * d), yaw: r() * Math.PI * 2 });
      }
      this.addSite(slots, true);
      made++;
    }
  }

  private addSite(slots: Slot[], ground: boolean) {
    const c = new THREE.Vector3();
    for (const s of slots) c.add(s.p);
    c.divideScalar(slots.length);
    this.sites.push({ slots, c, ground, busy: false });
  }

  private buildFlocks() {
    const r = this.rnd;
    let idx = 0;
    const flocks = this.def.harbor ? 2 : 3;
    for (let f = 0; f < flocks; f++) {
      const free = this.sites.filter((s) => !s.busy);
      const ground = free.filter((s) => s.ground);
      const site = (f === 0 && ground.length ? ground : free)[Math.floor(r() * (f === 0 && ground.length ? ground.length : free.length))];
      if (!site) break;
      site.busy = true;
      const n = 5 + Math.floor(r() * 3);
      const birds: Bird[] = [];
      for (let i = 0; i < n && i < site.slots.length; i++) {
        const sl = site.slots[i];
        birds.push({ p: sl.p.clone(), v: new THREE.Vector3(), yaw: sl.yaw, pitch: 0, roll: 0, perched: true, slot: i, t: r() * 3, peck: 0, flapPh: r() * 6, glide: 0, idx: idx++ });
      }
      this.flocks.push({ birds, site, flying: false, landing: false, t: 0, c: site.c.clone(), r: 8, ang: 0, gull: false, startled: 0 });
    }
    if (this.def.harbor) {
      const b = this.def.bounds;
      const birds: Bird[] = [];
      for (let i = 0; i < 5; i++) birds.push({ p: new THREE.Vector3(0, 18, b.minZ - 10), v: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, perched: false, slot: i, t: 0, peck: 0, flapPh: r() * 6, glide: 0, idx: idx++ });
      this.flocks.push({ birds, site: null, flying: true, landing: false, t: 1e9, c: new THREE.Vector3((b.minX + b.maxX) / 2, 19, b.minZ - 8), r: 22, ang: 0, gull: true, startled: 0 });
      for (const bd of birds) this.birdMesh.setColorAt(bd.idx, new THREE.Color(GULL));
    }
    for (const f of this.flocks) if (!f.gull) for (const bd of f.birds) this.birdMesh.setColorAt(bd.idx, new THREE.Color(PIGEON).multiplyScalar(0.85 + r() * 0.3));
    this.birdMesh.count = idx;
    if (this.birdMesh.instanceColor) this.birdMesh.instanceColor.needsUpdate = true;
  }

  private buildCloth() {
    const r = this.rnd;
    const pos: number[] = [], col: number[] = [], drop: number[] = [], nrm: number[] = [], ph: number[] = [];
    const c3 = new THREE.Color();
    const quad = (a: THREE.Vector3, b: THREE.Vector3, h: number, n: THREE.Vector3, color: number, phase: number, rows: number) => {
      c3.setHex(color).convertSRGBToLinear();
      const shade = 0.9 + r() * 0.1;
      for (let i = 0; i < rows; i++) {
        const y0 = (i / rows) * h, y1 = ((i + 1) / rows) * h;
        const p = [[a, y0], [b, y0], [b, y1], [a, y0], [b, y1], [a, y1]] as const;
        for (const [q, y] of p) {
          pos.push(q.x, q.y - y, q.z);
          drop.push(y);
          nrm.push(n.x, n.y, n.z);
          ph.push(phase);
          const k = shade * (1 - y / h * 0.12);
          col.push(c3.r * k, c3.g * k, c3.b * k);
        }
      }
    };
    const tri = (a: THREE.Vector3, b: THREE.Vector3, h: number, n: THREE.Vector3, color: number, phase: number) => {
      c3.setHex(color).convertSRGBToLinear();
      const tip = a.clone().add(b).multiplyScalar(0.5);
      for (const [q, y] of [[a, 0], [b, 0], [tip, h]] as const) {
        pos.push(q.x, q.y - y, q.z);
        drop.push(y); nrm.push(n.x, n.y, n.z); ph.push(phase); col.push(c3.r, c3.g, c3.b);
      }
    };
    this.def.cables.forEach(([xA, yA, zA, xB, yB, zB, sag, lit], i) => {
      if (lit) return;
      const kind = (i + (this.def.harbor ? 0 : 1)) % 3; // 0 laundry, 1 bunting, 2 bare
      if (kind === 2) return;
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(xA, yA, zA), new THREE.Vector3((xA + xB) / 2, (yA + yB) / 2 - sag, (zA + zB) / 2), new THREE.Vector3(xB, yB, zB)]);
      const len = c.getLength();
      const n = new THREE.Vector3(zB - zA, 0, -(xB - xA)).normalize();
      if (kind === 1) {
        for (let s = 0.6; s < len - 0.6; s += 0.5) {
          const a = c.getPoint(s / len), b = c.getPoint(Math.min(1, (s + 0.3) / len));
          tri(a, b, 0.36 * S, n, BUNTING[Math.floor(r() * BUNTING.length)], s * 0.8 + r());
        }
      } else {
        let s = 1 + r() * 2;
        while (s < len - 1.5) {
          const w = (0.4 + r() * 0.6) * S, h = (0.45 + r() * 0.65) * S;
          const a = c.getPoint(s / len), b = c.getPoint(Math.min(1, (s + w) / len));
          quad(a, b, h, n, LAUNDRY[Math.floor(r() * LAUNDRY.length)], r() * 6, 4);
          s += w + 0.25 + r() * 1.4;
        }
      }
    });
    if (!pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aDrop', new THREE.Float32BufferAttribute(drop, 1));
    g.setAttribute('aNrm', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('aPh', new THREE.Float32BufferAttribute(ph, 1));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
    mat.onBeforeCompile = clothShader(this.clothU);
    mat.customProgramCacheKey = () => 'cloth';
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    depth.onBeforeCompile = clothShader(this.clothU);
    depth.customProgramCacheKey = () => 'cloth-depth';
    const mesh = new THREE.Mesh(g, mat);
    mesh.customDepthMaterial = depth;
    mesh.castShadow = false; // it spans the whole town, so a moving shadow meant redrawing all of the shadow map
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // it moves in the shader
    this.root.add(mesh);
  }

  private buildItems() {
    const r = this.rnd;
    const geos = [
      lathe([[0, 0], [0.034, 0], [0.036, 0.02], [0.036, 0.18], [0.03, 0.21], [0.013, 0.25], [0.012, 0.3], [0, 0.3]], 10),
      lathe([[0, 0], [0.06, 0], [0.1, 0.07], [0.11, 0.13], [0.09, 0.2], [0.05, 0.24], [0.055, 0.27], [0, 0.27]], 12),
      lathe([[0, 0], [0.033, 0], [0.034, 0.005], [0.034, 0.115], [0.03, 0.12], [0, 0.12]], 10),
    ];
    const mats = [
      new THREE.MeshStandardMaterial({ color: 0x2c5a2e, roughness: 0.12, metalness: 0.1 }),
      new THREE.MeshStandardMaterial({ color: 0x94684e, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.35, metalness: 0.75 }),
    ];
    const spots: { x: number; y: number; z: number; w: number; d: number }[] = [];
    for (const b of this.def.defs) {
      const top = (b.y ?? 0) + b.h;
      if (b.m === 'wood' && b.w <= 2.6) spots.push({ x: b.x, y: top, z: b.z, w: b.w, d: b.d });
      else if ((b.m === 'concrete' || b.m === 'brick') && b.h <= 1.5) spots.push({ x: b.x, y: top + (b.m === 'brick' ? 0.2 : 0), z: b.z, w: b.w, d: b.d });
    }
    const counts = [0, 0, 0];
    const plan: { kind: Kind; p: THREE.Vector3; yaw: number }[] = [];
    for (const s of spots) {
      if (r() < 0.45) continue;
      const n = 1 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const kind = (r() < 0.45 ? 0 : r() < 0.5 ? 1 : 2) as Kind;
        const rr = ITEM_R[kind];
        const x = s.x + (r() - 0.5) * Math.max(0, s.w - rr * 2 - 0.2), z = s.z + (r() - 0.5) * Math.max(0, s.d - rr * 2 - 0.2);
        if (this.world.overlap(x, s.y + 0.02, z, rr, ITEM_H[kind] - 0.04)) continue; // under a stacked crate
        if (plan.some((q) => Math.hypot(q.p.x - x, q.p.z - z) < rr + 0.14 && Math.abs(q.p.y - s.y) < 0.2)) continue;
        plan.push({ kind, p: new THREE.Vector3(x, s.y, z), yaw: r() * 6.28 });
        counts[kind]++;
      }
    }
    for (let k = 0; k < 3; k++) {
      const m = new THREE.InstancedMesh(geos[k], mats[k], Math.max(1, counts[k]));
      m.count = counts[k];
      m.castShadow = false;
      m.receiveShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.itemMesh.push(m);
      this.root.add(m);
    }
    const label = [0xc23b2e, 0x2e6fb8, 0xe0b23a, 0x3f8f4f];
    const at = [0, 0, 0];
    for (const pl of plan) {
      const it: Item = { kind: pl.kind, home: pl.p, p: pl.p.clone(), v: new THREE.Vector3(), rot: new THREE.Euler(0, pl.yaw, 0), spin: new THREE.Vector3(), broken: false, flying: false, floor: 0, rest: 0, idx: at[pl.kind]++, yaw: pl.yaw };
      this.items.push(it);
      if (pl.kind === 2) this.itemMesh[2].setColorAt(it.idx, new THREE.Color(label[Math.floor(r() * label.length)]).lerp(new THREE.Color(0xffffff), 0.35));
      else if (pl.kind === 0 && r() < 0.4) this.itemMesh[0].setColorAt(it.idx, new THREE.Color(0x7a4a1c).multiplyScalar(1.6));
      else if (pl.kind === 0) this.itemMesh[0].setColorAt(it.idx, new THREE.Color(0xffffff));
      else this.itemMesh[1].setColorAt(it.idx, new THREE.Color(0xffffff).multiplyScalar(0.85 + r() * 0.25));
    }
    for (const m of this.itemMesh) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    this.reset();
  }

  // ------------------------------------------------------------------ events

  /** New round: everything is back where it was. */
  reset() {
    for (const it of this.items) {
      it.broken = false; it.flying = false; it.p.copy(it.home); it.rot.set(0, it.yaw, 0); it.v.set(0, 0, 0);
      this.writeItem(it);
    }
  }

  /** A loud noise at p: birds within reach take off. */
  disturb(p: THREE.Vector3, reach: number) {
    for (const f of this.flocks) {
      if (f.gull) { if (p.distanceTo(f.c) < reach + 20) f.startled = 1; continue; }
      if (f.flying && !f.landing) continue;
      const c = f.site?.c ?? f.c;
      if (c.distanceTo(p) < reach) this.takeOff(f, p);
    }
  }

  /** A grenade went off: break things, gust the cloth, scatter birds. */
  blast(p: THREE.Vector3, r: number) {
    this.disturb(p, 50);
    const u = this.clothU.uBlast.value;
    u.set(p.x, p.y, p.z, 1);
    for (const it of this.items) {
      if (it.broken) continue;
      const d = it.p.distanceTo(p);
      if (d > r) continue;
      this.v.subVectors(it.p, p).normalize();
      this.hit(it, this.v, (1 - d / r) * 2 + 0.5);
    }
  }

  /**
   * A bullet from o along d (unit) travelling maxT: break whatever small thing it passes through.
   * Bottles and jugs don't stop bullets, so this never shortens the shot.
   */
  shoot(o: THREE.Vector3, d: THREE.Vector3, maxT: number) {
    for (const it of this.items) {
      if (it.broken) continue;
      const r = ITEM_R[it.kind] * 1.25 + 0.02, hh = ITEM_H[it.kind] / 2;
      // ray against a sphere around the middle, stretched a bit for tall bottles
      const cy = it.p.y + hh;
      const ox = o.x - it.p.x, oy = (o.y - cy) * (r / Math.max(r, hh)), oz = o.z - it.p.z;
      const dy = d.y * (r / Math.max(r, hh));
      const a = d.x * d.x + dy * dy + d.z * d.z;
      const b = ox * d.x + oy * dy + oz * d.z;
      const c = ox * ox + oy * oy + oz * oz - r * r;
      const disc = b * b - a * c;
      if (disc < 0) continue;
      const t = (-b - Math.sqrt(disc)) / a;
      if (t < 0 || t > maxT) continue;
      this.hit(it, d, 1);
    }
  }

  private hit(it: Item, dir: THREE.Vector3, force: number) {
    const cam = this.listener;
    const c = this.v2.copy(it.p).setY(it.p.y + ITEM_H[it.kind] * 0.5);
    this.disturb(c, 7);
    if (it.kind === 2) {
      // tin cans don't break: they fly
      it.flying = true;
      it.v.set(dir.x, 0, dir.z).normalize().multiplyScalar((4 + Math.random() * 2) * force).setY(2.5 + Math.random() * 2);
      it.spin.set((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 30);
      it.rest = 0;
      if (cam) this.sfx.can(cam, c);
      return;
    }
    it.broken = true;
    this.writeItem(it);
    const glass = it.kind === 0;
    const P = this.fx;
    const n = glass ? 16 : 12;
    const [cr, cg, cb] = glass ? [0.06, 0.2, 0.08] : [0.38, 0.13, 0.05];
    for (let i = 0; i < n; i++) {
      const sp = 1.5 + Math.random() * 3;
      P.soft.add({
        x: c.x, y: c.y, z: c.z, vx: dir.x * sp * 0.8 + (Math.random() - 0.5) * 3, vy: 1 + Math.random() * 3, vz: dir.z * sp * 0.8 + (Math.random() - 0.5) * 3,
        size: glass ? 0.03 + Math.random() * 0.04 : 0.05 + Math.random() * 0.06, life: 1.8 + Math.random(), r: cr, g: cg, b: cb, a: 1,
        frame: FRAME.debris, spin: (Math.random() - 0.5) * 20, grav: 12, floor: it.home.y + 0.01, fadeIn: 0.01, fadeOut: 0.2,
      });
    }
    if (glass) {
      for (let i = 0; i < 5; i++) P.glow.add({ x: c.x, y: c.y, z: c.z, vx: (Math.random() - 0.5) * 3, vy: Math.random() * 2.5, vz: (Math.random() - 0.5) * 3, size: 0.05, life: 0.3, r: 1.6, g: 1.7, b: 1.6, a: 0.8, frame: FRAME.spark, stretch: 0.04, grav: 9, fadeIn: 0.01 });
      // a splash of what was in it
      for (let i = 0; i < 4; i++) P.soft.add({ x: c.x, y: c.y, z: c.z, vx: dir.x * 1.5 + (Math.random() - 0.5), vy: 0.6 + Math.random(), vz: dir.z * 1.5 + (Math.random() - 0.5), size: 0.15, grow: 0.5, life: 0.5, r: 0.5, g: 0.4, b: 0.25, a: 0.35, frame: FRAME.puff, grav: 6, drag: 2 });
      if (cam) this.sfx.glass(cam, c);
    } else {
      for (let i = 0; i < 4; i++) P.soft.add({ x: c.x, y: c.y, z: c.z, vx: (Math.random() - 0.5) * 1.2, vy: 0.4 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 1.2, size: 0.25, grow: 0.8, life: 1.2, r: 0.55, g: 0.38, b: 0.25, a: 0.5, frame: FRAME.puff, drag: 2 });
      if (cam) this.sfx.clay(cam, c);
    }
  }

  private writeItem(it: Item) {
    const m = this.itemMesh[it.kind];
    if (it.broken) this.m4.makeScale(0, 0, 0);
    else this.m4.compose(it.p, this.q.setFromEuler(it.rot), this.sc.set(1, 1, 1));
    m.setMatrixAt(it.idx, this.m4);
    this.dirty.add(it.kind);
  }

  /** What's underfoot at p (for footsteps). */
  surface(p: THREE.Vector3): Surface {
    const t = this.def.terrain;
    if (p.y < floorAt(p.x, p.z) + 0.08) return t?.isWet(p.x, p.z) ? 'water' : this.ground;
    for (const b of this.def.defs) {
      if (Math.abs(p.x - b.x) > b.w / 2 + 0.3 || Math.abs(p.z - b.z) > b.d / 2 + 0.3) continue;
      if (Math.abs((b.y ?? 0) + b.h - p.y) > 0.3) continue;
      if (b.m === 'wood' || b.m === 'stall') return 'wood';
      if (b.m.startsWith('cont') || b.m === 'metal') return 'metal';
      return 'stone';
    }
    return 'stone';
  }

  // ------------------------------------------------------------------ simulation

  private listener: THREE.Camera | null = null;

  private takeOff(f: Flock, from: THREE.Vector3) {
    if (f.gull) return;
    const c = f.site?.c ?? f.c;
    if (f.site) { f.site.busy = false; f.site = null; }
    f.flying = true; f.landing = false;
    f.t = 7 + Math.random() * 6;
    f.c.copy(c).setY(Math.max(c.y, 0) + 12 + Math.random() * 5);
    this.v.subVectors(c, from).setY(0);
    if (this.v.lengthSq() < 0.01) this.v.set(1, 0, 0);
    this.v.normalize();
    f.c.addScaledVector(this.v, 10);
    f.r = 6 + Math.random() * 5;
    f.ang = Math.atan2(c.z - f.c.z, c.x - f.c.x);
    for (const b of f.birds) {
      b.perched = false;
      b.v.copy(this.v).multiplyScalar(2 + Math.random() * 2.5).setY(4 + Math.random() * 2.5);
      b.v.x += (Math.random() - 0.5) * 2; b.v.z += (Math.random() - 0.5) * 2;
      b.t = 0;
      b.glide = 0;
    }
    if (this.listener) this.sfx.flutter(this.listener, c, f.birds.length);
  }

  private land(f: Flock, avoid: Mover[]) {
    // somewhere free, and away from anyone
    const ok = this.sites.filter((s) => !s.busy && s.slots.length >= f.birds.length && avoid.every((m) => !m.alive || m.pos.distanceTo(s.c) > (s.ground ? 14 : 8)));
    if (!ok.length) { f.t = 4; return; }
    ok.sort((a, b) => a.c.distanceTo(f.c) - b.c.distanceTo(f.c));
    const site = ok[Math.floor(Math.random() * Math.min(3, ok.length))];
    site.busy = true;
    f.site = site;
    f.landing = true;
  }

  update(dt: number, cam: THREE.Camera, movers: Mover[], live: boolean) {
    this.listener = live ? cam : null;
    this.time += dt;
    // wind: a slow swell with gusts every few seconds
    this.gustT -= dt;
    if (this.gustT <= 0) { this.gustT = 3 + Math.random() * 6; this.gust = Math.random() < 0.3 ? 0.65 + Math.random() * 0.35 : Math.random() * 0.4; }
    const base = 0.25 + 0.12 * Math.sin(this.time * 0.11);
    this.wind += (Math.max(base, this.gust) - this.wind) * Math.min(1, dt * 0.8);
    this.clothU.uTime.value = this.time;
    this.clothU.uWind.value = this.wind;
    const bl = this.clothU.uBlast.value;
    bl.w = Math.max(0, bl.w - dt * 0.9);

    this.updateBirds(dt, movers);
    this.updateItems(dt);
    this.drift(dt, cam.position);
    if (live) this.sounds(dt, cam);
  }

  private updateBirds(dt: number, movers: Mover[]) {
    // people walking up to perched birds
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.15;
      for (const f of this.flocks) {
        if (f.flying || !f.site) continue;
        for (const m of movers) {
          if (!m.alive) continue;
          const sp = Math.hypot(m.vel.x, m.vel.z);
          const reach = f.site.ground ? 3.5 + sp * 0.9 : 3 + sp * 0.3;
          if (m.pos.distanceTo(f.site.c) < reach) { this.takeOff(f, m.pos); break; }
        }
      }
    }
    const v = this.v;
    for (const f of this.flocks) {
      if (f.flying) {
        f.t -= dt;
        const speed = f.gull ? 6 : 8.5;
        f.ang += (speed / f.r) * dt * (f.gull ? 1 : 1.2);
        if (f.gull) {
          f.startled = Math.max(0, f.startled - dt * 0.3);
          f.c.y = 19 + Math.sin(this.time * 0.13) * 2 + f.startled * 4;
        } else if (f.t <= 0 && !f.landing) this.land(f, movers);
      }
      f.birds.forEach((b, i) => {
        if (b.perched) {
          // idle: turn, peck, shuffle
          b.t -= dt;
          if (b.t <= 0) {
            b.t = 0.8 + Math.random() * 3;
            const roll = Math.random();
            if (roll < 0.4) b.yaw += (Math.random() - 0.5) * 1.6;
            else if (roll < 0.8 && f.site?.ground) b.peck = 0.35;
            else if (f.site?.ground) { b.p.x += (Math.random() - 0.5) * 0.3; b.p.z += (Math.random() - 0.5) * 0.3; }
          }
          b.peck = Math.max(0, b.peck - dt);
          b.pitch = b.peck > 0 ? Math.sin(b.peck / 0.35 * Math.PI) * 0.8 : 0;
          b.roll = 0;
          this.writeBird(b, 0, 1);
          return;
        }
        // flying: follow a ribbon around the flock's circle, or come in to a slot
        let tx: number, ty: number, tz: number;
        const slot = f.landing && f.site ? f.site.slots[i] : null;
        if (slot) {
          const hd = Math.hypot(slot.p.x - b.p.x, slot.p.z - b.p.z);
          tx = slot.p.x; tz = slot.p.z; ty = slot.p.y + Math.min(6, hd * 0.55);
          const d = Math.hypot(tx - b.p.x, ty - b.p.y, tz - b.p.z);
          if (hd < 0.35 && b.p.y - slot.p.y < 0.5) {
            b.p.copy(slot.p); b.v.set(0, 0, 0); b.perched = true; b.yaw = slot.yaw; b.t = 1 + Math.random() * 2;
            if (f.birds.every((q) => q.perched)) { f.flying = false; f.landing = false; }
            this.writeBird(b, 0, 1);
            return;
          }
          const want = Math.min(7, d * 1.8 + 0.6);
          v.set(tx - b.p.x, ty - b.p.y, tz - b.p.z).normalize().multiplyScalar(want);
        } else {
          const a = f.ang - i * (f.gull ? 1.2 : 0.22);
          const rr = f.r + Math.sin(i * 1.7) * (f.gull ? 5 : 1.2);
          tx = f.c.x + Math.cos(a) * rr; tz = f.c.z + Math.sin(a) * rr; ty = f.c.y + Math.sin(a * 0.7 + i) * (f.gull ? 3 : 1.2);
          v.set(tx - b.p.x, ty - b.p.y, tz - b.p.z).multiplyScalar(1.4);
          if (v.length() > 11) v.setLength(11);
        }
        const k = Math.min(1, dt * (f.gull ? 1.2 : 2.6));
        const oldYaw = Math.atan2(b.v.x, b.v.z);
        b.v.lerp(v, k);
        b.p.addScaledVector(b.v, dt);
        b.t += dt;
        const hs = Math.hypot(b.v.x, b.v.z);
        if (hs > 0.3) b.yaw = Math.atan2(b.v.x, b.v.z);
        let dy = b.yaw - oldYaw;
        if (dy > Math.PI) dy -= Math.PI * 2; else if (dy < -Math.PI) dy += Math.PI * 2;
        b.roll += (THREE.MathUtils.clamp(-dy / Math.max(dt, 1e-3) * 0.25, -0.7, 0.7) - b.roll) * Math.min(1, dt * 4);
        b.pitch = THREE.MathUtils.clamp(-Math.atan2(b.v.y, hs + 0.01) * 0.7, -0.6, 0.6);
        // flapping: hard on take-off and when climbing, glides in between
        const climbing = b.v.y > 0.8 || b.t < 1.2 || slot !== null;
        if (f.gull) {
          b.glide = (Math.sin(this.time * 0.6 + i * 2.1) > -0.2 && !f.startled) ? 1 : 0;
          b.flapPh += dt * 7;
        } else {
          if (!climbing && Math.random() < dt * 0.4) b.glide = 1.2 + Math.random();
          b.glide = Math.max(0, b.glide - dt);
          b.flapPh += dt * (b.t < 1.2 ? 26 : 18);
        }
        const flap = (b.glide > 0 && !climbing) || (f.gull && b.glide > 0) ? 0.12 + Math.sin(this.time * 2 + i) * 0.05 : Math.sin(b.flapPh) * (f.gull ? 0.7 : 0.95) + 0.1;
        this.writeBird(b, flap, 0, f.gull ? 1.7 : 1);
      });
    }
    this.birdMesh.instanceMatrix.needsUpdate = true;
    this.flapAttr.needsUpdate = true;
    this.foldAttr.needsUpdate = true;
  }

  private writeBird(b: Bird, flap: number, fold: number, scale = 1) {
    this.e.set(b.pitch, b.yaw, b.roll);
    this.q.setFromEuler(this.e);
    this.m4.compose(this.v2.set(b.p.x, b.p.y + 0.085 * S * BIRD * scale, b.p.z), this.q, this.sc.set(scale, scale, scale));
    this.birdMesh.setMatrixAt(b.idx, this.m4);
    this.flapAttr.array[b.idx] = flap;
    this.foldAttr.array[b.idx] = fold;
  }

  private updateItems(dt: number) {
    for (const it of this.items) {
      if (!it.flying) continue;
      it.v.y -= 14 * dt;
      const ox = it.p.x, oz = it.p.z;
      it.p.addScaledVector(it.v, dt);
      it.rot.x += it.spin.x * dt; it.rot.y += it.spin.y * dt; it.rot.z += it.spin.z * dt;
      // walls: bounce back
      if (this.world.overlap(it.p.x, it.p.y + 0.02, it.p.z, 0.04, 0.06)) {
        it.p.x = ox; it.p.z = oz;
        it.v.x *= -0.4; it.v.z *= -0.4;
      }
      const floor = this.topAt(it.p.x, it.p.z);
      if (it.p.y < floor) {
        it.p.y = floor;
        if (it.v.y < -2 && this.listener) this.sfx.can(this.listener, it.p, Math.min(1, -it.v.y / 8));
        it.v.y = Math.abs(it.v.y) * 0.35;
        it.v.x *= 0.6; it.v.z *= 0.6;
        it.spin.multiplyScalar(0.6);
        if (it.v.y < 0.6) {
          it.v.y = 0;
          // come to rest on its side and roll a little
          it.rot.x = Math.PI / 2; it.rot.z = 0;
          it.rest += dt;
          if (Math.hypot(it.v.x, it.v.z) < 0.15 || it.rest > 2) it.flying = false;
        }
      }
      this.writeItem(it);
    }
    for (const k of this.dirty) this.itemMesh[k].instanceMatrix.needsUpdate = true;
    this.dirty.clear();
  }

  /** Sand and litter blowing along the ground near the camera. */
  private dustT = 0;
  private drift(dt: number, cam: THREE.Vector3) {
    const harbor = !!(this.def.harbor || this.def.terrain);
    const rate = (harbor ? 2 : 6) * (0.3 + this.wind * 1.4);
    this.dustT -= dt * rate;
    const wx = 0.9, wz = 0.45; // prevailing wind direction
    while (this.dustT < 0) {
      this.dustT += 1;
      // spawn upwind so the wisp crosses the view
      const a = Math.random() * Math.PI * 2, d = 3 + Math.random() * 14;
      const x = cam.x + Math.cos(a) * d - wx * 4, z = cam.z + Math.sin(a) * d - wz * 4;
      const floor = this.topAt(x, z);
      if (floor > cam.y + 1) continue; // on a roof above us
      const sp = 1.2 + this.wind * 4;
      this.fx.soft.add({
        x, y: floor + 0.05 + Math.random() * 0.25, z, vx: wx * sp, vy: 0.05 + Math.random() * 0.15, vz: wz * sp,
        size: 0.8 + Math.random() * 1.6, grow: 0.5, life: 3 + Math.random() * 2,
        r: harbor ? 0.62 : 0.55, g: harbor ? 0.6 : 0.42, b: harbor ? 0.56 : 0.28, a: 0.05 + this.wind * 0.08,
        frame: FRAME.wisp, spin: (Math.random() - 0.5) * 0.4, fadeIn: 0.3, fadeOut: 0.5, drag: 0.1,
      });
      // a scrap of paper or a dry leaf in stronger gusts
      if (this.wind > 0.55 && Math.random() < 0.12) {
        this.fx.soft.add({
          x, y: floor + 0.1, z, vx: wx * sp * 1.1, vy: 0.8 + Math.random(), vz: wz * sp * 1.1,
          size: 0.07 + Math.random() * 0.05, life: 3, r: 0.7, g: 0.62, b: 0.48, a: 0.9,
          frame: FRAME.debris, spin: (Math.random() - 0.5) * 14, grav: 2.5, floor: floor + 0.01, fadeIn: 0.05, fadeOut: 0.2,
        });
      }
    }
  }

  private sounds(dt: number, cam: THREE.Camera) {
    const p = cam.position;
    const a = this.def.ambience;
    // sea along the quay, fountain in the square
    let water = 0, wPan = 0, fountain = 0, fPan = 0;
    if (this.def.harbor) {
      const d = Math.max(0, p.z - this.def.bounds.minZ);
      water = Math.max(0, 1 - d / 34) * (0.7 + 0.3 * Math.sin(this.time * 0.5));
      wPan = this.pan(cam, this.v.set(p.x, 0, this.def.bounds.minZ - 4));
    }
    if (a?.fountain) {
      const d = Math.hypot(p.x - a.fountain[0], p.z - a.fountain[1]);
      fountain = Math.max(0, 1 - d / 22) ** 1.5;
      fPan = this.pan(cam, this.v.set(a.fountain[0], 0.8, a.fountain[1]));
    }
    this.sfx.ambience(this.wind, water, wPan, fountain, fPan);
    // songbirds hidden in gardens and on roofs
    this.chirpT -= dt;
    if (this.chirpT <= 0) {
      this.chirpT = 3 + Math.random() * 7;
      const ang = Math.random() * Math.PI * 2, d = 12 + Math.random() * 18;
      this.sfx.chirp(cam, this.v.set(p.x + Math.cos(ang) * d, 7, p.z + Math.sin(ang) * d));
    }
    // pigeons near you coo
    this.cooT -= dt;
    if (this.cooT <= 0) {
      this.cooT = 4 + Math.random() * 6;
      const f = this.flocks.find((q) => !q.gull && !q.flying && q.site && q.site.c.distanceTo(p) < 16);
      if (f?.site) this.sfx.coo(cam, f.site.c);
    }
    // gulls
    const gulls = this.flocks.find((q) => q.gull);
    if (gulls) {
      this.gullT -= dt;
      if (this.gullT <= 0) { this.gullT = 5 + Math.random() * 9; this.sfx.gull(cam, gulls.birds[Math.floor(Math.random() * gulls.birds.length)].p); }
    }
    // the far bell or ship's horn
    this.callT -= dt;
    if (this.callT <= 0) {
      this.callT = 70 + Math.random() * 50;
      if (a?.bell) this.sfx.bell(cam, this.v.set(...a.bell), 3);
      if (a?.horn) this.sfx.horn(cam, this.v.set(...a.horn));
    }
  }

  private pan(cam: THREE.Camera, at: THREE.Vector3) {
    const rel = at.clone().applyMatrix4(cam.matrixWorldInverse);
    return THREE.MathUtils.clamp(rel.x / (rel.length() + 1), -0.8, 0.8);
  }

  dispose() {
    this.scene.remove(this.root);
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      for (const mt of [m.material].flat()) mt.dispose();
      m.customDepthMaterial?.dispose();
    });
  }
}
