import * as THREE from 'three';
import type { Facade, Kit, MapDef, MatKey } from './maps/types';
import { cellBox, D, rng, T, toCell } from './townkit';

/**
 * House fronts. Each one is a different old building: plastered town houses with sun-bleached
 * shutters, thick grey walls with tiny grated windows and broken battlements, walls with a
 * painted band under the roof, and mud-brick with timber lintels. Then the street furniture that
 * leans against them. Parts of a front that stand against another building are left out.
 */

/** Two coats of wall paint: colour above, colour below, where they meet (share of the height), how worn (0..1). */
export interface Paint { up: [number, number, number]; low: [number, number, number]; split: number; worn: number }
export const PAINT: Partial<Record<MatKey, Paint>> = {
  cream: { up: [0.90, 0.80, 0.66], low: [0.90, 0.80, 0.66], split: 0, worn: 0.42 },
  white: { up: [0.90, 0.87, 0.81], low: [0.62, 0.64, 0.64], split: 0.2, worn: 0.4 },
  // thick lime plaster gone lavender grey
  grey: { up: [0.74, 0.70, 0.70], low: [0.70, 0.655, 0.65], split: 0.3, worn: 0.5 },
  // yellow wash over a blue-grey dado, peeling hard
  ochre: { up: [0.80, 0.62, 0.32], low: [0.46, 0.50, 0.55], split: 0.42, worn: 0.62 },
  // cream with a painted blue band under the roof
  band: { up: [0.27, 0.37, 0.47], low: [0.88, 0.76, 0.60], split: 0.7, worn: 0.36 },
  mud: { up: [0.70, 0.56, 0.42], low: [0.70, 0.56, 0.42], split: 0, worn: 0.3 },
};

export type Put = Pick<Kit, 'box' | 'boxC' | 'cyl' | 'push' | 'phys' | 'extra'>;

/** A free stretch of ground-floor wall, for leaning things against. */
interface Gap { f: Facade; s: number; w: number; used?: boolean }

export class Dresser {
  private gaps: Gap[] = [];
  private solids: { x0: number; x1: number; z0: number; z1: number; h: number }[];

  constructor(private k: Put, private def: MapDef, private slab: (f: Facade, m: MatKey, t: number, s0: number, len: number, y: number, hh: number) => void,
    private window: (f: Facade, s: number, y: number, w: number, h: number) => void) {
    this.solids = def.defs.filter((b) => (b.m === 'house' || b.m === 'outer' || b.m === 'brick') && !b.y)
      .map((b) => ({ x0: b.x - b.w / 2, x1: b.x + b.w / 2, z0: b.z - b.d / 2, z1: b.z + b.d / 2, h: b.h }));
  }

  /** Is the air in front of this bit of wall open, and inside the town? */
  open(f: Facade, s: number, y: number) {
    const n = f.face + f.out * 0.4, x = f.axis === 'z' ? s : n, z = f.axis === 'z' ? n : s, b = this.def.bounds;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
    return !this.solids.some((o) => x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1 && y < o.h);
  }
  private outer(f: Facade) { const b = this.def.bounds; return f.axis === 'z' ? f.face >= b.maxZ || f.face <= b.minZ : f.face >= b.maxX || f.face <= b.minX; }
  /** Stretches of this front that can be seen at a height. */
  private spans(f: Facade, y: number) {
    const out: [number, number][] = [];
    const step = 0.5;
    let from = NaN;
    for (let s = f.a0; s < f.a1 - 0.01; s += step) {
      const o = this.open(f, Math.min(s + step / 2, f.a1 - 0.05), y);
      if (o && isNaN(from)) from = s;
      if (!o && !isNaN(from)) { out.push([from, s]); from = NaN; }
    }
    if (!isNaN(from)) out.push([from, f.a1]);
    return out;
  }
  private run(f: Facade, m: MatKey, t: number, y: number, hh: number) {
    for (const [a, b] of this.spans(f, y + hh / 2)) this.slab(f, m, t, a, b - a, y, hh);
  }

  /** Stand a shape built facing +z against the front: s along it, y up, d out from it. */
  private place(m: MatKey, f: Facade, g: THREE.BufferGeometry, s: number, y: number, d: number) {
    g.translate(0, 0, d);
    if (f.axis === 'z') { if (f.out < 0) g.rotateY(Math.PI); g.translate(s, y, f.face); } else { g.rotateY(f.out > 0 ? Math.PI / 2 : -Math.PI / 2); g.translate(f.face, y, s); }
    this.k.push(m, g);
  }
  mark(f: Facade, cell: number, s: number, y: number, w: number, h: number, flip = false, rot = 0) {
    const g = toCell(new THREE.PlaneGeometry(w, h), cell, flip);
    if (rot) g.rotateZ(rot);
    this.place('mark', f, g, s, y, 0.012);
  }

  private archShape(w: number, h: number) {
    const s = new THREE.Shape(), r = w / 2;
    s.moveTo(-r, 0); s.lineTo(r, 0); s.lineTo(r, h - r); s.absarc(0, h - r, r, 0, Math.PI, false); s.lineTo(-r, 0);
    return s;
  }
  /** An arched opening: stone surround, and a dark leaf set in it. */
  private arch(f: Facade, s: number, y: number, w: number, h: number, leaf: MatKey, rim = 0.22, depth = 0.12) {
    const o = this.archShape(w + rim * 2, h + rim);
    o.holes.push(this.archShape(w, h));
    const g = new THREE.ExtrudeGeometry(o, { depth, bevelEnabled: false, curveSegments: 9 });
    const uv = g.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.4, uv.getY(i) / 2.4);
    this.place('sandDark', f, g, s, y, 0);
    const p = new THREE.ShapeGeometry(this.archShape(w, h), 9), q = p.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < q.count; i++) q.setXY(i, q.getX(i) / w + 0.5, q.getY(i) / h);
    this.place(leaf, f, p, s, y, 0.02);
  }
  private smallWindow(f: Facade, s: number, y: number, w: number, h: number, timber: boolean) {
    this.slab(f, 'iron', 0.012, s - w / 2, w, y, h);
    this.slab(f, timber ? 'beam' : 'sandDark', timber ? 0.1 : 0.07, s - w / 2 - 0.16, w + 0.32, y + h, timber ? 0.15 : 0.12);
    this.slab(f, 'sandDark', 0.11, s - w / 2 - 0.08, w + 0.16, y - 0.09, 0.09);
    // a flat iron grate
    const n = Math.max(2, Math.round(w / 0.17));
    for (let i = 0; i <= n; i++) this.slab(f, 'metal', 0.05, s - w / 2 + (i / n) * (w - 0.025), 0.025, y, h);
    for (let i = 1; i < 4; i++) this.slab(f, 'metal', 0.06, s - w / 2, w, y + (i / 4) * h, 0.022);
  }
  private shutters(f: Facade, s: number, y: number, w: number, h: number, R: () => number) {
    const kind = R();
    const pane = w / 2;
    if (kind < 0.24) { this.slab(f, 'shutter', 0.05, s - w / 2, pane - 0.01, y, h); this.slab(f, 'shutter', 0.05, s + 0.01, pane - 0.01, y, h); return; } // shut
    if (kind < 0.9) this.slab(f, 'shutter', 0.055, s - w / 2 - 0.13 - pane, pane, y, h);
    if (kind > 0.36) this.slab(f, 'shutter', 0.055, s + w / 2 + 0.13, pane, y, h);
  }

  dress(f: Facade, k: number): boolean {
    const mid = (f.a0 + f.a1) / 2;
    if (!this.spans(f, 1).length && !this.spans(f, f.h - 0.5).length) return false;
    const R = rng(k * 7919 + Math.round(f.a0 * 13 + f.face * 31) + 5);
    for (let i = 0; i < 3; i++) R();
    const fort = f.m === 'grey', band = f.m === 'band', mud = f.m === 'mud' || f.m === 'sand';
    const fh = f.h / f.floors;
    const winH = Math.min(1.45 + R() * 0.3, fh * 0.45), winW = 0.95 + R() * 0.2;
    let door = false;
    for (let f2 = 0; f2 < f.floors; f2++) for (let s = f.a0 + 2.2; s < f.a1 - 1.5; s += 3.4) {
      const y = f2 * fh + fh * 0.32;
      const [px, pz] = f.axis === 'z' ? [s, f.face + f.out] : [f.face + f.out, s];
      const hang = (this.def.terrain?.floorAt(px, pz) ?? 0) < -1; // nothing to stand on out there: windows only
      if (!this.open(f, s, y + 0.6) || !this.open(f, s - 1.1, y + 0.6) || !this.open(f, s + 1.1, y + 0.6)) continue;
      if (f2 === 0 && !hang) {
        if (this.open(f, s + 1.7, 1) && s + 2.6 < f.a1) this.gaps.push({ f, s: s + 1.7, w: 1.5 });
        if (!door && Math.abs(s - mid) < 1.8) {
          door = true;
          if (fort || band) {
            this.arch(f, s, f.base, 1.35, 2.75, 'door', 0.24, 0.16);
            this.slab(f, 'sandDark', 0.34, s - 1.0, 2.0, f.base, 0.09);
          } else if (!mud && R() < 0.4) this.shopfront(f, s, R);
          else {
            this.slab(f, 'door', 0.03, s - 0.6, 1.2, f.base, 2.45);
            this.slab(f, mud ? 'beam' : 'sandDark', 0.12, s - 0.85, 1.7, f.base + 2.45, 0.2);
            if (!mud) for (const q of [s - 0.76, s + 0.6]) this.slab(f, 'sandDark', 0.1, q, 0.16, f.base, 2.45);
            this.slab(f, 'sandDark', 0.3, s - 0.8, 1.6, f.base, 0.08);
          }
          continue;
        }
        const r = R();
        if (r < 0.3 && !band) { this.smallWindow(f, s, f.base + 1.55, fort ? 0.6 : 0.8, fort ? 0.8 : 1.0, mud); this.mark(f, D.drip, s, f.base + 0.85, 1.0, 1.4); }
        else if (r > 0.42) this.gaps.push({ f, s, w: 2.0 });
        continue;
      }
      // upper floors
      const r = R();
      if (band) {
        // pairs of little arches high in the painted band
        const yb = f.h * 0.7 + 0.35, hb = Math.min(1.15, f.h * 0.3 - 1.0);
        if (hb > 0.6) for (const o of [-0.42, 0.42]) this.arch(f, s + o, yb, 0.44, hb, 'iron', 0.1, 0.06);
      } else if (fort) {
        if (r < 0.5) this.smallWindow(f, s, y + 0.4, 0.55, 0.85, false);
        else if (r > 0.86) this.mark(f, D.pocks, s, y, 1.6, 1.6);
      } else if (mud) {
        if (r < 0.62) { this.smallWindow(f, s, y + 0.1, 0.8, 1.1, true); this.mark(f, D.drip, s, y - 0.75, 1.1, 1.5); }
      } else if (r < 0.74) {
        this.window(f, s, y, winW, winH);
        this.shutters(f, s, y, winW, winH, R);
        if (R() < 0.6) this.mark(f, D.drip, s, y - 0.85, 1.3, 1.5);
      }
    }
    // ---- mouldings and rooflines
    const top = f.h + 0.65;
    if (band) {
      const y = f.h * 0.7;
      this.run(f, 'sandDark', 0.09, y - 0.09, 0.18);
      this.run(f, 'sandDark', 0.2, f.h - 0.14, 0.2);
      this.run(f, 'sandDark', 0.12, f.h - 0.42, 0.1);
      for (const [a, b] of this.spans(f, f.h - 0.3)) for (let s = a + 0.2; s < b - 0.2; s += 0.42) this.slab(f, 'sandDark', 0.14, s, 0.18, f.h - 0.32, 0.18);
      if (R() < 0.6) this.run(f, 'sandDark', 0.07, f.base, 0.42);
    } else if (fort) {
      // battlements, some of them broken off
      for (const [a, b] of this.spans(f, f.h - 0.3)) for (let s = a + 0.35; s < b - 0.6; s += 1.12) {
        const q = R(); if (q < 0.16) continue;
        const h = q < 0.36 ? 0.2 + R() * 0.2 : 0.52;
        const g = new THREE.CylinderGeometry(0.3, 0.42, h, 4, 1); g.rotateY(Math.PI / 4); g.scale(1, 1, 0.5);
        this.place('grey', f, g, s + 0.25, f.h + (f.base > 0 || this.outer(f) ? 0.7 : 0.6) + h / 2 - 0.02, -0.14);
      }
      if (R() < 0.5) this.run(f, 'sandDark', 0.05, f.h * 0.62, 0.1);
      if (R() < 0.6) for (const [a, b] of this.spans(f, f.h - 1)) for (let s = a + 1; s < b - 0.6; s += 1.7) this.slab(f, 'beam', 0.42, s, 0.15, f.h - 1.0, 0.15);
    } else if (mud) {
      for (const [a, b] of this.spans(f, f.h - 0.7)) for (let s = a + 0.5 + R() * 0.3; s < b - 0.4; s += 0.95 + R() * 0.2) if (R() > 0.08) this.slab(f, 'beam', 0.32 + R() * 0.16, s, 0.16, f.h - 0.8, 0.16);
      this.run(f, 'sandDark', 0.05, top - 0.1, 0.12);
    } else {
      this.run(f, 'sandDark', 0.22, f.h - 0.16, 0.16);
      this.run(f, 'sandDark', 0.12, f.h - 0.34, 0.18);
      if (f.floors > 1 && R() < 0.7) this.run(f, 'sandDark', 0.08, fh - 0.1, 0.13);
      if (R() < 0.55) this.run(f, 'sandDark', 0.07, f.base, 0.5 + R() * 0.3);
    }
    // a striped awning over some doors
    let awning = false;
    if (door && !fort && !band && R() < 0.3 && this.open(f, mid - 1.6, 3) && this.open(f, mid + 1.6, 3)) {
      const g = new THREE.BoxGeometry(3, 0.04, 1.5); g.rotateX(0.35);
      this.place('awning', f, g, mid, 3.2, 0.72);
      awning = true;
      this.gaps = this.gaps.filter((q) => q.f !== f || Math.abs(q.s - mid) > 2.4);
    }
    // corner stones on a few of the better houses
    if (!fort && !band && !mud && R() < 0.4) for (const sc of [f.a0, f.a1 - 0.5]) if (this.open(f, sc + 0.25, 2)) for (let y = 0.7; y < f.h - 0.9; y += 0.6)
      this.slab(f, 'sandDark', 0.045, sc + (Math.floor(y / 0.6 + 0.01) % 2 ? 0 : 0.1) * (sc === f.a0 ? 1 : -1), 0.5, y, 0.55);
    // a rainwater pipe, a run of cable, a lantern
    const at = (s: number, d: number): [number, number] => f.axis === 'z' ? [s, f.face + f.out * d] : [f.face + f.out * d, s];
    if (R() < 0.6 && this.open(f, f.a1 - 0.35, 1) && this.open(f, f.a1 - 0.35, f.h - 0.4)) {
      const [x, z] = at(f.a1 - 0.35, 0.09);
      this.k.cyl('metal', x, f.base + 0.1, z, 0.055, f.h - 0.4, 7);
      for (const y of [1, f.h * 0.5, f.h - 1]) this.slab(f, 'iron', 0.16, f.a1 - 0.43, 0.16, y, 0.05);
    }
    if (R() < 0.7) { const y = fh * (0.86 + R() * 0.1); this.run(f, 'iron', 0.025, y, 0.022); if (R() < 0.5) this.run(f, 'iron', 0.025, y - 0.09, 0.016); }
    const ls = mid + 2.2;
    if (R() < 0.4 && this.open(f, ls, 3)) {
      this.slab(f, 'iron', 0.3, ls - 0.02, 0.04, 3.15, 0.04);
      const [x, z] = at(ls, 0.3);
      this.k.boxC('lamp', x, 2.98, z, 0.14, 0.2, 0.14); this.k.boxC('iron', x, 3.1, z, 0.22, 0.04, 0.22); this.k.boxC('iron', x, 2.86, z, 0.17, 0.03, 0.17);
    }
    // cracks and shot marks on the bare stretches
    for (const [a, b] of this.spans(f, 2)) for (let s = a + 1 + R() * 3; s < b - 1; s += 4 + R() * 6) {
      const q = R();
      if (q < 0.4) this.mark(f, D.crack, s, 1.2 + R() * (f.h - 3), 1.3 + R() * 0.8, 1.5 + R(), R() < 0.5);
      else if (q < 0.55) this.mark(f, D.pocks, s, 1.2 + R() * 1.2, 1.1, 1.1);
    }
    // a timber gallery with a tin roof, overhead
    if (f.floors > 1 && !band && !awning && R() < 0.42) this.gallery(f, R);
    return true;
  }

  private shopfront(f: Facade, s: number, R: () => number) {
    // a rolled-down shutter with a sign board above
    this.slab(f, 'sandDark', 0.13, s - 1.35, 0.2, f.base, 2.7); this.slab(f, 'sandDark', 0.13, s + 1.15, 0.2, f.base, 2.7);
    this.slab(f, 'sandDark', 0.17, s - 1.4, 2.8, f.base + 2.7, 0.22);
    const g = toCell(new THREE.PlaneGeometry(2.3, 2.7), T.tin); // ribs run across on a shutter
    const uv = g.attributes.uv as THREE.BufferAttribute, u0 = [uv.getX(0), uv.getX(1)], v0 = [uv.getY(0), uv.getY(2)];
    uv.setXY(0, u0[0], v0[0]); uv.setXY(1, u0[0], v0[1]); uv.setXY(2, u0[1], v0[0]); uv.setXY(3, u0[1], v0[1]);
    this.place('kit', f, g, s, f.base + 1.35, 0.03);
    if (R() < 0.7) this.mark(f, D.tag, s, f.base + 1.3, 1.6, 1.2);
  }

  private gallery(f: Facade, R: () => number) {
    const L = 3.4, y = 3.35, d = 1.25;
    const s = this.spans(f, 4).map(([a, b]) => [a, b] as const).filter(([a, b]) => b - a > L + 2.4)[0];
    if (!s) return;
    const c = s[0] + 1.2 + L / 2 + R() * (s[1] - s[0] - L - 2.4);
    // nothing may stand under it: it has to hang free of other walls
    for (const o of [-L / 2, 0, L / 2]) if (!this.open(f, c + o, y)) return;
    const wood = (w: number, h: number, dd: number, x: number, yy: number, z: number, rx = 0, rz = 0) => {
      const g = cellBox(w, h, dd, T.planks); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, yy, z); this.place('kit', f, g, c, 0, 0);
    };
    wood(L, 0.08, d, 0, y, d / 2);
    for (const x of [-L / 2 + 0.1, 0, L / 2 - 0.1]) {
      wood(0.1, 2.0, 0.1, x, y + 1.0, d - 0.08);
      wood(0.1, 1.5, 0.1, x, y - 0.55, 0.5, 0.84); // brace back to the wall
    }
    for (const yy of [0.45, 0.95]) wood(L, 0.1, 0.05, 0, y + yy, d - 0.02);
    for (let x = -L / 2 + 0.35; x < L / 2; x += 0.62) if (R() > 0.25) wood(0.14, 0.85, 0.04, x, y + 0.5, d, 0, (R() - 0.5) * 0.12);
    for (let i = 0; i < 3; i++) {
      const g = cellBox(L / 3 + 0.12, 0.03, d + 0.7, T.tin); g.rotateX(0.2 + (R() - 0.5) * 0.05); g.translate((i - 1) * (L / 3), y + 2.08 + i * 0.012, d / 2 + 0.12);
      this.place('kit', f, g, c, 0, 0);
    }
    const [x0, x1] = f.axis === 'z' ? [c - L / 2, c + L / 2] : [Math.min(f.face, f.face + f.out * d), Math.max(f.face, f.face + f.out * d)];
    const [z0, z1] = f.axis === 'z' ? [Math.min(f.face, f.face + f.out * d), Math.max(f.face, f.face + f.out * d)] : [c - L / 2, c + L / 2];
    this.k.phys.add(new THREE.Vector3(x0, y - 0.05, z0), new THREE.Vector3(x1, y + 0.05, z1), 3);
    this.k.phys.clips.push({ min: new THREE.Vector3(x0, y, z0), max: new THREE.Vector3(x1, 60, z1) });
  }

  /** Site marks on the walls round each site, arrows on the way there, then clutter in what's left. */
  finish() {
    const R = rng(4242);
    const pos = (g: Gap): [number, number] => g.f.axis === 'z' ? [g.s, g.f.face] : [g.f.face, g.s];
    const facing = (g: Gap, x: number, z: number) => { const [px, pz] = pos(g); return g.f.axis === 'z' ? (z - pz) * g.f.out > 1.5 : (x - px) * g.f.out > 1.5; };
    for (const site of this.def.sites) {
      const cell = site.id === 'A' ? D.siteA : D.siteB;
      const near = this.gaps.filter((g) => !g.used).map((g) => ({ g, d: Math.hypot(pos(g)[0] - site.x, pos(g)[1] - site.z) })).sort((a, b) => a.d - b.d);
      const taken: Gap[] = [];
      for (const { g, d } of near) {
        if (taken.length >= 2 || d > site.r + 9) break;
        if (!facing(g, site.x, site.z) || taken.some((o) => o.f.axis === g.f.axis && o.f.out === g.f.out)) continue;
        g.used = true; taken.push(g);
        this.mark(g.f, cell, g.s, g.f.base + 2.15, 1.7, 1.7);
      }
      let signs = 0;
      for (const { g, d } of near) {
        if (signs >= 4) break;
        if (g.used || d < site.r + 9 || d > 48 || R() < 0.45) continue;
        g.used = true; signs++;
        const [px, pz] = pos(g);
        const along = g.f.axis === 'z' ? site.x - px : site.z - pz;
        // seen from the street, does the site lie to the right?
        const right = g.f.axis === 'z' ? along * g.f.out > 0 : along * g.f.out < 0;
        this.mark(g.f, cell, g.s, g.f.base + 2.3, 0.85, 0.85);
        this.mark(g.f, D.arrow, g.s, g.f.base + 1.62, 0.95, 0.5, !right);
      }
    }
    for (const g of this.gaps) if (!g.used && R() < 0.72) this.clutter(g, R);
  }

  private clutter({ f, s, w }: Gap, R: () => number) {
    // all of it hugs the wall (a player's shoulder never gets closer than 0.42 m), so none of it needs collision
    const y = f.base, put = (g: THREE.BufferGeometry, ds: number, yy: number, d: number, m: MatKey = 'kit') => this.place(m, f, g, s + ds, y + yy, d);
    const lean = (bw: number, bh: number, t: number, cell: number, ds: number, a = 0.13, roll = 0) => {
      const g = cellBox(bw, bh, t, cell); g.rotateZ(roll); g.translate(0, bh / 2, 0); g.rotateX(-a); put(g, ds, 0, 0.05 + Math.sin(a) * bh);
    };
    switch (Math.floor(R() * 12)) {
      case 0: case 1: { // pallets
        for (let i = 0, n = 1 + Math.floor(R() * 2); i < n; i++) lean(1.15, 1.0, 0.03, T.pallet, i * 0.1 - 0.05, 0.16 + i * 0.05);
        for (const o of [-0.5, 0, 0.5]) lean(0.09, 1.0, 0.11, T.planks, o, 0.16);
        break;
      }
      case 2: { for (let i = 0; i < 4; i++) lean(0.17, 1.9 + R() * 0.7, 0.04, T.planks, (i - 1.5) * 0.2 + R() * 0.06, 0.1 + R() * 0.05, (R() - 0.5) * 0.14); break; }
      case 3: case 4: { lean(0.95, 2.0, 0.02, T.tin, -0.2, 0.12, 0.03); if (w > 1.6) lean(0.95, 1.8, 0.02, R() < 0.5 ? T.contBlue : T.tin, 0.45, 0.15, -0.05); break; }
      case 5: { // sacks
        for (let r = 0; r < 3; r++) for (let i = 0; i < 3 - r; i++) {
          const g = toCell(new THREE.SphereGeometry(0.5, 9, 6), T.sack); g.scale(0.56, 0.22, 0.36); put(g, (i - (2 - r) / 2) * 0.52 + (R() - 0.5) * 0.06, 0.1 + r * 0.18, 0.2);
        }
        break;
      }
      case 6: { // cartons
        put(cellBox(0.46, 0.4, 0.36, T.boxA, T.boxTop), -0.28, 0.2, 0.2); put(cellBox(0.4, 0.34, 0.34, T.boxB, T.boxTop), 0.22, 0.17, 0.19);
        if (R() < 0.7) put(cellBox(0.42, 0.34, 0.32, T.boxB, T.boxTop).rotateY(0.12), -0.2, 0.57, 0.19);
        break;
      }
      case 7: { // breeze blocks
        for (let r = 0; r < 4; r++) for (let i = 0; i < 3 - (r > 2 ? 1 : 0); i++) if (R() > 0.1) put(cellBox(0.39, 0.19, 0.19, T.block), (i - 1) * 0.41 + (r % 2) * 0.12, 0.1 + r * 0.195, 0.16);
        break;
      }
      case 8: { // tyres
        for (let i = 0; i < 2; i++) { const g = new THREE.TorusGeometry(0.29, 0.105, 7, 16); g.rotateX(-0.2); put(g, i * 0.42 - 0.2, 0.37, 0.16 + i * 0.03, 'iron'); }
        break;
      }
      case 9: { // meters and conduit
        put(cellBox(0.42, 0.62, 0.18, T.meter, T.block), 0, 1.45, 0.09);
        for (const o of [-0.1, 0.1]) this.slab(f, 'metal', 0.05, s + o, 0.035, y + 1.76, Math.min(2.2, f.h - 2.4));
        this.slab(f, 'metal', 0.05, s, 0.035, y, 1.14);
        break;
      }
      case 10: { // bills pasted on the wall
        this.mark(f, D.scraps, s, y + 1.7, 1.7, 1.5);
        for (let i = 0; i < 2; i++) { const g = cellBox(0.52, 0.72, 0.006, R() < 0.5 ? T.posterA : T.posterB); g.rotateZ((R() - 0.5) * 0.06); put(g, i * 0.62 - 0.3, 1.65 + R() * 0.12, 0.016); }
        break;
      }
      default: {
        if (R() < 0.5) put(cellBox(0.56, 0.42, 0.03, T.sign), 0, 2.5, 0.02); else put(cellBox(0.5, 0.5, 0.05, T.louver), 0, 2.4, 0.03);
        if (R() < 0.6) this.mark(f, D.tag, s, y + 1.35, 1.5, 1.1);
      }
    }
  }
}

/** A stack of cartons on pallets filling a cover block, so its outline is still exactly the block you hide behind. */
export function cartonStack(put: Put, x: number, y: number, z: number, w: number, h: number, d: number, seed: number) {
  const R = rng(seed), P = 0.13;
  const long = w > d, len = long ? w : d, wide = long ? d : w, piles = Math.max(1, Math.round(len / 1.7));
  const add = (g: THREE.BufferGeometry, a: number, yy: number, b: number) => { if (!long) g.rotateY(Math.PI / 2); g.translate(x + (long ? a : b), y + yy, z + (long ? b : a)); put.push('kit', g); };
  const pl = len / piles - (piles > 1 ? 0.05 : 0);
  for (let p = 0; p < piles; p++) {
    const c = -len / 2 + (p + 0.5) * (len / piles);
    // pallet: deck boards on three bearers
    add(cellBox(pl, 0.03, wide, T.pallet), c, P - 0.015, 0);
    for (const o of [-1, 0, 1]) add(cellBox(pl, P - 0.03, 0.1, T.planks), c, (P - 0.03) / 2, o * (wide / 2 - 0.06));
    const ny = Math.max(1, Math.round((h - P) / 0.52)), na = Math.max(1, Math.round(pl / 0.62)), nb = Math.max(1, Math.round(wide / 0.55));
    const bh = (h - P) / ny, ba = (pl - 0.04) / na, bb = (wide - 0.04) / nb;
    for (let j = 0; j < ny; j++) for (let i = 0; i < na; i++) for (let q = 0; q < nb; q++) {
      if (j < ny - 1 && i > 0 && i < na - 1 && q > 0 && q < nb - 1) continue; // buried
      const g = cellBox(ba - 0.012, bh - 0.008, bb - 0.012, R() < 0.55 ? T.boxA : T.boxB, T.boxTop);
      g.rotateY((R() - 0.5) * 0.035);
      add(g, c - pl / 2 + 0.02 + (i + 0.5) * ba + (R() - 0.5) * 0.02, P + (j + 0.5) * bh, -wide / 2 + 0.02 + (q + 0.5) * bb + (R() - 0.5) * 0.02);
    }
  }
}

/** A dented steel shipping container filling a cover block. */
export function shippingContainer(put: Put, x: number, y: number, z: number, w: number, h: number, d: number, green: boolean) {
  const long = w > d, len = long ? w : d, wide = long ? d : w, side = green ? T.contGreen : T.contBlue;
  const add = (g: THREE.BufferGeometry, m: MatKey = 'kit') => { if (!long) g.rotateY(Math.PI / 2); g.translate(x, y, z); put.push(m, g); };
  const n = Math.max(1, Math.round(len / 1.5)), p = (len - 0.2) / n;
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const g = toCell(new THREE.PlaneGeometry(p, h - 0.24), side); if (s < 0) g.rotateY(Math.PI);
    add(g.translate(-len / 2 + 0.1 + (i + 0.5) * p, h / 2, s * (wide / 2 - 0.045)));
  }
  add(toCell(new THREE.PlaneGeometry(wide - 0.16, h - 0.2), green ? T.contGreen : T.contDoor).rotateY(Math.PI / 2).translate(len / 2 - 0.02, h / 2, 0));
  add(toCell(new THREE.PlaneGeometry(wide - 0.16, h - 0.2), side).rotateY(-Math.PI / 2).translate(-len / 2 + 0.03, h / 2, 0));
  for (let i = 0; i < n; i++) add(toCell(new THREE.PlaneGeometry(p, wide - 0.1), side).rotateX(-Math.PI / 2).translate(-len / 2 + 0.1 + (i + 0.5) * p, h - 0.03, 0));
  // frame: rails along the edges, posts at the corners
  const rail = (a: number, b: number, c: number, px: number, py: number, pz: number) => { const g = cellBox(a, b, c, side); add(g.translate(px, py, pz)); };
  for (const s of [-1, 1]) {
    rail(len, 0.12, 0.09, 0, 0.06, s * (wide / 2 - 0.045)); rail(len, 0.12, 0.09, 0, h - 0.06, s * (wide / 2 - 0.045));
    for (const e of [-1, 1]) rail(0.11, h, 0.11, e * (len / 2 - 0.055), h / 2, s * (wide / 2 - 0.055));
    rail(0.09, 0.12, wide, s * (len / 2 - 0.045), 0.06, 0); rail(0.09, 0.12, wide, s * (len / 2 - 0.045), h - 0.06, 0);
  }
}

/** A heavy plank door leaf with iron straps (the gates left shut in some doorways). */
export function plankGate(put: Put, x: number, y: number, z: number, w: number, h: number, d: number) {
  const long = w > d, len = long ? w : d, th = long ? d : w, n = Math.max(1, Math.round(len / 1.5));
  const add = (g: THREE.BufferGeometry, m: MatKey = 'kit') => { if (!long) g.rotateY(Math.PI / 2); g.translate(x, y, z); put.push(m, g); };
  for (let i = 0; i < n; i++) add(cellBox(len / n, h, th * 0.6, T.planks).translate(-len / 2 + (i + 0.5) * (len / n), h / 2, 0));
  for (const yy of [0.35, h / 2, h - 0.35]) add(cellBox(len, 0.2, th, T.planks).translate(0, yy, 0));
  for (const yy of [0.35, h - 0.35]) add(new THREE.BoxGeometry(len, 0.06, th + 0.03).translate(0, yy, 0), 'iron');
}
