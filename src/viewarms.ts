import * as THREE from 'three';
import { Mag, reloadPose, splitMag } from './reload';
import { dressGun } from './skinart';
import type { Item } from './profile';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { models } from './assets';
import { NADES, type NadeId } from './economy';
import { nadeMesh } from './grenades';
import { GUNS, ONE_GRIP, type GunId } from './weapons';
import BAKED from './gripfits.json';
import { buildGloves, type GloveLook } from './gloves';
import { ButterflyKnife, flipAt, flipTime, type FlipId } from './balisong';

/**
 * First-person arms: the soldier's own skinned arms (Mixamo), cut out of the full body.
 * Each held item has authored hand placements (palm point, knuckle and palm directions, in
 * item space). In view, the item is placed first, a two-bone IK brings each hand onto its
 * placement, and the fingers curl around the grip, so the hands always hold the item.
 */
export type Stance = 'rifle' | 'pistol' | 'knife' | 'nade';
type Side = 'Left' | 'Right';

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const deg = Math.PI / 180;

/** Where each held item sits in view (root space: camera at the origin looking down -Z). */
export const HOLD: Record<Stance, { pos: THREE.Vector3; rot: THREE.Euler; twoHand: boolean }> = {
  rifle: { pos: v3(0.2, -0.235, -0.47), rot: new THREE.Euler(-0.03, 0.19, -0.07), twoHand: true },
  pistol: { pos: v3(0.12, -0.13, -0.45), rot: new THREE.Euler(0.03, 3 * deg, 0), twoHand: true },
  knife: { pos: v3(0.15, -0.105, -0.39), rot: new THREE.Euler(0.05, 8 * deg, -8 * deg), twoHand: false },
  nade: { pos: v3(0.13, -0.095, -0.41), rot: new THREE.Euler(0.1, 6 * deg, 0), twoHand: false },
};
/** Knife handle centre and grenade centre in their own model space, so they sit in the fist. */
const KNIFE_HANDLE = v3(-0.005, 0.07, -0.07);
/** Butterfly in the fist: where its pins sit above the grip point, and how far the blade leans forward. */
const BALI_POS = v3(0, 0.052, 0.008), BALI_TILT = -0.35;

/** Finger curl per joint (degrees): index, middle, ring, pinky, thumb. */
type Curl = [number[], number[], number[], number[], number[]];
const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'] as const;
/** Firing hand: three fingers wrapped round the grip, index on the trigger. */
const CURL_TRIGGER: Curl = [[20, 52, 32], [75, 85, 45], [80, 85, 45], [85, 85, 45], [10, 30, 25]];
/** Grenade held in the fingers, thumb over the lever. */
const CURL_NADE: Curl = [[42, 48, 30], [44, 50, 30], [46, 50, 30], [50, 48, 30], [6, 22, 25]];
/** Closed fist (knife, grenade). */
const CURL_FIST: Curl = [[75, 85, 50], [80, 85, 50], [85, 85, 50], [88, 85, 50], [15, 35, 30]];
/** Butterfly knife: closed right round the slim handles, thumb along the spine. */
const CURL_BALI: Curl = [[62, 88, 48], [70, 92, 52], [76, 92, 52], [80, 90, 52], [8, 24, 18]];
/** Support hand round a handguard (thicker, so a looser wrap). */
const CURL_GUARD: Curl = [[45, 55, 30], [50, 55, 30], [55, 55, 30], [60, 55, 30], [5, 15, 10]];
/** Support hand cupped round the firing hand. */
const CURL_CUP: Curl = [[55, 60, 30], [60, 60, 30], [65, 60, 30], [70, 60, 30], [0, 10, 10]];
/** Upper limits for contact fitting (same layout as Curl). */
const MAX_TRIGGER: Curl = [[35, 70, 45], [100, 105, 80], [100, 105, 80], [100, 105, 80], [25, 45, 40]];
const MAX_FIST: Curl = [[100, 105, 80], [100, 105, 80], [100, 105, 80], [100, 105, 80], [30, 50, 45]];
const MAX_GRASP: Curl = [[95, 100, 75], [95, 100, 75], [95, 100, 75], [95, 100, 75], [20, 40, 35]];
/** Contact fitting, world units: surface sample spacing, hash cell, skin-to-surface touch distance. */
const STEP = 0.0018, CELL = 0.004, TOUCH = 0.0026;
/** Middle knuckle bone this far under the trigger guard (item space): a finger's half-width and a little air. */
const GUARD_GAP = 0.012;
/** A hand placement in item space: palm centre, wrist-to-knuckle direction, palm normal. */
interface Grip { p: THREE.Vector3; f: THREE.Vector3; n: THREE.Vector3 }
/** The same grip with its palm point moved. */
const at = (g: Grip, p: THREE.Vector3): Grip => ({ p, f: g.f, n: g.n });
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

interface VRef { m: THREE.SkinnedMesh; i: number }

/**
 * Held guns up close: the pack's near-black paint gets back some body, corners wear to bare metal
 * where hands and slings rub, and reflections lose most of the sky's blue (black steel looked navy).
 * With `wood`, orange furniture becomes oiled walnut with a grain along the barrel.
 */
function gunFinish(mat: THREE.MeshStandardMaterial, wood: boolean) {
  if (mat.userData.gunFinish) return;
  mat.userData.gunFinish = true;
  mat.envMapIntensity = 1.5;
  for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = 8;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGunP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGunP = position;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vGunP; float gWear, gWood;
        float gh(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
        float gn(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
          return mix(mix(mix(gh(i), gh(i + vec3(1,0,0)), f.x), mix(gh(i + vec3(0,1,0)), gh(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(gh(i + vec3(0,0,1)), gh(i + vec3(1,0,1)), f.x), mix(gh(i + vec3(0,1,1)), gh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 c = diffuseColor.rgb;
          gWood = ${wood ? 'smoothstep(1.25, 1.7, c.r / max(c.g, 1e-3)) * smoothstep(0.02, 0.06, c.r)' : '0.'};
          // how sharply the surface turns per metre: high on machined corners, zero on flats
          vec3 gnrm = normalize(vNormal);
          float curv = length(fwidth(gnrm)) / max(length(fwidth(vViewPosition)), 1e-5);
          float patchy = gn(vGunP * 160.) * 0.6 + gn(vGunP * 620.) * 0.4;
          gWear = smoothstep(130., 420., curv) * smoothstep(0.42, 0.7, patchy) * (1. - gWood);
          float dark = 1. - smoothstep(0.02, 0.12, max(c.r, max(c.g, c.b)));
          c += dark * (0.012 + 0.010 * patchy);
          c = mix(c, vec3(0.30, 0.295, 0.285), gWear * 0.75 * (0.35 + 0.65 * dark));
          if (gWood > 0.) {
            float g1 = gn(vec3(vGunP.xy * 260., vGunP.z * 14.)), g2 = gn(vec3(vGunP.xy * 700., vGunP.z * 30.) + 9.);
            vec3 w = mix(vec3(0.085, 0.030, 0.012), vec3(0.235, 0.098, 0.036), g1 * 0.65 + g2 * 0.35);
            c = mix(c, w * (0.7 + 0.6 * dot(c, vec3(.5, .4, .1)) / 0.2), gWood * 0.9);
          }
          diffuseColor.rgb = c;
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(clamp(roughnessFactor + (gn(vGunP * 90.) - 0.5) * 0.16, 0.12, 1.), 0.32, gWear); roughnessFactor = mix(roughnessFactor, 0.42, gWood);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.85, gWear) * (1. - gWood);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, dot(reflectedLight.indirectSpecular, vec3(.3, .5, .2)) * vec3(1.02, 1., .97), 0.75);`);
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${key()}|gun${wood ? 'w' : ''}`;
}

/** Bump when the fitting rules or the models change, so stale cached fits are redone. */
const FIT_VERSION = 6;
const fitStore = `bp.grips.v${FIT_VERSION}`;
interface SavedFit { pR: number[]; cR: number[][]; pL: number[] | null; cL: number[][] | null }
/**
 * Fits ship with the game (gripfits.json, made by tools/grip-fits.mjs), so nobody waits for them.
 * Anything missing there is solved when it's first held and kept in this browser.
 */
function loadFits() {
  const out = new Map<string, Fit>();
  const take = (raw: Record<string, SavedFit>) => {
    for (const [k, f] of Object.entries(raw)) out.set(k, { pR: new THREE.Vector3().fromArray(f.pR), cR: f.cR as Curl, pL: f.pL ? new THREE.Vector3().fromArray(f.pL) : null, cL: f.cL as Curl | null });
  };
  try { take(JSON.parse(localStorage.getItem(fitStore) ?? '{}')); } catch { /* no cache */ }
  take(BAKED as Record<string, SavedFit>);
  return out;
}
function saveFits(fits: Map<string, Fit>) {
  const o: Record<string, unknown> = {};
  for (const [k, f] of fits) o[k] = { pR: f.pR.toArray(), cR: f.cR, pL: f.pL?.toArray() ?? null, cL: f.cL };
  try { localStorage.setItem(fitStore, JSON.stringify(o)); } catch { /* storage full or blocked */ }
}
interface Fit { pR: THREE.Vector3; cR: Curl; pL: THREE.Vector3 | null; cL: Curl | null }

/** Spatial hash of surface sample points (world space) for skin contact tests. */
class Cloud {
  private cells = new Map<string, number[]>();
  private pts: number[] = [];
  constructor(private h: number) {}
  private key(x: number, y: number, z: number) { return `${Math.floor(x / this.h)},${Math.floor(y / this.h)},${Math.floor(z / this.h)}`; }
  add(v: THREE.Vector3) {
    const k = this.key(v.x, v.y, v.z);
    let c = this.cells.get(k);
    if (!c) this.cells.set(k, (c = []));
    c.push(this.pts.length);
    this.pts.push(v.x, v.y, v.z);
  }
  get size() { return this.pts.length / 3; }
  /** Is any sample within r (r <= cell size) of v? */
  near(v: THREE.Vector3, r: number) {
    const h = this.h, cx = Math.floor(v.x / h), cy = Math.floor(v.y / h), cz = Math.floor(v.z / h), r2 = r * r;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const c = this.cells.get(`${cx + i},${cy + j},${cz + k}`);
      if (!c) continue;
      for (const n of c) {
        const dx = this.pts[n] - v.x, dy = this.pts[n + 1] - v.y, dz = this.pts[n + 2] - v.z;
        if (dx * dx + dy * dy + dz * dz < r2) return true;
      }
    }
    return false;
  }
  /** Sample a triangle's surface every `step`. */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, step: number) {
    const n = Math.min(80, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / step)));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n, w = j / n;
      _t.copy(a).multiplyScalar(1 - u - w).addScaledVector(b, u).addScaledVector(c, w);
      this.add(_t);
    }
  }
}
const _t = new THREE.Vector3();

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

/**
 * Where the firing palm goes on guns whose trigger guard runs into the grip or round the whole hand
 * (the fit below reads the guard's lower edge as the place for the middle finger, which is far too low there).
 */
const PALM: Partial<Record<GunId, [number, number, number]>> = {
  fiveseven: [0.045, 0.014, 0.014], famas: [0.045, 0.012, 0.018], aug: [0.045, 0.008, 0.018], p90: [0.045, -0.004, 0.022], scout: [0.045, 0.0, 0.026],
};

/** Short guns held a little higher and further in, or the corner of the screen hides them. */
const VIEW_SHIFT: Partial<Record<GunId, [number, number, number]>> = { uzi: [-0.045, 0.065, 0], p90: [-0.045, 0.04, -0.03], mp7: [-0.025, 0.03, -0.02] };

/** Guns with orange furniture in the pack's textures: gunFinish turns it into walnut. */
const WOOD: ReadonlySet<GunId> = new Set<GunId>(['ak47', 'svd', 'pkm', 'aps', 'galil', 'sawedoff', 'bizon']);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _t2 = new THREE.Vector3();
const _m = new THREE.Matrix4();


export class ViewArms {
  root = new THREE.Group();
  private body: THREE.Object3D;
  private bones: Record<string, THREE.Bone> = {};
  private rest = new Map<THREE.Bone, { p: THREE.Vector3; q: THREE.Quaternion }>();
  private rig = {} as Record<Side, ArmRig>;
  /** Item holders (one per stance) in root space. */
  private holder = {} as Record<Stance, THREE.Group>;
  /** Guns built so far (see build): 34 at full detail would fill a small graphics card. */
  private guns = {} as Partial<Record<GunId, { g: THREE.Group; model: THREE.Object3D; muzzle: THREE.Object3D; mag: Mag | null; left: Grip }>>;
  private skins = {} as Partial<Record<GunId, Item | null>>;
  knife = new THREE.Group();
  /** The other knife: a butterfly, with its own grip and flips. */
  bali = new ButterflyKnife();
  private baliG = new THREE.Group();
  private useBali = false;
  private flip: FlipId | null = null;
  private flipT = 0;
  /** Fingers let go this much while the knife spins through them. */
  private open = 0;
  private lastEnd = 0;
  onClack: () => void = () => {};
  nades = {} as Record<NadeId, THREE.Group>;
  stance: Stance = 'pistol';
  private gun: GunId | null = null;
  private shown: THREE.Object3D | null = null;
  private reloadT = 0;
  private reloadDur = 1;
  /** Skin vertices per hand part, for contact fitting: palm, then [finger][joint]. */
  private parts = {} as Record<Side, { palm: VRef[]; fing: VRef[][][]; all: VRef[] }>;
  /** Per held item: palm points moved onto the surface, and finger curls stopped at contact. */
  private fits = new Map<string, Fit>();
  /** Which item is in hand, as a stable name (gun id, knife, grenade id). */
  private shownKey = '';
  /** World scale while fitting, so contact distances stay the same in item space. */
  private fs = 1;

  constructor(knifeModel: THREE.Object3D, look: GloveLook) {
    this.fits = loadFits();
    // the soldier's skeleton does the work (IK, finger curls); its body is swapped for the gloves
    this.body = SkeletonUtils.clone(models().soldier.scene);
    this.root.add(this.body);
    const old: THREE.Object3D[] = [];
    this.body.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o as THREE.Bone;
      if ((o as THREE.Mesh).isMesh) old.push(o);
    });
    for (const o of old) o.removeFromParent();
    const sideMeshes = buildGloves(models().gloves, this.bones, this.body, look);

    // face -Z with the eyes at the origin
    this.body.rotation.y = Math.PI;
    this.body.updateMatrixWorld(true);
    const eye = this.bones.Head.getWorldPosition(new THREE.Vector3()).add(v3(0, 0.09, -0.11));
    this.body.position.sub(eye);
    this.body.updateMatrixWorld(true);
    // drop the shoulders a little so the elbows bend and the arms come up into view
    for (const side of ['Left', 'Right'] as Side[]) this.moveBone(this.bones[side + 'Shoulder'], SHOULDER_SHIFT[side]);
    for (const b of Object.values(this.bones)) this.rest.set(b, { p: b.position.clone(), q: b.quaternion.clone() });

    for (const side of ['Left', 'Right'] as Side[]) {
      this.rig[side] = this.measure(side, sideMeshes[side]);
      this.parts[side] = this.handParts(side, sideMeshes[side]);
    }

    // items
    for (const s of Object.keys(HOLD) as Stance[]) {
      const h = new THREE.Group();
      h.position.copy(HOLD[s].pos);
      h.rotation.copy(HOLD[s].rot);
      this.root.add(h);
      this.holder[s] = h;
    }
    knifeModel.position.copy(KNIFE_HANDLE).negate();
    // the fist closes around a grip that rakes down and back, so the blade points up and forward
    this.knife.rotation.x = 68 * deg;
    this.knife.add(knifeModel);
    this.knife.visible = false;
    this.holder.knife.add(this.knife);
    // butterfly: both handles in the fist along the grip axis, blade up and forward
    this.bali.root.position.copy(BALI_POS);
    this.baliG.rotation.set(BALI_TILT, 0.55, 0.12, 'XYZ');
    this.baliG.add(this.bali.root);
    this.baliG.visible = false;
    this.holder.knife.add(this.baliG);
    for (const id of NADES) {
      const g = new THREE.Group();
      const n = nadeMesh(id);
      n.scale.setScalar(0.92);
      n.rotation.y = -0.9; // lever toward the thumb
      // grenade centre in the fist, a little forward of the grip point
      n.position.sub(new THREE.Box3().setFromObject(n).getCenter(new THREE.Vector3())).add(v3(-0.03, 0.004, -0.045));
      g.add(n);
      g.visible = false;
      this.nades[id] = g;
      this.holder.nade.add(g);
    }
    this.setStance('pistol');
  }

  /** Work out every grip afresh and return them, for gripfits.json (tools/grip-fits.mjs). */
  bakeFits() {
    this.fits.clear();
    const all: { key: string; item: { gun?: GunId; knife?: boolean; nade?: NadeId } }[] = [
      ...(Object.keys(GUNS) as GunId[]).map((g) => ({ key: g, item: { gun: g } })),
      { key: 'knife', item: { knife: true } },
      { key: 'bali', item: { knife: true } },
      ...NADES.map((n) => ({ key: n, item: { nade: n } })),
    ];
    const was = this.useBali;
    for (const { key, item } of all) { this.useBali = key === 'bali'; this.hold(item); this.update(0); }
    this.useBali = was;
    this.gripPts.clear();
    const r = (a: number[]) => a.map((v) => +v.toFixed(5));
    return Object.fromEntries([...this.fits].map(([k, f]) => [k, { pR: r(f.pR.toArray()), cR: f.cR.map(r), pL: f.pL && r(f.pL.toArray()), cL: f.cL && f.cL.map(r) }]));
  }

  /** Get a gun ready to hold: its model with the magazine cut free, muzzle and support-hand grip. */
  build(id: GunId) {
    const hit = this.guns[id];
    if (hit) return hit;
    const g = new THREE.Group();
    const gm = models().guns[id];
    const model = gm.near.clone(true);
    g.add(model);
    const mag = splitMag(model, id);
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { gunFinish(m.material as THREE.MeshStandardMaterial, WOOD.has(id)); m.receiveShadow = true; } });
    const muzzle = new THREE.Object3D();
    muzzle.position.copy(gm.muzzle);
    g.add(muzzle);
    g.visible = false;
    const rifle = GUNS[id].id === 'rifle';
    // support hand under the handguard, about halfway to the muzzle; on pistols it cups the firing hand
    const left = !rifle || ONE_GRIP.has(id) ? PISTOL_CUP
      : grip(gm.hand ? v3(0.004, gm.hand.y - 0.035, Math.max(-0.36, gm.hand.z)) : v3(0.004, gm.muzzle.y - 0.058, Math.max(-0.36, gm.muzzle.z * 0.5)), v3(0.55, 0.3, -0.8), v3(0.2, 1, 0.1));
    this.holder[rifle ? 'rifle' : 'pistol'].add(g);
    if (this.skins[id]) dressGun(model, this.skins[id]!);
    return (this.guns[id] = { g, model, muzzle, mag, left });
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


  /** Group each hand's skin vertices by the bone that moves them most. */
  private handParts(side: Side, meshes: THREE.SkinnedMesh[]) {
    const palm: VRef[] = [], all: VRef[] = [];
    const fing: VRef[][][] = FINGERS.map(() => [[], [], []]);
    const re = new RegExp(`^${side}Hand(Index|Middle|Ring|Pinky|Thumb)?(\\d)?$`);
    for (const m of meshes) {
      const g = m.geometry, si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
      const used = new Set<number>(Array.from(g.getIndex()!.array as ArrayLike<number>));
      for (const i of used) {
        let best = -1, bw = 0;
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
        const mm = re.exec(m.skeleton.bones[best]?.name ?? '');
        if (!mm) continue;
        const ref = { m, i };
        all.push(ref);
        if (!mm[1]) { palm.push(ref); continue; }
        const f = FINGERS.indexOf(mm[1] as typeof FINGERS[number]);
        fing[f][Math.min(2, Math.max(0, +(mm[2] ?? 1) - 1))].push(ref);
      }
    }
    // contact tests don't need every vertex of the glove
    const thin = (l: VRef[], n: number) => (l.length <= n ? l : l.filter((_, i) => Math.floor((i * n) / l.length) !== Math.floor(((i - 1) * n) / l.length)));
    return { palm: thin(palm, 260), fing: fing.map((f) => f.map((s) => thin(s, 70))), all };
  }

  setStance(s: Stance) {
    this.stance = s;
    for (const k of Object.keys(this.holder) as Stance[]) this.holder[k].visible = k === s;
    for (const m of this.rig.Left.meshes) m.visible = HOLD[s].twoHand;
  }

  /** Show what's in hand. */
  hold(item: { gun?: GunId; knife?: boolean; nade?: NadeId }) {
    const obj = item.knife ? (this.useBali ? this.baliG : this.knife) : item.nade ? this.nades[item.nade] : this.build(item.gun!).g;
    const stance: Stance = item.knife ? 'knife' : item.nade ? 'nade' : GUNS[item.gun!].id === 'rifle' ? 'rifle' : 'pistol';
    this.gun = item.gun ?? null;
    this.shownKey = item.knife ? (this.useBali ? 'bali' : 'knife') : item.nade ?? item.gun!;
    if (stance !== this.stance) this.setStance(stance);
    if (obj === this.shown) return;
    if (this.shown) this.shown.visible = false;
    obj.visible = true;
    this.shown = obj;
  }

  setKnife(t: 'karambit' | 'butterfly') { this.useBali = t === 'butterfly'; }
  /** Start a butterfly routine (nothing happens with the other knife). Returns how long it takes. */
  playFlip(id: FlipId) {
    if (!this.useBali) return 0;
    this.flip = id; this.flipT = 0; this.lastEnd = id === 'draw' ? -1 : 1;
    return flipTime(id);
  }
  stopFlip() { this.flip = null; }

  private insK = 0;
  private insW = 0;
  /** Put an inventory item's finish and stickers on a first-person gun (null: stock look). */
  setSkin(id: GunId, it: Item | null) {
    this.skins[id] = it;
    const b = this.guns[id];
    if (b) dressGun(b.model, it);
  }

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
    // butterfly routine: the blade and handles swing, the wrist turns under them, the fingers let go
    let fr = 0, fp = 0;
    this.open = 0;
    if (this.flip && (this.stance !== 'knife' || (this.flipT += dt / flipTime(this.flip)) >= 1)) this.flip = null;
    if (this.flip) { const f = flipAt(this.flip, this.flipT); this.bali.pose(f[0], f[1], f[2]);
      // a click each time the blade lands open or shut
      const end = f[0] > -7 ? 1 : f[0] < -173 ? -1 : 0;
      if (end && end !== this.lastEnd) this.onClack();
      if (end) this.lastEnd = end;
      fr = f[3]; fp = f[4]; this.open = Math.max(0, f[5]); }
    else if (this.useBali) this.bali.pose(0, 0, 0);
    const hold = HOLD[this.stance];
    const holder = this.holder[this.stance];
    const k = this.insK, kw = this.insW;
    // reload: the real magazine comes out and a fresh one goes in, the support hand on it throughout
    const mag = this.gun ? this.build(this.gun).mag : null;
    const rp = mag && this.reloadT > 0 && hold.twoHand ? reloadPose(mag, 1 - this.reloadT / this.reloadDur) : null;
    if (mag) mag.set(rp ? rp.off : _t2.set(0, 0, 0), rp ? rp.tilt : 0, rp ? rp.magVisible : true);
    const rr = rp?.roll ?? 0, rpi = rp?.pitch ?? 0;
    holder.position.set(hold.pos.x - k * 0.05 - rr * 0.1 - Math.abs(fr) * 0.02, hold.pos.y + k * 0.06 + rr * 0.08, hold.pos.z + k * 0.05);
    const vs = this.gun && VIEW_SHIFT[this.gun];
    if (vs) { holder.position.x += vs[0]; holder.position.y += vs[1]; holder.position.z += vs[2]; }
    holder.rotation.set(hold.rot.x + k * 0.25 + rpi + fp, hold.rot.y + k * 0.85 + kw + fr * 0.75, hold.rot.z + k * 0.6 + rr + fr * 0.55);
    holder.updateMatrixWorld(true);
    const key = this.shownKey;
    let fit = this.fits.get(key);
    if (!fit && this.shown && this.reloadT === 0 && k === 0 && kw === 0 && !this.flip) {
      fit = this.solve(holder);
      this.fits.set(key, fit);
      saveFits(this.fits);
      for (const [b, r] of this.rest) { b.position.copy(r.p); b.quaternion.copy(r.q); }
      this.root.updateMatrixWorld(true);
    }
    const melee = this.stance === 'knife' || this.stance === 'nade';
    this.place(this.rig.Right, holder, fit ? at(RIGHT_GRIP, fit.pR) : RIGHT_GRIP, null, null);
    if (hold.twoHand) {
      let toward: THREE.Vector3 | null = null;
      if (rp && mag) { toward = mag.grab.clone().add(rp.off).add(mag.base); this.reloadMix = rp.hand; }
      else this.reloadMix = 0;
      const lg = this.baseLeft();
      this.place(this.rig.Left, holder, fit?.pL ? at(lg, fit.pL) : lg, toward, null);
    }
    const cR = this.shownKey === 'bali' ? CURL_BALI : fit?.cR ?? (melee ? CURL_FIST : CURL_TRIGGER);
    // letting go: index first and widest, the ring finger and pinky keep a hook on the held handle
    this.curl(this.rig.Right, this.open > 0 ? (cR.map((f, i) => f.map((a) => a * (1 - this.open * [0.78, 0.62, 0.42, 0.3, 0.5][i]))) as Curl) : cR);
    // the support hand opens while it fetches the magazine
    if (hold.twoHand) this.curl(this.rig.Left, this.reloadMix > 0 ? CURL_GUARD : fit?.cL ?? (this.stance === 'rifle' ? CURL_GUARD : CURL_CUP));
    this.rig.Right.hand.updateMatrixWorld(true);
    this.rig.Left.hand.updateMatrixWorld(true);
  }

  private baseLeft() { return this.gun ? this.build(this.gun).left : PISTOL_CUP; }

  /**
   * Fit the hands to the item in hand: slide each palm along its normal until the skin meets
   * the item's surface, then close every finger joint until that part of the finger touches it.
   * The result lives in item space, so it is solved once per item.
   */
  private solve(holder: THREE.Object3D): Fit {
    const melee = this.stance === 'knife' || this.stance === 'nade';
    this.fs = this.root.getWorldScale(_d).x;
    const cloud = new Cloud(CELL * this.fs);
    this.place(this.rig.Right, holder, RIGHT_GRIP, null, null);
    const c = this.rig.Right.hand.getWorldPosition(new THREE.Vector3());
    // far enough to take in the support hand's spot on guns with a long handguard
    const far = this.gun && models().guns[this.gun].hand ? Math.max(0.3, -this.baseLeft().p.z + 0.1) : 0.3;
    const reach = far * this.fs;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), cc = new THREE.Vector3();
    this.shown!.updateMatrixWorld(true);
    this.shown!.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const pos = m.geometry.getAttribute('position'), idx = m.geometry.getIndex();
      const n = idx ? idx.count : pos.count;
      for (let i = 0; i < n; i += 3) {
        const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
        a.fromBufferAttribute(pos, ia).applyMatrix4(m.matrixWorld);
        b.fromBufferAttribute(pos, ib).applyMatrix4(m.matrixWorld);
        cc.fromBufferAttribute(pos, ic).applyMatrix4(m.matrixWorld);
        if (a.distanceTo(c) > reach && b.distanceTo(c) > reach && cc.distanceTo(c) > reach) continue;
        cloud.tri(a, b, cc, STEP * this.fs);
      }
    });
    let pR = this.slidePalm(this.rig.Right, holder, RIGHT_GRIP, cloud);
    this.place(this.rig.Right, holder, at(RIGHT_GRIP, pR), null, null);
    const palm = this.gun && PALM[this.gun];
    if (palm) {
      pR = this.slidePalm(this.rig.Right, holder, at(RIGHT_GRIP, v3(...palm)), cloud);
      this.place(this.rig.Right, holder, at(RIGHT_GRIP, pR), null, null);
    } else if (!melee) {
      const re = (p: THREE.Vector3) => { this.place(this.rig.Right, holder, at(RIGHT_GRIP, p), null, null); return p; };
      // knuckles level with the front of the grip, so the fingers wrap round it instead of lying along its side
      pR = re(this.knucklesToFront(holder, at(RIGHT_GRIP, pR)));
      // middle finger just under the trigger guard, so the index finger lines up with the trigger
      pR = re(this.underGuard(holder, at(RIGHT_GRIP, pR)));
      pR = re(this.slidePalm(this.rig.Right, holder, at(RIGHT_GRIP, pR), cloud));
      pR = re(this.knucklesToFront(holder, at(RIGHT_GRIP, pR)));
    }
    const cR = this.grasp(this.rig.Right, melee ? MAX_FIST : MAX_TRIGGER, cloud, this.stance === 'nade' ? CURL_NADE : melee ? CURL_FIST : CURL_TRIGGER);
    // the trigger finger goes inside the guard, whatever it brushes on the way
    if (!melee) cR[0] = CURL_TRIGGER[0].slice();
    let pL: THREE.Vector3 | null = null, cL: Curl | null = null;
    if (HOLD[this.stance].twoHand) {
      // the support hand can also rest on the firing hand
      this.handSurface(this.rig.Right, cloud);
      const lg = this.baseLeft();
      this.place(this.rig.Left, holder, lg, null, null);
      pL = this.slidePalm(this.rig.Left, holder, lg, cloud);
      this.place(this.rig.Left, holder, at(lg, pL), null, null);
      cL = this.grasp(this.rig.Left, MAX_GRASP, cloud, this.stance === 'rifle' ? CURL_GUARD : CURL_CUP);
    }
    return { pR, cR, pL, cL };
  }

  private skin(v: VRef, out: THREE.Vector3) {
    return v.m.getVertexPosition(v.i, out).applyMatrix4(v.m.matrixWorld);
  }

  private touches(list: VRef[], cloud: Cloud, shift: THREE.Vector3 | null) {
    for (const v of list) {
      this.skin(v, _t2);
      if (shift) _t2.add(shift);
      if (cloud.near(_t2, TOUCH * this.fs)) return true;
    }
    return false;
  }

  /** Move the palm point along the palm normal to where the palm skin first meets the item. */
  private slidePalm(r: ArmRig, holder: THREE.Object3D, g: Grip, cloud: Cloud) {
    const s = this.root.getWorldScale(_d).x;
    const n = g.n.clone().applyQuaternion(holder.getWorldQuaternion(new THREE.Quaternion())).normalize();
    const palm = this.parts[r.side].palm;
    const sh = new THREE.Vector3();
    let found: number | null = null;
    // start backed off; give up if it is touching even there (deep inside) or never touches
    for (let t = -0.045; t <= 0.045; t += 0.0015) {
      sh.copy(n).multiplyScalar(t * s);
      if (this.touches(palm, cloud, sh)) { found = t; break; }
    }
    if (found === null || found <= -0.045) return g.p.clone();
    const w = holder.localToWorld(g.p.clone()).addScaledVector(n, (found - 0.0015) * s);
    return holder.worldToLocal(w);
  }

  /** Item vertices in holder space near the grip (cached per item). */
  private gripPts = new Map<string, THREE.Vector3[]>();
  private gripPoints(holder: THREE.Object3D) {
    const key = this.shownKey;
    let pts = this.gripPts.get(key);
    if (pts) return pts;
    pts = [];
    const inv = holder.matrixWorld.clone().invert();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3();
    const cx = this.gun ? this.build(this.gun).muzzle.position.x : 0;
    const keep = (v: THREE.Vector3) => Math.abs(v.x - cx) < 0.012 && v.y > -0.12 && v.y < 0.06 && v.z > -0.09 && v.z < 0.08;
    this.shown!.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const pos = m.geometry.getAttribute('position'), idx = m.geometry.getIndex();
      const mm = inv.clone().multiply(m.matrixWorld);
      const n = idx ? idx.count : pos.count;
      for (let i = 0; i < n; i += 3) {
        a.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(mm);
        b.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).applyMatrix4(mm);
        c.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).applyMatrix4(mm);
        if (Math.max(a.y, b.y, c.y) < -0.12 || Math.min(a.y, b.y, c.y) > 0.06 || Math.max(a.z, b.z, c.z) < -0.09 || Math.min(a.z, b.z, c.z) > 0.08) continue;
        const k = Math.min(60, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.002)));
        for (let u = 0; u <= k; u++) for (let w = 0; w <= k - u; w++) {
          q.copy(a).multiplyScalar(1 - (u + w) / k).addScaledVector(b, u / k).addScaledVector(c, w / k);
          if (keep(q)) pts!.push(q.clone());
        }
      }
    });
    this.gripPts.set(key, pts);
    return pts;
  }

  /** Lowest point of the trigger guard: where the grip's front edge, read bottom up, jumps forward. */
  private guardBottom(holder: THREE.Object3D) {
    const pts = this.gripPoints(holder);
    let prev = Infinity;
    for (let y = -0.08; y < 0.04; y += 0.0025) {
      let mz = Infinity;
      for (const q of pts) if (Math.abs(q.y - y) < 0.00125 && q.z < mz) mz = q.z;
      if (!isFinite(mz)) continue;
      if (isFinite(prev) && mz < prev - 0.012) return y;
      prev = mz;
    }
    return null;
  }

  /** Slide the hand up or down its grip until the middle knuckle sits just under the trigger guard. */
  private underGuard(holder: THREE.Object3D, g: Grip) {
    const gb = this.guardBottom(holder);
    const m = holder.worldToLocal(this.bones.RightHandMiddle1.getWorldPosition(new THREE.Vector3()));
    if (gb === null) return g.p.clone();
    const up = g.f.clone().cross(g.n).normalize();
    return g.p.clone().addScaledVector(up, (gb - GUARD_GAP - m.y) / up.y);
  }

  /** Slide the hand along its knuckle direction until the middle knuckle sits at the grip's front edge. */
  private knucklesToFront(holder: THREE.Object3D, g: Grip) {
    const m = holder.worldToLocal(this.bones.RightHandMiddle1.getWorldPosition(new THREE.Vector3()));
    let front = Infinity;
    for (const q of this.gripPoints(holder)) if (Math.abs(q.y - m.y) < 0.006 && q.z > -0.045 && q.z < front) front = q.z;
    if (!isFinite(front)) return g.p.clone();
    // the knuckle bone is inside the finger: put it a finger's half-width ahead of the strap
    const t = (front - 0.006 - m.z) / g.f.z;
    return g.p.clone().addScaledVector(g.f, t);
  }

  /**
   * Close each finger joint by joint, knuckle first: each joint turns until its own segment
   * touches the item, so the finger boxes round a grip (across the front, then along the far side).
   */
  private grasp(r: ArmRig, max: Curl, cloud: Cloud, miss: Curl): Curl {
    const out = [] as unknown as Curl;
    FINGERS.forEach((_, i) => {
      const segs = this.parts[r.side].fing[i];
      const ang = [0, 0, 0];
      for (let j = 0; j < 3; j++) {
        this.finger(r, i, ang);
        if (this.touches(segs[j], cloud, null)) continue;
        while (ang[j] < max[i][j]) {
          ang[j] = Math.min(max[i][j], ang[j] + 2.5);
          this.finger(r, i, ang);
          if (this.touches(segs[j], cloud, null)) { ang[j] -= 2.5; break; }
        }
      }
      // a finger that closed on nothing at some joint takes the natural wrap there instead
      for (let j = 0; j < 3; j++) if (i < 4 && (ang[j] >= max[i][j] || (j === 1 && ang[0] + ang[1] < 25))) ang[j] = miss[i][j];
      this.finger(r, i, ang);
      out[i] = ang;
    });
    return out;
  }

  /** Add one hand's skin surface to the contact cloud. */
  private handSurface(r: ArmRig, cloud: Cloud) {
    const pos = new Map<THREE.SkinnedMesh, Map<number, THREE.Vector3>>();
    for (const v of this.parts[r.side].all) {
      let m = pos.get(v.m);
      if (!m) pos.set(v.m, (m = new Map()));
      m.set(v.i, this.skin(v, new THREE.Vector3()));
    }
    for (const [mesh, m] of pos) {
      const idx = mesh.geometry.getIndex()!;
      for (let i = 0; i < idx.count; i += 3) {
        const a = m.get(idx.getX(i)), b = m.get(idx.getX(i + 1)), c = m.get(idx.getX(i + 2));
        if (a && b && c) cloud.tri(a, b, c, STEP * this.fs);
      }
    }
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
    for (let i = 0; i < FINGERS.length; i++) this.finger(r, i, c[i]);
  }

  /** Pose one finger from straight: joint angles in degrees. */
  private finger(r: ArmRig, i: number, a: number[]) {
    const pre = r.side + 'Hand' + FINGERS[i];
    const b1 = this.bones[pre + '1'], b2 = this.bones[pre + '2'];
    if (!b1 || !b2) return;
    for (let j = 1; j <= 3; j++) { const b = this.bones[pre + j]; if (b) b.quaternion.copy(this.rest.get(b)!.q); }
    b1.updateMatrixWorld(true);
    const n = r.n.clone().applyQuaternion(r.hand.getWorldQuaternion(_q3));
    const d = b2.getWorldPosition(_a).sub(b1.getWorldPosition(_b)).normalize();
    // the thumb closes across the palm, toward the index side
    const axis = new THREE.Vector3().crossVectors(d, n).normalize();
    for (let j = 0; j < 3; j++) {
      const b = this.bones[pre + (j + 1)];
      if (!b || !a[j]) continue;
      const q = new THREE.Quaternion().setFromAxisAngle(axis, a[j] * deg);
      this.setWorldQ(b, q.multiply(b.getWorldQuaternion(_q3)));
    }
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
    return this.build(gun).muzzle.getWorldPosition(out);
  }

}
