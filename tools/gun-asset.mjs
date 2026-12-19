// usage: node gun.mjs in.gltf out.glb texMax emisMax
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, weld, quantize, textureCompress, unpartition, flatten, join } from '@gltf-transform/functions';
import sharp from 'sharp';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [inp, out, tmax = '1024', emax = '256'] = process.argv.slice(2);
const doc = await io.read(inp);
const root = doc.getRoot();
const scene = root.listScenes()[0];
const sock = {};
for (const n of root.listNodes()) if (n.getName().startsWith('Socket_')) { sock[n.getName().slice(7).toLowerCase()] = n.getWorldTranslation().map(v => +v.toFixed(4)); n.dispose(); }
scene.setExtras({ ...scene.getExtras(), sockets: sock });
await doc.transform(unpartition(), dedup(), flatten(), join(), weld(), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+emax, +emax], slots: /^emissive/, quality: 80 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [+tmax, +tmax], slots: /^(baseColor|normal|metallicRoughness|occlusion)/, quality: 85 }),
  quantize());
let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
await io.write(out, doc);
console.log(out.split('/').pop(), 'tris', tris, 'tex', root.listTextures().map(t => t.getMimeType().slice(6) + (t.getSize() || []).join('x')).join(','), 'sockets', JSON.stringify(sock));
