import * as THREE from 'three';

/**
 * GPU-billboarded particles: one instanced quad per particle, two draw calls in all
 * (soft see-through puffs, and glowing additive flames and sparks). The simulation is a
 * few float arrays on the CPU; nothing is allocated per particle.
 *
 * Atlas (4 x 4 cells): 0-3 smoke puffs, 4-11 flame frames, 12 soft glow,
 * 13 spark streak, 14 debris chunk, 15 dust wisp.
 */
export const FRAME = { puff: 0, flame: 4, glow: 12, spark: 13, debris: 14, wisp: 15 } as const;

export interface Spawn {
  x: number; y: number; z: number;
  vx?: number; vy?: number; vz?: number;
  size: number;
  /** Size added per second. */
  grow?: number;
  life: number;
  /** Linear colour (may exceed 1 for glow). */
  r: number; g: number; b: number;
  a?: number;
  frame?: number;
  /** Frames to animate through over the life (flames). */
  frames?: number;
  rot?: number;
  spin?: number;
  /** Velocity damping per second (0..). */
  drag?: number;
  /** Gravity (m/s², negative rises). */
  grav?: number;
  /** Fraction of the life spent fading in. */
  fadeIn?: number;
  /** Stretch along the screen-space velocity (sparks). */
  stretch?: number;
  /** Stop at the floor (y = this) and slide. */
  floor?: number;
  /** Fraction of the life spent fading out (default 0.35). */
  fadeOut?: number;
}

const VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec4 iColor;
attribute vec4 iData; // size, rotation, frame, stretch
attribute vec3 iVel;
varying vec2 vUv;
varying vec4 vColor;
varying float vFog;
uniform float fogNear;
uniform float fogFar;
void main() {
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float size = iData.x;
  vec2 corner = position.xy;
  vec2 c;
  if (iData.w > 0.0) {
    // streak: long axis along the on-screen velocity
    vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
    vec2 d = vv.xy;
    float l = length(d);
    d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
    vec2 n = vec2(-d.y, d.x);
    c = d * corner.x * size * (1.0 + iData.w * l) + n * corner.y * size * 0.35;
  } else {
    float s = sin(iData.y), co = cos(iData.y);
    c = vec2(corner.x * co - corner.y * s, corner.x * s + corner.y * co) * size;
  }
  mv.xy += c;
  gl_Position = projectionMatrix * mv;
  float f = floor(iData.z + 0.5);
  vUv = (vec2(mod(f, 4.0), 3.0 - floor(f / 4.0)) + uv) / 4.0;
  vColor = iColor;
  // fade puffs that sit right on the camera so walking through smoke doesn't flood the screen
  float dist = -mv.z;
  vColor.a *= smoothstep(0.25, 1.4, dist / max(size, 0.2));
  vFog = smoothstep(fogNear, fogFar, dist);
}
`;

const FRAG = /* glsl */ `
uniform sampler2D map;
uniform vec3 fogColor;
uniform float additive;
varying vec2 vUv;
varying vec4 vColor;
varying float vFog;
void main() {
  vec4 t = texture2D(map, vUv);
  float a = t.a * vColor.a;
  if (a < 0.003) discard;
  vec3 col = vColor.rgb * t.rgb;
  if (additive > 0.5) {
    // premultiplied: mostly adds light, but also covers a little of what's behind,
    // so fire keeps its colour against bright sand instead of washing out to white
    gl_FragColor = vec4(col * a * (1.0 - vFog), a * 0.55);
  } else {
    gl_FragColor = vec4(mix(col, fogColor, vFog * 0.85), a);
  }
}
`;

class Pool {
  readonly mesh: THREE.Mesh;
  private geo: THREE.InstancedBufferGeometry;
  private pos: Float32Array;
  private col: Float32Array;
  private data: Float32Array;
  private vel: Float32Array;
  // simulation
  private sv: Float32Array; // velocity
  private life: Float32Array;
  private max: Float32Array;
  private grow: Float32Array;
  private spin: Float32Array;
  private drag: Float32Array;
  private grav: Float32Array;
  private alpha: Float32Array;
  private fadeIn: Float32Array;
  private frame0: Float32Array;
  private frames: Float32Array;
  private floorY: Float32Array;
  private fadeOut: Float32Array;
  private n = 0;
  private attrs: THREE.InstancedBufferAttribute[];
  private order: Uint16Array;
  private keys: Float32Array;

  constructor(private cap: number, map: THREE.Texture, additive: boolean, private sort: boolean) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 4);
    this.data = new Float32Array(cap * 4);
    this.vel = new Float32Array(cap * 3);
    const mk = (a: Float32Array, k: number) => new THREE.InstancedBufferAttribute(a, k).setUsage(THREE.DynamicDrawUsage);
    this.attrs = [mk(this.pos, 3), mk(this.col, 4), mk(this.data, 4), mk(this.vel, 3)];
    geo.setAttribute('iPos', this.attrs[0]);
    geo.setAttribute('iColor', this.attrs[1]);
    geo.setAttribute('iData', this.attrs[2]);
    geo.setAttribute('iVel', this.attrs[3]);
    geo.instanceCount = 0;
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        map: { value: map },
        fogColor: { value: new THREE.Color(0xcfcfc8) },
        fogNear: { value: 70 },
        fogFar: { value: 300 },
        additive: { value: additive ? 1 : 0 },
      },
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.CustomBlending : THREE.NormalBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 4 : 3;
    this.sv = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.max = new Float32Array(cap);
    this.grow = new Float32Array(cap);
    this.spin = new Float32Array(cap);
    this.drag = new Float32Array(cap);
    this.grav = new Float32Array(cap);
    this.alpha = new Float32Array(cap);
    this.fadeIn = new Float32Array(cap);
    this.frame0 = new Float32Array(cap);
    this.frames = new Float32Array(cap);
    this.floorY = new Float32Array(cap);
    this.fadeOut = new Float32Array(cap);
    this.order = new Uint16Array(cap);
    this.keys = new Float32Array(cap);
  }

  setFog(fog: THREE.Fog | null) {
    const u = (this.mesh.material as THREE.ShaderMaterial).uniforms;
    if (fog) { u.fogColor.value.copy(fog.color); u.fogNear.value = fog.near; u.fogFar.value = fog.far; }
    else { u.fogNear.value = 1e6; u.fogFar.value = 2e6; }
  }

  get count() { return this.n; }

  add(s: Spawn) {
    if (this.n >= this.cap) return -1;
    const i = this.n++;
    this.write(i, s);
    return i;
  }

  private write(i: number, s: Spawn) {
    const i3 = i * 3, i4 = i * 4;
    this.pos[i3] = s.x; this.pos[i3 + 1] = s.y; this.pos[i3 + 2] = s.z;
    this.sv[i3] = s.vx ?? 0; this.sv[i3 + 1] = s.vy ?? 0; this.sv[i3 + 2] = s.vz ?? 0;
    this.col[i4] = s.r; this.col[i4 + 1] = s.g; this.col[i4 + 2] = s.b; this.col[i4 + 3] = 0;
    this.alpha[i] = s.a ?? 1;
    this.data[i4] = s.size; this.data[i4 + 1] = s.rot ?? Math.random() * 6.283; this.data[i4 + 2] = s.frame ?? 0; this.data[i4 + 3] = s.stretch ?? 0;
    this.life[i] = this.max[i] = s.life;
    this.grow[i] = s.grow ?? 0;
    this.spin[i] = s.spin ?? 0;
    this.drag[i] = s.drag ?? 0;
    this.grav[i] = s.grav ?? 0;
    this.fadeIn[i] = s.fadeIn ?? 0.1;
    this.frame0[i] = s.frame ?? 0;
    this.frames[i] = s.frames ?? 0;
    this.floorY[i] = s.floor ?? -1e9;
    this.fadeOut[i] = s.fadeOut ?? 0.35;
  }

  private move(from: number, to: number) {
    const f3 = from * 3, t3 = to * 3, f4 = from * 4, t4 = to * 4;
    for (let k = 0; k < 3; k++) { this.pos[t3 + k] = this.pos[f3 + k]; this.sv[t3 + k] = this.sv[f3 + k]; }
    for (let k = 0; k < 4; k++) { this.col[t4 + k] = this.col[f4 + k]; this.data[t4 + k] = this.data[f4 + k]; }
    this.life[to] = this.life[from]; this.max[to] = this.max[from]; this.grow[to] = this.grow[from];
    this.spin[to] = this.spin[from]; this.drag[to] = this.drag[from]; this.grav[to] = this.grav[from];
    this.alpha[to] = this.alpha[from]; this.fadeIn[to] = this.fadeIn[from]; this.frame0[to] = this.frame0[from];
    this.frames[to] = this.frames[from]; this.floorY[to] = this.floorY[from]; this.fadeOut[to] = this.fadeOut[from];
  }

  /** Per-particle alpha multiplier hook (smoke holes); return 1 to leave alone. */
  update(dt: number, cam: THREE.Vector3, mask?: (x: number, y: number, z: number) => number) {
    let i = 0;
    while (i < this.n) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        // swap-remove
        this.n--;
        if (i !== this.n) this.move(this.n, i);
        continue;
      }
      const i3 = i * 3, i4 = i * 4;
      const k = Math.max(0, 1 - this.drag[i] * dt);
      this.sv[i3] *= k; this.sv[i3 + 1] = this.sv[i3 + 1] * k - this.grav[i] * dt; this.sv[i3 + 2] *= k;
      this.pos[i3] += this.sv[i3] * dt; this.pos[i3 + 1] += this.sv[i3 + 1] * dt; this.pos[i3 + 2] += this.sv[i3 + 2] * dt;
      if (this.pos[i3 + 1] < this.floorY[i]) {
        this.pos[i3 + 1] = this.floorY[i];
        this.sv[i3 + 1] = Math.abs(this.sv[i3 + 1]) * 0.25;
        this.sv[i3] *= 0.6; this.sv[i3 + 2] *= 0.6;
      }
      this.data[i4] += this.grow[i] * dt;
      this.data[i4 + 1] += this.spin[i] * dt;
      const t = 1 - this.life[i] / this.max[i]; // 0 → 1
      if (this.frames[i] > 0) this.data[i4 + 2] = this.frame0[i] + Math.min(this.frames[i] - 1, Math.floor(t * this.frames[i]));
      const fi = this.fadeIn[i];
      let a = this.alpha[i] * (t < fi ? t / fi : 1) * Math.min(1, (1 - t) / this.fadeOut[i]);
      if (mask) a *= mask(this.pos[i3], this.pos[i3 + 1], this.pos[i3 + 2]);
      this.col[i4 + 3] = a;
      this.vel[i3] = this.sv[i3]; this.vel[i3 + 1] = this.sv[i3 + 1]; this.vel[i3 + 2] = this.sv[i3 + 2];
      i++;
    }
    if (this.sort && this.n > 1) this.sortBack(cam);
    this.geo.instanceCount = this.n;
    for (const a of this.attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }

  /** Far to near, so see-through puffs layer correctly. */
  private sortBack(cam: THREE.Vector3) {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const dx = this.pos[i * 3] - cam.x, dy = this.pos[i * 3 + 1] - cam.y, dz = this.pos[i * 3 + 2] - cam.z;
      this.keys[i] = dx * dx + dy * dy + dz * dz;
      this.order[i] = i;
    }
    const ord = Array.from(this.order.subarray(0, n)).sort((a, b) => this.keys[b] - this.keys[a]);
    let sorted = true;
    for (let i = 0; i < n; i++) if (ord[i] !== i) { sorted = false; break; }
    if (sorted) return;
    // permute every array by the order (copy out, then back)
    const perm = <T extends Float32Array>(arr: T, k: number) => {
      const tmp = arr.slice(0, n * k);
      for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) arr[i * k + j] = tmp[ord[i] * k + j];
    };
    perm(this.pos, 3); perm(this.sv, 3); perm(this.col, 4); perm(this.data, 4); perm(this.vel, 3);
    for (const a of [this.life, this.max, this.grow, this.spin, this.drag, this.grav, this.alpha, this.fadeIn, this.frame0, this.frames, this.floorY, this.fadeOut]) perm(a, 1);
  }

  clear() { this.n = 0; this.geo.instanceCount = 0; }
}

/** The two particle pools every effect shares. */
export class Particles {
  readonly soft: Pool;
  readonly glow: Pool;
  /** Optional per-position alpha for soft particles (smoke holes cut by bullets). */
  mask: ((x: number, y: number, z: number) => number) | undefined;

  constructor(scene: THREE.Scene) {
    const tex = atlas();
    this.soft = new Pool(1800, tex, false, true);
    this.glow = new Pool(1400, tex, true, false);
    scene.add(this.soft.mesh, this.glow.mesh);
    const fog = scene.fog as THREE.Fog | null;
    this.soft.setFog(fog);
    this.glow.setFog(fog);
  }

  update(dt: number, cam: THREE.Vector3) {
    this.soft.update(dt, cam, this.mask);
    this.glow.update(dt, cam);
  }

  clear() { this.soft.clear(); this.glow.clear(); }
}

// ---------------------------------------------------------------- atlas

function hash(x: number, y: number, s: number) {
  const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return h - Math.floor(h);
}
function vnoise(x: number, y: number, s: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, s: number, oct = 4) {
  let f = 0, amp = 0.5, fr = 1;
  for (let i = 0; i < oct; i++) { f += amp * vnoise(x * fr, y * fr, s + i * 13); amp *= 0.5; fr *= 2; }
  return f;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

let atlasTex: THREE.Texture | null = null;
function atlas() {
  if (atlasTex) return atlasTex;
  const C = 128, S = C * 4;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d')!;
  const img = g.createImageData(S, S);
  const px = img.data;
  const put = (cell: number, fn: (u: number, v: number) => [number, number, number, number]) => {
    const ox = (cell % 4) * C, oy = Math.floor(cell / 4) * C;
    for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) {
      const u = (x + 0.5) / C * 2 - 1, v = (y + 0.5) / C * 2 - 1; // -1..1, v down
      const [r, gg, b, a] = fn(u, v);
      const o = ((oy + y) * S + ox + x) * 4;
      px[o] = r * 255; px[o + 1] = gg * 255; px[o + 2] = b * 255; px[o + 3] = Math.max(0, Math.min(1, a)) * 255;
    }
  };
  // smoke puffs: lumpy noise balls, lit from above (top brighter, underside a touch darker)
  for (let k = 0; k < 4; k++) {
    put(k, (u, v) => {
      const r = Math.hypot(u, v);
      const n = fbm(u * 2.2 + k * 5, v * 2.2 - k * 3, k * 9 + 1, 5);
      const edge = 1 - smooth(0.35, 1.0, r + (n - 0.5) * 0.7);
      const dens = edge * (0.55 + 0.6 * n);
      const lit = 0.82 + 0.18 * (-v * 0.6 + 0.5) + (n - 0.5) * 0.12;
      return [lit, lit, lit, dens];
    });
  }
  // flames: 8 frames of a licking tongue (white-hot core, colour comes from the particle)
  for (let k = 0; k < 8; k++) {
    put(4 + k, (u, v) => {
      const t = k / 8;
      const y = -v; // up
      const w = 0.55 * (1 - smooth(-0.9, 0.95, y)) + 0.05;
      const n = fbm(u * 3 + 3.1, y * 2.5 - t * 6, 31, 4);
      const wob = (n - 0.5) * 0.5 * (0.4 + (y + 1) * 0.5);
      const d = Math.abs(u + wob) / w;
      const body = (1 - smooth(0.5, 1.0, d)) * (1 - smooth(0.55, 1.0, y + (n - 0.5) * 0.4)) * smooth(-1.0, -0.7, y);
      const core = (1 - smooth(0.0, 0.6, d)) * (1 - smooth(-0.5, 0.3, y));
      const c = Math.min(1, 0.55 + core * 0.6);
      return [1, c, c * 0.8, body];
    });
  }
  put(FRAME.glow, (u, v) => { const r = Math.hypot(u, v); const a = Math.pow(Math.max(0, 1 - r), 2.2); return [1, 1, 1, a]; });
  put(FRAME.spark, (u, v) => { const a = Math.max(0, 1 - Math.abs(u)) ** 1.5 * Math.max(0, 1 - Math.abs(v) * 2.2) ** 2; return [1, 1, 1, a]; });
  put(FRAME.debris, (u, v) => {
    const ang = Math.atan2(v, u), r = Math.hypot(u, v);
    const rim = 0.45 + 0.25 * vnoise(ang * 2 + 4, 1, 7);
    const a = r < rim ? 1 : 0;
    const s = 0.6 + 0.4 * fbm(u * 4, v * 4, 3, 3);
    return [s, s, s, a];
  });
  put(FRAME.wisp, (u, v) => {
    const n = fbm(u * 1.6 + 7, v * 3.5, 17, 4);
    const a = (1 - smooth(0.2, 1.0, Math.hypot(u * 0.8, v * 1.6))) * smooth(0.35, 0.75, n) * 1.4;
    return [1, 1, 1, a];
  });
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  atlasTex = t;
  return t;
}
