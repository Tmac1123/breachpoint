import * as THREE from 'three';

/**
 * A butterfly knife (balisong), built from scratch: a ground clip-point blade on two pins and two
 * skeletonised channel handles. One handle stays in the fist; the blade swings on its pin and
 * carries the other handle round on the second one, the way a real one opens.
 * Frame: the fist's pin at the origin, handles down -Y when open, blade up +Y, flats facing X.
 */
const Z0 = 0.0082; // half the distance between the two pins
const HANDLE = 0.122, BLADE = 0.106;

export interface Balisong extends THREE.Group { userData: { mats: THREE.MeshStandardMaterial[] } }

function handleGeometry() {
  // two side plates with a row of holes, a spine along the outer edge, and rounded ends
  const w = 0.0066, s = new THREE.Shape();
  s.moveTo(-w, 0.004);
  s.lineTo(-w, -HANDLE + 0.006); s.quadraticCurveTo(-w, -HANDLE, 0, -HANDLE); s.quadraticCurveTo(w, -HANDLE, w, -HANDLE + 0.006);
  s.lineTo(w * 0.92, -HANDLE * 0.45); s.lineTo(w, 0.004); s.quadraticCurveTo(0, 0.0105, -w, 0.004);
  for (let i = 0; i < 6; i++) {
    const y = -0.017 - i * 0.0168, r = 0.0033 + (i % 2) * 0.0006, h = new THREE.Path();
    h.absellipse(0, y, r, r * (i === 2 || i === 3 ? 1.7 : 1.15), 0, Math.PI * 2, true);
    s.holes.push(h);
  }
  const plate = new THREE.ExtrudeGeometry(s, { depth: 0.0016, bevelEnabled: true, bevelThickness: 0.0007, bevelSize: 0.0007, bevelSegments: 2, curveSegments: 10 });
  plate.translate(0, 0, -0.0008);
  plate.rotateY(Math.PI / 2); // drawn in (z, y), thin along x
  return plate;
}

function bladeGeometry() {
  const w = 0.0118, s = new THREE.Shape();
  s.moveTo(-w * 0.92, -0.005);
  s.lineTo(-w * 0.98, 0.012); s.lineTo(-w, BLADE * 0.62);
  s.quadraticCurveTo(-w * 0.75, BLADE * 0.9, w * 0.32, BLADE); // belly up to the point
  s.quadraticCurveTo(w * 0.5, BLADE * 0.84, w * 0.86, BLADE * 0.66); // clip
  s.lineTo(w * 0.95, 0.012); s.lineTo(w * 0.92, -0.005); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.0006, bevelEnabled: true, bevelThickness: 0.0013, bevelSize: 0.0042, bevelOffset: -0.0042, bevelSegments: 3, curveSegments: 16 });
  g.translate(0, 0, -0.0003);
  // flat UVs across the blade for the finishes
  const p = g.getAttribute('position'), uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getY(i) + 0.005) / (BLADE + 0.005), (p.getX(i) + w) / (2 * w) * 0.24 + 0.38);
  g.rotateY(Math.PI / 2);
  return g;
}

let geos: { plate: THREE.BufferGeometry; blade: THREE.BufferGeometry; spine: THREE.BufferGeometry; pin: THREE.BufferGeometry; latch: THREE.BufferGeometry } | null = null;

export class ButterflyKnife {
  root = new THREE.Group();
  /** Blade and handle materials (finishes go on the first). */
  mats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  private spin = new THREE.Group();
  private bladeG = new THREE.Group();
  private bite = new THREE.Group();

  constructor() {
    if (!geos) {
      const spine = new THREE.BoxGeometry(0.0072, HANDLE * 0.8, 0.0026);
      spine.translate(0, -HANDLE * 0.5, 0);
      const pin = new THREE.CylinderGeometry(0.0028, 0.0028, 0.0128, 14);
      pin.rotateZ(Math.PI / 2);
      const latch = new THREE.CapsuleGeometry(0.0022, 0.011, 4, 8);
      latch.rotateX(Math.PI / 2);
      geos = { plate: handleGeometry(), blade: bladeGeometry(), spine, pin, latch };
    }
    const blade = new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 0.85, roughness: 0.24, envMapIntensity: 1.7 });
    const handle = new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.75, roughness: 0.42 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc0, metalness: 0.9, roughness: 0.3 });
    this.mats = [blade, handle];
    const half = (outer: number, latch: boolean) => {
      const g = new THREE.Group();
      for (const x of [-0.0047, 0.0047]) { const m = new THREE.Mesh(geos!.plate, handle); m.position.x = x; g.add(m); }
      const sp = new THREE.Mesh(geos!.spine, handle);
      sp.position.z = outer * 0.0055;
      g.add(sp, new THREE.Mesh(geos!.pin, steel));
      if (latch) { const l = new THREE.Mesh(geos!.latch, steel); l.position.set(0, -HANDLE - 0.001, -outer * 0.006); g.add(l); }
      return g;
    };
    this.spin.add(half(1, false));
    this.bladeG.add(new THREE.Mesh(geos.blade, blade));
    (this.bladeG.children[0] as THREE.Mesh).position.z = -Z0;
    this.bite.add(half(-1, true));
    this.bite.position.z = -2 * Z0;
    this.bladeG.add(this.bite);
    this.spin.add(this.bladeG);
    this.root.add(this.spin);
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    this.root.userData.mats = this.mats;
    this.pose(0, 0, 0);
  }

  /** Angles in degrees: blade (0 open, -180 folded into the held handle), other handle (0 down), and the whole knife about its pins. */
  pose(blade: number, other: number, spin: number) {
    const D = Math.PI / 180;
    this.bladeG.rotation.x = blade * D;
    this.bite.rotation.x = (other - blade) * D;
    this.spin.rotation.x = spin * D;
  }
}

/** Keyframe: time 0..1, blade, other handle, whole knife (degrees), then the wrist: roll, pitch (radians), fingers open 0..1. */
type Key = [number, number, number, number, number, number, number];
export type FlipId = 'draw' | 'roll' | 'fan';
/** Our own three routines. Seconds, and the keys. */
const FLIPS: Record<FlipId, { dur: number; keys: Key[] }> = {
  // two quick swings: open, half shut, open and closed in the fist
  draw: { dur: 1.0, keys: [
    [0, -180, 0, 0, 0.9, -0.5, 0.3], [0.1, -175, -20, 0, 0.8, -0.4, 0.9], [0.34, -8, -350, 0, 0.35, 0.1, 1], [0.42, 0, -360, 0, 0.3, 0.15, 0.8],
    [0.64, -165, -60, 0, -0.45, 0.05, 1], [0.86, 0, -360, 0, 0.12, -0.12, 0.7], [1, 0, -360, 0, 0, 0, 0],
  ] },
  // look it over, fold it, one roll over the back of the hand, open again
  roll: { dur: 3.4, keys: [
    [0, 0, 0, 0, 0, 0, 0], [0.13, 0, 0, 0, 0.95, 0.2, 0], [0.3, 0, 0, 0, 1.05, 0.3, 0.1], [0.4, -180, 0, 0, 0.5, 0.1, 1], [0.46, -180, 0, 0, 0.3, 0, 0.8],
    [0.64, -150, 0, -360, -0.5, -0.1, 1], [0.76, 0, -360, -360, 0.1, 0.1, 1], [0.86, 0, -360, -360, -0.35, 0.05, 0.3], [1, 0, -360, -360, 0, 0, 0],
  ] },
  // a run of four fast fans with the wrist turning under it
  fan: { dur: 3.0, keys: [
    [0, 0, 0, 0, 0, 0, 0], [0.1, -20, -10, 0, 0.6, 0.1, 0.8], [0.22, -180, 0, 0, 0.8, 0.15, 1], [0.34, 0, -360, 0, 0.1, 0, 1], [0.45, -180, 0, 0, -0.6, 0.1, 1],
    [0.56, 0, -360, 0, -0.2, 0.2, 1], [0.66, -180, 0, 0, 0.5, 0, 1], [0.8, 0, -360, -360, 0.75, 0.2, 0.9], [0.9, 0, -360, -360, 0.6, 0.25, 0.1], [1, 0, -360, -360, 0, 0, 0],
  ] },
};
export const flipTime = (id: FlipId) => FLIPS[id].dur;

const out = [0, 0, 0, 0, 0, 0];
/** The routine at time t (0..1): blade, other handle, spin, roll, pitch, open. Reuses one array. */
export function flipAt(id: FlipId, t: number) {
  const K = FLIPS[id].keys;
  let i = 0;
  while (i < K.length - 2 && t >= K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1], pa = K[i - 1] ?? a, nb = K[i + 2] ?? b;
  const h = b[0] - a[0], u = Math.min(1, Math.max(0, (t - a[0]) / h)), u2 = u * u, u3 = u2 * u;
  for (let c = 1; c <= 6; c++) {
    // Catmull-Rom through the keys; flat where the motion turns round, so swings land instead of overshooting
    const slope = (p: Key, q: Key, r: Key) => { const s0 = q[c] - p[c], s1 = r[c] - q[c]; return s0 * s1 <= 0 ? 0 : (r[c] - p[c]) / Math.max(1e-4, r[0] - p[0]); };
    const ma = slope(pa, a, b) * h, mb = slope(a, b, nb) * h;
    out[c - 1] = (2 * u3 - 3 * u2 + 1) * a[c] + (u3 - 2 * u2 + u) * ma + (3 * u2 - 2 * u3) * b[c] + (u3 - u2) * mb;
  }
  return out;
}
