import * as THREE from 'three';
import { B, type Kit, type MapDef, type XZ } from './types';
import { archGeometry, doorways, grid, gridBlocks, terrain } from './grid';
import { rng } from '../townkit';

/**
 * "Millrace": an original brick mill town in green country, on two levels.
 *  - Site A is the village green, up at street level, with a bandstand in the middle of the lawn.
 *  - Site B is the timber wharf, a storey down beside the canal.
 *  - Long Walk: the tree-lined lane along the north, a long approach to the green.
 *  - High Street: the cobbled middle. Chapel Lane runs up from it to the green, the mill steps
 *    down from it to the canal, and an alley leads to a terrace that overlooks the wharf.
 *  - Canal: stairs down from the attackers' yard, then the towpath under the old mill, past its wheel.
 *  - Defenders drop to the wharf by either of two stairs. Attackers need about 12 s to a site, defenders 4 s.
 */
const G = grid([
  '##################################',
  '##.................AAAAAAAA#######',
  '##..###########....AAAAAAAA...####',
  '##..###########....AAAAAAAA...####',
  '##..#....d....##...AAAAAAAA##..###',
  '##..#.##.###..###.##########...###',
  '##TT..##.###..###.########......##',
  '#TTT..##...........####.....CCCC##',
  '#TTT............#..........CCCCC##',
  '#TTT.......##.....####......CCCC##',
  '##TT###.#####ss##.####..###..#####',
  '##..###.#####ss##.####..###..#####',
  '##ss###..####ll##.####ss###ss#####',
  '##ss####.####ll#.....#ss###ss#####',
  '##ll####.slllllllllBBBBBBBBll#####',
  '##lllllRRRRlllwwwwlBBBBBBBBll#####',
  '##wwwwwwwwwwwwwwwwwBBBBBBBBwww####',
  '##wwwwwwwwwwwwwwwwwBBBBBBBBwww####',
  '##################################',
]);
const DEPTH = 3.2, LO = -DEPTH;
const T = terrain(G, DEPTH, 'BR');
const MAP = G.bounds;
const P = (c: number, r: number, dx = 0, dz = 0): XZ => { const [x, z] = G.at(c, r); return [x + dx, z + dz]; };
const X = (c: number) => MAP.minX + (c - 1) * 4;
const Z = (r: number) => MAP.maxZ - (r - 1) * 4;
const [ax, az] = G.centre('A'), [bx, bz] = G.centre('B');
/** A crate on the ground, or `y` above it. */
const crate = (c: number, r: number, dx: number, dz: number, s: number, h = s, y = 0) => { const [x, z] = P(c, r, dx, dz); return B(x, z, s, s, h, 'wood', T.floorAt(x, z) + y); };
const low = (c: number, r: number, dx: number, dz: number, w: number, d: number, h: number) => { const [x, z] = P(c, r, dx, dz); return B(x, z, w, d, h, 'concrete', T.floorAt(x, z)); };
const [mx, mz] = P(8.5, 16); // the mill stands across the canal

// clipped hedges round the green: x, z, w, d
const HEDGES: [number, number, number, number][] = [
  [...P(19, 2, -1.2, -0.6), 1.1, 5], [...P(20.5, 4, 0, -1), 5.4, 1.1], [...P(25, 2, 1.2, 0.4), 1.1, 4.4], [...P(23.6, 1, 0, -0.6), 4.4, 1.1],
];
const LAWNS: [number, number, number, number][] = [
  [X(19) - 1, Z(5) + 0.6, X(21) + 1.6, MAP.maxZ - 2.6], [X(23) + 0.4, Z(5) + 0.6, X(27) - 0.4, MAP.maxZ - 2.6], // the green, either side of its path
  [X(2) + 0.2, Z(6), X(2) + 2.6, MAP.maxZ - 2.6], [X(5), Z(2) + 0.1, X(15), Z(2) + 1.2],                             // Long Walk's verges
  [X(6), Z(5) + 0.4, X(9), Z(4) - 0.2], [X(28), Z(4) + 0.3, X(31) - 0.3, Z(2) - 0.3],
];

export const MILLRACE: MapDef = {
  id: 'millrace',
  name: 'Millrace',
  blurb: 'A brick mill town on two levels: the village green up top, the wharf down on the canal.',
  accent: '#8fb56a',
  bounds: MAP,
  terrain: T,
  dust: 0.12,
  look: {
    zen: [0.12, 0.27, 0.52], hor: [0.62, 0.74, 0.84], cloud: 0.66,
    sun: [1, 0.93, 0.82], sunI: 3.7, hemiSky: [0.74, 0.85, 1.0], hemiGround: [0.46, 0.5, 0.42], hemiI: 1.65, fog: [0.62, 0.71, 0.76],
  },
  ambience: { fountain: P(11.5, 16.5), bell: [X(16), 16, Z(3)] },
  houseMats: ['bricks', 'cream', 'bricks', 'ashlar', 'bricks', 'white'],
  tint: { floor: 0xd4d8d8, shutter: 0x9db8a6, sandDark: 0xd8dcd8, cream: 0xe6e6e0 },
  defs: [
    ...gridBlocks(G, { heights: [7, 6.5, 8, 7, 9, 6.5, 7.5, 6] }),
    B(mx, mz, 16, 12, 8.5, 'house', 0, 2),
    // ---- Long Walk
    crate(6, 1, 0, -1, 1.3, 1.3), crate(13, 1, 0, -0.9, 1.4, 1.4), crate(16, 3, -0.6, 0.6, 1.5, 1.5),
    // ---- the green: crates left by the bandstand
    crate(24, 3, 0.4, 0, 1.6, 1.6), crate(24, 3, 1.9, 0.2, 1.2, 1.2), crate(18, 4, 0, 0, 1.4, 1.4), crate(22, 1, -0.4, 0.2, 1.4, 1.4), crate(26, 4, 0, 0, 1.3, 1.3),
    // ---- Chapel Lane and the gardens
    crate(17, 6, 0.9, 0, 1.2, 1.2), crate(11, 4, 0, 0.9, 1.3, 1.3), low(7, 4, 0, -0.9, 2.6, 0.9, 1.1),
    // ---- High Street
    crate(7, 9, 0.4, 0.4, 1.4, 1.4), crate(10, 9, 0.8, -0.6, 1.5, 1.5), crate(14, 9, 1, 0.6, 1.3, 1.3), low(9, 7, 0, 0.9, 3, 0.9, 1.1), crate(18, 7, 0.9, 0.9, 1.3, 1.3),
    crate(23, 9, 0, 0.6, 1.4, 1.4), crate(24, 7, 0.6, 0.8, 1.4, 1.4),
    // ---- towpath and mill steps
    crate(3, 15, 0.6, 0.9, 1.3, 1.3), crate(11, 14, 0.4, 0.9, 1.3, 1.3), crate(13, 13, 1, 0.2, 1.3, 1.3), crate(17, 14, 0, 1.1, 1.4, 1.4), crate(18, 15, 1.1, -0.9, 1.2, 1.2),
    // ---- the wharf: cargo waiting to be loaded
    crate(22, 15, 0, 0, 2.1, 1.3), crate(22, 15, 0.3, 0.2, 1.2, 1.2, 1.3), crate(20, 14, 0.4, 0.8, 1.5, 1.5), crate(25, 16, 0.4, 0, 1.6, 1.6), crate(25, 16, -1.2, 0.2, 1.2, 1.2),
    crate(23, 17, 0, -0.9, 1.4, 1.4), low(20, 16, -0.6, 0.4, 1, 3.4, 1.15), crate(26, 14, 0.4, 0.6, 1.3, 1.3), crate(27, 15, 0.8, -1.2, 1.3, 1.3),
    // ---- spawn sightline breakers
    B(-6, 31, 2.2, 2.4, 2.6, 'contGreen'), B(3, 32.8, 2.2, 2.6, 2.6, 'contRed'),       // Long Walk
    B(26, 4.4, 2.2, 4.6, 2.6, 'contBlue'), B(-14.6, 8.4, 2.2, 3.4, 2.6, 'wood'),        // High Street, Market Court
    // ---- spawns
    crate(2, 6, -0.9, 0.6, 1.3, 1.3), crate(30, 7, 1, 1, 1.4, 1.4),
  ],
  barrels: [
    [...P(3, 9, 1, -1.2), 0], [...P(8, 11, 1.2, 0), 1], [...P(14, 14, 1.4, 1.2), 0], [...P(21, 17, 0.6, -1.2), 2], [...P(21, 17, 1.4, -1.2), 0],
    [...P(27, 14, 1.2, 1.4), 1], [...P(12, 9, -1.2, 0.4), 2], [...P(15, 2, 0.2, 1), 1], [...P(28, 5, 0.8, 0.6), 0], [...P(20, 13, 1.2, 1.2), 2],
  ],
  spawns: {
    attack: [P(2, 8), P(2, 7), P(2, 9), P(3, 7.5), P(3, 8.5), P(1, 7.5), P(1, 8.5), P(2, 10)],
    defend: [P(29, 8), P(30, 7.5), P(30, 8.5), P(29, 9), P(31, 8), P(29, 7), P(30, 9.4), P(31, 9)],
  },
  sites: [
    { id: 'A', x: ax, z: az, r: 8 },
    { id: 'B', x: bx, z: bz, r: 8 },
  ],
  callouts: [
    ['Orchard Gate', ...P(2.5, 3), 8.0], ['Long Walk', ...P(9, 1), 18.0], ['Chapel Corner', ...P(16.5, 2.5), 6.5], ['Chapel Lane', ...P(17, 5.5), 5.0],
    ['Gardens', ...P(9, 4), 14.0], ['High Street', ...P(11, 8), 16.0], ['Kiosk', ...P(16.5, 8), 5.0], ['Arch', ...P(20.5, 8), 5.0],
    ['Mill Steps', ...P(13.5, 11.5), 8.0], ['Terrace', ...P(18, 13), 8.0], ['Canal Stairs', ...P(2.5, 12.5), 7.0], ['Towpath', ...P(4, 15), 9.0],
    ['Under Mill', ...P(8.5, 15.5), 9.0], ['Mill Wheel', ...P(12.5, 15), 7.0], ['Moorings', ...P(16.5, 15), 8.0],
    ['Wharf', ...P(22.5, 15.5), 12.0], ['Wharf Stairs', ...P(22.5, 11.5), 7.0], ['Boat Stairs', ...P(27.5, 12), 9.0],
    ['Village Green', ...P(22, 2.5), 12.0], ['Rose Yard', ...P(29, 3.5), 8.0], ['Market Court', ...P(24.5, 7.5), 8.0],
    ['T Spawn', ...P(2, 8), 9.0], ['CT Spawn', ...P(30, 8), 9.0],
  ],
  lanes: [
    [P(2.4, 6), P(2.6, 4), P(3, 1.4), P(8, 1), P(13, 1.2), P(16.6, 1.6), P(18.6, 2), [ax, az]],                         // Long Walk to A
    [P(3.6, 7.5), P(8, 7.8), P(12, 7.4), P(16, 7), P(17, 6.4), P(17, 4.6), P(18.4, 3.6), [ax, az]],                      // High Street, Chapel Lane, A
    [P(3.6, 8.5), P(9, 8.6), P(13, 8.6), P(13.5, 10), P(13.5, 12.4), P(14, 14), P(17, 14.2), [bx, bz]],                  // mill steps to B
    [P(2.5, 10), P(2.5, 12), P(2.6, 14.2), P(6, 15), P(10.5, 15), P(13, 14.6), P(17, 14.6), [bx, bz]],                   // under the mill to B
  ],
  holds: [
    { p: P(24, 2, 0.6, 0.6), look: [-1, 0.1] }, { p: P(23, 4, 0.6, 0.2), look: [-1, 0.2] }, { p: P(26, 1, 0, -0.2), look: [-1, 0] }, { p: P(28, 3, 0, 0), look: [-1, 0.1] }, { p: P(20, 4, 0.4, 0.8), look: [-0.8, -0.3] },
    { p: P(24, 15, 0, 0), look: [-1, 0] }, { p: P(23, 16, 0.4, 0), look: [-1, 0.2] }, { p: P(27, 14, 0, 0), look: [-1, -0.1] }, { p: P(26, 17, 0, 0.4), look: [-1, 0.2] }, { p: P(21, 14, 0.6, 0.6), look: [-1, 0] },
    { p: P(23, 7, 0, -0.6), look: [-1, -0.1] }, { p: P(24, 9, 0, 0.6), look: [-1, 0.2] },
  ],
  cables: [
    [X(8), 6.0, Z(7) + 0.1, X(9), 6.2, Z(10) - 0.1, 1.2, 1], [X(13), 6.2, Z(7) + 0.1, X(13) + 1, 6.0, Z(10) - 0.1, 1.2, 1], [X(18), 6.0, Z(5), X(18) + 1, 5.6, MAP.maxZ - 0.1, 1.6, 1],
    [X(23) + 0.1, 6.0, Z(8), X(29), 6.2, Z(6), 1.4, 1], [X(3), 6.0, MAP.maxZ - 0.1, X(4) - 0.1, 5.8, Z(4), 0.8, 0], [X(24), 5.2, MAP.maxZ - 0.1, X(24) + 1, 5.4, Z(5) + 0.1, 1.8, 1],
  ],
  props: {
    planters: [P(1, 7, -0.6, 0.6), P(1, 9, -0.6, -0.9), P(31, 7, 0.8, 1), P(31, 9, 0.8, -1), P(16, 9, 1, 0.8), P(24, 9, 1, -1)],
    trees: [], lamps: [[X(9), 1], [X(14), 1], [X(20), 1], [X(25), 1]],
    cars: [['car2', ...P(26, 6, 0.4, 1.0), Math.PI / 2], ['car1', ...P(5, 7, 0.6, 0.4), 0]],
    palms: [],
    grove: [
      [...P(2, 5, -0.6, 0), 1.05], [...P(2, 3, -0.6, 0), 1.15], [...P(2, 1, -0.4, -1.4), 1], [...P(6, 1, 1.2, -1.5), 0.85], [...P(10, 1, 1, -1.5), 0.9], [...P(14, 1, 0, -1.5), 0.85],
      [...P(19, 3, 0.6, -0.6), 1.2], [...P(20, 1, 0.4, -0.9), 1.1], [...P(25, 4, 0.6, 0.4), 1.15], [...P(26, 2, 0.2, 0.2), 1.05], [...P(29, 2, 0.4, 0.4), 1.1], [...P(7, 4, 0, 0.8), 0.9],
      [...P(12, 4, 0.8, 0.8), 0.9], [...P(30, 6, 1, 1), 0.95], [...P(16, 13, 0.2, 0.9), 0.8], [...P(29, 16, 0, 0), 0.01],
      // beyond the houses
      [X(5), MAP.maxZ + 9.5, 1.9], [X(12), MAP.maxZ + 9.5, 2.1], [X(22), MAP.maxZ + 9.5, 2.0], [X(30), MAP.maxZ + 9.5, 1.8], [MAP.maxX + 9.5, 18, 2], [MAP.maxX + 9.5, -6, 1.9], [MAP.minX - 9.5, 14, 2], [MAP.minX - 9.5, -8, 2.1], [X(8), MAP.minZ - 9.5, 1.9], [X(20), MAP.minZ - 9.5, 2.1], [X(28), MAP.minZ - 9.5, 1.9],
    ].filter((g) => g[2] > 0.1) as [number, number, number][],
    bushes: [
      [...P(2, 4, -1.4, 0.4), 0.8], [...P(2, 2, -1.3, 0), 0.7], [...P(8, 1, 0, -1.7), 0.6], [...P(12, 1, 0.6, -1.7), 0.6], [...P(6, 4, -1.4, 1.4), 0.7], [...P(8, 4, 1, 1.5), 0.6], [...P(20, 4, -1.6, 1.4), 0.7],
      [...P(24, 1, 0.4, -1.8), 0.7], [...P(28, 2, 0, 1.4), 0.7], [...P(30, 2, 1.2, 1.2), 0.8], [...P(29, 4, 1.4, 0), 0.7], [...P(16, 13, -1.2, 1.4), 0.6], [...P(20, 13, 0.4, 1.4), 0.6], [...P(3, 6, 1.4, 1.4), 0.5],
    ],
    tufts: (() => {
      const R = rng(5150), out: [number, number, number][] = [];
      for (const [x0, z0, x1, z1] of LAWNS) for (let i = 0, n = Math.round((x1 - x0) * (z1 - z0) / 5); i < n; i++) {
        const x = x0 + 0.3 + R() * (x1 - x0 - 0.6), z = z0 + 0.3 + R() * (z1 - z0 - 0.6);
        if (HEDGES.every((h) => Math.abs(x - h[0]) > h[2] / 2 + 0.2 || Math.abs(z - h[1]) > h[3] / 2 + 0.2)) out.push([x, z, 0.16 + R() * 0.18]);
      }
      // weeds along the foot of the canal walls
      for (const b of T.banks) if (!b.wet) for (let a = b.a0 + 0.5; a < b.a1 - 0.3; a += 0.8 + R() * 2.4) out.push(b.axis === 'x' ? [b.at + b.out * 0.2, a, 0.2 + R() * 0.2] : [a, b.at + b.out * 0.2, 0.2 + R() * 0.2]);
      return out;
    })(),
  },
  skyline: { tower: [X(16), MAP.maxZ + 13] },
  decor: (k: Kit) => {
    for (const d of doorways(G)) k.push('ashlar', archGeometry(THREE, d.x, d.z, d.alongX, 2.4));
    // ---- lawns with a stone edge, a gravel path across the green
    for (const [x0, z0, x1, z1] of LAWNS) {
      k.ground('grass', { x0, z0, x1, z1 }, 0.03);
      k.box('ashlar', x0 - 0.12, 0, z0 - 0.12, x1 - x0 + 0.24, 0.045, 0.12); k.box('ashlar', x0 - 0.12, 0, z1, x1 - x0 + 0.24, 0.045, 0.12);
      k.box('ashlar', x0 - 0.12, 0, z0, 0.12, 0.045, z1 - z0); k.box('ashlar', x1, 0, z0, 0.12, 0.045, z1 - z0);
    }
    k.ground('gravel', { x0: X(21) + 1.72, z0: Z(5) + 0.1, x1: X(23) + 0.28, z1: MAP.maxZ - 1.9 }, 0.02);
    k.ground('gravel', { x0: X(6), z0: Z(5) + 0.2, x1: X(14), z1: Z(4) - 0.1 }, 0.012);
    // ---- hedges: solid to walk into, no use against bullets
    for (const [x, z, w, d] of HEDGES) {
      k.boxC('grass', x, 0.62, z, w, 1.24, d);
      const R = rng(Math.round(x * 9 + z)), long = w > d, L = long ? w : d;
      for (let i = 0; i < L * 7; i++) { // clipped, but not dead flat
        const a = (R() - 0.5) * L, b = (R() - 0.5) * (long ? d : w), g = new THREE.IcosahedronGeometry(0.16 + R() * 0.12, 0);
        g.scale(1.4, 0.55, 1.4).rotateY(R() * 6).translate(x + (long ? a : b), 1.2, z + (long ? b : a)); k.push('grass', g);
      }
      k.block(x - w / 2, 0, z - d / 2, x + w / 2, 1.3, z + d / 2, 3);
    }
    // ---- the bandstand
    const seg = 8, [gx, gz] = [ax, az];
    k.cyl('ashlar', gx, 0, gz, 2.9, 0.4, seg); k.cyl('sandDark', gx, 0.4, gz, 2.98, 0.06, seg);
    // paired columns at four corners, so the sides stay wide open
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = gx + sx * 1.9, z = gz + sz * 1.9;
      for (const o of [-0.13, 0.13]) { k.cyl('iron', x + o * sx, 0.46, z - o * sz, 0.065, 3.0, 8); k.cyl('iron', x + o * sx, 0.46, z - o * sz, 0.11, 0.28, 8); }
      k.block(x - 0.18, 0.46, z - 0.18, x + 0.18, 3.4, z + 0.18, 1);
    }
    const roof = new THREE.ConeGeometry(3.5, 1.5, seg, 1); roof.translate(gx, 4.2, gz); k.push('slate', roof);
    k.cyl('sandDark', gx, 3.36, gz, 3.4, 0.14, seg); k.cyl('iron', gx, 4.9, gz, 0.05, 0.8, 6);
    k.block(gx - 2.55, 0, gz - 2.55, gx + 2.55, 0.46, gz + 2.55);
    k.block(gx - 2.3, 3.4, gz - 2.3, gx + 2.3, 4.6, gz + 2.3);
    // ---- the mill: a floor over the canal, brick piers in the water, and its wheel
    const x0 = mx - 8, x1 = mx + 8, zN = Z(15), zS = MAP.minZ;
    k.box('beam', x0, -0.3, zS, 16, 0.3, zN - zS); k.block(x0, -0.3, zS, x1, 0, zN);
    for (let x = x0 + 0.5; x < x1; x += 1.9) k.box('beam', x, -0.5, zS, 0.24, 0.2, zN - zS);
    k.box('bricks', x0 + 8, LO, zN - 0.3, 8, DEPTH, 0.6); k.block(x0 + 8, LO, zN - 0.3, x1, 0, zN + 0.3);
    for (const x of [x0 + 0.5, mx, x1 - 0.5]) { k.box('bricks', x - 0.5, T.floorAt(mx, zS + 1), Z(16) - 0.95, 1, 3.4, 0.9); k.block(x - 0.5, -3.6, Z(16) - 0.95, x + 0.5, -0.3, Z(16) - 0.05); }
    for (const x of [x0 + 4, x1 - 4]) k.boxC('lamp', x, -0.62, zN - 0.7, 0.3, 0.12, 0.3);
    const wx = x1 + 0.95, wz = Z(17) - 1.2, wy = -0.85, wr = 2.55, parts: THREE.BufferGeometry[] = [];
    for (const o of [-0.5, 0.5]) for (const r of [wr, wr - 0.55]) { const t = new THREE.TorusGeometry(r, 0.07, 4, 28); t.rotateY(Math.PI / 2).translate(o, 0, 0); parts.push(t); }
    for (let i = 0; i < 16; i++) { const g = new THREE.BoxGeometry(1.05, 0.62, 0.06); g.translate(0, wr - 0.25, 0).rotateX(i / 16 * Math.PI * 2); parts.push(g); }
    for (let i = 0; i < 4; i++) for (const o of [-0.42, 0.42]) { const g = new THREE.BoxGeometry(0.09, wr * 2 - 0.4, 0.12); g.rotateX(i / 4 * Math.PI).translate(o, 0, 0); parts.push(g); }
    parts.push(new THREE.CylinderGeometry(0.16, 0.16, 1.9, 10).rotateZ(Math.PI / 2));
    k.spin('beam', parts, wx, wy, wz, 0.45);
    k.box('bricks', wx + 0.75, -3.6, wz - 0.45, 0.6, 2.95, 0.9); k.block(wx - 0.6, -3.6, wz - 2.3, wx + 1.35, 1.5, wz + 2.3, 1);
    // ---- lock gates at the head of the canal, and dark culverts where it runs on under the wharf
    const lx = MAP.minX + 4;
    for (let i = 0; i < 9; i++) k.box('beam', lx, -3.6, zS + 0.05 + i * 0.88, 0.22, 3.2, 0.82);
    for (const y of [-2.6, -1.5, -0.6]) k.box('iron', lx + 0.2, y, zS, 0.08, 0.16, 8);
    k.box('paintWhite', lx + 0.1, -0.35, zS, 0.4, 0.35, 8.2); k.block(lx, -3.6, zS, lx + 0.4, 0, Z(16));
    for (const [x, o] of [[X(19) - 0.02, -1], [X(27) + 0.02, 1]]) k.box('iron', o < 0 ? x - 0.02 : x, -3.6, zS + 0.5, 0.02, 0.36, 7);
    // ---- the wharf's timber edge and a hand crane
    k.ground('beam', { x0: X(19) + 0.05, z0: zS, x1: X(27) - 0.05, z1: Z(16) + 0.4 }, LO + 0.022, 2);
    for (const x of [X(19) + 0.12, X(27) - 0.42]) k.box('beam', x, LO, zS, 0.3, 0.16, 8);
    const cx = X(26) - 0.6, cz = MAP.minZ + 1.4;
    k.box('ashlar', cx - 0.5, LO, cz - 0.5, 1, 0.5, 1); k.cyl('iron', cx, LO + 0.5, cz, 0.14, 3.6, 10); k.block(cx - 0.5, LO, cz - 0.5, cx + 0.5, LO + 3.6, cz + 0.5);
    const jib = new THREE.BoxGeometry(0.14, 0.18, 4.4); jib.rotateX(0.42).translate(cx, LO + 4.6, cz + 1.4); k.push('iron', jib);
    k.box('iron', cx - 0.015, LO + 2.4, cz + 3.35, 0.03, 1.4, 0.03);
    // ---- a narrowboat at the moorings, low enough to climb aboard
    const nx = X(16), nz = MAP.minZ + 2.2;
    k.boxC('paintRed', nx, -3.05, nz, 11, 0.9, 2.1); k.boxC('iron', nx, -2.62, nz, 11.2, 0.1, 2.2);
    k.boxC('blueDoor', nx - 1, -2.05, nz, 7, 1.05, 1.7); k.boxC('paintWhite', nx - 1, -1.5, nz, 7.2, 0.08, 1.85);
    for (const o of [-3.4, -1.8, -0.2, 1.4]) for (const s of [-1, 1]) k.cyl('glass', nx + o, -2.0, nz + s * 0.86, 0.2, 0.03, 14, 'z');
    k.cyl('iron', nx + 1.6, -1.5, nz, 0.08, 0.6, 8);
    k.block(nx - 5.5, -3.55, nz - 1.05, nx + 5.5, -2.57, nz + 1.05); k.block(nx - 4.6, -2.57, nz - 0.85, nx + 2.6, -1.46, nz + 0.85, 3);
    // ---- an enclosed bridge from warehouse to warehouse, over the water
    const ox = X(14) + 5.2, oy = 0.9;
    k.box('beam', ox, oy, zS - 0.2, 2.6, 0.25, Z(14) - zS + 0.4); k.box('shutter', ox + 0.1, oy + 0.25, zS, 2.4, 2.2, Z(14) - zS);
    for (let z = zS + 1.4; z < Z(14) - 1; z += 2.4) for (const q of [ox + 0.07, ox + 2.5]) k.box('glass', q, oy + 1.1, z, 0.03, 0.8, 1.1);
    for (const s of [-1, 1]) { const g = new THREE.BoxGeometry(1.7, 0.08, Z(14) - zS + 0.4); g.rotateZ(-s * 0.5).translate(ox + 1.3 + s * 0.72, oy + 2.8, (Z(14) + zS) / 2); k.push('slate', g); }
    k.block(ox, oy, zS, ox + 2.6, oy + 3, Z(14));
    // ---- the newspaper kiosk in the High Street gets a sign; benches on the walk and the green
    for (const [x, z, r] of [[...P(4, 1, 0, -1.4), 0], [...P(9, 1, 0, -1.4), 0], [ax - 4.6, az + 1, 1], [ax + 4.4, az - 1.4, 1]] as [number, number, number][]) {
      const w = r ? 0.5 : 1.8, d = r ? 1.8 : 0.5;
      k.boxC('beam', x, 0.5, z, w, 0.07, d); k.boxC('beam', x + (r ? 0.22 : 0), 0.85, z - (r ? 0 : 0.22), r ? 0.06 : 1.8, 0.4, r ? 1.8 : 0.06);
      for (const o of [-0.7, 0.7]) k.boxC('iron', x + (r ? 0 : o), 0.25, z + (r ? o : 0), r ? 0.45 : 0.07, 0.5, r ? 0.07 : 0.45);
      k.block(x - w / 2, 0, z - d / 2, x + w / 2, 0.55, z + d / 2, 3);
    }
  },
};
