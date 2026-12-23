import type { MapDef } from './maps/types';

/**
 * Menu and loading-screen helpers. The map "plans" are drawn straight from each map's
 * block data, so the picture always matches the real layout.
 */

const COL = {
  ground: '#16283f',
  water: '#123a52',
  house: '#e9e2d4',
  wall: '#c9bfae',
  low: '#8796a8',
  route: 'rgba(244,239,230,0.32)',
  site: '#ff8a3d',
  attack: '#4f8dff',
  defend: '#ff8a3d',
};

/**
 * Draw a top-down plan of a map. `t` (0..1) reveals it in order: ground, blocks, routes, marks,
 * which is how the loading screen "draws itself" as files arrive.
 */
export function drawPlan(cv: HTMLCanvasElement, def: MapDef, t = 1) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = cv.clientWidth || cv.width, ch = cv.clientHeight || cv.height;
  if (cv.width !== Math.round(cw * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
  const g = cv.getContext('2d')!;
  const W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  const { minX, maxX, minZ, maxZ } = def.bounds;
  const pad = 0.06;
  const s = Math.min((W * (1 - 2 * pad)) / (maxX - minX), (H * (1 - 2 * pad)) / (maxZ - minZ));
  const ox = (W - (maxX - minX) * s) / 2, oy = (H - (maxZ - minZ) * s) / 2;
  // north up: world +z is up the screen
  const X = (x: number) => ox + (x - minX) * s;
  const Y = (z: number) => oy + (maxZ - z) * s;
  const k = (a: number, b: number) => Math.max(0, Math.min(1, (t - a) / (b - a)));

  // ground
  g.globalAlpha = k(0, 0.15);
  g.fillStyle = COL.ground;
  g.fillRect(X(minX), Y(maxZ), (maxX - minX) * s, (maxZ - minZ) * s);
  if (def.harbor) {
    g.fillStyle = COL.water;
    g.fillRect(X(minX) - 4 * s, Y(minZ), (maxX - minX + 8) * s, H - Y(minZ));
    g.strokeStyle = 'rgba(244,239,230,0.18)';
    g.lineWidth = Math.max(1, s * 0.15);
    for (let i = 1; i < 4; i++) {
      g.beginPath();
      for (let x = minX - 4; x <= maxX + 4; x += 2) {
        const y = Y(minZ) + i * 2.2 * s + Math.sin(x * 0.7 + i) * s * 0.35;
        if (x === minX - 4) g.moveTo(X(x), y); else g.lineTo(X(x), y);
      }
      g.stroke();
    }
  }
  if (def.terrain) {
    const t = def.terrain;
    const area = (list: { x0: number; z0: number; x1: number; z1: number }[], c: string) => { g.fillStyle = c; for (const r of list) g.fillRect(X(Math.max(r.x0, minX)), Y(Math.min(r.z1, maxZ)), (Math.min(r.x1, maxX) - Math.max(r.x0, minX)) * s, (Math.min(r.z1, maxZ) - Math.max(r.z0, minZ)) * s); };
    area(t.low, 'rgba(0,0,0,0.22)'); area(t.wet, COL.water);
    // steps drawn as treads
    g.fillStyle = 'rgba(244,239,230,0.2)';
    for (const r of t.stairs) for (let i = 0; i < 6; i += 2) {
      const f = (r.dx ? r.x1 - r.x0 : r.z1 - r.z0) / 6;
      if (r.dx) g.fillRect(X(r.x0 + i * f), Y(r.z1), f * s, (r.z1 - r.z0) * s); else g.fillRect(X(r.x0), Y(r.z1 - i * f), (r.x1 - r.x0) * s, f * s);
    }
  }
  // blocks, biggest first so crates sit on top
  const blocks = def.defs.filter((b) => b.m !== 'quay').slice().sort((a, b) => b.w * b.d - a.w * a.d);
  const shown = Math.floor(blocks.length * k(0.1, 0.6));
  g.globalAlpha = 1;
  for (let i = 0; i < shown; i++) {
    const b = blocks[i];
    const tall = b.m === 'outer' || b.m === 'house' || b.h >= 4;
    g.fillStyle = tall ? COL.house : b.h >= 2.5 ? COL.wall : COL.low;
    g.globalAlpha = (def.terrain?.floorAt(b.x, b.z) ?? 0) < (b.y ?? 0) - 1 ? 0.45 : 1; // built over the water
    let x0 = b.x - b.w / 2, z1 = b.z + b.d / 2, w = b.w, d = b.d;
    if (b.m === 'outer') { // draw the house rows as a thick band inside the edge
      const long = b.w > b.d;
      if (long) { d = 1.6; z1 = b.z > 0 ? maxZ : minZ + 1.6; } else { w = 1.6; x0 = b.x > 0 ? maxX - 1.6 : minX; }
    }
    g.fillRect(X(x0), Y(z1), w * s, d * s);
  }
  g.globalAlpha = 1;
  // routes
  const rt = k(0.55, 0.85);
  if (rt > 0) {
    g.strokeStyle = COL.route;
    g.lineWidth = Math.max(1, s * 0.28);
    g.setLineDash([s * 1.2, s * 1.1]);
    g.lineCap = 'round';
    for (const lane of def.lanes) {
      g.beginPath();
      const n = Math.max(2, Math.ceil(lane.length * rt));
      lane.slice(0, n).forEach(([x, z], i) => (i ? g.lineTo(X(x), Y(z)) : g.moveTo(X(x), Y(z))));
      g.stroke();
    }
    g.setLineDash([]);
  }
  // spawns and sites
  const mk = k(0.8, 1);
  if (mk > 0) {
    g.globalAlpha = mk;
    const spawn = (pts: [number, number][], col: string) => {
      let x = 0, z = 0;
      for (const p of pts) { x += p[0] / pts.length; z += p[1] / pts.length; }
      g.fillStyle = col;
      g.globalAlpha = mk * 0.28;
      g.fillRect(X(x - 3), Y(z + 7), 6 * s, 14 * s);
      g.globalAlpha = mk;
      g.beginPath(); g.arc(X(x), Y(z), s * 1.3, 0, Math.PI * 2); g.fill();
    };
    spawn(def.spawns.attack, COL.attack);
    spawn(def.spawns.defend, COL.defend);
    for (const site of def.sites) {
      g.strokeStyle = COL.site;
      g.lineWidth = Math.max(1.5, s * 0.35);
      g.setLineDash([s * 1.1, s * 0.6]);
      g.beginPath(); g.arc(X(site.x), Y(site.z), site.r * s, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.fillStyle = COL.site;
      g.font = `700 ${Math.round(s * 4.2)}px 'Chakra Petch', sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(site.id, X(site.x), Y(site.z) + s * 0.2);
    }
    g.globalAlpha = 1;
  }
}

const TIPS = [
  'Hold <b>Shift</b> to walk. Moving slower keeps your shots tighter.',
  'Crouch with <b>C</b> in a long fight: crouching tightens your spread.',
  'A smoke puts out fire, and fire can\'t burn inside a smoke.',
  'Turn away from a flashbang before it pops and it barely blinds you.',
  'A defuse kit cuts the defuse from 10 seconds to 5.',
  'The knife hits far harder from behind. Right click for a heavy stab.',
  'Rounds you lose still pay. Save money on a bad round and buy rifles on the next.',
  'A rifle headshot usually wins the fight in one hit.',
  'Press <b>Q</b> to swap back to your last weapon.',
];
let tipI = Math.floor(Math.random() * TIPS.length);
export function nextTip() {
  tipI = (tipI + 1) % TIPS.length;
  return TIPS[tipI];
}
