/**
 * Quality lab: one sunny sandstone street rendered at quality tiers 1..6.
 * Open /lab/quality.html?t=N. Used only to make reference screenshots; the game does not load it.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { SSRPass } from 'three/examples/jsm/postprocessing/SSRPass.js';

const T = Number(new URLSearchParams(location.search).get('t') || 1);

const Q = {
  pbr: T >= 2,
  tex: [256, 256, 1024, 1024, 1024, 2048, 2048][T],
  detail: T >= 3,
  extra: T >= 5,
  shadow: [0, 2048, 2048, 4096, 4096, 4096, 8192][T],
  ratio: [1, 1, 1, 1, 1, 1.5, 2][T],
  sky: T >= 3,
  post: T >= 4,
  aoSamples: T >= 6 ? 32 : T >= 5 ? 16 : 12,
  ssr: T >= 6,
  lanterns: T >= 6,
};

// ---------------------------------------------------------------- noise
function hash(x: number, y: number, s: number) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, y: number, px: number, py: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px;
  const y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py;
  const a = hash(x0, y0, s), b = hash(x1, y0, s), c = hash(x0, y1, s), d = hash(x1, y1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Tileable fbm over u,v in [0,1). */
function fbm(u: number, v: number, fx: number, fy: number, oct: number, s: number) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(u * fx, v * fy, fx, fy, s + i * 17);
    norm += amp; fx *= 2; fy *= 2; amp *= 0.5;
  }
  return sum / norm;
}
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------- procedural textures
interface Px { r: number; g: number; b: number; h: number; ro: number }
type Gen = (u: number, v: number, o: Px) => void;

interface TexSet { map: THREE.Texture; normal?: THREE.Texture; rough?: THREE.Texture }

function dataTex(data: Uint8Array, size: number, srgb: boolean) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = Q.pbr ? 8 : 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function makeTex(size: number, gen: Gen, normalStrength: number): TexSet {
  const n = size * size;
  const col = new Uint8Array(n * 4), h = new Float32Array(n), ro = new Float32Array(n);
  const o: Px = { r: 0, g: 0, b: 0, h: 0, ro: 0.8 };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      o.h = 0.5; o.ro = 0.85;
      gen(x / size, y / size, o);
      const i = y * size + x;
      col[i * 4] = Math.min(255, Math.max(0, o.r * 255));
      col[i * 4 + 1] = Math.min(255, Math.max(0, o.g * 255));
      col[i * 4 + 2] = Math.min(255, Math.max(0, o.b * 255));
      col[i * 4 + 3] = 255;
      h[i] = o.h; ro[i] = o.ro;
    }
  }
  const set: TexSet = { map: dataTex(col, size, true) };
  if (!Q.pbr) return set;
  const nm = new Uint8Array(n * 4), rm = new Uint8Array(n * 4);
  const k = normalStrength * size / 256;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const l = h[y * size + ((x - 1 + size) % size)], r = h[y * size + ((x + 1) % size)];
      const d = h[((y - 1 + size) % size) * size + x], u = h[((y + 1) % size) * size + x];
      let nx = (l - r) * k, ny = (d - u) * k, nz = 1;
      const len = Math.hypot(nx, ny, nz); nx /= len; ny /= len; nz /= len;
      nm[i * 4] = (nx * 0.5 + 0.5) * 255; nm[i * 4 + 1] = (ny * 0.5 + 0.5) * 255; nm[i * 4 + 2] = (nz * 0.5 + 0.5) * 255; nm[i * 4 + 3] = 255;
      rm[i * 4] = 0; rm[i * 4 + 1] = Math.min(255, ro[i] * 255); rm[i * 4 + 2] = 0; rm[i * 4 + 3] = 255;
    }
  }
  set.normal = dataTex(nm, size, false);
  set.rough = dataTex(rm, size, false);
  return set;
}

/** Big ashlar sandstone blocks, 4 rows x 2 blocks per tile. */
const sandstone = (tint: [number, number, number], seed: number): Gen => (u, v, o) => {
  const rows = 4, cols = 2;
  const row = Math.floor(v * rows), fy = v * rows - row;
  const cx = u * cols + (row % 2) * 0.5, col = Math.floor(cx), fx = cx - col;
  const id = hash(((col % cols) + cols) % cols, row, seed);
  const n = fbm(u, v, 6, 6, 5, seed + 1);
  const fine = fbm(u, v, 48, 48, 2, seed + 3);
  const wob = (fbm(u, v, 24, 24, 2, seed + 5) - 0.5) * 0.02;
  const dEdge = Math.min(Math.min(fx, 1 - fx) / cols, Math.min(fy, 1 - fy) / rows) + wob;
  const block = sstep(0.004, 0.014, dEdge);
  const pit = sstep(0.62, 0.7, fbm(u, v, 20, 20, 3, seed + 7));
  const shade = (0.86 + 0.22 * id) * (0.86 + 0.28 * n) * (1 - 0.18 * pit) * (0.95 + 0.1 * fine);
  o.r = mix(0.62, tint[0] * shade, block);
  o.g = mix(0.55, tint[1] * shade, block);
  o.b = mix(0.44, tint[2] * shade, block);
  o.h = block * (0.7 + 0.3 * n) - pit * 0.15 + fine * 0.08;
  o.ro = 0.78 + 0.18 * fine;
};

/** Painted plaster with patches where it fell off and shows brick. */
const plaster = (c: [number, number, number], seed: number): Gen => (u, v, o) => {
  const n = fbm(u, v, 4, 4, 5, seed);
  const fine = fbm(u, v, 64, 64, 2, seed + 2);
  const m = fbm(u, v, 3, 3, 5, seed + 4);
  const patch = sstep(0.64, 0.665, m);
  const streak = fbm(u, v, 12, 2, 3, seed + 6);
  const s = (0.9 + 0.18 * n) * (0.97 + 0.06 * fine) * (1 - 0.12 * sstep(0.55, 0.8, streak));
  // brick under the plaster
  const br = 24, bc = 8;
  const row = Math.floor(v * br), fy = v * br - row;
  const bx = u * bc + (row % 2) * 0.5, fx = bx - Math.floor(bx);
  const mortar = sstep(0.04, 0.09, Math.min(fy, 1 - fy)) * sstep(0.015, 0.035, Math.min(fx, 1 - fx));
  const bid = hash(Math.floor(bx) % bc, row, seed + 9);
  const bs = (0.8 + 0.3 * bid) * mortar + 0.55 * (1 - mortar);
  o.r = mix(c[0] * s, 0.74 * bs, patch);
  o.g = mix(c[1] * s, 0.56 * bs, patch);
  o.b = mix(c[2] * s, 0.42 * bs, patch);
  o.h = mix(0.75 + 0.06 * n + 0.03 * fine, 0.35 * mortar + 0.1, patch);
  o.ro = mix(0.88, 0.92, patch);
};

/** Square stone floor slabs, 2x2 per tile, with wear and cracks. */
const slabs: Gen = (u, v, o) => {
  const k = 2;
  const ix = Math.floor(u * k), iy = Math.floor(v * k);
  const fx = u * k - ix, fy = v * k - iy;
  const id = hash(ix, iy, 31);
  const wob = (fbm(u, v, 16, 16, 2, 33) - 0.5) * 0.012;
  const d = Math.min(Math.min(fx, 1 - fx), Math.min(fy, 1 - fy)) / k + wob;
  const slab = sstep(0.004, 0.012, d);
  const n = fbm(u, v, 8, 8, 5, 35);
  const fine = fbm(u, v, 64, 64, 2, 37);
  const crack = sstep(0.006, 0.0, Math.abs(fbm(u, v, 5, 5, 4, 39) - 0.5)) * sstep(0.5, 0.65, fbm(u, v, 3, 3, 2, 41));
  const s = (0.84 + 0.2 * id) * (0.88 + 0.24 * n) * (0.95 + 0.1 * fine) * (1 - 0.45 * crack);
  o.r = mix(0.46, 0.76 * s, slab);
  o.g = mix(0.40, 0.66 * s, slab);
  o.b = mix(0.32, 0.52 * s, slab);
  o.h = slab * (0.8 + 0.1 * n) - crack * 0.3 + fine * 0.05;
  o.ro = 0.7 + 0.2 * n;
};

/** Crate faces: planks, frame and a diagonal brace. */
const crate: Gen = (u, v, o) => {
  const planks = 5, p = Math.floor(v * planks), fy = v * planks - p;
  const grain = fbm(u, v, 2, 40, 4, 50 + p);
  const id = hash(p, 0, 51);
  const gap = sstep(0.0, 0.06, Math.min(fy, 1 - fy));
  const fr = Math.min(Math.min(u, 1 - u), Math.min(v, 1 - v));
  const frame = fr < 0.09 ? 1 : 0;
  const diag = Math.abs(u - v) < 0.07 ? 1 : 0;
  const board = Math.max(frame, diag);
  const s = (0.8 + 0.25 * id) * (0.8 + 0.35 * grain);
  const sb = (0.75 + 0.3 * grain);
  o.r = board ? 0.55 * sb : 0.70 * s * gap + 0.2 * (1 - gap);
  o.g = board ? 0.38 * sb : 0.50 * s * gap + 0.13 * (1 - gap);
  o.b = board ? 0.22 * sb : 0.30 * s * gap + 0.08 * (1 - gap);
  o.h = board ? 0.9 : 0.55 * gap + grain * 0.06;
  o.ro = 0.8;
};

/** Painted wooden slats (shutters, doors). */
const slats = (c: [number, number, number]): Gen => (u, v, o) => {
  const k = 8, f = u * k - Math.floor(u * k);
  const peel = sstep(0.62, 0.66, fbm(u, v, 4, 4, 4, 60));
  const grain = fbm(u, v, 40, 3, 3, 61);
  const gap = sstep(0.0, 0.08, Math.min(f, 1 - f));
  const s = 0.85 + 0.2 * grain;
  o.r = mix(c[0] * s, 0.45 * s, peel) * (0.5 + 0.5 * gap);
  o.g = mix(c[1] * s, 0.33 * s, peel) * (0.5 + 0.5 * gap);
  o.b = mix(c[2] * s, 0.2 * s, peel) * (0.5 + 0.5 * gap);
  o.h = 0.6 * gap - peel * 0.1;
  o.ro = mix(0.55, 0.85, peel);
};

const metal: Gen = (u, v, o) => {
  const rust = sstep(0.6, 0.75, fbm(u, v, 6, 6, 5, 70));
  const n = fbm(u, v, 32, 32, 3, 71);
  o.r = mix(0.42, 0.45, rust) * (0.9 + 0.2 * n) + rust * 0.15;
  o.g = mix(0.43, 0.25, rust) * (0.9 + 0.2 * n);
  o.b = mix(0.45, 0.14, rust) * (0.9 + 0.2 * n);
  o.h = 0.5 + rust * 0.2 * n;
  o.ro = mix(0.45, 0.9, rust);
};

const canvasStripes: Gen = (u, v, o) => {
  const s = Math.floor(u * 8) % 2;
  const n = fbm(u, v, 8, 8, 3, 80);
  const k = 0.88 + 0.16 * n;
  o.r = (s ? 0.75 : 0.92) * k; o.g = (s ? 0.2 : 0.86) * k; o.b = (s ? 0.16 : 0.72) * k;
  o.h = 0.5 + 0.05 * n; o.ro = 0.9;
};

// ---------------------------------------------------------------- renderer
const W = innerWidth, H = innerHeight;
const renderer = new THREE.WebGLRenderer({ antialias: !Q.post, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(Q.ratio);
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
if (Q.pbr) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
}
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, W / H, 0.05, 400);
camera.position.set(-1.2, 1.64, 7);
camera.lookAt(1.2, 1.75, -30);
scene.add(camera);

const sunDir = new THREE.Vector3(0.42, 0.85, 0.32).normalize();

// sky
const skyFrag = /* glsl */ `
  uniform vec3 sunDir; uniform float clouds; varying vec3 vDir;
  float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
  float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<6;i++){ s+=a*n2(p); p*=2.03; a*=.5; } return s; }
  void main(){
    vec3 d = normalize(vDir);
    float h = max(d.y, 0.);
    vec3 zen = vec3(0.06, 0.22, 0.62), hor = vec3(0.55, 0.68, 0.85);
    vec3 col = mix(hor, zen, pow(h, 0.45));
    if (d.y < 0.) col = hor * 0.85;
    float sd = max(dot(d, sunDir), 0.);
    col += vec3(1., .92, .75) * pow(sd, 900.) * 40. + vec3(1., .85, .6) * pow(sd, 6.) * 0.25;
    if (clouds > 0.) {
      vec2 p = d.xz / (d.y + 0.12) * 1.3;
      float c = smoothstep(0.48, 0.78, fbm(p)) * smoothstep(0.0, 0.18, d.y);
      float lit = smoothstep(0.3, 0.8, fbm(p * 1.7 + 4.));
      vec3 cc = mix(vec3(0.62, 0.66, 0.74), vec3(1.15, 1.12, 1.05), lit);
      col = mix(col, cc, c * clouds);
    }
    gl_FragColor = vec4(col, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
function skyDome(clouds: number) {
  const m = new THREE.ShaderMaterial({
    uniforms: { sunDir: { value: sunDir }, clouds: { value: clouds } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position.z = gl_Position.w; }',
    fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), m);
  s.frustumCulled = false;
  return s;
}

if (!Q.pbr) {
  scene.background = new THREE.Color(0x9fc3e0);
  scene.fog = new THREE.Fog(0x9fc3e0, 70, 160);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x6b5a45, 1.7));
} else {
  const sky = skyDome(Q.sky ? 1 : 0);
  const envScene = new THREE.Scene();
  envScene.add(skyDome(Q.sky ? 1 : 0));
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.02).texture;
  scene.environmentIntensity = 0.55;
  scene.add(new THREE.HemisphereLight(0xcfe0ff, 0xc89a64, 0.9)); // warm bounce off the sandy ground
  scene.add(sky);
  scene.fog = new THREE.Fog(0xb4c6dc, Q.sky ? 90 : 70, Q.sky ? 320 : 200);
}
const sun = new THREE.DirectionalLight(0xfff0d8, Q.pbr ? 3.8 : 2.2);
sun.position.copy(sunDir).multiplyScalar(60).add(new THREE.Vector3(0, 0, -20));
sun.target.position.set(0, 0, -20);
sun.castShadow = true;
sun.shadow.mapSize.set(Q.shadow, Q.shadow);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 5, far: 160 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

// ---------------------------------------------------------------- materials
const S = Q.tex;
type MatKey = 'sand' | 'sandDark' | 'cream' | 'red' | 'floor' | 'crate' | 'shutter' | 'door' | 'metal' | 'awning' | 'glass' | 'iron' | 'beam' | 'lamp';
const tex = {
  sand: makeTex(S, sandstone([0.86, 0.70, 0.48], 1), 3),
  sandDark: makeTex(S, sandstone([0.74, 0.58, 0.40], 2), 3),
  cream: makeTex(S, plaster([0.93, 0.84, 0.66], 10), 2),
  red: makeTex(S, plaster([0.78, 0.30, 0.22], 20), 2),
  floor: makeTex(S, slabs, 3),
  crate: makeTex(Math.min(S, 1024), crate, 3),
  shutter: makeTex(Math.min(S, 512), slats([0.16, 0.42, 0.42]), 2),
  door: makeTex(Math.min(S, 512), slats([0.42, 0.24, 0.13]), 2),
  metal: makeTex(Math.min(S, 512), metal, 1),
  awning: makeTex(Math.min(S, 512), canvasStripes, 1),
};
function mat(t: TexSet | null, opts: { color?: number; rough?: number; metal?: number; emissive?: number } = {}): THREE.Material {
  if (!Q.pbr) return new THREE.MeshLambertMaterial({ map: t?.map ?? null, color: opts.color ?? 0xffffff, emissive: opts.emissive ?? 0 });
  return new THREE.MeshStandardMaterial({
    map: t?.map ?? null, normalMap: t?.normal ?? null, roughnessMap: t?.rough ?? null,
    color: opts.color ?? 0xffffff, roughness: opts.rough ?? 1, metalness: opts.metal ?? 0,
    emissive: opts.emissive ?? 0, emissiveIntensity: opts.emissive ? 6 : 0,
  });
}
const mats: Record<MatKey, THREE.Material> = {
  sand: mat(tex.sand), sandDark: mat(tex.sandDark), cream: mat(tex.cream), red: mat(tex.red), floor: mat(tex.floor),
  crate: mat(tex.crate), shutter: mat(tex.shutter), door: mat(tex.door), metal: mat(tex.metal, { metal: 0.6 }),
  awning: mat(tex.awning), glass: mat(null, { color: 0x1d2a33, rough: 0.08, metal: 0.2 }), iron: mat(null, { color: 0x1c1c1c, rough: 0.5, metal: 0.8 }),
  beam: mat(tex.door, { color: 0x8a7060 }), lamp: mat(null, { color: 0xffd9a0, emissive: 0xffc070 }),
};
const texScale: Record<MatKey, number> = { sand: 2.4, sandDark: 2.4, cream: 4, red: 4, floor: 2.4, crate: 1, shutter: 1, door: 1.2, metal: 1, awning: 2, glass: 1, iron: 1, beam: 1, lamp: 1 };

// ---------------------------------------------------------------- geometry helpers
const buckets = new Map<MatKey, THREE.BufferGeometry[]>();
function push(m: MatKey, g: THREE.BufferGeometry) {
  if (!buckets.has(m)) buckets.set(m, []);
  const ng = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv'].includes(k)) ng.deleteAttribute(k);
  buckets.get(m)!.push(ng);
}
/** Box with UVs scaled to world size so textures tile at a constant density. */
function tiledBox(w: number, h: number, d: number, sc: number) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const dims: [number, number][] = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * dims[f][0] / sc, uv.getY(i) * dims[f][1] / sc);
  }
  return g;
}
/** Axis-aligned box by min corner x, y, z and size; optional rotation about Y around its center. */
function box(m: MatKey, x: number, y: number, z: number, w: number, h: number, d: number, rotY = 0) {
  const g = m === 'crate' || m === 'shutter' || m === 'door' ? new THREE.BoxGeometry(w, h, d) : tiledBox(w, h, d, texScale[m]);
  if (rotY) g.rotateY(rotY);
  g.translate(x + w / 2, y + h / 2, z + d / 2);
  push(m, g);
}
function boxC(m: MatKey, cx: number, cy: number, cz: number, w: number, h: number, d: number, rotY = 0) {
  box(m, cx - w / 2, cy - h / 2, cz - d / 2, w, h, d, rotY);
}
function cyl(m: MatKey, x: number, y0: number, z: number, r: number, h: number, seg: number, dir: 'y' | 'x' | 'z' = 'y') {
  const g = new THREE.CylinderGeometry(r, r, h, seg);
  if (dir === 'x') g.rotateZ(Math.PI / 2);
  if (dir === 'z') g.rotateX(Math.PI / 2);
  if (dir === 'y') g.translate(x, y0 + h / 2, z); else g.translate(x, y0, z);
  push(m, g);
}

/** A wall piece with an arched opening, extruded along X (for street-side walls) or Z. */
function archPiece(m: MatKey, w: number, h: number, depth: number, openW: number, springH: number, alongX: boolean, x: number, z: number) {
  const s = new THREE.Shape();
  const a = (w - openW) / 2, r = openW / 2;
  s.moveTo(0, 0); s.lineTo(a, 0); s.lineTo(a, springH);
  if (Q.detail) s.absarc(w / 2, springH, r, Math.PI, 0, true);
  else { s.lineTo(a, springH + r); s.lineTo(a + openW, springH + r); }
  s.lineTo(a + openW, 0); s.lineTo(w, 0); s.lineTo(w, h); s.lineTo(0, h); s.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: Q.extra ? 32 : 16 });
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / texScale[m], uv.getY(i) / texScale[m]);
  if (alongX) { g.rotateY(Math.PI / 2); g.translate(x, 0, z + w); } // spans z..z+w, depth along +x from x
  else g.translate(x, 0, z); // spans x..x+w, depth along +z from z
  push(m, g);
}

// ---------------------------------------------------------------- the street
const STREET = { x0: -4, x1: 4 };
const floorGeo = new THREE.PlaneGeometry(90, 160, 1, 1);
floorGeo.rotateX(-Math.PI / 2);
{
  const uv = floorGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 90 / texScale.floor, uv.getY(i) * 160 / texScale.floor);
}
floorGeo.translate(0, 0, -50);
const floor = new THREE.Mesh(floorGeo, mats.floor);
floor.receiveShadow = true;
scene.add(floor);

// right sidewalk + curb
box('floor', 4, 0, -60, 2.5, 0.22, 75);
box('sandDark', 3.9, 0, -60, 0.2, 0.24, 75); // curb

interface Bld { side: -1 | 1; z0: number; z1: number; h: number; m: MatKey; floors: number }
const LEFT_X = -6, RIGHT_X = 6.5, DEPTH = 9;
const blds: Bld[] = [
  { side: -1, z0: -8, z1: 14, h: 8, m: 'sand', floors: 2 },
  { side: -1, z0: -22, z1: -8, h: 10.5, m: 'cream', floors: 3 },
  { side: -1, z0: -34, z1: -26, h: 7, m: 'sand', floors: 2 },
  { side: -1, z0: -46, z1: -34, h: 9, m: 'red', floors: 2 },
  { side: 1, z0: -14, z1: 14, h: 11, m: 'red', floors: 3 },
  { side: 1, z0: -30, z1: -14, h: 8, m: 'cream', floors: 2 },
  { side: 1, z0: -46, z1: -30, h: 9.5, m: 'sand', floors: 3 },
];
for (const b of blds) {
  const x = b.side < 0 ? LEFT_X - DEPTH : RIGHT_X;
  box(b.m, x, 0, b.z0, DEPTH, b.h, b.z1 - b.z0);
}
// archway through the left row (between z -26 and -22)
archPiece('sand', 4, 7, DEPTH, 2.8, 2.6, true, LEFT_X - DEPTH, -26);
box('sandDark', LEFT_X - DEPTH - 6, 0, -30, 6, 9, 12); // building seen through the archway
// gate building across the end of the street, with a big arch
archPiece('sand', 14, 10, 6, 6, 4.5, false, -7, -52);
box('sand', -30, 0, -52, 23, 10, 6);
box('sand', 7, 0, -52, 23, 10, 6);
// backdrop seen through the gate
box('cream', -8, 0, -78, 16, 12, 8);
box('red', 8, 0, -74, 10, 9, 8);

// cover
const crates: [number, number, number, number][] = [[-2.9, 0, -9, 1.2], [-2.8, 1.2, -9.1, 0.9], [-1.6, 0, -9.5, 1.0], [-3.2, 0, -30, 1.3]];
for (const [x, y, z, s] of crates) {
  if (Q.extra) {
    const g = new RoundedBoxGeometry(s, s, s, 3, 0.035);
    g.translate(x, y + s / 2, z);
    push('crate', g);
  } else boxC('crate', x, y + s / 2, z, s, s, s);
}
box('sandDark', -4.2, 0, -24.5, 1.4, 0.9, 3.2); // low planter wall
const barrelSeg = Q.detail ? 28 : 12;
for (const [x, z] of [[2.7, -20], [3.3, -20.8], [2.9, -21.5]]) {
  cyl('metal', x, 0.22, z, 0.36, 1.05, barrelSeg);
  if (Q.detail) { cyl('iron', x, 0.42, z, 0.375, 0.05, barrelSeg); cyl('iron', x, 1.02, z, 0.375, 0.05, barrelSeg); }
}

// windows: flat panels on low tiers, framed with sills and shutters on detailed tiers
function windowAt(side: -1 | 1, z: number, y: number, w = 1.1, h = 1.6, door = false) {
  const fx = side < 0 ? LEFT_X : RIGHT_X;
  const out = side < 0 ? 1 : -1; // direction pointing into the street
  if (!Q.detail) {
    box(door ? 'door' : 'glass', out > 0 ? fx : fx - 0.04, y, z - w / 2, 0.04, h, w);
    return;
  }
  const fr = 0.14;
  const xo = (t: number) => (out > 0 ? fx : fx - t);
  box(door ? 'door' : 'glass', xo(0.02), y, z - w / 2, 0.02, h, w);
  box('sandDark', xo(0.1), y + h, z - w / 2 - fr, 0.1, fr, w + 2 * fr); // lintel
  box('sandDark', xo(0.08), y, z - w / 2 - fr, 0.08, h, fr);
  box('sandDark', xo(0.08), y, z + w / 2, 0.08, h, fr);
  if (!door) {
    box('sandDark', xo(0.18), y - 0.1, z - w / 2 - fr - 0.05, 0.18, 0.1, w + 2 * fr + 0.1); // sill
    // open shutters folded against the wall
    box('shutter', xo(0.06), y, z - w / 2 - fr - w / 2, 0.04, h, w / 2);
    box('shutter', xo(0.06), y, z + w / 2 + fr, 0.04, h, w / 2);
  }
}
for (const b of blds) {
  const fh = b.h / b.floors;
  for (let f = 0; f < b.floors; f++) {
    for (let z = b.z0 + 2.2; z < b.z1 - 1.5; z += 3.4) {
      if (f === 0 && Math.abs(z - (b.z0 + b.z1) / 2) < 1.8) windowAt(b.side, z, 0.0 + (b.side > 0 ? 0.22 : 0), 1.3, 2.3, true);
      else if (f > 0 || hash(Math.round(z), b.side, 3) > 0.4) windowAt(b.side, z, f * fh + fh * 0.32, 1.1, Math.min(1.7, fh * 0.48));
    }
  }
}

if (Q.detail) {
  for (const b of blds) {
    const fx = b.side < 0 ? LEFT_X : RIGHT_X;
    const out = b.side < 0 ? 1 : -1;
    const len = b.z1 - b.z0;
    const xo = (t: number) => (out > 0 ? fx : fx - t);
    // plinth, string course, cornice
    box('sandDark', xo(0.12), b.side > 0 ? 0.22 : 0, b.z0, 0.12, 0.7, len);
    for (let f = 1; f < b.floors; f++) box('sandDark', xo(0.14), (b.h / b.floors) * f - 0.12, b.z0, 0.14, 0.16, len);
    box('sandDark', xo(0.35), b.h - 0.3, b.z0, 0.35, 0.3, len);
    box('sandDark', xo(0.2), b.h - 0.55, b.z0, 0.2, 0.25, len);
    box(b.m, b.side < 0 ? fx - 0.25 : fx, b.h, b.z0, 0.25, 0.7, len); // parapet
    // timber beam ends under the roof of sandstone houses
    if (b.m === 'sand') for (let z = b.z0 + 0.6; z < b.z1 - 0.3; z += 1.0) box('beam', xo(0.45), b.h - 0.85, z, 0.45, 0.18, 0.18);
    // corner quoins
    for (const zc of [b.z0, b.z1 - 0.5]) for (let y = 0.7; y < b.h - 0.6; y += 0.6)
      box('sand', xo(0.05), y, zc + (Math.floor(y / 0.6) % 2 ? 0 : 0.1) * (zc === b.z0 ? 1 : -1), 0.05, 0.55, 0.5);
    // wall lanterns
    box('iron', xo(0.25), 3.1, (b.z0 + b.z1) / 2 + 2.2, 0.25, 0.05, 0.05);
    boxC('lamp', out > 0 ? fx + 0.3 : fx - 0.3, 2.95, (b.z0 + b.z1) / 2 + 2.2, 0.16, 0.24, 0.16);
  }
  // balcony on the cream house
  box('sandDark', LEFT_X, 3.4, -18.5, 1.1, 0.15, 4);
  for (let z = -18.4; z <= -14.6; z += 0.25) box('iron', LEFT_X + 1.0, 3.55, z, 0.03, 1.0, 0.03);
  box('iron', LEFT_X + 0.98, 4.53, -18.5, 0.06, 0.05, 4);
  // awning over the red house door
  {
    const g = tiledBox(1.6, 0.05, 3.2, texScale.awning);
    g.rotateZ(-0.35);
    g.translate(RIGHT_X - 0.75, 3.1, 0);
    push('awning', g);
  }
  // scaffolding on the right cream house
  for (let z = -29; z <= -15; z += 2) {
    cyl('metal', RIGHT_X - 1.4, 0.22, z, 0.04, 8.2, 10);
    cyl('metal', RIGHT_X - 0.25, 0.22, z, 0.04, 8.2, 10);
  }
  for (const y of [2.6, 5.2, 7.9]) {
    cyl('metal', RIGHT_X - 1.4, y, -22, 0.035, 14.2, 8, 'z');
    cyl('metal', RIGHT_X - 0.25, y, -22, 0.035, 14.2, 8, 'z');
    box('crate', RIGHT_X - 1.45, y - 0.08, -29, 1.25, 0.05, 14);
  }
  for (let z = -29; z < -15; z += 4) {
    const g = new THREE.CylinderGeometry(0.03, 0.03, 3.4, 8);
    g.rotateX(0.65); g.translate(RIGHT_X - 1.4, 3.9, z + 1);
    push('metal', g);
  }
  // overhead cables between the rows
  for (const [z, sag] of [[-4, 0.8], [-17, 1.1], [-38, 0.7]] as [number, number][]) {
    const c = new THREE.CatmullRomCurve3([new THREE.Vector3(LEFT_X, 6.2, z), new THREE.Vector3(0, 6.2 - sag, z + 0.5), new THREE.Vector3(RIGHT_X, 6.4, z + 1)]);
    push('iron', new THREE.TubeGeometry(c, 24, 0.015, 5));
  }
  // skyline: tower and dome beyond the gate
  box('sand', -3, 0, -96, 6, 26, 6);
  box('sandDark', -3.4, 26, -96.4, 6.8, 0.5, 6.8);
  for (const [x, z] of [[-1.5, -96], [1.5, -96]]) box('glass', x - 0.5, 20, z - 0.02, 1, 3, 0.02);
  {
    const g = new THREE.SphereGeometry(7, Q.extra ? 48 : 24, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    g.translate(16, 9, -82);
    push('cream', g);
  }
  box('cream', 9, 0, -89, 14, 9, 14);
  box('sand', -24, 0, -70, 14, 15, 10);
}

if (Q.extra) {
  // grime gradient along the bottom of every wall (cheap contact shading)
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g2 = c.getContext('2d')!;
  const gr = g2.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, 'rgba(60,40,20,0)'); gr.addColorStop(1, 'rgba(60,40,20,0.55)');
  g2.fillStyle = gr; g2.fillRect(0, 0, 4, 64);
  const gt = new THREE.CanvasTexture(c);
  const gm = new THREE.MeshBasicMaterial({ map: gt, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const b of blds) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(b.z1 - b.z0, 1.2), gm);
    p.rotation.y = b.side < 0 ? Math.PI / 2 : -Math.PI / 2;
    p.position.set(b.side < 0 ? LEFT_X + 0.13 : RIGHT_X - 0.13, (b.side > 0 ? 0.22 : 0) + 0.6, (b.z0 + b.z1) / 2);
    scene.add(p);
  }
  // scattered stones and sand along the street edges
  const rock = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 1), mats.sandDark, 2600);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i < rock.count; i++) {
    const left = Math.random() < 0.5;
    const edge = left ? STREET.x0 - 2 + Math.random() ** 2 * 2.5 : STREET.x1 - Math.random() ** 2 * 1.2;
    p.set(left ? -6 + Math.random() ** 3 * 4 : edge, 0, 10 - Math.random() * 60);
    const s = 0.012 + Math.random() ** 5 * 0.06;
    sc.set(s, s * 0.6, s);
    q.setFromEuler(e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3));
    m4.compose(p, q, sc);
    rock.setMatrixAt(i, m4);
  }
  rock.castShadow = true; rock.receiveShadow = true;
  scene.add(rock);
}

const meshes: THREE.Mesh[] = [];
for (const [m, geos] of buckets) {
  const mesh = new THREE.Mesh(mergeGeometries(geos), mats[m]);
  mesh.castShadow = m !== 'glass';
  mesh.receiveShadow = true;
  scene.add(mesh);
  meshes.push(mesh);
  geos.forEach((g) => g.dispose());
}

// ---------------------------------------------------------------- enemy (placeholder figure until real models)
function soldier(x: number, z: number, yaw: number, y = 0) {
  const lm = (c: number, r = 0.8) => (Q.pbr ? new THREE.MeshStandardMaterial({ color: c, roughness: r }) : new THREE.MeshLambertMaterial({ color: c }));
  const cloth = lm(0x8a7a52), dark = lm(0x4a4532), skin = lm(0xc99a74, 0.6), gunM = lm(0x222222, 0.4);
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, px: number, py: number, pz: number) => {
    const me = new THREE.Mesh(geo, m); me.position.set(px, py, pz); me.castShadow = true; g.add(me);
  };
  const leg = new THREE.BoxGeometry(0.2, 0.85, 0.22);
  add(leg, dark, -0.12, 0.425, 0); add(leg, dark, 0.12, 0.425, 0);
  add(new THREE.BoxGeometry(0.5, 0.6, 0.3), cloth, 0, 1.15, 0);
  add(new THREE.BoxGeometry(0.52, 0.36, 0.34), dark, 0, 1.2, 0);
  add(new THREE.BoxGeometry(0.26, 0.28, 0.26), skin, 0, 1.6, 0);
  add(new THREE.BoxGeometry(0.3, 0.13, 0.3), dark, 0, 1.74, 0);
  add(new THREE.BoxGeometry(0.14, 0.14, 0.5), cloth, 0.18, 1.25, -0.25);
  add(new THREE.BoxGeometry(0.07, 0.1, 0.7), gunM, 0.12, 1.3, -0.5);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  scene.add(g);
}
soldier(2.4, -12, Math.PI * 0.92, 0.22);
soldier(-1.0, -34, Math.PI * 1.05);

// ---------------------------------------------------------------- first-person rifle
{
  const gm = (c: number) => (Q.pbr ? new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.5 }) : new THREE.MeshLambertMaterial({ color: c }));
  const vm = new THREE.Group();
  const part = (w: number, h: number, d: number, c: number, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), gm(c)); m.position.set(x, y, z); vm.add(m);
  };
  part(0.06, 0.08, 0.5, 0x2a2a2a, 0, 0, -0.1);
  part(0.035, 0.035, 0.32, 0x1a1a1a, 0, 0.01, -0.5);
  part(0.05, 0.14, 0.07, 0x3a2a1a, 0, -0.1, -0.08);
  part(0.05, 0.1, 0.22, 0x4a3420, 0, -0.02, 0.24);
  part(0.04, 0.09, 0.05, 0x1a1a1a, 0, -0.08, 0.07);
  part(0.02, 0.03, 0.2, 0x111111, 0, 0.06, -0.12);
  vm.position.set(0.2, -0.2, -0.38);
  vm.rotation.y = 0.06;
  camera.add(vm);
}

// ---------------------------------------------------------------- lanterns that light the street (heaviest tier)
if (Q.lanterns) {
  for (let i = 0; i < 10; i++) {
    const side = i % 2 ? -1 : 1;
    const l = new THREE.PointLight(0xffc27a, 6, 12, 2);
    l.position.set(side < 0 ? LEFT_X + 0.5 : RIGHT_X - 0.5, 2.9, 8 - i * 5);
    l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024);
    scene.add(l);
  }
}

// ---------------------------------------------------------------- post-processing
let composer: EffectComposer | null = null;
if (Q.post) {
  composer = new EffectComposer(renderer);
  composer.setPixelRatio(Q.ratio);
  composer.setSize(W, H);
  if (Q.ssr) {
    const ssr = new SSRPass({ renderer, scene, camera, width: W, height: H, groundReflector: null, selects: [floor, ...meshes.filter((m) => m.material === mats.glass)] });
    ssr.thickness = 0.02; ssr.maxDistance = 30; ssr.opacity = 0.35; ssr.blur = true;
    composer.addPass(ssr);
  } else composer.addPass(new RenderPass(scene, camera));
  const gtao = new GTAOPass(scene, camera, W, H);
  gtao.blendIntensity = 0.9;
  gtao.updateGtaoMaterial({ radius: 1.0, distanceExponent: 1.2, thickness: 1, scale: 1, samples: Q.aoSamples });
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: Q.aoSamples });
  composer.addPass(gtao);
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.35, 0.5, 0.92));
  composer.addPass(new OutputPass());
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
        float l = dot(c, vec3(.2126,.7152,.0722));
        c = mix(vec3(l), c, 1.12);
        c = (c - .5) * 1.06 + .5;
        c *= vec3(1.03, 1.0, .96);
        float v = smoothstep(.95, .35, length(vUv - .5));
        c *= mix(.78, 1., v);
        gl_FragColor = vec4(clamp(c, 0., 1.), 1.); }`,
  }));
  composer.addPass(new SMAAPass(W * Q.ratio, H * Q.ratio));
}

function frame() {
  if (composer) composer.render(); else renderer.render(scene, camera);
}

// render, then time a few frames (relative cost only: this browser renders in software)
const gl = renderer.getContext();
const px = new Uint8Array(4);
const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
for (let i = 0; i < 2; i++) frame();
sync();
const N = 4;
const t0 = performance.now();
for (let i = 0; i < N; i++) { frame(); sync(); }
const ms = (performance.now() - t0) / N;
frame();
const info = renderer.info.render;
(window as any).__done = { tier: T, ms, calls: info.calls, tris: info.triangles };
