import * as THREE from 'three';
import { Agent, RADIUS, STAND_H } from './agent';
import { Input } from './input';
import { World } from './physics';
import { WeaponId } from './weapons';

export const RUN_SPEED = 5.6;
const WALK_SPEED = 2.9;
const CROUCH_SPEED = 2.1;
const GROUND_ACCEL = 70;
const AIR_ACCEL = 10;
const GRAVITY = 18;
const JUMP_VEL = 6.0;

function box(w: number, h: number, d: number, color: number, x: number, y: number, z: number) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
  m.position.set(x, y, z);
  return m;
}

/** First-person gun models, drawn in their own pass so they never clip into walls. */
function buildViewmodels() {
  const rifle = new THREE.Group();
  rifle.add(
    box(0.06, 0.08, 0.5, 0x2a2a2a, 0, 0, -0.1), // receiver
    box(0.035, 0.035, 0.32, 0x1a1a1a, 0, 0.01, -0.5), // barrel
    box(0.05, 0.14, 0.07, 0x3a2a1a, 0, -0.1, -0.08), // magazine
    box(0.05, 0.1, 0.22, 0x4a3420, 0, -0.02, 0.24), // stock
    box(0.04, 0.09, 0.05, 0x1a1a1a, 0, -0.08, 0.07), // grip
    box(0.02, 0.03, 0.2, 0x111111, 0, 0.06, -0.12), // rail
  );
  const pistol = new THREE.Group();
  pistol.add(
    box(0.045, 0.06, 0.22, 0x333333, 0, 0, -0.08),
    box(0.04, 0.11, 0.05, 0x222222, 0, -0.07, 0.0),
  );
  const flash = new THREE.Mesh(
    new THREE.PlaneGeometry(0.16, 0.16),
    new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }),
  );
  flash.visible = false;
  return { rifle, pistol, flash };
}

export class Player extends Agent {
  camera: THREE.PerspectiveCamera;
  vmScene = new THREE.Scene();
  vmCamera: THREE.PerspectiveCamera;
  private vm = buildViewmodels();
  private vmRoot = new THREE.Group();
  recoilPitch = 0;
  recoilYaw = 0;
  private bob = 0;
  private kick = 0;
  private flashT = 0;
  private switchT = 0;
  sensitivity = 1;
  fireRequest = false;

  constructor(aspect: number) {
    super('You', 'attack', true);
    this.camera = new THREE.PerspectiveCamera(78, aspect, 0.05, 200);
    this.vmCamera = new THREE.PerspectiveCamera(60, aspect, 0.01, 10);
    this.vmScene.add(new THREE.HemisphereLight(0xffffff, 0x554433, 2.2));
    const dl = new THREE.DirectionalLight(0xffffff, 1.2);
    dl.position.set(1, 2, 1);
    this.vmScene.add(dl);
    this.vmRoot.add(this.vm.rifle, this.vm.pistol);
    this.vmRoot.scale.setScalar(0.75);
    this.vmScene.add(this.vmRoot);
    this.vmScene.add(this.vm.flash);
    this.setWeaponModel();
  }

  private setWeaponModel() {
    this.vm.rifle.visible = this.current === 'rifle';
    this.vm.pistol.visible = this.current === 'pistol';
  }

  switchTo(id: WeaponId) {
    if (this.current === id) return;
    this.current = id;
    this.weapons.rifle.reloading = 0;
    this.weapons.pistol.reloading = 0;
    this.switchT = 0.35;
    this.weapon.cooldown = Math.max(this.weapon.cooldown, 0.35);
    this.shotIndex = 0;
    this.setWeaponModel();
  }

  override respawn(x: number, z: number, yaw: number) {
    super.respawn(x, z, yaw);
    this.recoilPitch = this.recoilYaw = 0;
    this.setWeaponModel();
  }

  /** Movement, look and weapon handling. Firing is requested via fireRequest; the match resolves it. */
  update(dt: number, input: Input, world: World, frozen: boolean, onReload: () => void) {
    // look
    const s = 0.0022 * this.sensitivity;
    this.yaw -= input.dx * s;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - input.dy * s));

    for (const w of Object.values(this.weapons)) w.update(dt);
    this.sinceShot += dt;
    this.switchT = Math.max(0, this.switchT - dt);

    if (input.pressed.has('Digit1')) this.switchTo('rifle');
    if (input.pressed.has('Digit2')) this.switchTo('pistol');
    if (input.pressed.has('KeyQ') || input.pressed.has('WheelUp') || input.pressed.has('WheelDown'))
      this.switchTo(this.current === 'rifle' ? 'pistol' : 'rifle');
    const w = this.weapon;
    if ((input.pressed.has('KeyR') || (w.ammo === 0 && input.mouseClicked)) && w.startReload()) onReload();

    // fire
    this.fireRequest = false;
    const trigger = w.def.auto ? input.mouseDown : input.mouseClicked;
    if (trigger && w.canFire() && this.switchT <= 0) this.fireRequest = true;
    if (!input.mouseDown && this.sinceShot > w.def.interval * 1.5) this.shotIndex = 0;

    // recoil recovery
    if (this.sinceShot > w.def.interval * 1.2) {
      const k = Math.min(1, dt * 7);
      this.recoilPitch -= this.recoilPitch * k;
      this.recoilYaw -= this.recoilYaw * k;
    }

    // movement
    let fx = 0, fz = 0;
    if (!frozen) {
      if (input.down('KeyW')) fz -= 1;
      if (input.down('KeyS')) fz += 1;
      if (input.down('KeyA')) fx -= 1;
      if (input.down('KeyD')) fx += 1;
    }
    const crouching = input.down('KeyC') || input.down('ControlLeft');
    const target = crouching ? 1 : 0;
    // uncrouch only if there's headroom
    if (target < this.crouch && world.overlap(this.pos.x, this.pos.y, this.pos.z, RADIUS * 0.95, STAND_H)) {
      // stay crouched
    } else {
      this.crouch += (target - this.crouch) * Math.min(1, dt * 12);
    }
    const walking = input.down('ShiftLeft') || input.down('ShiftRight');
    const max = this.crouch > 0.5 ? CROUCH_SPEED : walking ? WALK_SPEED : RUN_SPEED;
    const len = Math.hypot(fx, fz);
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = 0, wz = 0;
    if (len > 0) {
      const lx = fx / len, lz = fz / len;
      wx = lx * cos + lz * sin;
      wz = -lx * sin + lz * cos;
    }
    if (this.grounded) {
      // friction then accelerate toward desired velocity
      const tx = wx * max, tz = wz * max;
      const dvx = tx - this.vel.x, dvz = tz - this.vel.z;
      const dl = Math.hypot(dvx, dvz);
      const step = GROUND_ACCEL * dt;
      if (dl <= step) { this.vel.x = tx; this.vel.z = tz; }
      else { this.vel.x += (dvx / dl) * step; this.vel.z += (dvz / dl) * step; }
      if (!frozen && input.pressed.has('Space')) {
        this.vel.y = JUMP_VEL;
        this.grounded = false;
      }
    } else {
      this.vel.x += wx * AIR_ACCEL * dt;
      this.vel.z += wz * AIR_ACCEL * dt;
      const hs = Math.hypot(this.vel.x, this.vel.z);
      if (hs > RUN_SPEED) { this.vel.x *= RUN_SPEED / hs; this.vel.z *= RUN_SPEED / hs; }
    }
    this.vel.y -= GRAVITY * dt;
    const d = new THREE.Vector3(this.vel.x * dt, this.vel.y * dt, this.vel.z * dt);
    const res = world.move(this.pos, d, RADIUS, this.height, this.grounded);
    this.grounded = res.grounded;
    if (res.grounded || res.hitCeil) this.vel.y = 0;

    this.updateCamera(dt);
  }

  /** Called by the match after a shot was fired. */
  onFired() {
    const w = this.weapon.def;
    const i = Math.min(this.shotIndex, w.recoil.length - 1);
    this.recoilPitch += w.recoil[i];
    this.recoilYaw += (Math.random() * 2 - 1) * w.recoilYaw * (this.shotIndex > 3 ? 1.5 : 0.5);
    this.shotIndex++;
    this.sinceShot = 0;
    this.kick = 1;
    this.flashT = 0.04;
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
    // the view shows part of the recoil, like most tactical shooters
    this.camera.rotation.set(this.pitch + this.recoilPitch * 0.6, this.yaw + this.recoilYaw * 0.6, 0, 'YXZ');

    // viewmodel animation
    const spd = this.grounded ? this.speed() : 0;
    this.bob += dt * spd * 1.6;
    this.kick = Math.max(0, this.kick - dt * 12);
    this.flashT -= dt;
    const w = this.weapon;
    const reload = w.reloading > 0 ? Math.sin((1 - w.reloading / w.def.reloadTime) * Math.PI) : 0;
    const sw = this.switchT / 0.35;
    const isRifle = this.current === 'rifle';
    const bx = Math.sin(this.bob) * 0.012 * Math.min(1, spd / 3);
    const by = Math.abs(Math.cos(this.bob)) * 0.01 * Math.min(1, spd / 3);
    this.vmRoot.position.set(
      (isRifle ? 0.2 : 0.16) + bx,
      (isRifle ? -0.2 : -0.16) - by - reload * 0.12 - sw * 0.25,
      (isRifle ? -0.42 : -0.34) + this.kick * 0.03,
    );
    this.vmRoot.rotation.set(this.kick * 0.06 + reload * 0.5, 0, reload * 0.4);
    const f = this.vm.flash;
    f.visible = this.flashT > 0;
    if (f.visible) {
      f.position.set(this.vmRoot.position.x, this.vmRoot.position.y + 0.01, this.vmRoot.position.z - (isRifle ? 0.53 : 0.18));
      f.rotation.z = Math.random() * Math.PI;
    }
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
    return out.multiplyScalar(0.8).add(this.camera.position).addScaledVector(right, 0.15).add(new THREE.Vector3(0, -0.12, 0));
  }
}

