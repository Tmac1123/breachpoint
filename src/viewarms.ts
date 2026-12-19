import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { models } from './assets';
import type { NadeId } from './economy';
import { nadeMesh } from './grenades';
import { GUNS, type GunId } from './weapons';

/**
 * First-person arms: the soldier's own skinned arms (Mixamo), cut out of the full body.
 * The held item is placed in view first; a two-bone IK then puts each palm on its
 * grip, turns the hand to match and curls the fingers around it. Reload, stab and
 * throw are procedural (the item or the hand targets move, the arms follow).
 */
export type Stance = 'rifle' | 'pistol' | 'knife' | 'nade';
type Side = 'Left' | 'Right';

const ARM_BONE = /^(Left|Right)(Arm|ForeArm|Hand.*)$/;
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const deg = Math.PI / 180;

/** How a hand takes hold: palm contact point and finger/knuckle directions in the item's frame. */
interface Grip {
  at: THREE.Vector3; // contact point (item space)
  fingers: THREE.Vector3; // wrist -> knuckles
  index: THREE.Vector3; // pinky knuckle -> index knuckle
  curl: number; // radians per finger joint
  thumb: number;
  r: number; // distance from palm to the contact point (half the grip thickness)
}
interface Hold {
  pos: THREE.Vector3; // item origin (root space, camera at origin looking down -Z)
  rot: THREE.Euler;
  right: Grip;
  left?: Grip;
}

const HOLD: Record<Stance, Hold> = {
  rifle: {
    pos: v3(0.215, -0.215, -0.42), rot: new THREE.Euler(0.02, 2.5 * deg, 0),
    right: { at: v3(0, 0.0, 0.0), fingers: v3(-0.35, -0.45, -1), index: v3(0, 1, -0.35), curl: 0.95, thumb: 0.55, r: 0.032 },
    left: { at: v3(0, -0.035, -0.3), fingers: v3(0.75, 0.25, -0.55), index: v3(0.15, 0.1, -1), curl: 0.8, thumb: 0.35, r: 0.04 },
  },
  pistol: {
    pos: v3(0.16, -0.15, -0.43), rot: new THREE.Euler(0.02, 3 * deg, 0),
    right: { at: v3(0, 0.0, 0.0), fingers: v3(-0.3, -0.4, -1), index: v3(0, 1, -0.25), curl: 1.0, thumb: 0.45, r: 0.028 },
    left: { at: v3(-0.025, -0.045, 0.005), fingers: v3(0.55, -0.15, -1), index: v3(0, 1, -0.2), curl: 0.9, thumb: 0.3, r: 0.035 },
  },
  knife: {
    pos: v3(0.18, -0.19, -0.33), rot: new THREE.Euler(-0.15, 0.3, 0.1),
    right: { at: v3(0.015, 0.075, -0.07), fingers: v3(-0.55, 0, -1), index: v3(0, 1, 0.15), curl: 1.35, thumb: 0.6, r: 0.022 },
  },
  nade: {
    pos: v3(0.2, -0.17, -0.46), rot: new THREE.Euler(0, 0.2, 0),
    right: { at: v3(0, 0.0, 0.0), fingers: v3(-0.2, 0.35, -1), index: v3(1, 0.1, 0.2), curl: 0.85, thumb: 0.6, r: 0.045 },
  },
};
const SHOULDER_SHIFT: Record<Side, THREE.Vector3> = { Right: v3(-0.01, -0.07, -0.03), Left: v3(0.02, -0.07, -0.05) };
/** Elbow direction per side (root space). */
const POLE: Record<Side, THREE.Vector3> = { Right: v3(0.9, -1, 0.3), Left: v3(-0.8, -1, 0.15) };

interface ArmRig {
  side: Side;
  shoulder: THREE.Bone;
  arm: THREE.Bone;
  fore: THREE.Bone;
  hand: THREE.Bone;
  /** Upper-arm local axis that the elbow bends around. */
  hinge: THREE.Vector3;
  /** Hand-local finger direction, knuckle axis, palm normal, palm centre. */
  f: THREE.Vector3;
  k: THREE.Vector3;
  n: THREE.Vector3;
  palm: THREE.Vector3;
  /** Forearm-local palm normal (forearm takes the wrist's twist, like a real radius). */
  foreN: THREE.Vector3;
  fingers: { bone: THREE.Bone; axis: THREE.Vector3; rest: THREE.Quaternion; thumb: boolean; j: number }[];
  meshes: THREE.Mesh[];
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();

function basis(f: THREE.Vector3, k: THREE.Vector3) {
  const x = f.clone().normalize();
  const z = x.clone().cross(k).normalize();
  const y = z.clone().cross(x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

export class ViewArms {
  root = new THREE.Group();
  private body: THREE.Object3D;
  private bones: Record<string, THREE.Bone> = {};
  private rest = new Map<THREE.Bone, { p: THREE.Vector3; q: THREE.Quaternion }>();
  private rig = {} as Record<Side, ArmRig>;
  /** Item holders (one per stance) in root space. */
  private holder = {} as Record<Stance, THREE.Group>;
  guns = {} as Record<GunId, THREE.Group>;
  muzzles = {} as Record<GunId, THREE.Object3D>;
  private leftAt = {} as Record<GunId, THREE.Vector3>;
  knife = new THREE.Group();
  nades = {} as Record<NadeId, THREE.Group>;
  stance: Stance = 'pistol';
  private gun: GunId | null = null;
  private shown: THREE.Object3D | null = null;
  private mats: THREE.MeshStandardMaterial[] = [];
  private reloadT = 0;
  private reloadDur = 1;

  constructor(knifeModel: THREE.Object3D, team: 'attack' | 'defend' = 'attack') {
    this.body = SkeletonUtils.clone((team === 'attack' ? models().soldierAttack : models().soldier).scene);
    this.root.add(this.body);
    this.body.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o as THREE.Bone;
    });
    const meshes: THREE.SkinnedMesh[] = [];
    this.body.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
    const sideMeshes: Record<Side, THREE.Mesh[]> = { Left: [], Right: [] };
    for (const m of meshes) {
      const parts = this.cut(m);
      for (const side of ['Left', 'Right'] as Side[]) {
        const geo = parts[side];
        if (!geo) continue;
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.metalness = 0;
        mat.metalnessMap = null;
        mat.roughnessMap = null;
        mat.roughness = 0.75;
        this.mats.push(mat);
        const sm = new THREE.SkinnedMesh(geo, mat);
        sm.bind(m.skeleton, m.bindMatrix);
        sm.frustumCulled = false;
        m.parent!.add(sm);
        sideMeshes[side].push(sm);
      }
      m.removeFromParent();
    }

    // face -Z with the eyes at the origin
    this.body.rotation.y = Math.PI;
    this.body.updateMatrixWorld(true);
    const eye = this.bones.Head.getWorldPosition(new THREE.Vector3()).add(v3(0, 0.09, -0.11));
    this.body.position.sub(eye);
    this.body.updateMatrixWorld(true);
    // drop the shoulders a little so the elbows bend and the arms come up into view
    for (const side of ['Left', 'Right'] as Side[]) this.moveBone(this.bones[side + 'Shoulder'], SHOULDER_SHIFT[side]);
    for (const b of Object.values(this.bones)) this.rest.set(b, { p: b.position.clone(), q: b.quaternion.clone() });

    for (const side of ['Left', 'Right'] as Side[]) this.rig[side] = this.measure(side, sideMeshes[side]);

    // items
    for (const s of Object.keys(HOLD) as Stance[]) {
      const h = new THREE.Group();
      h.position.copy(HOLD[s].pos);
      h.rotation.copy(HOLD[s].rot);
      this.root.add(h);
      this.holder[s] = h;
    }
    for (const id of Object.keys(GUNS) as GunId[]) {
      const g = new THREE.Group();
      const gm = models().guns[id];
      g.add(gm.near.clone(true));
      const mz = new THREE.Object3D();
      mz.position.copy(gm.muzzle);
      g.add(mz);
      g.visible = false;
      this.guns[id] = g;
      this.muzzles[id] = mz;
      // support hand under the handguard: about halfway to the muzzle, below the barrel line
      const rifle = GUNS[id].id === 'rifle';
      this.leftAt[id] = rifle ? v3(0, Math.min(-0.03, gm.muzzle.y - 0.06), gm.muzzle.z * 0.5) : HOLD.pistol.left!.at.clone();
      this.holder[rifle ? 'rifle' : 'pistol'].add(g);
    }
    this.knife.add(knifeModel);
    this.knife.visible = false;
    this.holder.knife.add(this.knife);
    for (const id of ['flash', 'smoke', 'he', 'molotov'] as NadeId[]) {
      const g = new THREE.Group();
      const n = nadeMesh(id);
      n.scale.setScalar(0.8);
      // grenade centre in the palm
      n.position.sub(new THREE.Box3().setFromObject(n).getCenter(new THREE.Vector3()));
      g.add(n);
      g.visible = false;
      this.nades[id] = g;
      this.holder.nade.add(g);
    }
    this.setStance('pistol');
  }

  /** Bone axes that IK needs, measured in the rest (T) pose. */
  private measure(side: Side, meshes: THREE.Mesh[]): ArmRig {
    const B = (n: string) => this.bones[side + n];
    const arm = B('Arm'), fore = B('ForeArm'), hand = B('Hand');
    const wq = (b: THREE.Object3D) => b.getWorldQuaternion(new THREE.Quaternion());
    const wp = (b: THREE.Object3D) => b.getWorldPosition(new THREE.Vector3());
    // the elbow flexes so the forearm swings forward: hinge = armDir x forward
    const armDir = wp(fore).sub(wp(arm)).normalize();
    const hingeW = armDir.clone().cross(v3(0, 0, -1)).normalize();
    const hinge = hingeW.applyQuaternion(wq(arm).invert());
    const m1 = B('HandMiddle1'), i1 = B('HandIndex1'), p1 = B('HandPinky1');
    const f = m1.position.clone().normalize();
    const k = i1.position.clone().sub(p1.position).normalize();
    // right hand: palm = k x f; left (mirrored): f x k
    const n = side === 'Right' ? k.clone().cross(f).normalize() : f.clone().cross(k).normalize();
    const palm = m1.position.clone().multiplyScalar(0.5).addScaledVector(n, 0.012);
    const foreN = n.clone().applyQuaternion(hand.quaternion);
    // finger curl axes in each finger bone's own frame
    const fingers: ArmRig['fingers'] = [];
    const handW = wq(hand);
    const curlAxisW = (side === 'Right' ? k.clone() : k.clone().negate()).applyQuaternion(handW);
    const thumbAxisW = (side === 'Right' ? f.clone().negate() : f.clone()).applyQuaternion(handW);
    for (const name of [...FINGERS, 'Thumb']) {
      for (let j = 1; j <= 3; j++) {
        const b = B(`Hand${name}${j}`);
        if (!b) continue;
        const thumb = name === 'Thumb';
        const axis = (thumb ? thumbAxisW : curlAxisW).clone().applyQuaternion(wq(b).invert()).normalize();
        fingers.push({ bone: b, axis, rest: b.quaternion.clone(), thumb, j });
      }
    }
    return { side, shoulder: B('Shoulder'), arm, fore, hand, hinge, f, k, n, palm, foreN, fingers, meshes };
  }

  /** Split a skinned mesh into left/right arm geometry (triangles whose vertices all lean on arm bones). */
  private cut(m: THREE.SkinnedMesh): Record<Side, THREE.BufferGeometry | null> {
    const g = m.geometry;
    const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    const bones = m.skeleton.bones;
    const n = si.count;
    const side = new Int8Array(n); // 0 = not arm, 1 = left, 2 = right
    for (let v = 0; v < n; v++) {
      let best = -1, bw = 0;
      for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; best = si.getComponent(v, k); } }
      const name = bones[best]?.name ?? '';
      side[v] = ARM_BONE.test(name) ? (name.startsWith('Left') ? 1 : 2) : 0;
    }
    const idx = g.getIndex()!;
    const L: number[] = [], R: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      const s = side[a];
      if (s && side[b] === s && side[c] === s) (s === 1 ? L : R).push(a, b, c);
    }
    const make = (list: number[]) => {
      if (!list.length) return null;
      const out = g.clone();
      out.setIndex(list);
      out.clearGroups();
      return out;
    };
    return { Left: make(L), Right: make(R) };
  }

  setStance(s: Stance) {
    this.stance = s;
    for (const k of Object.keys(this.holder) as Stance[]) this.holder[k].visible = k === s;
    const twoHand = !!HOLD[s].left;
    for (const m of this.rig.Left.meshes) m.visible = twoHand;
  }

  /** Show what's in hand. */
  hold(item: { gun?: GunId; knife?: boolean; nade?: NadeId }) {
    const obj = item.knife ? this.knife : item.nade ? this.nades[item.nade] : this.guns[item.gun!];
    const stance: Stance = item.knife ? 'knife' : item.nade ? 'nade' : GUNS[item.gun!].id === 'rifle' ? 'rifle' : 'pistol';
    this.gun = item.gun ?? null;
    if (stance !== this.stance) this.setStance(stance);
    if (obj === this.shown) return;
    if (this.shown) this.shown.visible = false;
    obj.visible = true;
    this.shown = obj;
  }

  playReload(dur = 2.4) { this.reloadDur = dur; this.reloadT = dur; }
  playStab() { /* the whole view swings forward (player.ts); the hand stays on the knife */ }
  playThrow() { /* the view arcs back and forward (player.ts) */ }
  cancelReload() { this.reloadT = 0; }

  update(dt: number) {
    this.reloadT = Math.max(0, this.reloadT - dt);
    // reset to the rest pose, then solve both arms
    for (const [b, r] of this.rest) { b.position.copy(r.p); b.quaternion.copy(r.q); }
    this.root.updateMatrixWorld(true);
    const hold = HOLD[this.stance];
    const holder = this.holder[this.stance];
    this.place(this.rig.Right, holder, hold.right, hold.right.at, null);
    if (hold.left) {
      let at = this.gun ? this.leftAt[this.gun] : hold.left.at;
      let away: THREE.Vector3 | null = null;
      if (this.reloadT > 0) {
        // support hand: to the magazine, down out of view with it, back up, back to the handguard
        const t = 1 - this.reloadT / this.reloadDur;
        const mag = v3(0, -0.11, this.stance === 'rifle' ? -0.1 : 0.0);
        const seg = (a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
        const toMag = seg(0.05, 0.25) * (1 - seg(0.8, 0.95));
        at = at.clone().lerp(mag, toMag);
        const down = seg(0.28, 0.42) * (1 - seg(0.55, 0.75));
        if (down > 0) away = v3(-0.12, -0.35, 0.12).multiplyScalar(down);
      }
      this.place(this.rig.Left, holder, hold.left, at, away);
    }
  }

  /** IK one arm so its palm grips `at` (item space), optionally pulled `away` (root space). */
  private place(r: ArmRig, item: THREE.Object3D, g: Grip, at: THREE.Vector3, away: THREE.Vector3 | null) {
    const rootQ = this.root.getWorldQuaternion(_q2);
    const scale = this.root.getWorldScale(_d).x;
    const itemQ = item.getWorldQuaternion(new THREE.Quaternion());
    // target hand orientation (world)
    const handQ = itemQ.clone().multiply(basis(g.fingers, g.index)).multiply(basis(r.f, r.k).invert());
    // contact point -> hand bone origin: back off along the palm normal, then by the palm centre
    const contact = item.localToWorld(at.clone());
    if (away) contact.add(away.clone().applyQuaternion(rootQ).multiplyScalar(scale));
    const nW = r.n.clone().applyQuaternion(handQ);
    const palmW = r.palm.clone().applyQuaternion(handQ).multiplyScalar(scale);
    const H = contact.addScaledVector(nW, -g.r * scale).sub(palmW);

    // two-bone IK
    const S = r.arm.getWorldPosition(new THREE.Vector3());
    const E0 = r.fore.getWorldPosition(new THREE.Vector3());
    const H0 = r.hand.getWorldPosition(new THREE.Vector3());
    const a = S.distanceTo(E0), b = E0.distanceTo(H0);
    let d = S.distanceTo(H);
    const reach = (a + b) * 0.97;
    if (d > reach) {
      // the shoulder is off screen: slide it toward the hand instead of over-straightening the arm
      const shift = _a.subVectors(H, S).normalize().multiplyScalar(d - reach);
      this.moveBone(r.shoulder, shift);
      S.add(shift); E0.add(shift);
      d = reach;
    }
    const u = _b.subVectors(H, S).normalize();
    const x = (a * a - b * b + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, a * a - x * x));
    const pole = POLE[r.side].clone().applyQuaternion(rootQ);
    const p = pole.addScaledVector(u, -pole.dot(u)).normalize();
    const E = S.clone().addScaledVector(u, x).addScaledVector(p, h);

    this.aim(r.arm, E0, E);
    // twist the upper arm so the elbow hinges in the IK plane
    const planeN = _c.subVectors(E, S).cross(_a.subVectors(H, E)).normalize();
    this.twist(r.arm, _a.subVectors(E, S).normalize(), r.hinge, planeN);
    r.arm.updateMatrixWorld(true);
    this.aim(r.fore, r.hand.getWorldPosition(new THREE.Vector3()), H);
    this.twist(r.fore, _a.subVectors(H, E).normalize(), r.foreN, nW);
    r.fore.updateMatrixWorld(true);
    // hand: exact orientation
    this.setWorldQ(r.hand, handQ);
    // fingers wrap the grip
    for (const fb of r.fingers) {
      const amt = fb.thumb ? g.thumb * (fb.j === 1 ? 0.6 : 1) : g.curl * (fb.j === 1 ? 0.9 : fb.j === 2 ? 1.15 : 0.85);
      fb.bone.quaternion.copy(fb.rest).multiply(_q.setFromAxisAngle(fb.axis, amt));
    }
    r.hand.updateMatrixWorld(true);
  }

  /** Rotate bone (in world space) so its child at `from` swings to `to`. */
  private aim(bone: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3) {
    const o = bone.getWorldPosition(new THREE.Vector3());
    const cur = from.clone().sub(o).normalize();
    const want = to.clone().sub(o).normalize();
    const delta = new THREE.Quaternion().setFromUnitVectors(cur, want);
    this.setWorldQ(bone, delta.multiply(bone.getWorldQuaternion(new THREE.Quaternion())));
  }

  /** Spin bone about its own axis so local vector `local` lines up with world `target` (around `axis`). */
  private twist(bone: THREE.Bone, axis: THREE.Vector3, local: THREE.Vector3, target: THREE.Vector3) {
    const wq = bone.getWorldQuaternion(new THREE.Quaternion());
    const cur = local.clone().applyQuaternion(wq);
    cur.addScaledVector(axis, -cur.dot(axis));
    const t = target.clone().addScaledVector(axis, -target.dot(axis));
    if (cur.lengthSq() < 1e-8 || t.lengthSq() < 1e-8) return;
    cur.normalize(); t.normalize();
    const ang = Math.atan2(_d.crossVectors(cur, t).dot(axis), cur.dot(t));
    this.setWorldQ(bone, new THREE.Quaternion().setFromAxisAngle(axis, ang).multiply(wq));
  }

  private setWorldQ(bone: THREE.Object3D, q: THREE.Quaternion) {
    const pq = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(pq.invert().multiply(q));
    bone.updateMatrixWorld(true);
  }

  private moveBone(bone: THREE.Object3D, worldDelta: THREE.Vector3) {
    const wpos = bone.getWorldPosition(new THREE.Vector3()).add(worldDelta);
    _m.copy(bone.parent!.matrixWorld).invert();
    bone.position.copy(wpos.applyMatrix4(_m));
    bone.updateMatrixWorld(true);
  }

  muzzleWorld(gun: GunId, out: THREE.Vector3) {
    return this.muzzles[gun].getWorldPosition(out);
  }

  setEnv(map: THREE.Texture | null) {
    for (const m of this.mats) m.envMapIntensity = map ? 0.6 : 0;
  }
}
