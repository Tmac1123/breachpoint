import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * First-person tactical gloves and sleeves: our own model, built in code round the soldier rig's
 * hand bones (tools/gloves-asset.py), so it binds straight to that skeleton. One right arm ships;
 * the left is mirrored here. The textures hold detail and material masks, not colour, so every
 * agent wears the same glove in their own colours.
 */
export interface GloveLook { leather: number; fabric: number; rubber: number; trim: number; sleeve: number }
type Side = 'Left' | 'Right';

const mirrored = (g: THREE.BufferGeometry) => {
  const m = g.clone();
  for (const k of ['position', 'normal']) {
    const a = m.getAttribute(k) as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  }
  const idx = m.getIndex()!;
  for (let i = 0; i < idx.count; i += 3) { const b = idx.getX(i + 1); idx.setX(i + 1, idx.getX(i + 2)); idx.setX(i + 2, b); }
  m.computeBoundingSphere();
  return m;
};

function material(src: THREE.MeshStandardMaterial, look: GloveLook, glove: boolean) {
  const mat = new THREE.MeshStandardMaterial({ normalMap: src.normalMap, normalScale: src.normalScale.clone(), aoMap: src.roughnessMap, roughnessMap: src.roughnessMap, roughness: 1, metalness: 0, envMapIntensity: 0.9 });
  const mask = glove ? src.map : src.roughnessMap;
  if (mask) { mask.colorSpace = THREE.NoColorSpace; mask.needsUpdate = true; }
  mat.map = mask;
  for (const t of [mat.normalMap, mat.map, mat.roughnessMap]) if (t) t.anisotropy = 8;
  const c = (n: number) => ({ value: new THREE.Color(n) });
  const u = { cLeather: c(look.leather), cFabric: c(look.fabric), cRubber: c(look.rubber), cTrim: c(look.trim), cSleeve: c(look.sleeve) };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 cLeather, cFabric, cRubber, cTrim, cSleeve;')
      .replace('#include <map_fragment>', glove
        ? `vec3 mk = texture2D(map, vMapUv).rgb;
          vec3 gl = mix(mix(mix(cLeather, cFabric, mk.g), cTrim, mk.b), cRubber, mk.r);
          diffuseColor.rgb = gl * texture2D(roughnessMap, vMapUv).b / 0.6;`
        : 'diffuseColor.rgb = cSleeve * texture2D(roughnessMap, vMapUv).b / 0.6;')
      // baked creases also hold back the sun a little, not just the sky light
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directDiffuse *= mix(0.55, 1.0, ambientOcclusion); reflectedLight.directSpecular *= ambientOcclusion;')
      // cloth and suede catch light at grazing angles
      .replace('#include <opaque_fragment>', `outgoingLight += diffuseColor.rgb * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0) * ${glove ? '0.25' : '0.45'} * ambientOcclusion;\n#include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => (glove ? 'glove' : 'sleeve');
  return mat;
}

/** Build both arms on a soldier skeleton standing in its rest pose. Returns the meshes per side (glove, sleeve). */
export function buildGloves(src: GLTF, bones: Record<string, THREE.Bone>, parent: THREE.Object3D, look: GloveLook): Record<Side, THREE.SkinnedMesh[]> {
  const joints = src.scene.userData.joints as string[];
  const out: Record<Side, THREE.SkinnedMesh[]> = { Left: [], Right: [] };
  parent.updateMatrixWorld(true);
  const parts: THREE.Mesh[] = [];
  src.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh); });
  for (const p of parts) {
    const glove = p.name === 'glove';
    const mat = material(p.material as THREE.MeshStandardMaterial, look, glove);
    for (const side of ['Right', 'Left'] as Side[]) {
      const skel = new THREE.Skeleton(joints.map((n) => bones[side + n.replace(/^Right/, '')]));
      const m = new THREE.SkinnedMesh(side === 'Left' ? mirrored(p.geometry) : p.geometry, mat);
      m.name = p.name;
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      m.bind(skel, new THREE.Matrix4());
      out[side].push(m);
    }
  }
  return out;
}
