import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * Bloom that leaves its result in a texture instead of blending it over the frame at full
 * resolution; GradedOutputPass adds it while it tone-maps (same sum, one full-screen pass less).
 */
const BLUR_X = new THREE.Vector2(1, 0), BLUR_Y = new THREE.Vector2(0, 1);
export class FoldedBloomPass extends UnrealBloomPass {
  get bloomTexture() { return this.renderTargetsHorizontal[0].texture; }

  override render(renderer: THREE.WebGLRenderer, _w: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const self = this as unknown as {
      _oldClearColor: THREE.Color; oldClearAlpha: number; clearColor: THREE.Color; fsQuad: FullScreenQuad;
      highPassUniforms: Record<string, THREE.IUniform>; materialHighPassFilter: THREE.ShaderMaterial;
      renderTargetBright: THREE.WebGLRenderTarget; separableBlurMaterials: THREE.ShaderMaterial[]; nMips: number;
      compositeMaterial: THREE.ShaderMaterial; bloomTintColors: THREE.Vector3[];
    };
    renderer.getClearColor(self._oldClearColor);
    self.oldClearAlpha = renderer.getClearAlpha();
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setClearColor(self.clearColor, 0);
    // 1. bright areas
    self.highPassUniforms.tDiffuse.value = readBuffer.texture;
    self.highPassUniforms.luminosityThreshold.value = this.threshold;
    self.fsQuad.material = self.materialHighPassFilter;
    renderer.setRenderTarget(self.renderTargetBright);
    renderer.clear();
    self.fsQuad.render(renderer);
    // 2. blur the mips
    let input = self.renderTargetBright;
    for (let i = 0; i < self.nMips; i++) {
      const m = self.separableBlurMaterials[i];
      self.fsQuad.material = m;
      m.uniforms.colorTexture.value = input.texture;
      m.uniforms.direction.value = BLUR_X;
      renderer.setRenderTarget(this.renderTargetsHorizontal[i]);
      renderer.clear();
      self.fsQuad.render(renderer);
      m.uniforms.colorTexture.value = this.renderTargetsHorizontal[i].texture;
      m.uniforms.direction.value = BLUR_Y;
      renderer.setRenderTarget(this.renderTargetsVertical[i]);
      renderer.clear();
      self.fsQuad.render(renderer);
      input = this.renderTargetsVertical[i];
    }
    // 3. composite the mips (read by GradedOutputPass)
    const c = self.compositeMaterial;
    self.fsQuad.material = c;
    c.uniforms.bloomStrength.value = this.strength;
    c.uniforms.bloomRadius.value = this.radius;
    c.uniforms.bloomTintColors.value = self.bloomTintColors;
    renderer.setRenderTarget(this.renderTargetsHorizontal[0]);
    renderer.clear();
    self.fsQuad.render(renderer);
    renderer.setClearColor(self._oldClearColor, self.oldClearAlpha);
    renderer.autoClear = oldAutoClear;
  }
}

/**
 * Tone mapping + sRGB (three's OutputPass), the bloom add and the sun-bleached colour grade in
 * one full-screen pass instead of three. The bloom is added before tone mapping and the grade
 * runs on the display-encoded colour, exactly as the separate passes did.
 */
export class GradedOutputPass extends OutputPass {
  bloom: FoldedBloomPass | null = null;
  private u: Record<string, THREE.IUniform>;
  constructor() {
    super();
    this.u = this.uniforms as Record<string, THREE.IUniform>;
    const m = this.material as THREE.RawShaderMaterial;
    this.u.tBloom = { value: null };
    this.u.bloomOn = { value: 0 };
    for (const k of ['uSat', 'uCurve', 'uLift', 'uVig']) this.u[k] = { value: 0 };
    this.u.uShadowTint = { value: new THREE.Vector3() };
    this.u.uLightTint = { value: new THREE.Vector3() };
    m.fragmentShader = m.fragmentShader
      .replace('uniform sampler2D tDiffuse;', 'uniform sampler2D tDiffuse; uniform sampler2D tBloom; uniform float bloomOn; uniform float uSat, uCurve, uLift, uVig; uniform vec3 uShadowTint, uLightTint;')
      // the stock bloom blend was additive with the bloom's own alpha as the factor
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = texture2D( tDiffuse, vUv ); if (bloomOn > 0.) { vec4 bl = texture2D( tBloom, vUv ); gl_FragColor.rgb += bl.rgb * bl.a; }')
      .replace(/}\s*$/, `
      vec3 c = gl_FragColor.rgb;
      float l = dot(c, vec3(.2126,.7152,.0722));
      c = mix(vec3(l), c, uSat);
      // S-curve: deeper shade, brighter sunlit plaster
      c = mix(c, c * c * (3. - 2. * c), uCurve);
      // lifted floor: the hazy, airy shade of a bright desert noon
      c = uLift + c * (1. - uLift);
      // split tone: shadow tint and light tint
      c += mix(uShadowTint, uLightTint, smoothstep(.15, .75, l));
      float v = smoothstep(.95, .35, length(vUv - .5));
      c *= mix(uVig, 1., v);
      gl_FragColor = vec4(clamp(c, 0., 1.), 1.);
    }`);
    if (!m.fragmentShader.includes('texture2D( tBloom')) throw new Error('OutputShader changed: bloom fold failed');
  }

  setLook(l: { sat: number; curve: number; lift: number; vig: number; shadowTint: number[]; lightTint: number[] }) {
    this.u.uSat.value = l.sat; this.u.uCurve.value = l.curve; this.u.uLift.value = l.lift; this.u.uVig.value = l.vig;
    (this.u.uShadowTint.value as THREE.Vector3).fromArray(l.shadowTint);
    (this.u.uLightTint.value as THREE.Vector3).fromArray(l.lightTint);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget, deltaTime: number, maskActive: boolean) {
    const on = !!this.bloom && this.bloom.enabled;
    this.u.bloomOn.value = on ? 1 : 0;
    this.u.tBloom.value = on ? this.bloom!.bloomTexture : null;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }
}

const QUAD_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }';

/** View-space normals rebuilt from the scene depth (picks the flatter side at each edge). */
const NORMAL_FRAG = /* glsl */ `
  uniform highp sampler2D tDepth; uniform mat4 projInv; uniform float near, far; varying vec2 vUv;
  #include <packing>
  vec3 viewPos(vec2 uv, float d) { vec4 v = projInv * vec4(vec3(uv, d) * 2. - 1., 1.); return v.xyz / v.w; }
  ivec2 S;
  float fd(ivec2 p) { return texelFetch(tDepth, clamp(p, ivec2(0), S - 1), 0).x; }
  void main() {
    S = textureSize(tDepth, 0);
    vec2 size = vec2(S);
    ivec2 p = ivec2(vUv * size);
    float c0 = fd(p);
    if (c0 >= 1.) { gl_FragColor = vec4(.5, .5, 1., 1e4); return; }
    float l2 = fd(p - ivec2(2, 0)), l1 = fd(p - ivec2(1, 0)), r1 = fd(p + ivec2(1, 0)), r2 = fd(p + ivec2(2, 0));
    float b2 = fd(p - ivec2(0, 2)), b1 = fd(p - ivec2(0, 1)), t1 = fd(p + ivec2(0, 1)), t2 = fd(p + ivec2(0, 2));
    float dl = abs((2. * l1 - l2) - c0), dr = abs((2. * r1 - r2) - c0);
    float db = abs((2. * b1 - b2) - c0), dt = abs((2. * t1 - t2) - c0);
    vec2 uv = (vec2(p) + .5) / size, px = vec2(1. / size.x, 0.), py = vec2(0., 1. / size.y);
    vec3 ce = viewPos(uv, c0);
    vec3 dx = dl < dr ? ce - viewPos(uv - px, l1) : viewPos(uv + px, r1) - ce;
    vec3 dy = db < dt ? ce - viewPos(uv - py, b1) : viewPos(uv + py, t1) - ce;
    vec3 n = normalize(cross(dx, dy));
    // alpha: linear distance, for the depth-aware upsample
    gl_FragColor = vec4(packNormalToRGB(n), -perspectiveDepthToViewZ(c0, near, far));
  }`;

/**
 * Applies the half-resolution AO at full resolution. Each pixel takes the four nearest AO texels
 * weighted by how close their depth is to its own, so edges stay crisp (no halos round players
 * or door frames). Also the NaN/Inf guard that used to be its own pass.
 */
const APPLY_FRAG = /* glsl */ `
  uniform sampler2D tDiffuse; uniform sampler2D tAO; uniform sampler2D tLow; uniform highp sampler2D tDepth;
  uniform float intensity, near, far; varying vec2 vUv;
  #include <packing>
  void main() {
    vec4 col = texture2D(tDiffuse, vUv);
    float d = texture2D(tDepth, vUv).x;
    if (d < 1.) {
      float z = -perspectiveDepthToViewZ(d, near, far);
      ivec2 S = textureSize(tAO, 0);
      vec2 f = vUv * vec2(S) - .5;
      ivec2 b = ivec2(floor(f));
      vec2 t = fract(f);
      float acc = 0., ws = 0., eps = max(z * .01, 1e-3);
      for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
        ivec2 q = clamp(b + ivec2(i, j), ivec2(0), S - 1);
        float bw = (i == 0 ? 1. - t.x : t.x) * (j == 0 ? 1. - t.y : t.y) + 1e-3;
        float w = bw / (eps + abs(texelFetch(tLow, q, 0).a - z));
        acc += w * texelFetch(tAO, q, 0).r;
        ws += w;
      }
      col.rgb *= mix(1., acc / ws, intensity);
    }
    if (any(isnan(col)) || any(isinf(col))) col = vec4(0., 0., 0., 1.);
    gl_FragColor = vec4(clamp(col.rgb, 0., 60.), col.a);
  }`;

/**
 * GTAO that reuses the depth the main pass already drew instead of drawing the whole scene a
 * second time for normals (that second draw, skinned soldiers included, cost as much as the
 * scene itself). AO and its denoise run at half resolution and are upsampled edge-aware.
 * The composer's render targets must carry a depth texture.
 */
export class FastGTAOPass extends GTAOPass {
  private nrmRT: THREE.WebGLRenderTarget;
  private nrmMat: THREE.ShaderMaterial;
  private applyMat: THREE.ShaderMaterial;
  private quad = new FullScreenQuad();
  private pdRadius = 6;

  constructor(scene: THREE.Scene, camera: THREE.Camera, width: number, height: number) {
    super(scene, camera, width, height);
    this.nrmRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    this.gtaoRenderTarget.depthBuffer = false;
    this.pdRenderTarget.depthBuffer = false;
    this.nrmMat = new THREE.ShaderMaterial({
      uniforms: { tDepth: { value: null }, projInv: { value: new THREE.Matrix4() }, near: { value: 0.1 }, far: { value: 1000 } },
      vertexShader: QUAD_VERT, fragmentShader: NORMAL_FRAG, depthTest: false, depthWrite: false,
    });
    this.applyMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: null }, tAO: { value: null }, tLow: { value: null }, tDepth: { value: null }, intensity: { value: 1 }, near: { value: 0.1 }, far: { value: 1000 } },
      vertexShader: QUAD_VERT, fragmentShader: APPLY_FRAG, depthTest: false, depthWrite: false,
    });
    const g = this.gtaoMaterial, pd = this.pdMaterial;
    g.defines.NORMAL_VECTOR_TYPE = 1;
    g.defines.DEPTH_SWIZZLING = 'x';
    g.uniforms.tNormal.value = this.nrmRT.texture;
    g.needsUpdate = true;
    pd.defines.NORMAL_VECTOR_TYPE = 1;
    pd.defines.DEPTH_VALUE_SOURCE = 0;
    pd.uniforms.tNormal.value = this.nrmRT.texture;
    pd.needsUpdate = true;
    // the scene-redraw buffer of the stock pass is never used
    (this as unknown as { normalRenderTarget: THREE.WebGLRenderTarget }).normalRenderTarget.setSize(1, 1);
  }

  /** Denoise radius in full-resolution pixels (it runs at half resolution). */
  setPdRadius(px: number) {
    this.pdRadius = px;
    this.pdMaterial.uniforms.radius.value = px / 2;
  }

  override setSize(width: number, height: number) {
    this.width = width;
    this.height = height;
    const w = Math.max(1, Math.ceil(width / 2)), h = Math.max(1, Math.ceil(height / 2));
    this.gtaoRenderTarget.setSize(w, h);
    this.pdRenderTarget.setSize(w, h);
    this.nrmRT.setSize(w, h);
    this.gtaoMaterial.uniforms.resolution.value.set(w, h);
    this.pdMaterial.uniforms.resolution.value.set(w, h);
    this.pdMaterial.uniforms.radius.value = this.pdRadius / 2;
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const depth = readBuffer.depthTexture;
    const cam = this.camera as THREE.PerspectiveCamera;
    const prev = renderer.getRenderTarget();
    if (depth) {
      const n = this.nrmMat.uniforms;
      n.tDepth.value = depth;
      n.projInv.value.copy(cam.projectionMatrixInverse);
      n.near.value = cam.near;
      n.far.value = cam.far;
      renderer.setRenderTarget(this.nrmRT);
      this.quad.material = this.nrmMat;
      this.quad.render(renderer);

      const g = this.gtaoMaterial.uniforms;
      g.tDepth.value = depth;
      g.cameraNear.value = cam.near;
      g.cameraFar.value = cam.far;
      g.cameraProjectionMatrix.value.copy(cam.projectionMatrix);
      g.cameraProjectionMatrixInverse.value.copy(cam.projectionMatrixInverse);
      g.cameraWorldMatrix.value.copy(cam.matrixWorld);
      this.renderPass(renderer, this.gtaoMaterial, this.gtaoRenderTarget, 0xffffff, 1.0);

      const pd = this.pdMaterial.uniforms;
      pd.tDepth.value = depth;
      pd.cameraProjectionMatrixInverse.value.copy(cam.projectionMatrixInverse);
      this.renderPass(renderer, this.pdMaterial, this.pdRenderTarget, 0xffffff, 1.0);
    }
    const a = this.applyMat.uniforms;
    a.tDiffuse.value = readBuffer.texture;
    a.tAO.value = this.pdRenderTarget.texture;
    a.tLow.value = this.nrmRT.texture;
    a.tDepth.value = depth;
    a.intensity.value = depth ? this.blendIntensity : 0;
    a.near.value = cam.near;
    a.far.value = cam.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.material = this.applyMat;
    this.quad.render(renderer);
    renderer.setRenderTarget(prev);
  }

  override dispose() {
    super.dispose();
    this.nrmRT.dispose();
    this.nrmMat.dispose();
    this.applyMat.dispose();
    this.quad.dispose();
  }
}

/**
 * The sun never moves and the town never changes during a match, so the town's shadow depth is
 * drawn once and cached. Each frame the cache is copied back into the shadow map (colour and
 * depth) and only moving things are drawn on top: soldiers, dropped guns, grenades, laundry.
 * Soldiers whose shadow can't reach the screen are skipped.
 *
 * Static content = top-level scene children with userData.staticShadow. Top-level children with
 * userData.shadowCull are skipped when a 3.5-unit sphere round them is outside the view.
 */
export class ShadowCache {
  private cache: THREE.WebGLRenderTarget | null = null;
  private copyMat = new THREE.ShaderMaterial({
    uniforms: { tMap: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: 'uniform sampler2D tMap; varying vec2 vUv; void main(){ gl_FragColor = texture2D(tMap, vUv); }',
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  // writes the cached packed depth back as real depth, so moving casters depth-test against the town
  private restoreMat = new THREE.ShaderMaterial({
    uniforms: { tMap: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: '#include <packing>\nuniform sampler2D tMap; varying vec2 vUv; void main(){ vec4 c = texture2D(tMap, vUv); gl_FragDepth = unpackRGBAToDepth(c); gl_FragColor = c; }',
    depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth, blending: THREE.NoBlending,
  });
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.copyMat);
  private primed = false;
  private sig = 0;
  private sigN = 0;
  dirty = true;
  culled = 0;
  private frustum = new THREE.Frustum();
  private m4 = new THREE.Matrix4();
  private sphere = new THREE.Sphere();

  constructor(private renderer: THREE.WebGLRenderer, private sun: THREE.DirectionalLight, private sunDir: THREE.Vector3) {
    const sm = renderer.shadowMap;
    const orig = sm.render.bind(sm);
    sm.render = (lights, scene, camera) => {
      if (!sm.enabled || lights.length === 0 || (!sm.autoUpdate && !sm.needsUpdate)) return;
      if (lights.length !== 1 || lights[0] !== this.sun || !this.sun.castShadow || !this.primed) { orig(lights, scene, camera); return; }
      this.update(orig, lights, scene as THREE.Scene, camera);
    };
  }

  /**
   * The blits draw with renderBufferDirect from inside the shadow pass, which expects the quad's
   * buffers on the GPU already: upload them once with an ordinary render. Call outside render().
   */
  prime() {
    if (this.primed) return;
    this.primed = true;
    const r = this.renderer, prev = r.getRenderTarget(), rt = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.quad.frustumCulled = false;
    r.setRenderTarget(rt);
    r.render(this.quad, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1));
    r.setRenderTarget(prev);
    rt.dispose();
  }

  /** Cheap change check (no allocation): which static roots, and how many casters they hold (every 30 frames). */
  private checkStatic(scene: THREE.Scene) {
    let sig = 0;
    for (const o of scene.children) if (o.userData.staticShadow) sig = (sig * 31 + o.id) | 0;
    if (this.sigN++ % 30 === 0 || this.dirty) {
      this.assignDepth(scene);
      let n = 0;
      for (const r of scene.children) {
        if (!r.userData.staticShadow) continue;
        r.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh && o.castShadow) n++; });
      }
      this.sigCount = n;
    }
    sig = (sig * 31 + this.sigCount) | 0;
    if (sig !== this.sig) { this.sig = sig; this.dirty = true; }
  }
  private sigCount = 0;
  private hidden: THREE.Object3D[] = [];
  // three's single shared shadow depth material flips between skinned / instanced / plain
  // program variants for every such object in turn, rebuilding its shader parameters (and
  // garbage) each time; one depth material per kind keeps each on its own program
  private dSkin = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  private dInst = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  private assignDepth(scene: THREE.Scene) {
    for (const r of scene.children) {
      if (r.userData.staticShadow) continue;
      r.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh || !m.castShadow || m.customDepthMaterial) return;
        if ((m as THREE.SkinnedMesh).isSkinnedMesh) m.customDepthMaterial = this.dSkin;
        else if ((m as THREE.InstancedMesh).isInstancedMesh) m.customDepthMaterial = this.dInst;
      });
    }
  }
  private vp = new THREE.Vector4();
  private hide = (o: THREE.Object3D) => { if (o.visible) { o.visible = false; this.hidden.push(o); } };
  private unhide = () => { for (const o of this.hidden) o.visible = true; this.hidden.length = 0; };
  private noClear = () => {};

  private update(orig: (l: THREE.Light[], s: THREE.Scene, c: THREE.Camera) => void, lights: THREE.Light[], scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer, sm = r.shadowMap, shadow = this.sun.shadow;
    this.checkStatic(scene);
    const size = shadow.mapSize;
    if (!this.cache || this.cache.width !== size.x || this.cache.height !== size.y || !shadow.map) this.dirty = true;
    const hide = this.hide, unhide = this.unhide;

    if (this.dirty) {
      // the town alone
      for (const o of scene.children) if (!o.userData.staticShadow) hide(o);
      sm.needsUpdate = true;
      orig(lights, scene, camera);
      unhide();
      if (!this.cache || this.cache.width !== size.x || this.cache.height !== size.y) {
        this.cache?.dispose();
        this.cache = new THREE.WebGLRenderTarget(size.x, size.y, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, generateMipmaps: false });
      }
      this.copyMat.uniforms.tMap.value = shadow.map!.texture;
      this.blit(this.cache, this.copyMat);
      this.dirty = false;
      this.full = true;
    }

    // put the town back (colour + depth) where last frame's moving shadows were, then draw what
    // moves now, without clearing. Copying the whole 4096 map every frame was 16 million pixels,
    // more than the picture itself.
    this.restoreMat.uniforms.tMap.value = this.cache!.texture;
    if (this.full) { this.blit(shadow.map!, this.restoreMat); this.full = false; }
    else for (let i = 0; i < this.rectN; i++) this.blit(shadow.map!, this.restoreMat, this.rects[i]);
    for (const o of scene.children) if (o.userData.staticShadow) hide(o);
    // skip soldiers whose shadow can't land on screen
    this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m4);
    let culled = 0;
    for (const o of scene.children) {
      if (!o.userData.shadowCull || !o.visible) continue;
      this.sphere.center.setFromMatrixPosition(o.matrixWorld);
      this.sphere.center.y += 1.1;
      this.sphere.center.x -= this.sunDir.x * 0.8;
      this.sphere.center.z -= this.sunDir.z * 0.8;
      this.sphere.radius = 3.5;
      if (!this.frustum.intersectsSphere(this.sphere)) { hide(o); culled++; }
    }
    this.culled = culled;
    this.collect(scene, size.x, size.y);
    const clear = r.clear;
    r.clear = this.noClear;
    sm.needsUpdate = true;
    try { orig(lights, scene, camera); } finally { r.clear = clear; unhide(); }
  }

  private full = true;
  private rects: THREE.Vector4[] = [];
  private rectN = 0;
  private ball = new THREE.Sphere();
  /** Note which parts of the shadow map this frame's moving casters can touch. */
  private collect(scene: THREE.Scene, w: number, h: number) {
    this.rectN = 0;
    const cam = this.sun.shadow.camera, sx = w / (cam.right - cam.left), sy = h / (cam.top - cam.bottom);
    const add = (b: THREE.Sphere) => {
      const p = this.vc.copy(b.center).applyMatrix4(cam.matrixWorldInverse), r = b.radius + 0.15;
      const x0 = Math.max(0, Math.floor((p.x - r - cam.left) * sx)), x1 = Math.min(w, Math.ceil((p.x + r - cam.left) * sx));
      const y0 = Math.max(0, Math.floor((p.y - r - cam.bottom) * sy)), y1 = Math.min(h, Math.ceil((p.y + r - cam.bottom) * sy));
      if (x1 <= x0 || y1 <= y0) return;
      (this.rects[this.rectN++] ??= new THREE.Vector4()).set(x0, y0, x1 - x0, y1 - y0);
    };
    for (const o of scene.children) {
      if (!o.visible) continue;
      if (o.userData.shadowCull) { // a soldier, standing, dying or lying down
        this.ball.center.setFromMatrixPosition(o.matrixWorld); this.ball.center.y += 1; this.ball.radius = 2.9;
        add(this.ball);
        continue;
      }
      o.traverseVisible((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh || !m.castShadow) return;
        if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
        add(this.ball.copy(m.geometry.boundingSphere!).applyMatrix4(m.matrixWorld));
      });
    }
  }
  private vc = new THREE.Vector3();

  private blit(target: THREE.WebGLRenderTarget, mat: THREE.ShaderMaterial, rect?: THREE.Vector4) {
    const r = this.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(target);
    r.state.viewport(this.vp.set(0, 0, target.width, target.height));
    if (rect) { r.state.scissor(rect); r.state.setScissorTest(true); }
    r.renderBufferDirect(this.sun.shadow.camera, null as unknown as THREE.Scene, this.quad.geometry, mat, this.quad, null);
    if (rect) r.state.setScissorTest(false);
    r.setRenderTarget(prev);
  }

  /** The graphics context was lost and is back: redraw the cached town. */
  reset() {
    this.cache?.dispose();
    this.cache = null;
    this.primed = false;
    this.dirty = true;
  }

  dispose() {
    this.cache?.dispose();
    this.copyMat.dispose();
    this.restoreMat.dispose();
  }
}
