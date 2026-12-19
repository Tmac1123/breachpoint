import * as THREE from 'three';
import { models } from './assets';
import type { ItemId, NadeId } from './economy';
import { nadeMesh } from './grenades';
import { GUNS, type GunId } from './weapons';

/**
 * Buy-menu pictures: flat limewash silhouettes of the real models, drawn once on a small
 * throwaway canvas, returned as PNG data URLs. Gear gets drawn icons (no model).
 */
let cache: Partial<Record<ItemId, string>> | null = null;

export function itemThumbs(): Partial<Record<ItemId, string>> {
  if (cache) return cache;
  cache = {};
  const W = 320, H = 120;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  let r: THREE.WebGLRenderer;
  try {
    r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    return cache;
  }
  r.setClearColor(0x000000, 0);
  const mat = new THREE.MeshBasicMaterial({ color: 0xf4efe6 });
  const shot = (obj: THREE.Object3D, side: boolean) => {
    const scene = new THREE.Scene();
    const o = obj.clone(true);
    o.traverse((m) => { if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).material = mat; });
    scene.add(o);
    o.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(o);
    const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
    // side view: barrel (-Z) to the right
    const w = side ? s.z : s.x, h = s.y;
    const k = Math.max(w / (W * 0.92), h / (H * 0.86));
    const cam = new THREE.OrthographicCamera(-W / 2 * k, W / 2 * k, H / 2 * k, -H / 2 * k, 0.01, 10);
    if (side) cam.position.set(c.x + 3, c.y, c.z);
    else cam.position.set(c.x, c.y, c.z + 3);
    cam.lookAt(c);
    r.clear();
    r.render(scene, cam);
    return canvas.toDataURL('image/png');
  };
  for (const id of Object.keys(GUNS) as GunId[]) {
    const g = models().guns[id];
    if (g) cache[id] = shot(g.near, true);
  }
  for (const id of ['flash', 'smoke', 'he', 'molotov'] as NadeId[]) cache[id] = shot(nadeMesh(id), false);
  mat.dispose();
  r.dispose();
  r.forceContextLoss();
  // gear: simple drawn icons
  const svg = (body: string) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60" fill="#f4efe6">${body}</svg>`);
  const vest = '<path d="M44 8h10l6 7 6-7h10l8 8-4 14 4 22H36l4-22-4-14z"/>';
  cache.armor = svg(vest);
  cache.armorHelmet = svg(`<g transform="translate(-14 0)">${vest}</g><path d="M80 34a14 14 0 0 1 28 0v6H80z M78 40h32v4H78z"/>`);
  cache.kit = svg('<rect x="30" y="18" width="60" height="30" rx="4"/><rect x="52" y="10" width="16" height="10" rx="2"/><path d="M38 30h18v6H38zm26 0h18v6H64z" fill="#0f1c2e"/>');
  return cache;
}
