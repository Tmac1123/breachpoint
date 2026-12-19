// node knife.mjs in.glb out.glb  — karambit: bake transforms, simplify, strip textures (skins load separately)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, weld, simplify, quantize, flatten, join } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [inp, out] = process.argv.slice(2);
const doc = await io.read(inp);
const root = doc.getRoot();
for (const t of root.listTextures()) t.dispose();
// the source is split per face (hard normals), which blocks welding: drop normals, the game recomputes smooth ones
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.getAttribute('NORMAL')?.dispose();
await MeshoptSimplifier.ready;
await doc.transform(flatten(), dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: +(process.env.RATIO || 0.12), error: +(process.env.ERR || 0.002) }), prune({ keepAttributes: true }), quantize());
let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
await io.write(out, doc);
console.log(out, 'tris', tris);
