import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { yawQuat } from './physics.js';

// 정적 지형: 화면(mesh)과 물리(collider)를 한 번에 만든다. 둘 중 하나만 있어도 됨.
export class Builder {
  constructor(group, sim) {
    this.group = group; // THREE.Group 또는 null
    this.sim = sim; // Sim 또는 null
    this.geoCache = new Map();
  }

  geo(key, fn) {
    if (!this.geoCache.has(key)) this.geoCache.set(key, fn());
    return this.geoCache.get(key);
  }

  // 중심 좌표 + 전체 크기
  box(x, y, z, w, h, d, mat, opts = {}) {
    let mesh = null;
    if (this.group && mat) {
      const g = opts.round
        ? this.geo(`rb${w},${h},${d},${opts.round}`, () => new RoundedBoxGeometry(w, h, d, 3, opts.round))
        : this.geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
      mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z);
      if (opts.rotY) mesh.rotation.y = opts.rotY;
      if (opts.rotX) mesh.rotation.x = opts.rotX;
      if (opts.rotZ) mesh.rotation.z = opts.rotZ;
      mesh.castShadow = opts.cast !== false;
      mesh.receiveShadow = opts.receive !== false;
      this.group.add(mesh);
    }
    if (this.sim && opts.collide !== false) {
      this.sim.addStaticBox(x, y, z, w / 2, h / 2, d / 2, { friction: opts.friction, rot: opts.rotY ? yawQuat(opts.rotY) : undefined, tag: opts.tag });
    }
    return mesh;
  }

  cyl(x, y, z, r, h, mat, opts = {}) {
    let mesh = null;
    if (this.group && mat) {
      const g = this.geo(`c${r},${h},${opts.seg || 24}`, () => new THREE.CylinderGeometry(opts.rTop ?? r, r, h, opts.seg || 24));
      mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z);
      if (opts.rotX) mesh.rotation.x = opts.rotX;
      if (opts.rotZ) mesh.rotation.z = opts.rotZ;
      mesh.castShadow = opts.cast !== false;
      mesh.receiveShadow = opts.receive !== false;
      this.group.add(mesh);
    }
    if (this.sim && opts.collide !== false) this.sim.addStaticCyl(x, y, z, h / 2, r);
    return mesh;
  }

  // 충돌 전용 (보이지 않는 벽)
  wall(x, y, z, w, h, d, opts = {}) {
    if (this.sim) this.sim.addStaticBox(x, y, z, w / 2, h / 2, d / 2, opts);
  }

  add(obj) { if (this.group) this.group.add(obj); return obj; }
}

export function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.8, metalness: opts.metal ?? 0, ...opts.extra, map: opts.map || null, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.ei ?? 1 });
}
