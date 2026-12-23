// The second batch of guns: one near (first person) and one far (soldiers, drops) model each.
// usage: node tools/gun-asset-more.mjs <pack dir with models/ and textures/> <out dir> [id ...]
// Same sockets as gun-asset.mjs, but the magazine keeps its own node (named Magazine) so the
// reload can pull it out, the unused emissive map is dropped and the maps are sized by what they add.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, weld, quantize, textureCompress, unpartition, joinPrimitives, transformPrimitive, dequantizePrimitive } from '@gltf-transform/functions';
import sharp from 'sharp';
import { statSync } from 'node:fs';

const GUNS = {
  usp: 'pistols_iconic_modern/gun_pistol_hk_usp_tactical', p226: 'pistols_iconic_modern/gun_pistol_sig_p226',
  fiveseven: 'pistols_iconic_modern/gun_pistol_fn_fiveseven', cz75: 'pistols_iconic_modern/gun_pistol_cz75_shadow',
  aps: 'machine_pistols_compact/gun_mp_aps_stechkin', magnum: 'revolvers_magnums/gun_rev_taurus_raging_bull',
  uzi: 'machine_pistols_compact/gun_mp_micro_uzi', mp7: 'smgs_tactical_pdw/gun_smg_hk_mp7a1',
  vector: 'smgs_tactical_pdw/gun_smg_kriss_vector', p90: 'bullpups_modern_rifles/gun_bullpup_fn_p90',
  bizon: 'smgs_tactical_pdw/gun_smg_pp19_bizon', m1014: 'shotguns_tactical_pump/gun_sg_benelli_m4',
  sawedoff: 'shotguns_exotic_sporting/gun_sg_coach_sawed_off', ksg: 'shotguns_tactical_pump/gun_sg_keltec_ksg',
  m249: 'lmgs_heavy_machineguns/gun_lmg_m249_saw', pkm: 'lmgs_heavy_machineguns/gun_lmg_pkm',
  galil: 'rifles_assault_iconic/gun_rifle_galil_arm', famas: 'bullpups_modern_rifles/gun_bullpup_famas_f1',
  hk416: 'rifles_assault_iconic/gun_rifle_hk416d', sg550: 'rifles_assault_iconic/gun_rifle_sig_sg550',
  aug: 'bullpups_modern_rifles/gun_bullpup_steyr_aug', scout: 'snipers_modern_heavy/gun_sniper_steyr_scout',
  svd: 'battle_rifles_dmrs/gun_dmr_dragunov_svd', m110: 'battle_rifles_dmrs/gun_dmr_sr25_m110',
};
/** Parts left out: the pistol's clip-on shoulder stock would sit in your wrist. */
const DROP = /aps_stechkin_Stock$/;
/** Parts that travel with the magazine on a reload. */
const MAG = /_(Magazine|Ammo_Visible|Ammo_Box)$/;

const [pack, out, ...only] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);

async function make(id, path, lod, file, base, normal, orm) {
  const [dir, name] = path.split('/');
  const doc = await io.read(`${pack}/models/lod${lod}/firearms_${dir}/${name}_LOD${lod}.gltf`);
  const root = doc.getRoot(), scene = root.listScenes()[0];
  const sockets = {};
  for (const n of root.listNodes()) if (n.getName().startsWith('Socket_')) { sockets[n.getName().slice(7).toLowerCase()] = n.getWorldTranslation().map((v) => +v.toFixed(4)); n.dispose(); }
  scene.setExtras({ ...scene.getExtras(), sockets });
  for (const m of root.listMaterials()) { m.setEmissiveTexture(null); m.setEmissiveFactor([0, 0, 0]); if (!normal) m.setNormalTexture(null); }
  // one mesh for the body and one for the magazine: bake every part into the scene's space
  const keep = { Body: [], Magazine: [] }, old = root.listNodes();
  const hasMag = old.some((n) => /_(Magazine|Ammo_Box)$/.test(n.getName())); // pump guns and revolvers have none
  for (const n of root.listNodes()) {
    const mesh = n.getMesh();
    if (!mesh || DROP.test(n.getName())) continue;
    keep[lod === 0 && hasMag && MAG.test(n.getName()) ? 'Magazine' : 'Body'].push(n);
  }
  const parts = [];
  for (const [part, nodes] of Object.entries(keep)) {
    const byMat = new Map();
    for (const n of nodes) for (const p of n.getMesh().listPrimitives()) {
      const q = p.clone();
      for (const s of q.listSemantics()) q.setAttribute(s, q.getAttribute(s).clone());
      if (q.getIndices()) q.setIndices(q.getIndices().clone());
      dequantizePrimitive(q);
      transformPrimitive(q, n.getWorldMatrix());
      for (const s of q.listSemantics()) if (!/^(POSITION|NORMAL|TEXCOORD_0)$/.test(s)) q.setAttribute(s, null);
      const k = p.getMaterial();
      if (!byMat.has(k)) byMat.set(k, []);
      byMat.get(k).push(q);
    }
    if (!byMat.size) continue;
    const mesh = doc.createMesh(part);
    for (const prims of byMat.values()) mesh.addPrimitive(prims.length > 1 ? joinPrimitives(prims) : prims[0]);
    parts.push(doc.createNode(part).setMesh(mesh));
  }
  for (const n of old) n.dispose();
  for (const p of parts) scene.addChild(p);
  await doc.transform(unpartition(), dedup(), weld(), prune(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [base, base], slots: /^baseColor/, quality: 84 }),
    ...(normal ? [textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [normal, normal], slots: /^normal/, quality: 82 })] : []),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [orm, orm], slots: /^(metallicRoughness|occlusion)/, quality: 82 }),
    quantize());
  let tris = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
  await io.write(`${out}/${file}`, doc);
  return `${file} ${Math.round(statSync(`${out}/${file}`).size / 1024)} KB ${tris} tris, meshes ${root.listNodes().map((n) => n.getName())}, tex ${root.listTextures().length}`;
}

for (const [id, path] of Object.entries(GUNS)) {
  if (only.length && !only.includes(id)) continue;
  console.log(await make(id, path, 0, `gun_${id}.glb`, 1024, 1024, 512));
  console.log(await make(id, path, 2, `gun_${id}_far.glb`, 256, 0, 128));
}
