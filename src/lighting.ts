import * as THREE from 'three';
import type { World } from './physics';

/**
 * The cheap half of the lighting, in the spirit of lightmapped shooters: everything that never
 * changes is worked out once while the map loads, so a frame only has to look it up.
 *
 * - A coarse 3D grid over the town stores how much open sky each spot sees and how much sunlight
 *   bounces onto it. Shaders read it with one texture fetch: soft shade under arches, in alleys
 *   and along walls, on soldiers too, for a fraction of the price of screen-space AO.
 * - Matt (Lambert) materials for the town: no mirror-like sky reflections to compute per pixel.
 * - The colour grade runs inside each material's shader, so the picture can be drawn straight to
 *   the screen with hardware anti-aliasing and no full-screen passes at all.
 */

const VOL = {
  uVol: { value: null as THREE.Data3DTexture | null },
  uVolMin: { value: new THREE.Vector3() },
  uVolInv: { value: new THREE.Vector3(1, 1, 1) },
  uBounce: { value: new THREE.Color() },
};
// until a map is built: open sky everywhere, no bounce
const blank = new THREE.Data3DTexture(new Uint8Array([255, 0]), 1, 1, 1);
blank.format = THREE.RGFormat;
blank.needsUpdate = true;
VOL.uVol.value = blank;

export interface Grade { sat: number; curve: number; lift: number; shadowTint: number[]; lightTint: number[] }

let patched = false;
/** Edit three's shared shader pieces. Call once, before anything is compiled. */
export function patchShaders(g: Grade) {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  const swap = (chunk: string, from: string | RegExp, to: string) => {
    const out = C[chunk].replace(from, to);
    if (out === C[chunk]) throw new Error(`three.js changed: ${chunk}`);
    C[chunk] = out;
  };
  // surfaces facing away from the sun are dark anyway: skip their shadow lookup
  swap('lights_fragment_begin', /\( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap/,
    '( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 ) ? getShadow( directionalShadowMap');
  // 9 taps in a smooth 3x3 tent instead of three's 16
  swap('shadowmap_pars_fragment', /(#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \))[\s\S]*?(#elif defined\( SHADOWMAP_TYPE_VSM \))/, `$1
      vec2 st = shadowCoord.xy * shadowMapSize;
      vec2 px = 1.0 / shadowMapSize;
      vec2 c = ( floor( st ) + 0.5 ) * px;
      vec2 o = fract( st ) - 0.5;
      vec3 wx = vec3( 0.5 * ( 0.5 - o.x ) * ( 0.5 - o.x ), 0.75 - o.x * o.x, 0.5 * ( 0.5 + o.x ) * ( 0.5 + o.x ) );
      vec3 wy = vec3( 0.5 * ( 0.5 - o.y ) * ( 0.5 - o.y ), 0.75 - o.y * o.y, 0.5 * ( 0.5 + o.y ) * ( 0.5 + o.y ) );
      shadow =
        wy.x * ( wx.x * texture2DCompare( shadowMap, c + vec2( -px.x, -px.y ), shadowCoord.z ) + wx.y * texture2DCompare( shadowMap, c + vec2( 0.0, -px.y ), shadowCoord.z ) + wx.z * texture2DCompare( shadowMap, c + vec2( px.x, -px.y ), shadowCoord.z ) ) +
        wy.y * ( wx.x * texture2DCompare( shadowMap, c + vec2( -px.x, 0.0 ), shadowCoord.z ) + wx.y * texture2DCompare( shadowMap, c, shadowCoord.z ) + wx.z * texture2DCompare( shadowMap, c + vec2( px.x, 0.0 ), shadowCoord.z ) ) +
        wy.z * ( wx.x * texture2DCompare( shadowMap, c + vec2( -px.x, px.y ), shadowCoord.z ) + wx.y * texture2DCompare( shadowMap, c + vec2( 0.0, px.y ), shadowCoord.z ) + wx.z * texture2DCompare( shadowMap, c + vec2( px.x, px.y ), shadowCoord.z ) );
    $2`);
  // the colour grade, only when drawing straight to the screen (the post chain has its own copy)
  const f = (v: number) => v.toFixed(4), v3 = (a: number[]) => `vec3(${a.map(f).join(', ')})`;
  C.colorspace_fragment += `
#if defined( TONE_MAPPING )
  {
    vec3 gc = gl_FragColor.rgb;
    float gl = dot( gc, vec3( .2126, .7152, .0722 ) );
    gc = mix( vec3( gl ), gc, ${f(g.sat)} );
    gc = mix( gc, gc * gc * ( 3. - 2. * gc ), ${f(g.curve)} );
    gc = ${f(g.lift)} + gc * ${f(1 - g.lift)};
    gc += mix( ${v3(g.shadowTint)}, ${v3(g.lightTint)}, smoothstep( .15, .75, gl ) );
    gl_FragColor.rgb = clamp( gc, 0., 1. );
  }
#endif
`;
}

/** Let a material read the baked sky and bounce light. Safe to call twice. */
export function bakedLight(mat: THREE.Material) {
  if (mat.userData.baked) return;
  mat.userData.baked = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    Object.assign(sh.uniforms, VOL);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVol; uniform vec3 uVolMin, uVolInv;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        {
          vec4 vp = vec4( transformed, 1. );
          #ifdef USE_INSTANCING
            vp = instanceMatrix * vp;
          #endif
          // read a little way off the surface, where the air is
          vVol = ( ( modelMatrix * vp ).xyz + inverseTransformDirection( normalize( transformedNormal ), viewMatrix ) * 0.4 - uVolMin ) * uVolInv;
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vVol; uniform highp sampler3D uVol; uniform vec3 uBounce;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec2 vl = texture( uVol, vVol ).rg;
          float sky = mix( 0.36, 1., vl.r );
          reflectedLight.indirectDiffuse *= sky;
          reflectedLight.indirectSpecular *= sky;
          reflectedLight.indirectDiffuse += material.diffuseColor * uBounce * vl.g;
          // roofed passages are lit by their lamps
          reflectedLight.indirectDiffuse += material.diffuseColor * vec3( .17, .145, .115 ) * ( 1. - vl.r ) * ( 1. - vl.r );
        }`);
  };
  const key = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => key() + '|baked';
}

/** A matt copy of a town material: same colours and textures, none of the reflection maths. */
export function matt(m: THREE.MeshStandardMaterial): THREE.MeshLambertMaterial {
  const l = new THREE.MeshLambertMaterial({
    side: m.side, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest,
    depthWrite: m.depthWrite, vertexColors: m.vertexColors, emissiveIntensity: m.emissiveIntensity, 
    polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits, fog: m.fog, flatShading: m.flatShading,
  });
  l.color.copy(m.color);
  // bare metal has no diffuse colour of its own; matt, it needs some to not turn black
  if (m.metalness > 0.4 && !m.map) l.color.lerp(new THREE.Color(0.35, 0.34, 0.32), 0.25);
  l.emissive.copy(m.emissive);
  l.map = m.map; l.normalMap = m.normalMap; l.emissiveMap = m.emissiveMap;
  l.normalScale.copy(m.normalScale);
  l.name = m.name;
  l.onBeforeCompile = m.onBeforeCompile;
  const key = m.customProgramCacheKey.bind(m);
  l.customProgramCacheKey = () => key();
  return l;
}

const CELL = 0.5;

/**
 * Fill the grid for a map. Sky: the share of 30-odd directions in which light gets through,
 * found by sweeping the whole grid once per direction (each cell takes the value of the cell it
 * looks toward), which costs milliseconds where casting rays would take many seconds.
 * Bounce: sunlit surfaces, blurred over a few metres.
 */
export function bakeLight(world: World, b: { minX: number; maxX: number; minZ: number; maxZ: number }, sun: THREE.Vector3, bounce: THREE.Color) {
  const pad = 4, top = 13;
  const x0 = b.minX - pad, z0 = b.minZ - pad, y0 = world.bottom - 0.5;
  const nx = Math.ceil((b.maxX - b.minX + pad * 2) / CELL), nz = Math.ceil((b.maxZ - b.minZ + pad * 2) / CELL), ny = Math.ceil((top - y0) / CELL);
  const n = nx * ny * nz, sx = 1, sy = nx, sz = nx * ny;
  const solid = new Uint8Array(n);
  for (const box of world.boxes) {
    const i0 = Math.max(0, Math.round((box.min.x - x0) / CELL)), i1 = Math.min(nx, Math.max(i0 + 1, Math.round((box.max.x - x0) / CELL)));
    const j0 = Math.max(0, Math.round((box.min.y - y0) / CELL)), j1 = Math.min(ny, Math.max(j0 + 1, Math.round((box.max.y - y0) / CELL)));
    const k0 = Math.max(0, Math.round((box.min.z - z0) / CELL)), k1 = Math.min(nz, Math.max(k0 + 1, Math.round((box.max.z - z0) / CELL)));
    for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) solid.fill(1, k * sz + j * sy + i0, k * sz + j * sy + Math.max(i0, i1));
  }
  const acc = new Float32Array(n), v = new Float32Array(n);
  /** Visibility along one direction: sweep from the far side, each cell blending the cells it looks at. */
  const sweep = (dx: number, dy: number, dz: number) => {
    // step to the next layer along the main axis; the offset across it is spread over four cells
    const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);
    const m = Math.max(ax, ay, az);
    const main = m === ay ? 1 : m === ax ? 0 : 2;
    const dims = [nx, ny, nz], str = [sx, sy, sz], d = [dx / m, dy / m, dz / m];
    const [a1, a2] = main === 0 ? [1, 2] : main === 1 ? [0, 2] : [0, 1];
    const sgn = d[main] > 0 ? 1 : -1;
    const f1 = Math.abs(d[a1]), f2 = Math.abs(d[a2]), s1 = d[a1] > 0 ? 1 : -1, s2 = d[a2] > 0 ? 1 : -1;
    const w00 = (1 - f1) * (1 - f2), w10 = f1 * (1 - f2), w01 = (1 - f1) * f2, w11 = f1 * f2;
    const N = dims[main], N1 = dims[a1], N2 = dims[a2], S = str[main], S1 = str[a1], S2 = str[a2];
    for (let q = 0; q < N; q++) {
      const l = sgn > 0 ? N - 1 - q : q;
      const edge = q === 0, base = l * S, up = sgn * S;
      for (let j = 0; j < N2; j++) {
        const e2 = s2 > 0 ? j === N2 - 1 : j === 0;
        let id = base + j * S2;
        for (let i = 0; i < N1; i++, id += S1) {
          if (solid[id]) { v[id] = 0; continue; }
          if (edge || e2 || (s1 > 0 ? i === N1 - 1 : i === 0)) { v[id] = 1; continue; }
          const p = id + up;
          v[id] = w00 * v[p] + w10 * v[p + s1 * S1] + w01 * v[p + s2 * S2] + w11 * v[p + s1 * S1 + s2 * S2];
        }
      }
    }
  };
  let total = 0;
  for (const [el, count] of [[12, 8], [34, 10], [58, 8], [85, 2]] as const) {
    const y = Math.sin((el * Math.PI) / 180), h = Math.cos((el * Math.PI) / 180);
    const w = 0.35 + y; // the sky overhead counts for more
    for (let i = 0; i < count; i++) {
      const a = ((i + (el % 20) / 20) / count) * Math.PI * 2;
      sweep(Math.cos(a) * h, y, Math.sin(a) * h);
      for (let c = 0; c < n; c++) acc[c] += v[c] * w;
      total += w;
    }
  }
  for (let c = 0; c < n; c++) acc[c] /= total;
  // sunlit air right next to a surface glows; spread that around
  sweep(sun.x, sun.y, sun.z);
  let glow = new Float32Array(n), tmp = new Float32Array(n);
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const c = k * sz + j * sy + i;
    if (!solid[c] && (solid[c - sy] || solid[c - 1] || solid[c + 1] || solid[c - sz] || solid[c + sz])) glow[c] = v[c];
  }
  const blur = (src: Float32Array, dst: Float32Array, st: number, len: number, other: [number, number][], r: number) => {
    const [[ca, sa], [cb, sb]] = other, inv = 1 / (2 * r + 1);
    for (let p = 0; p < ca; p++) for (let q = 0; q < cb; q++) {
      const o = p * sa + q * sb;
      let sum = 0;
      for (let i = 0; i < Math.min(r, len); i++) sum += src[o + i * st];
      for (let i = 0; i < len; i++) {
        if (i + r < len) sum += src[o + (i + r) * st];
        if (i - r - 1 >= 0) sum -= src[o + (i - r - 1) * st];
        dst[o + i * st] = sum * inv;
      }
    }
  };
  for (let pass = 0; pass < 2; pass++) {
    blur(glow, tmp, sx, nx, [[ny, sy], [nz, sz]], 3); [glow, tmp] = [tmp, glow];
    blur(glow, tmp, sz, nz, [[nx, sx], [ny, sy]], 3); [glow, tmp] = [tmp, glow];
    blur(glow, tmp, sy, ny, [[nx, sx], [nz, sz]], 2); [glow, tmp] = [tmp, glow];
  }
  // cells inside walls borrow from the open cells beside them, so filtering never bleeds black
  const out = new Uint8Array(n * 2);
  const near = [sx, -sx, sy, -sy, sz, -sz];
  for (let c = 0; c < n; c++) {
    let s = acc[c], w = solid[c] ? 0 : 1;
    if (!w) { s = 0; for (const o of near) { const p = c + o; if (p >= 0 && p < n && !solid[p]) { s += acc[p]; w++; } } s = w ? s / w : 0.5; }
    out[c * 2] = Math.min(255, s * 255 * 1.15);
    out[c * 2 + 1] = Math.min(255, glow[c] * 255 * 3.2);
  }
  const t = new THREE.Data3DTexture(out, nx, ny, nz);
  t.format = THREE.RGFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  const old = VOL.uVol.value;
  VOL.uVol.value = t;
  if (old !== blank) old?.dispose();
  VOL.uVolMin.value.set(x0, y0, z0);
  VOL.uVolInv.value.set(1 / (nx * CELL), 1 / (ny * CELL), 1 / (nz * CELL));
  VOL.uBounce.value.copy(bounce);
  baked = { out, nx, ny, nz, x0, y0, z0 };
}
let baked: { out: Uint8Array; nx: number; ny: number; nz: number; x0: number; y0: number; z0: number } | null = null;

/** How much open sky a point sees (0..1), for things lit outside the world scene such as the hands. */
export function skyAt(x: number, y: number, z: number) {
  if (!baked) return 1;
  const c = (v: number, o: number, m: number) => Math.max(0, Math.min(m - 1, Math.floor((v - o) / CELL)));
  return baked.out[(c(z, baked.z0, baked.nz) * baked.ny * baked.nx + c(y, baked.y0, baked.ny) * baked.nx + c(x, baked.x0, baked.nx)) * 2] / 255;
}
