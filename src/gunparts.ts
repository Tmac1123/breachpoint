import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

/** Gun parts drawn in code (our own): the silencer on the USP and the HK416, and the taser. */

const mat = (color: number, roughness: number, metalness: number) => new THREE.MeshStandardMaterial({ color, roughness, metalness });

/** A silencer whose thread sits at the origin, pointing down -Z. */
export function suppressor(r: number, length: number, seg: number) {
  const b = 0.0025;
  // turned profile, breech to front: a stepped collar, a long plain body, a bevelled cap with a bore
  const pts: [number, number][] = [
    [0.004, 0.006], [r * 0.72, 0.006], [r * 0.72, -0.006], [r - b, -0.006], [r, -0.0085],
    [r, -0.026], [r - 0.001, -0.027], [r - 0.001, -0.029], [r, -0.030],
    [r, -length + 0.014], [r - 0.001, -length + 0.013], [r - 0.001, -length + 0.011], [r, -length + 0.010],
    [r, -length + b], [r - b, -length], [0.0055, -length], [0.0055, -length + 0.03], [0, -length + 0.03],
  ];
  const geo = new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  geo.rotateX(Math.PI / 2); // the lathe's -Y becomes -Z
  const m = new THREE.Mesh(geo, mat(0x1d1f22, 0.5, 0.55));
  m.material.side = THREE.DoubleSide;
  m.castShadow = true;
  m.name = 'suppressor';
  m.userData.length = length;
  return m;
}

/** A pistol-sized taser: yellow shell, black grip, cartridge with two blast doors. Grip at the origin, barrel -Z. */
export function buildTaser() {
  const g = new THREE.Group(), inner = new THREE.Group();
  const yellow = mat(0xe0b414, 0.55, 0.05), black = mat(0x17181a, 0.62, 0.1), dark = mat(0x2a2c2f, 0.4, 0.4), lens = mat(0x5a0f0c, 0.15, 0.2);
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, rx = 0, rad = 0.004) => {
    const o = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(rad, w / 2.1, h / 2.1, d / 2.1)), m);
    o.position.set(x, y, z);
    o.rotation.x = rx;
    o.castShadow = true;
    inner.add(o);
  };
  add(0.034, 0.040, 0.128, 0, 0.056, -0.026, yellow, 0, 0.008); // shell
  add(0.028, 0.012, 0.112, 0, 0.079, -0.022, black); // top rail
  add(0.008, 0.010, 0.012, 0, 0.089, 0.026, black, 0, 0.002); // rear sight
  add(0.004, 0.009, 0.010, 0, 0.088, -0.068, black, 0, 0.0015); // front sight
  add(0.031, 0.096, 0.046, 0, -0.012, 0.018, black, 0.24, 0.010); // grip
  add(0.0325, 0.050, 0.030, 0, -0.012, 0.018, yellow, 0.24, 0.006); // grip panel
  add(0.036, 0.040, 0.034, 0, 0.055, -0.104, black, 0, 0.005); // cartridge
  add(0.013, 0.028, 0.004, -0.0085, 0.057, -0.122, yellow, 0, 0.001); // blast doors
  add(0.013, 0.028, 0.004, 0.0085, 0.057, -0.122, yellow, 0, 0.001);
  add(0.012, 0.010, 0.030, 0, 0.031, -0.080, dark, 0, 0.003); // laser and lamp
  add(0.006, 0.006, 0.003, 0, 0.031, -0.096, lens, 0, 0.001);
  add(0.006, 0.020, 0.007, 0, 0.022, -0.016, dark, 0.2, 0.002); // trigger
  add(0.008, 0.004, 0.044, 0, 0.004, -0.028, black, 0, 0.0018); // guard: under, front
  add(0.008, 0.030, 0.004, 0, 0.018, -0.049, black, 0.12, 0.0018);
  g.add(inner);
  return { g, muzzle: new THREE.Vector3(0, 0.057, -0.126) };
}
