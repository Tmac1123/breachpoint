import * as THREE from 'three';
import { B, type Kit, type MapDef, type XZ } from './types';
import { archGeometry, doorways, grid, gridBlocks } from './grid';

/**
 * "Sunhold": an original sun-baked hill town, laid out on classic three-lane principles,
 * with the loops and connectors that make a competitive map: every site has three ways in,
 * and both teams have a rotation that does not cross the other team's spawn.
 *
 *  - Long: attackers go north through outside long, the long doors and a long open street
 *    straight into site A (the courtyard). A pocket halfway gives a place to hide from the AWP.
 *  - Market: a covered alley from outside long down to T mid, so attackers can switch lanes.
 *  - Mid: the mid doors open onto a wide square. Short leaves it north into A, the B doors
 *    south into B, and an alley south-west into the B yard. The window lets defenders see B from CT mid.
 *  - Tunnels: a roofed passage from spawn to the B yard, then the arch into site B (the granary).
 *    The lower tunnel comes up in T mid.
 *  - Defenders reach either site in about 5 s, attackers in about 14 s.
 */
const G = grid([
  '##################################',
  '########............AAAAAAA#######',
  '###....d............AAAAAAA#######',
  '###..########..#####AAAAAAA....###',
  '###..###########....AAAAAAA....###',
  '###........#####..##AAAAAAA##..###',
  '###..#####r#####..###########..###',
  '##TT######.#...........######..###',
  '#TTT.......d.................CCCC#',
  '#TTT.......d.................CCCC#',
  '#TTT###.####...........#.####CCCC#',
  '#TTT###r#######.###..###.####CCCC#',
  '##TT###r#######.###dd###.####..###',
  '##..###r#######.####BBBBBBB##..###',
  '##..###r####......##BBBBBBB....###',
  '##..rrrrrrrr......d.BBBBBBB....###',
  '##..rrrrrrrr......d.BBBBBBB#######',
  '############......##BBBBBBB#######',
  '##################################',
]);
const MAP = G.bounds;
const at = G.at;
const TEX_SAND = 4;
/** A point offset from a cell centre (units). */
const P = (c: number, r: number, dx = 0, dz = 0): XZ => { const [x, z] = at(c, r); return [x + dx, z + dz]; };
const [ax, az] = G.centre('A');
const [bx, bz] = G.centre('B');
/** World x of a column's west edge, z of a row's north edge. */
const X = (c: number) => MAP.minX + (c - 1) * 4;
const Z = (r: number) => MAP.maxZ - (r - 1) * 4;

const crate = (c: number, r: number, dx: number, dz: number, s: number, h = s, y = 0) => { const [x, z] = P(c, r, dx, dz); return B(x, z, s, s, h, 'wood', y); };
const low = (c: number, r: number, dx: number, dz: number, w: number, d: number, h: number) => { const [x, z] = P(c, r, dx, dz); return B(x, z, w, d, h, 'concrete'); };
const cont = (c: number, r: number, dx: number, dz: number, w: number, d: number) => { const [x, z] = P(c, r, dx, dz); return B(x, z, w, d, 2.5, 'contBlue'); };

export const SUNHOLD: MapDef = {
  id: 'sunhold',
  name: 'Sunhold',
  blurb: 'A sun-baked hill town. Long, short and a market loop to A; tunnels, B doors and the window to B.',
  accent: '#e2b567',
  ambience: { bell: [X(3), 22, Z(1) + 18] },
  bounds: MAP,
  dust: 0.82,
  houseMats: ['grey', 'band', 'mud', 'cream', 'grey', 'band', 'cream'],
  defs: [
    ...gridBlocks(G, { heights: [7.5, 9, 6.5, 8, 10, 7, 8.5, 6, 9.5] }),

    // ---- outside long: a low wall to peek over, crates by the long doors
    low(4, 4, 0, 0, 3.4, 1, 1.15),
    crate(6, 2, 0.6, 0.8, 1.3, 1.3),
    // ---- long: a car halfway (props), the pocket, crates at the corner into A
    crate(8, 2, 0, -0.8, 1.4, 1.4),
    crate(14, 3, 0, 0.4, 1.6, 1.6), crate(14, 3, 0.2, 0.4, 1.1, 0.8, 1.6),
    crate(18, 2, 1.0, -1.0, 1.6, 1.6), crate(18, 2, 1.2, -0.8, 1.1, 1.0, 1.6),
    low(16, 1, 0, 1.2, 3.2, 1, 1.2),

    // ---- site A (the courtyard): a crate stack in the middle, a low wall facing long, boxes by the CT ramp
    crate(23, 3, 0, 0, 2.2, 1.3), crate(23, 3, 0.3, 0.2, 1.3, 1.2, 1.3),
    crate(21, 2, -0.4, 0.4, 1.6, 1.6),
    low(21, 4, 0, 0.6, 1, 3.6, 1.2),
    crate(25, 5, 0.4, 0.4, 1.5, 1.5), crate(26, 4, 0.8, 0, 1.4, 2),
    crate(25, 1, 0.6, 0.6, 1.4, 1.4),
    cont(28, 4, 0, -0.6, 2.4, 3.6),

    // ---- short: a crate at the turn
    crate(17, 4, 1.2, 1.0, 1.2, 1.2),

    // ---- market: sacks and a cart
    crate(8, 5, 0, -1.0, 1.2, 1.0), crate(10, 7, 0.8, -0.8, 1.0, 1.0),

    // ---- mid: a box by the doors, a low wall, stacks at the short and B-door corners
    crate(12, 8, 0.4, 1.2, 1.5, 1.5),
    low(15, 9, 0, 0, 1, 3, 1.2),
    crate(16, 7, 1.4, 1.2, 1.2, 1.2), crate(18, 10, 0.4, -1.2, 1.3, 1.3),
    crate(21, 7, 0, 1.2, 1.4, 1.4), crate(21, 7, 0, 1.2, 0.9, 0.7, 1.4),
    // stacks at the CT end of mid: no straight line from spawn to spawn
    crate(22, 9, 0.8, -0.2, 1.6, 2.6), crate(22, 9, 0.8, 1.5, 1.2, 1.3),
    cont(26, 8, 0, 1.0, 3.6, 2.2),
    crate(13, 10, 0, -1.0, 1.4, 1.2),

    // ---- B yard and the granary site: pillars, sacks and crates
    crate(12, 14, -0.6, 0.6, 1.4, 1.4), crate(13, 17, 0.6, -0.4, 1.6, 1.2), crate(16, 16, 0.6, 0.4, 1.3, 1.3),
    low(22, 14, 0, 0, 1.2, 1.2, 3.2), low(25, 14, 0, 0, 1.2, 1.2, 3.2),
    crate(23, 16, 0.4, -0.4, 2, 1.2), crate(23, 16, 0.6, -0.2, 1.2, 1.1, 1.2),
    crate(21, 17, 0, 0.4, 1.5, 1.5), crate(26, 17, -0.4, 0.4, 1.6, 1.6),
    crate(25, 13, 0.4, 0.6, 1.4, 1.4),
    low(20, 15, 1.2, 0, 1, 3, 1.15),
    // ---- CT side of B
    crate(30, 14, 0, 0, 1.4, 1.4),

    // ---- spawns
    crate(2, 8, 0.5, 1, 1.4, 1.2), crate(2, 11, 0.5, -1, 1.4, 1.2),
    crate(31, 10, 0, 1.4, 1.4, 1.4),

    // ---- spawn sightline breakers (tested: no spawn-to-spawn line in the first 9 s of a round)
    B(-22, 0, 0.4, 4.2, 3.2, 'wood'),             // mid doors: the south leaf stays shut
    B(-13, 3.6, 2.2, 6, 2.6, 'contRed'),          // container just inside mid
    B(45, 0.5, 2.2, 5.0, 2.6, 'contGreen'),       // CT mid: container and a crate staggered
    B(41, 3.6, 1.4, 2.0, 2.2, 'wood'),
    B(6, -28, 0.4, 4.2, 3.2, 'wood'),             // B arch: the south leaf stays shut
    B(13, -24, 2.2, 5.6, 2.6, 'contBlue'),        // container on site B in front of the arch
    B(-30, 28, 2.2, 4, 2.6, 'contRed'),           // long: container past the long doors
  ],
  barrels: [
    [...P(3, 13, 1.2, 0), 0], [...P(3, 14, 1.3, 0.8), 1],
    [...P(8, 1, -1.2, 1.2), 2], [...P(13, 3, -1.0, 0.6), 0],
    [...P(17, 14, 1.4, 1.4), 1], [...P(30, 12, 0.5, 1.2), 0],
    [...P(22, 10, 1.4, -1.4), 2], [...P(5, 10, -1, 1.4), 1],
    [...P(9, 5, 0.6, 1.0), 0], [...P(29, 3, -1.0, 1.0), 2],
  ],
  spawns: {
    attack: [P(2, 9), P(2, 8), P(2, 10), P(3, 8), P(3, 10), P(1, 9), P(3, 9), P(2, 11)],
    defend: [P(30, 9), P(31, 9), P(31, 10), P(30, 10), P(32, 9), P(32, 11), P(31, 11), P(29, 9)],
  },
  sites: [
    { id: 'A', x: ax, z: az, r: 7.5 },
    { id: 'B', x: bx, z: bz, r: 7 },
  ],
  roads: [[X(8) + 1, Z(3) + 1, X(20) - 1, MAP.maxZ - 1.9, 1], [X(12), Z(9) + 1, X(29), Z(8) - 1, 3]],
  callouts: [
    ['Long', ...P(13, 1.5), 18.0],
    ['Long Doors', ...P(7, 2), 4.8],
    ['Pocket', ...P(13.5, 3), 4.4],
    ['Outside Long', ...P(3.5, 4), 9.0],
    ['Market', ...P(8, 5), 8.0],
    ['T Mid', ...P(6, 8.5), 10.4],
    ['Lower Tunnels', ...P(7, 11.5), 7.0],
    ['Mid Doors', ...P(11, 8.5), 4],
    ['Mid', ...P(17, 8.5), 16.0],
    ['Short', ...P(17, 5), 6.4],
    ['CT Mid', ...P(26, 8.5), 9.0],
    ['Window', ...P(24, 11), 4.4],
    ['B Doors', ...P(19.5, 11.5), 4.8],
    ['Yard Alley', ...P(15, 12), 4.8],
    ['Tunnels', ...P(6, 15.5), 14.4],
    ['B Yard', ...P(14.5, 15.5), 8.0],
    ['B Arch', ...P(18.5, 15.5), 4.4],
    ['CT Ramp', ...P(29.5, 5), 8.0],
    ['CT Back', ...P(29.5, 14), 7.0],
    ['T Spawn', ...P(2, 9.5), 9.0],
    ['CT Spawn', ...P(30.5, 9.5), 9.0],
  ],
  lanes: [
    [P(3, 8), P(3.5, 6), P(3.5, 2.5), P(6, 2), P(8, 2), P(13, 1.6), P(18, 1.6), [ax, az]], // long
    [P(3, 9), P(9, 8.6), P(11, 8.6), P(14, 8), P(16.5, 7), P(16.5, 4.6), P(19, 4), [ax, az]], // mid to short
    [P(3, 9.4), P(9, 9.4), P(11, 9), P(16, 9.6), P(19.5, 10.6), P(19.5, 12), P(20, 13.6), [bx, bz]], // mid to B doors
    [P(2, 11), P(2.5, 13), P(2.5, 15.5), P(7, 15.5), P(11, 15.5), P(14, 15.5), P(18, 15.5), [bx, bz]], // tunnels
  ],
  holds: [
    { p: P(26, 2, 0, 0), look: [-1, 0] }, { p: P(24, 4, 0.6, 0), look: [-1, 0.1] },
    { p: P(22, 1, 0, -0.6), look: [-1, 0] }, { p: P(26, 5, 0, 0.6), look: [-0.6, 1] },
    { p: P(25, 16, 1, 0), look: [-1, 0] }, { p: P(23, 15, 0.6, -0.4), look: [-0.2, 1] },
    { p: P(26, 14, 0, 0.6), look: [-1, 0.25] }, { p: P(21, 13, 0, 0.6), look: [-1, -0.2] },
    { p: P(27, 8.5, 0, 0), look: [-1, 0] }, { p: P(24, 10.5), look: [-1, 0.2] },
  ],
  cables: [
    // across long
    [X(10), 6.2, MAP.maxZ - 0.1, X(10) + 1, 6.0, Z(3) + 0.1, 1.2, 0], [X(14), 6.4, MAP.maxZ - 0.1, X(14) + 1, 6.0, Z(3) + 0.1, 1.4, 1], [X(18), 6.2, MAP.maxZ - 0.1, X(18) + 1, 6.2, Z(3) + 0.1, 0.9, 0],
    // over outside long, the market and T mid
    [X(3) + 0.1, 6.0, Z(3), X(5) - 0.1, 6.2, Z(4), 0.6, 1], [X(5), 6.2, Z(5) + 0.1, X(9), 6.0, Z(6) - 0.1, 0.8, 1], [X(6), 6.2, Z(8) + 0.1, X(6) + 1, 6.0, Z(10) - 0.1, 1.2, 0],
    // over mid
    [X(14), 6.4, Z(7) + 0.1, X(14) + 1, 6.2, Z(11) - 0.1, 1.6, 0], [X(19), 6.6, Z(7) + 0.1, X(19) + 1, 6.2, Z(11) - 0.1, 1.3, 1], [X(25), 6.2, Z(8) + 0.1, X(25) + 1, 6.0, Z(10) - 0.1, 0.9, 1],
    // over the sites
    [X(22), 6.4, MAP.maxZ - 0.1, X(22) + 1, 6.2, Z(6) + 0.1, 2.2, 1], [X(26), 6.2, MAP.maxZ - 0.1, X(26) + 0.5, 6.0, Z(6) + 0.1, 2.0, 0],
    [X(21), 6.2, Z(13) - 0.1, X(21) + 1, 6.0, MAP.minZ + 0.1, 1.6, 0], [X(25), 6.4, Z(13) - 0.1, X(25) + 1, 6.2, MAP.minZ + 0.1, 1.8, 1],
    // bulbs along the tunnels
    [X(4) + 0.1, 3.2, Z(16), X(12) - 0.1, 3.2, Z(16), 0.12, 1], [X(7) + 2, 3.2, Z(11) - 0.1, X(7) + 2, 3.2, Z(15) + 0.1, 0.12, 1],
    // over the B yard
    [X(12) + 0.1, 5.4, Z(15), X(18) - 0.1, 5.6, Z(15) - 1, 0.8, 0],
  ],
  props: {
    planters: [P(1, 8, -0.6, 0.6), P(1, 11, -0.6, -0.6), P(32, 8, 0.6, 0.6), P(3, 2, -0.6, 0.6), P(12, 17, -0.6, -0.6), P(20, 7, 0, 0.6), P(26, 1, 0.8, 0.6), P(30, 15, 0.6, -0.6)],
    trees: [P(2, 7, 0.4, 0.4), P(31, 12, 0.6, -0.4), P(30, 3, 0.6, 0.6)],
    lamps: [[X(9) + 2, 1], [X(13) + 2, 1], [X(17) + 2, 1], [X(24), 1], [X(14), -1], [X(23), -1]],
    cars: [['car1', ...P(12, 2, 0, 1.0), Math.PI / 2], ['car2', ...P(5, 9, 0, -1.2), Math.PI / 2 + 0.08]],
    palms: [[X(2), MAP.maxZ + 6, 3.4], [X(12), MAP.maxZ + 7, 3.0], [X(30), MAP.maxZ + 6, 3.6], [X(8), MAP.minZ - 7, 3.2], [X(22), MAP.minZ - 6, 3.5], [X(30), MAP.minZ - 7, 3.0], [MAP.maxX + 8, 12, 3.4], [MAP.minX - 8, -8, 3.3]],
  },
  skyline: { tower: [X(4), MAP.maxZ + 14] },
  decor: (k: Kit) => {
    // vaulted arches under every doorway
    for (const d of doorways(G)) k.push('grey', archGeometry(THREE, d.x, d.z, d.alongX, TEX_SAND));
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
    const zf = MAP.maxZ, xs = X(9) + 1, xe = X(9) + 11, curb = 0.22;
    for (let x = xs; x <= xe; x += 2) {
      k.cyl('metal', x, curb, zf - 1.4, 0.04, 8.2, 10);
      k.cyl('metal', x, curb, zf - 0.25, 0.04, 8.2, 10);
    }
    for (const y of [2.6, 5.2, 7.9]) {
      k.cyl('metal', (xs + xe) / 2, y, zf - 1.4, 0.035, xe - xs + 0.2, 8, 'x');
      k.cyl('metal', (xs + xe) / 2, y, zf - 0.25, 0.035, xe - xs + 0.2, 8, 'x');
      k.box('beam', xs - 0.05, y - 0.08, zf - 1.45, xe - xs + 0.1, 0.05, 1.25);
    }
    for (let x = xs; x < xe; x += 4) {
      const g = new THREE.CylinderGeometry(0.03, 0.03, 3.4, 8);
      g.rotateZ(0.65); g.translate(x + 1, 3.9, zf - 1.4);
      k.push('metal', g);
    }
    k.block(xs - 0.1, 0, zf - 1.5, xe + 0.1, 8.5, zf);
    // a stone well in the courtyard (A)
    const [wx, wz] = P(24, 1, 0.4, 0.4);
    k.cyl('sandDark', wx, 0, wz, 0.95, 0.85, 20);
    k.cyl('sand', wx, 0.85, wz, 1.0, 0.12, 20);
    k.box('beam', wx - 0.95, 0.9, wz - 0.06, 0.12, 1.7, 0.12); k.box('beam', wx + 0.83, 0.9, wz - 0.06, 0.12, 1.7, 0.12);
    k.box('beam', wx - 1.0, 2.55, wz - 0.06, 2.0, 0.12, 0.12);
    k.block(wx - 0.95, 0, wz - 0.95, wx + 0.95, 0.97, wz + 0.95);
  },
};
