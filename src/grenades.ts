import * as THREE from 'three';
import type { Agent } from './agent';
import type { NadeId } from './economy';
import type { World } from './physics';
import { spriteTex } from './textures';

/** Seconds from throw to pop (smoke pops once it settles, molotov on landing). */
export const NADE_FUSE: Record<NadeId, number> = { flash: 1.4, he: 1.6, smoke: 3, molotov: 2.2 };
export const SMOKE_R = 4.2;
export const SMOKE_TIME = 15;
export const FIRE_R = 2.9;
export const FIRE_TIME = 7;
const NR = 0.07; // grenade radius for collisions
export const GRAV = 16;
const SMOKE_SPRITES = 16;
const FIRE_SPRITES = 20;
const POOL = 3; // clouds / fires drawn at once

export interface Thrown { type: NadeId; owner: Agent; pos: THREE.Vector3; vel: THREE.Vector3; t: number; still: number; mesh: THREE.Group; done: boolean }
export interface Cloud { pos: THREE.Vector3; t: number; slot: number }
export interface Fire { pos: THREE.Vector3; t: number; owner: Agent; slot: number; tick: number }

// shared look for grenades in the world and in hand
let parts: Record<string, THREE.Mesh> | null = null;
function nadeParts() {
  if (parts) return parts;
  const std = (color: number, roughness = 0.55, metalness = 0.3) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const spoon = std(0x9aa0a6, 0.35, 0.8);
  const m = (g: THREE.BufferGeometry, mat: THREE.Material, y = 0) => { const x = new THREE.Mesh(g, mat); x.position.y = y; return x; };
  parts = {
    heBody: m(new THREE.SphereGeometry(0.06, 14, 10), std(0x4b5536, 0.7, 0.1)),
    heTop: m(new THREE.CylinderGeometry(0.02, 0.024, 0.04, 10), spoon, 0.065),
    flashBody: m(new THREE.CylinderGeometry(0.038, 0.038, 0.13, 14), std(0x7f8790, 0.4, 0.6)),
    flashBand: m(new THREE.CylinderGeometry(0.039, 0.039, 0.025, 14), std(0x2a6cd6, 0.5, 0.2), 0.03),
    smokeBody: m(new THREE.CylinderGeometry(0.044, 0.044, 0.14, 14), std(0x55624a, 0.75, 0.1)),
    smokeBand: m(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), std(0xe3dccb, 0.8, 0), 0.02),
    top: m(new THREE.CylinderGeometry(0.018, 0.022, 0.035, 10), spoon, 0.085),
    bottle: m(new THREE.CylinderGeometry(0.042, 0.046, 0.13, 14), new THREE.MeshStandardMaterial({ color: 0x7a4718, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.85 })),
    neck: m(new THREE.CylinderGeometry(0.014, 0.03, 0.07, 10), new THREE.MeshStandardMaterial({ color: 0x7a4718, roughness: 0.15, transparent: true, opacity: 0.85 }), 0.095),
    rag: m(new THREE.CylinderGeometry(0.018, 0.012, 0.05, 6), std(0xd8ccb0, 0.95, 0), 0.15),
  };
  return parts;
}

/** A grenade model (about 0.15 m tall, origin at its middle). */
export function nadeMesh(type: NadeId) {
  const P = nadeParts();
  const g = new THREE.Group();
  const add = (...k: string[]) => k.forEach((n) => g.add(P[n].clone()));
  if (type === 'he') add('heBody', 'heTop');
  else if (type === 'flash') add('flashBody', 'flashBand', 'top');
  else if (type === 'smoke') add('smokeBody', 'smokeBand', 'top');
  else add('bottle', 'neck', 'rag');
  g.traverse((o) => (o.castShadow = true));
  return g;
}

interface SpriteSlot { s: THREE.Sprite; m: THREE.SpriteMaterial; off: THREE.Vector3; size: number; spin: number }

/** Thrown grenades, smoke clouds and fire patches. Rules (damage, blinding) live in the match. */
export class Grenades {
  thrown: Thrown[] = [];
  clouds: Cloud[] = [];
  fires: Fire[] = [];
  private smokeSlots: SpriteSlot[][] = [];
  private fireSlots: SpriteSlot[][] = [];
  private meshes: Record<NadeId, THREE.Group[]> = { flash: [], smoke: [], he: [], molotov: [] };
  /** Fired by update(): the match applies the effect. */
  onPop: (n: Thrown) => void = () => {};
  onBounce: (n: Thrown) => void = () => {};

  constructor(private scene: THREE.Scene) {
    const smoke = spriteTex('cloud');
    const flame = spriteTex('flame');
    for (let k = 0; k < POOL; k++) {
      const ss: SpriteSlot[] = [];
      for (let i = 0; i < SMOKE_SPRITES; i++) {
        const shade = 0.78 + Math.random() * 0.12;
        const m = new THREE.SpriteMaterial({ map: smoke, transparent: true, depthWrite: false, opacity: 0, fog: true });
        m.color.setRGB(shade * 1.02, shade, shade * 0.95);
        const s = new THREE.Sprite(m);
        s.visible = false;
        s.renderOrder = 2;
        scene.add(s);
        // a loose dome: wider low down, puffs overlap so it reads as one cloud
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * SMOKE_R * 0.7;
        const size = 3.2 + Math.random() * 1.6;
        // keep most of each puff above the floor so the cloud has no hard bottom edge
        const y = size * 0.32 + Math.random() * 2.2 * (1 - (r / SMOKE_R) * 0.6);
        ss.push({ s, m, off: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r), size, spin: (Math.random() - 0.5) * 0.3 });
      }
      this.smokeSlots.push(ss);
      const fs: SpriteSlot[] = [];
      for (let i = 0; i < FIRE_SPRITES; i++) {
        const m = new THREE.SpriteMaterial({ map: flame, transparent: true, depthWrite: false, opacity: 0, toneMapped: false });
        m.color.setHSL(0.06 + Math.random() * 0.05, 1, 0.58);
        const s = new THREE.Sprite(m);
        s.visible = false;
        scene.add(s);
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * FIRE_R * 0.85;
        fs.push({ s, m, off: new THREE.Vector3(Math.cos(a) * r, 0.45 + Math.random() * 0.3, Math.sin(a) * r), size: 0.8 + Math.random() * 0.7, spin: Math.random() * 10 });
      }
      this.fireSlots.push(fs);
    }
  }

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

  /** Is the line a→b hidden by smoke? */
  blocks(a: THREE.Vector3, b: THREE.Vector3) {
    for (const c of this.clouds) {
      const r = this.cloudR(c) * 0.9;
      if (r < 0.5) continue;
      // distance from the cloud's middle (raised a bit) to the segment
      const cx = c.pos.x, cy = c.pos.y + 1.4, cz = c.pos.z;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const l2 = dx * dx + dy * dy + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((cx - a.x) * dx + (cy - a.y) * dy + (cz - a.z) * dz) / l2));
      const px = a.x + dx * t - cx, py = (a.y + dy * t - cy) * 0.75, pz = a.z + dz * t - cz;
      if (px * px + py * py + pz * pz < r * r) return true;
    }
    return false;
  }

  /** 0..1: how deep inside a smoke cloud a point is. */
  smokeAt(p: THREE.Vector3) {
    let k = 0;
    for (const c of this.clouds) {
      const r = this.cloudR(c);
      if (r < 0.5) continue;
      const d = Math.hypot(p.x - c.pos.x, (p.y - c.pos.y - 1.4) * 0.75, p.z - c.pos.z);
      k = Math.max(k, THREE.MathUtils.clamp((r - d) / (r * 0.45), 0, 1));
    }
    return k;
  }

  private cloudR(c: Cloud) {
    const age = SMOKE_TIME - c.t;
    return SMOKE_R * Math.min(1, age / 1.2) * (c.t < 1.5 ? c.t / 1.5 : 1);
  }

  fireAt(p: THREE.Vector3): Fire | null {
    for (const f of this.fires) if (Math.hypot(p.x - f.pos.x, p.z - f.pos.z) < FIRE_R && p.y < f.pos.y + 1.2 && p.y > f.pos.y - 0.6) return f;
    return null;
  }

  addCloud(at: THREE.Vector3) {
    const slot = this.freeSlot(this.clouds);
    const c: Cloud = { pos: at.clone(), t: SMOKE_TIME, slot };
    this.clouds = this.clouds.filter((o) => o.slot !== slot);
    this.clouds.push(c);
    // smoke puts out fire it covers
    const out = this.fires.filter((f) => f.pos.distanceTo(at) < SMOKE_R + FIRE_R * 0.5);
    for (const f of out) f.t = Math.min(f.t, 0.3);
    return { cloud: c, extinguished: out.length > 0 };
  }

  /** Returns null when the fire would land in smoke (it fizzles). */
  addFire(at: THREE.Vector3, owner: Agent): Fire | null {
    if (this.smokeAt(at.clone().setY(at.y + 1)) > 0.2) return null;
    const slot = this.freeSlot(this.fires);
    const f: Fire = { pos: at.clone(), t: FIRE_TIME, owner, slot, tick: 0 };
    this.fires = this.fires.filter((o) => o.slot !== slot);
    this.fires.push(f);
    return f;
  }

  private freeSlot(list: { slot: number; t: number }[]) {
    for (let s = 0; s < POOL; s++) if (!list.some((o) => o.slot === s)) return s;
    return list.reduce((a, b) => (a.t < b.t ? a : b)).slot; // replace the oldest
  }

  clear() {
    for (const n of this.thrown) n.mesh.visible = false;
    this.thrown = [];
    this.clouds = [];
    this.fires = [];
    for (const ss of [...this.smokeSlots, ...this.fireSlots]) for (const x of ss) x.s.visible = false;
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
        if (p.y < NR || world.overlap(p.x, p.y - NR, p.z, NR, NR * 2)) {
          p.y -= v.y * h;
          if (v.y < 0) { floor = true; v.y = Math.abs(v.y) < 1.2 ? 0 : -v.y * 0.32; v.x *= 0.62; v.z *= 0.62; }
          else v.y *= -0.3;
          hit = true;
        }
        if (p.y < NR) p.y = NR;
        if (hit && sp > 2.5) this.onBounce(n);
        // molotovs break on the first floor they touch
        if (floor && n.type === 'molotov') { n.done = true; break; }
      }
      // rolling friction on the ground
      if (v.y === 0) { const k = Math.max(0, 1 - dt * 3.5); v.x *= k; v.z *= k; }
      n.still = Math.hypot(v.x, v.y, v.z) < 0.25 ? n.still + dt : 0;
      n.mesh.position.copy(p);
      if (n.still === 0) n.mesh.rotation.x += dt * Math.hypot(v.x, v.z) * 6;
      const fuse = NADE_FUSE[n.type];
      if (n.type === 'smoke' ? n.still > 0.3 || n.t > fuse + 2 : n.t >= fuse) n.done = true;
      if (n.done) { n.mesh.visible = false; this.onPop(n); }
    }
    this.thrown = this.thrown.filter((n) => !n.done);

    // clouds: grow, drift, fade
    for (const c of this.clouds) c.t -= dt;
    this.clouds = this.clouds.filter((c) => c.t > 0);
    this.smokeSlots.forEach((ss, slot) => {
      const c = this.clouds.find((o) => o.slot === slot);
      for (const x of ss) {
        if (!c) { x.s.visible = false; continue; }
        const age = SMOKE_TIME - c.t;
        const grow = Math.min(1, age / 1.2);
        const fade = Math.min(1, c.t / 2);
        x.s.visible = true;
        x.s.position.set(c.pos.x + x.off.x * grow, c.pos.y + x.off.y * (0.4 + 0.6 * grow) + age * 0.02, c.pos.z + x.off.z * grow);
        x.s.scale.setScalar(x.size * (0.35 + 0.65 * grow));
        x.m.opacity = 0.92 * fade;
        x.m.rotation += x.spin * dt;
      }
    });

    // fires: flicker
    for (const f of this.fires) f.t -= dt;
    this.fires = this.fires.filter((f) => f.t > 0);
    this.fireSlots.forEach((fs, slot) => {
      const f = this.fires.find((o) => o.slot === slot);
      for (const x of fs) {
        if (!f) { x.s.visible = false; continue; }
        const age = FIRE_TIME - f.t;
        const spread = Math.min(1, 0.3 + age * 1.5);
        const fade = Math.min(1, f.t / 0.8);
        x.spin += dt * (8 + Math.random() * 6);
        x.s.visible = true;
        x.s.position.set(f.pos.x + x.off.x * spread, f.pos.y + x.off.y + Math.abs(Math.sin(x.spin)) * 0.25, f.pos.z + x.off.z * spread);
        x.s.scale.set(x.size * (0.8 + Math.random() * 0.3), x.size * (1.5 + Math.sin(x.spin) * 0.35), 1);
        x.m.opacity = (0.55 + Math.random() * 0.35) * fade;
      }
    });
  }
}
