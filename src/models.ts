import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Team } from './agent';

/**
 * Procedural low-poly soldier and weapon models. Placeholder until real models
 * (Meshy or CC0) are dropped in; shapes are kept close to human proportions so
 * hitboxes still line up.
 */

const PALETTE: Record<Team, { cloth: number; vest: number; accent: number; helmet: number }> = {
  attack: { cloth: 0x2c3c55, vest: 0x31517f, accent: 0x4f8dff, helmet: 0x26354d },
  defend: { cloth: 0x6b5a43, vest: 0xa0673a, accent: 0xff8a3d, helmet: 0x5e4b36 },
};

const shared = {
  skin: new THREE.MeshStandardMaterial({ color: 0xb98663, roughness: 0.7 }),
  boot: new THREE.MeshStandardMaterial({ color: 0x1d1b19, roughness: 0.8 }),
  glove: new THREE.MeshStandardMaterial({ color: 0x24221f, roughness: 0.85 }),
  gun: new THREE.MeshStandardMaterial({ color: 0x232527, roughness: 0.4, metalness: 0.75 }),
  gunPoly: new THREE.MeshStandardMaterial({ color: 0x1a1a1b, roughness: 0.7, metalness: 0.1 }),
  wood: new THREE.MeshStandardMaterial({ color: 0x6a4527, roughness: 0.6 }),
  lens: new THREE.MeshStandardMaterial({ color: 0x0a1a22, roughness: 0.05, metalness: 0.9, emissive: 0x08202a }),
  goggle: new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.1, metalness: 0.6 }),
};

const teamMats = new Map<Team, Record<'cloth' | 'vest' | 'accent' | 'helmet', THREE.MeshStandardMaterial>>();
function mats(team: Team) {
  if (!teamMats.has(team)) {
    const p = PALETTE[team];
    teamMats.set(team, {
      cloth: new THREE.MeshStandardMaterial({ color: p.cloth, roughness: 0.9 }),
      vest: new THREE.MeshStandardMaterial({ color: p.vest, roughness: 0.75 }),
      accent: new THREE.MeshStandardMaterial({ color: p.accent, roughness: 0.5, emissive: p.accent, emissiveIntensity: 0.35 }),
      helmet: new THREE.MeshStandardMaterial({ color: p.helmet, roughness: 0.55, metalness: 0.2 }),
    });
  }
  return teamMats.get(team)!;
}

/** Merge several transformed primitives into one geometry. */
function merged(parts: [THREE.BufferGeometry, number, number, number, number?, number?, number?][]) {
  const list = parts.map(([g, x, y, z, rx = 0, ry = 0, rz = 0]) => {
    const c = g.index ? g.toNonIndexed() : g.clone();
    c.rotateX(rx); c.rotateY(ry); c.rotateZ(rz);
    c.translate(x, y, z);
    c.deleteAttribute('uv');
    return c;
  });
  return mergeGeometries(list)!;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 3, 8);
const cyl = (r: number, h: number, s = 10) => new THREE.CylinderGeometry(r, r, h, s);

/** Rifle geometry, pointing down -Z, origin at grip. Returns parts by material. */
function rifleParts() {
  return {
    metal: merged([
      [box(0.07, 0.09, 0.42), 0, 0.03, -0.12], // receiver
      [cyl(0.018, 0.36), 0, 0.045, -0.5, Math.PI / 2], // barrel
      [cyl(0.028, 0.07), 0, 0.045, -0.69, Math.PI / 2], // muzzle brake
      [box(0.02, 0.025, 0.3), 0, 0.09, -0.12], // top rail
      [box(0.012, 0.05, 0.012), 0, 0.1, -0.33], // front sight post
      [box(0.025, 0.03, 0.03), 0, 0.105, -0.06], // optic mount
      [box(0.05, 0.045, 0.1), 0, 0.14, -0.06], // red-dot housing
    ]),
    poly: merged([
      [box(0.075, 0.08, 0.26), 0, 0.03, -0.38], // handguard
      [box(0.045, 0.16, 0.075), 0, -0.07, -0.16, 0.25], // magazine
      [box(0.045, 0.1, 0.05), 0, -0.05, 0.02, -0.3], // grip
      [box(0.055, 0.09, 0.24), 0, 0.0, 0.2], // stock
      [box(0.06, 0.12, 0.04), 0, -0.02, 0.32], // butt
    ]),
  };
}

function pistolParts() {
  return {
    metal: merged([
      [box(0.04, 0.05, 0.2), 0, 0.05, -0.06], // slide
      [cyl(0.012, 0.03), 0, 0.05, -0.17, Math.PI / 2],
    ]),
    poly: merged([
      [box(0.036, 0.11, 0.05), 0, -0.02, 0.01, -0.2], // grip
      [box(0.03, 0.02, 0.07), 0, 0.01, -0.06], // frame/trigger guard
    ]),
  };
}

let rifleGeo: ReturnType<typeof rifleParts> | null = null;
let pistolGeo: ReturnType<typeof pistolParts> | null = null;
export function gunMeshes(kind: 'rifle' | 'pistol'): THREE.Group {
  const p = kind === 'rifle' ? (rifleGeo ??= rifleParts()) : (pistolGeo ??= pistolParts());
  const g = new THREE.Group();
  g.add(new THREE.Mesh(p.metal, shared.gun), new THREE.Mesh(p.poly, shared.gunPoly));
  if (kind === 'rifle') {
    const lens = new THREE.Mesh(new THREE.PlaneGeometry(0.04, 0.035), shared.lens);
    lens.position.set(0, 0.14, -0.009);
    g.add(lens);
  }
  return g;
}

// soldier geometry is shared by every bot of every team
let soldierGeo: Record<string, THREE.BufferGeometry> | null = null;
function soldierGeometry() {
  if (soldierGeo) return soldierGeo;
  const thigh = merged([[cap(0.085, 0.3), 0, -0.2, 0]]);
  const shin = merged([[cap(0.075, 0.32), 0, -0.2, 0]]);
  soldierGeo = {
    thigh, shin,
    knee: merged([[box(0.13, 0.12, 0.06), 0, -0.02, -0.07]]),
    boot: merged([[box(0.13, 0.1, 0.26), 0, -0.4, -0.04]]),
    hips: merged([[box(0.34, 0.2, 0.22), 0, 0, 0]]),
    torso: merged([[cap(0.17, 0.22), 0, 0, 0]]),
    vest: merged([
      [box(0.38, 0.38, 0.27), 0, 0.02, 0],
      [box(0.08, 0.11, 0.05), -0.1, -0.06, -0.15], [box(0.08, 0.11, 0.05), 0, -0.06, -0.15], [box(0.08, 0.11, 0.05), 0.1, -0.06, -0.15], // pouches
      [box(0.28, 0.32, 0.12), 0, 0.04, 0.19], // backpack
    ]),
    collar: merged([[cyl(0.08, 0.08), 0, 0, 0]]),
    head: merged([[new THREE.SphereGeometry(0.115, 12, 10), 0, 0, 0]]),
    helmet: merged([
      [new THREE.SphereGeometry(0.135, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), 0, 0.02, 0.005],
      [box(0.2, 0.02, 0.06), 0, 0.03, -0.12], // brim
    ]),
    goggles: merged([[box(0.2, 0.05, 0.05), 0, 0.03, -0.1]]),
    upperArm: merged([[cap(0.06, 0.2), 0, -0.14, 0]]),
    foreArm: merged([[cap(0.05, 0.2), 0, -0.13, 0]]),
    hand: merged([[box(0.07, 0.08, 0.09), 0, -0.27, 0]]),
    band: merged([[cyl(0.066, 0.05), 0, -0.1, 0]]),
  };
  return soldierGeo;
}

export interface SoldierModel {
  root: THREE.Group;
  body: THREE.Group; // crouch offset
  upper: THREE.Group; // rotates with aim pitch
  legL: THREE.Group; legR: THREE.Group;
  kneeL: THREE.Group; kneeR: THREE.Group;
  muzzle: THREE.Object3D;
  rifle: THREE.Group;
  pistol: THREE.Group;
}

export function buildSoldier(team: Team): SoldierModel {
  const G = soldierGeometry();
  const M = mats(team);
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    return o;
  };
  const root = new THREE.Group();
  root.rotation.order = 'YXZ'; // yaw first so death falls are relative to facing
  const body = new THREE.Group();
  root.add(body);

  const leg = (x: number) => {
    const hip = new THREE.Group();
    hip.position.set(x, 0.92, 0);
    hip.add(mesh(G.thigh, M.cloth));
    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0);
    knee.add(mesh(G.shin, M.cloth), mesh(G.knee, shared.boot), mesh(G.boot, shared.boot));
    hip.add(knee);
    body.add(hip);
    return { hip, knee };
  };
  const L = leg(-0.1), R = leg(0.1);
  body.add(mesh(G.hips, M.cloth, 0, 0.95, 0));

  const upper = new THREE.Group(); // pivot at the waist
  upper.position.set(0, 1.02, 0);
  body.add(upper);
  upper.add(mesh(G.torso, M.cloth, 0, 0.27, 0), mesh(G.vest, M.vest, 0, 0.3, 0));
  upper.add(mesh(G.collar, M.cloth, 0, 0.53, 0));
  const headG = new THREE.Group();
  headG.position.set(0, 0.64, 0);
  headG.add(mesh(G.head, shared.skin), mesh(G.helmet, M.helmet), mesh(G.goggles, shared.goggle));
  upper.add(headG);

  // arms posed holding the rifle at the shoulder
  const arm = (x: number, upRot: [number, number, number], foreRot: [number, number, number], band: boolean) => {
    const sh = new THREE.Group();
    sh.position.set(x, 0.45, 0);
    sh.rotation.set(...upRot);
    sh.add(mesh(G.upperArm, M.cloth));
    if (band) sh.add(mesh(G.band, M.accent));
    const el = new THREE.Group();
    el.position.set(0, -0.28, 0);
    el.rotation.set(...foreRot);
    el.add(mesh(G.foreArm, M.cloth), mesh(G.hand, shared.glove));
    sh.add(el);
    upper.add(sh);
  };
  arm(0.22, [0.5, 0, 0.15], [1.25, 0, 0], true);
  arm(-0.22, [1.0, 0.35, -0.2], [0.75, 0, 0], true);

  const rifle = gunMeshes('rifle');
  rifle.position.set(0.12, 0.36, -0.32);
  rifle.scale.setScalar(1.1);
  rifle.traverse((o) => (o.castShadow = true));
  const pistol = gunMeshes('pistol');
  pistol.position.set(0.05, 0.38, -0.5);
  pistol.scale.setScalar(1.2);
  pistol.visible = false;
  upper.add(rifle, pistol);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0.12, 0.41, -1.1);
  upper.add(muzzle);

  return { root, body, upper, legL: L.hip, legR: R.hip, kneeL: L.knee, kneeR: R.knee, muzzle, rifle, pistol };
}

/** First-person arms + guns. */
export function buildViewmodel(team: Team) {
  const M = mats(team);
  const sleeveGeo = cap(0.045, 0.34);
  const gloveGeo = box(0.07, 0.06, 0.1);
  const arm = (gloveAt: [number, number, number], from: [number, number, number]) => {
    const g = new THREE.Group();
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...gloveAt);
    const sleeve = new THREE.Mesh(sleeveGeo, M.cloth);
    sleeve.position.copy(a).lerp(b, 0.5);
    sleeve.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const band = new THREE.Mesh(cyl(0.05, 0.04), M.accent);
    band.position.copy(a).lerp(b, 0.25);
    band.quaternion.copy(sleeve.quaternion);
    const glove = new THREE.Mesh(gloveGeo, shared.glove);
    glove.position.copy(b);
    glove.quaternion.copy(sleeve.quaternion);
    g.add(sleeve, band, glove);
    return g;
  };
  const neon = new THREE.MeshStandardMaterial({ color: 0xff6a00, emissive: 0xff4a00, emissiveIntensity: 1.3, roughness: 0.4 });
  const trim = (parts: [number, number, number, number, number, number, number?][]) =>
    new THREE.Mesh(merged(parts.map(([w, h, d, x, y, z, rx]) => [box(w, h, d), x, y, z, rx ?? 0] as [THREE.BufferGeometry, number, number, number, number])), neon);
  const rifle = new THREE.Group();
  rifle.add(gunMeshes('rifle'));
  rifle.add(trim([
    [0.074, 0.008, 0.42, 0, 0.074, -0.12], [0.074, 0.008, 0.42, 0, -0.014, -0.12], // receiver edges
    [0.079, 0.008, 0.26, 0, 0.07, -0.38], [0.079, 0.008, 0.26, 0, -0.01, -0.38], // handguard edges
    [0.049, 0.16, 0.008, 0, -0.07, -0.2, 0.25], // mag spine
    [0.059, 0.008, 0.24, 0, 0.045, 0.2], // stock top
  ]));
  rifle.add(arm([0, -0.06, 0.02], [0.12, -0.3, 0.42])); // right hand on grip
  rifle.add(arm([-0.01, -0.02, -0.36], [-0.2, -0.32, 0.1])); // left hand on handguard
  const pistol = new THREE.Group();
  pistol.add(gunMeshes('pistol'));
  pistol.add(trim([[0.044, 0.006, 0.2, 0, 0.076, -0.06], [0.044, 0.006, 0.2, 0, 0.024, -0.06]]));
  pistol.add(arm([0, -0.06, 0.03], [0.1, -0.3, 0.42]));
  pistol.add(arm([-0.03, -0.07, 0.02], [-0.18, -0.32, 0.38]));
  return { rifle, pistol };
}
