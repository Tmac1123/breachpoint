import * as THREE from 'three';
import { B, type Kit, type MapDef, type XZ } from './types';
import { archGeometry, doorways, grid, gridBlocks } from './grid';

/**
 * "Cistern": an original small hill-town corner for Wingman (2 vs 2, one site).
 *  - Upper: up the stairs street from spawn, along the north lane and through the arch into the site from the west.
 *  - Mid: through the well door into the square, then north up the alley into the site's south-west corner.
 *    The square also has a door east to the defenders' yard.
 *  - Lower: the roofed cistern passage, coming up beside the defenders' spawn for a flank.
 *  - Attackers reach the site in about 8 s, defenders in about 3 s.
 */
const G = grid([
  '######################',
  '##.......d...AAAAAA###',
  '##..##.###...AAAAAA###',
  '##..##.####..AAAAAA###',
  '##..#######..AAAAAA.##',
  '#TTT###.....#######..#',
  '#TTT..d.....###...#..#',
  '#TTT###.......d...CCC#',
  '#TTT###.....######CCC#',
  '##..###########...CCC#',
  '##..rrrrrrrrrrr..#####',
  '######################',
]);
const MAP = G.bounds;
const P = (c: number, r: number, dx = 0, dz = 0): XZ => { const [x, z] = G.at(c, r); return [x + dx, z + dz]; };
const X = (c: number) => MAP.minX + (c - 1) * 4;
const Z = (r: number) => MAP.maxZ - (r - 1) * 4;
const [ax, az] = G.centre('A');
const crate = (c: number, r: number, dx: number, dz: number, s: number, h = s, y = 0) => { const [x, z] = P(c, r, dx, dz); return B(x, z, s, s, h, 'wood', y); };
const low = (c: number, r: number, dx: number, dz: number, w: number, d: number, h: number) => { const [x, z] = P(c, r, dx, dz); return B(x, z, w, d, h, 'concrete'); };

export const CISTERN: MapDef = {
  id: 'cistern',
  name: 'Cistern',
  blurb: 'Wingman map. A small hill-town corner with one site, a stair street, a square and a cistern tunnel.',
  accent: '#7fc4c9',
  wingman: true,
  ambience: { fountain: P(9, 6.5) },
  bounds: MAP,
  houseMats: ['cream', 'sand', 'cream', 'red'],
  defs: [
    ...gridBlocks(G, { heights: [7, 8.5, 6.5, 8, 7.5, 9, 6, 9.5] }),
    // ---- upper lane: a cart and crates to hop between, the balcony nook
    crate(5, 1, 0, -0.8, 1.4), crate(8, 1, 0.4, 0.8, 1.2),
    low(3, 3, 0.6, 0, 1, 2.4, 1.1), crate(6, 3, 0, 0.4, 1.2, 1.2),
    crate(11, 2, 0.6, 0.6, 1.3, 1.3),
    // ---- the site: stacked crates in the middle, a low wall on the west edge, boxes by the CT ramp
    crate(15, 2, 0.6, 0, 2.2, 1.3), crate(15, 2, 0.9, 0.2, 1.3, 1.2, 1.3),
    crate(17, 1, 0, 0.4, 1.6, 1.6), low(13, 2, -1.2, 0, 1, 3.2, 1.15),
    crate(14, 4, -0.6, -0.6, 1.4, 1.4), crate(18, 4, 0.6, -0.6, 1.3, 1.3),
    // ---- the square: a crate by the door, a cart by the alley
    crate(7, 5, 0.6, 1.2, 1.2, 1.2), crate(11, 6, 0.4, -0.2, 1.4, 1.2),
    // ---- the defenders' yard and where the tunnel comes up
    crate(16, 6, 0, 0.6, 1.4, 1.4), crate(15, 9, 0.4, 0.4, 1.3, 1.3),
    // ---- spawns
    crate(2, 5, 0.5, 0.6, 1.4, 1.2), crate(20, 8, 0, 0.8, 1.4, 1.4),

    // ---- spawn sightline breakers (tested: no spawn-to-spawn line in the first 6 s of a round)
    B(2, -5.5, 2.2, 5, 2.6, 'contBlue'),          // middle hall
    B(22, -6.2, 2.2, 3.6, 2.6, 'wood'),           // CT door corridor
    B(22, -17.5, 2.4, 5, 2.6, 'contRed'),         // end of the long tunnel
    B(11, 5.6, 2.2, 2.6, 2.6, 'wood'),            // A, facing the passage
  ],
  barrels: [
    [...P(3, 1, 0.8, 0.6), 0], [...P(12, 1, 1.2, 1.2), 1],
    [...P(11, 8, 1.2, -1.2), 2], [...P(3, 9, -1.2, 0), 0], [...P(17, 7, 1.2, -1.2), 1], [...P(20, 5, 0.8, 1.2), 2],
  ],
  spawns: {
    attack: [P(2, 6), P(2, 7), P(3, 6), P(1, 6.5), P(3, 7), P(2, 8)],
    defend: [P(19, 8), P(18, 8), P(19, 7), P(20, 8), P(19, 9), P(18, 9)],
  },
  sites: [{ id: 'A', x: ax, z: az, r: 6.5 }],
  callouts: [
    ['Stairs', ...P(2.5, 2.5), 7.0], ['Upper', ...P(6, 1), 10.0], ['Arch', ...P(9.5, 1.5), 5.0],
    ['Well Door', ...P(5.5, 6), 4.0], ['Square', ...P(9, 6.5), 9.0], ['Alley', ...P(11.5, 3.5), 5.0],
    ['Yard', ...P(16, 6.5), 6.0], ['Cistern', ...P(9, 10), 18.0], ['Tunnel Exit', ...P(16, 9.5), 5.0],
    ['CT Ramp', ...P(19.5, 5), 5.0], ['Site', ...P(15.5, 2.5), 9.0],
    ['T Spawn', ...P(2, 6.5), 7.0], ['CT Spawn', ...P(19, 8), 6.0],
  ],
  lanes: [
    [P(2, 5), P(2.5, 4), P(2.5, 2), P(3, 1), P(6, 1), P(9, 1), P(11, 1.6), [ax, az]], // upper
    [P(3, 6), P(5, 6), P(6, 6), P(8, 6), P(10.5, 5), P(11.5, 4), P(12.4, 3.6), [ax, az]], // mid
    [P(2.5, 8), P(2.5, 10), P(6, 10), P(10, 10), P(14, 10), P(15.5, 9.5), P(16, 7), P(17, 6.4), P(19.5, 5.5), P(19, 4), [ax, az]], // lower
  ],
  holds: [
    { p: P(17, 1, 0, -0.4), look: [-1, 0] }, { p: P(14, 3, 0, 0.4), look: [-0.4, -1] },
    { p: P(17, 3, 0.4, 0), look: [-1, 0.2] }, { p: P(18, 4, 0, 0), look: [-0.3, -1] },
    { p: P(16, 6, 0, 0), look: [-1, 0] }, { p: P(15, 1, 0.6, -0.6), look: [-1, -0.1] },
  ],
  cables: [
    [X(4), 6.2, MAP.maxZ - 0.1, X(4) + 1, 6.0, Z(2) + 0.1, 1.1, 1], [X(8), 6.4, MAP.maxZ - 0.1, X(8) + 1, 6.2, Z(2) + 0.1, 1.2, 0],
    [X(14), 6.2, MAP.maxZ - 0.1, X(14) + 1, 6.0, Z(5) + 0.1, 1.6, 1], [X(8), 6.0, Z(5) + 0.1, X(8) + 1, 6.2, Z(9) + 0.1, 1.0, 0],
    [X(4) + 0.1, 3.2, Z(10) - 2, X(15) - 0.1, 3.2, Z(10) - 2, 0.12, 1],
  ],
  props: {
    planters: [P(1, 5, -0.6, 0.6), P(1, 8, -0.6, -0.6), P(20, 7, 0.6, 0.6), P(12, 3, 0.6, 0)],
    trees: [P(7, 8, 0, -0.6), P(20, 6, 0.4, 0.4)],
    lamps: [[X(5), 1], [X(11), 1]],
    cars: [],
    palms: [[X(2), MAP.maxZ + 6, 3.2], [X(12), MAP.maxZ + 7, 3.4], [MAP.maxX + 7, -10, 3.1], [MAP.minX - 8, -10, 3.3]],
  },
  skyline: { tower: [X(3), MAP.maxZ + 10] },
  decor: (k: Kit) => {
    for (const d of doorways(G)) k.push('sand', archGeometry(THREE, d.x, d.z, d.alongX, 4));
    // the square's well
    const [wx, wz] = P(9, 6.5, 0, 0);
    k.cyl('sandDark', wx, 0, wz, 0.9, 0.85, 20);
    k.cyl('sand', wx, 0.85, wz, 0.96, 0.12, 20);
    k.box('beam', wx - 0.9, 0.9, wz - 0.06, 0.12, 1.6, 0.12); k.box('beam', wx + 0.78, 0.9, wz - 0.06, 0.12, 1.6, 0.12);
    k.box('beam', wx - 0.95, 2.45, wz - 0.06, 1.9, 0.12, 0.12);
    k.block(wx - 0.9, 0, wz - 0.9, wx + 0.9, 0.97, wz + 0.9);
  },
};
