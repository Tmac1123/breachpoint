import { B, type BoxDef, type XZ } from './types';

/**
 * Maps are drawn as a grid of characters, one per CELL x CELL square, north at the top.
 * The outer ring of the grid is the row of houses around the map (built from 'outer' blocks),
 * so the playable area is the inner cells.
 *
 *   #  house block (merged into the largest rectangles, each dressed as a building)
 *   .  street        T / C  attacker / defender spawn    A / B  bomb site (all open ground)
 *   r  roofed passage (a tunnel: walkable, with a low roof)
 *   d  doorway: open, with a lintel overhead so it reads as a door in a wall
 *   ~  open water edge (harbour quay)
 */
export const CELL = 4;

export interface Grid {
  rows: string[];
  /** World x of the west edge of the first inner column, and z of the north edge of the first inner row. */
  x0: number;
  z0: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Centre of an inner cell, by column and row as written in the grid. */
  at(c: number, r: number): XZ;
  /** Centre of all cells with this character. */
  centre(ch: string): XZ;
  cells(ch: string): XZ[];
}

export function grid(rows: string[]): Grid {
  const W = rows[0].length, H = rows.length;
  for (const r of rows) if (r.length !== W) throw new Error(`grid row "${r}" is ${r.length} wide, expected ${W}`);
  const iw = (W - 2) * CELL, ih = (H - 2) * CELL;
  const x0 = -iw / 2, z0 = ih / 2;
  const at = (c: number, r: number): XZ => [x0 + (c - 0.5) * CELL, z0 - (r - 0.5) * CELL];
  const cells = (ch: string) => {
    const out: XZ[] = [];
    for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) if (rows[r][c] === ch) out.push(at(c, r));
    return out;
  };
  const centre = (ch: string): XZ => {
    const cs = cells(ch);
    return [cs.reduce((s, p) => s + p[0], 0) / cs.length, cs.reduce((s, p) => s + p[1], 0) / cs.length];
  };
  return { rows, x0, z0, bounds: { minX: x0, maxX: -x0, minZ: -z0, maxZ: z0 }, at, cells, centre };
}

/** Merge runs of one character into rectangles (greedy: widest first, then as deep as possible). */
function rects(g: Grid, ch: string) {
  const { rows } = g;
  const W = rows[0].length, H = rows.length;
  const used = rows.map((r) => Array.from(r, () => false));
  const out: { c: number; r: number; w: number; h: number }[] = [];
  for (let r = 1; r < H - 1; r++) {
    for (let c = 1; c < W - 1; c++) {
      if (rows[r][c] !== ch || used[r][c]) continue;
      let w = 1;
      while (c + w < W - 1 && rows[r][c + w] === ch && !used[r][c + w]) w++;
      let h = 1;
      outer: while (r + h < H - 1) {
        for (let k = 0; k < w; k++) if (rows[r + h][c + k] !== ch || used[r + h][c + k]) break outer;
        h++;
      }
      for (let j = 0; j < h; j++) for (let k = 0; k < w; k++) used[r + j][c + k] = true;
      out.push({ c, r, w, h });
    }
  }
  return out;
}

/**
 * Blocks for everything the grid describes: the outer house rows, house blocks of varied
 * height, tunnel roofs and door lintels. `heights` picks a height per house block.
 */
export function gridBlocks(g: Grid, opts: { harbor?: boolean; heights?: number[] } = {}): BoxDef[] {
  const { minX, maxX, minZ, maxZ } = g.bounds;
  const W = maxX - minX, D = maxZ - minZ;
  const defs: BoxDef[] = [
    B(0, maxZ + 0.5, W + 2, 1, 7.5, 'outer'),
    B(maxX + 0.5, 0, 1, D, 7.5, 'outer'),
    B(minX - 0.5, 0, 1, D, 7.5, 'outer'),
    opts.harbor ? B(0, minZ - 0.5, W + 2, 1, 3, 'quay') : B(0, minZ - 0.5, W + 2, 1, 7.5, 'outer'),
  ];
  const hs = opts.heights ?? [7, 8.5, 6.5, 9, 7.5, 6, 8];
  rects(g, '#').forEach((q, i) => {
    const [cx, cz] = g.at(q.c + (q.w - 1) / 2, q.r + (q.h - 1) / 2);
    defs.push(B(cx, cz, q.w * CELL, q.h * CELL, hs[i % hs.length], 'house', 0, i));
  });
  // tunnel roofs: a slab at head height plus a parapet so the top reads as a terrace
  for (const q of rects(g, 'r')) {
    const [cx, cz] = g.at(q.c + (q.w - 1) / 2, q.r + (q.h - 1) / 2);
    defs.push(B(cx, cz, q.w * CELL, q.h * CELL, 0.6, 'concrete', 3.4));
  }
  // doorways: a lintel across the opening
  for (const q of rects(g, 'd')) {
    const [cx, cz] = g.at(q.c + (q.w - 1) / 2, q.r + (q.h - 1) / 2);
    defs.push(B(cx, cz, q.w * CELL, q.h * CELL, 1.8, 'concrete', 3.6));
  }
  return defs;
}

/** Each doorway cell, and whether you walk through it along x (else along z). */
export function doorways(g: Grid) {
  const out: { x: number; z: number; alongX: boolean }[] = [];
  g.rows.forEach((row, r) => {
    for (let c = 1; c < row.length - 1; c++) {
      if (row[c] !== 'd') continue;
      const [x, z] = g.at(c, r);
      out.push({ x, z, alongX: row[c - 1] !== '#' && row[c + 1] !== '#' });
    }
  });
  return out;
}

/** A vaulted arch under each doorway's lintel (visual only; the lintel is the collision). */
export function archGeometry(three: typeof import('three'), x: number, z: number, alongX: boolean, tex: number) {
  const s = new three.Shape();
  const hw = CELL / 2;
  s.moveTo(-hw, 1.0); s.lineTo(hw, 1.0); s.lineTo(hw, 0);
  s.absellipse(0, 0, hw, 0.85, 0, Math.PI, false);
  s.lineTo(-hw, 1.0);
  const g = new three.ExtrudeGeometry(s, { depth: CELL, bevelEnabled: false, curveSegments: 20 });
  const uv = g.attributes.uv as import('three').BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tex, uv.getY(i) / tex);
  g.translate(0, 2.6, -CELL / 2);
  if (alongX) g.rotateY(Math.PI / 2);
  g.translate(x, 0, z);
  return g;
}
