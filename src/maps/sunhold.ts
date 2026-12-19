import * as THREE from 'three';
import { B, type Kit, type MapDef } from './types';

/**
 * "Sunhold": an original three-lane sun-baked town. Attackers spawn west, defenders east.
 * Everything is boxes so collision, line of sight and navigation stay cheap.
 */
const MAP = { minX: -44, maxX: 44, minZ: -30, maxZ: 30 };
const TEX_SAND = 4;

const OLD_CABLES: [number, number, number, number, number][] = [[-20, 29.9, 10.5, 1.0, 1], [2, 29.9, 10.5, 1.2, 0], [20, 29.9, 10.5, 0.8, 1], [-14, -29.9, -10.5, 1.1, 1], [12, -29.9, -10.5, 0.9, 0], [32, -29.9, 29.9, 2.2, 1], [-34, 29.9, -29.9, 2.6, 0], [8, 29.9, 10.5, 1.4, 0], [-26, -29.9, -10.5, 1.0, 0], [26, 29.9, 10.5, 1.3, 0], [-2, -29.9, -10.5, 1.5, 0]];

export const SUNHOLD: MapDef = {
  id: 'sunhold',
  name: 'Sunhold',
  blurb: 'Three sun-baked lanes between sandstone houses. Long sightlines, fast rotations.',
  accent: '#e2b567',
  ambience: { bell: [-30, 22, 52] },
  bounds: MAP,
  houseMats: ['sand', 'cream', 'red', 'sand', 'cream'],
  defs: [
    // outer walls (rows of houses)
    B(0, MAP.maxZ + 0.5, 90, 1, 7.5, 'outer'),
    B(0, MAP.minZ - 0.5, 90, 1, 7.5, 'outer'),
    B(MAP.maxX + 0.5, 0, 1, 62, 7.5, 'outer'),
    B(MAP.minX - 0.5, 0, 1, 62, 7.5, 'outer'),
    // lane dividers (gap in the middle links the lanes)
    B(-15, 10, 22, 1, 5, 'brick'), B(15, 10, 22, 1, 5, 'brick'),
    B(-15, -10, 22, 1, 5, 'brick'), B(15, -10, 22, 1, 5, 'brick'),
    // mid
    B(0, 0, 6, 7, 3, 'concrete'),
    // spawn gates: block spawn-to-spawn sightlines
    B(-27, 0, 1, 10, 3.5, 'concrete'), B(27, 0, 1, 10, 3.5, 'concrete'),
    B(-10, 3, 1.6, 1.6, 0.8, 'wood'), B(-10, 3, 1, 1, 0.8, 'wood', 0.8),
    B(10, -3, 1.6, 1.6, 0.8, 'wood'), B(10, -3, 1, 1, 0.8, 'wood', 0.8),
    B(-18, -5, 3, 1.2, 1.2, 'concrete'), B(18, 5, 3, 1.2, 1.2, 'concrete'),
    B(0, 7.5, 1.4, 1.4, 1.4, 'wood'), B(0, -7.5, 1.4, 1.4, 1.4, 'wood'),
    // north lane
    B(-14, 22, 6, 6, 4, 'contGreen'),
    B(-22, 14, 1.5, 1.5, 1.5, 'wood'),
    B(-4, 16, 2, 2, 0.8, 'wood'), B(-3.4, 16.4, 1.2, 1.2, 1.2, 'wood', 0.8),
    B(6, 25, 10, 2.6, 2.8, 'contRed'),
    B(13, 16, 3, 7, 4, 'contBlue'),
    B(22, 22, 1.5, 1.5, 1.5, 'wood'), B(22, 20.5, 1.5, 1.5, 0.8, 'wood'),
    // south lane
    B(-20, -20, 4, 9, 4, 'contRed'),
    B(-8, -14, 1.5, 1.5, 1.5, 'wood'), B(-6.5, -14, 1.5, 1.5, 0.8, 'wood'),
    B(-2, -24, 2.6, 8, 2.8, 'contBlue'),
    B(10, -18, 2, 2, 0.8, 'wood'), B(10.5, -18.4, 1.2, 1.2, 1.2, 'wood', 0.8),
    B(18, -24, 8, 3, 3, 'contGreen'),
    B(24, -14, 1.5, 1.5, 1.5, 'wood'),
    // attacker spawn cover
    B(-34, 6, 2, 2, 1.2, 'wood'), B(-34, -6, 2, 2, 1.2, 'wood'),
    B(-30, 18, 4, 1, 1.2, 'concrete'), B(-30, -18, 4, 1, 1.2, 'concrete'),
    // defender side: low walls and stacks they hold behind
    B(32, 0, 1, 8, 1.2, 'concrete'),
    B(30, 16, 1, 6, 1.2, 'concrete'), B(30, -16, 1, 6, 1.2, 'concrete'),
    B(38, 10, 2, 2, 2, 'wood'), B(38, -10, 2, 2, 2, 'wood'),
    B(28, 26, 2.6, 6, 2.8, 'contBlue'), B(28, -26, 2.6, 6, 2.8, 'contRed'),
  ],
  barrels: [
    [-8, 27.2, 0], [-7.3, 27.7, 1], [-8.7, 27.8, 0],
    [4, -27.2, 2], [4.7, -26.7, 2],
    [-6, -7.6, 1], [-5.3, -8.2, 0],
    [40, 16, 0], [40.7, 16.6, 2], [41, -17, 1], [24.5, 27.4, 0],
    [-41, 14, 2], [-40.4, 14.7, 0], [-41, -15, 1],
  ],
  spawns: {
    attack: [[-40, 0], [-40, 3], [-40, -3], [-38, 6.5], [-38, -6.5], [-42, 2], [-42, -2]],
    defend: [[40, 0], [40, 3], [40, -3], [41, 6], [41, -6], [42, 2], [42, -2]],
  },
  sites: [
    { id: 'A', x: 35, z: 19.5, r: 4.5 },
    { id: 'B', x: 35, z: -19.5, r: 4.5 },
  ],
  lanes: [
    [[-30, 20], [-6, 18], [18, 22], [34, 20], [38, 6]], // north
    [[-24, 6], [-12, -2], [0, 5.1], [12, 2], [24, 6], [38, 0]], // mid
    [[-30, -20], [-10, -22], [8, -20], [22, -18], [34, -20], [38, -6]], // south
  ],
  holds: [
    { p: [34, 3], look: [-1, 0] }, { p: [34, -3], look: [-1, 0] },
    { p: [32, 18], look: [-1, 0] }, { p: [36, 22], look: [-1, -0.2] },
    { p: [32, -18], look: [-1, 0] }, { p: [36, -22], look: [-1, 0.2] },
    { p: [24, 6], look: [-1, 0] }, { p: [24, -6], look: [-1, 0] },
    { p: [20, 14], look: [-1, 0] }, { p: [20, -14], look: [-1, 0] },
  ],
  cables: OLD_CABLES.map(([x, zA, zB, sag, lit]) => {
    const wall = Math.abs(zB) < 11;
    return [x, 6.2, zA, wall ? x + 1 : x + 2, wall ? 5.0 : 6.2, zB, sag, lit as 0 | 1];
  }),
  props: {
    planters: [[-20, 29.15], [-2, 29.15], [16, 29.15], [-18, -29.15], [2, -29.15], [43.2, 20], [-43.2, -22], [-26, 8.7], [26, -8.7]],
    trees: [[-40, 21], [-40, -21], [41, 22.5], [41, -22.5]],
    lamps: [[-30, 1], [-10, 1], [30, 1], [-30, -1], [-6, -1], [16, -1], [34, -1]],
    cars: [['car1', -24, 27.05, Math.PI / 2], ['car2', -12, -27.2, -Math.PI / 2 + 0.06]],
    palms: [[-30, 40, 3.4], [-4, 41, 3.0], [24, 40, 3.6], [-16, -41, 3.2], [12, -40, 3.5], [36, -41, 3.0], [55, 12, 3.4], [-55, -8, 3.3]],
  },
  skyline: { tower: [-30, 52], dome: [30, -56] },
  decor: (k: Kit) => {
    // arches over the mid connectors (gap x -4..4 in the lane walls)
    for (const z of [10, -10]) {
      const s = new THREE.Shape();
      s.moveTo(-4, 1.8); s.lineTo(4, 1.8); s.lineTo(4, 0);
      s.absellipse(0, 0, 4, 1.25, 0, Math.PI, false);
      s.lineTo(-4, 1.8);
      const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: k.extra ? 32 : 16 });
      const uv = g.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / TEX_SAND, uv.getY(i) / TEX_SAND);
      g.translate(0, 3.2, z - 0.5);
      k.push('sand', g);
      k.boxC('sandDark', 0, 5.1, z, 8.3, 0.2, 1.2);
      k.block(-4, 4.45, z - 0.5, 4, 5, z + 0.5);
    }
    // balcony on a south house
    const f = k.facades.find((q) => q.axis === 'z' && q.out > 0 && q.m === 'cream' && q.floors === 3);
    if (f) {
      const zf = f.face;
      const x0 = (f.a0 + f.a1) / 2 - 2;
      k.box('sandDark', x0, 3.4, zf, 4, 0.15, 1.1);
      for (let x = x0 + 0.1; x <= x0 + 3.9; x += 0.25) k.box('iron', x, 3.55, zf + 1.0, 0.03, 1.0, 0.03);
      k.box('iron', x0, 4.53, zf + 0.98, 4, 0.05, 0.06);
    }
    // scaffolding on a north house
    const zf = MAP.maxZ, xs = 10, xe = 22, curb = 0.22;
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
  },
};
