import { B, type Kit, type MapDef } from './types';

/**
 * "Tidemark": an original harbour market town. Whitewashed houses with blue shutters,
 * a fountain plaza in the middle, a covered market street, and an open quay on the south
 * edge. Attackers come in from the west road, defenders hold the east end.
 */
const MAP = { minX: -42, maxX: 42, minZ: -32, maxZ: 30 };

export const TIDEMARK: MapDef = {
  id: 'tidemark',
  name: 'Tidemark',
  blurb: 'Whitewashed harbour market. Tight alleys, a fountain plaza and an open quay.',
  accent: '#6fa8ff',
  bounds: MAP,
  harbor: true,
  ambience: { fountain: [0, 0], horn: [48, 17, -60] },
  houseMats: ['white', 'cream', 'white', 'sand', 'white', 'cream'],
  tint: { shutter: 0x8fb4ff, door: 0xa8c6ff, floor: 0xe8e4dc, sandDark: 0xf2efe8 },
  defs: [
    // outer rows and the quay
    B(0, MAP.maxZ + 0.5, 86, 1, 7.5, 'outer'),
    B(MAP.maxX + 0.5, -1, 1, 62, 7.5, 'outer'),
    B(MAP.minX - 0.5, -1, 1, 62, 7.5, 'outer'),
    B(0, MAP.minZ - 0.5, 86, 1, 3, 'quay'),

    // house blocks
    B(-16, 13.5, 16, 11, 7, 'house'),
    B(-16, -14, 16, 12, 7.5, 'house', 0, 1),
    B(0, 22.25, 8, 4.5, 5, 'house', 0, 2),
    B(13, 10.25, 10, 8.5, 6, 'house'),
    // cover along the strip from the plaza to A
    B(12, 15.3, 1.4, 1.2, 1.3, 'wood'), B(18.5, 18.2, 1.4, 1.2, 1.3, 'wood'),
    B(15, 21.25, 14, 4.5, 5, 'house', 0, 1),
    B(13, -11, 10, 10, 6.5, 'house', 0, 2),
    B(2, -18, 8, 8, 5.5, 'house', 0, 1),

    // spawn gates: block the long mid sightline
    B(-28, 0, 1, 8, 3.2, 'concrete'), B(27, 0, 1, 8, 3.2, 'concrete'),
    // a fruit-crate wall at the plaza's east exit breaks the long view down the market street
    B(8.8, 0, 1.2, 5.6, 2.2, 'wood'), B(-24.6, -3.2, 1.2, 2.4, 1.6, 'wood'),

    // market street (mid): stalls on both sides and one in the middle
    B(-20, 6.2, 2.4, 1.1, 1, 'stall', 0, 0), B(-12, -6.2, 2.4, 1.1, 1, 'stall', 0, 1), B(-16, 0.8, 1.1, 2.6, 1, 'stall', 0, 2),

    // plaza stalls and crates
    B(-5, 13, 2.4, 1.1, 1, 'stall', 0, 1), B(5, 14.5, 1.1, 2.4, 1, 'stall', 0, 0), B(-5.5, -5.5, 1.1, 2.4, 1, 'stall', 0, 2),
    B(4.5, -6, 1.4, 1.4, 1.4, 'wood'),

    // north alley
    B(-18, 25.5, 2.4, 1.1, 1, 'stall', 0, 2), B(-10, 21, 1.5, 1.5, 1.5, 'wood'),
    B(6, 26.2, 1.4, 1.4, 1.4, 'wood'), B(6.4, 26.6, 1, 1, 0.8, 'wood', 1.4),

    // A: the market square
    B(26, 17.5, 2.6, 1.1, 1, 'stall', 0, 0), B(34, 25.8, 2.6, 1.1, 1, 'stall', 0, 1),
    B(38.5, 17, 1.1, 2.6, 1, 'stall', 0, 2), B(29, 23.5, 1.1, 2.4, 1, 'stall', 0, 1),
    B(24, 13.5, 1.5, 1.5, 1.5, 'wood'), B(35, 21, 2, 2, 0.9, 'wood'), B(35.3, 21.3, 1.2, 1.2, 1.2, 'wood', 0.9),

    // B: the dock yard
    B(25, -27.5, 6, 2.6, 2.8, 'contBlue'), B(37, -15.5, 2.6, 6, 2.8, 'contRed'),
    B(30, -19, 2, 2, 1.2, 'wood'), B(33, -25, 1.5, 1.5, 1.5, 'wood'), B(33.4, -24.7, 1, 1, 0.8, 'wood', 1.5),
    B(26, -21, 1.4, 1.4, 1.4, 'wood'),

    // the docks (south lane)
    B(-14, -27, 2, 2, 1.2, 'wood'), B(-4, -29, 1.6, 1.6, 1.6, 'wood'),
    B(10, -26, 2, 2, 0.9, 'wood'), B(10.3, -26.2, 1.2, 1.2, 1.2, 'wood', 0.9),
    B(16, -29.6, 8, 2.6, 2.8, 'contGreen'),

    // attacker spawn cover
    B(-34, 8, 2, 2, 1.2, 'wood'), B(-34, -8, 2, 2, 1.2, 'wood'),
    B(-30, 20, 4, 1, 1.2, 'concrete'), B(-30, -22, 4, 1, 1.2, 'concrete'),

    // defender side
    B(32, 0, 1, 8, 1.2, 'concrete'), B(30, 9.5, 6, 1, 1.2, 'concrete'), B(30, -10.5, 6, 1, 1.2, 'concrete'),
    B(38.5, 8.5, 2, 2, 2, 'wood'), B(38.5, -8.5, 2, 2, 2, 'wood'),
  ],
  barrels: [
    [-20, -29.6, 0], [-19.3, -29.1, 2], [-6, -27.8, 1],
    [21, -26.5, 2], [21.6, -27.1, 0], [39.5, -28, 1], [40.2, -27.3, 0],
    [-40, 14, 2], [-39.4, 14.7, 0], [40, 27, 1], [23, 27, 0],
  ],
  spawns: {
    attack: [[-37, 0], [-37, 3], [-37, -3], [-35, 6], [-35, -6], [-39, 2], [-39, -2]],
    defend: [[37, 0], [37, 3], [37, -3], [38, 5.5], [38, -5.5], [39.5, 2], [39.5, -2]],
  },
  sites: [
    { id: 'A', x: 31, z: 20.5, r: 4.5 },
    { id: 'B', x: 31, z: -22.5, r: 4.5 },
  ],
  lanes: [
    [[-32, 22], [-16, 22.5], [-6, 26.3], [6, 24.2], [18, 25.8], [28, 21], [36, 6]], // north alley
    [[-30, 3], [-16, 3.5], [-4, 7], [0, 16.5], [15, 16.8], [21, 16.5], [27, 20], [36, 4]], // market street to the plaza, then A
    [[-30, -3], [-16, -2.5], [-4, -9], [-5, -14], [-5, -24], [8, -23.5], [22, -23], [31, -22], [36, -6]], // plaza down to the docks, B
    [[-32, -25], [-20, -25], [-8, -25.5], [6, -23.5], [22, -23], [30, -21], [36, -6]], // the docks
  ],
  holds: [
    { p: [34, 24], look: [-1, -0.1] }, { p: [38, 20.5], look: [-1, 0] },
    { p: [24.5, 11.5], look: [-0.4, 1] }, { p: [23, 3], look: [-1, 0] }, { p: [23, -3], look: [-1, 0] },
    { p: [34, -26.5], look: [-1, 0.1] }, { p: [38.5, -21], look: [-1, 0] },
    { p: [24, -13.5], look: [-0.5, -1] }, { p: [20, -10], look: [-1, 0] }, { p: [27, 26.5], look: [-1, -0.2] },
  ],
  cables: [
    [-20, 6.2, 29.9, -19, 6.6, 19.1, 1.0, 1], [-12, 6.2, 29.9, -11, 6.6, 19.1, 1.1, 1],
    [-7.9, 6.5, 12, 7.9, 5.6, 12, 1.2, 1], [-7.9, 6.8, -10, 7.9, 6.1, -10, 1.0, 1],
    [-7.9, 6.5, 4, 7.9, 5.6, 9, 1.4, 1],
    [24, 6.2, 29.9, 41.9, 6.2, 14, 2.0, 1], [30, 6.2, 29.9, 41.9, 6.2, 22, 1.2, 0],
    [-20, 6.5, 7.9, -20, 6.9, -7.9, 1.2, 1], [-12, 6.5, 7.9, -12, 6.9, -7.9, 1.3, 1],
    [-41.9, 6.2, 18, -24.1, 6.6, 12, 1.6, 0],
  ],
  props: {
    planters: [[-26, 29.15], [-8, 29.15], [12, 29.15], [-41.2, 18], [-8.6, 17], [8.6, 3.5], [41.2, 12]],
    trees: [[-38, 20], [-38, -22], [40, -12]],
    lamps: [[-30, 1], [-14, 1], [8, 1], [32, 1]],
    cars: [['car2', -33, 26.9, Math.PI / 2]],
    palms: [[-26, 42, 3.4], [4, 43, 3.2], [30, 42, 3.5], [56, 10, 3.3], [-56, -6, 3.4], [56, -24, 3.0], [-56, -26, 3.2], [-36, -27.5, 2.6]],
  },
  skyline: { tower: [-28, 48] },
  decor: (k: Kit) => {
    // fountain in the plaza
    const seg = k.extra ? 40 : 20;
    k.cyl('sandDark', 0, 0, 0, 2.3, 0.7, seg);
    k.cyl('water', 0, 0.62, 0, 2.05, 0.04, seg);
    k.cyl('sand', 0, 0.6, 0, 0.32, 1.5, 14);
    k.cyl('sandDark', 0, 2.0, 0, 0.9, 0.18, seg);
    k.cyl('sand', 0, 2.15, 0, 0.14, 0.6, 10);
    k.block(-2.2, 0, -2.2, 2.2, 0.7, 2.2);
    k.block(-0.35, 0, -0.35, 0.35, 2.7, 0.35);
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
