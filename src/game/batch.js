import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// 움직이지 않는 메시들을 재질별로 하나로 합쳐 그리기 호출을 줄인다.
// userData.dynamic = true 가 붙은 물체(와 그 자식)는 건드리지 않는다.
const KEEP = ['position', 'normal', 'uv'];

export function batchStatic(root) {
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map();
  root.traverse((o) => {
    if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || !o.geometry || Array.isArray(o.material) || !o.visible) return;
    for (let p = o; p && p !== root; p = p.parent) if (p.userData.dynamic || !p.visible) return;
    const g = o.geometry;
    if (!g.attributes.position || !g.attributes.normal) return;
    const sig = KEEP.filter((k) => g.attributes[k]).join(',') + (g.index ? ':i' : ':n');
    const key = `${o.material.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${o.renderOrder}|${sig}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  });
  let before = 0, after = 0;
  const m4 = new THREE.Matrix4();
  for (const list of groups.values()) {
    before += list.length;
    if (list.length < 2) { after += list.length; continue; }
    const geos = list.map((o) => {
      const src = o.geometry;
      const g = new THREE.BufferGeometry();
      for (const k of KEEP) if (src.attributes[k]) g.setAttribute(k, src.attributes[k].clone());
      if (src.index) g.setIndex(src.index.clone());
      m4.multiplyMatrices(inv, o.matrixWorld);
      g.applyMatrix4(m4);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) { after += list.length; continue; }
    merged.computeBoundingSphere();
    const first = list[0];
    const mesh = new THREE.Mesh(merged, first.material);
    mesh.castShadow = first.castShadow;
    mesh.receiveShadow = first.receiveShadow;
    mesh.renderOrder = first.renderOrder;
    mesh.name = 'batched';
    root.add(mesh);
    for (const o of list) o.parent && o.parent.remove(o);
    after += 1;
  }
  // 빈 그룹 정리는 생략 (비용 없음)
  return { before, after };
}

// 점광원 대신 바닥에 깔리는 빛 웅덩이 (조명 계산 없음)
let poolTex = null;
const poolMats = new Map();
export function lightPool(group, x, z, r, color = 0xffd8a0, strength = 0.45, y = 0.02) {
  if (!poolTex) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    poolTex = new THREE.CanvasTexture(c);
    poolTex.colorSpace = THREE.SRGBColorSpace;
  }
  const key = color + ':' + strength;
  if (!poolMats.has(key)) poolMats.set(key, new THREE.MeshBasicMaterial({ map: poolTex, color, transparent: true, opacity: strength, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }));
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 28).rotateX(-Math.PI / 2), poolMats.get(key));
  m.position.set(x, y, z);
  m.renderOrder = 2;
  m.castShadow = false; m.receiveShadow = false;
  group.add(m);
  return m;
}
