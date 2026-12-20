import * as THREE from 'three';
import { B, type Kit, type MapDef, type XZ } from './types';
import { archGeometry, doorways, grid, gridBlocks } from './grid';

/**
 * "Sunhold": an original sun-baked hill town, laid out on classic three-lane principles.
 *
 *  - Long: attackers leave spawn north, pass the long doors and cross a long open street
 *    straight into site A (the courtyard). The long sightline rewards a good AWP.
 *  - Mid: a wide street from spawn to spawn, split by the mid doors. Two connectors leave it:
 *    the short passage north to A and the B doors south to B, so whoever holds mid can rotate fast.
 *  - Tunnels: a roofed passage from spawn to the B yard, then one arch into site B (the granary).
 *  - Defenders reach either site in about 5 s, attackers in 15 to 18 s.
 */
const G = grid([
  '##########################',
  '#########.........AAAAAAA#',
  '###.....d.........AAAAAAA#',
  '###..####.....####AAAAAAA#',
  '###..##########...AAAAAAA#',
  '###..##########.##AAAAAAA#',
  '###..##########.######..##',
  '#TT..######.........#..###',
  '#TTT......#.............C#',
  '#TTT......d.........CCCCC#',
  '#TTT......#.........#CCCC#',
  '#TT.#############d###CCCC#',
  '###.###########BBBBBBB..##',
  '###.#######...dBBBBBBB.###',
  '###.rrrrrrr...#BBBBBBB.###',
  '###########...#BBBBBBB####',
  '##########################',
]);
const MAP = G.bounds;
const at = G.at;
const TEX_SAND = 4;
/** A point offset from a cell centre (units). */
const P = (c: number, r: number, dx = 0, dz = 0): XZ => { const [x, z] = at(c, r); return [x + dx, z + dz]; };
const [ax, az] = G.centre('A');
const [bx, bz] = G.centre('B');

const crate = (c: number, r: number, dx: number, dz: number, s: number, h = s, y = 0) => { const [x, z] = P(c, r, dx, dz); return B(x, z, s, s, h, 'wood', y); };
const low = (c: number, r: number, dx: number, dz: number, w: number, d: number, h: number) => { const [x, z] = P(c, r, dx, dz); return B(x, z, w, d, h, 'concrete'); };

export const SUNHOLD: MapDef = {
  id: 'sunhold',
  name: 'Sunhold',
  blurb: 'A sun-baked hill town. A long open street to A, tunnels to B, and a mid that links both.',
  accent: '#e2b567',
  ambience: { bell: [-30, 22, 52] },
  bounds: MAP,
  houseMats: ['sand', 'cream', 'red', 'sand', 'cream'],
  defs: [
    ...gridBlocks(G, { heights: [7.5, 9, 6.5, 8, 10, 7, 8.5] }),

    // ---- long: a car halfway, crates at the corner into A
    crate(12, 2, 1.0, -1.2, 1.4), crate(16, 2, 1.2, -1.4, 1.6), crate(16, 2, 1.4, -1.2, 1, 0.8, 1.6),
    low(9, 3, 0, 0.6, 3, 1, 1.2),
    // ---- outside long: a low wall to peek over
    low(4, 4, 0, 0, 3.4, 1, 1.15),

    // ---- site A (the courtyard): a crate stack in the middle, a low wall on the long side, boxes by the CT ramp
    crate(20, 3, 0.5, 0, 2.2, 1.3), crate(20, 3, 0.8, 0.2, 1.3, 1.2, 1.3),
    crate(22, 2, 0, 0, 1.6, 1.6), crate(22, 2, 1.6, 0.2, 1.2, 1.2),
    low(19, 1, 1, -1.2, 1, 3.8, 1.2),
    crate(23, 5, 0.4, 0.4, 1.5, 1.5), crate(24, 4, 0, 0, 1.4, 2),
    low(21, 5, 0, -0.4, 4, 1, 1.1),

    // ---- mid: the box by the doors, a low wall, crates at the short and B-door corners
    crate(11, 9, 1.6, 0.6, 1.5, 1.5),
    low(14, 8, 0, 1.4, 1, 3, 1.2),
    crate(15, 7, 1.2, 1.4, 1.2, 1.2), crate(17, 10, -0.6, -0.8, 1.3, 1.3),
    crate(18, 8, 0, 1.2, 1.4, 1.4), crate(18, 8, 0, 1.2, 0.9, 0.7, 1.4),
    // a stack at the CT end of mid: no straight line from spawn to spawn
    crate(19, 9, 0.8, -0.2, 1.6, 2.6), crate(19, 9, 0.8, 1.5, 1.2, 1.3),

    // ---- B yard and the granary site: pillars, sacks and crates
    crate(12, 13, -0.6, 0.6, 1.4, 1.4), crate(13, 15, 0.6, -0.4, 1.6, 1.2),
    low(17, 13, 0, 0, 1.2, 1.2, 3.2), low(20, 13, 0, 0, 1.2, 1.2, 3.2),
    crate(18, 14, 0.4, -0.4, 2, 1.2), crate(18, 14, 0.6, -0.2, 1.2, 1.1, 1.2),
    crate(16, 15, 0, 0.4, 1.5, 1.5), crate(21, 15, -0.4, 0.4, 1.6, 1.6),
    crate(20, 12, 0.4, 0.6, 1.4, 1.4),

    // ---- spawns
    crate(2, 8, 0.5, 1, 1.4, 1.2), crate(2, 10, 0.5, -1, 1.4, 1.2),
    crate(22, 9, 0, 1.4, 1.4, 1.4),
  ],
  barrels: [
    [...P(3, 13, 1.2, 0), 0], [...P(3, 13, 1.3, 0.8), 1],
    [...P(9, 1, -1.2, 1.2), 2], [...P(11, 3, 1.2, -1.2), 0],
    [...P(13, 13, 1.4, 1.4), 1], [...P(23, 12, 0.5, 1.2), 0],
    [...P(19, 10, 1.4, -1.4), 2], [...P(5, 10, -1, -1.4), 1],
  ],
  spawns: {
    attack: [P(2, 9), P(2, 8), P(2, 10), P(3, 8), P(3, 10), P(1, 9), P(3, 9)],
    defend: [P(22, 9), P(23, 9), P(23, 10), P(22, 10), P(24, 9), P(24, 11), P(23, 11)],
  },
  sites: [
    { id: 'A', x: ax + 1, z: az, r: 7.5 },
    { id: 'B', x: bx, z: bz, r: 7 },
  ],
  roads: [[-16, 23, 20, 28.1, 1], [-8, -6, 24, 2, 3]],
  callouts: [
    ['Long', ...P(13, 1.5), 18.0],
    ['Long Doors', ...P(8, 2), 4.8],
    ['Outside Long', ...P(3.5, 4.5), 10.0],
    ['Top Mid', ...P(6.5, 8.5), 10.4],
    ['Mid Doors', ...P(10, 9), 4],
    ['Mid', ...P(14, 8.5), 14.0],
    ['Short', ...P(15, 5), 6.4],
    ['B Doors', ...P(17, 11), 4.8],
    ['Tunnels', ...P(7, 14), 14.4],
    ['Lower Tunnels', ...P(3, 12.5), 6.4],
    ['B Yard', ...P(12, 14), 7.2],
    ['Hold Ramp', ...P(22.5, 6.5), 5.2],
  ],
  lanes: [
    [P(2, 9), P(3.5, 7), P(3.5, 3), P(6, 2), P(8, 2), P(12, 2), P(16, 1.6), [ax, az]], // long
    [P(3, 9), P(9, 9), P(10, 9), P(13, 8.6), P(15, 7), P(15, 4.6), P(17.4, 4), [ax, az]], // mid to short
    [P(3, 9.4), P(9, 9.4), P(10, 9), P(14, 9.6), P(17, 10.4), P(17, 11), P(17, 12.4), [bx, bz]], // mid to B doors
    [P(2, 10), P(3, 11), P(3, 14), P(8, 14), P(11, 14), P(12.6, 13.4), P(14, 13), [bx, bz]], // tunnels
  ],
  holds: [
    { p: P(21, 1, 0, -0.6), look: [-1, 0] }, { p: P(23, 3), look: [-1, 0.15] },
    { p: P(21, 4, 0.6, -0.6), look: [-1, 0.1] }, { p: P(22, 6, 0, 0), look: [-0.5, 1] },
    { p: P(20, 14, 1, 0), look: [-1, 0] }, { p: P(19, 13, 0.6, -0.4), look: [-0.2, 1] },
    { p: P(21, 15, 0, 0.6), look: [-1, 0.25] }, { p: P(16, 14, 0, -0.4), look: [-1, 0.3] },
    { p: P(20, 8, 0, 0), look: [-1, 0] }, { p: P(19, 9.6), look: [-1, 0] },
  ],
  cables: [
    // across long
    [-12, 6.2, MAP.maxZ - 0.1, -11, 6.0, 18.1, 1.2, 0], [-2, 6.4, MAP.maxZ - 0.1, -1, 6.0, 18.1, 1.4, 1], [10, 6.2, MAP.maxZ - 0.1, 11, 6.2, 22.1, 0.9, 0],
    // over outside long and T mid
    [-39.9, 6.0, 20, -32.1, 6.2, 18, 1.1, 1], [-28, 6.2, 1.9, -27, 6.0, -9.9, 1.4, 0], [-20, 6.4, 1.9, -19, 6.2, -9.9, 1.2, 1],
    // over mid
    [-2, 6.4, 5.9, -1, 6.2, -9.9, 1.6, 0], [6, 6.6, 5.9, 7, 6.2, -9.9, 1.3, 1],
    // over the sites
    [30, 6.4, MAP.maxZ - 0.1, 31, 6.2, 10.1, 2.2, 1], [46, 6.2, MAP.maxZ - 0.1, 46.5, 6.0, 10.1, 2.0, 0],
    [14, 6.2, -10.1, 15, 6.0, MAP.minZ + 0.1, 1.6, 0], [30, 6.4, -10.1, 31, 6.2, MAP.minZ + 0.1, 1.8, 1],
    // bulbs along the tunnel
    [-39.9, 3.2, -24, -8.1, 3.2, -24, 0.12, 1],
    // over the B yard
    [-7.9, 5.4, -22, 3.9, 5.6, -21, 0.8, 0],
  ],
  props: {
    planters: [P(1, 7, -0.6, 0.6), P(1, 11, -0.6, -0.6), P(24, 8, 0.6, 0.6), P(3, 2, -0.6, 0.6), P(11, 15, -0.6, -0.6), P(18, 7, 0, 0.6), P(24, 1, 0.8, 0.6)],
    trees: [P(2, 7, 0.4, 0.4), P(23, 11, 0.6, -0.4)],
    lamps: [[-12, 1], [2, 1], [16, 1], [34, 1], [-6, -1], [26, -1]],
    cars: [['car1', ...P(13, 1, 0, 0.35), Math.PI / 2], ['car2', ...P(6, 9, 0, -1.5), Math.PI / 2 + 0.08]],
    palms: [[-30, 40, 3.4], [-4, 41, 3.0], [24, 40, 3.6], [-16, -41, 3.2], [12, -40, 3.5], [36, -41, 3.0], [58, 12, 3.4], [-58, -8, 3.3]],
  },
  skyline: { tower: [-30, 48] },
  decor: (k: Kit) => {
    // vaulted arches under every doorway
    for (const d of doorways(G)) k.push('sand', archGeometry(THREE, d.x, d.z, d.alongX, TEX_SAND));
    // balcony on a long-street house
    const f = k.facades.find((q) => q.axis === 'z' && q.out < 0 && q.floors >= 2 && q.a1 - q.a0 > 8 && q.face > 15);
    if (f) {
      const zf = f.face;
      const x0 = (f.a0 + f.a1) / 2 - 2;
      k.box('sandDark', x0, 3.4, zf - 1.1, 4, 0.15, 1.1);
      for (let x = x0 + 0.1; x <= x0 + 3.9; x += 0.25) k.box('iron', x, 3.55, zf - 1.03, 0.03, 1.0, 0.03);
      k.box('iron', x0, 4.53, zf - 1.04, 4, 0.05, 0.06);
    }
    // scaffolding on the north row above long
    const zf = MAP.maxZ, xs = -12, xe = -2, curb = 0.22;
    for (let x = xs; x <= xe; x += 2) {
      k.cyl('metal', x, curb, zf - 1.4, 0.04, 8.2, 10);
      k.cyl('metal', x, curb, zf - 0.25, 0.04, 8.2, 10);
    }
    for (const y of [2.6, 5.2, 7.9]) {
      k.cyl('metal', (xs + xe) / 2, y, zf - 1.4, 0.035, xe - xs + 0.2, 8, 'x');
      k.cyl('metal', (xs + xe) / 2, y, zf - 0.25, 0.035, xe - xs + 0.2, 8, 'x');
      k.box('crate', xs - 0.05, y - 0.08, zf - 1.45, xe - xs + 0.1, 0.05, 1.25);
    }
    for (let x = xs; x < xe; x += 4) {
      const g = new THREE.CylinderGeometry(0.03, 0.03, 3.4, 8);
      g.rotateZ(0.65); g.translate(x + 1, 3.9, zf - 1.4);
      k.push('metal', g);
    }
    k.block(xs - 0.1, 0, zf - 1.5, xe + 0.1, 8.5, zf);
    // a stone well in the courtyard (A)
    const [wx, wz] = P(21, 2, 0.4, -1.4);
    k.cyl('sandDark', wx, 0, wz, 0.95, 0.85, 20);
    k.cyl('sand', wx, 0.85, wz, 1.0, 0.12, 20);
    k.box('beam', wx - 0.95, 0.9, wz - 0.06, 0.12, 1.7, 0.12); k.box('beam', wx + 0.83, 0.9, wz - 0.06, 0.12, 1.7, 0.12);
    k.box('beam', wx - 1.0, 2.55, wz - 0.06, 2.0, 0.12, 0.12);
    k.block(wx - 0.95, 0, wz - 0.95, wx + 0.95, 0.97, wz + 0.95);
  },
};
