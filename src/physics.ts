import * as THREE from 'three';

/** Axis-aligned box used for all static collision. Cheap and enough for a blocky map. */
export interface Box {
  min: THREE.Vector3;
  max: THREE.Vector3;
  /** How easily bullets go through: 0 or missing never, 1 sheet metal, 3 wood. */
  pen?: number;
  /** Part of a staircase: walked up, not round. */
  stair?: boolean;
}

/** 18 units on a 72-unit body, like Counter-Strike's stairs. */
export const STEP_HEIGHT = 0.62;
const EPS = 0.001;

export class World {
  boxes: Box[] = [];
  /** The lowest ground anywhere on the map. */
  bottom = 0;
  /** Invisible: stops bodies (no walking on rooftops), not bullets or eyes. */
  clips: Box[] = [];

  add(min: THREE.Vector3, max: THREE.Vector3, pen = 0) {
    this.boxes.push({ min, max, pen });
  }

  /** Returns first box overlapping a character cylinder approximated as an AABB. */
  overlap(x: number, y: number, z: number, r: number, h: number): Box | null {
    for (const b of this.boxes) {
      if (
        x + r > b.min.x && x - r < b.max.x &&
        y + h > b.min.y && y < b.max.y &&
        z + r > b.min.z && z - r < b.max.z
      ) return b;
    }
    if (y + h > 3.2) for (const b of this.clips) {
      if (x + r > b.min.x && x - r < b.max.x && y + h > b.min.y && z + r > b.min.z && z - r < b.max.z) return b;
    }
    return null;
  }

  /**
   * Move a character (feet position) by delta with axis-separated collision and step-up.
   * Returns whether the character ended on the ground.
   */
  move(p: THREE.Vector3, d: THREE.Vector3, r: number, h: number, wasGrounded: boolean): { grounded: boolean; hitCeil: boolean } {
    // horizontal axes
    for (const axis of ['x', 'z'] as const) {
      if (d[axis] === 0) continue;
      p[axis] += d[axis];
      let b = this.overlap(p.x, p.y, p.z, r, h);
      let guard = 0;
      while (b && guard++ < 4) {
        const stepUp = b.max.y - p.y;
        if (wasGrounded && stepUp > 0 && stepUp <= STEP_HEIGHT && !this.overlap(p.x, b.max.y + EPS, p.z, r, h)) {
          p.y = b.max.y + EPS;
        } else if (d[axis] > 0) {
          p[axis] = b.min[axis] - r - EPS;
        } else {
          p[axis] = b.max[axis] + r + EPS;
        }
        b = this.overlap(p.x, p.y, p.z, r, h);
      }
    }
    // vertical
    let grounded = false;
    let hitCeil = false;
    p.y += d.y;
    const b = this.overlap(p.x, p.y, p.z, r, h);
    if (b) {
      if (d.y <= 0) {
        p.y = b.max.y + EPS;
        grounded = true;
      } else {
        p.y = b.min.y - h - EPS;
        hitCeil = true;
      }
    } else if (d.y <= 0) {
      // probe slightly below to keep grounded state stable when walking
      if (this.overlap(p.x, p.y - 0.05, p.z, r, h)) grounded = true;
    }
    return { grounded, hitCeil };
  }

  /** How far below the feet the ground is, up to `max` (Infinity if further). */
  drop(p: THREE.Vector3, r: number, max: number): number {
    let top = -Infinity;
    for (const b of this.boxes) {
      if (b.max.y <= p.y + EPS && b.max.y > top && p.x + r > b.min.x && p.x - r < b.max.x && p.z + r > b.min.z && p.z - r < b.max.z) top = b.max.y;
    }
    const d = p.y - top;
    return d <= max ? d : Infinity;
  }

  /** The box the last ray() ended on. */
  hitBox: Box | null = null;

  /** Distance along a normalized ray to the nearest box, or Infinity. Writes hit normal if given. */
  ray(o: THREE.Vector3, dir: THREE.Vector3, maxDist: number, normal?: THREE.Vector3): number {
    let best = maxDist;
    let bestAxis = -1;
    let bestSign = 0;
    this.hitBox = null;
    for (const b of this.boxes) {
      const r = rayBox(o, dir, b.min, b.max, best);
      if (r.t < best) {
        best = r.t;
        this.hitBox = b;
        bestAxis = r.axis;
        bestSign = r.sign;
      }
    }
    if (bestAxis < 0) return Infinity;
    if (normal) {
      normal.set(0, 0, 0);
      normal.setComponent(bestAxis, bestSign);
    }
    return best;
  }

  /** True if the segment between a and b is not blocked by geometry. */
  clear(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _d.subVectors(b, a);
    const len = _d.length();
    if (len < 1e-4) return true;
    _d.divideScalar(len);
    return this.ray(a, _d, len) === Infinity;
  }
}

const _d = new THREE.Vector3();
const _res = { t: Infinity, axis: -1, sign: 0 };

/** How far along the ray it leaves a box it goes through. */
export function rayExit(o: THREE.Vector3, d: THREE.Vector3, b: Box) {
  let t = Infinity;
  for (let i = 0; i < 3; i++) {
    const di = d.getComponent(i);
    if (Math.abs(di) < 1e-9) continue;
    t = Math.min(t, ((di > 0 ? b.max : b.min).getComponent(i) - o.getComponent(i)) / di);
  }
  return t;
}

/** Slab test. Returns entry distance (or Infinity) plus entry face axis/sign. */
export function rayBox(o: THREE.Vector3, d: THREE.Vector3, min: THREE.Vector3, max: THREE.Vector3, maxT: number) {
  let tmin = 0;
  let tmax = maxT;
  let axis = -1;
  let sign = 0;
  for (let i = 0; i < 3; i++) {
    const oi = o.getComponent(i);
    const di = d.getComponent(i);
    const lo = min.getComponent(i);
    const hi = max.getComponent(i);
    if (Math.abs(di) < 1e-9) {
      if (oi < lo || oi > hi) { _res.t = Infinity; return _res; }
      continue;
    }
    let t1 = (lo - oi) / di;
    let t2 = (hi - oi) / di;
    let s = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = i; sign = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) { _res.t = Infinity; return _res; }
  }
  _res.t = axis < 0 ? Infinity : tmin; // origin inside box counts as no hit
  _res.axis = axis;
  _res.sign = sign;
  return _res;
}

/** Ray vs sphere, returns distance or Infinity. */
export function raySphere(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector3, r: number, maxT: number): number {
  const ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  const disc = b * b - cc;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 && t <= maxT ? t : Infinity;
}
