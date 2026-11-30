import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { defineProp } from '../propdefs.js';
import { grimeTex } from '../../engine/canvasTex.js';

// 공용 소품: 의자, 콘, 팔레트, 쓰레기통 등
const M = {};
function m(key, fn) { if (!M[key]) M[key] = fn(); return M[key]; }

export const mats = {
  plasticRed: () => m('pr', () => new THREE.MeshStandardMaterial({ color: 0xd8332a, roughness: 0.45 })),
  plasticBlue: () => m('pb', () => new THREE.MeshStandardMaterial({ color: 0x2b6fd6, roughness: 0.45 })),
  plasticGreen: () => m('pg', () => new THREE.MeshStandardMaterial({ color: 0x2f9b55, roughness: 0.5 })),
  cone: () => m('cone', () => new THREE.MeshStandardMaterial({ color: 0xff6a13, roughness: 0.5 })),
  white: () => m('white', () => new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5 })),
  wood: () => m('wood', () => new THREE.MeshStandardMaterial({ color: 0xc8a06a, roughness: 0.85, map: grimeTex('wood', '#c8a06a', { planks: 5, noise: 18 }) })),
  metal: () => m('metal', () => new THREE.MeshStandardMaterial({ color: 0x9aa3ab, roughness: 0.35, metalness: 0.75 })),
  darkMetal: () => m('dmetal', () => new THREE.MeshStandardMaterial({ color: 0x3b4047, roughness: 0.45, metalness: 0.6 })),
  black: () => m('black', () => new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.6 })),
};

defineProp('cone', {
  shape: 'cyl', size: [0.36, 0.22], mass: 1.2, offsetY: 0, impact: 'plastic', throwMul: 1.1,
  build() {
    const g = new THREE.Group();
    const c = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.68, 20), mats.cone());
    c.position.y = 0.02;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.15, 0.12, 20), mats.white());
    band.position.y = 0.02;
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.05, 0.46), mats.cone());
    base.position.y = -0.335;
    g.add(c, band, base);
    return g;
  },
});

defineProp('chair', {
  shape: 'box', size: [0.25, 0.42, 0.25], mass: 2.5, impact: 'plastic',
  build() {
    const g = new THREE.Group();
    const mat = mats.plasticRed();
    const seat = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.06, 0.5, 2, 0.02), mat);
    seat.position.y = 0.02;
    const back = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.42, 0.05, 2, 0.02), mat);
    back.position.set(0, 0.24, -0.23);
    back.rotation.x = -0.12;
    g.add(seat, back);
    for (const [x, z] of [[-0.21, -0.21], [0.21, -0.21], [-0.21, 0.21], [0.21, 0.21]]) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.42, 8), mat);
      l.position.set(x, -0.2, z);
      g.add(l);
    }
    return g;
  },
});

defineProp('pallet', {
  shape: 'box', size: [0.6, 0.075, 0.5], mass: 9, impact: 'wood',
  build() {
    const g = new THREE.Group();
    const w = mats.wood();
    for (let i = 0; i < 5; i++) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.03, 0.16), w);
      s.position.set(0, 0.06, -0.4 + i * 0.2);
      s.rotation.y = 0;
      g.add(s);
    }
    for (const z of [-0.4, 0, 0.4]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.09, 0.12), w);
      b.position.set(0, -0.015, z);
      g.add(b);
    }
    return g;
  },
});

defineProp('bucket', {
  shape: 'cyl', size: [0.2, 0.2], mass: 1.5, impact: 'plastic',
  build() {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.17, 0.4, 20, 1, true), mats.plasticBlue());
    b.material.side = THREE.DoubleSide;
    const bot = new THREE.Mesh(new THREE.CircleGeometry(0.17, 20).rotateX(-Math.PI / 2), mats.plasticBlue());
    bot.position.y = -0.2;
    g.add(b, bot);
    return g;
  },
});

// 공용: 매달린 등 (빛 + 발광 갓)
export function hangingLamp(group, x, y, z, opts = {}) {
  if (opts.mesh === false) {
    const l = new THREE.PointLight(opts.color || 0xffd9a0, opts.intensity ?? 18, opts.distance ?? 11, 1.6);
    l.position.set(x, y - 0.3, z);
    group.add(l);
    return l;
  }
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.55, 0.35, 20, 1, true), new THREE.MeshStandardMaterial({ color: opts.shade || 0x2c3a2e, roughness: 0.5, metalness: 0.4, side: THREE.DoubleSide }));
  shade.position.set(x, y, z);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: opts.color || 0xffd9a0, emissiveIntensity: 6 }));
  bulb.position.set(x, y - 0.12, z);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 6, 4), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  cord.position.set(x, y + 3.15, z);
  group.add(shade, bulb, cord);
  if (opts.light !== false) {
    const l = new THREE.PointLight(opts.color || 0xffd9a0, opts.intensity ?? 18, opts.distance ?? 11, 1.6);
    l.position.set(x, y - 0.3, z);
    group.add(l);
    return l;
  }
  return null;
}

// 바닥 표시선
export function floorLine(group, x, z, w, d, color = 0xf2c418, rotY = 0) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ color, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.rotation.z = rotY;
  mesh.position.set(x, 0.006, z);
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

export function decal(group, tex, x, y, z, w, h, rot = [-Math.PI / 2, 0, 0], opts = {}) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, transparent: !!opts.transparent, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -3, emissive: opts.emissive || 0, emissiveMap: opts.emissive ? tex : null, emissiveIntensity: opts.ei ?? 1 }));
  mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.position.set(x, y, z);
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}
