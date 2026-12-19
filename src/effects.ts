import * as THREE from 'three';

/** Pooled tracers, impact marks and muzzle flashes. Nothing is allocated per shot. */
export class Effects {
  private tracers: { line: THREE.Line; mat: THREE.LineBasicMaterial; life: number }[] = [];
  private tracerIdx = 0;
  private decals: THREE.Mesh[] = [];
  private decalIdx = 0;
  private flashes: { mesh: THREE.Mesh; life: number }[] = [];
  private flashIdx = 0;
  private sparks: { mesh: THREE.Mesh; life: number }[] = [];
  private sparkIdx = 0;
  private sparkMat = new THREE.MeshBasicMaterial({ color: 0xc8b89a });
  private bloodMat = new THREE.MeshBasicMaterial({ color: 0xb01818 });

  constructor(private scene: THREE.Scene) {
    for (let i = 0; i < 40; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
      const mat = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0, depthWrite: false });
      const line = new THREE.Line(geo, mat);
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      this.tracers.push({ line, mat, life: 0 });
    }
    const decalGeo = new THREE.PlaneGeometry(0.12, 0.12);
    const decalMat = new THREE.MeshBasicMaterial({ color: 0x1a1612, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    for (let i = 0; i < 80; i++) {
      const m = new THREE.Mesh(decalGeo, decalMat);
      m.visible = false;
      scene.add(m);
      this.decals.push(m);
    }
    const flashGeo = new THREE.SphereGeometry(0.09, 6, 4);
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd36a });
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(flashGeo, flashMat);
      m.visible = false;
      scene.add(m);
      this.flashes.push({ mesh: m, life: 0 });
    }
    const sparkGeo = new THREE.SphereGeometry(0.05, 4, 3);
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(sparkGeo, this.sparkMat);
      m.visible = false;
      scene.add(m);
      this.sparks.push({ mesh: m, life: 0 });
    }
  }

  tracer(a: THREE.Vector3, b: THREE.Vector3) {
    const t = this.tracers[this.tracerIdx++ % this.tracers.length];
    const pos = t.line.geometry.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, a.x, a.y, a.z);
    pos.setXYZ(1, b.x, b.y, b.z);
    pos.needsUpdate = true;
    t.life = 0.07;
    t.mat.opacity = 0.8;
    t.line.visible = true;
  }

  impact(p: THREE.Vector3, n: THREE.Vector3) {
    const d = this.decals[this.decalIdx++ % this.decals.length];
    d.position.copy(p).addScaledVector(n, 0.01);
    d.lookAt(p.x + n.x, p.y + n.y, p.z + n.z);
    d.visible = true;
    this.puff(p, false);
  }

  puff(p: THREE.Vector3, blood: boolean) {
    const s = this.sparks[this.sparkIdx++ % this.sparks.length];
    s.mesh.material = blood ? this.bloodMat : this.sparkMat;
    s.mesh.position.copy(p);
    s.mesh.scale.setScalar(1);
    s.mesh.visible = true;
    s.life = 0.18;
  }

  flash(p: THREE.Vector3) {
    const f = this.flashes[this.flashIdx++ % this.flashes.length];
    f.mesh.position.copy(p);
    f.mesh.visible = true;
    f.life = 0.05;
  }

  clearDecals() { this.decals.forEach((d) => (d.visible = false)); }

  update(dt: number) {
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.mat.opacity = Math.max(0, t.life / 0.07) * 0.8;
      if (t.life <= 0) t.line.visible = false;
    }
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) f.mesh.visible = false;
    }
    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      s.mesh.scale.setScalar(1 + (0.18 - s.life) * 10);
      if (s.life <= 0) s.mesh.visible = false;
    }
  }
}
