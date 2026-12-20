import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { STAND_H, type Team } from './agent';
import { GUN_FILES, models } from './assets';
import { GUNS, type GunId } from './weapons';
import type { NadeId } from './economy';
import { nadeMesh } from './grenades';

/**
 * Soldiers: Mixamo character and rifle animations, team-tinted with armbands, holding
 * their guns (RETROFLESHED Arsenal 128, low LOD for bots), see CREDITS.md.
 */

const PALETTE: Record<Team, { cloth: number; joint: number; vest: number; accent: number; helmet: number }> = {
  attack: { cloth: 0x3b4657, joint: 0x1c222c, vest: 0x2c3e5c, accent: 0x4f8dff, helmet: 0x283241 },
  defend: { cloth: 0x7a6548, joint: 0x3a2f22, vest: 0x9a6236, accent: 0xff8a3d, helmet: 0x5e4b36 },
};

const shared = {
  glove: new THREE.MeshStandardMaterial({ color: 0x24221f, roughness: 0.85 }),
  accentKnife: new THREE.MeshStandardMaterial({ color: 0x2ad4ff, emissive: 0x2ad4ff, emissiveIntensity: 1.6, roughness: 0.4 }),
};

/** Soldier materials, for the player-contrast setting. */
const SOLDIER_MATS = new Set<THREE.MeshStandardMaterial>();
let playerContrast = true;
/**
 * Boost player contrast (CS2 has the same option): soldiers skip the distance haze, so a far
 * enemy stays a dark, sharp shape against the bright walls instead of fading into them.
 */
export function setPlayerContrast(on: boolean) {
  if (on === playerContrast) return;
  playerContrast = on;
  for (const m of SOLDIER_MATS) { m.fog = !on; m.needsUpdate = true; }
}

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

/** Clips packed into soldier.glb (Mixamo, root motion removed by the asset script). */
const LOCO = ['Idle', 'Walk', 'Back', 'WalkL', 'WalkR', 'Run', 'RunBack', 'RunL', 'RunR', 'CrouchIdle', 'CrouchWalk', 'CrouchBack', 'CrouchL', 'CrouchR', 'Jump'] as const;
type LocoId = (typeof LOCO)[number];
/** Ground speed (m/s) each clip was authored at (measured from Mixamo root motion), for matching foot speed. */
const CLIP_SPEED: Partial<Record<LocoId, number>> = {
  Walk: 1.9, Back: 1.9, WalkL: 1.9, WalkR: 1.9, Run: 4.8, RunBack: 4.8, RunL: 4.8, RunR: 4.8,
  CrouchWalk: 2, CrouchBack: 2, CrouchL: 2, CrouchR: 2,
};
const DEATHS = ['Death', 'DeathBack', 'DeathHead', 'DeathSide'] as const;
export type Gesture = 'stab' | 'throw';
const UPPER = /Spine1|Spine2|Neck|Head|Shoulder|Arm|Hand/;

/** Mixamo characters are ~1.79m; drawn at the game's stand height (2.3 m, see agent.ts). */
const SOLDIER_SCALE = STAND_H / 1.79;

const TEAM_TINT: Record<Team, number> = { attack: 0xdde3ee, defend: 0xf2e6d0 }; // light: each team has its own character

interface Template {
  scene: THREE.Object3D;
  loco: Record<LocoId, THREE.AnimationClip>;
  fire: THREE.AnimationClip;
  reload: THREE.AnimationClip;
  pistol: THREE.AnimationClip;
  gestures: Record<Gesture, THREE.AnimationClip>;
  deaths: THREE.AnimationClip[];
}
const templates = new Map<Team, Template>();

function upperOnly(c: THREE.AnimationClip) {
  return new THREE.AnimationClip(c.name + '_up', c.duration, c.tracks.filter((t) => UPPER.test(t.name.split('.')[0])));
}

function template(team: Team): Template {
  const hit = templates.get(team);
  if (hit) return hit;
  const src = models().soldier; // animations
  const scene = SkeletonUtils.clone((team === 'attack' ? models().soldierAttack : src).scene);
  const M = mats(team);
  const find = (n: string) => {
    const c = src.animations.find((a) => a.name === n);
    if (!c) throw new Error('soldier.glb is missing clip ' + n);
    return c;
  };
  const bones: Record<string, THREE.Bone> = {};
  const tinted = new Map<THREE.Material, THREE.Material>();
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) bones[o.name] = o as THREE.Bone;
    const m = o as THREE.SkinnedMesh;
    if (m.isMesh) {
      const base = m.material as THREE.MeshStandardMaterial;
      if (!tinted.has(base)) {
        const t = base.clone();
        // the Mixamo outfit textures are very dark; lift them so bots read as clothed people
        // in hard daylight (CS:GO models are mid-toned), not black silhouettes
        t.color.setHex(TEAM_TINT[team]).multiplyScalar(team === 'attack' ? 3.2 : 1.5);
        // Mixamo's metal/roughness map marks the boot soles glossy, so face-up soles mirrored the
        // blue sky. Cloth, leather and rubber read fine as fully matte non-metal.
        t.metalness = 0;
        t.metalnessMap = null;
        t.roughnessMap = null;
        t.roughness = 0.82;
        // its normal map also bends the sole normals up into the sky light (blue soles at
        // some angles), and at bot distance it adds nothing
        t.normalMap = null;
        // grazing-angle reflections of the blue sky still tinted the sole edges blue; cloth
        // and rubber barely reflect, so keep only a little of the sky light
        t.envMapIntensity = 0.3;
        t.fog = !playerContrast;
        SOLDIER_MATS.add(t);
        tinted.set(base, t);
      }
      m.material = tinted.get(base)!;
      m.castShadow = true;
      m.frustumCulled = false;
    }
  });

  // pose in the rifle stance to place the guns and armbands, then parent them to bones
  const rest = new Map<THREE.Bone, [THREE.Vector3, THREE.Quaternion]>();
  for (const b of Object.values(bones)) rest.set(b, [b.position.clone(), b.quaternion.clone()]);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(find('Idle')).play();
  mixer.update(0.3);
  scene.updateMatrixWorld(true);
  const wp = (n: string) => bones[n].getWorldPosition(new THREE.Vector3());
  const put = (bone: string, obj: THREE.Object3D) => {
    obj.traverse((o) => (o.castShadow = true));
    scene.add(obj);
    obj.updateMatrixWorld(true);
    bones[bone].attach(obj);
  };
  // team armbands (the character's own gear is dark, so these carry the colour)
  for (const s of ['Left', 'Right']) {
    const up = wp(s + 'Arm'), lo = wp(s + 'ForeArm');
    const band = new THREE.Mesh(cyl(0.062, 0.07, 12), M.accent);
    band.position.copy(up).lerp(lo, 0.45);
    band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), lo.clone().sub(up).normalize());
    put(s + 'Arm', band);
  }
  // guns: grip in the right palm, barrel towards the left hand (rifle stance)
  const palmR = wp('RightHand').lerp(wp('RightHandMiddle1'), 0.55);
  const palmL = wp('LeftHand').lerp(wp('LeftHandMiddle1'), 0.55);
  const dir = palmL.clone().sub(palmR).normalize();
  const rot = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, new THREE.Vector3(0, 1, 0)));
  const pistols: THREE.Group[] = [];
  for (const id of GUN_IDS) {
    const holder = new THREE.Group();
    holder.name = 'gun:' + id;
    holder.add(gunModel(id));
    const mz = new THREE.Object3D();
    mz.name = 'muzzle';
    mz.position.copy(models().guns[id].muzzle);
    holder.add(mz);
    holder.position.copy(palmR);
    holder.quaternion.copy(rot);
    holder.visible = id === 'ak47';
    if (GUNS[id].id === 'pistol') pistols.push(holder);
    else put('RightHand', holder);
  }
  // pistols: posed in the two-handed pistol stance, barrel straight ahead (the model faces +Z)
  mixer.stopAllAction();
  for (const [b, [p, q]] of rest) { b.position.copy(p); b.quaternion.copy(q); }
  mixer.clipAction(find('PistolIdle')).play();
  mixer.update(0.3);
  scene.updateMatrixWorld(true);
  const gripR = wp('RightHand').lerp(wp('RightHandMiddle1'), 0.55);
  const fwd = new THREE.Vector3(0, -0.06, 1).normalize();
  const prot = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), fwd, new THREE.Vector3(0, 1, 0)));
  for (const h of pistols) {
    h.position.copy(gripR);
    h.quaternion.copy(prot);
    put('RightHand', h);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  for (const [b, [p, q]] of rest) { b.position.copy(p); b.quaternion.copy(q); }

  const loco = Object.fromEntries(LOCO.map((n) => [n, find(n)])) as Template['loco'];
  const t: Template = {
    scene, loco, fire: upperOnly(find('Fire')), reload: upperOnly(find('Reload')), pistol: upperOnly(find('PistolIdle')),
    gestures: { stab: upperOnly(find('Stab')), throw: upperOnly(find('Throw')) },
    deaths: DEATHS.map((n) => find(n)),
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
  air?: boolean; // in the air (jumping or falling)
}

export class SoldierModel {
  root = new THREE.Group();
  muzzle!: THREE.Object3D;
  private guns = {} as Record<GunId, THREE.Object3D>;
  private shown: GunId = 'ak47';
  private mixer: THREE.AnimationMixer;
  private loco: Record<LocoId, THREE.AnimationAction>;
  private fire: THREE.AnimationAction;
  private reload: THREE.AnimationAction;
  private pistolPose: THREE.AnimationAction;
  private gestures: Record<Gesture, THREE.AnimationAction>;
  private deaths: THREE.AnimationAction[];
  private death: THREE.AnimationAction;
  private airW = 0;
  private spine: THREE.Bone[] = [];
  private dead = false;
  private wasReloading = false;
  private shootW = 0;
  private lastShot = 99;

  constructor(team: Team, look?: { tint: [number, number, number]; band: number }) {
    const t = template(team);
    this.root.userData.shadowCull = true; // shadow skipped while it can't reach the screen
    const body = SkeletonUtils.clone(t.scene);
    // an agent outfit: re-dye this soldier's own copies of the materials
    if (look) {
      const done = new Map<THREE.Material, THREE.Material>();
      body.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const base = m.material as THREE.MeshStandardMaterial;
        if (!done.has(base)) {
          const c = base.clone();
          if (base === mats(team).accent) { c.color.setHex(look.band); c.emissive.setHex(look.band); }
          else if (!SOLDIER_MATS.has(base)) { done.set(base, base); return; } // guns keep their own look
          else c.color.multiply(new THREE.Color(...look.tint));
          if (SOLDIER_MATS.has(base)) SOLDIER_MATS.add(c);
          done.set(base, c);
        }
        m.material = done.get(base)!;
      });
    }
    body.rotation.y = Math.PI; // model faces +Z, game forward is -Z
    body.scale.setScalar(SOLDIER_SCALE);
    this.root.add(body);
    body.traverse((o) => {
      if (o.name.startsWith('gun:')) this.guns[o.name.slice(4) as GunId] = o;
      if ((o as THREE.Bone).isBone && /^Spine[12]?$/.test(o.name)) this.spine.push(o as THREE.Bone);
    });
    // cull soldiers outside the view: bind-pose bounds, padded for animation
    body.updateMatrixWorld(true);
    body.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh) return;
      m.frustumCulled = true;
      m.computeBoundingSphere();
      m.boundingSphere!.radius *= 1.4;
    });
    this.muzzle = this.guns.ak47.getObjectByName('muzzle')!;
    this.mixer = new THREE.AnimationMixer(body);
    const act = (c: THREE.AnimationClip) => {
      const a = this.mixer.clipAction(c);
      a.setEffectiveWeight(0).play();
      return a;
    };
    this.loco = Object.fromEntries(LOCO.map((n) => [n, act(t.loco[n])])) as SoldierModel['loco'];
    this.fire = act(t.fire);
    this.reload = act(t.reload);
    this.reload.setLoop(THREE.LoopOnce, 1);
    this.reload.clampWhenFinished = true;
    this.pistolPose = act(t.pistol);
    const once = (c: THREE.AnimationClip, speed: number) => {
      const a = this.mixer.clipAction(c);
      a.setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = false;
      a.timeScale = speed;
      return a;
    };
    this.gestures = { stab: once(t.gestures.stab, 2.2), throw: once(t.gestures.throw, 1.7) };
    this.deaths = t.deaths.map((c) => { const a = once(c, 1.35); a.clampWhenFinished = true; return a; });
    this.death = this.deaths[0];
    // desync so squads don't move in lockstep
    this.mixer.update(Math.random() * 2);
  }

  reset() {
    this.dead = false;
    for (const d of this.deaths) d.stop();
    this.root.visible = true;
  }

  /** Play a one-off upper-body move (knife stab, grenade throw). */
  gesture(g: Gesture) {
    if (this.dead) return;
    const a = this.gestures[g];
    a.reset().setEffectiveWeight(50).play();
  }

  die() {
    if (this.dead) return;
    this.dead = true;
    for (const a of [...Object.values(this.loco), this.fire, this.reload, this.pistolPose, ...Object.values(this.gestures)]) a.setEffectiveWeight(0);
    this.death = this.deaths[Math.floor(Math.random() * this.deaths.length)];
    this.death.reset().setEffectiveWeight(1).play();
  }

  private fwdS = 0;
  private rightS = 0;
  private bodyYaw: number | null = null;
  private lastPos = new THREE.Vector3(1e9, 0, 0);
  private turning = false;
  private accF = 0;
  private prevF = 0;

  update(dt: number, s: SoldierState) {
    if (s.weapon !== this.shown) {
      this.guns[this.shown].visible = false;
      this.shown = s.weapon;
      this.guns[this.shown].visible = true;
      this.muzzle = this.guns[this.shown].getObjectByName('muzzle')!;
    }
    if (this.dead) { this.mixer.update(dt); return; }

    // planted feet: standing still, the legs keep their heading and the upper body twists to aim;
    // the feet step round once the twist passes about 55 degrees, or as soon as the soldier moves
    const vsp = Math.hypot(s.vx, s.vz);
    // first frame, or teleported (spawn, respawn): face the aim straight away
    if (this.bodyYaw === null || this.root.position.distanceToSquared(this.lastPos) > 9) this.bodyYaw = s.yaw;
    this.lastPos.copy(this.root.position);
    const tw0 = wrapAngle(s.yaw - this.bodyYaw);
    if (vsp > 0.6) { this.bodyYaw += tw0 * Math.min(1, dt * 8); this.turning = false; }
    else {
      if (Math.abs(tw0) > 0.95) this.turning = true;
      if (this.turning) { this.bodyYaw += tw0 * Math.min(1, dt * 6); if (Math.abs(tw0) < 0.08) this.turning = false; }
    }
    this.root.rotation.y = this.bodyYaw;
    const twist = wrapAngle(s.yaw - this.bodyYaw);

    // locomotion blend from velocity in the legs' own frame
    const sin = Math.sin(this.bodyYaw), cos = Math.cos(this.bodyYaw);
    // smoothed, so direction changes cross-fade between the walk/strafe clips instead of popping
    const kk = Math.min(1, dt * 10);
    this.fwdS += (-(s.vx * sin + s.vz * cos) - this.fwdS) * kk;
    this.rightS += (s.vx * cos - s.vz * sin - this.rightS) * kk;
    const fwd = this.fwdS, right = this.rightS;
    // weight shift: lean into speeding up, back when stopping (smoothed acceleration)
    const ia = dt > 0 ? 1 / dt : 0;
    this.accF += (((fwd - this.prevF) * ia) - this.accF) * Math.min(1, dt * 6);
    this.prevF = fwd;
    const speed = Math.hypot(fwd, right);
    // turning on the spot: a short sidestep shuffle while the feet catch up
    const shuffle = this.turning && speed < 0.6 ? 0.45 : 0;
    const move = Math.max(Math.min(1, speed / 0.8), shuffle);
    const n = speed || 1;
    let wF = Math.max(0, fwd) / n, wB = Math.max(0, -fwd) / n, wR = Math.max(0, right) / n, wL = Math.max(0, -right) / n;
    if (shuffle && speed < 0.3) { wF = 0; wB = 0; wR = twist < 0 ? 1 : 0; wL = twist < 0 ? 0 : 1; }
    const c = Math.min(1, Math.max(0, s.crouch));
    const run = THREE.MathUtils.clamp((speed - 3.0) / 1.8, 0, 1); // walk -> run
    this.airW += ((s.air ? 1 : 0) - this.airW) * Math.min(1, dt * 10);
    const ground = 1 - this.airW;
    const L = this.loco;
    const set = (a: THREE.AnimationAction, w: number) => a.setEffectiveWeight(w);
    const stand = (1 - c) * ground, low = c * ground;
    const walk = move * (1 - run) * stand, sprint = move * run * stand;
    set(L.Idle, (1 - move) * stand);
    set(L.Walk, walk * wF); set(L.Back, walk * wB); set(L.WalkL, walk * wL); set(L.WalkR, walk * wR);
    set(L.Run, sprint * wF); set(L.RunBack, sprint * wB); set(L.RunL, sprint * wL); set(L.RunR, sprint * wR);
    set(L.CrouchIdle, (1 - move) * low);
    set(L.CrouchWalk, move * low * wF); set(L.CrouchBack, move * low * wB); set(L.CrouchL, move * low * wL); set(L.CrouchR, move * low * wR);
    set(L.Jump, this.airW);
    for (const id of LOCO) {
      const cs = CLIP_SPEED[id];
      if (cs) L[id].timeScale = THREE.MathUtils.clamp(speed / (cs * SOLDIER_SCALE), 0.6, 1.6); // clip speeds are at Mixamo size
    }

    // upper body overlays: firing, reloading (weights >1 so they win over the arm swing)
    if (s.sinceShot < this.lastShot) this.shootW = 1;
    this.lastShot = s.sinceShot;
    this.shootW = Math.max(0, this.shootW - dt * 3);
    if (s.reloading && !this.wasReloading) this.reload.reset().play();
    this.wasReloading = s.reloading;
    const r = s.reloading ? 1 : 0;
    const boost = (w: number) => (w >= 0.999 ? 50 : w / (1 - w));
    const pistol = GUNS[s.weapon].id === 'pistol';
    const gest = Object.values(this.gestures).some((a) => a.isRunning());
    // the throwing hand lets go of the gun for a moment
    this.guns[this.shown].visible = !this.gestures.throw.isRunning();
    set(this.reload, gest ? 0 : boost(r * 0.95));
    set(this.fire, gest || pistol ? 0 : boost((1 - r) * this.shootW * 0.9));
    set(this.pistolPose, gest || !pistol ? 0 : boost((1 - r * 0.7) * 0.95));
    this.mixer.update(dt);

    // aim up/down by bending the spine (split over three bones)
    const lean = THREE.MathUtils.clamp(this.accF * 0.012, -0.12, 0.12);
    const bend = (-s.pitch + lean) / this.spine.length;
    const tws = twist / this.spine.length;
    for (const b of this.spine) { b.rotateX(bend); b.rotateY(tws); }
  }
}

export function buildSoldier(team: Team, look?: { tint: [number, number, number]; band: number }) {
  return new SoldierModel(team, look);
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
  // knife: one hand, blade forward
  const knife = new THREE.Group();
  const blade = karambitModel() ?? knifeModel();
  knife.add(blade);
  knife.add(arm([0.0, -0.02, 0.03], [0.1, -0.3, 0.42]));
  knife.visible = false;
  // grenades: held up in the right hand, the left hand near the pin
  const nades = {} as Record<NadeId, THREE.Group>;
  for (const id of ['flash', 'smoke', 'he', 'molotov'] as NadeId[]) {
    const g = new THREE.Group();
    const n = nadeMesh(id);
    n.scale.setScalar(0.75);
    n.position.set(0, 0.035, -0.01);
    n.rotation.x = -0.25;
    g.add(n, arm([0.005, -0.025, 0.02], [0.12, -0.3, 0.42]));
    g.visible = false;
    nades[id] = g;
  }
  return { guns, muzzle, knife, nades, knifeMats: blade.userData.mats as THREE.MeshStandardMaterial[] | undefined };
}

/** The karambit, fitted to the hand: grip ring at the origin, blade curving forward (-Z). Null if it didn't load. */
export function karambitModel(): THREE.Group | null {
  const src = models().knife?.scene;
  if (!src) return null;
  const g = new THREE.Group();
  const body = src.clone(true);
  const blade = new THREE.MeshStandardMaterial({ metalness: 0.35, roughness: 0.35 }); // no env map in the viewmodel scene, so keep metal low or it goes black
  const handle = new THREE.MeshStandardMaterial({ metalness: 0.1, roughness: 0.8 });
  body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry = m.geometry.clone();
    m.geometry.computeVertexNormals(); // the asset ships without normals (see tools/knife-asset.mjs)
    m.material = (m.material as THREE.Material).name === 'Ropes' ? handle : blade;
  });
  // fit: longest side about 0.2 m
  const box = new THREE.Box3().setFromObject(body);
  const size = box.getSize(new THREE.Vector3());
  body.scale.multiplyScalar(KNIFE_FIT.size / Math.max(size.x, size.y, size.z));
  body.rotation.set(KNIFE_FIT.rx, KNIFE_FIT.ry, KNIFE_FIT.rz);
  const box2 = new THREE.Box3().setFromObject(body);
  body.position.sub(box2.getCenter(new THREE.Vector3())).add(new THREE.Vector3(KNIFE_FIT.x, KNIFE_FIT.y, KNIFE_FIT.z));
  g.add(body);
  g.userData.mats = [blade, handle];
  return g;
}
/** Hand placement of the karambit (tuned by eye). */
export const KNIFE_FIT = { rx: 0, ry: 0, rz: 0, x: -0.01, y: 0.035, z: -0.07, size: 0.24 };

/** Plain combat knife (our own model): dark grip, guard, steel blade along -Z. */
export function knifeModel() {
  const g = new THREE.Group();
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.03, 0.11), new THREE.MeshStandardMaterial({ color: 0x1c1d1f, roughness: 0.85 }));
  grip.position.z = 0.03;
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.008), new THREE.MeshStandardMaterial({ color: 0x55585c, metalness: 0.8, roughness: 0.35 }));
  guard.position.z = -0.026;
  const sh = new THREE.Shape();
  sh.moveTo(0, -0.014); sh.lineTo(0.15, -0.012); sh.quadraticCurveTo(0.19, -0.006, 0.205, 0.016);
  sh.lineTo(0.15, 0.016); sh.lineTo(0, 0.018); sh.closePath();
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.0015, bevelSize: 0.002, bevelSegments: 1 });
  bg.translate(0, 0, -0.002);
  bg.rotateY(Math.PI / 2); // blade along -Z
  const blade = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 1, roughness: 0.22 }));
  blade.position.z = -0.028;
  const accent = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.006, 0.07), shared.accentKnife);
  accent.position.set(0, 0.016, 0.03);
  g.add(grip, guard, blade, accent);
  return g;
}

/** Angle wrapped to -PI..PI. */
function wrapAngle(a: number) { return Math.atan2(Math.sin(a), Math.cos(a)); }
