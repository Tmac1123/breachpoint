import * as THREE from 'three';

/** Knife finishes (textures that came with the karambit model; names are our own). */
export const KNIFE_SKINS = [
  { id: 'standard', name: 'Standard', blurb: 'Gunmetal blade, black cord grip', sw: ['#6a6e73', '#2a2a2a'] },
  { id: 'woodland', name: 'Woodland', blurb: 'Olive camo blade', sw: ['#55703f', '#2a2a2a'] },
  { id: 'jade', name: 'Jade', blurb: 'Green-teal blade with a grey grip', sw: ['#2f8a77', '#454545'] },
  { id: 'fang', name: 'Fang', blurb: 'Worn steel blade, navy grip', sw: ['#a29890', '#23305a'] },
  { id: 'dusk', name: 'Dusk', blurb: 'Black blade, violet grip', sw: ['#2c2c2c', '#7a55a0'] },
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
