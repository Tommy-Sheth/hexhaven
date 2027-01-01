/**
 * Offline model pipeline: CC0 Poly Haven scans -> small game-ready GLBs in public/assets/models.
 * Usage: node scripts/assets/build-models.mjs <dir with downloaded 1k glTF sources> <output dir>
 * Needs: @gltf-transform/{core,functions,extensions} meshoptimizer sharp
 */
import { NodeIO } from '@gltf-transform/core';
import { EXTTextureWebP, KHRONOS_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, joinPrimitives, mergeDocuments, prune, simplify, textureCompress, unpartition, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error('usage: build-models.mjs <src> <out>');
fs.mkdirSync(out, { recursive: true });
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions([...KHRONOS_EXTENSIONS, EXTTextureWebP]);
const read = (id) => io.read(path.join(src, id, '1k', `${id}_1k.gltf`));

const tris = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
  .reduce((n, p) => n + (p.getIndices()?.getCount() ?? 0) / 3, 0);

async function finish(doc, file, { ratio, error, tex, quality = 82, lockBorder = false }) {
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio, error, lockBorder }), dedup(), prune());
  for (const m of doc.getRoot().listMaterials()) {
    m.setOcclusionTexture(null); // baked AO/roughness folded into scalar factors to save a texture fetch
    m.setMetallicRoughnessTexture(null);
    m.setRoughnessFactor(0.86).setMetallicFactor(0).setDoubleSided(false);
  }
  doc.createExtension(EXTTextureWebP).setRequired(true);
  await doc.transform(prune(), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [tex, tex], quality }), unpartition());
  await io.write(path.join(out, file), doc);
  console.log(file.padEnd(14), Math.round(tris(doc)), 'tris', (fs.statSync(path.join(out, file)).size / 1024).toFixed(0), 'KB');
}

const keepNodes = (doc, names) => {
  for (const n of doc.getRoot().listNodes()) {
    if (!names.includes(n.getName())) n.dispose();
    else n.setTranslation([0, 0, 0]);
  }
};

// Merchant ship: hull + masts. Lower square sails are dropped; the game hangs its own trade sail there.
{
  const doc = await read('dutch_ship_medium');
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    if (p.getMaterial().getName() !== 'dutch_ship_medium_sails') continue;
    const pos = p.getAttribute('POSITION'); const idx = p.getIndices(); const keep = [];
    const a = [0, 0, 0];
    for (let i = 0; i < idx.getCount(); i += 3) {
      pos.getElement(idx.getScalar(i), a);
      if (a[1] > 11.2 || a[0] > 8.6) keep.push(idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2));
    }
    idx.setArray(new Uint32Array(keep));
  }
  await finish(doc, 'ship.glb', { ratio: 0.2, error: 0.004, tex: 768 });
}
// Fort kit used to assemble cities.
{
  const doc = await read('modular_fort_01');
  keepNodes(doc, ['modular_fort_01_tower_round', 'modular_fort_01_wall_thin_straight_02', 'modular_fort_01_wall_thin_gate_01']);
  await finish(doc, 'fort.glb', { ratio: 0.45, error: 0.006, tex: 512 });
}
{
  const doc = await read('modular_wooden_pier');
  keepNodes(doc, ['modular_wooden_pier_section_02']);
  await finish(doc, 'pier.glb', { ratio: 0.09, error: 0.02, tex: 512 });
}
// Five scanned boulders. Shape only: the game shades them with its triplanar rock material,
// so UV seams are dropped, which lets the simplifier reach a few hundred triangles each.
{
  const ids = ['boulder_01', 'namaqualand_boulder_02', 'namaqualand_boulder_03', 'namaqualand_boulder_05', 'rock_09'];
  const doc = await read(ids[0]);
  doc.getRoot().listNodes()[0].setName(ids[0]);
  for (const id of ids.slice(1)) {
    const d = await read(id); d.getRoot().listNodes()[0].setName(id); mergeDocuments(doc, d);
  }
  const [scene, ...rest] = doc.getRoot().listScenes();
  for (const s of rest) { for (const n of s.listChildren()) scene.addChild(n); s.dispose(); }
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    p.setMaterial(null);
    for (const sem of p.listSemantics()) if (sem !== 'POSITION') p.setAttribute(sem, null);
  }
  await doc.transform(weld());
  for (const mesh of doc.getRoot().listMeshes()) for (const p of mesh.listPrimitives()) {
    const pos = p.getAttribute('POSITION'); const idx = new Uint32Array(p.getIndices().getArray());
    const [res] = MeshoptSimplifier.simplify(idx, new Float32Array(pos.getArray()), 3, 420 * 3, 0.5, []);
    p.getIndices().setArray(res);
  }
  await doc.transform(weld(), prune({ keepAttributes: false }), dedup(), unpartition());
  await io.write(path.join(out, 'rocks.glb'), doc);
  console.log('rocks.glb'.padEnd(14), Math.round(tris(doc)), 'tris', (fs.statSync(path.join(out, 'rocks.glb')).size / 1024).toFixed(0), 'KB');
}
