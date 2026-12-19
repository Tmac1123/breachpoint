import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

export interface Preset {
  maxRatio: number; // cap on device pixel ratio
  shadows: boolean;
  shadowSize: number;
  post: boolean; // composer with MSAA + tone mapping
  msaa: number;
  bloom: boolean;
  ao: boolean;
  aniso: number;
}

export const PRESETS: Record<Quality, Preset> = {
  low: { maxRatio: 0.85, shadows: false, shadowSize: 0, post: false, msaa: 0, bloom: false, ao: false, aniso: 2 },
  medium: { maxRatio: 1, shadows: true, shadowSize: 1024, post: true, msaa: 2, bloom: false, ao: false, aniso: 4 },
  high: { maxRatio: 1.5, shadows: true, shadowSize: 2048, post: true, msaa: 4, bloom: true, ao: false, aniso: 8 },
  ultra: { maxRatio: 2, shadows: true, shadowSize: 4096, post: true, msaa: 4, bloom: true, ao: true, aniso: 16 },
};

export const SUN_DIR = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - 48), THREE.MathUtils.degToRad(125));
const FOG = 0xbfd3e6;

/**
 * Owns the WebGL renderer, lighting, sky, post effects and dynamic resolution.
 * Dynamic resolution lowers the render scale when frames get slow so the game
 * stays smooth on laptops, and raises it again when there is headroom.
 */
export class Graphics {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  preset: Preset;
  quality: Quality = 'high';
  autoRes = true;
  scale = 1; // dynamic resolution factor 0.5..1
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private aoPass: GTAOPass | null = null;
  private frameTimes: number[] = [];
  private resT = 0;
  private camera: THREE.Camera | null = null;

  constructor(host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);

    const s = this.scene;
    s.fog = new THREE.Fog(FOG, 90, 320);

    // sky dome, and an environment map baked from it for reflections and soft fill light
    s.add(makeSky());
    const pm = new THREE.PMREMGenerator(this.renderer);
    const envScene = new THREE.Scene();
    envScene.add(makeSky());
    // warm ground in the env so reflections are not sky-blue from below
    const g = new THREE.Mesh(new THREE.CircleGeometry(400, 16), new THREE.MeshBasicMaterial({ color: 0x8c7658, side: THREE.DoubleSide }));
    g.rotation.x = -Math.PI / 2;
    g.position.y = -1;
    envScene.add(g);
    s.environment = pm.fromScene(envScene, 0.03).texture;
    s.environmentIntensity = 0.6;
    pm.dispose();

    this.hemi = new THREE.HemisphereLight(0xbcd4f5, 0xb08a5e, 0.6);
    s.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffeccc, 3.4);
    this.sun.position.copy(SUN_DIR).multiplyScalar(80);
    this.sun.target.position.set(0, 0, 0);
    const sc = this.sun.shadow.camera;
    sc.left = -52; sc.right = 52; sc.top = 52; sc.bottom = -52; sc.near = 20; sc.far = 180;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    s.add(this.sun, this.sun.target);

    this.preset = PRESETS.high;
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.preset = PRESETS[q];
    const p = this.preset;
    const r = this.renderer;
    r.shadowMap.enabled = p.shadows;
    this.sun.castShadow = p.shadows;
    if (p.shadows && this.sun.shadow.mapSize.x !== p.shadowSize) {
      this.sun.shadow.mapSize.set(p.shadowSize, p.shadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    // without shadows, give the scene more fill so it isn't flat
    this.hemi.intensity = p.shadows ? 0.6 : 0.95;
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
    this.resize();
  }

  private buildComposer() {
    this.composer?.dispose();
    this.composer = null;
    this.aoPass = null;
    if (!this.preset.post) return;
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: this.preset.msaa });
    const c = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera ?? new THREE.PerspectiveCamera());
    c.addPass(this.renderPass);
    if (this.preset.ao) {
      this.aoPass = new GTAOPass(this.scene, this.camera ?? new THREE.PerspectiveCamera(), innerWidth, innerHeight);
      this.aoPass.blendIntensity = 0.8;
      this.aoPass.updateGtaoMaterial({ radius: 0.6, distanceFallOff: 1, thickness: 1 });
      c.addPass(this.aoPass);
    }
    if (this.preset.bloom) c.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.45, 0.25, 3.5));
    c.addPass(new OutputPass());
    this.composer = c;
  }

  resize() {
    const ratio = Math.min(devicePixelRatio, this.preset.maxRatio) * this.scale;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(innerWidth, innerHeight);
    if (this.composer) {
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(innerWidth, innerHeight);
    }
  }

  /** Measure frame time and adjust render scale. Call once per frame with real dt. */
  adapt(dt: number) {
    if (!this.autoRes) return;
    this.frameTimes.push(dt);
    this.resT += dt;
    if (this.resT < 1.5) return;
    const sorted = this.frameTimes.slice().sort((a, b) => a - b);
    const p75 = sorted[Math.floor(sorted.length * 0.75)];
    this.frameTimes.length = 0;
    this.resT = 0;
    let next = this.scale;
    if (p75 > 1 / 48) next = Math.max(0.5, this.scale - 0.1);
    else if (p75 < 1 / 75 && this.scale < 1) next = Math.min(1, this.scale + 0.05);
    if (next !== this.scale) {
      this.scale = next;
      this.resize();
    }
  }

  /** Render the world, then the first-person gun on top. */
  render(camera: THREE.Camera, overlay?: { scene: THREE.Scene; camera: THREE.Camera }) {
    const r = this.renderer;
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

  /** Compile every shader up front so the first shot or first bot on screen doesn't stutter. */
  warmup(camera: THREE.Camera, extra?: THREE.Scene) {
    this.renderer.compile(this.scene, camera);
    if (extra) this.renderer.compile(extra, camera);
  }
}

/** Gradient sky with a soft sun glow: deep blue overhead, pale near the horizon. */
function makeSky(): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0x1f5fbf) },
      mid: { value: new THREE.Color(0x5d9be0) },
      horizon: { value: new THREE.Color(0xc9dcef) },
      ground: { value: new THREE.Color(0x9a8a74) },
      sun: { value: SUN_DIR.clone() },
    },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * p; gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sun; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 c = h > 0.0 ? mix(horizon, mid, smoothstep(0.0, 0.25, h)) : mix(horizon, ground, smoothstep(0.0, 0.1, -h));
        c = h > 0.25 ? mix(mid, top, smoothstep(0.25, 0.85, h)) : c;
        float s = max(dot(d, normalize(sun)), 0.0);
        c += vec3(1.0, 0.9, 0.7) * (pow(s, 600.0) * 18.0 + pow(s, 12.0) * 0.25);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat);
  m.frustumCulled = false;
  m.renderOrder = -1;
  return m;
}
