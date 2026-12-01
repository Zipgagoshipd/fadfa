import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, reorder, quantize, weld, simplify } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const [srcDir, outDir] = process.argv.slice(2);
await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const RATIO = +(process.env.RATIO || 0.5);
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
  // 폴리곤 절반 정도로 줄이기 (게임 화면 거리에서는 차이 거의 없음)
  await doc.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: RATIO, error: 0.004 }), dedup(), prune());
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
  // 위치값은 압축하지 않음: 메시마다 스킨이 갈라지지 않고 뼈대 하나를 같이 씀
  // (meshopt() 묶음 함수는 위치까지 양자화하므로 단계별로 직접 적용)
  await doc.transform(
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
    quantize({ pattern: /^(NORMAL|TEXCOORD_\d+|JOINTS_\d+|WEIGHTS_\d+)$/, quantizeNormal: 10, quantizeTexcoord: 14 }),
    dedup(), prune(),
  );
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
  const outPath = path.join(outDir, `${name.toLowerCase()}.glb`);
  await io.write(outPath, doc);
  console.log(outPath, (fs.statSync(outPath).size / 1024).toFixed(0) + 'KB');
}
