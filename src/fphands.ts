import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Dedicated first-person arms (forearm, fingerless glove) laid over the soldier's own arm rig.
 * The soldier rig still does all the work (IK onto the grips, contact-fitted finger curls);
 * every frame each glove bone copies its matching soldier bone. The two rigs have different
 * rest poses and bone axes, so each pair is matched through a frame built the same way on both
 * (bone direction + the hand's index-to-pinky axis), measured once at rest.
 * The pack has one right arm; the left one is the same arm mirrored.
 */
type Side = 'Left' | 'Right';
/** Sleeve fabric, glove leather, and the cuff band where the glove ends. */
export interface ArmLook { sleeve: THREE.Color; glove: THREE.Color; cuff: THREE.Color }
const FINGERS: [string, string][] = [['Index', 'BoneIndex'], ['Middle', 'BoneMiddle'], ['Ring', 'BoneRing'], ['Pinky', 'BonePinky']];
const JOINT_G = (f: string) => f === 'BoneMiddle' ? ['BoneMiddleBase', 'BoneMiddleMid', 'BoneMiddleBaseEnd'] : f === 'BoneRing' ? ['BoneRingBase', 'BoneRingMiddle', 'BoneRingEnd'] : [f + 'Base', f + 'Mid', f + 'End'];
const S = new THREE.Matrix4().makeScale(-1, 1, 1);

interface Pair { g: THREE.Bone; m: THREE.Bone; o: THREE.Quaternion }
interface Arm { side: Side; box: THREE.Group; scene: THREE.Object3D; pairs: Map<THREE.Bone, Pair>; arm: THREE.Bone; order: THREE.Bone[]; meshes: THREE.Mesh[] }

const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const _q2 = new THREE.Quaternion();

export class GloveArms {
  private arms: Arm[] = [];
  private scale = 1;
  private invRoot = new THREE.Matrix4();

  constructor(src: THREE.Object3D, private bones: Record<string, THREE.Bone>, private root: THREE.Object3D, look: ArmLook) {
    root.updateMatrixWorld(true);
    this.invRoot.copy(root.matrixWorld).invert();
    for (const side of ['Right', 'Left'] as Side[]) this.arms.push(this.build(src, side, look));
  }

  /** Root-space transform of a soldier bone, mirrored for the left arm so it reads as a right arm. */
  private srcM(b: THREE.Bone, side: Side, out: THREE.Matrix4) {
    out.multiplyMatrices(this.invRoot, b.matrixWorld);
    if (side === 'Left') out.premultiply(S).multiply(S);
    return out;
  }

  private build(src: THREE.Object3D, side: Side, look: ArmLook): Arm {
    const scene = SkeletonUtils.clone(src);
    const gb: Record<string, THREE.Bone> = {};
    const meshes: THREE.Mesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.Bone).isBone) gb[o.name] = o as THREE.Bone;
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) {
        m.frustumCulled = false;
        m.castShadow = false;
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.metalness = 0;
        mat.envMapIntensity = 0.6;
        m.material = mat;
        meshes.push(m);
      }
    });
    scene.updateMatrixWorld(true);
    // per vertex: how much it follows the forearm (sleeve) rather than the hand (glove)
    const hand = new Set<THREE.Object3D>();
    gb.BoneHand?.traverse((o) => hand.add(o));
    for (const m of meshes) {
      const sk = (m as THREE.SkinnedMesh).skeleton, g = m.geometry;
      const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
      if (!sk || !si || !sw || g.getAttribute('aSleeve')) continue;
      const a = new Float32Array(si.count);
      for (let i = 0; i < si.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (!hand.has(sk.bones[si.getComponent(i, k)])) w += sw.getComponent(i, k);
        a[i] = w;
      }
      g.setAttribute('aSleeve', new THREE.BufferAttribute(a, 1));
    }
    const P = (n: string) => gb[n].getWorldPosition(new THREE.Vector3());
    // the sleeve sits a little proud of the arm (cloth over skin): 3% of the mesh's length, in its own units
    for (const m of meshes) {
      m.geometry.computeBoundingBox();
      const sz = m.geometry.boundingBox!.getSize(new THREE.Vector3());
      tone(m.material as THREE.MeshStandardMaterial, look, 0.03 * Math.max(sz.x, sz.y, sz.z));
    }
    const Q = (n: string) => gb[n].getWorldQuaternion(new THREE.Quaternion());
    const mb = (n: string) => this.bones[side + n];
    const mPos = (n: string) => { this.srcM(mb(n), side, _m); return new THREE.Vector3().setFromMatrixPosition(_m); };
    const mQ = (n: string) => { this.srcM(mb(n), side, _m); _m.decompose(_p, _q, _s); return _q.clone(); };
    // size: the glove forearm as long as the soldier's
    if (side === 'Right') this.scale = mPos('ForeArm').distanceTo(mPos('Hand')) / P('BoneArm').distanceTo(P('BoneHand'));
    const latG = P('BoneIndexBase').sub(P('BonePinkyBase'));
    const latM = mPos('HandIndex1').sub(mPos('HandPinky1'));
    const frame = (dir: THREE.Vector3, lat: THREE.Vector3) => {
      const x = dir.clone().normalize();
      const y = lat.clone().addScaledVector(x, -lat.dot(x)).normalize();
      const z = new THREE.Vector3().crossVectors(x, y);
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    };
    const pairs = new Map<THREE.Bone, Pair>();
    // pair: glove bone, soldier bone, and the direction of each (to the next joint)
    const pair = (g: string, m: string, gTo: [string, string], mTo: [string, string]) => {
      if (!gb[g] || !mb(m) || !mb(mTo[0]) || !mb(mTo[1])) return;
      const FG = frame(P(gTo[1]).sub(P(gTo[0])), latG);
      const FM = frame(mPos(mTo[1]).sub(mPos(mTo[0])), latM);
      // O = inv(Qm) * Fm * inv(Fg) * Qg
      const o = mQ(m).invert().multiply(FM).multiply(FG.invert()).multiply(Q(g));
      pairs.set(gb[g], { g: gb[g], m: mb(m), o });
    };
    pair('BoneArm', 'ForeArm', ['BoneArm', 'BoneHand'], ['ForeArm', 'Hand']);
    pair('BoneHand', 'Hand', ['BoneHand', 'BoneMiddleBase'], ['Hand', 'HandMiddle1']);
    for (const [mf, gf] of FINGERS) {
      const j = JOINT_G(gf);
      const m4 = mb(`Hand${mf}4`) ? `Hand${mf}4` : `Hand${mf}3`;
      pair(j[0], `Hand${mf}1`, [j[0], j[1]], [`Hand${mf}1`, `Hand${mf}2`]);
      pair(j[1], `Hand${mf}2`, [j[1], j[2]], [`Hand${mf}2`, `Hand${mf}3`]);
      pair(j[2], `Hand${mf}3`, [j[1], j[2]], m4 === `Hand${mf}4` ? [`Hand${mf}3`, m4] : [`Hand${mf}2`, `Hand${mf}3`]);
    }
    const t4 = mb('HandThumb4') ? 'HandThumb4' : 'HandThumb3';
    pair('Bone003', 'HandThumb1', ['Bone003', 'Bone004'], ['HandThumb1', 'HandThumb2']);
    pair('Bone004', 'HandThumb2', ['Bone004', 'Bone005'], ['HandThumb2', 'HandThumb3']);
    pair('Bone005', 'HandThumb3', ['Bone004', 'Bone005'], t4 === 'HandThumb4' ? ['HandThumb3', t4] : ['HandThumb2', 'HandThumb3']);
    const order: THREE.Bone[] = [];
    gb.BoneArm.traverse((o) => { if ((o as THREE.Bone).isBone) order.push(o as THREE.Bone); });
    const box = new THREE.Group();
    if (side === 'Left') box.scale.set(-1, 1, 1);
    scene.scale.setScalar(this.scale);
    box.add(scene);
    this.root.add(box);
    return { side, box, scene, pairs, arm: gb.BoneArm, order, meshes };
  }

  setVisible(side: Side, on: boolean) { const a = this.arms.find((x) => x.side === side); if (a) a.box.visible = on; }

  /** Copy the soldier arm pose onto the glove arms (call after the soldier rig is solved). */
  drive() {
    this.root.updateMatrixWorld(true);
    this.invRoot.copy(this.root.matrixWorld).invert();
    const want = new Map<THREE.Bone, THREE.Quaternion>();
    for (const a of this.arms) {
      if (!a.box.visible) continue;
      want.clear();
      for (const b of a.order) {
        const pr = a.pairs.get(b);
        let q: THREE.Quaternion;
        if (pr) {
          this.srcM(pr.m, a.side, _m).decompose(_p, _q, _s);
          q = _q.clone().multiply(pr.o);
          if (b === a.arm) b.position.copy(_p).divideScalar(this.scale);
        } else {
          q = (want.get(b.parent as THREE.Bone) ?? new THREE.Quaternion()).clone().multiply(b.quaternion);
        }
        want.set(b, q);
        const pq = want.get(b.parent as THREE.Bone);
        // local = inv(parent) * world; the scene root has no rotation, so the arm bone's parent is identity
        if (pr) b.quaternion.copy(pq ? _q2.copy(pq).invert().multiply(q) : q);
      }
      a.scene.updateMatrixWorld(true);
    }
  }
}

/**
 * Full gloves and a sleeve: skin is never shown. The pack's own glove texels keep their
 * shading (stitching, knuckle pads) as detail; the hand becomes leather, the forearm cloth,
 * with a band where the glove cuff meets the sleeve.
 */
function tone(mat: THREE.MeshStandardMaterial, look: ArmLook, puff: number) {
  const u = { uSleeve: { value: look.sleeve }, uGlove: { value: look.glove }, uCuff: { value: look.cuff }, uPuff: { value: puff } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSleeve; uniform float uPuff; varying float vSleeve; varying vec3 vArmP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSleeve = aSleeve; vArmP = position; transformed += objectNormal * smoothstep(0.3, 0.7, aSleeve) * uPuff;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSleeve, uGlove, uCuff; varying float vSleeve; varying vec3 vArmP;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          float fabric = 1.0 - smoothstep(0.08, 0.2, l);
          // leather: pack glove texels as they are, bare skin turned into smooth leather of the same shading
          vec3 leather = uGlove * mix(0.75 + 0.5 * smoothstep(0.2, 0.75, l), 0.6 + 4.0 * l, fabric);
          // cloth: fine weave and folds from object-space position
          float weave = 0.96 + 0.04 * sin(vArmP.x * 900.0) * sin(vArmP.y * 900.0 + vArmP.z * 700.0);
          float fold = 0.85 + 0.15 * sin(vArmP.y * 60.0 + vArmP.x * 35.0);
          vec3 cloth = uSleeve * weave * fold;
          float s = smoothstep(0.35, 0.65, vSleeve);
          float band = smoothstep(0.12, 0.3, vSleeve) * (1.0 - smoothstep(0.32, 0.5, vSleeve));
          diffuseColor.rgb = mix(mix(leather, uCuff, band), cloth, s);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.62, 0.95, smoothstep(0.35, 0.65, vSleeve));');
  };
  mat.customProgramCacheKey = () => 'fphands2';
}
