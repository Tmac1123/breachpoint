import * as THREE from 'three';
import { FRAME, Particles } from './particles';
import { spriteTex } from './textures';

interface Casing { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; spin: THREE.Vector3; life: number; floor: number }

export class Effects {
  private tracers: { line: THREE.Line; mat: THREE.LineBasicMaterial; life: number }[] = [];
  private tracerIdx = 0;
  private decals: THREE.Mesh[] = [];
  private decalIdx = 0;
  readonly particles: Particles;
  private light: THREE.PointLight;
  private lightT = 0;
  private lightMax = 6;
  private lightDur = 0.05;
  private fireLight: THREE.PointLight;
  private _b = new THREE.Vector3();
  private casings: Casing[] = [];
  private casingMesh: THREE.InstancedMesh;
  private casingIdx = 0;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private one = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < 40; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const mat = new THREE.LineBasicMaterial({ color: 0xffd890, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.tracers.push({ line, mat, life: 0 });
    }

    const decalGeo = new THREE.PlaneGeometry(0.13, 0.13);
    const decalMat = new THREE.MeshStandardMaterial({ map: spriteTex('hole'), transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -4 });
    for (let i = 0; i < 100; i++) {
      const m = new THREE.Mesh(decalGeo, decalMat);
      m.visible = false;
      m.matrixAutoUpdate = false;
      scene.add(m);
      this.decals.push(m);
    }

    this.particles = new Particles(scene);

    // one shared light for muzzle flashes, always in the scene so materials never recompile
    this.light = new THREE.PointLight(0xffb45a, 0, 9, 2);
    scene.add(this.light);
    this.fireLight = new THREE.PointLight(0xff7a2a, 0, 9, 2);
    scene.add(this.fireLight);


    const brass = new THREE.MeshStandardMaterial({ color: 0xc8963c, metalness: 0.9, roughness: 0.3 });
    const cg = new THREE.CylinderGeometry(0.006, 0.006, 0.03, 6);
    cg.rotateZ(Math.PI / 2);
    this.casingMesh = new THREE.InstancedMesh(cg, brass, 24);
    this.casingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.casingMesh.frustumCulled = false;
    for (let i = 0; i < 24; i++) {
      this.casings.push({ p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), r: new THREE.Euler(), spin: new THREE.Vector3(), life: 0, floor: 0 });
      this.casingMesh.setMatrixAt(i, this.m4.makeTranslation(0, -50, 0));
    }
    scene.add(this.casingMesh);
  }

  tracer(a: THREE.Vector3, b: THREE.Vector3) {
    const t = this.tracers[this.tracerIdx++ % this.tracers.length];
    const pos = t.line.geometry.attributes.position as THREE.BufferAttribute;
    // start a little ahead of the muzzle so it reads as a streak
    pos.setXYZ(0, a.x + (b.x - a.x) * 0.05, a.y + (b.y - a.y) * 0.05, a.z + (b.z - a.z) * 0.05);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    t.life = 0.06;
    t.mat.opacity = 0.9;
    t.line.visible = true;
  }

  /** Bullet hits the world: hole, a puff of plaster dust, a few chips and now and then a spark. */
  impact(p: THREE.Vector3, n: THREE.Vector3) {
    const d = this.decals[this.decalIdx++ % this.decals.length];
    d.position.copy(p).addScaledVector(n, 0.005);
    d.lookAt(p.x + n.x, p.y + n.y, p.z + n.z);
    d.rotateZ(Math.random() * Math.PI * 2);
    d.scale.setScalar(0.8 + Math.random() * 0.5);
    d.updateMatrix();
    d.visible = true;
    this.dust(p, n, 1);
    const P = this.particles;
    for (let i = 0; i < 4; i++) {
      const sp = 1.5 + Math.random() * 3;
      P.soft.add({
        x: p.x + n.x * 0.03, y: p.y + n.y * 0.03, z: p.z + n.z * 0.03,
        vx: (n.x + (Math.random() - 0.5) * 1.2) * sp, vy: (n.y + Math.random() * 0.9) * sp, vz: (n.z + (Math.random() - 0.5) * 1.2) * sp,
        size: 0.025 + Math.random() * 0.03, life: 0.6 + Math.random() * 0.4, r: 0.32, g: 0.27, b: 0.21, frame: FRAME.debris,
        grav: 11, drag: 0.5, spin: 12, fadeIn: 0.01, floor: 0.02,
      });
    }
    if (Math.random() < 0.35) this.sparks(p, n, 3 + Math.floor(Math.random() * 4), 0.7);
  }

  /** Soft dust puff blown out along a normal. */
  dust(p: THREE.Vector3, n: THREE.Vector3, k: number) {
    for (let i = 0; i < 3; i++) {
      const sp = (0.6 + Math.random() * 0.9) * k;
      this.particles.soft.add({
        x: p.x + n.x * 0.06, y: p.y + n.y * 0.06, z: p.z + n.z * 0.06,
        vx: (n.x + (Math.random() - 0.5) * 0.6) * sp, vy: (n.y + 0.25 + Math.random() * 0.3) * sp, vz: (n.z + (Math.random() - 0.5) * 0.6) * sp,
        size: (0.12 + Math.random() * 0.1) * k, grow: 0.55 * k, life: 0.7 + Math.random() * 0.6, r: 0.62, g: 0.56, b: 0.47, a: 0.55,
        frame: FRAME.puff + (i % 4), spin: (Math.random() - 0.5) * 1.5, drag: 3.2, grav: -0.15, fadeIn: 0.05,
      });
    }
  }

  puff(p: THREE.Vector3, blood: boolean, n?: THREE.Vector3) {
    if (!blood) { this.dust(p, n ?? this._b.set(0, 1, 0), 1.3); return; }
    // blood: a red mist and a few drops that fall
    const P = this.particles;
    for (let i = 0; i < 3; i++) {
      P.soft.add({
        x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 0.8, vy: Math.random() * 0.4, vz: (Math.random() - 0.5) * 0.8,
        size: 0.14 + Math.random() * 0.1, grow: 0.9, life: 0.35 + Math.random() * 0.2, r: 0.32, g: 0.02, b: 0.02, a: 0.85,
        frame: FRAME.puff + i, drag: 4, fadeIn: 0.05,
      });
    }
    for (let i = 0; i < 5; i++) {
      P.soft.add({
        x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 2.5, vy: Math.random() * 1.8, vz: (Math.random() - 0.5) * 2.5,
        size: 0.03 + Math.random() * 0.02, life: 0.5, r: 0.25, g: 0.01, b: 0.01, frame: FRAME.debris, grav: 10, fadeIn: 0.01,
      });
    }
  }

  private sparks(p: THREE.Vector3, n: THREE.Vector3, count: number, speed = 1, hot = 1) {
    for (let k = 0; k < count; k++) {
      const sp = (2.5 + Math.random() * 5) * speed;
      this.particles.glow.add({
        x: p.x, y: p.y, z: p.z,
        vx: (n.x + (Math.random() - 0.5) * 1.6) * sp, vy: (n.y + Math.random() * 0.9) * sp, vz: (n.z + (Math.random() - 0.5) * 1.6) * sp,
        size: 0.03 + Math.random() * 0.02, life: 0.18 + Math.random() * 0.35, r: 3 * hot, g: 1.6 * hot, b: 0.55 * hot,
        frame: FRAME.spark, stretch: 0.09, grav: 9, drag: 0.6, fadeIn: 0.01, floor: 0.02,
      });
    }
  }

  /** World muzzle flash (bots): a hot glow and a pulse of the shared light. */
  flash(p: THREE.Vector3, light = true) {
    const P = this.particles.glow;
    P.add({ x: p.x, y: p.y, z: p.z, size: 0.45 + Math.random() * 0.2, life: 0.05, r: 3.2, g: 1.9, b: 0.8, frame: FRAME.glow, fadeIn: 0.01 });
    P.add({ x: p.x, y: p.y, z: p.z, size: 0.3 + Math.random() * 0.15, life: 0.05, r: 2.6, g: 1.4, b: 0.5, frame: FRAME.flame + 2, fadeIn: 0.01 });
    if (light) this.muzzleLight(p);
  }

  muzzleLight(p: THREE.Vector3, intensity = 6, dur = 0.05, dist = 9) {
    this.light.position.copy(p);
    this.light.distance = dist;
    this.lightMax = intensity;
    this.lightDur = dur;
    this.light.intensity = intensity;
    this.lightT = dur;
  }

  /** HE grenade: white flash, a rolling fireball, a ring of dust, flying grit and sparks, then a dark plume. */
  blast(p: THREE.Vector3, scale = 1) {
    const P = this.particles, s = scale, gy = p.y;
    P.glow.add({ x: p.x, y: gy + 0.6 * s, z: p.z, size: 5.5 * s, grow: 6 * s, life: 0.16, r: 5, g: 3.6, b: 2.2, frame: FRAME.glow, fadeIn: 0.01 });
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * 6.283, up = Math.random();
      const sp = (3 + Math.random() * 5) * s;
      P.glow.add({
        x: p.x, y: gy + 0.4 * s, z: p.z, vx: Math.cos(a) * sp * (1 - up * 0.5), vy: (0.8 + up * 3) * s, vz: Math.sin(a) * sp * (1 - up * 0.5),
        size: (0.9 + Math.random() * 0.9) * s, grow: 2.2 * s, life: 0.28 + Math.random() * 0.25, r: 4, g: 1.7, b: 0.45,
        frame: FRAME.flame + Math.floor(Math.random() * 3), frames: 5, drag: 6, grav: -2, fadeIn: 0.02, spin: (Math.random() - 0.5) * 4,
      });
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.283, sp = (1 + Math.random() * 3) * s;
      const shade = 0.12 + Math.random() * 0.1;
      P.soft.add({
        x: p.x + Math.cos(a) * 0.3, y: gy + (0.3 + Math.random() * 1.2) * s, z: p.z + Math.sin(a) * 0.3,
        vx: Math.cos(a) * sp, vy: (0.6 + Math.random() * 1.6) * s, vz: Math.sin(a) * sp,
        size: (1.2 + Math.random() * 1.2) * s, grow: 1.4 * s, life: 2.6 + Math.random() * 1.8, r: shade, g: shade * 0.95, b: shade * 0.9, a: 0.8,
        frame: FRAME.puff + (i % 4), drag: 1.8, grav: -0.35, spin: (Math.random() - 0.5) * 0.6, fadeIn: 0.04,
      });
    }
    // dust skirt along the ground
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 6.283 + Math.random() * 0.4, sp = (5 + Math.random() * 3) * s;
      P.soft.add({
        x: p.x, y: gy + 0.25, z: p.z, vx: Math.cos(a) * sp, vy: 0.3, vz: Math.sin(a) * sp,
        size: 0.7 * s, grow: 2.2 * s, life: 1.6 + Math.random() * 0.6, r: 0.6, g: 0.53, b: 0.43, a: 0.6,
        frame: FRAME.puff + (i % 4), drag: 3.5, fadeIn: 0.03,
      });
    }
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * 6.283, sp = (4 + Math.random() * 8) * s;
      P.soft.add({
        x: p.x, y: gy + 0.3, z: p.z, vx: Math.cos(a) * sp * 0.6, vy: (3 + Math.random() * 6) * s, vz: Math.sin(a) * sp * 0.6,
        size: 0.04 + Math.random() * 0.06, life: 1.2 + Math.random() * 0.6, r: 0.12, g: 0.1, b: 0.08, frame: FRAME.debris,
        grav: 12, spin: 10, fadeIn: 0.01, floor: 0.03,
      });
    }
    this.sparks(this._b.set(p.x, gy + 0.3, p.z), new THREE.Vector3(0, 0.6, 0), Math.round(36 * s), 1.6 * s, 1.3);
    this.muzzleLight(this._b.copy(p).setY(gy + 0.8), 70 * s, 0.3, 20 * s);
  }

  /** Dark rising smoke (fires). */
  smudge(p: THREE.Vector3) {
    const shade = 0.06 + Math.random() * 0.05;
    this.particles.soft.add({
      x: p.x, y: p.y, z: p.z, vx: (Math.random() - 0.5) * 0.3, vy: 1 + Math.random() * 0.6, vz: (Math.random() - 0.5) * 0.3,
      size: 0.8 + Math.random() * 0.5, grow: 1.1, life: 2.4 + Math.random(), r: shade, g: shade, b: shade, a: 0.55,
      frame: FRAME.puff + Math.floor(Math.random() * 4), spin: (Math.random() - 0.5) * 0.8, drag: 0.3, fadeIn: 0.12,
    });
  }

  /** Flashbang pop: a blinding white bloom, white-hot sparks and a puff of its own smoke. */
  flashPop(p: THREE.Vector3) {
    const P = this.particles;
    P.glow.add({ x: p.x, y: p.y, z: p.z, size: 7, grow: 10, life: 0.18, r: 8, g: 8, b: 7.5, frame: FRAME.glow, fadeIn: 0.01 });
    P.glow.add({ x: p.x, y: p.y, z: p.z, size: 1.6, life: 0.12, r: 10, g: 10, b: 10, frame: FRAME.glow, fadeIn: 0.01 });
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * 6.283, z = Math.random() * 2 - 1, r = Math.sqrt(1 - z * z), sp = 4 + Math.random() * 6;
      P.glow.add({
        x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * r * sp, vy: z * sp + 1, vz: Math.sin(a) * r * sp,
        size: 0.035, life: 0.25 + Math.random() * 0.3, r: 4, g: 4, b: 3.4, frame: FRAME.spark, stretch: 0.08, grav: 6, drag: 1.5, fadeIn: 0.01,
      });
    }
    for (let i = 0; i < 5; i++) {
      P.soft.add({
        x: p.x + (Math.random() - 0.5) * 0.3, y: p.y + (Math.random() - 0.5) * 0.3, z: p.z + (Math.random() - 0.5) * 0.3,
        vx: (Math.random() - 0.5) * 0.8, vy: 0.3 + Math.random() * 0.3, vz: (Math.random() - 0.5) * 0.8,
        size: 0.5, grow: 0.9, life: 2 + Math.random(), r: 0.78, g: 0.78, b: 0.76, a: 0.45, frame: FRAME.puff + (i % 4), drag: 1, fadeIn: 0.05,
      });
    }
    this.muzzleLight(p, 90, 0.12, 20);
  }

  /** Flickering light for the newest fire (null turns it off). */
  setFire(p: THREE.Vector3 | null) {
    if (!p) { this.fireLight.intensity = 0; return; }
    this.fireLight.position.set(p.x, p.y + 0.9, p.z);
    this.fireLight.intensity = 7 + Math.random() * 4;
  }

  /** Brass hitting the floor (for the tink sound). */
  onTink?: (p: THREE.Vector3, speed: number) => void;

  /** Eject a spent case; it bounces on the floor the shooter stands on. */
  casing(p: THREE.Vector3, right: THREE.Vector3, floor = 0) {
    const c = this.casings[this.casingIdx++ % this.casings.length];
    c.p.copy(p);
    c.floor = floor;
    c.v.copy(right).multiplyScalar(1.6 + Math.random()).add(new THREE.Vector3(0, 1.8 + Math.random(), 0));
    c.spin.set(Math.random() * 20, Math.random() * 20, Math.random() * 20);
    c.life = 2.5;
  }

  clearDecals() {
    this.particles.clear();
    this.decals.forEach((d) => (d.visible = false));
    for (const c of this.casings) c.life = 0;
  }

  update(dt: number, cam: THREE.Vector3) {
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.mat.opacity = Math.max(0, t.life / 0.06) * 0.9;
      if (t.life <= 0) t.line.visible = false;
    }
    if (this.lightT > 0) {
      this.lightT -= dt;
      this.light.intensity = Math.max(0, this.lightT / this.lightDur) * this.lightMax;
    }
    this.particles.update(dt, cam);
    // casings
    let moved = false;
    this.casings.forEach((c, i) => {
      if (c.life <= 0) {
        if (c.p.y > -40) { c.p.y = -50; this.casingMesh.setMatrixAt(i, this.m4.makeTranslation(0, -50, 0)); moved = true; }
        return;
      }
      c.life -= dt;
      if (c.p.y > c.floor + 0.01 || c.v.y > 0) {
        c.v.y -= 14 * dt;
        c.p.addScaledVector(c.v, dt);
        c.r.x += c.spin.x * dt; c.r.y += c.spin.y * dt; c.r.z += c.spin.z * dt;
        if (c.p.y < c.floor + 0.006) {
          if (c.v.y < -1.2) this.onTink?.(c.p, c.v.y);
          c.p.y = c.floor + 0.006;
          c.v.y = Math.abs(c.v.y) * 0.3;
          c.v.x *= 0.5; c.v.z *= 0.5;
          c.spin.multiplyScalar(0.5);
          if (c.v.y < 0.3) { c.v.set(0, 0, 0); c.r.x = Math.PI / 2 * Math.round(c.r.x / (Math.PI / 2)); }
        }
      }
      this.q.setFromEuler(c.r);
      this.casingMesh.setMatrixAt(i, this.m4.compose(c.p, this.q, this.one));
      moved = true;
    });
    if (moved) this.casingMesh.instanceMatrix.needsUpdate = true;
  }
}
