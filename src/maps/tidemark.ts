import * as THREE from 'three';
import { B, type Kit, type MapDef, type XZ } from './types';
import { archGeometry, doorways, grid, gridBlocks } from './grid';

/**
 * "Tidemark": an original whitewashed harbour town, with the sites the other way round from
 * Sunhold and a fountain plaza for mid. Each site has three ways in:
 *  - B (the church square, north): through the apartments (an indoor upstairs hall from the
 *    west street), up the short stairs alley from the plaza, or (defenders) the covered market.
 *  - A (the fish market, south, on the water): along the open quay (a long view over the water),
 *    through the roofed arcade from T mid, or the connector doors from the plaza.
 *  - Defenders watch the plaza from the window above CT mid.
 *  - Defenders reach either site in about 4 s, attackers in 12 to 14 s.
 */
const G = grid([
  '##################################',
  '###############....BBBBBBBB#######',
  '##...drrrrrrrrd....BBBBBBBB#######',
  '##..######rr####...BBBBBBBBrr..###',
  '##..############..#BBBBBBBBrr..###',
  '##..############..#BBBBBBBB##..###',
  '##TT#######...........##..###..###',
  '#TTT......d..................CCCC#',
  '#TTT......d..................CCCC#',
  '#TTT###r###...........#######CCCC#',
  '#TTT###r#########..##########CCCC#',
  '##TT###r#########dd##########..###',
  '##..###rrrrrrrd....AAAAAAAA##..###',
  '##..###############AAAAAAAA....###',
  '##..###############AAAAAAAA....###',
  '##.................AAAAAAAA#######',
  '##.................AAAAAAAA#######',
  '##################################',
]);
const MAP = G.bounds;
const P = (c: number, r: number, dx = 0, dz = 0): XZ => { const [x, z] = G.at(c, r); return [x + dx, z + dz]; };
const X = (c: number) => MAP.minX + (c - 1) * 4;
const Z = (r: number) => MAP.maxZ - (r - 1) * 4;
const [ax, az] = G.centre('A');
const [bx, bz] = G.centre('B');
const [fx, fz] = P(16, 7.5); // fountain: the middle of the plaza
const crate = (c: number, r: number, dx: number, dz: number, s: number, h = s, y = 0) => { const [x, z] = P(c, r, dx, dz); return B(x, z, s, s, h, 'wood', y); };
const stall = (c: number, r: number, dx: number, dz: number, along: 'x' | 'z', color: number) => { const [x, z] = P(c, r, dx, dz); return along === 'x' ? B(x, z, 2.4, 1.1, 1, 'stall', 0, color) : B(x, z, 1.1, 2.4, 1, 'stall', 0, color); };
const low = (c: number, r: number, dx: number, dz: number, w: number, d: number, h: number) => { const [x, z] = P(c, r, dx, dz); return B(x, z, w, d, h, 'concrete'); };

export const TIDEMARK: MapDef = {
  id: 'tidemark',
  name: 'Tidemark',
  blurb: 'A whitewashed harbour market. B through the apartments or the stairs alley, A along the quay or the arcade.',
  accent: '#6fa8ff',
  bounds: MAP,
  harbor: true,
  ambience: { fountain: [fx, fz], horn: [48, 17, -60] },
  houseMats: ['white', 'cream', 'white', 'sand', 'white', 'cream'],
  tint: { shutter: 0x8fb4ff, door: 0xa8c6ff, floor: 0xe8e4dc, sandDark: 0xf2efe8 },
  defs: [
    ...gridBlocks(G, { harbor: true, heights: [7, 8.5, 6.5, 9.5, 7.5, 6, 8, 10, 7] }),

    // ---- the quay: crate stacks, a container and a kiosk, a long view along the water to A
    crate(5, 16, 0, -0.6, 1.5, 1.5), crate(5, 16, 1.5, -0.4, 1.2, 1.2),
    crate(9, 15, 0, 0.8, 1.4, 1.4), crate(9, 15, 0.2, 0.6, 0.9, 0.8, 1.4),
    B(...P(13, 16, 0, -0.4), 5, 2.4, 2.6, 'contBlue'),
    crate(16, 15, 0.4, 0.6, 1.4, 1.4), crate(18, 16, 0.6, -0.2, 1.3, 1.3),
    // ---- A, the fish market: stalls, crates and a container on the water
    stall(20, 12, 0, 0.4, 'x', 0), stall(23, 12, 0, 0.4, 'x', 1), stall(25, 14, 0, 0, 'z', 2),
    crate(22, 14, 0, 0, 2, 1.2), crate(22, 14, 0.3, 0.3, 1.2, 1.2, 1.2),
    crate(20, 16, 0, 0.4, 1.5, 1.5), B(...P(24, 16, 0, -0.4), 2.6, 5, 2.8, 'contRed'),
    low(20, 14, -0.6, 0, 1, 3.4, 1.2),
    crate(26, 13, 0.6, 0.6, 1.4, 1.4),
    // ---- outside A: the ramp where the arcade and the connector meet
    crate(16, 12, 0, 0.6, 1.4, 1.4), low(18, 12, 0.6, -0.4, 1, 2.4, 1.15),
    // ---- the arcade
    crate(10, 12, 0, 0, 1.2, 1.0),
    // ---- the plaza (mid): stalls around the fountain, crates at the exits
    stall(12, 6, 0.6, 0.6, 'z', 1), stall(19, 6, -0.4, 0.4, 'x', 0), stall(13, 9, 0, -0.4, 'x', 2),
    crate(19, 9, 0.2, -0.4, 1.4, 1.4), crate(11, 8, 0.6, -0.6, 1.3, 1.3),
    crate(21, 7, 0.6, 0.9, 1.6, 2.6), crate(21, 8, 0.6, 0.4, 1.2, 1.2),
    // ---- T mid and CT mid
    crate(6, 8, 0, -0.8, 1.4, 1.2), crate(26, 7, 0, 1.0, 1.4, 1.4), crate(23, 8, 0.4, -0.6, 1.4, 2.2),
    // ---- apartments and the B alley
    stall(8, 2, 0, 0.9, 'x', 1), crate(12, 2, 0, 1, 1.2, 1.2), crate(16, 1, 0, 0.6, 1.4, 1.4),
    // ---- short: crates on the stairs alley
    crate(17, 5, 0.6, -0.4, 1.2, 1.2),
    // ---- B, the church square: low walls, crates, a cart
    low(20, 3, -0.8, 0, 1, 4, 1.2), crate(22, 2, 0.6, 0.6, 1.6, 1.6), crate(22, 2, 0.8, 0.8, 1, 0.8, 1.6),
    crate(24, 1, 0, -0.4, 1.4, 1.4), crate(25, 4, 0.4, 0, 1.4, 1.2), low(23, 4, 0, -0.4, 3.4, 1, 1.1),
    // ---- spawns
    crate(2, 7, 0.6, 0.8, 1.4, 1.2), crate(31, 8, 0, -1.2, 1.4, 1.4),

    // ---- spawn sightline breakers (tested: no spawn-to-spawn line in the first 11 s of a round)
    B(-26, 2, 0.4, 4.2, 3.2, 'wood'),             // mid doors: the south leaf stays shut
    B(-17, 6, 2.2, 6.4, 2.6, 'contBlue'),         // container inside the fountain plaza
    B(40, 5.6, 2.2, 4.8, 2.6, 'contRed'),         // CT mid: two staggered containers
    B(33, 2.4, 2.2, 4.8, 2.6, 'contGreen'),
    B(-2, 26, 2.2, 4.4, 2.6, 'contGreen'),        // apartments exit into B
    B(12, -15, 2.2, 3.6, 2.6, 'wood'),            // crates where the lower hall meets A
    B(-6, -26.4, 2.2, 4.8, 2.6, 'contBlue'),      // quay: two staggered shipping containers
    B(4, -29.6, 2.2, 4.8, 2.6, 'contRed'),
  ],
  barrels: [
    [...P(2, 13, -0.8, 0), 0], [...P(2, 13, -0.8, 0.8), 2], [...P(7, 16, 0, -1), 1],
    [...P(17, 15, 0, -1), 0], [...P(26, 16, 0, 0), 2], [...P(26, 2, 0.6, 0), 1],
    [...P(15, 2, 0.6, -1.2), 0], [...P(4, 2, 0, 0.8), 1], [...P(30, 4, 0.6, 0), 2], [...P(30, 13, 0.6, 0), 0],
  ],
  spawns: {
    attack: [P(2, 8), P(2, 7), P(2, 9), P(3, 7.5), P(3, 8.5), P(1, 7.5), P(1, 8.5), P(2, 10)],
    defend: [P(30, 8), P(31, 7.5), P(31, 8.5), P(30, 9), P(32, 8), P(30, 7), P(31, 9.5), P(32, 9)],
  },
  sites: [
    { id: 'A', x: ax, z: az, r: 7.5 },
    { id: 'B', x: bx, z: bz, r: 7 },
  ],
  callouts: [
    ['West Street', ...P(2.5, 3.5), 8.0],
    ['Apartments', ...P(9.5, 2), 14.0],
    ['B Alley', ...P(16.5, 1.5), 6.0],
    ['Stairs', ...P(16.5, 4), 6.0],
    ['Market', ...P(28, 3.5), 5.0],
    ['T Mid', ...P(6.5, 7.5), 9.0],
    ['Fountain', ...P(16, 7.5), 12.0],
    ['Window', ...P(24.5, 6), 4.0],
    ['CT Mid', ...P(26, 7.5), 7.0],
    ['Arcade', ...P(10, 12), 12.0],
    ['Connector', ...P(17.5, 10.5), 4.8],
    ['A Ramp', ...P(16.5, 12), 4.8],
    ['Quay', ...P(10, 15.5), 20.0],
    ['West Quay', ...P(2.5, 13.5), 7.2],
    ['Church Square', ...P(22.5, 3), 9.0],
    ['Fish Market', ...P(22.5, 14), 9.0],
    ['Quay Steps', ...P(28, 13.5), 5.0],
    ['T Spawn', ...P(2, 8.5), 8.0],
    ['CT Spawn', ...P(30.5, 8.5), 8.0],
  ],
  lanes: [
    [P(2, 7), P(2.5, 5), P(2.5, 2), P(5, 2), P(9, 2), P(14, 2), P(16, 1.6), [bx, bz]], // apartments to B
    [P(3, 7.5), P(8, 7.4), P(10, 7), P(13, 6.6), P(16.5, 6), P(16.5, 3.5), P(18, 3), [bx, bz]], // plaza up the stairs to B
    [P(3, 8.5), P(6.5, 8.5), P(7, 9), P(7, 11.5), P(10, 12), P(14, 12), P(17, 12), [ax, az]], // arcade to A
    [P(2, 10), P(2.5, 12), P(2.5, 15), P(8, 15.5), P(12, 15.5), P(16, 15.2), P(18, 15), [ax, az]], // the quay to A
  ],
  holds: [
    { p: P(21, 13, 0.4, 0), look: [-1, 0.1] }, { p: P(24, 13), look: [-1, 0] },
    { p: P(21, 15, 0, 0.4), look: [-1, 0] }, { p: P(25, 12, 0, 0.6), look: [-1, -0.3] },
    { p: P(20, 2, 0.4, 0), look: [-1, 0] }, { p: P(21, 4, 0, 0), look: [-1, 0.2] },
    { p: P(24, 2), look: [-1, 0] }, { p: P(23, 1, 0, -0.4), look: [-1, -0.2] },
    { p: P(24.5, 6), look: [-1, -0.3] }, { p: P(27, 7.5), look: [-1, 0] },
  ],
  cables: [
    // west street and T mid
    [X(2) + 0.1, 6.2, Z(3), X(4) - 0.1, 6.0, Z(3) - 1, 0.6, 1], [X(5), 6.2, Z(7) + 0.1, X(5) + 1, 6.0, Z(9) - 0.1, 1.0, 1], [X(8), 6.0, Z(7) + 0.1, X(8) + 1, 6.2, Z(9) - 0.1, 0.9, 0],
    // the plaza
    [X(11) + 0.1, 6.4, fz + 1, X(22) - 0.1, 6.2, fz, 1.6, 1], [X(13), 6.4, Z(6) + 0.1, X(13) + 1, 6.2, Z(10) - 0.1, 1.8, 1], [X(19), 6.2, Z(6) + 0.1, X(19) + 1, 6.0, Z(10) - 0.1, 1.6, 0],
    // over the sites and the quay
    [X(19) + 0.1, 6.0, Z(14), X(27) - 0.1, 6.2, Z(14) - 1, 2.2, 1], [X(21), 6.4, MAP.maxZ - 0.1, X(21) + 1, 6.2, Z(6) + 0.1, 1.4, 1], [X(25), 6.2, MAP.maxZ - 0.1, X(25) + 1, 6.0, Z(6) + 0.1, 1.2, 0],
    [X(6), 6.2, Z(15) + 0.1, X(6) + 1, 5.0, MAP.minZ - 0.2, 1.4, 1],
    // bulbs along the arcade and the apartments
    [X(7) + 0.1, 3.2, Z(12) - 2, X(14) - 0.1, 3.2, Z(12) - 2, 0.12, 1], [X(6) + 0.1, 3.2, Z(2) - 2, X(14) - 0.1, 3.2, Z(2) - 2, 0.12, 1],
  ],
  props: {
    planters: [P(1, 7, -0.6, 0.6), P(1, 10, -0.6, -0.6), P(32, 7, 0.6, 0.6), P(32, 10, 0.6, -0.6), P(2, 2, -0.6, 0.6), P(18, 5, 0.6, 0.6), P(2, 16, -0.6, 0), P(11, 9, -0.6, -0.6)],
    trees: [P(2, 6, 0.4, 0.6), P(31, 10, 0.4, -0.4), P(30, 3, 0.4, 0.6)],
    lamps: [[X(15) + 1, 1], [X(19) + 3, 1], [X(25), 1]],
    cars: [['car2', ...P(29.5, 5, 0, 0), 0]],
    palms: [[X(3), MAP.maxZ + 8, 3.4], [X(12), MAP.maxZ + 9, 3.2], [X(28), MAP.maxZ + 8, 3.5], [MAP.maxX + 8, 10, 3.3], [MAP.minX - 8, -6, 3.4], [MAP.maxX + 8, -24, 3.0], [MAP.minX - 8, -26, 3.2]],
  },
  skyline: { tower: [X(6), MAP.maxZ + 14] },
  decor: (k: Kit) => {
    // fountain in the plaza
    const seg = k.extra ? 40 : 20;
    k.cyl('sandDark', fx, 0, fz, 2.3, 0.7, seg);
    k.cyl('water', fx, 0.62, fz, 2.05, 0.04, seg);
    k.cyl('sand', fx, 0.6, fz, 0.32, 1.5, 14);
    k.cyl('sandDark', fx, 2.0, fz, 0.9, 0.18, seg);
    k.cyl('sand', fx, 2.15, fz, 0.14, 0.6, 10);
    k.block(fx - 2.2, 0, fz - 2.2, fx + 2.2, 0.7, fz + 2.2);
    k.block(fx - 0.35, 0, fz - 0.35, fx + 0.35, 2.7, fz + 0.35);
    // vaulted arches under every doorway
    for (const d of doorways(G)) k.push('white', archGeometry(THREE, d.x, d.z, d.alongX, 4));
    // boats moored off the quay
    for (const [x, z, len, rot] of [[-24, -38, 7, 0.08], [6, -40, 9, -0.05], [30, -37, 6, 0.12]] as [number, number, number, number][]) {
      k.boxC('white', x, -0.55, z, len, 0.9, 2.4, rot);
      k.boxC('blueDoor', x, -0.12, z, len + 0.1, 0.12, 2.5, rot);
      k.boxC('beam', x - len * 0.15, 0.5, z, len * 0.3, 0.9, 1.6, rot);
      k.cyl('beam', x + len * 0.15, 0, z, 0.06, 5.5, 6);
    }
    // a lighthouse on the breakwater, far out
    k.cyl('white', 48, -1, -60, 2.2, 16, 18);
    k.cyl('red', 48, 9, -60, 2.25, 2.2, 18);
    k.cyl('glass', 48, 15, -60, 1.4, 1.6, 12);
    k.cyl('red', 48, 16.6, -60, 1.7, 0.6, 12);
    k.boxC('sandDark', 20, -0.5, -60, 60, 1.4, 4);
  },
};
