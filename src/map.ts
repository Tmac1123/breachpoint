import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { World } from './physics';

/**
 * "Dockyard": an original three-lane map. Attackers spawn west, defenders east.
 * Everything is boxes so collision, line of sight and navigation stay cheap.
 */

export const MAP = { minX: -44, maxX: 44, minZ: -30, maxZ: 30 };

type Mat = 'wall' | 'concrete' | 'crate' | 'container' | 'containerB' | 'trim';

interface BoxDef { x: number; z: number; w: number; d: number; h: number; m: Mat; y?: number }

const B = (x: number, z: number, w: number, d: number, h: number, m: Mat, y = 0): BoxDef => ({ x, z, w, d, h, m, y });

const DEFS: BoxDef[] = [
  // outer walls
  B(0, MAP.maxZ + 0.5, 90, 1, 6, 'wall'),
  B(0, MAP.minZ - 0.5, 90, 1, 6, 'wall'),
  B(MAP.maxX + 0.5, 0, 1, 62, 6, 'wall'),
  B(MAP.minX - 0.5, 0, 1, 62, 6, 'wall'),

  // lane dividers (gap in the middle links the lanes)
  B(-15, 10, 22, 1, 5, 'wall'), B(15, 10, 22, 1, 5, 'wall'),
  B(-15, -10, 22, 1, 5, 'wall'), B(15, -10, 22, 1, 5, 'wall'),

  // mid
  B(0, 0, 6, 7, 3, 'concrete'),
  // spawn gates: block spawn-to-spawn sightlines
  B(-27, 0, 1, 10, 3.5, 'concrete'), B(27, 0, 1, 10, 3.5, 'concrete'),
  B(-10, 3, 1.6, 1.6, 0.8, 'crate'), B(-10, 3, 1, 1, 0.8, 'crate', 0.8),
  B(10, -3, 1.6, 1.6, 0.8, 'crate'), B(10, -3, 1, 1, 0.8, 'crate', 0.8),
  B(-18, -5, 3, 1.2, 1.2, 'concrete'), B(18, 5, 3, 1.2, 1.2, 'concrete'),
  B(0, 7.5, 1.4, 1.4, 1.4, 'crate'), B(0, -7.5, 1.4, 1.4, 1.4, 'crate'),

  // north lane
  B(-14, 22, 6, 6, 4, 'container'),
  B(-22, 14, 1.5, 1.5, 1.5, 'crate'),
  B(-4, 16, 2, 2, 0.8, 'crate'), B(-3.4, 16.4, 1.2, 1.2, 1.2, 'crate', 0.8),
  B(6, 25, 10, 2.6, 2.8, 'containerB'),
  B(13, 16, 3, 7, 4, 'container'),
  B(22, 22, 1.5, 1.5, 1.5, 'crate'), B(22, 20.5, 1.5, 1.5, 0.8, 'crate'),

  // south lane
  B(-20, -20, 4, 9, 4, 'containerB'),
  B(-8, -14, 1.5, 1.5, 1.5, 'crate'), B(-6.5, -14, 1.5, 1.5, 0.8, 'crate'),
  B(-2, -24, 2.6, 8, 2.8, 'container'),
  B(10, -18, 2, 2, 0.8, 'crate'), B(10.5, -18.4, 1.2, 1.2, 1.2, 'crate', 0.8),
  B(18, -24, 8, 3, 3, 'containerB'),
  B(24, -14, 1.5, 1.5, 1.5, 'crate'),

  // attacker spawn cover
  B(-34, 6, 2, 2, 1.2, 'crate'), B(-34, -6, 2, 2, 1.2, 'crate'),
  B(-30, 18, 4, 1, 1.2, 'concrete'), B(-30, -18, 4, 1, 1.2, 'concrete'),

  // defender side: low walls and stacks they hold behind
  B(32, 0, 1, 8, 1.2, 'concrete'),
  B(30, 16, 1, 6, 1.2, 'concrete'), B(30, -16, 1, 6, 1.2, 'concrete'),
  B(38, 10, 2, 2, 2, 'crate'), B(38, -10, 2, 2, 2, 'crate'),
  B(28, 26, 2.6, 6, 2.8, 'container'), B(28, -26, 2.6, 6, 2.8, 'container'),
];

export const SPAWNS = {
  attack: [[-40, 0], [-40, 3], [-40, -3], [-38, 6.5], [-38, -6.5], [-42, 2], [-42, -2]] as [number, number][],
  defend: [[40, 0], [40, 3], [40, -3], [41, 6], [41, -6], [42, 2], [42, -2]] as [number, number][],
};

/** Lane routes for attackers (west to east). Points are XZ. */
export const LANES: [number, number][][] = [
  [[-30, 20], [-6, 18], [18, 22], [34, 20], [38, 6]], // north
  [[-24, 6], [-12, -2], [0, 5.1], [12, 2], [24, 6], [38, 0]], // mid
  [[-30, -20], [-10, -22], [8, -20], [22, -18], [34, -20], [38, -6]], // south
];

/** Spots defenders hold, each with the direction (XZ) they watch. */
export const HOLDS: { p: [number, number]; look: [number, number] }[] = [
  { p: [34, 3], look: [-1, 0] }, { p: [34, -3], look: [-1, 0] },
  { p: [32, 18], look: [-1, 0] }, { p: [36, 22], look: [-1, -0.2] },
  { p: [32, -18], look: [-1, 0] }, { p: [36, -22], look: [-1, 0.2] },
  { p: [24, 6], look: [-1, 0] }, { p: [24, -6], look: [-1, 0] },
  { p: [20, 14], look: [-1, 0] }, { p: [20, -14], look: [-1, 0] },
];

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, s: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function noise(g: CanvasRenderingContext2D, s: number, base: string, amount: number, n = 2500) {
  g.fillStyle = base;
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},${Math.random() * amount})`;
    const r = Math.random() * 3 + 1;
    g.fillRect(Math.random() * s, Math.random() * s, r, r);
  }
}

function makeTextures() {
  const floor = canvasTex(256, (g, s) => {
    noise(g, s, '#8b8579', 0.12);
    g.strokeStyle = 'rgba(40,35,30,0.35)';
    g.lineWidth = 2;
    g.strokeRect(1, 1, s - 2, s - 2);
    g.beginPath(); g.moveTo(s / 2, 0); g.lineTo(s / 2, s); g.moveTo(0, s / 2); g.lineTo(s, s / 2); g.stroke();
  });
  const wall = canvasTex(256, (g, s) => {
    noise(g, s, '#b9a58a', 0.1);
    g.strokeStyle = 'rgba(70,55,40,0.45)';
    g.lineWidth = 3;
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const y = (r * s) / rows;
      g.beginPath(); g.moveTo(0, y); g.lineTo(s, y); g.stroke();
      const off = r % 2 ? s / 4 : 0;
      for (let x = off; x < s; x += s / 2) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + s / rows); g.stroke(); }
    }
  });
  const concrete = canvasTex(256, (g, s) => {
    noise(g, s, '#9a9a96', 0.16, 4000);
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.fillRect(0, s * 0.9, s, s * 0.1);
  });
  const crate = canvasTex(128, (g, s) => {
    noise(g, s, '#a4743f', 0.12, 800);
    g.strokeStyle = '#5a3a1a';
    g.lineWidth = 8;
    g.strokeRect(4, 4, s - 8, s - 8);
    g.beginPath(); g.moveTo(4, 4); g.lineTo(s - 4, s - 4); g.stroke();
    g.lineWidth = 2;
    for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, (i * s) / 4); g.lineTo(s, (i * s) / 4); g.stroke(); }
  });
  const ribbed = (base: string) => canvasTex(128, (g, s) => {
    noise(g, s, base, 0.1, 600);
    for (let x = 0; x < s; x += 16) {
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, 4, s);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + 4, 0, 3, s);
    }
  });
  return { floor, wall, concrete, crate, container: ribbed('#2f6f8f'), containerB: ribbed('#a8452f') };
}

/** BoxGeometry with UVs scaled to world size so textures tile at a constant density. */
function tiledBox(w: number, h: number, d: number, texScale: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  // face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, uv.getX(i) * dims[f][0] / texScale, uv.getY(i) * dims[f][1] / texScale);
    }
  }
  return g;
}

export interface BuiltMap {
  group: THREE.Group;
  world: World;
  nav: NavGrid;
}

export function buildMap(shadows: boolean): BuiltMap {
  const tex = makeTextures();
  const world = new World();
  const group = new THREE.Group();

  const mats: Record<Mat | 'floor', THREE.Material> = {
    floor: new THREE.MeshLambertMaterial({ map: tex.floor }),
    wall: new THREE.MeshLambertMaterial({ map: tex.wall }),
    concrete: new THREE.MeshLambertMaterial({ map: tex.concrete }),
    crate: new THREE.MeshLambertMaterial({ map: tex.crate }),
    container: new THREE.MeshLambertMaterial({ map: tex.container }),
    containerB: new THREE.MeshLambertMaterial({ map: tex.containerB }),
    trim: new THREE.MeshLambertMaterial({ color: 0x555555 }),
  };
  const scale: Record<Mat, number> = { wall: 4, concrete: 3, crate: 1.2, container: 3, containerB: 3, trim: 2 };

  // floor
  const fw = MAP.maxX - MAP.minX, fd = MAP.maxZ - MAP.minZ;
  const floorGeo = new THREE.PlaneGeometry(fw, fd);
  floorGeo.rotateX(-Math.PI / 2);
  const fuv = floorGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * fw / 4, fuv.getY(i) * fd / 4);
  const floor = new THREE.Mesh(floorGeo, mats.floor);
  floor.receiveShadow = shadows;
  group.add(floor);
  world.add(new THREE.Vector3(MAP.minX - 5, -2, MAP.minZ - 5), new THREE.Vector3(MAP.maxX + 5, 0, MAP.maxZ + 5));

  // merge all boxes per material: few draw calls keeps laptops happy
  const byMat = new Map<Mat, THREE.BufferGeometry[]>();
  for (const b of DEFS) {
    const y0 = b.y ?? 0;
    const geo = tiledBox(b.w, b.h, b.d, scale[b.m]);
    geo.translate(b.x, y0 + b.h / 2, b.z);
    if (!byMat.has(b.m)) byMat.set(b.m, []);
    byMat.get(b.m)!.push(geo);
    world.add(new THREE.Vector3(b.x - b.w / 2, y0, b.z - b.d / 2), new THREE.Vector3(b.x + b.w / 2, y0 + b.h, b.z + b.d / 2));
  }
  for (const [m, geos] of byMat) {
    const mesh = new THREE.Mesh(mergeGeometries(geos), mats[m]);
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
    group.add(mesh);
    geos.forEach((g) => g.dispose());
  }

  // painted spawn zones
  const zone = (x: number, color: number) => {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(6, 14), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false }));
    p.rotation.x = -Math.PI / 2;
    p.position.set(x, 0.02, 0);
    group.add(p);
  };
  zone(-40, 0x3d8bff);
  zone(40, 0xff8a3d);

  return { group, world, nav: new NavGrid(world) };
}

/** 1m navigation grid with A* and line-of-sight path smoothing. */
export class NavGrid {
  readonly cell = 1;
  readonly w: number;
  readonly h: number;
  blocked: Uint8Array;

  constructor(world: World) {
    this.w = Math.round((MAP.maxX - MAP.minX) / this.cell);
    this.h = Math.round((MAP.maxZ - MAP.minZ) / this.cell);
    this.blocked = new Uint8Array(this.w * this.h);
    const pad = 0.5;
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const x = MAP.minX + (i + 0.5) * this.cell;
        const z = MAP.minZ + (j + 0.5) * this.cell;
        for (const b of world.boxes) {
          if (b.max.y <= 0.5 || b.min.y > 1.8) continue; // floor, or overhead
          if (x > b.min.x - pad && x < b.max.x + pad && z > b.min.z - pad && z < b.max.z + pad) {
            this.blocked[j * this.w + i] = 1;
            break;
          }
        }
      }
    }
  }

  toCell(x: number, z: number): [number, number] {
    return [
      Math.max(0, Math.min(this.w - 1, Math.floor((x - MAP.minX) / this.cell))),
      Math.max(0, Math.min(this.h - 1, Math.floor((z - MAP.minZ) / this.cell))),
    ];
  }

  center(i: number, j: number): THREE.Vector3 {
    return new THREE.Vector3(MAP.minX + (i + 0.5) * this.cell, 0, MAP.minZ + (j + 0.5) * this.cell);
  }

  free(i: number, j: number) {
    return i >= 0 && j >= 0 && i < this.w && j < this.h && !this.blocked[j * this.w + i];
  }

  nearestFree(i: number, j: number): [number, number] {
    if (this.free(i, j)) return [i, j];
    for (let r = 1; r < 6; r++)
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++)
          if (this.free(i + di, j + dj)) return [i + di, j + dj];
    return [i, j];
  }

  /** Walkable straight line between two cells (grid supercover sample). */
  walkLine(a: THREE.Vector3, b: THREE.Vector3): boolean {
    const dx = b.x - a.x, dz = b.z - a.z;
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.35);
    for (let s = 1; s < steps; s++) {
      const [i, j] = this.toCell(a.x + (dx * s) / steps, a.z + (dz * s) / steps);
      if (!this.free(i, j)) return false;
    }
    return true;
  }

  findPath(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    const [si, sj] = this.nearestFree(...this.toCell(from.x, from.z));
    const [ti, tj] = this.nearestFree(...this.toCell(to.x, to.z));
    const W = this.w, N = W * this.h;
    const start = sj * W + si, goal = tj * W + ti;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = new MinHeap();
    const hf = (n: number) => {
      const dx = Math.abs((n % W) - ti), dz = Math.abs(Math.floor(n / W) - tj);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    g[start] = 0;
    heap.push(start, hf(start));
    let found = false;
    while (heap.size) {
      const cur = heap.pop();
      if (cur === goal) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const ci = cur % W, cj = (cur - ci) / W;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (!this.free(ni, nj)) continue;
          if (di && dj && (!this.free(ci + di, cj) || !this.free(ci, cj + dj))) continue; // no corner cutting
          const n = nj * W + ni;
          const ng = g[cur] + (di && dj ? 1.414 : 1);
          if (ng < g[n]) { g[n] = ng; came[n] = cur; heap.push(n, ng + hf(n)); }
        }
      }
    }
    if (!found) return [to.clone()];
    const raw: THREE.Vector3[] = [];
    for (let n = goal; n !== -1; n = came[n]) raw.push(this.center(n % W, Math.floor(n / W)));
    raw.reverse();
    raw[raw.length - 1] = new THREE.Vector3(to.x, 0, to.z);
    // string pulling
    const out: THREE.Vector3[] = [];
    let anchor = new THREE.Vector3(from.x, 0, from.z);
    let k = 0;
    while (k < raw.length) {
      let far = k;
      for (let m = raw.length - 1; m > k; m--) {
        if (this.walkLine(anchor, raw[m])) { far = m; break; }
      }
      out.push(raw[far]);
      anchor = raw[far];
      k = far + 1;
    }
    return out;
  }
}

class MinHeap {
  private ids: number[] = [];
  private pri: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, p: number) {
    const ids = this.ids, pri = this.pri;
    let i = ids.length;
    ids.push(id); pri.push(p);
    while (i > 0) {
      const par = (i - 1) >> 1;
      if (pri[par] <= p) break;
      ids[i] = ids[par]; pri[i] = pri[par];
      i = par;
    }
    ids[i] = id; pri[i] = p;
  }
  pop(): number {
    const ids = this.ids, pri = this.pri;
    const top = ids[0];
    const lid = ids.pop()!, lp = pri.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && pri[c + 1] < pri[c]) c++;
        if (pri[c] >= lp) break;
        ids[i] = ids[c]; pri[i] = pri[c];
        i = c;
      }
      ids[i] = lid; pri[i] = lp;
    }
    return top;
  }
}
