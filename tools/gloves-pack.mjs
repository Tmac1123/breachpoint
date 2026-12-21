// Packs the gloves modelled by tools/gloves-asset.py into one .glb.
//   node tools/gloves-pack.mjs <dir with gloves.json and the .png files> public/models/gloves.glb
// Needs @gltf-transform/core and sharp (NODE_PATH works).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';

const [dir, out] = process.argv.slice(2);
const d = JSON.parse(readFileSync(join(dir, 'gloves.json'), 'utf8'));
const doc = new Document();
const buf = doc.createBuffer();
const scene = doc.createScene('gloves').setExtras({ joints: d.joints });
const tex = async (n, size, quality) => doc.createTexture(n).setMimeType('image/webp')
  .setImage(await sharp(join(dir, n + '.png')).resize(size, size).webp({ quality, smartSubsample: true, effort: 6 }).toBuffer());
const TYPE = { POSITION: ['VEC3', Float32Array], NORMAL: ['VEC3', Float32Array], TEXCOORD_0: ['VEC2', Float32Array], JOINTS_0: ['VEC4', Uint8Array], WEIGHTS_0: ['VEC4', Float32Array] };
for (const [part, sizes] of [['glove', [2048, 1024, 1024]], ['sleeve', [1024, 0, 1024]]]) {
  const prim = doc.createPrimitive().setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(d[part].index)).setBuffer(buf));
  for (const [k, [type, A]] of Object.entries(TYPE)) prim.setAttribute(k, doc.createAccessor().setType(type).setArray(new A(d[part][k])).setBuffer(buf));
  const o = await tex(`${part}_o`, sizes[2], 88);
  const m = doc.createMaterial(part).setNormalTexture(await tex(`${part}_n`, sizes[0], 88)).setMetallicRoughnessTexture(o).setOcclusionTexture(o).setMetallicFactor(0).setRoughnessFactor(1);
  if (sizes[1]) m.setBaseColorTexture(await tex(`${part}_m`, sizes[1], 90));
  scene.addChild(doc.createNode(part).setMesh(doc.createMesh(part).addPrimitive(prim.setMaterial(m))));
}
await new NodeIO().write(out, doc);
console.log('wrote', out);
