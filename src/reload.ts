import * as THREE from 'three';
import type { GunId } from './weapons';

/**
 * First-person reloads that use the real magazine: the gun's magazine is cut out of its mesh
 * once (triangles inside a box under the receiver, or the model's own magazine node), so the
 * support hand can grab it, pull it out and seat a fresh one. Shotguns feed shells instead.
 * All numbers are in the gun model's own space (the same space as its grip and muzzle sockets).
 */

interface MagSpec {
  /** Triangles whose centre lies in this box belong to the magazine. */
  box?: [number, number, number, number, number, number];
  /** Or: every mesh whose name contains this. */
  node?: string;
  /** Where the hand takes hold of it. */
  grab: [number, number, number];
  /** Direction it slides out (normalized on use). */
  out: [number, number, number];
  /** Pistols: most of the magazine is hidden in the grip, so add a plain body above the base plate. */
  body?: [number, number, number];
  /** Shotguns: shells pushed into the loading port, this many per reload. */
  shells?: number;
}

const MAGS: Partial<Record<GunId, MagSpec>> = {
  ak47: { box: [-0.03, -0.2, -0.1, 0.03, -0.006, 0.034], grab: [0, -0.085, -0.035], out: [0, -1, -0.35] },
  m4: { box: [-0.03, -0.2, -0.056, 0.03, -0.038, 0.024], grab: [0, -0.085, -0.016], out: [0, -1, -0.1] },
  scar: { box: [-0.03, -0.2, -0.075, 0.03, -0.042, 0.01], grab: [0, -0.088, -0.032], out: [0, -1, -0.12] },
  mp5: { box: [-0.03, -0.2, -0.13, 0.03, -0.012, -0.03], grab: [0, -0.07, -0.088], out: [0, -1, -0.45] },
  mp9: { node: 'Magazine', grab: [0, -0.085, 0.006], out: [0, -1, 0.12] },
  awm: { box: [-0.03, -0.05, 0.06, 0.03, 0.09, 0.16], grab: [0, 0.02, 0.11], out: [0, -1, 0] },
  glock: { box: [-0.03, -0.075, 0.035, 0.03, -0.058, 0.105], grab: [0, -0.064, 0.07], out: [0, -1, 0.38], body: [0.021, 0.034, 0.075] },
  beretta: { box: [-0.03, -0.078, 0.038, 0.03, -0.06, 0.11], grab: [0, -0.066, 0.074], out: [0, -1, 0.32], body: [0.023, 0.036, 0.078] },
  deagle: { box: [-0.03, -0.085, 0.055, 0.03, -0.066, 0.135], grab: [0, -0.074, 0.095], out: [0, -1, 0.3], body: [0.024, 0.04, 0.085] },
  m870: { grab: [0, -0.012, 0.1], out: [0, -1, 0.15], shells: 4 },
  // the rest come with the magazine as its own part (tools/gun-asset-more.mjs)
  usp: { node: 'Magazine', grab: [0, -0.066, 0.075], out: [0, -1, 0.32] },
  p226: { node: 'Magazine', grab: [0, -0.066, 0.07], out: [0, -1, 0.32] },
  fiveseven: { node: 'Magazine', grab: [0, -0.066, 0.068], out: [0, -1, 0.3] },
  cz75: { node: 'Magazine', grab: [0, -0.06, 0.075], out: [0, -1, 0.32] },
  aps: { node: 'Magazine', grab: [0, -0.066, -0.058], out: [0, -1, 0.25] },
  magnum: { grab: [0, 0.03, 0.03], out: [-0.3, -1, 0.2], shells: 1 },
  uzi: { node: 'Magazine', grab: [0, -0.085, -0.08], out: [0, -1, 0.1] },
  mp7: { node: 'Magazine', grab: [0, -0.09, 0.04], out: [0, -1, 0.1] },
  vector: { node: 'Magazine', grab: [0, -0.08, -0.11], out: [0, -1, -0.12] },
  p90: { node: 'Magazine', grab: [-0.02, 0.035, 0.0], out: [-1, -0.55, 0.1] },
  bizon: { node: 'Magazine', grab: [0, -0.012, -0.16], out: [0, -1, -0.35] },
  m1014: { grab: [0, 0.015, 0.09], out: [0, -1, 0.15], shells: 4 },
  sawedoff: { grab: [0, 0.05, 0.02], out: [-0.2, -1, 0.35], shells: 2 },
  ksg: { grab: [0, -0.01, 0.17], out: [0, -1, 0.1], shells: 4 },
  m249: { node: 'Magazine', grab: [-0.02, -0.11, 0.02], out: [-0.25, -1, 0] },
  pkm: { node: 'Magazine', grab: [0.02, -0.12, 0.035], out: [-0.1, -1, 0] },
  galil: { node: 'Magazine', grab: [0, -0.09, -0.18], out: [0, -1, -0.35] },
  famas: { node: 'Magazine', grab: [0, -0.1, 0.19], out: [0, -1, -0.1] },
  hk416: { node: 'Magazine', grab: [0, -0.09, -0.022], out: [0, -1, -0.12] },
  sg550: { node: 'Magazine', grab: [0, -0.09, -0.175], out: [0, -1, -0.3] },
  aug: { node: 'Magazine', grab: [0, -0.09, 0.19], out: [0, -1, -0.1] },
  scout: { node: 'Magazine', grab: [0, -0.03, 0.108], out: [0, -1, 0] },
  svd: { node: 'Magazine', grab: [0, -0.085, 0.125], out: [0, -1, -0.2] },
  m110: { node: 'Magazine', grab: [0, -0.09, 0.04], out: [0, -1, -0.12] },
};

const _c = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** A gun's magazine, split out so it can move on its own. */
export class Mag {
  /** Moves the magazine; its origin is the grab point (gun space when seated). */
  group = new THREE.Group();
  grab: THREE.Vector3;
  out: THREE.Vector3;
  shells: number;
  /** Model space to the holder's space (the model is shifted so its grip sits at the origin). */
  base = new THREE.Vector3();

  constructor(public spec: MagSpec) {
    this.grab = new THREE.Vector3(...spec.grab);
    this.out = new THREE.Vector3(...spec.out).normalize();
    this.shells = spec.shells ?? 0;
    this.group.position.copy(this.grab);
  }

  /** Put the magazine `off` (gun space) from its seat, and show or hide it. */
  set(off: THREE.Vector3, tilt: number, visible: boolean) {
    this.group.position.copy(this.grab).add(off);
    this.group.rotation.set(tilt, 0, tilt * 0.4);
    this.group.visible = visible;
  }
}

/** Cut the magazine out of a gun model (in place). Returns null for guns without one. */
export function splitMag(gun: THREE.Object3D, id: GunId): Mag | null {
  const spec = MAGS[id];
  if (!spec) return null;
  const mag = new Mag(spec);
  // the model itself sits inside the fitted group, offset so the grip is at the origin
  const model = gun.children[0] ?? gun;
  mag.base.copy(model.position);
  if (spec.shells) return mag; // nothing to cut: shells come from the belt
  model.add(mag.group);
  model.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const toMag = new THREE.Matrix4().makeTranslation(-mag.grab.x, -mag.grab.y, -mag.grab.z);
  const meshes: THREE.Mesh[] = [];
  model.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) {
    const M = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld); // mesh -> gun space
    let named = '';
    for (let o: THREE.Object3D | null = m; o && o !== model; o = o.parent) named += o.name + ' ';
    if ((spec.node && named.includes(spec.node)) || /Ammo_Visible/.test(named)) {
      // the whole part travels with the magazine (the top round included)
      const c = m.clone();
      c.matrixAutoUpdate = true;
      new THREE.Matrix4().multiplyMatrices(toMag, M).decompose(c.position, c.quaternion, c.scale);
      mag.group.add(c);
      m.visible = false;
      m.userData.cutAway = true;
      continue;
    }
    if (!spec.box) continue;
    const g = m.geometry as THREE.BufferGeometry;
    const pos = g.attributes.position;
    const index = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
    const [x0, y0, z0, x1, y1, z1] = spec.box;
    const keep: number[] = [], take: number[] = [];
    for (let i = 0; i < index.length; i += 3) {
      _c.fromBufferAttribute(pos, index[i]);
      _a.fromBufferAttribute(pos, index[i + 1]);
      _b.fromBufferAttribute(pos, index[i + 2]);
      _c.add(_a).add(_b).divideScalar(3).applyMatrix4(M);
      const inside = _c.x > x0 && _c.x < x1 && _c.y > y0 && _c.y < y1 && _c.z > z0 && _c.z < z1;
      (inside ? take : keep).push(index[i], index[i + 1], index[i + 2]);
    }
    if (!take.length) continue;
    const share = (idx: number[]) => {
      const n = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) n.setAttribute(k, a);
      n.setIndex(idx);
      n.boundingSphere = g.boundingSphere;
      return n;
    };
    m.geometry = share(keep);
    const part = new THREE.Mesh(share(take), m.material);
    part.name = 'mag';
    new THREE.Matrix4().multiplyMatrices(toMag, M).decompose(part.position, part.quaternion, part.scale);
    part.castShadow = m.castShadow;
    mag.group.add(part);
  }
  if (spec.body) {
    // pistols: the magazine tube above the base plate, mostly inside the grip until it drops
    const [w, d, h] = spec.body;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.45, metalness: 0.6 }));
    const up = mag.out.clone().negate();
    body.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
    body.position.copy(up).multiplyScalar(h / 2 + 0.002);
    body.name = 'mag';
    mag.group.add(body);
  }
  return mag;
}

const ss = (t: number, a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);

/** Where things are at reload progress t (0..1). */
export interface ReloadPose {
  /** 0..1: how much the support hand follows the magazine instead of its usual grip. */
  hand: number;
  /** Magazine offset from its seat (gun space), and whether it shows. */
  off: THREE.Vector3;
  magVisible: boolean;
  tilt: number;
  /** Gun roll and pitch toward the support hand, so you can see the magazine well. */
  roll: number;
  pitch: number;
}

const _off = new THREE.Vector3();
export function reloadPose(mag: Mag, t: number): ReloadPose {
  const roll = 0.2 * ss(t, 0.02, 0.18) * (1 - ss(t, 0.82, 0.98));
  const pitch = 0.06 * ss(t, 0.02, 0.18) * (1 - ss(t, 0.82, 0.98));
  if (mag.shells) {
    // shotgun: fetch a shell from the belt, push it up into the port, again for each shell
    const hand = ss(t, 0.04, 0.14) * (1 - ss(t, 0.88, 0.98));
    const n = mag.shells, a = 0.14, b = 0.86;
    let depth = 0;
    if (t > a && t < b) {
      const u = ((t - a) / (b - a)) * n;
      const f = u - Math.floor(u);
      depth = f < 0.55 ? Math.sin((f / 0.55) * Math.PI) : 0; // down, back up, then a push
    }
    _off.copy(mag.out).multiplyScalar(0.16 * depth);
    _off.z += 0.05 * depth;
    return { hand, off: _off, magVisible: false, tilt: 0, roll: roll * 0.6, pitch: pitch * 0.5 };
  }
  // magazine: grab, pull out and away, out of view, a fresh one comes up, seat it with a push
  const hand = ss(t, 0.03, 0.16) * (1 - ss(t, 0.84, 0.97));
  const outK = ss(t, 0.16, 0.36); // old one sliding out
  const inK = 1 - ss(t, 0.56, 0.76); // fresh one coming in
  const k = t < 0.46 ? outK : inK;
  const far = 0.42 * k * k + 0.08 * k;
  _off.copy(mag.out).multiplyScalar(far);
  _off.z += 0.12 * k * k; // toward you as it leaves
  // the seating push: a quick overshoot up into the well
  const push = ss(t, 0.74, 0.79) * (1 - ss(t, 0.79, 0.86));
  _off.addScaledVector(mag.out, -0.012 * push);
  const tilt = -0.5 * k * k;
  const magVisible = t < 0.4 || t > 0.5;
  return { hand, off: _off, magVisible, tilt, roll, pitch };
}
