import * as THREE from 'three';
import { bakedLight } from './lighting';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { STAND_H, type Team } from './agent';
import { models } from './assets';
import { GUNS, ONE_GRIP, type GunId } from './weapons';

/**
 * Soldiers: Mixamo character and rifle animations, team-tinted with armbands, holding
 * their guns (RETROFLESHED Arsenal 128, low LOD for bots), see CREDITS.md.
 */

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

/** Gun clone (grip at origin, barrel -Z, metres). `near` = first-person detail. */
export function gunModel(id: GunId, near = false): THREE.Group {
  const g = models().guns[id];
  return (near ? g.near : g.far).clone(true);
}

/** A gun lying in the street, the same size it has in a soldier's hands. */
export function worldGun(id: GunId): THREE.Group {
  const g = gunModel(id);
  g.scale.multiplyScalar(SOLDIER_SCALE);
  g.traverse((o) => { o.castShadow = true; });
  return g;
}

// ---------------------------------------------------------------------------
// Animated soldier

/** Clips packed into soldier.glb (Mixamo, root motion removed by the asset script). */
// eight directions, clockwise from straight ahead, for each way of moving
const WALK = ['Walk', 'WalkFR', 'WalkR', 'WalkBR', 'Back', 'WalkBL', 'WalkL', 'WalkFL'] as const;
const RUN = ['Run', 'RunFR', 'RunR', 'RunBR', 'RunBack', 'RunBL', 'RunL', 'RunFL'] as const;
const SNEAK = ['CrouchWalk', 'CrouchFR', 'CrouchR', 'CrouchBR', 'CrouchBack', 'CrouchBL', 'CrouchL', 'CrouchFL'] as const;
const LOCO = ['Idle', 'CrouchIdle', 'Jump', ...WALK, ...RUN, ...SNEAK] as const;
type LocoId = (typeof LOCO)[number];
/** Ground covered by one full left-right cycle of each set, at Mixamo size (measured from the clips' root motion). */
const CYCLE = { walk: 1.9, run: 2.4, sneak: 1.95 };
const DEATHS = ['Death', 'DeathBack', 'DeathHead', 'DeathSide'] as const;
export type Gesture = 'stab' | 'throw';
const UPPER = /Spine1|Spine2|Neck|Head|Shoulder|Arm|Hand/;

/** Mixamo characters are ~1.79m; drawn at the game's stand height (2.3 m, see agent.ts). */
const SOLDIER_SCALE = STAND_H / 1.79;

const TEAM_TINT: Record<Team, number> = { attack: 0xdde3ee, defend: 0xf2e6d0 }; // light: each team has its own character

/**
 * Soldier surface: the sky's blue is mostly taken out of the fill light (it turned upward-facing
 * soles and shoulders blue), a soft rim keeps figures apart from the wall behind them, and the
 * team armband is dyed into the sleeve itself, so it bends with the cloth.
 */
function soldierShader(mat: THREE.MeshStandardMaterial, band: number) {
  const uBand = { value: new THREE.Color(band) };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uBand = uBand;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBand; varying float vBand;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBand = aBand;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uBand; varying float vBand; float gBand;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        gBand = smoothstep(0.330, 0.340, vBand) * (1. - smoothstep(0.590, 0.600, vBand));
        float hem = gBand * (1. - smoothstep(0.345, 0.365, vBand) * (1. - smoothstep(0.565, 0.585, vBand)));
        float cloth = clamp(0.9 + dot(diffuseColor.rgb, vec3(.33)) * 0.3, 0.88, 1.05);
        diffuseColor.rgb = mix(diffuseColor.rgb, uBand * cloth * (1. - 0.45 * hem), gBand);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = max(roughnessFactor, 0.55);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, vec3(dot(reflectedLight.indirectDiffuse, vec3(.35, .5, .15))) * vec3(1.02, 1., .97), 0.65);
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, vec3(dot(reflectedLight.indirectSpecular, vec3(.35, .5, .15))), 0.8);`)
      .replace('#include <opaque_fragment>', `float rim = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 3.5) * (0.4 + 0.6 * saturate(normal.y + 0.4));
        outgoingLight += rim * vec3(0.30, 0.31, 0.32) * (0.25 + diffuseColor.rgb);
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'soldier';
  mat.userData.baked = false;
  bakedLight(mat);
}

/** Where each vertex sits along its upper arm (0 shoulder, 1 elbow; far away: -9), for the dyed armband. */
function bandAttribute(m: THREE.SkinnedMesh, bones: Record<string, THREE.Bone>) {
  const n = m.geometry.getAttribute('position').count, a = new Float32Array(n);
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  const arms = ['Left', 'Right'].map((s) => {
    const o = bones[s + 'Arm'].getWorldPosition(new THREE.Vector3()), d = bones[s + 'ForeArm'].getWorldPosition(new THREE.Vector3()).sub(o);
    return { o, d, l2: d.lengthSq() };
  });
  for (let i = 0; i < n; i++) {
    m.getVertexPosition(i, p).applyMatrix4(m.matrixWorld);
    a[i] = -9;
    for (const { o, d, l2 } of arms) {
      const t = q.copy(p).sub(o).dot(d) / l2;
      if (t > -0.3 && t < 1.3 && q.addScaledVector(d, -t).length() < 0.13) a[i] = t;
    }
  }
  m.geometry.setAttribute('aBand', new THREE.BufferAttribute(a, 1));
}

/** The two builds have different leg lengths but share clips: raise each so its soles, not its ankles, meet the ground. */
const LIFT: Record<Team, { stand: number; low: number; dead: number }> = {
  attack: { stand: 0.07, low: 0.076, dead: 0.03 },
  defend: { stand: 0.01, low: 0.08, dead: 0.05 },
};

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
        // cloth, leather and rubber: no metal; the gloss map only varies how matt it is
        t.metalness = 0;
        t.metalnessMap = null;
        t.normalScale.multiplyScalar(0.9);
        t.envMapIntensity = 0.45;
        soldierShader(t, team === 'attack' ? 0x3d72d6 : 0xdc7a2c);
        t.fog = !playerContrast;
        SOLDIER_MATS.add(t);
        tinted.set(base, t);
      }
      m.material = tinted.get(base)!;
      m.castShadow = true;
      m.frustumCulled = false;
    }
  });

  scene.updateMatrixWorld(true);
  scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) bandAttribute(o as THREE.SkinnedMesh, bones); });

  // pose in the rifle stance to place the guns, then parent them to the hand
  const rest = new Map<THREE.Bone, [THREE.Vector3, THREE.Quaternion]>();
  for (const b of Object.values(bones)) rest.set(b, [b.position.clone(), b.quaternion.clone()]);
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(find('Idle')).play();
  mixer.update(0.3);
  scene.updateMatrixWorld(true);
  const wp = (n: string) => bones[n].getWorldPosition(new THREE.Vector3());
  // guns: grip in the right palm, barrel towards the left hand (rifle stance)
  const palmR = wp('RightHand').lerp(wp('RightHandMiddle1'), 0.55);
  const palmL = wp('LeftHand').lerp(wp('LeftHandMiddle1'), 0.55);
  const dir = palmL.clone().sub(palmR).normalize();
  const rot = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, new THREE.Vector3(0, 1, 0)));
  // two anchors on the hand, one per stance; each soldier hangs only the gun they hold on one of them
  const anchor = (name: string, p: THREE.Vector3, q: THREE.Quaternion) => {
    const h = new THREE.Group();
    h.name = name;
    h.position.copy(p);
    h.quaternion.copy(q);
    scene.add(h);
    h.updateMatrixWorld(true);
    bones.RightHand.attach(h);
  };
  anchor('hold:rifle', palmR, rot);
  // pistols: posed in the two-handed pistol stance, barrel straight ahead (the model faces +Z)
  mixer.stopAllAction();
  for (const [b, [p, q]] of rest) { b.position.copy(p); b.quaternion.copy(q); }
  mixer.clipAction(find('PistolIdle')).play();
  mixer.update(0.3);
  scene.updateMatrixWorld(true);
  const gripR = wp('RightHand').lerp(wp('RightHandMiddle1'), 0.55);
  const fwd = new THREE.Vector3(0, -0.06, 1).normalize();
  const prot = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), fwd, new THREE.Vector3(0, 1, 0)));
  anchor('hold:pistol', gripR, prot);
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

const _t = new THREE.Vector3(), _s = new THREE.Vector3(), _e = new THREE.Vector3(), _e2 = new THREE.Vector3(), _h = new THREE.Vector3(), _p = new THREE.Vector3();
const _u = new THREE.Vector3(), _q = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();
const _hq = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _wq = new THREE.Quaternion(), _dq = new THREE.Quaternion();
/** Turn a bone so world direction `from` swings to `to`. */
function swing(b: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3) {
  _dq.setFromUnitVectors(from.normalize(), to.normalize());
  b.getWorldQuaternion(_wq).premultiply(_dq);
  b.parent!.getWorldQuaternion(_pq);
  b.quaternion.copy(_pq.invert().multiply(_wq));
}

/** Where a soldier's support hand goes: under the handguard, or round the firing hand on small guns. */
function supportPoint(id: GunId) {
  const { muzzle: m, hand } = models().guns[id];
  if (GUNS[id].id !== 'rifle' || ONE_GRIP.has(id)) return new THREE.Vector3(-0.034, -0.035, -0.002);
  return hand ? new THREE.Vector3(-0.012, hand.y - 0.03, Math.max(-0.34, hand.z)) : new THREE.Vector3(-0.012, m.y - 0.045, Math.max(-0.34, m.z * 0.48));
}

export class SoldierModel {
  root = new THREE.Group();
  muzzle!: THREE.Object3D;
  /** Guns this soldier has held so far; only the one in hand hangs on its anchor. */
  private guns = {} as Partial<Record<GunId, THREE.Object3D>>;
  private anchors = {} as Record<'rifle' | 'pistol', THREE.Object3D>;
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
  private phase = Math.random();
  private arm: Record<'up' | 'fore' | 'hand' | 'mid', THREE.Bone> | null = null;
  private holdK = 1;
  private spine: THREE.Bone[] = [];
  private dead = false;
  private wasReloading = false;
  private body!: THREE.Object3D;
  private lift!: (typeof LIFT)[Team];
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
          c.color.multiply(new THREE.Color(...look.tint));
          soldierShader(c, look.band);
          SOLDIER_MATS.add(c);
          done.set(base, c);
        }
        m.material = done.get(base)!;
      });
    }
    body.rotation.y = Math.PI; // model faces +Z, game forward is -Z
    body.scale.setScalar(SOLDIER_SCALE);
    this.root.add(body);
    this.body = body;
    this.lift = LIFT[team];
    body.traverse((o) => {
      if (o.name.startsWith('hold:')) this.anchors[o.name.slice(5) as 'rifle' | 'pistol'] = o;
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
    this.muzzle = this.gun(this.shown).getObjectByName('muzzle')!;
    const bone = (n: string) => body.getObjectByName(n) as THREE.Bone | undefined;
    const up = bone('LeftArm'), fore = bone('LeftForeArm'), hand = bone('LeftHand'), mid = bone('LeftHandMiddle1');
    if (up && fore && hand && mid) this.arm = { up, fore, hand, mid };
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
    for (const set8 of [WALK, RUN, SNEAK]) for (const id of set8) this.loco[id].timeScale = 0; // driven by distance, see update()
    // desync so squads don't move in lockstep
    this.mixer.update(Math.random() * 2);
  }

  /** This soldier's copy of a gun, hung on its hand the first time it's needed. */
  private gun(id: GunId) {
    let h = this.guns[id];
    if (!h) {
      h = new THREE.Group();
      h.add(gunModel(id));
      h.traverse((o) => (o.castShadow = true));
      const mz = new THREE.Object3D();
      mz.name = 'muzzle';
      mz.position.copy(models().guns[id].muzzle);
      h.add(mz);
      h.userData.support = supportPoint(id);
      this.guns[id] = h;
    }
    if (!h.parent) this.anchors[GUNS[id].id === 'rifle' ? 'rifle' : 'pistol'].add(h);
    return h;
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
      this.gun(this.shown).removeFromParent();
      this.shown = s.weapon;
      this.muzzle = this.gun(this.shown).getObjectByName('muzzle')!;
    }
    if (this.dead) {
      this.mixer.update(dt);
      this.body.position.y += (this.lift.dead - this.body.position.y) * Math.min(1, dt * 4);
      return;
    }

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
    // direction of travel as a point between two of the eight clips
    const dir = ((Math.atan2(wR - wL, wF - wB) / (Math.PI / 4)) + 8) % 8, d0 = Math.floor(dir) % 8, d1 = (d0 + 1) % 8, dk = dir - Math.floor(dir);
    const w8 = (i: number) => (i === d0 ? 1 - dk : i === d1 ? dk : 0);
    const run = THREE.MathUtils.clamp((speed - 3.0) / 1.8, 0, 1); // walk -> run
    this.airW += ((s.air ? 1 : 0) - this.airW) * Math.min(1, dt * 10);
    const ground = 1 - this.airW;
    this.body.position.y = this.lift.stand + (this.lift.low - this.lift.stand) * c;
    const L = this.loco;
    const set = (a: THREE.AnimationAction, w: number) => a.setEffectiveWeight(w);
    const stand = (1 - c) * ground, low = c * ground;
    const walk = move * (1 - run) * stand, sprint = move * run * stand;
    set(L.Idle, (1 - move) * stand);
    set(L.CrouchIdle, (1 - move) * low);
    set(L.Jump, this.airW);
    for (let i = 0; i < 8; i++) { set(L[WALK[i]], walk * w8(i)); set(L[RUN[i]], sprint * w8(i)); set(L[SNEAK[i]], move * low * w8(i)); }
    // every moving clip shares one stride, driven by the ground covered: feet stay where they land
    // at any speed, and walk, run and crouch blend in step
    const cyc = SOLDIER_SCALE * (c * CYCLE.sneak + (1 - c) * (CYCLE.walk + (CYCLE.run - CYCLE.walk) * run));
    this.phase = (this.phase + (Math.max(speed, shuffle * 1.6) * dt) / cyc) % 1;
    for (const set8 of [WALK, RUN, SNEAK]) for (const id of set8) L[id].time = this.phase * L[id].getClip().duration;

    // upper body overlays: firing, reloading (weights >1 so they win over the arm swing)
    if (s.sinceShot < this.lastShot) this.shootW = 1;
    this.lastShot = s.sinceShot;
    this.shootW = Math.max(0, this.shootW - dt * 3);
    if (s.reloading && !this.wasReloading) this.reload.reset().play();
    this.wasReloading = s.reloading;
    const r = s.reloading ? 1 : 0;
    const boost = (w: number) => (w >= 0.999 ? 50 : w / (1 - w));
    const pistol = GUNS[s.weapon].id !== 'rifle';
    const gest = Object.values(this.gestures).some((a) => a.isRunning());
    // the throwing hand lets go of the gun for a moment
    this.gun(this.shown).visible = !this.gestures.throw.isRunning();
    set(this.reload, gest ? 0 : boost(r * 0.95));
    set(this.fire, gest || pistol ? 0 : boost((1 - r) * this.shootW * 0.9));
    set(this.pistolPose, gest || !pistol ? 0 : boost((1 - r * 0.7) * 0.95));
    this.mixer.update(dt);

    // aim up/down by bending the spine (split over three bones)
    const lean = THREE.MathUtils.clamp(this.accF * 0.012, -0.12, 0.12);
    const bend = (-s.pitch + lean) / this.spine.length;
    const tws = twist / this.spine.length;
    for (const b of this.spine) { b.rotateX(bend); b.rotateY(tws); }
    this.holdGun(dt, !s.reloading && !gest);
  }

  /** Bring the support hand onto the gun, whatever the clip's own arm was doing (off while it reloads or throws). */
  private holdGun(dt: number, on: boolean) {
    this.holdK += ((on ? 1 : 0) - this.holdK) * Math.min(1, dt * 12);
    const a = this.arm;
    if (!a || this.holdK < 0.02) return;
    const gun = this.gun(this.shown);
    this.root.updateWorldMatrix(true, true);
    // where the palm belongs, in the gun's own space, and the wrist that puts it there
    const tgt = gun.localToWorld(_t.copy(gun.userData.support as THREE.Vector3));
    const S = _s.setFromMatrixPosition(a.up.matrixWorld), E = _e.setFromMatrixPosition(a.fore.matrixWorld), H = _h.setFromMatrixPosition(a.hand.matrixWorld);
    const palm = _p.setFromMatrixPosition(a.mid.matrixWorld).sub(H).multiplyScalar(0.62);
    const W = tgt.sub(palm).lerp(H, 1 - this.holdK);
    a.hand.getWorldQuaternion(_hq);
    const l1 = S.distanceTo(E), l2 = E.distanceTo(H);
    const u = _u.subVectors(W, S);
    const d = Math.min(u.length(), (l1 + l2) * 0.985);
    u.normalize();
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    // the elbow keeps to the side the clip put it on
    const pole = _q.subVectors(E, S).addScaledVector(u, -_q.dot(u));
    if (pole.lengthSq() < 1e-8) pole.set(0, -1, 0).addScaledVector(u, u.y);
    pole.normalize();
    const E2 = _e2.copy(S).addScaledVector(u, x).addScaledVector(pole, h);
    swing(a.up, _a.subVectors(E, S), _b.subVectors(E2, S));
    a.up.updateMatrixWorld(true);
    E.setFromMatrixPosition(a.fore.matrixWorld);
    H.setFromMatrixPosition(a.hand.matrixWorld);
    W.copy(S).addScaledVector(u, d);
    swing(a.fore, _a.subVectors(H, E), _b.subVectors(W, E));
    a.fore.updateMatrixWorld(true);
    // the hand keeps the grip the clip gave it
    a.fore.getWorldQuaternion(_pq);
    a.hand.quaternion.copy(_pq.invert().multiply(_hq));
  }
}

export function buildSoldier(team: Team, look?: { tint: [number, number, number]; band: number }) {
  return new SoldierModel(team, look);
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
  const accent = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.006, 0.07), new THREE.MeshStandardMaterial({ color: 0x2ad4ff, emissive: 0x2ad4ff, emissiveIntensity: 1.6, roughness: 0.4 }));
  accent.position.set(0, 0.016, 0.03);
  g.add(grip, guard, blade, accent);
  return g;
}

/** Angle wrapped to -PI..PI. */
function wrapAngle(a: number) { return Math.atan2(Math.sin(a), Math.cos(a)); }
