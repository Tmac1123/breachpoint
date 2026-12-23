import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FastGTAOPass, FoldedBloomPass, GradedOutputPass, ShadowCache } from './post';
import { patchShaders } from './lighting';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface Preset {
  tex: number; // texture resolution
  maxPixels: number; // most pixels drawn per frame, in millions (never more than the screen has)
  shadowSize: number; // 0 = no shadows
  ao: number; // GTAO samples, 0 = off
  bloom: boolean;
  extra: boolean; // stones, wall grime, rounded crates
  aniso: number;
}

/**
 * Low to high draw straight to the screen: baked soft light, one sun shadow, hardware
 * anti-aliasing. Only "ultra" (or switching the effects on by hand) pays for full-screen passes.
 */
export const PRESETS: Record<Quality, Preset> = {
  low: { tex: 512, maxPixels: 1.0, shadowSize: 2048, ao: 0, bloom: false, extra: false, aniso: 2 },
  medium: { tex: 1024, maxPixels: 1.6, shadowSize: 2048, ao: 0, bloom: false, extra: true, aniso: 4 },
  high: { tex: 1024, maxPixels: 4.2, shadowSize: 4096, ao: 0, bloom: false, extra: true, aniso: 8 },
  ultra: { tex: 2048, maxPixels: 8.3, shadowSize: 4096, ao: 16, bloom: true, extra: true, aniso: 16 },
};

export const SUN_DIR = new THREE.Vector3(0.5, 0.76, 0.36).normalize();

/**
 * Contrast-adaptive sharpening (after AMD's FidelityFX CAS idea): sharpens more where local
 * contrast is low, so far-away walls and players get their edges back without halos on
 * edges that are already hard. Strength 0..1.
 */
const SharpenShader = {
  uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 1920, 1 / 1080) }, uAmount: { value: 0.5 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 uTexel; uniform float uAmount; varying vec2 vUv;
    void main(){
      vec3 e = texture2D(tDiffuse, vUv).rgb;
      vec3 b = texture2D(tDiffuse, vUv + vec2(0., -uTexel.y)).rgb;
      vec3 d = texture2D(tDiffuse, vUv + vec2(-uTexel.x, 0.)).rgb;
      vec3 f = texture2D(tDiffuse, vUv + vec2(uTexel.x, 0.)).rgb;
      vec3 h = texture2D(tDiffuse, vUv + vec2(0., uTexel.y)).rgb;
      vec3 mn = min(e, min(min(b, d), min(f, h)));
      vec3 mx = max(e, max(max(b, d), max(f, h)));
      vec3 amp = sqrt(clamp(min(mn, 1. - mx) / max(mx, 1e-4), 0., 1.));
      vec3 w = -amp / mix(8., 5., uAmount);
      vec3 c = (e + (b + d + f + h) * w) / (1. + 4. * w);
      gl_FragColor = vec4(clamp(c, 0., 1.), 1.); }`,
};

/** Video options on top of a preset (the CS2-style advanced video settings). */
export interface VideoOpts {
  renderScale: number; // 0.5..1 of native resolution (below 1 turns auto resolution off)
  sharpen: number; // 0..1
  aa: boolean;
  shadows: 0 | 1 | 2 | 3;
  aniso: number;
  ao: boolean;
  bloom: boolean;
  haze: 0 | 1 | 2;
  brightness: number;
}

const SKY_FRAG = /* glsl */ `
  uniform vec3 sunDir; uniform float uDesat; uniform vec3 uZen, uHor; uniform float uCloud; varying vec3 vDir;
  float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float n2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h2(i),h2(i+vec2(1,0)),f.x), mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x), f.y); }
  float fbm(vec2 p){ float s=0., a=.5; for(int i=0;i<6;i++){ s+=a*n2(p); p*=2.03; a*=.5; } return s; }
  void main(){
    vec3 d = normalize(vDir);
    float h = max(d.y, 0.);
    vec3 zen = uZen, hor = uHor;
    vec3 col = mix(hor, zen, pow(h, 0.45));
    if (d.y < 0.) col = hor * 0.85;
    float sd = max(dot(d, sunDir), 0.);
    col += vec3(1., .92, .75) * pow(sd, 900.) * 40. + vec3(1., .85, .6) * pow(sd, 6.) * 0.25;
    vec2 p = d.xz / (d.y + 0.12) * 1.3;
    // fair-weather cumulus: ragged by a slow warp, lit on the side that faces the sun
    p += 0.35 * vec2(n2(p * 1.1 + 7.), n2(p * 1.1 + 19.));
    float dens = fbm(p);
    float c = uCloud * smoothstep(0.52, 0.72, dens) * smoothstep(0.02, 0.22, d.y);
    float lit = clamp(0.55 + (dens - fbm(p + normalize(sunDir.xz) * 0.16)) * 3.2, 0., 1.);
    vec3 cc = mix(vec3(0.60, 0.67, 0.80), vec3(1.12, 1.09, 1.03), lit);
    col = mix(col, cc, c);
    // the copy used for image-based lighting is less blue and warmer below the horizon:
    // shade on pale stone otherwise went saturated blue (it lit soles and contact shadows blue)
    float L = dot(col, vec3(.2126,.7152,.0722));
    col = mix(col, vec3(L) * vec3(1.04, 1., .93), uDesat);
    if (d.y < 0.) col = mix(col, vec3(.78, .68, .54), uDesat * .8);
    gl_FragColor = vec4(col, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Shared sky uniforms (both domes read them), set by Graphics.applyLook. */
const SKY = { zen: new THREE.Color(0.16, 0.34, 0.66), hor: new THREE.Color(0.78, 0.80, 0.80), cloud: { value: 0.6 } };

/**
 * The whole lighting and colour look in one place: sky, sun, sky fill, fog and the grade.
 * Colours are linear RGB triples.
 */
export interface Look {
  zen: number[]; hor: number[]; cloud: number;
  sun: number[]; sunI: number;
  hemiSky: number[]; hemiGround: number[]; hemiI: number;
  envI: number; fog: number[];
  sat: number; curve: number; lift: number; shadowTint: number[]; lightTint: number[]; vig: number;
}
export const LOOK: Look = {
  // a dusty, sun-bleached noon: pale hazy sky, soft bright shade, muted plaster, nothing glossy
  zen: [0.13, 0.27, 0.5], hor: [0.62, 0.72, 0.8], cloud: 0.5,
  sun: [1, 0.92, 0.79], sunI: 4.0,
  hemiSky: [0.76, 0.84, 1.0], hemiGround: [0.58, 0.54, 0.5], hemiI: 1.6,
  envI: 0.6, fog: [0.68, 0.73, 0.76],
  sat: 0.94, curve: 0.3, lift: 0.01, shadowTint: [0, 0.002, 0.006], lightTint: [0.006, 0.003, -0.006], vig: 0.95,
};

function skyDome(desat = 0): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    uniforms: { sunDir: { value: SUN_DIR }, uDesat: { value: desat }, uZen: { value: SKY.zen }, uHor: { value: SKY.hor }, uCloud: SKY.cloud },
    // just inside the far plane, so the depth test keeps it behind everything
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position.z = gl_Position.w * 0.99999; }',
    fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const s = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 24), m);
  s.frustumCulled = false;
  return s;
}

/** The sky on screen: a painted cube, so a pixel of sky costs one lookup instead of two layers of cloud noise. */
function skyBox(cube: THREE.WebGLCubeRenderTarget): THREE.Mesh {
  const m = new THREE.ShaderMaterial({
    uniforms: { uCube: { value: cube.texture } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = vec3(-position.x, position.yz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); gl_Position.z = gl_Position.w * 0.99999; }',
    fragmentShader: 'uniform samplerCube uCube; varying vec3 vDir; void main(){ gl_FragColor = vec4(textureCube(uCube, vDir).rgb, 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    side: THREE.BackSide, depthWrite: false, fog: false,
  });
  const s = new THREE.Mesh(new THREE.BoxGeometry(400, 400, 400), m);
  s.frustumCulled = false;
  // drawn after all solid geometry, so only where sky is actually visible
  s.renderOrder = 1e6;
  return s;
}

const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 60.0), c.a);
    }`,
};

/**
 * The first-person hands and gun, drawn into the world's HDR buffer after the AO: they get the
 * same bloom, colour grade, anti-aliasing and sharpening as the world, instead of being pasted
 * over the finished frame with raw edges.
 */
class OverlayPass extends Pass {
  view: { scene: THREE.Scene; camera: THREE.Camera } | null = null;
  constructor() { super(); this.needsSwap = false; }
  override render(r: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    if (!this.view) return;
    r.setRenderTarget(readBuffer);
    r.clearDepth();
    r.shadowMap.needsUpdate = this.shadows;
    r.render(this.view.scene, this.view.camera);
  }
  shadows = true;
}

/**
 * What auto quality gives up, in order, when the graphics card can't keep up. Each step is instant
 * (nothing is recompiled or reloaded). `px` caps the pixels drawn, in millions (a 1080p screen is 2.1).
 */
interface Step { ao: boolean; bloom: boolean; aa: boolean; sharpen: boolean; vmShadow: boolean; px: number }
const STEPS: Step[] = [
  { ao: true, bloom: true, aa: true, sharpen: true, vmShadow: true, px: 99 },
  { ao: false, bloom: true, aa: true, sharpen: true, vmShadow: true, px: 2.1 },
  { ao: false, bloom: false, aa: true, sharpen: false, vmShadow: false, px: 1.5 },
  { ao: false, bloom: false, aa: true, sharpen: false, vmShadow: false, px: 1.1 },
  { ao: false, bloom: false, aa: true, sharpen: false, vmShadow: false, px: 0.75 },
  { ao: false, bloom: false, aa: false, sharpen: false, vmShadow: false, px: 0.5 },
];

/** The graphics card's name as the browser reports it ('' when hidden). */
export function gpuName(gl: WebGL2RenderingContext) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  } catch { return ''; }
}
/** Chrome draws without the graphics card at all: every game crawls until that's switched back on. */
export const isSoftwareGpu = (name: string) => /swiftshader|llvmpipe|software|basic render/i.test(name);
/** First guess before anything is measured: integrated graphics start a step or two down. */
function guessStep(name: string) {
  if (isSoftwareGpu(name)) return 5;
  if (/intel.*(hd graphics|uhd)|mali|adreno|powervr|videocore/i.test(name)) return 3;
  if (/intel.*iris|vega|radeon\(tm\) graphics|radeon graphics|geforce (mx|gt|9\d\dm|8\d\dm)/i.test(name)) return 2;
  return 1; // one step below full: it climbs by itself within seconds on anything quick
}
const STEP_KEY = 'bp.autostep.v2';

/**
 * Owns the renderer, lighting, sky, post effects and auto quality, which gives up detail when the
 * graphics card can't keep up and brings it back when there is headroom.
 */
export class Graphics {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  preset: Preset = PRESETS.high;
  quality: Quality | null = null;
  private autoOn = true;
  scale = 1; // extra resolution factor, for tests
  /** Auto quality: how far down STEPS we are (0 = everything the settings ask for). */
  step = 0;
  readonly gpu: string;
  readonly software: boolean;
  private overlayPass: OverlayPass | null = null;
  private guardPass: ShaderPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private bloomPass: FoldedBloomPass | null = null;
  /** The browser lost the graphics card (driver reset, sleep) and got it back. */
  onContext: ((lost: boolean) => void) | null = null;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private aoPass: FastGTAOPass | null = null;
  shadows: ShadowCache;
  private outPass: GradedOutputPass | null = null;
  look: Look = { ...LOOK };
  private envScene = new THREE.Scene();
  private skyCube = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: false, minFilter: THREE.LinearFilter });
  private envDome = skyDome(0.6);
  /** Sky lighting for the first-person hands and gun. */
  vmEnv: THREE.Texture | null = null;
  private frameTimes: number[] = [];
  private resT = 0;
  private camera: THREE.Camera = new THREE.PerspectiveCamera();
  private sharpenPass: ShaderPass | null = null;
  opts: VideoOpts = { renderScale: 1, sharpen: 0, aa: true, shadows: 3, aniso: 8, ao: false, bloom: false, haze: 1, brightness: 1 };

  constructor(host: HTMLElement, lowLatency = false, msaa = true) {
    patchShaders(this.look);
    // low-latency canvas: 'desynchronized' lets Chrome hand frames to the display without waiting
    // on the page compositor (about a frame less input lag where supported; ignored elsewhere)
    const canvas = document.createElement('canvas');
    const ctxAttrs = { alpha: false, antialias: msaa, depth: true, stencil: false, powerPreference: 'high-performance', desynchronized: lowLatency, premultipliedAlpha: true, preserveDrawingBuffer: false } as WebGLContextAttributes;
    const context = canvas.getContext('webgl2', ctxAttrs) ?? undefined;
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: msaa, powerPreference: 'high-performance', stencil: false });
    this.gpu = gpuName(this.renderer.getContext() as WebGL2RenderingContext);
    this.software = isSoftwareGpu(this.gpu);
    this.step = this.savedStep();
    // three.js re-uploads its own textures and buffers after a lost context; the shadow cache, sky
    // lighting and post buffers are ours to rebuild
    canvas.addEventListener('webglcontextlost', () => this.onContext?.(true));
    canvas.addEventListener('webglcontextrestored', () => {
      this.shadows.reset();
      this.applyLook({ zen: this.look.zen });
      if (this.quality) this.setQuality(this.quality);
      this.onContext?.(false);
    });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);

    const s = this.scene;
    s.add(skyBox(this.skyCube));
    this.envScene.add(this.envDome);
    s.fog = new THREE.Fog(0xcfcfc8, 140, 520);

    this.hemi = new THREE.HemisphereLight(0xdde6ef, 0xc8a274, 0.9); // warm bounce off the sandy ground
    s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 3.8);
    this.sun.position.copy(SUN_DIR).multiplyScalar(80);
    this.sun.target.position.set(0, 0, 0);
    const sc = this.sun.shadow.camera;
    sc.left = -52; sc.right = 52; sc.top = 52; sc.bottom = -52; sc.near = 10; sc.far = 180;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    s.add(this.sun, this.sun.target);
    this.shadows = new ShadowCache(this.renderer, this.sun, SUN_DIR);
    this.applyLook(LOOK);
  }

  /** Aim the sun's shadow map at the whole map, no more and no less, so every texel counts. */
  fitSun(b: { minX: number; maxX: number; minZ: number; maxZ: number }, low = 0) {
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.copy(SUN_DIR).multiplyScalar(110).add(this.sun.target.position);
    const m = new THREE.Matrix4().lookAt(this.sun.position, this.sun.target.position, new THREE.Vector3(0, 1, 0)).setPosition(this.sun.position).invert();
    const box = new THREE.Box3(), p = new THREE.Vector3();
    for (const x of [b.minX - 1, b.maxX + 1]) for (const z of [b.minZ - 1, b.maxZ + 1]) for (const y of [low - 0.5, 7]) box.expandByPoint(p.set(x, y, z).applyMatrix4(m));
    const c = this.sun.shadow.camera;
    c.left = box.min.x; c.right = box.max.x; c.bottom = box.min.y; c.top = box.max.y;
    c.near = Math.max(1, -box.max.z - 30); c.far = -box.min.z + 5;
    c.updateProjectionMatrix();
    this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld();
    this.shadows.dirty = true;
  }

  /** Set any part of the look; the sky lighting (environment map) is rebuilt when the sky changes. */
  applyLook(l: Partial<Look>) {
    const L = Object.assign(this.look, l);
    const c = (a: number[]) => new THREE.Color(a[0], a[1], a[2]);
    SKY.zen.copy(c(L.zen)); SKY.hor.copy(c(L.hor)); SKY.cloud.value = L.cloud;
    this.sun.color.copy(c(L.sun)); this.sun.intensity = L.sunI;
    this.hemi.color.copy(c(L.hemiSky)); this.hemi.groundColor.copy(c(L.hemiGround)); this.baseHemi = L.hemiI;
    this.hemi.intensity = this.sun.castShadow || !this.quality ? L.hemiI : L.hemiI * 1.33;
    (this.scene.fog as THREE.Fog).color.copy(c(L.fog));
    if (!l || 'zen' in l || 'hor' in l || 'cloud' in l || !this.scene.environment) {
      const mat = this.envDome.material as THREE.ShaderMaterial, des = mat.uniforms.uDesat.value as number;
      mat.uniforms.uDesat.value = 0;
      const cc = new THREE.CubeCamera(0.1, 1000, this.skyCube), ac = this.renderer.autoClear;
      this.renderer.autoClear = true;
      cc.update(this.renderer, this.envScene);
      this.renderer.autoClear = ac;
      mat.uniforms.uDesat.value = des;
      const pm = new THREE.PMREMGenerator(this.renderer);
      const old = this.scene.environment;
      this.scene.environment = pm.fromScene(this.envScene, 0.02).texture;
      old?.dispose();
      // the hands and gun get a nearly neutral copy: dark steel right by the eye mirrored so much
      // blue sky that every gun looked navy
      const dome = this.envDome.material as THREE.ShaderMaterial, keep = dome.uniforms.uDesat.value as number;
      dome.uniforms.uDesat.value = 0.88;
      this.vmEnv?.dispose();
      this.vmEnv = pm.fromScene(this.envScene, 0.01).texture;
      dome.uniforms.uDesat.value = keep;
      pm.dispose();
      this.onEnv?.(this.vmEnv);
    }
    this.scene.environmentIntensity = L.envI;
    this.outPass?.setLook(L);
  }
  private baseHemi = 0.9;
  /** Called when the environment map is rebuilt (the first-person scene shares it). */
  onEnv: ((t: THREE.Texture) => void) | null = null;

  /** Apply video options; cheap ones take effect at once, the rest rebuild the post chain. */
  configure(o: VideoOpts) {
    this.opts = { ...o };
    this.renderer.toneMappingExposure = o.brightness;
    const fog = this.scene.fog as THREE.Fog;
    // haze: off, clear (CS2-like: only the far end of long sightlines softens), or the old atmospheric look
    [fog.near, fog.far] = o.haze === 0 ? [900, 2000] : o.haze === 1 ? [60, 420] : [70, 300];
    if (this.quality) this.setQuality(this.quality);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.preset = PRESETS[q];
    const o = this.opts;
    const p = { ...this.preset, aniso: o.aniso, ao: o.ao ? this.preset.ao || 16 : 0, bloom: o.bloom, shadowSize: [0, 1024, 2048, 4096][o.shadows] };
    this.preset = p;
    const r = this.renderer;
    const shadows = p.shadowSize > 0;
    r.shadowMap.enabled = shadows;
    // the sun never moves: the town's shadow is cached (ShadowCache) and render() redraws only
    // moving casters each frame
    r.shadowMap.autoUpdate = false;
    r.shadowMap.needsUpdate = true;
    this.shadows.dirty = true;
    this.sun.castShadow = shadows;
    const size = Math.min(p.shadowSize, r.capabilities.maxTextureSize);
    if (shadows && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.hemi.intensity = shadows ? this.baseHemi : this.baseHemi * 1.33;
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mm of Array.isArray(m) ? m : [m]) {
        mm.needsUpdate = true;
        for (const k of ['map', 'normalMap', 'roughnessMap'] as const) {
          const t = (mm as THREE.MeshStandardMaterial)[k];
          if (t) { t.anisotropy = Math.min(p.aniso, r.capabilities.getMaxAnisotropy()); t.needsUpdate = true; }
        }
      }
    });
    this.scale = 1;
    this.buildComposer();
    this.applyStep();
    this.resize(true);
  }

  private savedStep() {
    try {
      const j = JSON.parse(localStorage.getItem(STEP_KEY) ?? 'null') as { gpu: string; step: number } | null;
      if (j && j.gpu === this.gpu && j.step >= 0 && j.step < STEPS.length) return j.step;
    } catch { /* blocked or broken storage */ }
    return guessStep(this.gpu);
  }
  private get auto() { return this.autoRes; }
  private get cur() { return STEPS[this.auto ? this.step : 0]; }
  /** Switch auto quality on or off (off: exactly what the settings say, whatever the frame rate). */
  get autoRes() { return this.autoOn; }
  set autoRes(on: boolean) {
    this.autoOn = on;
    this.applyStep();
    this.resize();
  }
  /** Turn passes on or off for the current step; costs nothing but the switch. */
  private applyStep() {
    const s = this.cur;
    if (this.aoPass) this.aoPass.enabled = s.ao;
    if (this.guardPass) this.guardPass.enabled = !this.aoPass?.enabled;
    if (this.bloomPass) this.bloomPass.enabled = s.bloom;
    if (this.smaaPass) this.smaaPass.enabled = s.aa;
    if (this.sharpenPass) this.sharpenPass.enabled = s.sharpen;
    if (this.overlayPass) this.overlayPass.shadows = s.vmShadow;
  }
  private setStep(n: number) {
    n = Math.max(0, Math.min(STEPS.length - 1, n));
    if (n === this.step) return;
    this.step = n;
    try { localStorage.setItem(STEP_KEY, JSON.stringify({ gpu: this.gpu, step: n })); } catch { /* blocked storage */ }
    this.applyStep();
    this.resize();
  }

  private buildComposer() {
    this.composer?.dispose();
    this.composer = null;
    this.aoPass = null;
    this.overlayPass = null; this.guardPass = null; this.smaaPass = null; this.bloomPass = null; this.sharpenPass = null;
    // the fast path: no full-screen passes, straight to the anti-aliased screen buffer
    if (!this.preset.ao && !this.preset.bloom && !(this.opts.sharpen > 0)) return;
    // the scene targets carry a depth texture: the AO reads the depth the main pass drew
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1) });
    const c = new EffectComposer(this.renderer, rt);
    // its own depth texture: a cloned one shares the GL texture with rt1 (a feedback loop)
    c.renderTarget2.depthTexture = new THREE.DepthTexture(1, 1);
    this.renderPass = new RenderPass(this.scene, this.camera);
    c.addPass(this.renderPass);
    if (this.preset.ao) {
      const ao = new FastGTAOPass(this.scene, this.camera, innerWidth, innerHeight);
      ao.blendIntensity = 0.9;
      ao.updateGtaoMaterial({ radius: 1.0, distanceExponent: 1.2, thickness: 1, scale: 1, samples: this.preset.ao });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, rings: 2, samples: this.preset.ao });
      ao.setPdRadius(6);
      // also clamps NaN/Inf (see below), so no separate guard pass
      c.addPass(ao);
      this.aoPass = ao;
    }
    // NaN/Inf guard: one bad pixel (a very bright light right next to a wall overflows half floats)
    // would otherwise be smeared by bloom into a black box. The AO pass does this itself when it runs.
    this.guardPass = new ShaderPass(SanitizeShader);
    c.addPass(this.guardPass);
    this.overlayPass = new OverlayPass();
    c.addPass(this.overlayPass);
    // bloom only on what is brighter than sunlit plaster (lamps, muzzle flashes, fire, flashbangs):
    // a low threshold made every sunny wall glow, which read as blur at a distance
    const out = new GradedOutputPass();
    this.outPass = out;
    out.setLook(this.look);
    if (this.preset.bloom) {
      out.bloom = new FoldedBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.45, 2.2);
      c.addPass(out.bloom);
      this.bloomPass = out.bloom;
    }
    // bloom add, tone mapping, sRGB and the colour grade in one pass
    c.addPass(out);
    if (this.opts.aa) c.addPass((this.smaaPass = new SMAAPass(innerWidth, innerHeight)));
    if (this.opts.sharpen > 0) {
      const sp = new ShaderPass(SharpenShader);
      sp.uniforms.uAmount.value = this.opts.sharpen;
      c.addPass(sp);
      this.sharpenPass = sp;
    }
    this.composer = c;
  }

  /**
   * Render resolution in device pixels per CSS pixel: the screen's own, cut down to the pixel
   * budget of the preset and of the current auto-quality step. A fixed render scale below 100%
   * is applied on top.
   */
  private ratio() {
    const dpr = devicePixelRatio || 1;
    const css = Math.max(1, innerWidth * innerHeight) / 1e6;
    const budget = Math.min(this.preset.maxPixels, this.auto ? this.cur.px : 99);
    return Math.max(0.4, Math.min(dpr, Math.sqrt(budget / css)) * this.opts.renderScale * this.scale);
  }

  private sizeKey = '';
  resize(force = false) {
    const ratio = this.ratio();
    // auto resolution can ask for the same size again (it is clamped at native): reallocating
    // every buffer for nothing is a visible hitch
    const key = `${ratio}|${innerWidth}|${innerHeight}|${this.composer ? this.composer.passes.length : 0}`;
    if (!force && key === this.sizeKey) return;
    this.sizeKey = key;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth, innerHeight);
    if (this.composer) {
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(innerWidth, innerHeight);
    }
    // sharpening amount rises a little when rendering below native, like FSR's upscale sharpening
    if (this.sharpenPass) {
      this.sharpenPass.uniforms.uTexel.value.set(1 / (innerWidth * ratio), 1 / (innerHeight * ratio));
      this.sharpenPass.uniforms.uAmount.value = Math.min(1, this.opts.sharpen + (ratio < (devicePixelRatio || 1) ? 0.2 : 0));
    }
  }

  private vsync: number[] = [];
  private probeT = 0;
  private probeWait = 20;
  private cpuTimes: number[] = [];
  private stuck = 0;
  private before = 0;
  /**
   * Measure frame time and adjust the picture to it. Call once per frame with the real frame time
   * and how much of it the game's own code took (seconds).
   * It walks down STEPS. After a calm spell it tries one step
   * back up; if that stutters it goes back and waits twice as long before the next try. When the
   * game code itself is the slow part, or two steps down didn't help, fewer pixels can't fix it,
   * so the picture is left alone.
   */
  adapt(dt: number, cpu = 0) {
    if (!this.auto || dt > 0.6) return; // over half a second: the tab was away or something loaded
    this.frameTimes.push(dt);
    this.cpuTimes.push(cpu);
    this.resT += dt;
    if (this.resT < 1.2 || this.frameTimes.length < 6) return;
    const sorted = this.frameTimes.slice().sort((a, b) => a - b);
    const n = sorted.length;
    const p50 = sorted[Math.floor(n * 0.5)], p75 = sorted[Math.floor(n * 0.75)];
    const cpu50 = this.cpuTimes.sort((a, b) => a - b)[Math.floor(n * 0.5)];
    // refresh interval: the quickest typical frame over the last ~10 s
    this.vsync.push(sorted[Math.floor(n * 0.1)]);
    if (this.vsync.length > 8) this.vsync.shift();
    const refresh = Math.max(1 / 360, Math.min(...this.vsync));
    let miss = 0;
    for (const t of sorted) if (t > refresh * 1.5 + 0.002) miss++;
    const missing = miss / n > 0.06;
    this.frameTimes.length = 0;
    this.cpuTimes.length = 0;
    const span = this.resT;
    this.resT = 0;
    const slow = p75 > 1 / 50;
    if (slow && cpu50 > p50 * 0.75) return; // the processor is the limit, not the graphics card
    if (this.probeT < 0 && (slow || missing)) this.probeWait = Math.min(600, this.probeWait * 2); // the last step up didn't hold
    if (slow || miss / n > 0.3) {
      // did the last step down buy anything? twice without a gain: stop giving things up
      if (this.before) this.stuck = p50 > this.before * 0.93 ? this.stuck + 1 : 0;
      this.before = p50;
      this.probeT = 0;
      if (this.stuck < 2) this.setStep(this.step + (p75 > 1 / 22 ? 2 : 1));
    } else {
      this.before = 0;
      this.stuck = 0;
      if (this.step > 0) {
        const easy = p75 < 1 / 100;
        if ((this.probeT += span) > (easy ? 4 : this.probeWait)) {
          this.probeT = -10; // on trial for 10 s
          this.setStep(this.step - 1);
        }
      }
    }
  }

  /** Render the world, then the first-person gun on top. */
  render(camera: THREE.Camera, overlay?: { scene: THREE.Scene; camera: THREE.Camera }) {
    const r = this.renderer;
    r.shadowMap.needsUpdate = true; // only moving casters are redrawn (ShadowCache)
    this.shadows.prime();
    r.clear();
    if (this.composer && this.renderPass) {
      if (this.camera !== camera) {
        this.camera = camera;
        this.renderPass.camera = camera;
        if (this.aoPass) this.aoPass.camera = camera;
      }
      if (this.overlayPass) { this.overlayPass.view = overlay ?? null; overlay = undefined; }
      this.composer.render();
    } else {
      r.render(this.scene, camera);
    }
    if (overlay) {
      r.clearDepth();
      r.render(overlay.scene, overlay.camera);
    }
  }

  /**
   * Compile every shader and upload every texture up front, so the first shot, smoke or weapon
   * switch in a match doesn't stall. Shaders depend on what they draw into, so this has to run
   * with the post chain's buffer bound (compiling for the screen would build the wrong ones).
   */
  warmup(camera: THREE.Camera, extra?: THREE.Scene, extraCamera?: THREE.Camera) {
    const r = this.renderer, prev = r.getRenderTarget();
    r.setRenderTarget(this.composer ? this.composer.renderTarget1 : null);
    r.compile(this.scene, camera);
    if (extra) r.compile(extra, extraCamera ?? camera);
    r.setRenderTarget(prev);
    const seen = new Set<THREE.Texture>();
    for (const root of extra ? [this.scene, extra] : [this.scene]) root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mm of [m].flat()) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap'] as const) {
        const t = (mm as THREE.MeshStandardMaterial)[k];
        if (!t || seen.has(t) || !t.image || (t.image as { complete?: boolean }).complete === false) continue;
        seen.add(t);
        r.initTexture(t);
      }
    });
  }
}
