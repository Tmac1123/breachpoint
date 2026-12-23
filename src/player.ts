import * as THREE from 'three';
import { skyAt } from './lighting';
import { Agent, RADIUS, type Team } from './agent';
import { Input } from './input';
import { STEP_HEIGHT, World } from './physics';
import { GUNS, type GunId, type WeaponId } from './weapons';
import { FIN, type Item } from './profile';
import { dressButterfly, knifeFinishTexture } from './skinart';
import { NADES, type NadeId } from './economy';
import { KNIFE_SKINS, knifeTex, type KnifeSkin } from './skins';
import type { FlipId } from './balisong';
import { karambitModel, knifeModel } from './models';
import { ViewArms } from './viewarms';
import type { GloveLook } from './gloves';
import { spriteTex } from './textures';
import { SUN_DIR } from './graphics';
import { ACCEL as ACCEL_G, accelerate, airAccelerate, CROUCH_K, DUCK_LIFT, friction, GRAVITY, jumpFrom, landAt, legSpeed, MAX_SPEED, restLegs, TICK, U, WALK_K } from './movement';

/** Knife-out speed, CS2's 250 units/s. Guns slow you down by their own factor. */
export const RUN_SPEED = MAX_SPEED;
/** A little extra on top of CS2's knife speed (Breachpoint's knife sprint). */
export const KNIFE_SPRINT = 1.1;
const _white = new THREE.Color(1, 1, 1);
export const BASE_FOV = 74;
/** CS2's m_yaw: 0.022 degrees of turn per mouse count at sensitivity 1. */
export const YAW_PER_COUNT = (0.022 * Math.PI) / 180;
/** Viewmodel camera: CS2 draws the gun with a 60° (4:3 horizontal) view, about 47° vertical, so guns look big and close. */
const VM_FOV = 49;

function buildViewmodels(look: GloveLook) {
  const blade = karambitModel() ?? knifeModel();
  const knifeMats = blade.userData.mats as THREE.MeshStandardMaterial[] | undefined;
  const arms = new ViewArms(blade, look);
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: spriteTex('flash'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  flash.scale.setScalar(0.22);
  flash.visible = false;
  // light that flashes on the gun and hands with each shot
  const light = new THREE.PointLight(0xffb060, 0, 1.2, 2);
  return { arms, flash, light, knifeMats };
}

/** Share of the recoil the view shows; the rest is only where the bullets go (you pull down against both). */
export const VIEW_PUNCH = 0.5;
const _md = new THREE.Vector3();
const _vq = new THREE.Quaternion(), _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3();

const isRifleNow = (p: Player) => p.current === 'rifle' && p.hand === 'gun';

export class Player extends Agent {
  camera: THREE.PerspectiveCamera;
  vmScene = new THREE.Scene();
  vmCamera: THREE.PerspectiveCamera;
  private vm: ReturnType<typeof buildViewmodels>;
  private vmRoot = new THREE.Group();
  vmSun = new THREE.DirectionalLight(0xfff0dd, 3.4);
  private vmHemi = new THREE.HemisphereLight(0xe6ebf2, 0xa08a70, 0.75);
  /** 1 in the open, 0 when a wall is between you and the sun: hands and gun darken in the shade. */
  private sunK = 1;
  private sunT = 0;
  private skyK = 1;
  private sunSeen = true;
  recoilPitch = 0;
  recoilYaw = 0;
  /** The part of the recoil you see, eased so a spray climbs smoothly instead of ticking. */
  private viewP = 0;
  private viewY = 0;
  /** Eye height still to catch up after a step up or down (stairs glide instead of jolting). */
  private stepSmooth = 0;
  /** A jump pressed just before touching down still counts (one slow frame's worth). */
  private jumpBuf = 0;
  private ducking = false;
  private bob = 0;
  private bobK = 0;
  private idleT = Math.random() * 9;
  /** Recoil springs for the viewmodel: back, up, yaw, roll. */
  private kicks = Array.from({ length: 4 }, () => ({ x: 0, v: 0 }));
  private swayVX = 0;
  private swayVY = 0;
  private leanR = 0;
  private leanF = 0;
  /** Sniper scope: wanted by the player / actually zoomed right now. */
  wantScope = false;
  scoped = false;
  /** Zoom step (0 is the first) and how long the scope has been up: the first moment isn't accurate yet. */
  zoomStep = 0;
  scopedT = 0;
  private flashT = 0;
  private switchT = 0;
  sensitivity = 1.25;
  zoomRatio = 1;
  invertY = false;
  baseFov = BASE_FOV;
  vmBob = true;
  vmLeft = false;
  private vmOffset = new THREE.Vector3();
  /** CS2 viewmodel settings: viewmodel_fov and viewmodel_offset_x/y/z (1, 1, -1 is the default look). */
  setViewmodel(fovH: number, x: number, y: number, z: number, left: boolean, bob: boolean) {
    const K = 0.025; // one CS2 offset unit in viewmodel space (a rifle is about 30 of them long)
    this.vmOffset.set((x - 1) * K, (z + 1) * K, -(y - 1) * K);
    this.vmCamera.fov = 2 * Math.atan(Math.tan((fovH * Math.PI) / 360) * 0.75) * 180 / Math.PI;
    this.vmCamera.updateProjectionMatrix();
    this.vmLeft = left;
    this.vmBob = bob;
    this.vmRoot.scale.set(left ? -0.8 : 0.8, 0.8, 0.8);
  }
  /** World field of view, given like CS2 as horizontal degrees on a 4:3 screen (90 = 73.7 vertical). */
  setFov(fovH: number) {
    this.baseFov = 2 * Math.atan(Math.tan((fovH * Math.PI) / 360) * 0.75) * 180 / Math.PI;
    if (!this.scoped) { this.camera.fov = this.baseFov; this.camera.updateProjectionMatrix(); }
  }
  fireRequest = false;
  /** Knife swing / grenade throw wanted this frame (the match resolves them). */
  knifeRequest: 'light' | 'heavy' | null = null;
  throwRequest: 'far' | 'near' | null = null;
  /** The scope moved this frame (for the click). */
  zoomClick = false;
  private actCD = 0; // knife / throw cooldown
  private swingT = 0; // knife swing animation, 1 → 0
  private swingHeavy = false;
  private throwT = 0; // throw animation, 1 → 0
  private swayX = 0;
  private swayY = 0;
  private lookDX = 0;
  /** Weapon inspect (F), 1 → 0. */
  private inspectT = 0;
  get inspecting() { return (this.inspectT > 0.05 && this.inspectT < 0.95) || (this.flipSecs > 0 && this.hand === 'knife' && this.sinceDraw > 1.1); }
  /** Seconds of a butterfly routine still to go, and which one comes next. */
  private flipSecs = 0;
  private flipN = false;
  private sinceDraw = 9;
  /** Landing dip and air lift for the viewmodel. */
  private landK = 0;
  private wasGrounded = true;
  private rollSway = 0;
  private lookDY = 0;

  constructor(aspect: number, team: Team, look: GloveLook) {
    super('You', team, true);
    this.vm = buildViewmodels(look);
    this.camera = new THREE.PerspectiveCamera(BASE_FOV, aspect, 0.05, 500);
    this.vmCamera = new THREE.PerspectiveCamera(VM_FOV, aspect, 0.01, 10);
    this.vmScene.add(this.vmHemi);
    // hands, gun and magazine shade each other: a small shadow box round the held item
    const sh = this.vmSun.shadow, sc = sh.camera;
    this.vmSun.castShadow = true;
    sh.mapSize.set(1024, 1024);
    sc.left = sc.bottom = -0.5; sc.right = sc.top = 0.5; sc.near = 0.2; sc.far = 2.2;
    sh.bias = -0.0008; sh.normalBias = 0.0025; sh.radius = 2.5;
    this.vmSun.target.position.set(0.02, -0.16, -0.42);
    this.vmScene.add(this.vmSun, this.vmSun.target);
    // soft fill from behind the camera so hands and guns read even in shade
    const fill = new THREE.DirectionalLight(0xfff2e0, 0.45);
    fill.position.set(-0.4, 0.5, 1);
    this.vmScene.add(fill);
    this.vmRoot.add(this.vm.arms.root);
    this.vmRoot.scale.setScalar(0.8);
    this.vmScene.add(this.vmRoot);
    this.vmScene.add(this.vm.flash, this.vm.light);
    this.setWeaponModel();
  }

  /** Show what's in hand on the first-person arms (cheap; called every frame). */
  private setWeaponModel() {
    if (this.hand === 'nade' && this.nades[this.nadeSel] <= 0) this.nextNade();
    this.vm.arms.hold(this.hand === 'knife' ? { knife: true } : this.hand === 'nade' ? { nade: this.nadeSel } : { gun: this.weapon.def.gun });
  }

  /** Select the next grenade you carry (or go back to a gun if you have none). */
  private nextNade() {
    const i = NADES.indexOf(this.nadeSel);
    for (let k = 1; k <= NADES.length; k++) {
      const n = NADES[(i + k) % NADES.length];
      if (this.nades[n] > 0) { this.nadeSel = n; return true; }
    }
    if (this.hand === 'nade') this.hand = 'gun';
    return false;
  }

  /** Take out the knife or a grenade. */
  equip(h: 'knife' | 'nade', nade?: NadeId) {
    if (h === 'nade') {
      if (nade && this.nades[nade] > 0) this.nadeSel = nade;
      else if (this.hand === 'nade' || this.nades[this.nadeSel] <= 0) { if (!this.nextNade()) return; }
    } else if (this.hand === 'knife') return;
    this.hand = h;
    this.wantScope = false;
    this.weapons.rifle.reloading = 0;
    this.vm.arms.cancelReload();
    this.weapons.pistol.reloading = 0;
    this.switchT = 0.3;
    this.actCD = Math.max(this.actCD, 0.3);
    this.setWeaponModel();
    if (h === 'knife') { this.flipSecs = this.vm.arms.playFlip('draw'); this.sinceDraw = 0; }
  }

  /** Get guns ready before the match, so taking one out never stalls a frame. */
  readyGuns(ids: GunId[]) { for (const id of ids) this.vm.arms.build(id); }

  /** The butterfly knife clicking open or shut. */
  onClack(f: () => void) { this.vm.arms.onClack = f; }

  /** Knife finish (blade and handle textures). */
  setKnifeSkin(skin: KnifeSkin, type: 'karambit' | 'butterfly') {
    this.vm.arms.setKnife(type);
    // the butterfly takes the finish's two colours: steel and scales
    const sw = KNIFE_SKINS.find((k) => k.id === skin)?.sw ?? KNIFE_SKINS[0].sw, [bl, hd] = this.vm.arms.bali.mats;
    bl.map = null; bl.color.set(sw[0]).lerp(_white, skin === 'standard' ? 0.55 : 0.3); hd.color.set(sw[1]).lerp(_white, 0.08);
    bl.needsUpdate = true;
    const m = this.vm.knifeMats;
    if (!m) return;
    m[0].map = knifeTex(skin, 'blade');
    m[1].map = knifeTex(skin, 'handle');
    for (const x of m) x.needsUpdate = true;
  }

  /** Inventory finishes: guns by id, and the knife blade (null: back to the knife finish picked in Loadout). */
  setSkins(items: Partial<Record<GunId | 'knife', Item>>, knifeSkin: KnifeSkin) {
    for (const g of Object.keys(GUNS) as GunId[]) this.vm.arms.setSkin(g, items[g] ?? null);
    const m = this.vm.knifeMats;
    const k = items.knife;
    if (!k) return;
    if (FIN[k.def].knife === 'butterfly') {
      this.vm.arms.setKnife('butterfly');
      dressButterfly(this.vm.arms.bali.mats, k);
      return;
    }
    this.vm.arms.setKnife('karambit');
    if (!m) return;
    const base = knifeTex(knifeSkin === 'standard' ? 'standard' : knifeSkin, 'blade');
    const apply = () => { m[0].map = knifeFinishTexture(k, base.image ?? null); m[0].needsUpdate = true; };
    if (base.image && (base.image as { width?: number }).width) apply();
    else setTimeout(() => this.setSkins(items, knifeSkin), 300);
  }

  switchTo(id: WeaponId, force = false) {
    if (this.current === id && this.hand === 'gun' && !force) return;
    this.wantScope = false;
    this.hand = 'gun';
    this.current = id;
    this.weapons.rifle.reloading = 0;
    this.vm.arms.cancelReload();
    this.weapons.pistol.reloading = 0;
    this.switchT = 0.35;
    this.weapon.cooldown = Math.max(this.weapon.cooldown, 0.35);
    this.shotIndex = 0;
    this.setWeaponModel();
  }

  override respawn(x: number, z: number, yaw: number) {
    super.respawn(x, z, yaw);
    this.recoilPitch = this.recoilYaw = this.viewP = this.viewY = this.stepSmooth = this.jumpBuf = 0;
    this.wantScope = this.scoped = false;
    this.setWeaponModel();
  }

  /** Movement, look and weapon handling. Firing is requested via fireRequest; the match resolves it. */
  update(dt: number, input: Input, world: World, frozen: boolean, onReload: () => void) {
    // look
    // CS2 units: 0.022 degrees per mouse count times sensitivity; scoped, scaled by the zoom ratio
    const zoomed = this.camera.fov < this.baseFov - 0.5;
    const s = this.sensitivity * YAW_PER_COUNT * (zoomed ? this.zoomRatio * (this.camera.fov / this.baseFov) : 1);
    this.lookDX = input.dx / (Math.max(dt, 0.004) * 60); // per 1/60 s, so the sway is the same at any frame rate
    this.lookDY = input.dy / (Math.max(dt, 0.004) * 60);
    this.yaw -= input.dx * s;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - input.dy * s * (this.invertY ? -1 : 1)));

    for (const w of Object.values(this.weapons)) w.update(dt);
    this.sinceShot += dt;
    this.switchT = Math.max(0, this.switchT - dt);

    this.setWeaponModel();
    if (input.pressed.has('Digit1') && this.hasRifle) this.switchTo('rifle');
    if (input.pressed.has('Digit2')) this.switchTo('pistol');
    // 3 is the knife; again for the taser if you carry one
    if (input.pressed.has('Digit3')) { if (this.hasTaser && this.hand === 'knife') this.switchTo('taser', true); else this.equip('knife'); }
    if (input.pressed.has('Digit4')) this.equip('nade');
    const step = input.pressed.has('WheelDown') ? 1 : input.pressed.has('WheelUp') ? -1 : 0;
    if (step) {
      // scroll wheel walks through the slots like CS2 (main gun, pistol, knife, grenades)
      const slots: string[] = [...(this.hasRifle ? ['rifle'] : []), 'pistol', 'knife', ...(this.hasTaser ? ['taser'] : []), ...(Object.values(this.nades).some((n) => n > 0) ? ['nade'] : [])];
      const cur = this.hand === 'gun' ? this.current : this.hand;
      const next = slots[(slots.indexOf(cur) + step + slots.length) % slots.length];
      if (next === 'knife' || next === 'nade') this.equip(next);
      else this.switchTo(next as WeaponId, this.hand !== 'gun');
    }
    if (input.pressed.has('KeyQ')) {
      if (this.hand !== 'gun') this.switchTo(this.current, true);
      else if (this.hasRifle) this.switchTo(this.current === 'rifle' ? 'pistol' : 'rifle');
      else this.switchTo('pistol');
    }
    this.setWeaponModel();
    const w = this.weapon;
    const gun = this.hand === 'gun';
    // inspect: F turns the weapon over to look at it; anything else cancels it
    if (input.pressed.has('KeyF') && (gun || this.hand === 'knife') && w.reloading <= 0 && this.switchT <= 0 && !this.scoped) this.inspectT = 1;
    if (this.inspectT === 1 && this.hand === 'knife') {
      // the butterfly alternates between its two routines
      const id: FlipId = (this.flipN = !this.flipN) ? 'roll' : 'fan';
      const d = this.vm.arms.playFlip(id);
      if (d) { this.inspectT = 0; this.flipSecs = d; }
    }
    this.flipSecs = Math.max(0, this.flipSecs - dt);
    this.sinceDraw += dt;
    if (input.mouseDown || input.pressed.has('Mouse2')) { this.vm.arms.stopFlip(); this.flipSecs = 0; }
    if (this.switchT > 0 || w.reloading > 0 || input.mouseDown || input.pressed.has('Mouse2')) this.inspectT = 0;
    this.inspectT = Math.max(0, this.inspectT - dt / 2.6);
    this.actCD = Math.max(0, this.actCD - dt);
    this.swingT = Math.max(0, this.swingT - dt / (this.swingHeavy ? 0.55 : 0.32));
    this.throwT = Math.max(0, this.throwT - dt / 0.45);
    if (gun && (input.pressed.has('KeyR') || (w.ammo === 0 && input.mouseClicked)) && w.startReload()) { onReload(); this.wantScope = false; this.vm.arms.playReload(w.def.reloadTime); }
    // sniper scope: right click toggles; firing drops the scope until the bolt is cycled
    // (first click zooms, the second zooms closer, the third puts it down)
    if (!gun || !w.def.scope) this.wantScope = false;
    else if (input.pressed.has('Mouse2') && w.reloading <= 0) {
      if (!this.wantScope) { this.wantScope = true; this.zoomStep = 0; }
      else if (this.zoomStep < w.def.scope.length - 1) this.zoomStep++;
      else this.wantScope = false;
      this.zoomClick = true;
    }
    this.scoped = this.wantScope && (!w.def.bolt || w.cooldown <= 0.05) && w.reloading <= 0 && this.switchT <= 0;
    this.scopedT = this.scoped ? this.scopedT + dt : 0;

    // fire, swing or throw
    this.fireRequest = false;
    this.knifeRequest = null;
    this.throwRequest = null;
    const ready = this.switchT <= 0 && this.actCD <= 0 && !frozen;
    if (this.hand === 'knife' && ready) {
      const heavy = input.pressed.has('Mouse2');
      if (heavy || input.mouseDown) {
        this.knifeRequest = heavy ? 'heavy' : 'light';
        this.swingHeavy = heavy;
        this.swingT = 1;
        this.actCD = heavy ? 1.0 : 0.42;
        if (heavy) this.vm.arms.playStab();
      }
    } else if (this.hand === 'nade' && ready && this.nades[this.nadeSel] > 0) {
      const near = input.pressed.has('Mouse2');
      if (near || input.mouseClicked) {
        this.throwRequest = near ? 'near' : 'far';
        this.throwT = 1;
        this.actCD = 0.8;
        this.vm.arms.playThrow();
      }
    }
    const trigger = w.def.auto ? input.mouseDown : input.mouseClicked;
    if (gun && trigger && w.canFire() && this.switchT <= 0) this.fireRequest = true;
    // recoil recovery
    // (the spray pattern rewinds at the same pace: a short pause gives back part of it, half a second all of it)
    if (this.sinceShot > w.def.interval * 1.25) {
      const k = Math.exp(-dt * 8.5);
      this.recoilPitch *= k;
      this.recoilYaw *= k;
      this.shotIndex = this.shotIndex < 0.6 ? 0 : this.shotIndex * k;
    }

    // movement
    let fx = 0, fz = 0;
    if (!frozen) {
      if (input.down('KeyW')) fz -= 1;
      if (input.down('KeyS')) fz += 1;
      if (input.down('KeyA')) fx -= 1;
      if (input.down('KeyD')) fx += 1;
    }
    const walking = input.down('ShiftLeft');
    const handSpeed = this.hand === 'knife' ? KNIFE_SPRINT : this.hand === 'nade' ? 0.98 : w.def.speed ?? 1;
    const len = Math.hypot(fx, fz);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = 0, wz = 0;
    if (len > 0) {
      const lx = fx / len, lz = fz / len;
      wx = lx * cos + lz * sin;
      wz = -lx * sin + lz * cos;
    }
    const duck = input.down('KeyC');
    if (duck && !this.ducking) this.duckSpeed = Math.max(1.5, this.duckSpeed - 2); // each crouch in a row is slower
    this.ducking = duck;
    this.jumpBuf = !frozen && input.pressed.has('Space') ? 0.05 : this.jumpBuf - dt;
    // short fixed-size steps, so a jump or a strafe comes out the same at 40 fps as at 240
    const n = Math.max(1, Math.ceil(dt / TICK - 1e-6)), h = dt / n;
    for (let i = 0; i < n; i++) this.moveStep(h, world, duck, wx, wz, len > 0, RUN_SPEED * handSpeed * (this.scoped ? w.def.scopeSpeed ?? 0.5 : 1), walking);

    if ((this.sunT -= dt) <= 0) {
      this.sunT = 0.12;
      this.eye(_v1);
      this.sunSeen = world.clear(_v1, _v2.copy(_v1).addScaledVector(SUN_DIR, 40));
    }
    this.updateCamera(dt);
  }

  /** One movement step the way Counter-Strike does it: crouch, jump, friction, acceleration, half the gravity on each side of the move. */
  private moveStep(h: number, world: World, duck: boolean, wx: number, wz: number, keys: boolean, top: number, walking: boolean) {
    restLegs(this, h);
    this.landedT += h;
    // crouching takes about 0.15 s; in the air it tucks the feet up, so a crouch-jump clears more
    const c0 = this.crouch, c1 = THREE.MathUtils.clamp(c0 + (duck ? 1 : -1) * Math.max(1.5, this.duckSpeed) * 0.8 * h, 0, 1);
    if (c1 !== c0) {
      const lift = this.grounded ? 0 : (c1 - c0) * DUCK_LIFT;
      this.crouch = c1;
      if (c1 > c0) this.pos.y += lift;
      else {
        // standing up needs room: below the feet in the air, else overhead
        if (!world.overlap(this.pos.x, this.pos.y + lift, this.pos.z, RADIUS * 0.98, this.height)) this.pos.y += lift;
        else if (world.overlap(this.pos.x, this.pos.y + 0.002, this.pos.z, RADIUS * 0.98, this.height)) this.crouch = c0;
      }
    }
    const max = top * (walking && this.crouch < 0.5 ? WALK_K : 1) * (1 - (1 - CROUCH_K) * this.crouch) * (this.grounded ? legSpeed(this) : 1);
    const jump = this.grounded && this.jumpBuf > 0;
    if (jump) {
      this.jumpBuf = 0;
      this.vel.y = jumpFrom(this);
      this.grounded = false;
    }
    const ground = this.grounded;
    if (ground) {
      friction(this.vel, h);
      if (keys) accelerate(this.vel, wx, wz, max, ACCEL_G, h);
    } else if (keys) airAccelerate(this.vel, wx, wz, max, h);
    this.vel.y -= GRAVITY * h * 0.5;
    const y0 = this.pos.y, fall = -this.vel.y;
    const x0 = this.pos.x, z0 = this.pos.z;
    const res = world.move(this.pos, _md.set(this.vel.x * h, this.vel.y * h, this.vel.z * h), RADIUS, this.height, ground);
    // walls take the speed that ran into them, so you slide along instead of sticking and shooting off the edge
    if (Math.abs(this.pos.x - x0) < Math.abs(this.vel.x * h) * 0.5) this.vel.x = (this.pos.x - x0) / h;
    if (Math.abs(this.pos.z - z0) < Math.abs(this.vel.z * h) * 0.5) this.vel.z = (this.pos.z - z0) / h;
    let on = res.grounded;
    if (ground && !on) {
      // walking down a kerb or a step keeps the feet on the ground
      const d = world.drop(this.pos, RADIUS, STEP_HEIGHT);
      if (d !== Infinity) { this.pos.y -= d - 0.001; on = true; }
    }
    if (ground && on && Math.abs(this.pos.y - y0) > 0.02) this.stepSmooth = THREE.MathUtils.clamp(this.stepSmooth + this.pos.y - y0, -0.7, 0.7);
    if (on && !ground) {
      landAt(this, fall);
      if (fall > 3 * U * 10) this.landedT = 0;
    }
    this.grounded = on;
    if (on || res.hitCeil) this.vel.y = 0; else this.vel.y -= GRAVITY * h * 0.5;
  }

  /** Called by the match after a shot was fired. */
  onFired() {
    const w = this.weapon.def;
    const D = Math.PI / 180, i = Math.floor(this.shotIndex);
    if (w.spray) {
      // the gun's own pattern, with a little scatter
      const n = w.spray.length - 1, a = w.spray[Math.min(i, n)], b = w.spray[Math.min(i + 1, n)];
      this.recoilPitch += (b[1] - a[1]) * D * (0.94 + Math.random() * 0.12);
      this.recoilYaw -= (b[0] - a[0]) * D * (0.94 + Math.random() * 0.12) + (Math.random() - 0.5) * 0.1 * D;
    } else {
      this.recoilPitch += w.recoil[0];
      this.recoilYaw += (Math.random() * 2 - 1) * w.recoilYaw * 0.6;
    }
    this.shotIndex++;
    this.sinceShot = 0;
    // heavier guns punch harder (Deagle ~2.4, rifles ~1.1): straight back, muzzle up, a little to one side
    const amp = 0.7 + w.recoil[0] * 28, r = Math.random() * 2 - 1;
    this.kicks[0].v += 1.05 * amp;
    this.kicks[1].v += (w.id === 'rifle' ? 2.0 : 2.6) * amp;
    this.kicks[2].v += r * 0.55 * amp;
    this.kicks[3].v += (r * 0.6 + 0.25) * 0.9 * amp;
    this.inspectT = 0;
    this.flashT = 0.045;
    this.vm.flash.scale.setScalar((w.quiet ? 0.07 : w.id === 'rifle' ? 0.24 : 0.19) * (0.8 + Math.random() * 0.45));
  }

  /** Aim jolt from being hit. */
  punch(k: number, from: Agent) {
    this.recoilPitch += k;
    this.recoilYaw += (from.pos.x + from.pos.z > this.pos.x + this.pos.z ? 1 : -1) * k * 0.3;
  }

  speed() { return Math.hypot(this.vel.x, this.vel.z); }

  /** Aim direction including recoil (bullets go where the crosshair + recoil points). */
  aimDir(out: THREE.Vector3) {
    const p = this.pitch + this.recoilPitch, y = this.yaw + this.recoilYaw;
    const cp = Math.cos(p);
    return out.set(-Math.sin(y) * cp, Math.sin(p), -Math.cos(y) * cp);
  }

  updateCamera(dt: number) {
    this.eye(this.camera.position);
    // sprinting with the knife widens the view a touch so the speed reads
    const sprint = this.hand === 'knife' && this.grounded ? THREE.MathUtils.clamp((Math.hypot(this.vel.x, this.vel.z) - RUN_SPEED) / (RUN_SPEED * (KNIFE_SPRINT - 1)), 0, 1) : 0;
    const fov = this.scoped ? this.weapon.def.scope?.[this.zoomStep] ?? this.baseFov : this.baseFov + sprint * 4;
    if (Math.abs(this.camera.fov - fov) > 0.01) {
      this.camera.fov += (fov - this.camera.fov) * Math.min(1, dt * 22);
      this.camera.updateProjectionMatrix();
    }
    this.vmRoot.visible = !this.scoped;
    // the view shows part of the recoil, like most tactical shooters
    const ease = 1 - Math.exp(-dt * 32);
    this.viewP += (this.recoilPitch * VIEW_PUNCH - this.viewP) * ease;
    this.viewY += (this.recoilYaw * VIEW_PUNCH - this.viewY) * ease;
    this.camera.rotation.set(this.pitch + this.viewP, this.yaw + this.viewY, 0, 'YXZ');
    this.stepSmooth *= Math.exp(-dt * 16);
    if (Math.abs(this.stepSmooth) < 0.001) this.stepSmooth = 0;
    this.camera.position.y -= this.stepSmooth;

    // light the hands and gun the way the world is lit from here: the real sun and sky, turned into view space
    _vq.copy(this.camera.quaternion).invert();
    this.vmSun.position.copy(SUN_DIR).applyQuaternion(_vq).add(this.vmSun.target.position);
    this.vmHemi.position.set(0, 1, 0).applyQuaternion(_vq);
    const er = this.vmScene.environmentRotation.setFromQuaternion(this.camera.quaternion);
    er.set(-er.x, -er.y, -er.z);
    this.sunK += ((this.sunSeen ? 1 : 0) - this.sunK) * Math.min(1, dt * 7);
    this.vmSun.intensity = 3.4 * (0.06 + 0.94 * this.sunK);
    // the same baked shade the soldiers get: dim under an arch, bright in the open
    this.skyK += (skyAt(this.camera.position.x, this.camera.position.y, this.camera.position.z) - this.skyK) * Math.min(1, dt * 6);
    const shade = 0.4 + 0.6 * Math.min(1, this.skyK * 1.25);
    this.vmHemi.intensity = 0.95 * shade;
    this.vmScene.environmentIntensity = 0.5 * shade;

    // viewmodel animation
    const spd = this.grounded ? this.speed() : 0;
    this.bob += dt * spd * 1.1;
    this.idleT += dt;
    this.flashT -= dt;
    const w = this.weapon;
    // rifles play the real reload on the arms; pistols just dip
    const reload = w.reloading > 0 && this.hand === 'gun' ? Math.sin((1 - w.reloading / w.def.reloadTime) * Math.PI) * (isRifleNow(this) ? 0.25 : 1) : 0;
    const sw = this.switchT / 0.35;
    // bob: a lazy figure eight that grows with speed, plus a slow breath when standing still
    this.bobK += ((this.vmBob ? Math.min(1, spd / (RUN_SPEED * 0.8)) : 0) - this.bobK) * Math.min(1, dt * 7);
    const bobK = this.bobK;
    const bx = Math.sin(this.bob) * 0.0095 * bobK + Math.sin(this.idleT * 0.9) * 0.0009;
    const by = (Math.cos(this.bob * 2) * 0.5 + 0.5) * 0.0085 * bobK + Math.sin(this.idleT * 1.7) * 0.0012;
    // the gun trails your movement: back and down a touch at a run, tilting into a strafe
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const vr = (this.vel.x * cy - this.vel.z * sy) / RUN_SPEED, vf = -(this.vel.x * sy + this.vel.z * cy) / RUN_SPEED;
    const still = this.vmBob ? 1 : 0;
    this.leanR += (vr * still - this.leanR) * Math.min(1, dt * 6);
    this.leanF += (vf * still - this.leanF) * Math.min(1, dt * 6);
    // recoil: each shot shoves a stiff spring (see onFired), so bursts stack and settle with a small overshoot
    const sub = Math.max(1, Math.ceil(dt / 0.008)), h = dt / sub;
    for (let i = 0; i < sub; i++) {
      for (const k of this.kicks) { k.v += (-k.x * 520 - k.v * 30) * h; k.x += k.v * h; }
      this.swayVX += ((-this.lookDX * 0.0006 - this.swayX) * 190 - this.swayVX * 19) * h; this.swayX += this.swayVX * h;
      this.swayVY += ((this.lookDY * 0.0006 - this.swayY) * 190 - this.swayVY * 19) * h; this.swayY += this.swayVY * h;
    }
    this.swayX = THREE.MathUtils.clamp(this.swayX, -0.035, 0.035);
    this.swayY = THREE.MathUtils.clamp(this.swayY, -0.028, 0.028);
    const [kb, ku, ky, kr] = this.kicks.map((k) => k.x);
    // knife swing: a quick slash right to left (light) or a stab forward (heavy)
    const sv = this.swingT > 0 ? Math.sin((1 - this.swingT) * Math.PI) : 0;
    const slash = this.swingHeavy ? 0 : sv;
    const stab = this.swingHeavy ? sv : 0;
    // throw: wind back, then the arm goes forward and drops out of view
    const th = this.throwT > 0 ? 1 - this.throwT : 0;
    const back = th > 0 ? (th < 0.3 ? th / 0.3 : Math.max(0, 1 - (th - 0.3) / 0.25)) : 0;
    const fwd = th > 0.3 ? Math.min(1, (th - 0.3) / 0.25) : 0;
    const gone = this.throwT > 0 && th > 0.45 ? 1 : 0;
    // landing dips the gun, being in the air lifts it a little (CS2 style)
    if (this.grounded && !this.wasGrounded) this.landK = Math.min(1, this.landK + 0.9);
    this.wasGrounded = this.grounded;
    this.landK = Math.max(0, this.landK - dt * 3.2);
    const land = Math.sin(Math.min(1, this.landK) * Math.PI) * 0.03;
    const air = this.grounded ? 0 : THREE.MathUtils.clamp(-this.vel.y * 0.004, -0.02, 0.02);
    // turning rolls the gun slightly into the turn
    this.rollSway += (-this.lookDX * 0.0009 - this.rollSway) * Math.min(1, dt * 8);
    // inspect: ease in, hold the gun turned to show its side, ease back
    const it = 1 - this.inspectT;
    const ins = this.inspectT > 0 ? THREE.MathUtils.smoothstep(it, 0, 0.18) * (1 - THREE.MathUtils.smoothstep(it, 0.8, 1)) : 0;
    const insWob = this.inspectT > 0 ? Math.sin(it * Math.PI * 2) * 0.12 * ins : 0;
    // drawing a weapon: it comes up from below and to the right, rolling level
    const draw = sw * sw;
    // the arms model already places the hands relative to the eye; these are just motion offsets
    this.vmRoot.position.set(
      bx + this.swayX - slash * 0.16 + draw * 0.06 - this.leanR * 0.006,
      -by - reload * 0.12 - draw * 0.22 + this.swayY + back * 0.08 + slash * 0.03 - gone * 0.5 - land + air - Math.abs(this.leanF) * 0.007 - this.crouch * 0.004,
      kb + back * 0.12 - fwd * 0.2 - stab * 0.22 + Math.max(0, this.leanF) * 0.012,
    ).add(this.vmOffset);
    if (this.vmLeft) this.vmRoot.position.x = -this.vmRoot.position.x;
    this.vmRoot.rotation.set(
      ku + this.swayY * 1.6 + reload * 0.5 - back * 0.6 + fwd * 0.9 - stab * 0.3 - draw * 0.5 + land * 1.5,
      ky + this.swayX * 2 + slash * 1.1 + bx * 0.5,
      kr + reload * 0.4 + slash * 0.7 + this.rollSway + bx * 1.2 - draw * 0.4 - this.leanR * 0.035,
    );
    if (this.vmLeft) { this.vmRoot.rotation.y = -this.vmRoot.rotation.y; this.vmRoot.rotation.z = -this.vmRoot.rotation.z; }
    this.vm.arms.inspect(ins, insWob);
    this.vm.arms.update(dt);
    const f = this.vm.flash;
    f.visible = this.flashT > 0 && this.hand === 'gun';
    if (f.visible) {
      this.vmRoot.updateMatrixWorld(true);
      this.vm.arms.muzzleWorld(w.def.gun, f.position);
      f.material.rotation = Math.random() * Math.PI * 2;
      this.vm.light.position.copy(f.position);
    }
    this.vm.light.intensity = f.visible ? 3 : 0;
  }

  setAspect(a: number) {
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
    this.vmCamera.aspect = a;
    this.vmCamera.updateProjectionMatrix();
  }

  muzzleWorld(out: THREE.Vector3) {
    // approximate: slightly right/below the eye along the aim
    this.aimDir(out);
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    return out.multiplyScalar(0.8).add(this.camera.position).addScaledVector(right, this.vmLeft ? -0.15 : 0.15).add(new THREE.Vector3(0, -0.12, 0));
  }
}

