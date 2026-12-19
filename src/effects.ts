import * as THREE from 'three';
import { spriteTex } from './textures';

interface Puff { s: THREE.Sprite; m: THREE.SpriteMaterial; life: number; max: number; vy: number; grow: number; alpha: number }
interface Casing { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; spin: THREE.Vector3; life: number }

const SPARKS = 96;

/** Pooled visual effects. Nothing is allocated per shot and the light count never changes (no shader recompiles). */
export class Effects {
  private tracers: { line: THREE.Line; mat: THREE.LineBasicMaterial; life: number }[] = [];
  private tracerIdx = 0;
  private decals: THREE.Mesh[] = [];
  private decalIdx = 0;
  private flashes: { s: THREE.Sprite; life: number }[] = [];
  private flashIdx = 0;
  private puffs: Puff[] = [];
  private puffIdx = 0;
  private light: THREE.PointLight;
  private lightT = 0;
  private lightMax = 6;
  private lightDur = 0.05;
  private fireLight: THREE.PointLight;
  private _b = new THREE.Vector3();
  private sparkGeo: THREE.BufferGeometry;
  private sparkPos: Float32Array;
  private sparkVel: Float32Array;
  private sparkLife: Float32Array;
  private sparkIdx = 0;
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

    const flashMat = new THREE.SpriteMaterial({ map: spriteTex('flash'), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(flashMat);
      s.visible = false;
      scene.add(s);
      this.flashes.push({ s, life: 0 });
    }

    const smoke = spriteTex('smoke');
    for (let i = 0; i < 48; i++) {
      const m = new THREE.SpriteMaterial({ map: smoke, transparent: true, depthWrite: false, opacity: 0 });
      const s = new THREE.Sprite(m);
      s.visible = false;
      scene.add(s);
      this.puffs.push({ s, m, life: 0, max: 1, vy: 0, grow: 1, alpha: 1 });
    }

    // one shared light for muzzle flashes, always in the scene so materials never recompile
    this.light = new THREE.PointLight(0xffb45a, 0, 9, 2);
    scene.add(this.light);
    this.fireLight = new THREE.PointLight(0xff7a2a, 0, 9, 2);
    scene.add(this.fireLight);

    this.sparkPos = new Float32Array(SPARKS * 3).fill(-999);
    this.sparkVel = new Float32Array(SPARKS * 3);
    this.sparkLife = new Float32Array(SPARKS);
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
    const pts = new THREE.Points(this.sparkGeo, new THREE.PointsMaterial({ map: spriteTex('spark'), size: 0.09, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc070 }));
    pts.frustumCulled = false;
    scene.add(pts);

    const brass = new THREE.MeshStandardMaterial({ color: 0xc8963c, metalness: 0.9, roughness: 0.3 });
    const cg = new THREE.CylinderGeometry(0.006, 0.006, 0.03, 6);
    cg.rotateZ(Math.PI / 2);
    this.casingMesh = new THREE.InstancedMesh(cg, brass, 24);
    this.casingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.casingMesh.frustumCulled = false;
    for (let i = 0; i < 24; i++) {
      this.casings.push({ p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), r: new THREE.Euler(), spin: new THREE.Vector3(), life: 0 });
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

  impact(p: THREE.Vector3, n: THREE.Vector3) {
    const d = this.decals[this.decalIdx++ % this.decals.length];
    d.position.copy(p).addScaledVector(n, 0.005);
    d.lookAt(p.x + n.x, p.y + n.y, p.z + n.z);
    d.rotateZ(Math.random() * Math.PI * 2);
    d.scale.setScalar(0.8 + Math.random() * 0.5);
    d.updateMatrix();
    d.visible = true;
    this.puff(p, false, n);
    this.sparks(p, n, 4 + Math.floor(Math.random() * 4));
  }

  puff(p: THREE.Vector3, blood: boolean, n?: THREE.Vector3) {
    const f = this.puffs[this.puffIdx++ % this.puffs.length];
    f.s.position.copy(p);
    if (n) f.s.position.addScaledVector(n, 0.12);
    f.m.color.set(blood ? 0x8a1010 : 0xb5aa98);
    f.alpha = blood ? 0.9 : 0.55;
    f.max = f.life = blood ? 0.35 : 0.9;
    f.vy = blood ? -0.3 : 0.35;
    f.grow = blood ? 1.6 : 1.1;
    f.s.scale.setScalar(blood ? 0.25 : 0.2);
    f.m.rotation = Math.random() * Math.PI * 2;
    f.s.visible = true;
  }

  private sparks(p: THREE.Vector3, n: THREE.Vector3, count: number) {
    for (let k = 0; k < count; k++) {
      const i = this.sparkIdx++ % SPARKS;
      this.sparkPos[i * 3] = p.x; this.sparkPos[i * 3 + 1] = p.y; this.sparkPos[i * 3 + 2] = p.z;
      const sp = 2 + Math.random() * 4;
      this.sparkVel[i * 3] = (n.x + (Math.random() - 0.5) * 1.4) * sp;
      this.sparkVel[i * 3 + 1] = (n.y + Math.random() * 0.8) * sp;
      this.sparkVel[i * 3 + 2] = (n.z + (Math.random() - 0.5) * 1.4) * sp;
      this.sparkLife[i] = 0.15 + Math.random() * 0.2;
    }
  }

  /** World muzzle flash: sprite plus a quick pulse of the shared light. */
  flash(p: THREE.Vector3, light = true) {
    const f = this.flashes[this.flashIdx++ % this.flashes.length];
    f.s.position.copy(p);
    f.s.scale.setScalar(0.35 + Math.random() * 0.15);
    f.s.material.rotation = Math.random() * Math.PI;
    f.s.visible = true;
    f.life = 0.05;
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

  /** Grenade explosion: fireball, smoke, sparks and a big light pulse. */
  blast(p: THREE.Vector3) {
    const f = this.flashes[this.flashIdx++ % this.flashes.length];
    f.s.position.copy(p).setY(p.y + 0.4);
    f.s.scale.setScalar(3.2);
    f.s.visible = true;
    f.life = 0.09;
    for (let i = 0; i < 7; i++) {
      this.puff(this._b.set(p.x + (Math.random() - 0.5) * 1.6, p.y + 0.3 + Math.random() * 1.4, p.z + (Math.random() - 0.5) * 1.6), false);
      const q = this.puffs[(this.puffIdx - 1) % this.puffs.length];
      q.m.color.set(0x6a6258);
      q.max = q.life = 2;
      q.grow = 3.2;
      q.alpha = 0.75;
      q.s.scale.setScalar(0.9);
    }
    this.sparks(p, this._b.set(0, 1, 0), 30);
    this.muzzleLight(this._b.copy(p).setY(p.y + 0.8), 60, 0.22, 18);
  }

  /** Dark rising smoke (fires). */
  smudge(p: THREE.Vector3) {
    this.puff(p, false);
    const q = this.puffs[(this.puffIdx - 1) % this.puffs.length];
    q.m.color.set(0x3a3430);
    q.max = q.life = 2.2;
    q.vy = 1.2;
    q.grow = 1.1;
    q.alpha = 0.5;
    q.s.scale.setScalar(0.8);
  }

  /** Flashbang pop: white sprite and a very bright, short light. */
  flashPop(p: THREE.Vector3) {
    const f = this.flashes[this.flashIdx++ % this.flashes.length];
    f.s.position.copy(p);
    f.s.scale.setScalar(2.6);
    f.s.visible = true;
    f.life = 0.07;
    this.sparks(p, this._b.set(0, 0.5, 0), 12);
    this.muzzleLight(p, 90, 0.12, 20);
  }

  /** Flickering light for the newest fire (null turns it off). */
  setFire(p: THREE.Vector3 | null) {
    if (!p) { this.fireLight.intensity = 0; return; }
    this.fireLight.position.set(p.x, p.y + 0.9, p.z);
    this.fireLight.intensity = 7 + Math.random() * 4;
  }

  casing(p: THREE.Vector3, right: THREE.Vector3) {
    const c = this.casings[this.casingIdx++ % this.casings.length];
    c.p.copy(p);
    c.v.copy(right).multiplyScalar(1.6 + Math.random()).add(new THREE.Vector3(0, 1.8 + Math.random(), 0));
    c.spin.set(Math.random() * 20, Math.random() * 20, Math.random() * 20);
    c.life = 2.5;
  }

  clearDecals() {
    this.decals.forEach((d) => (d.visible = false));
    for (const c of this.casings) c.life = 0;
  }

  update(dt: number) {
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.mat.opacity = Math.max(0, t.life / 0.06) * 0.9;
      if (t.life <= 0) t.line.visible = false;
    }
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) f.s.visible = false;
    }
    if (this.lightT > 0) {
      this.lightT -= dt;
      this.light.intensity = Math.max(0, this.lightT / this.lightDur) * this.lightMax;
    }
    for (const f of this.puffs) {
      if (f.life <= 0) continue;
      f.life -= dt;
      const k = 1 - f.life / f.max;
      f.s.position.y += f.vy * dt;
      f.s.scale.setScalar(f.s.scale.x + f.grow * dt);
      f.m.opacity = f.alpha * (1 - k) * Math.min(1, k * 8);
      if (f.life <= 0) f.s.visible = false;
    }
    // sparks
    let any = false;
    for (let i = 0; i < SPARKS; i++) {
      if (this.sparkLife[i] <= 0) continue;
      any = true;
      this.sparkLife[i] -= dt;
      this.sparkVel[i * 3 + 1] -= 12 * dt;
      this.sparkPos[i * 3] += this.sparkVel[i * 3] * dt;
      this.sparkPos[i * 3 + 1] += this.sparkVel[i * 3 + 1] * dt;
      this.sparkPos[i * 3 + 2] += this.sparkVel[i * 3 + 2] * dt;
      if (this.sparkLife[i] <= 0) this.sparkPos[i * 3 + 1] = -999;
    }
    if (any) (this.sparkGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    // casings
    let moved = false;
    this.casings.forEach((c, i) => {
      if (c.life <= 0) {
        if (c.p.y > -40) { c.p.y = -50; this.casingMesh.setMatrixAt(i, this.m4.makeTranslation(0, -50, 0)); moved = true; }
        return;
      }
      c.life -= dt;
      if (c.p.y > 0.01 || c.v.y > 0) {
        c.v.y -= 14 * dt;
        c.p.addScaledVector(c.v, dt);
        c.r.x += c.spin.x * dt; c.r.y += c.spin.y * dt; c.r.z += c.spin.z * dt;
        if (c.p.y < 0.006) {
          c.p.y = 0.006;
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
