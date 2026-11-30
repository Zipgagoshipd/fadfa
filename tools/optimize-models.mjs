import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample, textureCompress, meshopt, quantize, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const [srcDir, outDir] = process.argv.slice(2);
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.encoder': MeshoptEncoder,
  'meshopt.decoder': MeshoptDecoder,
});

for (const name of ['Chichi', 'Jeong', 'Jw', 'Pig', 'Yang']) {
  const src = path.join(srcDir, name, `${name}monster.glb`);
  const doc = await io.read(src);
  const root = doc.getRoot();
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const uv1 = prim.getAttribute('TEXCOORD_1');
      if (uv1) prim.setAttribute('TEXCOORD_1', null);
    }
  }
  for (const tex of root.listTextures()) {
    const n = (tex.getName() || '').toLowerCase();
    const size = n.includes('shoes') ? 512 : 2048;
    tex.setExtras({ targetSize: size });
  }
  await doc.transform(dedup(), prune());
  // resize per texture
  for (const tex of root.listTextures()) {
    const n = (tex.getName() || '').toLowerCase();
    const size = n.includes('shoes') ? 512 : (n.includes('clothes') ? 1536 : 2048);
    const img = tex.getImage();
    const out = await sharp(Buffer.from(img)).resize(size, size, { fit: 'fill' }).webp({ quality: 86, effort: 6 }).toBuffer();
    tex.setImage(new Uint8Array(out));
    tex.setMimeType('image/webp');
    tex.setURI(n + '.webp');
  }
  await doc.transform(quantize({ quantizeNormal: 10, quantizeTexcoord: 14, quantizePosition: 14 }), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const outPath = path.join(outDir, `${name.toLowerCase()}.glb`);
  await io.write(outPath, doc);
  console.log(outPath, (fs.statSync(outPath).size / 1024).toFixed(0) + 'KB');
}
