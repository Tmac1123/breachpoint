import * as THREE from 'three';

/** Knife finishes (textures that came with the karambit model; names are our own). */
export const KNIFE_SKINS = [
  { id: 'standard', name: 'Standard' },
  { id: 'woodland', name: 'Woodland' },
  { id: 'jade', name: 'Jade' },
  { id: 'fang', name: 'Fang' },
  { id: 'dusk', name: 'Dusk' },
] as const;
export type KnifeSkin = (typeof KNIFE_SKINS)[number]['id'];

const cache = new Map<string, THREE.Texture>();
/** Texture for one part of a knife finish (loaded on first use, then shared). */
export function knifeTex(skin: KnifeSkin, part: 'blade' | 'handle') {
  const key = `${skin}_${part}`;
  let t = cache.get(key);
  if (!t) {
    t = new THREE.TextureLoader().load(new URL(`models/knife/${key}.webp`, document.baseURI).href);
    t.flipY = false; // glTF UV convention
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    cache.set(key, t);
  }
  return t;
}
