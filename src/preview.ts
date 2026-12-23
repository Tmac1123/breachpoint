import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { models } from './assets';
import { karambitModel } from './models';
import { FIN, type Item } from './profile';
import { dressButterfly, dressGun, knifeFinishTexture } from './skinart';
import { ButterflyKnife } from './balisong';
import { knifeTex } from './skins';
import { agentDef } from './agents';
import { buildSoldier } from './models';
import type { Team } from './agent';

/**
 * One small offscreen renderer for inventory pictures: weapon cards, the item inspector, case
 * reels and agent portraits. Each picture is rendered, then copied onto its own 2D canvas.
 */
let R: THREE.WebGLRenderer | null = null;
let scene: THREE.Scene;
let cam: THREE.PerspectiveCamera;
let holder: THREE.Group;

function setup() {
  if (R) return;
  R = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  R.setPixelRatio(1);
  R.outputColorSpace = THREE.SRGBColorSpace;
  R.toneMapping = THREE.ACESFilmicToneMapping;
  R.toneMappingExposure = 1.1;
  scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(R);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.7;
  const key = new THREE.DirectionalLight(0xfff1dc, 2.4);
  key.position.set(-1.2, 1.4, 0.8);
  const rim = new THREE.DirectionalLight(0xbfd4ff, 1.2);
  rim.position.set(1, 0.6, -1.2);
  scene.add(key, rim, new THREE.AmbientLight(0xffffff, 0.35));
  cam = new THREE.PerspectiveCamera(22, 2, 0.01, 50);
  holder = new THREE.Group();
  scene.add(holder);
}

const gunClones = new Map<string, THREE.Object3D>();
/** A gun or knife model wearing the item (models are reused per item). */
function itemModel(it: Item): THREE.Object3D | null {
  const f = FIN[it.def];
  if (!f) return null;
  const key = it.uid;
  let o = gunClones.get(key);
  if (o) return o;
  if (f.knife === 'butterfly') {
    const k = new ButterflyKnife();
    k.pose(0, -24, 0); // the handles a little apart, so it reads as what it is
    dressButterfly(k.mats, it);
    k.root.rotation.y = 0;
    o = new THREE.Group().add(k.root);
  } else if (f.gun === 'knife') {
    const k = karambitModel();
    if (!k) return null;
    const mats = k.userData.mats as THREE.MeshStandardMaterial[];
    const base = knifeTex('standard', 'blade');
    mats[1].map = knifeTex('standard', 'handle');
    mats[0].map = knifeFinishTexture(it, (base.image as { width?: number })?.width ? base.image : null);
    mats[0].metalness = 0.6;
    o = k;
  } else {
    o = models().guns[f.gun].near.clone(true);
    dressGun(o, it);
  }
  gunClones.set(key, o);
  return o;
}
/** Forget a cached model (its stickers changed). */
export function dropPreview(uid: string) { gunClones.delete(uid); }

/** Render an item side-on onto a 2D canvas (the gun's left side, barrel to the left, like a catalogue shot). */
export function drawItem(c: HTMLCanvasElement, it: Item, spin = 0, tilt = 0.12) {
  setup();
  const o = itemModel(it);
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  if (!o) return;
  holder.clear();
  holder.add(o);
  o.position.set(0, 0, 0);
  o.rotation.set(0, 0, 0);
  holder.rotation.set(tilt * 0.3, Math.PI / 2 + spin, FIN[it.def].gun === 'knife' ? 0 : 0.06);
  if (FIN[it.def].gun === 'knife') holder.rotation.set(0.2, Math.PI / 2 + spin, FIN[it.def].knife === 'butterfly' ? 1.15 : -0.9);
  frame(c, 1.12);
  R!.render(scene, cam);
  g.drawImage(R!.domElement, 0, 0, c.width, c.height);
}

function frame(c: HTMLCanvasElement, pad: number) {
  holder.position.set(0, 0, 0);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const ctr = box.getCenter(new THREE.Vector3());
  holder.position.sub(ctr);
  holder.updateMatrixWorld(true);
  const size = box.getSize(new THREE.Vector3());
  const w = c.width, h = c.height;
  if (R!.domElement.width !== w || R!.domElement.height !== h) R!.setSize(w, h, false);
  cam.aspect = w / h;
  const vfov = (cam.fov * Math.PI) / 180;
  const needH = Math.max(size.y, size.x / cam.aspect, size.z / cam.aspect) * pad;
  const dist = needH / 2 / Math.tan(vfov / 2) + size.z / 2;
  cam.position.set(0, 0, dist);
  cam.lookAt(0, 0, 0);
  cam.updateProjectionMatrix();
}

const agentModels = new Map<string, ReturnType<typeof buildSoldier>>();
/** A standing portrait of an agent. */
export function drawAgent(c: HTMLCanvasElement, id: string, team: Team) {
  setup();
  const d = agentDef(id, team);
  let m = agentModels.get(d.id);
  if (!m) {
    m = buildSoldier(team, d);
    m.update(0.4, { vx: 0, vz: 0, yaw: 0, pitch: 0, crouch: 0, weapon: team === 'attack' ? 'ak47' : 'm4', sinceShot: 9, reloading: false });
    agentModels.set(d.id, m);
  }
  holder.clear();
  holder.position.set(0, 0, 0);
  holder.rotation.set(0, Math.PI + 0.5, 0);
  holder.add(m.root);
  frame(c, 1.08);
  R!.render(scene, cam);
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  g.drawImage(R!.domElement, 0, 0, c.width, c.height);
}
