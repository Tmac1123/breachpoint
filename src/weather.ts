import * as THREE from 'three';

/**
 * Weathering for the town's surfaces, done in the material shader so it costs no textures or
 * geometry: dirt and damp along wall bases, rain streaks, blotchy sun-faded patches, plaster
 * chipped off to show brick, and on the ground darker scuffed patches and wheel ruts.
 * Everything is driven by world position, so no two walls look the same.
 */
export interface WeatherOpts {
  /** Darkening of the band along the foot of a wall (0..1). */
  base?: number;
  /** Vertical rain streaks (0..1). */
  streaks?: number;
  /** Large blotchy variation (0..1). */
  blotch?: number;
  /** Plaster chipped off to show brick. */
  brick?: boolean;
  /** Ground: scuffed patches and ruts instead of wall weathering. */
  ground?: boolean;
  /** Ground: how much blown sand lies over the paving (0..1). */
  dust?: number;
  /** Wall paint from the geometry: aPaintA = colour above + height of the split, aPaintB = colour below + how worn it is. */
  paint?: boolean;
  /** Fade the colour toward grey, like paint left in the sun (0..1). */
  mute?: number;
}

/**
 * Noise drawn once into a texture, four kinds to a texel so one fetch feeds several effects:
 * r smooth, g the same with finer octaves on top, b smooth at twice the frequency, a another field like g.
 */
const N_CELLS = 32, N_SIZE = 512;
let noiseTex: THREE.DataTexture | null = null;
function noiseTexture() {
  if (noiseTex) return noiseTex;
  const hash = (x: number, y: number, s: number) => { const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
  const vn = (u: number, v: number, cells: number, s: number) => {
    const x = Math.floor(u), y = Math.floor(v), fx = u - x, fy = v - y, a = fx * fx * (3 - 2 * fx), b = fy * fy * (3 - 2 * fy);
    const h = (i: number, j: number) => hash((x + i) % cells, (y + j) % cells, s);
    return (h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b;
  };
  const d = new Uint8Array(N_SIZE * N_SIZE * 4), k = N_CELLS / N_SIZE;
  for (let j = 0; j < N_SIZE; j++) for (let i = 0; i < N_SIZE; i++) {
    const u = (i + 0.5) * k, v = (j + 0.5) * k, o = (j * N_SIZE + i) * 4;
    const n = vn(u, v, N_CELLS, 1);
    d[o] = n * 255;
    d[o + 1] = (0.5 * n + 0.25 * vn(u * 2, v * 2, N_CELLS * 2, 2) + 0.125 * vn(u * 4, v * 4, N_CELLS * 4, 3) + 0.0625 * vn(u * 8, v * 8, N_CELLS * 8, 4)) * 255;
    d[o + 2] = vn(u * 2, v * 2, N_CELLS * 2, 5) * 255;
    d[o + 3] = (0.5 * vn(u, v, N_CELLS, 6) + 0.25 * vn(u * 2, v * 2, N_CELLS * 2, 7) + 0.125 * vn(u * 4, v * 4, N_CELLS * 4, 8) + 0.0625 * vn(u * 8, v * 8, N_CELLS * 8, 9)) * 255;
  }
  const t = new THREE.DataTexture(d, N_SIZE, N_SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return (noiseTex = t);
}

const NOISE = /* glsl */ `
  uniform sampler2D uNoise;
  float wHash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  vec4 wTex(vec2 p) { return texture2D(uNoise, p / ${N_CELLS}.); }
`;

const WALL = /* glsl */ `
  {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(.3, .5, .2))), W_MUTE);
    vec3 wn = normalize(vWNorm);
    vec3 wp = vWPos;
    if (abs(wn.y) < 0.6) {
      float along = abs(wn.x) > abs(wn.z) ? wp.z : wp.x;
      vec2 q = vec2(along, wp.y);
      vec4 nA = wTex(q * 0.6 + vec2(5.1, 9.4)), nB = wTex(q * 0.22 + 3.7), nS = wTex(vec2(along * 3.1, wp.y * 0.09 + 11.));
      #if defined( W_PAINT ) || defined( W_BRICK )
        vec4 nF = wTex(q * 8.3);
      #endif
      #ifdef W_PAINT
        // two coats of old paint, flaking off to grey plaster in ragged patches
        float split = vPaintA.w + (nA.b - 0.5) * 0.08;
        vec3 paint = mix(vPaintB.rgb, vPaintA.rgb, smoothstep(split - 0.02, split + 0.02, wp.y));
        float flake = nA.g + 0.09 * (nF.r - 0.5) - (0.72 - 0.3 * vPaintB.w);
        float worn = smoothstep(0.0, 0.025, flake);
        paint *= 1. + smoothstep(-0.03, 0.0, flake) * (1. - worn) * 0.10;
        paint = mix(paint, mix(paint * 0.9, vec3(0.57, 0.54, 0.51), 0.62) * (0.86 + 0.26 * nF.b), worn);
        // hairline cracks
        paint *= 1. - 0.3 * (1. - smoothstep(0.0005, 0.0018, abs(nB.a - 0.47))) * smoothstep(0.55, 0.7, nB.b);
        diffuseColor.rgb *= paint;
      #endif
      float dirt = 1.;
      // blotchy sun-bleached and grimy patches
      dirt += (nB.g - 0.5) * 0.5 * W_BLOTCH;
      // damp and kicked-up dirt along the foot of the wall, with a ragged top edge
      dirt -= (1. - smoothstep(0.0, 0.55 + 0.8 * nA.b, wp.y)) * W_BASE;
      // rain streaks running down from ledges and sills
      dirt -= smoothstep(0.18, 0.5, nS.r * nS.b) * W_STREAKS * (0.6 + 0.4 * nA.r);
      diffuseColor.rgb *= clamp(dirt, 0.45, 1.25);
      #ifdef W_BRICK
        // chipped plaster: brick showing through in ragged patches, with a shaded rim
        float m = nA.a + 0.1 * nF.b;
        float band = smoothstep(0.25, 0.6, wp.y) * (1. - smoothstep(6.5, 8., wp.y));
        float hole = smoothstep(0.690, 0.697, m) * band;
        float rim = (smoothstep(0.662, 0.690, m) - hole) * band;
        if (hole > 0.) {
          float bh = 0.085, bw = 0.26;
          float row = floor(wp.y / bh);
          float u = along / bw + 0.5 * mod(row, 2.);
          vec2 cell = vec2(floor(u), row);
          vec2 f = vec2(fract(u), fract(wp.y / bh));
          float joint = min(min(f.x, 1. - f.x) * bw, min(f.y, 1. - f.y) * bh);
          float mortar = 1. - smoothstep(0.005, 0.011, joint);
          vec3 brick = mix(vec3(0.33, 0.20, 0.14), vec3(0.46, 0.32, 0.235), wHash(cell)) * (0.85 + 0.3 * nF.r);
          vec3 col = mix(brick, vec3(0.40, 0.375, 0.345), mortar);
          diffuseColor.rgb = mix(diffuseColor.rgb, col, hole);
        }
        diffuseColor.rgb *= 1. - rim * 0.35;
      #endif
    } else if (wn.y > 0.6) {
      // tops of ledges and walls collect dust
      diffuseColor.rgb *= 0.9 + 0.2 * wTex(wp.xz * 0.5).g;
    }
  }
`;

const GROUND = /* glsl */ `
  {
    vec3 wp = vWPos;
    vec4 gA = wTex(wp.xz * 0.08 + 1.3), gB = wTex(wp.xz * 0.66 + 7.1);
    // broad darker and lighter patches of packed and loose sand
    float g = 1. + (gA.g - 0.5) * 0.55 * W_BLOTCH + (gB.g - 0.5) * 0.18;
    #if W_DUST > 0
      // blown sand: thick in drifts, thin where feet and wheels keep the paving clear
      vec4 gC = wTex(wp.xz * 7.3);
      float drift = gA.a + 0.22 * (gB.b - 0.5);
      float edge = 1. - float(W_DUST) * 0.01;
      float sand = smoothstep(edge * 0.55 + 0.10, edge * 0.55 + 0.24, drift);
      float lum = dot(diffuseColor.rgb, vec3(.33));
      // packed earth with grit and pebbles in it
      vec3 dirt = vec3(0.315, 0.238, 0.165) * (0.42 + 0.95 * gC.g + 0.48 * gB.a + 0.42 * smoothstep(0.74, 0.9, gC.b) - 0.26 * smoothstep(0.3, 0.12, gC.b));
      // the stones still show faintly through a thin layer
      diffuseColor.rgb = mix(diffuseColor.rgb, dirt * (0.78 + 0.5 * lum), sand * 0.94);
    #endif
    diffuseColor.rgb *= clamp(g, 0.55, 1.25);
  }
`;

export function weather(mat: THREE.MeshStandardMaterial, o: WeatherOpts) {
  const key = `weather:${o.ground ? 'g' : 'w'}${o.base ?? 0}:${o.streaks ?? 0}:${o.blotch ?? 0}:${o.brick ? 1 : 0}:${o.dust ?? 0}:${o.mute ?? 0}:${o.paint ? 1 : 0}`;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    sh.uniforms.uNoise = { value: noiseTexture() };
    sh.defines = { ...(sh.defines ?? {}), W_BASE: (o.base ?? 0.3).toFixed(3), W_STREAKS: (o.streaks ?? 0.15).toFixed(3), W_BLOTCH: (o.blotch ?? 0.5).toFixed(3), W_MUTE: (o.mute ?? 0).toFixed(3), W_DUST: Math.round((o.dust ?? 0) * 100) };
    if (o.brick) sh.defines.W_BRICK = '';
    if (o.paint) sh.defines.W_PAINT = '';
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\n#ifdef W_PAINT\nattribute vec4 aPaintA, aPaintB; varying vec4 vPaintA, vPaintB;\n#endif')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * objectNormal);\n#ifdef W_PAINT\nvPaintA = aPaintA; vPaintB = aPaintB;\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\n#ifdef W_PAINT\nvarying vec4 vPaintA, vPaintB;\n#endif\n' + NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + (o.ground ? GROUND : WALL));
  };
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => prevKey() + key;
  mat.needsUpdate = true;
}
