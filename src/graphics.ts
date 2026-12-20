import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FastGTAOPass, FoldedBloomPass, GradedOutputPass, ShadowCache } from './post';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface Preset {
  tex: number; // texture resolution
  maxRatio: number; // render resolution (device pixel ratio cap)
  shadowSize: number; // 0 = no shadows
  post: boolean; // tone mapping in a composer, colour grade, SMAA
  ao: number; // GTAO samples, 0 = off
  bloom: boolean;
  extra: boolean; // stones, wall grime, rounded crates
  aniso: number;
}

/** "high" is level 5 from the graphics comparison, the default look. */
export const PRESETS: Record<Quality, Preset> = {
  low: { tex: 512, maxRatio: 0.85, shadowSize: 0, post: false, ao: 0, bloom: false, extra: false, aniso: 2 },
  medium: { tex: 1024, maxRatio: 1, shadowSize: 2048, post: true, ao: 0, bloom: false, extra: false, aniso: 4 },
  high: { tex: 2048, maxRatio: 1.5, shadowSize: 4096, post: true, ao: 16, bloom: true, extra: true, aniso: 8 },
  ultra: { tex: 2048, maxRatio: 2, shadowSize: 8192, post: true, ao: 32, bloom: true, extra: true, aniso: 16 },
};

export const SUN_DIR = new THREE.Vector3(0.42, 0.85, 0.32).normalize();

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
    float c = uCloud * smoothstep(0.58, 0.85, fbm(p)) * smoothstep(0.0, 0.18, d.y);
    float lit = smoothstep(0.3, 0.8, fbm(p * 1.7 + 4.));
    vec3 cc = mix(vec3(0.62, 0.66, 0.74), vec3(1.15, 1.12, 1.05), lit);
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
  // tuned against CS2 daylight reference shots: deep blue sky, hard warm sun, bright bounce light, warm ochre stone
  zen: [0.03, 0.13, 0.52], hor: [0.36, 0.54, 0.82], cloud: 0.12,
  sun: [1, 0.95, 0.87], sunI: 4.2,
  hemiSky: [0.72, 0.8, 0.98], hemiGround: [0.55, 0.5, 0.44], hemiI: 0.85,
  envI: 0.5, fog: [0.62, 0.72, 0.86],
  sat: 1.1, curve: 0.25, lift: 0.015, shadowTint: [-0.006, 0, 0.01], lightTint: [0.008, 0.004, -0.008], vig: 0.9,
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
  // drawn after all solid geometry: the cloud noise then only runs on pixels where sky is
  // actually visible, instead of under every wall that later covers it
  s.renderOrder = 1e6;
  return s;
}

/**
 * Owns the renderer, lighting, sky, post effects and dynamic resolution.
 * Dynamic resolution lowers the render scale when frames get slow (busy firefights)
 * and raises it again when there is headroom.
 */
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

export class Graphics {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  preset: Preset = PRESETS.high;
  quality: Quality | null = null;
  autoRes = true;
  scale = 1; // dynamic resolution factor 0.55..1
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private aoPass: FastGTAOPass | null = null;
  shadows: ShadowCache;
  private outPass: GradedOutputPass | null = null;
  look: Look = { ...LOOK };
  private envScene = new THREE.Scene();
  private frameTimes: number[] = [];
  private resT = 0;
  private camera: THREE.Camera = new THREE.PerspectiveCamera();
  private sharpenPass: ShaderPass | null = null;
  opts: VideoOpts = { renderScale: 1, sharpen: 0.5, aa: true, shadows: 3, aniso: 16, ao: true, bloom: true, haze: 1, brightness: 1 };

  constructor(host: HTMLElement, lowLatency = false) {
    // low-latency canvas: 'desynchronized' lets Chrome hand frames to the display without waiting
    // on the page compositor (about a frame less input lag where supported; ignored elsewhere)
    const canvas = document.createElement('canvas');
    const ctxAttrs = { alpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance', desynchronized: lowLatency, premultipliedAlpha: true, preserveDrawingBuffer: false } as WebGLContextAttributes;
    const context = canvas.getContext('webgl2', ctxAttrs) ?? undefined;
    this.renderer = new THREE.WebGLRenderer({ canvas, context, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);

    const s = this.scene;
    s.add(skyDome());
    this.envScene.add(skyDome(0.6));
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
      const pm = new THREE.PMREMGenerator(this.renderer);
      const old = this.scene.environment;
      this.scene.environment = pm.fromScene(this.envScene, 0.02).texture;
      old?.dispose();
      pm.dispose();
      this.onEnv?.(this.scene.environment);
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
    [fog.near, fog.far] = o.haze === 0 ? [900, 2000] : o.haze === 1 ? [140, 520] : [70, 300];
    if (this.quality) this.setQuality(this.quality);
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.preset = PRESETS[q];
    const o = this.opts;
    const p = { ...this.preset, aniso: o.aniso, ao: o.ao ? this.preset.ao || 16 : 0, bloom: o.bloom, shadowSize: [0, 1024, 2048, Math.max(4096, this.preset.shadowSize)][o.shadows] };
    p.post = this.preset.post || o.aa || p.ao > 0 || p.bloom || o.sharpen > 0;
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
    this.resize(true);
  }

  private buildComposer() {
    this.composer?.dispose();
    this.composer = null;
    this.aoPass = null;
    if (!this.preset.post) return;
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
    } else {
      // NaN/Inf guard: one bad pixel (a very bright light right next to a wall overflows half floats)
      // would otherwise be smeared by bloom into a black box
      c.addPass(new ShaderPass(SanitizeShader));
    }
    // bloom only on what is brighter than sunlit plaster (lamps, muzzle flashes, fire, flashbangs):
    // a low threshold made every sunny wall glow, which read as blur at a distance
    const out = new GradedOutputPass();
    this.outPass = out;
    out.setLook(this.look);
    if (this.preset.bloom) {
      out.bloom = new FoldedBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.3, 0.45, 2.2);
      c.addPass(out.bloom);
    }
    // bloom add, tone mapping, sRGB and the colour grade in one pass
    c.addPass(out);
    if (this.opts.aa) c.addPass(new SMAAPass(innerWidth, innerHeight));
    this.sharpenPass = null;
    if (this.opts.sharpen > 0) {
      const sp = new ShaderPass(SharpenShader);
      sp.uniforms.uAmount.value = this.opts.sharpen;
      c.addPass(sp);
      this.sharpenPass = sp;
    }
    this.composer = c;
  }

  /**
   * Render resolution in device pixels per CSS pixel. High presets supersample (up to 1.5x);
   * auto resolution only trims that and never drops below native, because going lower
   * is what made far-away detail smear on laptops. A fixed render scale below 100% overrides it.
   */
  private ratio() {
    const dpr = devicePixelRatio || 1;
    if (this.opts.renderScale < 1) return dpr * this.opts.renderScale;
    const top = Math.max(dpr, Math.min(dpr * 1.5, this.preset.maxRatio));
    return Math.max(dpr, top * this.scale);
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
  /**
   * Measure frame time and adjust the supersampling. Call once per frame with real dt.
   * Lowers it when frames run slow (p75 under 50 fps) or when frames keep missing the display's
   * refresh (with vsync a frame that takes 18 ms shows for 33 ms: a stutter that the p75 alone
   * didn't see). Never drops below native. After a calm spell it tries one step back up; if that
   * stutters again it waits twice as long before the next try.
   */
  adapt(dt: number) {
    if (!this.autoRes || this.opts.renderScale < 1) return;
    this.frameTimes.push(dt);
    this.resT += dt;
    if (this.resT < 1.2) return;
    const sorted = this.frameTimes.slice().sort((a, b) => a - b);
    const n = sorted.length;
    const p75 = sorted[Math.floor(n * 0.75)];
    // refresh interval: the quickest typical frame over the last ~10 s
    this.vsync.push(sorted[Math.floor(n * 0.1)]);
    if (this.vsync.length > 8) this.vsync.shift();
    const refresh = Math.max(1 / 360, Math.min(...this.vsync));
    let miss = 0;
    for (const t of sorted) if (t > refresh * 1.5 + 0.002) miss++;
    const missing = miss / n > 0.06;
    this.frameTimes.length = 0;
    const span = this.resT;
    this.resT = 0;
    const dpr = devicePixelRatio || 1, top = Math.max(dpr, Math.min(dpr * 1.5, this.preset.maxRatio));
    const floor = Math.max(0.5, dpr / top); // below this the ratio is clamped to native anyway
    let next = this.scale;
    if (p75 > 1 / 50 || missing) {
      next = Math.max(floor, this.scale - (p75 > 1 / 30 ? 0.15 : 0.08));
      if (this.probeT < 0) this.probeWait = Math.min(320, this.probeWait * 2); // the last step up didn't hold
      this.probeT = 0;
    } else if (this.scale < 1) {
      if (p75 < 1 / 75) next = Math.min(1, this.scale + 0.05);
      else if ((this.probeT += span) > this.probeWait) {
        next = Math.min(1, this.scale + 0.05);
        this.probeT = -10; // on trial for 10 s
      }
    }
    if (next !== this.scale) {
      this.scale = next;
      this.resize();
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
      this.composer.render();
    } else {
      r.render(this.scene, camera);
    }
    if (overlay) {
      r.clearDepth();
      r.render(overlay.scene, overlay.camera);
    }
  }

  /** Compile shaders up front so the first shot or first bot on screen doesn't stutter. */
  warmup(camera: THREE.Camera, extra?: THREE.Scene) {
    this.renderer.compile(this.scene, camera);
    if (extra) this.renderer.compile(extra, camera);
  }
}
