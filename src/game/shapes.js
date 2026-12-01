import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// 여러 도형을 꼭짓점 색으로 칠해서 메시 하나로 합침 (그리기 호출 줄이기)
const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export function paint(geo, color) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (g.attributes.uv1) g.deleteAttribute('uv1');
  const pos = g.attributes.position;
  const arr = new Float32Array(pos.count * 3);
  const fn = typeof color === 'function' ? color : null;
  if (!fn) _c.set(color);
  for (let i = 0; i < pos.count; i++) {
    if (fn) _c.set(fn(pos.getX(i), pos.getY(i), pos.getZ(i), i));
    arr[i * 3] = _c.r; arr[i * 3 + 1] = _c.g; arr[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// t = { p:[x,y,z], r:[x,y,z], s:[x,y,z] | number, order }
export function place(geo, t = {}) {
  const s = t.s === undefined ? 1 : t.s;
  if (Array.isArray(s)) _s.set(s[0], s[1], s[2]); else _s.set(s, s, s);
  const r = t.r || [0, 0, 0];
  _e.set(r[0], r[1], r[2], t.order || 'XYZ');
  _q.setFromEuler(_e);
  const p = t.p || [0, 0, 0];
  _p.set(p[0], p[1], p[2]);
  _m.compose(_p, _q, _s);
  geo.applyMatrix4(_m);
  return geo;
}

export class Parts {
  constructor() { this.list = []; }
  // 색칠 전에 모양을 놓고, 놓은 뒤 위치 기준으로 칠할 수도 있음
  add(geo, color, t) {
    place(geo, t);
    this.list.push(paint(geo, color));
    return this;
  }
  addRaw(geo) { this.list.push(geo); return this; }
  // p0 → p1 막대 (둥근 기둥)
  rod(p0, p1, r, color, seg = 8) {
    const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1);
    orientY(g, a, b);
    this.list.push(paint(g, color));
    return this;
  }
  // p0 → p1 납작한 띠 (w 폭, th 두께). side = 띠 면이 바라보는 방향 힌트
  strip(p0, p1, w, th, color, side = [0, 0, 1]) {
    const a = new THREE.Vector3(...p0), b = new THREE.Vector3(...p1);
    const len = a.distanceTo(b);
    const g = new THREE.BoxGeometry(w, len, th);
    const y = b.clone().sub(a).normalize();
    let z = new THREE.Vector3(...side);
    const x = new THREE.Vector3().crossVectors(y, z);
    if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
    x.normalize();
    z = new THREE.Vector3().crossVectors(x, y).normalize();
    const m = new THREE.Matrix4().makeBasis(x, y, z);
    m.setPosition(a.clone().add(b).multiplyScalar(0.5));
    g.applyMatrix4(m);
    this.list.push(paint(g, color));
    return this;
  }
  geometry() {
    const g = mergeGeometries(this.list, false);
    for (const p of this.list) p.dispose();
    this.list = [];
    g.computeBoundingSphere();
    return g;
  }
  mesh(mat) {
    const m = new THREE.Mesh(this.geometry(), mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}

// 기둥(Y축) 도형을 a → b 방향으로 세움
export function orientY(geo, a, b) {
  const d = b.clone().sub(a);
  const len = d.length();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.multiplyScalar(1 / (len || 1)));
  const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1));
  geo.applyMatrix4(m);
  return geo;
}

// 재질 (꼭짓점 색 사용) 캐시
const MATS = {};
export function vcMat(key, opts = {}) {
  if (!MATS[key]) MATS[key] = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0, ...opts });
  return MATS[key];
}

// 간단한 값 노이즈 (무늬용)
export function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}

export function mix(c1, c2, k) {
  const a = new THREE.Color(c1), b = new THREE.Color(c2);
  return a.lerp(b, Math.max(0, Math.min(1, k))).getHex();
}
