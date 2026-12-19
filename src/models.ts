import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Team } from './agent';
import { GUN_FILES, models } from './assets';
import { GUNS, type GunId } from './weapons';

/**
 * Soldiers: Quaternius animated mannequin (CC0) wearing team gear, holding the
 * their guns (RETROFLESHED Arsenal 128, low LOD for bots), see CREDITS.md.
 */

const PALETTE: Record<Team, { cloth: number; joint: number; vest: number; accent: number; helmet: number }> = {
  attack: { cloth: 0x3b4657, joint: 0x1c222c, vest: 0x2c3e5c, accent: 0x4f8dff, helmet: 0x283241 },
  defend: { cloth: 0x7a6548, joint: 0x3a2f22, vest: 0x9a6236, accent: 0xff8a3d, helmet: 0x5e4b36 },
};

const shared = {
  boot: new THREE.MeshStandardMaterial({ color: 0x1d1b19, roughness: 0.8 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x24221f, roughness: 0.85 }),
  goggle: new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.1, metalness: 0.6 }),
  lens: new THREE.MeshStandardMaterial({ color: 0x0a1a22, roughness: 0.05, metalness: 0.9, emissive: 0x08202a }),
  strap: new THREE.MeshStandardMaterial({ color: 0x1b1b1a, roughness: 0.9 }),
};

const teamMats = new Map<Team, Record<'cloth' | 'joint' | 'vest' | 'accent' | 'helmet', THREE.MeshStandardMaterial>>();
function mats(team: Team) {
  if (!teamMats.has(team)) {
    const p = PALETTE[team];
    teamMats.set(team, {
      cloth: new THREE.MeshStandardMaterial({ color: p.cloth, roughness: 0.92 }),
      joint: new THREE.MeshStandardMaterial({ color: p.joint, roughness: 0.85 }),
      vest: new THREE.MeshStandardMaterial({ color: p.vest, roughness: 0.75 }),
      accent: new THREE.MeshStandardMaterial({ color: p.accent, roughness: 0.5, emissive: p.accent, emissiveIntensity: 0.35 }),
      helmet: new THREE.MeshStandardMaterial({ color: p.helmet, roughness: 0.55, metalness: 0.2 }),
    });
  }
  return teamMats.get(team)!;
}

function merged(parts: [THREE.BufferGeometry, number, number, number, number?, number?, number?][]) {
  const list = parts.map(([g, x, y, z, rx = 0, ry = 0, rz = 0]) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    c.rotateX(rx); c.rotateY(ry); c.rotateZ(rz);
    c.translate(x, y, z);
    c.deleteAttribute('uv');
    return c;
  });
  return mergeGeometries(list)!;
}
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 3, 8);
const cyl = (r: number, h: number, s = 10) => new THREE.CylinderGeometry(r, r, h, s);

/** Gun clone (grip at origin, barrel -Z, metres). `near` = first-person detail. */
export function gunModel(id: GunId, near = false): THREE.Group {
  const g = models().guns[id];
  return (near ? g.near : g.far).clone(true);
}

const GUN_IDS = Object.keys(GUN_FILES) as GunId[];

// ---------------------------------------------------------------------------
// Animated soldier

const UPPER = /spine_0[23]|neck|head|clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky/i;
const LOCO = ['Idle_Loop', 'Jog_Fwd_Loop', 'Jog_Bwd_Loop', 'Jog_Left_Loop', 'Jog_Right_Loop',
  'Crouch_Idle_Loop', 'Crouch_Fwd_Loop', 'Crouch_Bwd_Loop', 'Crouch_Left_Loop', 'Crouch_Right_Loop'] as const;
const AIM = ['Pistol_Aim_Neutral', 'Pistol_Aim_Up', 'Pistol_Aim_Down', 'Pistol_Shoot', 'Pistol_Reload'] as const;
type LocoId = (typeof LOCO)[number];
type AimId = (typeof AIM)[number];

interface Template {
  scene: THREE.Object3D;
  loco: Record<LocoId, THREE.AnimationClip>;
  aim: Record<AimId, THREE.AnimationClip>;
  death: THREE.AnimationClip[];
}
const templates = new Map<Team, Template>();

function filterClip(c: THREE.AnimationClip, upper: boolean) {
  const tracks = c.tracks.filter((t) => {
    const bone = t.name.split('.')[0];
    if (!upper && /pelvis|root/i.test(bone) && t.name.endsWith('.position')) return true;
    return UPPER.test(bone) === upper;
  });
  return new THREE.AnimationClip(c.name + (upper ? '_up' : '_lo'), c.duration, tracks);
}

function template(team: Team): Template {
  const hit = templates.get(team);
  if (hit) return hit;
  const src = models().soldier;
  const scene = SkeletonUtils.clone(src.scene);
  const M = mats(team);
  const find = (n: string) => src.animations.find((a) => a.name === n)!;
  const bones: Record<string, THREE.Bone> = {};
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone;
    const m = o as THREE.SkinnedMesh;
    if (m.isMesh) {
      m.material = (m.material as THREE.Material).name === 'M_Joints' ? M.joint : M.cloth;
      m.castShadow = true;
      m.frustumCulled = false;
    }
  });

  // pose in the aim stance to place gear and gun in model space, then parent to bones
  const rest = new Map<THREE.Bone, [THREE.Vector3, THREE.Quaternion]>();
  for (const b of Object.values(bones)) rest.set(b, [b.position.clone(), b.quaternion.clone()]);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(find('Pistol_Aim_Neutral')).play();
  mixer.update(0.01);
  scene.updateMatrixWorld(true);
  const head = bones['Head'].getWorldPosition(new THREE.Vector3());
  const chest = bones['spine_03'].getWorldPosition(new THREE.Vector3());
  const pelvis = bones['pelvis'].getWorldPosition(new THREE.Vector3());
  const put = (bone: string, obj: THREE.Object3D) => {
    obj.traverse((o) => (o.castShadow = true));
    scene.add(obj);
    obj.updateMatrixWorld(true);
    bones[bone].attach(obj);
  };
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    return o;
  };
  // the model faces +Z; head centre sits ~0.11m above the head bone
  const hc = head.clone().add(new THREE.Vector3(0, 0.11, 0.02));
  const helmetG = new THREE.Group();
  helmetG.add(mesh(merged([
    [new THREE.SphereGeometry(0.14, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.02, 0],
    [box(0.21, 0.02, 0.07), 0, 0.03, 0.12],
  ]), M.helmet, hc.x, hc.y, hc.z));
  helmetG.add(mesh(merged([[box(0.2, 0.05, 0.05), 0, 0.0, 0.1]]), shared.goggle, hc.x, hc.y, hc.z));
  helmetG.add(mesh(new THREE.PlaneGeometry(0.17, 0.035), shared.lens, hc.x, hc.y, hc.z + 0.126));
  helmetG.add(mesh(merged([[cyl(0.1, 0.09, 12), 0, -0.1, 0]]), shared.strap, hc.x, hc.y, hc.z)); // balaclava collar
  put('Head', helmetG);
  const vest = new THREE.Group();
  vest.add(mesh(merged([
    [box(0.36, 0.36, 0.26), 0, 0, 0],
    [box(0.08, 0.1, 0.05), -0.1, -0.09, 0.15], [box(0.08, 0.1, 0.05), 0, -0.09, 0.15], [box(0.08, 0.1, 0.05), 0.1, -0.09, 0.15],
    [box(0.26, 0.3, 0.12), 0, 0.02, -0.18],
  ]), M.vest, chest.x, chest.y - 0.08, chest.z + 0.01));
  vest.add(mesh(merged([[box(0.37, 0.025, 0.27), 0, 0.1, 0]]), M.accent, chest.x, chest.y - 0.08, chest.z + 0.01));
  put('spine_03', vest);
  const belt = mesh(merged([[box(0.36, 0.08, 0.24), 0, 0, 0], [box(0.1, 0.12, 0.06), 0.16, -0.08, 0.02]]), shared.strap, pelvis.x, pelvis.y + 0.07, pelvis.z + 0.02);
  put('pelvis', belt);
  for (const s of ['l', 'r']) {
    const hand = bones['hand_' + s].getWorldPosition(new THREE.Vector3());
    put('hand_' + s, mesh(new THREE.SphereGeometry(0.05, 8, 6), shared.glove, hand.x, hand.y, hand.z));
    const foot = bones['foot_' + s].getWorldPosition(new THREE.Vector3());
    put('foot_' + s, mesh(merged([[box(0.11, 0.09, 0.24), 0, -0.05, 0.04]]), shared.boot, foot.x, foot.y, foot.z));
    const up = bones['upperarm_' + s].getWorldPosition(new THREE.Vector3());
    const lo = bones['lowerarm_' + s].getWorldPosition(new THREE.Vector3());
    const band = mesh(cyl(0.055, 0.05), M.accent, 0, 0, 0);
    band.position.copy(up).lerp(lo, 0.55);
    band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), lo.clone().sub(up).normalize());
    put('upperarm_' + s, band);
  }
  // guns: grip in the right hand, barrel pointing forward (+Z) between both hands
  const hr = bones['hand_r'].getWorldPosition(new THREE.Vector3());
  const hl = bones['hand_l'].getWorldPosition(new THREE.Vector3());
  for (const id of GUN_IDS) {
    const kind = GUNS[id].id;
    const holder = new THREE.Group();
    holder.name = 'gun:' + id;
    const gun = gunModel(id);
    gun.rotation.y = Math.PI; // fitted guns point -Z; the model faces +Z
    holder.add(gun);
    const mz = new THREE.Object3D();
    mz.name = 'muzzle';
    mz.position.copy(models().guns[id].muzzle).applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    holder.add(mz);
    holder.position.set(hr.x * 0.6 + hl.x * 0.4, hr.y - 0.02, hr.z - (kind === 'rifle' ? 0.02 : 0.0));
    holder.visible = id === 'ak47';
    put('hand_r', holder);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  for (const [b, [p, q]] of rest) { b.position.copy(p); b.quaternion.copy(q); }

  const t: Template = {
    scene,
    loco: Object.fromEntries(LOCO.map((n) => [n, filterClip(find(n), false)])) as Template['loco'],
    aim: Object.fromEntries(AIM.map((n) => [n, filterClip(find(n), true)])) as Template['aim'],
    death: [find('Death01'), find('Death02')],
  };
  templates.set(team, t);
  return t;
}

export interface SoldierState {
  vx: number; vz: number; // world velocity
  yaw: number; pitch: number;
  crouch: number;
  weapon: GunId;
  sinceShot: number;
  reloading: boolean;
}

export class SoldierModel {
  root = new THREE.Group();
  muzzle!: THREE.Object3D;
  private guns = {} as Record<GunId, THREE.Object3D>;
  private shown: GunId = 'ak47';
  private mixer: THREE.AnimationMixer;
  private loco: Record<LocoId, THREE.AnimationAction>;
  private aim: Record<AimId, THREE.AnimationAction>;
  private deaths: THREE.AnimationAction[];
  private dead = false;
  private wasReloading = false;
  private shootW = 0;
  private lastShot = 99;

  constructor(team: Team) {
    const t = template(team);
    const body = SkeletonUtils.clone(t.scene);
    body.rotation.y = Math.PI; // model faces +Z, game forward is -Z
    this.root.add(body);
    body.traverse((o) => {
      if (o.name.startsWith('gun:')) this.guns[o.name.slice(4) as GunId] = o;
    });
    this.muzzle = this.guns.ak47.getObjectByName('muzzle')!;
    this.mixer = new THREE.AnimationMixer(body);
    const act = (c: THREE.AnimationClip) => {
      const a = this.mixer.clipAction(c);
      a.setEffectiveWeight(0).play();
      return a;
    };
    this.loco = Object.fromEntries(LOCO.map((n) => [n, act(t.loco[n])])) as SoldierModel['loco'];
    this.aim = Object.fromEntries(AIM.map((n) => [n, act(t.aim[n])])) as SoldierModel['aim'];
    for (const n of ['Pistol_Shoot', 'Pistol_Reload'] as const) {
      this.aim[n].setLoop(THREE.LoopOnce, 1);
      this.aim[n].clampWhenFinished = true;
    }
    this.deaths = t.death.map((c) => {
      const a = this.mixer.clipAction(c);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = true;
      return a;
    });
    // desync so squads don't move in lockstep
    this.mixer.update(Math.random() * 2);
  }

  reset() {
    this.dead = false;
    for (const a of this.deaths) a.stop();
    this.root.visible = true;
  }

  die() {
    if (this.dead) return;
    this.dead = true;
    for (const a of [...Object.values(this.loco), ...Object.values(this.aim)]) a.setEffectiveWeight(0);
    const d = this.deaths[Math.random() < 0.5 ? 0 : 1];
    d.reset().setEffectiveWeight(1).play();
  }

  update(dt: number, s: SoldierState) {
    if (s.weapon !== this.shown) {
      this.guns[this.shown].visible = false;
      this.shown = s.weapon;
      this.guns[this.shown].visible = true;
      this.muzzle = this.guns[this.shown].getObjectByName('muzzle')!;
    }
    if (this.dead) { this.mixer.update(dt); return; }

    // locomotion blend from velocity in the soldier's own frame
    const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
    const fwd = -(s.vx * sin + s.vz * cos);
    const right = s.vx * cos - s.vz * sin;
    const speed = Math.hypot(fwd, right);
    const move = Math.min(1, speed / 1.2);
    const n = speed || 1;
    const wF = Math.max(0, fwd) / n, wB = Math.max(0, -fwd) / n, wR = Math.max(0, right) / n, wL = Math.max(0, -right) / n;
    const c = Math.min(1, Math.max(0, s.crouch));
    const set = (a: THREE.AnimationAction, w: number) => a.setEffectiveWeight(w);
    const L = this.loco;
    set(L.Idle_Loop, (1 - move) * (1 - c));
    set(L.Jog_Fwd_Loop, move * wF * (1 - c));
    set(L.Jog_Bwd_Loop, move * wB * (1 - c));
    set(L.Jog_Left_Loop, move * wL * (1 - c));
    set(L.Jog_Right_Loop, move * wR * (1 - c));
    set(L.Crouch_Idle_Loop, (1 - move) * c);
    set(L.Crouch_Fwd_Loop, move * wF * c);
    set(L.Crouch_Bwd_Loop, move * wB * c);
    set(L.Crouch_Left_Loop, move * wL * c);
    set(L.Crouch_Right_Loop, move * wR * c);
    const ts = THREE.MathUtils.clamp(speed / (c > 0.5 ? 1.6 : 3.4), 0.6, 1.5);
    for (const id of LOCO) if (id !== 'Idle_Loop' && id !== 'Crouch_Idle_Loop') L[id].timeScale = ts;

    // upper body: aim with pitch, shoot pulses, reload
    const A = this.aim;
    if (s.sinceShot < this.lastShot) {
      A.Pistol_Shoot.reset().play();
      this.shootW = 1;
    }
    this.lastShot = s.sinceShot;
    this.shootW = Math.max(0, this.shootW - dt * 5);
    if (s.reloading && !this.wasReloading) A.Pistol_Reload.reset().play();
    this.wasReloading = s.reloading;
    const r = s.reloading ? 1 : 0;
    const up = THREE.MathUtils.clamp(s.pitch / 0.9, 0, 1), down = THREE.MathUtils.clamp(-s.pitch / 0.9, 0, 1);
    const free = (1 - r) * (1 - this.shootW);
    set(A.Pistol_Aim_Neutral, free * (1 - up - down));
    set(A.Pistol_Aim_Up, free * up);
    set(A.Pistol_Aim_Down, free * down);
    set(A.Pistol_Shoot, (1 - r) * this.shootW);
    set(A.Pistol_Reload, r);
    this.mixer.update(dt);
  }
}

export function buildSoldier(team: Team) {
  return new SoldierModel(team);
}

/** First-person arms + guns (gun from the model registry, neon accent kept). */
export function buildViewmodel(team: Team) {
  const M = mats(team);
  const sleeveGeo = cap(0.045, 0.34);
  const gloveGeo = cap(0.032, 0.05);
  const arm = (gloveAt: [number, number, number], from: [number, number, number]) => {
    const g = new THREE.Group();
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...gloveAt);
    const sleeve = new THREE.Mesh(sleeveGeo, M.cloth);
    sleeve.position.copy(a).lerp(b, 0.5);
    sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const band = new THREE.Mesh(cyl(0.05, 0.04), M.accent);
    band.position.copy(a).lerp(b, 0.25);
    band.quaternion.copy(sleeve.quaternion);
    const glove = new THREE.Mesh(gloveGeo, shared.glove);
    glove.position.copy(b);
    glove.quaternion.copy(sleeve.quaternion);
    g.add(sleeve, band, glove);
    return g;
  };
  // one group per gun: the gun plus both arms, hands placed for its slot
  const guns = {} as Record<GunId, THREE.Group>;
  const muzzle = {} as Record<GunId, THREE.Vector3>;
  for (const id of GUN_IDS) {
    const g = new THREE.Group();
    g.add(gunModel(id, true));
    if (GUNS[id].id === 'rifle') {
      g.add(arm([0.005, -0.02, 0.01], [0.12, -0.3, 0.42]));
      g.add(arm([-0.005, -0.01, -0.28], [-0.2, -0.32, 0.06]));
    } else {
      g.add(arm([0.005, -0.03, 0.02], [0.1, -0.3, 0.42]));
      g.add(arm([-0.022, -0.04, 0.0], [-0.18, -0.32, 0.38]));
    }
    g.visible = false;
    guns[id] = g;
    muzzle[id] = models().guns[id].muzzle.clone();
  }
  return { guns, muzzle };
}
