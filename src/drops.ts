import * as THREE from 'three';
import type { Agent } from './agent';
import { worldGun } from './models';
import type { World } from './physics';
import { GUNS, type GunId } from './weapons';

/** A main gun lying on the ground: dropped with G or by whoever died holding it. */
export interface Drop { id: number; gun: GunId; ammo: number; reserve: number; pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; age: number; from: Agent | null; mesh: THREE.Object3D }

const GUN_IDS = Object.keys(GUNS) as GunId[];
const LIE = 0.05; // height of a gun lying on its side
const MAX = 16;

export class Drops {
  list: Drop[] = [];
  private nextId = 1;
  constructor(private scene: THREE.Scene, private world: World) {}

  private add(id: number, gun: GunId, pos: THREE.Vector3, yaw: number): Drop {
    const mesh = worldGun(gun);
    mesh.rotation.set(0, yaw, Math.PI / 2, 'YXZ');
    mesh.position.copy(pos);
    this.scene.add(mesh);
    const d: Drop = { id, gun, ammo: 0, reserve: 0, pos: pos.clone(), vel: new THREE.Vector3(), yaw, age: 0, from: null, mesh };
    this.list.push(d);
    if (this.list.length > MAX) this.remove(this.list[0]);
    return d;
  }

  /** The agent's main gun leaves its hands. `toss` throws it forward, otherwise it falls where it was. */
  drop(a: Agent, toss: boolean) {
    if (!a.hasRifle) return null;
    const w = a.weapons.rifle;
    const f = new THREE.Vector3(-Math.sin(a.yaw), 0, -Math.cos(a.yaw));
    const p = new THREE.Vector3(a.pos.x, a.pos.y + a.height * 0.6, a.pos.z);
    const d = this.add(this.nextId++, w.def.gun, p, a.yaw + 1.2 + Math.random());
    d.ammo = w.ammo; d.reserve = w.reserve; d.from = a;
    d.vel.copy(f).multiplyScalar(toss ? 7 : 1.2).addScaledVector(a.vel, 0.6).setY(toss ? 3.2 : 1.4);
    a.hasRifle = false;
    if (a.current === 'rifle') a.current = 'pistol';
    return d;
  }

  remove(d: Drop) {
    this.scene.remove(d.mesh);
    this.list = this.list.filter((x) => x !== d);
  }

  clear() { for (const d of [...this.list]) this.remove(d); }

  update(dt: number) {
    for (const d of this.list) {
      d.age += dt;
      if (d.vel.lengthSq() === 0) continue;
      d.vel.y -= 22 * dt;
      const res = this.world.move(d.pos, d.vel.clone().multiplyScalar(dt), 0.12, 0.1, false);
      d.yaw += dt * 5;
      if (res.grounded) { d.vel.set(0, 0, 0); }
      d.mesh.position.set(d.pos.x, d.pos.y + LIE, d.pos.z);
      d.mesh.rotation.set(res.grounded ? 0 : d.vel.y * 0.08, d.yaw, Math.PI / 2, 'YXZ');
    }
  }

  /** The nearest gun an agent could take from here. */
  near(a: { pos: THREE.Vector3 }, r: number, who: Agent | null = null): Drop | null {
    let best: Drop | null = null, bd = r * r;
    for (const d of this.list) {
      if (d.age < (d.from === who && who ? 1.2 : 0.25) || Math.abs(d.pos.y - a.pos.y) > 1.6) continue;
      const q = (d.pos.x - a.pos.x) ** 2 + (d.pos.z - a.pos.z) ** 2;
      if (q < bd) { bd = q; best = d; }
    }
    return best;
  }

  /** Pick it up (ammo and all). */
  take(a: Agent, d: Drop) {
    a.give(d.gun);
    a.weapons.rifle.ammo = d.ammo; a.weapons.rifle.reserve = d.reserve;
    this.remove(d);
  }

  // ---- multiplayer: the host sends what lies where, friends only show it
  pack() { return this.list.map((d) => [d.id, GUN_IDS.indexOf(d.gun), +d.pos.x.toFixed(2), +d.pos.y.toFixed(2), +d.pos.z.toFixed(2), +d.yaw.toFixed(2)]); }
  unpack(rows: number[][]) {
    const seen = new Set<number>();
    for (const [id, g, x, y, z, yaw] of rows) {
      seen.add(id);
      const d = this.list.find((q) => q.id === id) ?? this.add(id, GUN_IDS[g] ?? 'ak47', new THREE.Vector3(x, y, z), yaw);
      d.pos.set(x, y, z);
      d.mesh.position.set(x, y + LIE, z);
      d.mesh.rotation.set(0, yaw, Math.PI / 2, 'YXZ');
      d.age += 0.05;
    }
    for (const d of [...this.list]) if (!seen.has(d.id)) this.remove(d);
  }
}
