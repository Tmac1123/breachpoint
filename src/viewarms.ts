import * as THREE from 'three';
import { dressGun } from './skinart';
import type { Item } from './profile';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { models } from './assets';
import type { NadeId } from './economy';
import { nadeMesh } from './grenades';
import { GUNS, type GunId } from './weapons';

/**
 * First-person arms: the soldier's own skinned arms (Mixamo), cut out of the full body.
 * Each held item has authored hand placements (palm point, knuckle and palm directions, in
 * item space). In view, the item is placed first, a two-bone IK brings each hand onto its
 * placement, and the fingers curl around the grip, so the hands always hold the item.
 */
export type Stance = 'rifle' | 'pistol' | 'knife' | 'nade';
type Side = 'Left' | 'Right';

const ARM_BONE = /^(Left|Right)(Arm|ForeArm|Hand.*)$/;

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const deg = Math.PI / 180;

/** Where each held item sits in view (root space: camera at the origin looking down -Z). */
const HOLD: Record<Stance, { pos: THREE.Vector3; rot: THREE.Euler; twoHand: boolean }> = {
  rifle: { pos: v3(0.2, -0.2, -0.47), rot: new THREE.Euler(-3 * deg, 3 * deg, -4 * deg), twoHand: true },
  pistol: { pos: v3(0.12, -0.13, -0.45), rot: new THREE.Euler(0.03, 3 * deg, 0), twoHand: true },
  knife: { pos: v3(0.15, -0.105, -0.39), rot: new THREE.Euler(0.05, 8 * deg, -8 * deg), twoHand: false },
  nade: { pos: v3(0.13, -0.095, -0.41), rot: new THREE.Euler(0.1, 6 * deg, 0), twoHand: false },
};
/** Knife handle centre and grenade centre in their own model space, so they sit in the fist. */
const KNIFE_HANDLE = v3(-0.005, 0.07, -0.07);

/** Finger curl per joint (degrees): index, middle, ring, pinky, thumb. */
type Curl = [number[], number[], number[], number[], number[]];
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'] as const;
/** Firing hand: three fingers wrapped round the grip, index on the trigger. */
const CURL_TRIGGER: Curl = [[30, 55, 30], [75, 85, 45], [80, 85, 45], [85, 85, 45], [10, 30, 25]];
/** Closed fist (knife, grenade). */
const CURL_FIST: Curl = [[75, 85, 50], [80, 85, 50], [85, 85, 50], [88, 85, 50], [15, 35, 30]];
/** Support hand round a handguard (thicker, so a looser wrap). */
const CURL_GUARD: Curl = [[45, 55, 30], [50, 55, 30], [55, 55, 30], [60, 55, 30], [5, 15, 10]];
/** Support hand cupped round the firing hand. */
const CURL_CUP: Curl = [[55, 60, 30], [60, 60, 30], [65, 60, 30], [70, 60, 30], [0, 10, 10]];
/** A hand placement in item space: palm centre, wrist-to-knuckle direction, palm normal. */
interface Grip { p: THREE.Vector3; f: THREE.Vector3; n: THREE.Vector3 }
const grip = (p: THREE.Vector3, f: THREE.Vector3, n: THREE.Vector3): Grip => {
  f.normalize();
  n.addScaledVector(f, -n.dot(f)).normalize();
  return { p, f, n };
};
/** Firing hand around a pistol grip (grip socket at the origin, barrel -Z). */
const RIGHT_GRIP = grip(v3(0.022, -0.012, 0.018), v3(-0.2, -0.4, -1), v3(-1, 0, -0.15));
/** Support hand cupping the firing hand on a pistol. */
const PISTOL_CUP = grip(v3(-0.03, -0.03, 0.004), v3(0.25, -0.45, -1), v3(1, 0.25, 0));

const SHOULDER_SHIFT: Record<Side, THREE.Vector3> = { Right: v3(-0.01, -0.12, 0), Left: v3(0.04, -0.14, 0) };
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
  /** Hand-local palm normal. */
  n: THREE.Vector3;
  /** Hand-local wrist-to-knuckle direction. */
  f: THREE.Vector3;
  /** Wrist to palm centre, in hand-local axes at unit scale. */
  palm: THREE.Vector3;
  /** Forearm-local palm normal (forearm takes the wrist's twist, like a real radius). */
  foreN: THREE.Vector3;
  meshes: THREE.Mesh[];
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();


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
  private magAt = {} as Record<GunId, THREE.Vector3>;
  private leftGrip = {} as Record<GunId, Grip>;
  knife = new THREE.Group();
  nades = {} as Record<NadeId, THREE.Group>;
  stance: Stance = 'pistol';
  private gun: GunId | null = null;
  private shown: THREE.Object3D | null = null;
  private mats: THREE.MeshStandardMaterial[] = [];
  private reloadT = 0;
  private reloadDur = 1;

  constructor(knifeModel: THREE.Object3D, team: 'attack' | 'defend' = 'attack', tint: [number, number, number] = [1, 1, 1]) {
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
        // the outfit texture is near black; lift it so gloves and sleeves read in first person
        mat.color.setRGB(1.9 * (0.4 + 0.6 * tint[0]), 1.9 * (0.4 + 0.6 * tint[1]), 1.9 * (0.4 + 0.6 * tint[2]));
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
      // reload: the support hand goes to the magazine, just ahead of the grip and below it
      const rifle = GUNS[id].id === 'rifle';
      this.magAt[id] = rifle ? v3(0, -0.12, -0.11) : v3(0, -0.13, 0.03);
      // support hand under the handguard, about halfway to the muzzle; on pistols it cups the firing hand
      this.leftGrip[id] = rifle
        ? grip(v3(0.004, gm.muzzle.y - 0.058, Math.max(-0.36, gm.muzzle.z * 0.5)), v3(0.55, 0.3, -0.8), v3(0.2, 1, 0.1))
        : PISTOL_CUP;
      this.holder[rifle ? 'rifle' : 'pistol'].add(g);
    }
    knifeModel.position.copy(KNIFE_HANDLE).negate();
    // the fist closes around a grip that rakes down and back, so the blade points up and forward
    this.knife.rotation.x = 68 * deg;
    this.knife.add(knifeModel);
    this.knife.visible = false;
    this.holder.knife.add(this.knife);
    for (const id of ['flash', 'smoke', 'he', 'molotov'] as NadeId[]) {
      const g = new THREE.Group();
      const n = nadeMesh(id);
      n.scale.setScalar(0.8);
      // grenade centre in the fist, a little forward of the grip point
      n.position.sub(new THREE.Box3().setFromObject(n).getCenter(new THREE.Vector3())).add(v3(0, -0.01, -0.02));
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
    const hq = wq(hand).invert();
    const palm = wp(hand).lerp(wp(m1), 0.55).sub(wp(hand)).applyQuaternion(hq);
    const fl = wp(m1).sub(wp(hand)).applyQuaternion(hq).normalize();
    // palm normal (right hand: index-to-pinky x knuckles; the left is mirrored), hand-local
    const k2 = wp(i1).sub(wp(p1)).applyQuaternion(hq).normalize();
    const nl = side === 'Right' ? k2.cross(fl).normalize() : fl.clone().cross(k2).normalize();
    nl.addScaledVector(fl, -nl.dot(fl)).normalize();
    const foreN = nl.clone().applyQuaternion(hand.quaternion);
    return { side, shoulder: B('Shoulder'), arm, fore, hand, hinge, n: nl, f: fl, palm, foreN, meshes };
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
    for (const m of this.rig.Left.meshes) m.visible = HOLD[s].twoHand;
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

  private insK = 0;
  private insW = 0;
  /** Put an inventory item's finish and stickers on a first-person gun (null: stock look). */
  setSkin(id: GunId, it: Item | null) { dressGun(this.guns[id].children[0], it); }

  /** Weapon inspect pose, 0..1 (turns the item about its own grip to show its side). */
  inspect(k: number, wobble: number) { this.insK = k; this.insW = wobble; }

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
    const k = this.insK, kw = this.insW;
    holder.position.set(hold.pos.x - k * 0.05, hold.pos.y + k * 0.06, hold.pos.z + k * 0.05);
    holder.rotation.set(hold.rot.x + k * 0.25, hold.rot.y + k * 0.85 + kw, hold.rot.z + k * 0.6);
    holder.updateMatrixWorld(true);
    this.place(this.rig.Right, holder, RIGHT_GRIP, null, null);
    if (hold.twoHand) {
      let mag: THREE.Vector3 | null = null;
      let away: THREE.Vector3 | null = null;
      if (this.reloadT > 0 && this.gun) {
        // support hand: to the magazine, down out of view with it, back up, back to its grip
        const t = 1 - this.reloadT / this.reloadDur;
        const seg = (a: number, b: number) => THREE.MathUtils.smoothstep(t, a, b);
        const toMag = seg(0.05, 0.25) * (1 - seg(0.8, 0.95));
        if (toMag > 0) mag = this.magAt[this.gun];
        const down = seg(0.28, 0.42) * (1 - seg(0.55, 0.75));
        if (down > 0) away = v3(-0.12, -0.35, 0.12).multiplyScalar(down);
        this.reloadMix = toMag;
      } else this.reloadMix = 0;
      this.place(this.rig.Left, holder, this.gun ? this.leftGrip[this.gun] : PISTOL_CUP, mag, away);
    }
    const melee = this.stance === 'knife' || this.stance === 'nade';
    this.curl(this.rig.Right, melee ? CURL_FIST : CURL_TRIGGER);
    if (hold.twoHand) this.curl(this.rig.Left, this.stance === 'rifle' ? CURL_GUARD : CURL_CUP);
    this.rig.Right.hand.updateMatrixWorld(true);
    this.rig.Left.hand.updateMatrixWorld(true);
  }
  private reloadMix = 0;

  /**
   * IK one arm so its hand lands on its captured grip on the item. `toward` (item space) blends
   * the hand toward a point (the magazine) by `reloadMix`; `away` (root space) pulls it off.
   */
  private place(r: ArmRig, item: THREE.Object3D, g: Grip, toward: THREE.Vector3 | null, away: THREE.Vector3 | null) {
    const rootQ = this.root.getWorldQuaternion(_q2);
    const scale = this.root.getWorldScale(_d).x;
    // hand orientation: line the hand's own knuckle and palm axes up with the grip's
    const itemQ = item.getWorldQuaternion(new THREE.Quaternion());
    const fW = g.f.clone().applyQuaternion(itemQ), nW = g.n.clone().applyQuaternion(itemQ);
    const want = new THREE.Matrix4().makeBasis(fW, nW, fW.clone().cross(nW));
    const have = new THREE.Matrix4().makeBasis(r.f, r.n, r.f.clone().cross(r.n));
    const handQ = new THREE.Quaternion().setFromRotationMatrix(want.multiply(have.transpose()));
    // wrist = palm point minus the wrist-to-palm offset
    const P = item.localToWorld(g.p.clone());
    if (toward && this.reloadMix > 0) P.lerp(item.localToWorld(toward.clone()), this.reloadMix);
    const H = P.sub(r.palm.clone().applyQuaternion(handQ).multiplyScalar(scale));
    if (away) H.add(away.clone().applyQuaternion(rootQ).multiplyScalar(scale));
    const nW2 = nW;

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
    this.twist(r.fore, _a.subVectors(H, E).normalize(), r.foreN, nW2);
    r.fore.updateMatrixWorld(true);
    // hand: exact captured orientation
    this.setWorldQ(r.hand, handQ);
  }

  /** Bend each finger toward the palm, every joint about the same axis so the finger stays in one plane. */
  private curl(r: ArmRig, c: Curl) {
    const handQ = r.hand.getWorldQuaternion(new THREE.Quaternion());
    const n = r.n.clone().applyQuaternion(handQ);
    const pre = r.side + 'Hand';
    FINGERS.forEach((name, i) => {
      const b1 = this.bones[pre + name + '1'], b2 = this.bones[pre + name + '2'];
      if (!b1 || !b2) return;
      const d = b2.getWorldPosition(_a).sub(b1.getWorldPosition(_b)).normalize();
      // the thumb closes across the palm, toward the index side
      const axis = new THREE.Vector3().crossVectors(d, n).normalize();
      for (let j = 0; j < 3; j++) {
        const b = this.bones[pre + name + (j + 1)];
        if (!b) continue;
        const q = new THREE.Quaternion().setFromAxisAngle(axis, c[i][j] * deg);
        this.setWorldQ(b, q.multiply(b.getWorldQuaternion(new THREE.Quaternion())));
      }
    });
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
