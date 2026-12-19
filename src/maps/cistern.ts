import * as THREE from 'three';
import { B, type Kit, type MapDef, type XZ } from './types';
import { archGeometry, doorways, grid, gridBlocks } from './grid';

/**
 * "Cistern": an original small hill-town corner for Wingman (2 vs 2, one site).
 *  - Upper: up the stairs street from spawn and along the north lane into the site from the west.
 *  - Mid: through the well door into the small square, then north into the site's south side.
 *  - Lower: the roofed cistern passage, coming up beside the defenders' spawn for a flank.
 *  - Attackers reach the site in about 9 s, defenders in about 2 s.
 */
const G = grid([
  '##################',
  '###........AAAAA##',
  '###.######.AAAAA##',
  '###.######.AAAAA##',
  '#TT.######..AAA..#',
  '#TTT..d.....#...C#',
  '#TTT.####.#.#..CC#',
  '#TT..####.#....CC#',
  '###.rrrrr...######',
  '##################',
]);
const MAP = G.bounds;
const P = (c: number, r: number, dx = 0, dz = 0): XZ => { const [x, z] = G.at(c, r); return [x + dx, z + dz]; };
const [ax, az] = G.centre('A');
const crate = (c: number, r: number, dx: number, dz: number, s: number, h = s, y = 0) => { const [x, z] = P(c, r, dx, dz); return B(x, z, s, s, h, 'wood', y); };
const low = (c: number, r: number, dx: number, dz: number, w: number, d: number, h: number) => { const [x, z] = P(c, r, dx, dz); return B(x, z, w, d, h, 'concrete'); };

export const CISTERN: MapDef = {
  id: 'cistern',
  name: 'Cistern',
  blurb: 'Wingman map. A small hill-town corner with one site, a stair street, a square and a cistern tunnel.',
  accent: '#7fc4c9',
  wingman: true,
  ambience: { fountain: P(8, 5) },
  bounds: MAP,
  houseMats: ['cream', 'sand', 'cream', 'red'],
  defs: [
    ...gridBlocks(G, { heights: [7, 8.5, 6.5, 8, 7.5, 9] }),
    // ---- upper lane: a cart and crates to hop between
    crate(6, 1, 0, -0.8, 1.4), crate(8, 1, 0.4, 0.8, 1.2),
    low(3, 3, 0.6, 0, 1, 2.4, 1.1),
    // ---- the site: stacked crates in the middle, a low wall on the west edge, boxes by the CT ramp
    crate(13, 2, 0, 0, 2.2, 1.3), crate(13, 2, 0.3, 0.2, 1.3, 1.2, 1.3),
    crate(15, 1, 0, 0.4, 1.6, 1.6), low(11, 2, -1.2, 0, 1, 3.2, 1.15),
    crate(12, 4, -0.6, 0.6, 1.4, 1.4), crate(15, 4, 0.6, -0.6, 1.3, 1.3),
    // ---- the square: a well and a crate by the door
    crate(7, 5, 0.6, -1.2, 1.2, 1.2),
    // ---- lower: crates where the tunnel comes up
    crate(10, 8, 0.4, 0.4, 1.4, 1.4), crate(13, 7, 0, 0.6, 1.2, 1.2),
    // ---- spawns
    crate(2, 5, 0.5, 0, 1.4, 1.2), crate(16, 7, 0, 0.8, 1.4, 1.4),
  ],
  barrels: [
    [...P(3, 1, 0.8, 0.6), 0], [...P(10, 1, 1.2, -1.2), 1],
    [...P(11, 7, 1.2, 1.2), 2], [...P(4, 7, -1.2, 1.2), 0],
  ],
  spawns: {
    attack: [P(2, 5), P(2, 6), P(3, 6), P(2, 4), P(3, 5), P(2, 7)],
    defend: [P(16, 6), P(15, 6), P(16, 7), P(15, 7), P(16, 5), P(15, 5)],
  },
  sites: [{ id: 'A', x: ax, z: az, r: 6.5 }],
  lanes: [
    [P(2, 5), P(3, 4), P(3, 2), P(3, 1), P(6, 1), P(9, 1), P(10.4, 1.6), [ax, az]], // upper
    [P(3, 5), P(5, 5), P(6, 5), P(8, 5), P(10.5, 5), P(10.6, 4), P(11.4, 3.6), [ax, az]], // mid
    [P(3, 7), P(3, 8), P(6, 8), P(9, 8), P(11, 7), P(13, 7), P(13.4, 5), P(14.6, 4), [ax, az]], // lower
  ],
  holds: [
    { p: P(14, 1, 0, 0), look: [-1, 0] }, { p: P(12, 3, 0, 0.4), look: [-0.4, 1] },
    { p: P(15, 3, 0.4, 0), look: [-1, 0.2] }, { p: P(16, 4, 0, 0), look: [-0.3, 1] },
    { p: P(14, 6, 0, 0), look: [-1, 0.4] }, { p: P(13, 1, 0.6, -0.6), look: [-1, -0.1] },
  ],
  cables: [
    [-20, 6.2, MAP.maxZ - 0.1, -19, 6.0, 9.9, 1.1, 1], [-4, 6.4, MAP.maxZ - 0.1, -3, 6.2, 9.9, 1.2, 0],
    [8, 6.2, MAP.maxZ - 0.1, 9, 6.0, 1.9, 1.6, 1], [-6, 6.0, 1.9, -5, 6.2, -6.1, 1.0, 0],
    [-24, 3.2, -14, -12.1, 3.2, -14, 0.12, 1],
  ],
  props: {
    planters: [P(1, 4, -0.6, 0.6), P(1, 7, -0.6, -0.6), P(16, 4, 0.6, 0.6), P(10, 3, 0.6, 0)],
    trees: [P(5, 7, 0, 0.6)],
    lamps: [[-12, 1], [4, 1]],
    cars: [],
    palms: [[-30, 30, 3.2], [4, 30, 3.4], [30, -24, 3.1], [-34, -22, 3.3]],
  },
  skyline: { tower: [-22, 34] },
  decor: (k: Kit) => {
    for (const d of doorways(G)) k.push('sand', archGeometry(THREE, d.x, d.z, d.alongX, 4));
    // the square's well
    const [wx, wz] = P(8.5, 5, 0, 0.2);
    k.cyl('sandDark', wx, 0, wz, 0.9, 0.85, 20);
    k.cyl('sand', wx, 0.85, wz, 0.96, 0.12, 20);
    k.box('beam', wx - 0.9, 0.9, wz - 0.06, 0.12, 1.6, 0.12); k.box('beam', wx + 0.78, 0.9, wz - 0.06, 0.12, 1.6, 0.12);
    k.box('beam', wx - 0.95, 2.45, wz - 0.06, 1.9, 0.12, 0.12);
    k.block(wx - 0.9, 0, wz - 0.9, wx + 0.9, 0.97, wz + 0.9);
  },
};
