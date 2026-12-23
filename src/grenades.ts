import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Agent } from './agent';
import type { NadeId } from './economy';
import type { World } from './physics';
import { GUNS, type GunId } from './weapons';
import { FRAME, type Particles } from './particles';

/** Seconds from throw to pop (smoke pops once it settles, molotov on landing). */
export const NADE_FUSE: Record<NadeId, number> = { flash: 1.4, he: 1.6, smoke: 3, molotov: 2.2, decoy: 3 };
export const DECOY_TIME = 15;
export const SMOKE_R = 4.2;
export const SMOKE_TIME = 15;
export const FIRE_R = 2.9;
export const FIRE_TIME = 7;
const NR = 0.07; // grenade radius for collisions
export const GRAV = 16;
const POOL = 3; // clouds / fires drawn at once

export interface Thrown { type: NadeId; owner: Agent; pos: THREE.Vector3; vel: THREE.Vector3; t: number; still: number; mesh: THREE.Group; done: boolean }
/** One smoke voxel: centre, when it fills (s after the pop), and how cut open it is (0 = full). */
interface Cell { x: number; y: number; z: number; at: number; clear: number; spawned: boolean }
export interface Cloud { pos: THREE.Vector3; t: number; slot: number; age: number; cells: Map<number, Cell>; list: Cell[] }
interface FCell { x: number; y: number; z: number; at: number; out: boolean }
/** A decoy on the ground, making its owner's gun sounds. */
export interface Decoy { pos: THREE.Vector3; t: number; owner: Agent; gun: GunId; next: number; burst: number; mesh: THREE.Group }
export interface Fire { pos: THREE.Vector3; t: number; owner: Agent; slot: number; tick: number; age: number; cells: FCell[] }

const CELL = 1.0; // smoke voxel size
const SMOKE_CELLS = 150; // the volume a smoke fills, whatever the room shape
const SMOKE_REACH = 7; // how far it can flow from the can
const FCELL = 0.75; // fire cell size
const FIRE_CELLS = 26;
const key = (ix: number, iy: number, iz: number) => ((ix + 64) * 128 + (iy + 64)) * 128 + (iz + 64);

// shared look for grenades in the world and in hand: each type is two or three merged meshes
// (paint, metal, glass) with the colours baked into the vertices
type NadeLook = { geo: THREE.BufferGeometry; mat: THREE.Material }[];
let looks: Record<NadeId, NadeLook> | null = null;

function nadeLooks(): Record<NadeId, NadeLook> {
  if (looks) return looks;
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.1 });
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.75 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x6b3b12, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.72 });
  const liquid = new THREE.MeshStandardMaterial({ color: 0xb8701c, roughness: 0.3, emissive: 0x3a1c04, emissiveIntensity: 0.6 });
  const tint = (g: THREE.BufferGeometry, hex: number) => {
    const c = new THREE.Color(hex), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { a[k * 3] = c.r; a[k * 3 + 1] = c.g; a[k * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    const out = g.index ? g.toNonIndexed() : g;
    out.deleteAttribute('uv');
    return out;
  };
  /** Turned part: [radius, height] pairs from bottom to top. */
  const lathe = (pts: [number, number][], hex: number, seg = 28) => tint(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg), hex);
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, rx = 0) => tint(new THREE.BoxGeometry(w, h, d).rotateX(rx).translate(x, y, z), hex);
  const STEEL = 0x8d9298, DARK = 0x33363a;
  /** Fuse head, safety lever running down the body, pin and pull ring. `y` is the top of the body, `r` its radius. */
  const fuse = (y: number, r: number, drop: number) => [
    lathe([[0, y - 0.004], [0.017, y - 0.004], [0.017, y + 0.008], [0.0125, y + 0.011], [0.0125, y + 0.022], [0.0105, y + 0.027], [0, y + 0.027]], DARK, 18),
    box(0.012, 0.0022, 0.030, 0, y + 0.0275, 0.010, STEEL),
    box(0.012, 0.0022, Math.max(0.012, r - 0.006), 0, y + 0.018, 0.018 + r * 0.32, STEEL, 0.75),
    box(0.012, drop, 0.0022, 0, y + 0.008 - drop / 2, r + 0.0065, STEEL),
    tint(new THREE.CylinderGeometry(0.0014, 0.0014, 0.034, 6).rotateZ(Math.PI / 2).translate(-0.004, y + 0.016, 0.004), STEEL),
    tint(new THREE.TorusGeometry(0.0115, 0.0012, 6, 22).rotateY(0.5).translate(-0.024, y + 0.008, 0.004), STEEL),
  ];
  const merge = (l: THREE.BufferGeometry[], mat: THREE.Material) => ({ geo: mergeGeometries(l)!, mat });
  const can = (r: number, h: number, body: number, band: number, bandY: number, bandH: number, holes: boolean): NadeLook => {
    const y = h / 2, b = 0.0035;
    const p = [
      lathe([[0, -y], [r - b, -y], [r, -y + b], [r, -y + 0.009], [r - 0.0018, -y + 0.011], [r - 0.0018, y - 0.011], [r, y - 0.009], [r, y - b], [r - b, y], [0, y]], body),
      lathe([[r - 0.0012, bandY - bandH / 2], [r - 0.0008, bandY - bandH / 2], [r - 0.0008, bandY + bandH / 2], [r - 0.0012, bandY + bandH / 2]], band),
    ];
    // vent holes: two rows round the can
    if (holes) for (let row = 0; row < 2; row++) for (let k = 0; k < 8; k++) {
      const a = ((k + row * 0.5) / 8) * Math.PI * 2;
      p.push(tint(new THREE.CylinderGeometry(0.0046, 0.0046, 0.002, 10).rotateX(Math.PI / 2).translate(0, (row ? -1 : 1) * h * 0.27, r - 0.0014).rotateY(a), 0x0d0e10));
    }
    return [merge(p, paint), merge(fuse(y, r, h * 0.72), metal)];
  };
  // frag: an egg with a rolled seam and a lettered band
  const egg: [number, number][] = [];
  for (let k = 0; k <= 22; k++) {
    const a = -Math.PI / 2 + (k / 22) * (Math.PI * 0.90), seam = Math.abs(k - 11) === 0 ? 0.0016 : 0;
    egg.push([Math.max(0, Math.cos(a) * 0.043 + seam), Math.sin(a) * 0.052]);
  }
  looks = {
    he: [merge([lathe(egg, 0x4a5233, 32), lathe([[0.0385, 0.022], [0.0392, 0.022], [0.0372, 0.027], [0.0365, 0.027]], 0xc8a53a, 32)], paint), merge(fuse(0.049, 0.043, 0.066), metal)],
    flash: can(0.031, 0.112, 0x767d84, 0x2f6fc4, 0.006, 0.016, true),
    decoy: can(0.029, 0.104, 0x8a7a55, 0x3a6b3f, -0.012, 0.030, false),
    smoke: can(0.036, 0.122, 0x4f5a45, 0xd9d2bf, 0.014, 0.022, false),
    molotov: [
      { geo: new THREE.LatheGeometry([[0, -0.075], [0.032, -0.075], [0.036, -0.071], [0.036, 0.012], [0.033, 0.026], [0.018, 0.046], [0.0125, 0.056], [0.0125, 0.082], [0.0148, 0.084], [0.0148, 0.092], [0.012, 0.094]].map(([r, y]) => new THREE.Vector2(r, y)), 28), mat: glass },
      { geo: new THREE.LatheGeometry([[0, -0.070], [0.0325, -0.070], [0.0325, 0.004], [0, 0.004]].map(([r, y]) => new THREE.Vector2(r, y)), 24), mat: liquid },
      merge([
        lathe([[0.0368, -0.048], [0.0372, -0.046], [0.0372, -0.008], [0.0368, -0.006]], 0xcabf9f, 28),
        lathe([[0.004, 0.060], [0.0115, 0.075], [0.0120, 0.094], [0.0175, 0.101], [0.0140, 0.112], [0.0185, 0.122], [0.0090, 0.135], [0, 0.137]], 0xb9ab8c, 9),
        box(0.017, 0.040, 0.0025, 0.0125, 0.084, 0.012, 0xa99b7c, 0.22),
        box(0.014, 0.030, 0.0025, -0.010, 0.088, 0.013, 0xb9ab8c, 0.3),
      ], paint),
    ],
  };
  return looks;
}

/** A grenade model (about 0.15 m tall, origin at its middle). */
export function nadeMesh(type: NadeId) {
  const g = new THREE.Group();
  for (const { geo, mat } of nadeLooks()[type]) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/** Thrown grenades, smoke clouds and fire patches. Rules (damage, blinding) live in the match. */
export class Grenades {
  thrown: Thrown[] = [];
  clouds: Cloud[] = [];
  fires: Fire[] = [];
  private meshes: Record<NadeId, THREE.Group[]> = { flash: [], smoke: [], he: [], molotov: [], decoy: [] };
  decoys: Decoy[] = [];
  /** Fired by update(): the match applies the effect. */
  onPop: (n: Thrown) => void = () => {};
  onBounce: (n: Thrown) => void = () => {};
  /** A decoy fires a pretend shot / runs out. */
  onDecoy: (d: Decoy, end: boolean) => void = () => {};

  constructor(private scene: THREE.Scene, private fx: Particles) {}

  private mesh(type: NadeId) {
    const free = this.meshes[type].find((m) => !m.visible);
    if (free) { free.visible = true; return free; }
    const m = nadeMesh(type);
    m.scale.setScalar(1.15);
    this.scene.add(m);
    this.meshes[type].push(m);
    return m;
  }

  throw(owner: Agent, type: NadeId, pos: THREE.Vector3, vel: THREE.Vector3) {
    const n: Thrown = { type, owner, pos: pos.clone(), vel: vel.clone(), t: 0, still: 0, mesh: this.mesh(type), done: false };
    n.mesh.position.copy(pos);
    this.thrown.push(n);
    return n;
  }

  // ------------------------------------------------------------ smoke volume

  private cellAt(c: Cloud, x: number, y: number, z: number) {
    return c.cells.get(key(Math.round((x - c.pos.x) / CELL), Math.round((y - c.pos.y - 0.5) / CELL), Math.round((z - c.pos.z) / CELL)));
  }

  /** Smoke density 0..1 at a point in one cloud (fills in as it spreads, thins where cut). */
  private density(c: Cloud, x: number, y: number, z: number) {
    const cell = this.cellAt(c, x, y, z);
    if (!cell) return 0;
    const fill = Math.min(1, Math.max(0, (c.age - cell.at) / 0.5));
    return fill * Math.min(1, c.t / 2.5) * Math.max(0, 1 - cell.clear);
  }

  /** Is the line a→b hidden by smoke? (about 1.2 m of thick smoke is enough) */
  blocks(a: THREE.Vector3, b: THREE.Vector3) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz) || 1;
    for (const c of this.clouds) {
      // only march the part of the line inside the cloud's bounding sphere
      const cx = c.pos.x - a.x, cy = c.pos.y + 1.5 - a.y, cz = c.pos.z - a.z;
      const tc = (cx * dx + cy * dy + cz * dz) / len;
      const d2 = cx * cx + cy * cy + cz * cz - tc * tc;
      const R = SMOKE_REACH + 1.5;
      if (d2 > R * R) continue;
      const h = Math.sqrt(R * R - d2);
      const t0 = Math.max(0, tc - h), t1 = Math.min(len, tc + h);
      let acc = 0;
      for (let t = t0; t < t1; t += 0.35) {
        const k = t / len;
        acc += this.density(c, a.x + dx * k, a.y + dy * k, a.z + dz * k) * 0.35;
        if (acc > 1.2) return true;
      }
    }
    return false;
  }

  /** 0..1: how deep inside smoke a point is. */
  smokeAt(p: THREE.Vector3) {
    let k = 0;
    for (const c of this.clouds) k = Math.max(k, this.density(c, p.x, p.y, p.z));
    return k;
  }

  /** A bullet passing through smoke punches a short-lived tunnel. */
  cut(a: THREE.Vector3, b: THREE.Vector3) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const l2 = dx * dx + dy * dy + dz * dz || 1;
    for (const c of this.clouds) {
      for (const cell of c.list) {
        const t = Math.max(0, Math.min(1, ((cell.x - a.x) * dx + (cell.y - a.y) * dy + (cell.z - a.z) * dz) / l2));
        const d = Math.hypot(a.x + dx * t - cell.x, a.y + dy * t - cell.y, a.z + dz * t - cell.z);
        if (d < 0.95) cell.clear = Math.max(cell.clear, 1.15 - d * 0.6);
      }
    }
  }

  /** An HE blast pushes smoke away for a few seconds. */
  clearSmoke(p: THREE.Vector3, r: number) {
    for (const c of this.clouds) for (const cell of c.list) {
      const d = Math.hypot(cell.x - p.x, cell.y - p.y - 0.5, cell.z - p.z);
      if (d < r) cell.clear = Math.max(cell.clear, 2.4 * (1 - (d / r) * 0.5));
    }
  }

  fireAt(p: THREE.Vector3): Fire | null {
    for (const f of this.fires) {
      if (Math.abs(p.x - f.pos.x) > FIRE_R + 2 || Math.abs(p.z - f.pos.z) > FIRE_R + 2) continue;
      for (const c of f.cells) {
        if (c.out || f.age < c.at) continue;
        if (Math.hypot(p.x - c.x, p.z - c.z) < FCELL * 0.8 && p.y < c.y + 1.2 && p.y > c.y - 0.6) return f;
      }
    }
    return null;
  }

  /** Fill a fixed volume outward from the can, flowing round walls and through doorways. */
  addCloud(at: THREE.Vector3, world: World) {
    const slot = this.freeSlot(this.clouds);
    this.clouds = this.clouds.filter((o) => o.slot !== slot);
    const c: Cloud = { pos: at.clone(), t: SMOKE_TIME, slot, age: 0, cells: new Map(), list: [] };
    const seen = new Set<number>();
    const q: [number, number, number][] = [[0, 0, 0]];
    seen.add(key(0, 0, 0));
    const free = (ix: number, iy: number, iz: number) => {
      const x = at.x + ix * CELL, y = at.y + 0.5 + iy * CELL, z = at.z + iz * CELL;
      return !world.overlap(x, y - 0.35, z, 0.3, 0.7);
    };
    let head = 0;
    while (head < q.length && c.list.length < SMOKE_CELLS) {
      const [ix, iy, iz] = q[head++];
      if (!free(ix, iy, iz)) continue;
      const x = at.x + ix * CELL, y = at.y + 0.5 + iy * CELL, z = at.z + iz * CELL;
      const r = Math.hypot(ix, iz) * CELL;
      const cell: Cell = { x, y, z, at: (r + iy * 1.3) / 5.5 + Math.random() * 0.15, clear: 0, spawned: false };
      c.cells.set(key(ix, iy, iz), cell);
      c.list.push(cell);
      // a dome: tall in the middle, low at the edges; it never sinks below the floor it landed on
      const n: [number, number, number][] = [[ix + 1, iy, iz], [ix - 1, iy, iz], [ix, iy, iz + 1], [ix, iy, iz - 1], [ix, iy + 1, iz], [ix, iy - 1, iz]];
      for (const [a, b, d] of n) {
        const k = key(a, b, d);
        if (seen.has(k)) continue;
        const rr = Math.hypot(a, d) * CELL;
        if (b < 0 || b > 3 - Math.floor(rr / 3) || rr > SMOKE_REACH) continue;
        seen.add(k);
        q.push([a, b, d]);
      }
    }
    this.clouds.push(c);
    // smoke puts out fire it covers
    let extinguished = false;
    for (const f of this.fires) {
      if (f.pos.distanceTo(at) < SMOKE_R + FIRE_R * 0.5) { f.t = Math.min(f.t, 0.3); extinguished = true; }
    }
    return { cloud: c, extinguished };
  }

  /** Returns null when the fire would land in smoke (it fizzles). */
  addFire(at: THREE.Vector3, owner: Agent, world: World): Fire | null {
    if (this.smokeAt(at.clone().setY(at.y + 1)) > 0.2) return null;
    const slot = this.freeSlot(this.fires);
    this.fires = this.fires.filter((o) => o.slot !== slot);
    const f: Fire = { pos: at.clone(), t: FIRE_TIME, owner, slot, tick: 0, age: 0, cells: [] };
    // spread over the floor it landed on: not up walls, not off ledges
    const seen = new Set<number>([key(0, 0, 0)]);
    const q: [number, number][] = [[0, 0]];
    let head = 0;
    const down = new THREE.Vector3(0, -1, 0), o = new THREE.Vector3();
    while (head < q.length && f.cells.length < FIRE_CELLS) {
      const [ix, iz] = q[head++];
      const x = at.x + ix * FCELL + (Math.random() - 0.5) * 0.2, z = at.z + iz * FCELL + (Math.random() - 0.5) * 0.2;
      if (world.overlap(x, at.y + 0.05, z, 0.25, 0.5)) continue;
      const t = world.ray(o.set(x, at.y + 0.45, z), down, 1.2);
      const fy = t === Infinity ? 0 : at.y + 0.45 - t;
      if (Math.abs(fy - at.y) > 0.3) continue;
      const r = Math.hypot(ix, iz) * FCELL;
      f.cells.push({ x, y: fy, z, at: r / 2.8 + Math.random() * 0.12, out: false });
      for (const [a, b] of [[ix + 1, iz], [ix - 1, iz], [ix, iz + 1], [ix, iz - 1]]) {
        const k = key(a, 0, b);
        if (seen.has(k) || Math.hypot(a, b) * FCELL > FIRE_R) continue;
        seen.add(k);
        q.push([a, b]);
      }
    }
    this.fires.push(f);
    return f;
  }

  private freeSlot(list: { slot: number; t: number }[]) {
    for (let s = 0; s < POOL; s++) if (!list.some((o) => o.slot === s)) return s;
    return list.reduce((a, b) => (a.t < b.t ? a : b)).slot; // replace the oldest
  }

  clear() {
    for (const n of [...this.thrown, ...this.decoys]) n.mesh.visible = false;
    this.decoys = [];
    this.thrown = [];
    this.clouds = [];
    this.fires = [];
    this.fx.mask = undefined;
  }

  update(dt: number, world: World) {
    // flight: small steps, bounce off boxes axis by axis
    const steps = 4, h = dt / steps;
    for (const n of this.thrown) {
      n.t += dt;
      const p = n.pos, v = n.vel;
      for (let i = 0; i < steps && !n.done; i++) {
        v.y -= GRAV * h;
        const sp = Math.hypot(v.x, v.y, v.z);
        let hit = false;
        p.x += v.x * h;
        if (world.overlap(p.x, p.y - NR, p.z, NR, NR * 2)) { p.x -= v.x * h; v.x *= -0.45; v.y *= 0.85; v.z *= 0.85; hit = true; }
        p.z += v.z * h;
        if (world.overlap(p.x, p.y - NR, p.z, NR, NR * 2)) { p.z -= v.z * h; v.z *= -0.45; v.x *= 0.85; v.y *= 0.85; hit = true; }
        p.y += v.y * h;
        let floor = false;
        if (p.y < world.bottom + NR || world.overlap(p.x, p.y - NR, p.z, NR, NR * 2)) {
          p.y -= v.y * h;
          if (v.y < 0) { floor = true; v.y = Math.abs(v.y) < 1.2 ? 0 : -v.y * 0.32; v.x *= 0.62; v.z *= 0.62; }
          else v.y *= -0.3;
          hit = true;
        }
        if (p.y < world.bottom + NR) p.y = world.bottom + NR;
        if (hit && sp > 2.5) this.onBounce(n);
        // molotovs break on the first floor they touch
        if (floor && n.type === 'molotov') { n.done = true; break; }
      }
      // rolling friction on the ground
      if (v.y === 0) { const k = Math.max(0, 1 - dt * 3.5); v.x *= k; v.z *= k; }
      n.still = Math.hypot(v.x, v.y, v.z) < 0.25 ? n.still + dt : 0;
      n.mesh.position.copy(p);
      if (n.still === 0) n.mesh.rotation.x += dt * Math.hypot(v.x, v.z) * 6;
      // the molotov's rag burns in flight
      if (n.type === 'molotov' && Math.random() < dt * 40) {
        this.fx.glow.add({ x: p.x, y: p.y + 0.18, z: p.z, vy: 0.6, size: 0.16 + Math.random() * 0.08, life: 0.18, r: 2.6, g: 1.1, b: 0.3, frame: FRAME.flame + Math.floor(Math.random() * 4), frames: 4, fadeIn: 0.1 });
      }
      const fuse = NADE_FUSE[n.type];
      if (n.type === 'smoke' || n.type === 'decoy' ? n.still > 0.3 || n.t > fuse + 2 : n.t >= fuse) n.done = true;
      if (n.done && n.type === 'decoy') {
        const gun = n.owner.hasRifle ? n.owner.weapons.rifle.def.gun : n.owner.weapons.pistol.def.gun;
        this.decoys.push({ pos: n.pos.clone(), t: DECOY_TIME, owner: n.owner, gun, next: 0.2, burst: 0, mesh: n.mesh });
      } else if (n.done) { n.mesh.visible = false; this.onPop(n); }
    }
    this.thrown = this.thrown.filter((n) => !n.done);

    this.updateDecoys(dt);
    this.updateClouds(dt);
    this.updateFires(dt);
  }

  /** Bursts for automatic guns, spaced single shots for the rest, with a pause now and then. */
  private updateDecoys(dt: number) {
    for (const d of this.decoys) {
      d.t -= dt;
      if (d.t <= 0) { d.mesh.visible = false; this.onDecoy(d, true); continue; }
      if ((d.next -= dt) > 0) continue;
      const g = GUNS[d.gun];
      if (d.burst <= 0) d.burst = g.auto ? 2 + Math.floor(Math.random() * 5) : 1 + Math.floor(Math.random() * 3);
      d.burst--;
      d.next = d.burst > 0 ? (g.auto ? g.interval : Math.max(0.22, g.interval * 1.2)) : 0.7 + Math.random() * 1.6;
      this.onDecoy(d, false);
    }
    this.decoys = this.decoys.filter((d) => d.t > 0);
  }

  private updateClouds(dt: number) {
    let anyClear = false;
    for (const c of this.clouds) {
      c.t -= dt;
      c.age += dt;
      for (const cell of c.list) {
        if (cell.clear > 0) { cell.clear = Math.max(0, cell.clear - dt / 1.6); anyClear = true; }
        if (cell.spawned || c.age < cell.at) continue;
        cell.spawned = true;
        // puffs billow out from the can and settle into their cell
        const sx = c.pos.x + (cell.x - c.pos.x) * 0.45, sy = c.pos.y + 0.4 + (cell.y - c.pos.y) * 0.5, sz = c.pos.z + (cell.z - c.pos.z) * 0.45;
        const drag = 2.6;
        const hgt = (cell.y - c.pos.y) / 3.5;
        const life = c.t + Math.random() * 1.6;
        for (let k = 0; k < 2; k++) {
          const tx = cell.x + (Math.random() - 0.5) * 0.5, ty = cell.y + (Math.random() - 0.5) * 0.4, tz = cell.z + (Math.random() - 0.5) * 0.5;
          const shade = 0.42 + hgt * 0.14 + Math.random() * 0.05;
          this.fx.soft.add({
            x: sx, y: sy, z: sz, vx: (tx - sx) * drag, vy: (ty - sy) * drag, vz: (tz - sz) * drag,
            size: 1.7 + Math.random() * 0.7, grow: 0.025, life, r: shade, g: shade * 0.99, b: shade * 0.97, a: 0.78,
            frame: FRAME.puff + Math.floor(Math.random() * 4), spin: (Math.random() - 0.5) * 0.08, drag,
            fadeIn: 0.5 / life, fadeOut: 2.6 / life,
          });
        }
      }
    }
    this.clouds = this.clouds.filter((c) => c.t > 0);
    this.fx.mask = anyClear ? (x, y, z) => {
      let m = 1;
      for (const c of this.clouds) {
        const cell = this.cellAt(c, x, y, z);
        if (cell && cell.clear > 0) m = Math.min(m, Math.max(0, 1 - cell.clear));
      }
      return m;
    } : undefined;
  }

  private updateFires(dt: number) {
    const P = this.fx;
    for (const f of this.fires) {
      f.t -= dt;
      f.age += dt;
      const dying = Math.min(1, f.t / 1.2);
      for (const c of f.cells) {
        if (c.out || f.age < c.at) continue;
        // smoke smothers the flames it covers
        if (this.smokeAt(new THREE.Vector3(c.x, c.y + 0.6, c.z)) > 0.4) { c.out = true; continue; }
        if (Math.random() < dt * 10 * dying) {
          const sz = (0.55 + Math.random() * 0.45) * (0.6 + 0.4 * dying);
          const hot = 0.8 + Math.random() * 0.4;
          P.glow.add({
            x: c.x + (Math.random() - 0.5) * 0.5, y: c.y + sz * 0.42, z: c.z + (Math.random() - 0.5) * 0.5,
            vx: (Math.random() - 0.5) * 0.2, vy: 0.4 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.2,
            size: sz, grow: -0.25, life: 0.45 + Math.random() * 0.35, r: 1.5 * hot, g: 0.5 * hot, b: 0.1 * hot,
            frame: FRAME.flame + Math.floor(Math.random() * 4), frames: 4, grav: -1.2, fadeIn: 0.15, fadeOut: 0.5, rot: (Math.random() - 0.5) * 0.3,
          });
        }
        if (Math.random() < dt * 1.2 * dying) {
          P.glow.add({
            x: c.x, y: c.y + 0.3, z: c.z, vx: (Math.random() - 0.5) * 0.8, vy: 1.6 + Math.random() * 1.6, vz: (Math.random() - 0.5) * 0.8,
            size: 0.035, life: 0.9 + Math.random() * 0.8, r: 3, g: 1.2, b: 0.3, frame: FRAME.glow, drag: 0.8, fadeIn: 0.05,
          });
        }
        if (Math.random() < dt * 0.45 * dying) {
          const shade = 0.05 + Math.random() * 0.04;
          P.soft.add({
            x: c.x, y: c.y + 1.1, z: c.z, vx: (Math.random() - 0.5) * 0.3, vy: 1 + Math.random() * 0.5, vz: (Math.random() - 0.5) * 0.3,
            size: 0.8 + Math.random() * 0.4, grow: 1, life: 2.6 + Math.random(), r: shade, g: shade, b: shade, a: 0.5,
            frame: FRAME.puff + Math.floor(Math.random() * 4), spin: (Math.random() - 0.5) * 0.6, drag: 0.3, fadeIn: 0.15,
          });
        }
      }
    }
    this.fires = this.fires.filter((f) => f.t > 0);
  }
}

/**
 * Where a grenade thrown from pos with vel will go (same physics as Grenades.update, fixed
 * steps). Fills `out` with points and returns the count. Used by practice mode's throw preview.
 */
export function predictNade(world: World, type: NadeId, pos: THREE.Vector3, vel: THREE.Vector3, out: Float32Array): number {
  const p = pos.clone(), v = vel.clone();
  const dt = 1 / 60, steps = 4, h = dt / steps;
  let n = 0, t = 0, still = 0;
  const max = out.length / 3;
  const push = () => { if (n < max) { out[n * 3] = p.x; out[n * 3 + 1] = p.y; out[n * 3 + 2] = p.z; n++; } };
  push();
  while (n < max) {
    t += dt;
    let done = false;
    for (let i = 0; i < steps && !done; i++) {
      v.y -= GRAV * h;
      p.x += v.x * h;
      if (world.overlap(p.x, p.y - NR, p.z, NR, NR * 2)) { p.x -= v.x * h; v.x *= -0.45; v.y *= 0.85; v.z *= 0.85; }
      p.z += v.z * h;
      if (world.overlap(p.x, p.y - NR, p.z, NR, NR * 2)) { p.z -= v.z * h; v.z *= -0.45; v.x *= 0.85; v.y *= 0.85; }
      p.y += v.y * h;
      let floor = false;
      if (p.y < world.bottom + NR || world.overlap(p.x, p.y - NR, p.z, NR, NR * 2)) {
        p.y -= v.y * h;
        if (v.y < 0) { floor = true; v.y = Math.abs(v.y) < 1.2 ? 0 : -v.y * 0.32; v.x *= 0.62; v.z *= 0.62; }
        else v.y *= -0.3;
      }
      if (p.y < world.bottom + NR) p.y = world.bottom + NR;
      if (floor && type === 'molotov') done = true;
    }
    if (v.y === 0) { const k = Math.max(0, 1 - dt * 3.5); v.x *= k; v.z *= k; }
    still = Math.hypot(v.x, v.y, v.z) < 0.25 ? still + dt : 0;
    push();
    const fuse = NADE_FUSE[type];
    if (done || (type === 'smoke' ? still > 0.3 || t > fuse + 2 : t >= fuse)) break;
  }
  return n;
}
