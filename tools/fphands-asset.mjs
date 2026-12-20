// First-person gloved arms from Tyler's "First Person Hands" Unity package (Unity Asset Store
// licence: fine inside the built game, but the raw asset must not be shared, so the output
// public/models/fphands.glb is git-ignored and rebuilt from the package with this script).
//
//   node tools/fphands-asset.mjs /mnt/project-files/FPHands.unitypackage public/models/fphands.glb
//
// Needs FBX2glTF (npm fbx2gltf) and @gltf-transform + sharp (NODE_PATH works).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup } from '@gltf-transform/functions';
import sharp from 'sharp';

const [pkg, out] = process.argv.slice(2);
const FBX2GLTF = process.env.FBX2GLTF || '/tmp/fbx/node_modules/fbx2gltf/bin/Linux/FBX2glTF';
const work = mkdtempSync(join(tmpdir(), 'fph-'));
execFileSync('tar', ['xzf', pkg, '-C', work]);
const files = {};
for (const d of readdirSync(work)) {
  const pn = join(work, d, 'pathname');
  if (existsSync(pn)) files[readFileSync(pn, 'utf8').split('\n')[0]] = join(work, d, 'asset');
}
const pick = (end) => { const k = Object.keys(files).find((p) => p.endsWith(end)); if (!k) throw new Error('missing ' + end); return files[k]; };
const fbx = pick('Models/firstPersonHandsWithGloves.FBX');
execFileSync(FBX2GLTF, ['-b', '-i', fbx, '-o', join(work, 'arms')], { stdio: 'ignore' });

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(join(work, 'arms.glb'));
const root = doc.getRoot();
for (const a of root.listAnimations()) a.dispose(); // the game poses the arms itself
for (const t of root.listTextures()) t.dispose();
const tex = async (path, name, size, q) => doc.createTexture(name).setMimeType('image/webp')
  .setImage(await sharp(path).resize(size, size).webp({ quality: q }).toBuffer());
const mat = root.listMaterials()[0];
mat.setBaseColorTexture(await tex(pick('ArmWithGloveAlbedo.png'), 'albedo', 2048, 86))
  .setNormalTexture(await tex(pick('ArmWithGloveNormal.png'), 'normal', 1024, 90))
  .setMetallicFactor(0).setRoughnessFactor(0.72).setBaseColorFactor([1, 1, 1, 1]);
mat.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
await doc.transform(dedup(), prune());
await io.write(out, doc);
console.log('wrote', out);
