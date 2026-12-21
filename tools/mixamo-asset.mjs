// node mixamo.mjs out.glb base.glb Name=clip.glb ...  (all from Mixamo FBX via FBX2glTF)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, weld, quantize, textureCompress, resample, simplify, mergeDocuments, unpartition } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const [out, basePath, ...clips] = process.argv.slice(2);
const RATIO = +(process.env.RATIO || 0.35);
const COLOR = +(process.env.COLOR || 2048), NORMAL = +(process.env.NORMAL || 1024); // texture sizes
const doc = await io.read(basePath);
const root = doc.getRoot();
const byName = new Map(root.listNodes().map((n) => [n.getName(), n]));
// BASE_NAME=- drops the base file's own clip (use it for its mesh only)
if (process.env.BASE_NAME === '-') root.listAnimations()[0]?.dispose();
else root.listAnimations()[0]?.setName(process.env.BASE_NAME || 'Idle');
for (const a of root.listAnimations()) if (a.listChannels().length === 0) a.dispose();
for (const spec of clips) {
  const [name, path] = spec.split('=');
  const src = await io.read(path);
  const sr = src.getRoot();
  for (const m of sr.listMeshes()) m.dispose();
  for (const s of sr.listSkins()) s.dispose();
  for (const m of sr.listMaterials()) m.dispose();
  for (const t of sr.listTextures()) t.dispose();
  for (const a of sr.listAnimations()) if (a.listChannels().length === 0) a.dispose();
  sr.listAnimations()[0].setName(name);
  const before = new Set(root.listNodes());
  const before2 = new Set(root.listScenes());
  mergeDocuments(doc, src);
  const anim = root.listAnimations().find((a) => a.getName() === name);
  for (const c of anim.listChannels()) {
    const t = byName.get(c.getTargetNode().getName());
    if (t) c.setTargetNode(t); else c.dispose();
  }
  for (const n of root.listNodes()) if (!before.has(n)) n.dispose();
  for (const s of root.listScenes()) if (!before2.has(s)) s.dispose();
}
// strip root motion: remove the hips' linear XZ drift, keep the bob/sway (deaths keep theirs: the body falls forward)
for (const a of root.listAnimations()) for (const c of a.listChannels()) {
  if (/^Death/.test(a.getName())) continue;
  if (!/Hips$/.test(c.getTargetNode().getName()) || c.getTargetPath() !== 'translation') continue;
  const s = c.getSampler(), inp = s.getInput(), o = s.getOutput();
  const o2 = o.clone(); s.setOutput(o2);
  const n = o2.getCount(), t0 = inp.getElement(0, [])[0], t1 = inp.getElement(n - 1, [])[0];
  const f = o2.getElement(0, []), l = o2.getElement(n - 1, []);
  for (let i = 0; i < n; i++) {
    const k = (inp.getElement(i, [])[0] - t0) / Math.max(1e-6, t1 - t0);
    const v = o2.getElement(i, []);
    v[0] -= f[0] + (l[0] - f[0]) * k; v[2] -= f[2] + (l[2] - f[2]) * k;
    o2.setElement(i, v);
  }
}
for (const n of root.listNodes()) n.setName(n.getName().replace(/^mixamorig\d*:/, ''));
await MeshoptSimplifier.ready;
await doc.transform(
  unpartition(), dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: RATIO, error: 0.002 }),
  resample(), prune(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [COLOR, COLOR], slots: /^baseColor/, quality: 84 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [NORMAL, NORMAL], slots: /^(normal|metallicRoughness|occlusion)/, quality: 82 }),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [256, 256], slots: /^emissive/, quality: 80 }),
  quantize(),
);
let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
await io.write(out, doc);
console.log(out, 'tris', tris, 'anims', root.listAnimations().map((a) => a.getName() + ':' + a.listChannels().length).join(' '));
