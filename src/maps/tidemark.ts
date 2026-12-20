import * as THREE from 'three';
import { B, type Kit, type MapDef, type XZ } from './types';
import { archGeometry, doorways, grid, gridBlocks } from './grid';

/**
 * "Tidemark": an original whitewashed harbour town, on the same three-lane principles as
 * Sunhold but with the sites the other way round:
 *  - B (the church square, north) is reached through the covered market hall, or from the
 *    plaza through the kitchen door.
 *  - A (the fish market, south) sits on the water: the open quay gives a long view to it,
 *    and the roofed arcade from the plaza is the short way in.
 *  - The fountain plaza is mid; defenders reach it through the CT street.
 */
const G = grid([
  '##########################',
  '#####....#######BBBBBBB###',
  '##.......rrrrrd.BBBBBBB.##',
  '##..###########.BBBBBBB.##',
  '##..##############d###..##',
  '##..######.........###..##',
  '#TTT######......####CCCCC#',
  '#TTT.....d..........CCCCC#',
  '#TTT.....#......####CCCCC#',
  '#TTT######......####CCCCC#',
  '##..#########r########..##',
  '##..#########r###AAAAAAA##',
  '##..#########rrrdAAAAAAA##',
  '##..#############AAAAAAA##',
  '#.........d......AAAAAAA.#',
  '#.........#......AAAAAAA.#',
  '##########################',
]);
const MAP = G.bounds;
const P = (c: number, r: number, dx = 0, dz = 0): XZ => { const [x, z] = G.at(c, r); return [x + dx, z + dz]; };
const [ax, az] = G.centre('A');
const [bx, bz] = G.centre('B');
const [fx, fz] = P(12.5, 7); // fountain: the middle of the plaza
const crate = (c: number, r: number, dx: number, dz: number, s: number, h = s, y = 0) => { const [x, z] = P(c, r, dx, dz); return B(x, z, s, s, h, 'wood', y); };
const stall = (c: number, r: number, dx: number, dz: number, along: 'x' | 'z', color: number) => { const [x, z] = P(c, r, dx, dz); return along === 'x' ? B(x, z, 2.4, 1.1, 1, 'stall', 0, color) : B(x, z, 1.1, 2.4, 1, 'stall', 0, color); };
const low = (c: number, r: number, dx: number, dz: number, w: number, d: number, h: number) => { const [x, z] = P(c, r, dx, dz); return B(x, z, w, d, h, 'concrete'); };

export const TIDEMARK: MapDef = {
  id: 'tidemark',
  name: 'Tidemark',
  blurb: 'A whitewashed harbour market. B through the covered market hall, A along the open quay.',
  accent: '#6fa8ff',
  bounds: MAP,
  harbor: true,
  ambience: { fountain: [fx, fz], horn: [48, 17, -60] },
  houseMats: ['white', 'cream', 'white', 'sand', 'white', 'cream'],
  tint: { shutter: 0x8fb4ff, door: 0xa8c6ff, floor: 0xe8e4dc, sandDark: 0xf2efe8 },
  defs: [
    ...gridBlocks(G, { harbor: true, heights: [7, 8.5, 6.5, 9.5, 7.5, 6, 8] }),

    // ---- the quay: crate stacks and a kiosk, a long view along the water to A
    crate(5, 15, 0, -0.6, 1.5, 1.5), crate(5, 15, 1.5, -0.4, 1.2, 1.2),
    crate(8, 14, 0, 0.8, 1.4, 1.4), crate(8, 14, 0.2, 0.6, 0.9, 0.8, 1.4),
    B(...P(13, 15, 0, -0.8), 5, 2.4, 2.8, 'contBlue'),
    crate(15, 14, 0.4, 0.6, 1.4, 1.4),
    // ---- A, the fish market: stalls, crates and a kiosk on the water
    stall(18, 12, 0, 0, 'x', 0), stall(21, 12, 0, 0.4, 'x', 1), stall(23, 14, 0, 0, 'z', 2),
    crate(20, 14, 0, 0, 2, 1.2), crate(20, 14, 0.3, 0.3, 1.2, 1.2, 1.2),
    crate(18, 15, 0, 0.4, 1.5, 1.5), B(...P(22, 15, 0, -0.6), 2.6, 5, 2.8, 'contRed'),
    low(19, 11, 0, 0.4, 4, 1, 1.2),
    // ---- the plaza (mid): stalls around the fountain, crates at the exits
    stall(10, 6, 0.6, 0.6, 'z', 1), stall(15, 6, -0.4, 0.4, 'x', 0), stall(11, 9, 0, -0.4, 'x', 2),
    crate(15, 9, 0.2, -0.4, 1.4, 1.4), crate(10, 8, 0.6, -0.6, 1.3, 1.3),
    crate(16, 7, 1.2, 1, 1.2, 1.2), crate(17, 7, 0.6, 0.9, 1.6, 2.6),
    // ---- T mid and the market hall
    crate(6, 8, 0, -0.8, 1.4, 1.2), stall(11, 2, 0, 0.9, 'x', 1), crate(13, 2, 0, 1, 1.2, 1.2),
    // ---- B, the church square: low walls, crates, a cart
    low(18, 2, 0, 0, 1, 4, 1.2), crate(20, 2, 0.6, 0.6, 1.6, 1.6), crate(20, 2, 0.8, 0.8, 1, 0.8, 1.6),
    crate(22, 1, 0, -0.4, 1.4, 1.4), crate(17, 3, 0, -0.6, 1.4, 1.2), low(21, 3, 0, -0.4, 3.4, 1, 1.1),
    // ---- north yard and spawns
    crate(6, 1, 0, 0, 1.5, 1.5), crate(2, 7, 0.6, 0.8, 1.4, 1.2), crate(22, 8, 0, -1.2, 1.4, 1.4),
  ],
  barrels: [
    [...P(2, 12, -0.8, 0), 0], [...P(2, 12, -0.8, 0.8), 2], [...P(7, 15, 0, -1), 1],
    [...P(16, 14, 0, -1), 0], [...P(24, 15, 0, 0), 2], [...P(23, 4, 0.6, 0), 1],
    [...P(15, 3, 0.6, -1.2), 0], [...P(8, 1, 1, 0.8), 1],
  ],
  spawns: {
    attack: [P(2, 7.5), P(2, 6.5), P(2, 8.5), P(3, 7), P(3, 8), P(1, 7.5), P(1, 8.5)],
    defend: [P(22, 7.5), P(23, 7), P(23, 8), P(21, 7.5), P(24, 7.5), P(22, 6.5), P(22, 9)],
  },
  sites: [
    { id: 'A', x: ax, z: az, r: 7.5 },
    { id: 'B', x: bx, z: bz, r: 7 },
  ],
  callouts: [
    ['Market Hall', ...P(11, 2), 10.4],
    ['North Alley', ...P(5, 1.6), 10.0],
    ['Hall Exit', ...P(15, 2), 4],
    ['West Street', ...P(2.5, 4), 7.2],
    ['Plaza Street', ...P(6, 7.3), 8.8],
    ['Fountain', ...P(12.5, 7), 11.2],
    ['Kitchen', ...P(16, 5), 8],
    ['Arcade', ...P(13.5, 11.3), 7.2],
    ['Quay', ...P(8, 14.5), 18.0],
    ['West Quay', ...P(2.5, 12), 7.2],
    ['Church Steps', ...P(23, 4.5), 6.0],
    ['Quay Steps', ...P(24, 14.5), 4],
  ],
  lanes: [
    [P(2, 7), P(2.5, 5), P(2.5, 2), P(8, 2), P(11, 2), P(14, 2), P(15, 2), [bx, bz]], // market hall to B
    [P(3, 7.5), P(8, 7.4), P(9, 7), P(12, 6), P(15, 5), P(18, 5), P(18, 4), [bx, bz]], // plaza through the kitchen to B
    [P(3, 7.6), P(8, 7.6), P(9, 7), P(12, 8.5), P(13, 10), P(13, 12), P(15, 12), P(16, 12), [ax, az]], // plaza through the arcade to A
    [P(2, 9), P(2.5, 11), P(2.5, 14), P(9, 14), P(10, 14), P(13, 14), P(16, 14.4), [ax, az]], // the quay to A
  ],
  holds: [
    { p: P(18, 13, 0.4, 0), look: [-1, 0.1] }, { p: P(21, 13), look: [-1, 0] },
    { p: P(19, 15, 0, 0.4), look: [-1, 0] }, { p: P(22, 12, 0, 0.6), look: [-1, -0.3] },
    { p: P(17, 2, 0.4, 0), look: [-1, 0] }, { p: P(19, 3, 0, 0), look: [-0.2, -1] },
    { p: P(21, 2), look: [-1, 0] }, { p: P(20, 1, 0, -0.4), look: [-1, -0.2] },
    { p: P(17, 7), look: [-1, 0] }, { p: P(19, 7), look: [-1, 0] },
  ],
  cables: [
    // north alley and T mid
    [-30, 6.2, MAP.maxZ - 0.1, -29, 6.0, 22.1, 1.2, 1], [-22, 6.2, MAP.maxZ - 0.1, -21, 6.0, 22.1, 1.0, 0],
    [-30, 6.2, 5.9, -29, 6.0, -1.9, 1.0, 1], [-22, 6.0, 5.9, -21, 6.2, -1.9, 0.9, 0],
    // the plaza
    [-11.9, 6.4, 8, 11.9, 6.2, 9, 1.6, 1], [-6, 6.4, 13.9, -5, 6.2, -5.9, 1.8, 1], [6, 6.2, 13.9, 7, 6.0, -5.9, 1.6, 0],
    // over the sites
    [16.1, 6.0, -20, 43.9, 6.2, -21, 2.2, 1], [24, 6.4, MAP.maxZ - 0.1, 25, 6.2, 18.1, 1.4, 1], [34, 6.2, MAP.maxZ - 0.1, 35, 6.0, 18.1, 1.2, 0],
  ],
  props: {
    planters: [P(1, 6, -0.6, 0.6), P(1, 9, -0.6, -0.6), P(24, 6, 0.6, 0.6), P(24, 9, 0.6, -0.6), P(5, 1, -0.6, 0.6), P(15, 5, 0.6, 0.6), P(1, 14, -0.6, 0)],
    trees: [P(2, 6, 0.4, 0.6), P(23, 9, 0.4, -0.4)],
    lamps: [[-24, 1], [20, 1], [34, 1], [-36, -1], [-14, -1], [6, -1]],
    cars: [['car2', ...P(6.5, 1, 0, 0.6), Math.PI / 2]],
    palms: [[-26, 42, 3.4], [4, 43, 3.2], [30, 42, 3.5], [56, 10, 3.3], [-56, -6, 3.4], [56, -24, 3.0], [-56, -26, 3.2], [-36, -27.5, 2.6]],
  },
  skyline: { tower: [-28, 48] },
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
