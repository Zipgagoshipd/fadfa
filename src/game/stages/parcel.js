import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { defineProp } from '../propdefs.js';
import { Ent } from '../sim.js';
import { defineNpc } from '../view.js';
import { RAPIER, yawQuat, quatFromAxisAngle } from '../physics.js';
import { GROUPS, G, groups } from '../../config.js';
import { boxTex, grimeTex, signTex, stripeTex, textTex, canvas, toTex } from '../../engine/canvasTex.js';
import { mats, hangingLamp, floorLine, decal } from './common.js';
import { lightPool, batchStatic } from '../batch.js';
import { mulberry32, clamp, formatWon } from '../../util/math.js';

// ───────────────────────── 상자들 ─────────────────────────
// 같은 종류 상자는 재질/모양을 공유 (그리기 비용 줄이기)
const boxMatCache = new Map();
const boxGeoCache = new Map();
function boxMat(kind) {
  if (!boxMatCache.has(kind)) boxMatCache.set(kind, new THREE.MeshStandardMaterial({ map: boxTex(kind), roughness: 0.92 }));
  return boxMatCache.get(kind);
}
function boxMesh(kind, w, h, d) {
  const key = `${w.toFixed(2)},${h.toFixed(2)},${d.toFixed(2)}`;
  if (!boxGeoCache.has(key)) boxGeoCache.set(key, new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.06));
  const mesh = new THREE.Mesh(boxGeoCache.get(key), boxMat(kind));
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
const BOXES = {
  box_s: { kind: 'small', half: [0.26, 0.19, 0.21], mass: 3, value: 800 },
  box_m: { kind: 'normal', half: [0.36, 0.26, 0.29], mass: 6, value: 1200 },
  box_heavy: { kind: 'heavy', half: [0.68, 0.56, 0.46], mass: 75, value: 6000, heavy: 2 },
  box_fragile: { kind: 'fragile', half: [0.31, 0.24, 0.26], mass: 4, value: 3000, fragile: 8.8 },
  box_live: { kind: 'live', half: [0.29, 0.23, 0.23], mass: 4, value: 2500 },
  box_bomb: { kind: 'bomb', half: [0.26, 0.23, 0.23], mass: 5, value: 0 },
};
for (const [key, b] of Object.entries(BOXES)) {
  defineProp(key, {
    shape: 'box', size: b.half, mass: b.mass, value: b.value, heavy: b.heavy || 0, fragile: b.fragile || 0,
    friction: 0.75, restitution: 0.12, impact: b.kind === 'fragile' ? 'glassbox' : 'box', carrySpeed: 0.6,
    build() {
      const g = new THREE.Group();
      const mesh = boxMesh(b.kind, b.half[0] * 2, b.half[1] * 2, b.half[2] * 2);
      g.add(mesh);
      g.userData.mesh = mesh;
      if (b.kind === 'bomb') {
        const led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1a00, emissiveIntensity: 0 }));
        led.position.set(0, b.half[1] + 0.02, 0);
        g.add(led);
        const wire = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.012, 6, 16, Math.PI), new THREE.MeshStandardMaterial({ color: 0xd42020 }));
        wire.position.set(0.08, b.half[1], 0.05);
        g.add(wire);
        g.userData.led = led;
      }
      return g;
    },
    viewUpdate(root, data, dt, time, ctx) {
      if (b.kind === 'bomb') {
        const fuse = data[1] / 255; // 0..1 진행
        const rate = 1.5 + fuse * fuse * 14;
        const on = Math.sin(time * rate * Math.PI * 2) > 0.2;
        root.userData.led.material.emissiveIntensity = on ? 8 : 0;
        const s = 1 + (fuse > 0.75 ? Math.sin(time * 40) * 0.04 * (fuse - 0.75) * 4 : 0);
        root.userData.mesh.scale.setScalar(s);
        if (on && !root.userData.lastOn && ctx.audio && fuse > 0) ctx.audio.sfx('tick', { pos: root.position, vol: 0.25 + fuse * 0.5, rate: 1 + fuse * 0.5 });
        root.userData.lastOn = on;
      } else if (b.kind === 'live') {
        const w = data[1];
        if (w > 0) {
          root.userData.mesh.rotation.z = Math.sin(time * 40) * 0.06;
          root.userData.mesh.position.y = Math.abs(Math.sin(time * 20)) * 0.03;
        } else { root.userData.mesh.rotation.z = 0; root.userData.mesh.position.y = 0; }
      }
    },
  });
}

// ───────────────────────── 트럭 & 지게차 (키네마틱) ─────────────────────────
const TRUCK = { x0: 7.6, x1: 13.7, z0: -2.55, z1: 2.55, bed: 1.0 };

class KinEnt extends Ent {
  constructor(sim, model, pos, yaw, parts, extra = {}) {
    super(sim, 'npc', model);
    this.init = extra.init || {};
    const R = RAPIER;
    this.body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z).setRotation(yawQuat(yaw)));
    this.colliders = [];
    for (const p of parts) {
      const cd = R.ColliderDesc.cuboid(p[3], p[4], p[5]).setTranslation(p[0], p[1], p[2]).setFriction(p[6] ?? 0.9)
        .setCollisionGroups(GROUPS.static).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
      const c = sim.world.createCollider(cd, this.body);
      sim.colEnt.set(c.handle, this);
      this.colliders.push(c);
    }
    this.yaw = yaw;
    this.x = pos.x; this.y = pos.y; this.z = pos.z;
    this.readBody(); this.record();
  }
  moveTo(x, y, z, yaw) {
    this.x = x; this.y = y; this.z = z;
    if (yaw !== undefined) { this.yaw = yaw; this.body.setNextKinematicRotation(yawQuat(yaw)); }
    this.body.setNextKinematicTranslation({ x, y, z });
  }
}

function truckParts() {
  const L = TRUCK.x1 - TRUCK.x0, W = TRUCK.z1 - TRUCK.z0;
  const cx = L / 2;
  return [
    [cx, TRUCK.bed - 0.15, 0, L / 2, 0.15, W / 2, 0.9], // 적재함 바닥
    [cx, TRUCK.bed + 0.35, TRUCK.z0 + 0.05, L / 2, 0.35, 0.05], // 옆 문짝
    [cx, TRUCK.bed + 0.35, TRUCK.z1 - 0.05, L / 2, 0.35, 0.05],
    [L - 0.08, TRUCK.bed + 1.2, 0, 0.08, 1.2, W / 2], // 앞벽
    [cx, 0.4, 0, L / 2, 0.4, W / 2 - 0.2], // 하부 (차체)
  ];
}

defineNpc('truck', {
  build(ctx, ev) {
    const root = new THREE.Group();
    const L = TRUCK.x1 - TRUCK.x0 + 6, W = TRUCK.z1 - TRUCK.z0;
    const inner = TRUCK.x1 - TRUCK.x0;
    const blue = new THREE.MeshStandardMaterial({ color: 0x2357b8, roughness: 0.45, metalness: 0.3 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe8ecef, roughness: 0.4, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.7, metalness: 0.3 });
    const floorMat = new THREE.MeshStandardMaterial({ map: grimeTex('truckfloor', '#8a6a48', { planks: 8, noise: 20, repeat: [1, 2] }), roughness: 0.85 });
    const add = (geo, mat, x, y, z, cast = true) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = true; root.add(m); return m; };
    add(new THREE.BoxGeometry(inner + 6, 0.3, W), floorMat, (inner + 6) / 2, TRUCK.bed - 0.15, 0);
    add(new THREE.BoxGeometry(inner + 6, 0.7, W - 0.4), dark, (inner + 6) / 2, 0.45, 0);
    // 옆 문짝
    for (const z of [TRUCK.z0 + 0.05, TRUCK.z1 - 0.05]) {
      add(new THREE.BoxGeometry(inner + 6, 0.7, 0.1), blue, (inner + 6) / 2, TRUCK.bed + 0.35, z);
      for (let i = 0; i < 8; i++) add(new THREE.BoxGeometry(0.05, 0.7, 0.12), white, 0.4 + i * 1.4, TRUCK.bed + 0.35, z);
    }
    // 윙 (열린 날개)
    for (const s of [-1]) {
      const wing = new THREE.Group();
      wing.position.set((inner + 6) / 2, TRUCK.bed + 2.5, 0);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(inner + 6, 0.06, W / 2 + 0.1), white);
      panel.position.z = s * (W / 4);
      panel.castShadow = true;
      wing.add(panel);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(inner + 6, 0.07, 0.3), blue);
      stripe.position.z = s * (W / 2 - 0.1);
      wing.add(stripe);
      wing.rotation.x = s * 1.05;
      root.add(wing);
    }
    // 위쪽 골조
    add(new THREE.BoxGeometry(inner + 6, 0.12, 0.12), dark, (inner + 6) / 2, TRUCK.bed + 2.5, 0);
    for (const x of [0.06]) {
      for (const z of [TRUCK.z0 + 0.06, TRUCK.z1 - 0.06]) add(new THREE.BoxGeometry(0.12, 2.5, 0.12), dark, x, TRUCK.bed + 1.25, z);
    }
    // 앞벽
    add(new THREE.BoxGeometry(0.16, 2.4, W), white, inner - 0.08, TRUCK.bed + 1.2, 0);
    // 바퀴
    const wheelGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.35, 24).rotateX(Math.PI / 2);
    const tire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
    for (const x of [1.2, 2.4, inner + 3.5]) for (const z of [TRUCK.z0 + 0.3, TRUCK.z1 - 0.3]) add(wheelGeo, tire, x, 0.48, z);
    // 후미등
    const tail = new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff2010, emissiveIntensity: 3 });
    for (const z of [TRUCK.z0 + 0.25, TRUCK.z1 - 0.25]) add(new THREE.BoxGeometry(0.06, 0.18, 0.4), tail, -0.02, 0.62, z, false);
    // 캐빈 (밖에 있지만 떠날 때 보임)
    const cab = new THREE.Group();
    cab.position.set(inner + 6.4, 0, 0);
    const cabBody = new THREE.Mesh(new RoundedBoxGeometry(2.2, 2.4, W, 3, 0.2), white);
    cabBody.position.y = 1.7; cabBody.castShadow = true; cab.add(cabBody);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.9, W - 0.3), new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.1, metalness: 0.8 }));
    glass.position.set(1.1, 2.3, 0); cab.add(glass);
    root.add(cab);
    batchStatic(root);
    ctx.scene.add(root);
    return {
      root,
      apply(s) { root.position.set(s.x, s.y, s.z); root.quaternion.copy(s.q); },
      update() {},
      dispose() { ctx.scene.remove(root); },
    };
  },
});

defineNpc('forklift', {
  build(ctx) {
    const root = new THREE.Group();
    const yellow = new THREE.MeshStandardMaterial({ color: 0xf6b81d, roughness: 0.45, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x25272a, roughness: 0.6, metalness: 0.5 });
    const steel = mats.metal();
    const add = (geo, mat, x, y, z, parent = root) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
    add(new RoundedBoxGeometry(1.2, 0.8, 1.7, 3, 0.12), yellow, 0, 0.75, 0);
    add(new RoundedBoxGeometry(1.15, 0.6, 0.5, 3, 0.15), dark, 0, 1.0, -0.75);
    add(new THREE.BoxGeometry(0.5, 0.5, 0.45), dark, 0, 1.35, -0.2);
    // 안전 가드
    for (const x of [-0.55, 0.55]) for (const z of [-0.5, 0.5]) add(new THREE.CylinderGeometry(0.035, 0.035, 1.3, 8), dark, x, 1.8, z);
    add(new THREE.BoxGeometry(1.2, 0.06, 1.1), dark, 0, 2.45, 0);
    // 마스트 + 포크
    for (const x of [-0.4, 0.4]) add(new THREE.BoxGeometry(0.1, 2.4, 0.12), steel, x, 1.3, 0.95);
    const fork = new THREE.Group(); fork.position.set(0, 0.25, 1.0); root.add(fork);
    add(new THREE.BoxGeometry(0.95, 0.5, 0.06), dark, 0, 0.25, 0, fork);
    for (const x of [-0.3, 0.3]) add(new THREE.BoxGeometry(0.12, 0.05, 1.1), steel, x, 0, 0.55, fork);
    const wheel = new THREE.CylinderGeometry(0.28, 0.28, 0.24, 18).rotateZ(Math.PI / 2);
    const tire = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
    const wheels = [];
    for (const x of [-0.62, 0.62]) for (const z of [-0.55, 0.6]) wheels.push(add(wheel, tire, x, 0.28, z));
    // 경광등
    const beaconMat = new THREE.MeshStandardMaterial({ color: 0x552200, emissive: 0xff7a00, emissiveIntensity: 4, transparent: true, opacity: 0.9 });
    const beacon = add(new THREE.CylinderGeometry(0.09, 0.11, 0.16, 12), beaconMat, 0, 2.56, -0.3);

    // 무인 표지
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.3), new THREE.MeshStandardMaterial({ map: signTex('무인운행', { w: 384, h: 128, bg: '#111', fg: '#ffd21f', border: false }), roughness: 0.6 }));
    tag.position.set(0, 0.9, -1.01); tag.rotation.y = Math.PI; root.add(tag);
    wheels.forEach((w) => { w.userData.dynamic = true; });
    beacon.userData.dynamic = true;
    batchStatic(root);
    ctx.scene.add(root);
    let lastBeep = 0;
    const last = new THREE.Vector3();
    return {
      root,
      apply(s) { root.position.set(s.x, s.y, s.z); root.quaternion.copy(s.q); },
      update(dt, cam, time) {
        const v = root.position.distanceTo(last) / Math.max(dt, 1e-4);
        last.copy(root.position);
        for (const w of wheels) w.rotation.x += v * dt / 0.28;
        beacon.rotation.y += dt * 8;
        beaconMat.emissiveIntensity = 3 + Math.sin(time * 12) * 2.5;
        if (v > 0.3 && time - lastBeep > 0.55 && ctx.audio) { lastBeep = time; ctx.audio.sfx('beep', { pos: root.position, vol: 0.35 }); }
      },
      dispose() { ctx.scene.remove(root); },
    };
  },
});

// ───────────────────────── 정적 배치 ─────────────────────────
const ARENA = { minX: -13.6, maxX: 13.6, minZ: -8, maxZ: 8.2 };
const BELT = { x0: -14.5, x1: 2.4, z: -5.4, w: 1.5, h: 0.92, speed: 1.75 };
const DUMP = { x: -11.0, z: 5.6, w: 2.6, d: 1.9, h: 1.25 };

function buildStatic(b, ctx) {
  const g = b.group;
  const refs = {};
  // 바닥
  if (g) {
    const floorTex = grimeTex('concrete', '#8d8f8c', { blots: 120, noise: 16, cracks: 30, tiles: 4, tileColor: 'rgba(0,0,0,0.16)', repeat: [7, 4] });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.maxX - ARENA.minX + 1, ARENA.maxZ - ARENA.minZ + 1), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.82, metalness: 0.0 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set((ARENA.maxX + ARENA.minX) / 2, 0, (ARENA.maxZ + ARENA.minZ) / 2);
    floor.receiveShadow = true;
    g.add(floor);
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(120, 90), new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 1 }));
    outside.rotation.x = -Math.PI / 2;
    outside.position.y = -0.02;
    outside.receiveShadow = true;
    g.add(outside);
  }
  b.box(0, -0.5, 0, 80, 1, 60, null);
  // 벽 (충돌 + 시각)
  const wallTex = g ? grimeTex('corrugated', '#9fb0bd', { blots: 50, noise: 10, repeat: [10, 1] }) : null;
  const wallMat = g ? new THREE.MeshStandardMaterial({ map: wallTex, color: 0xb8c6cf, roughness: 0.55, metalness: 0.35 }) : null;
  if (g) {
    // 골판 벽 질감 (세로 줄)
    const [c, cx] = canvas(256, 64);
    cx.fillStyle = '#c7d2d9'; cx.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 16; i++) { cx.fillStyle = 'rgba(0,0,0,0.18)'; cx.fillRect(i * 16, 0, 5, 64); cx.fillStyle = 'rgba(255,255,255,0.25)'; cx.fillRect(i * 16 + 6, 0, 2, 64); }
    const rib = toTex(c, { repeat: [12, 1] });
    wallMat.map = rib;
  }
  b.box(0, 4, ARENA.minZ - 0.25, 30, 8, 0.5, wallMat); // 북쪽 벽
  // 서쪽 벽: 컨베이어 구멍(z -6.3 ~ -4.5) 남김. 보는 시야를 막지 않게 낮게.
  b.box(ARENA.minX - 0.25, 1.6, -2.2, 0.5, 3.2, 4.4, wallMat);
  b.box(ARENA.minX - 0.25, 1.6, 5.6, 0.5, 3.2, 5.2, wallMat);
  b.box(ARENA.minX - 0.25, 1.6, -7.2, 0.5, 3.2, 1.6, wallMat);
  b.box(ARENA.minX - 0.25, 2.9, 1.5, 0.5, 0.6, 3.0, wallMat, { collide: false });
  // 지게차 출입구: 사람만 막음
  if (b.sim) b.sim.addStaticBox(ARENA.minX - 0.2, 2, 1.5, 0.2, 2, 1.5, { groups: groups(G.STATIC, G.PLAYER) });
  b.box(ARENA.minX - 0.25, 2.6, BELT.z, 0.5, 1.2, 2.0, wallMat, { collide: false });
  b.wall(ARENA.minX - 0.25, 4, 0, 0.5, 8, 17);
  // 컨베이어 구멍: 상자는 통과, 사람은 막힘
  if (b.sim) b.sim.addStaticBox(ARENA.minX + 0.2, 2, BELT.z, 0.2, 2, 1.0, { groups: groups(G.STATIC, G.PLAYER) });
  // 동쪽 벽 (도크 구멍)
  b.box(ARENA.maxX + 0.25, 1.6, -5.6, 0.5, 3.2, 4.8, wallMat);
  b.box(ARENA.maxX + 0.25, 1.6, 5.6, 0.5, 3.2, 5.2, wallMat);
  b.wall(ARENA.maxX + 0.25, 4, -5.6, 0.5, 8, 4.8);
  b.wall(ARENA.maxX + 0.25, 4, 5.6, 0.5, 8, 5.2);
  // 보이지 않는 남쪽 벽 + 천장
  b.wall(0, 3, ARENA.maxZ + 0.4, 34, 8, 0.8);
  b.wall(0, 9, 0, 40, 1, 30);
  // 도크 뒤 막기 (트럭 떠난 뒤)
  b.wall(ARENA.maxX + 3, 2, 0, 1, 4, 7);
  if (g) {
    // 창문 띠 (밤)
    const winMat = new THREE.MeshStandardMaterial({ color: 0x0b1630, emissive: 0x1a3a7a, emissiveIntensity: 0.7, roughness: 0.1, metalness: 0.6 });
    for (let i = 0; i < 7; i++) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.1), winMat);
      w.position.set(-11 + i * 3.7, 6.6, ARENA.minZ + 0.01);
      g.add(w);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.3, 0.08, 0.1), mats.darkMetal());
      frame.position.set(w.position.x, 6.6, ARENA.minZ + 0.05);
      g.add(frame);
    }
    // 바닥 몰딩 / 굽도리
    const kick = new THREE.Mesh(new THREE.BoxGeometry(28, 0.5, 0.12), new THREE.MeshStandardMaterial({ map: stripeTex('hz', '#f2c418', '#1a1a1a', 10), roughness: 0.6 }));
    kick.position.set(0, 0.25, ARENA.minZ + 0.06);
    g.add(kick);
  }
  // 랙 (북쪽 벽 앞, 컨베이어 뒤)
  const rackMat = g ? new THREE.MeshStandardMaterial({ color: 0xe0661f, roughness: 0.5, metalness: 0.4 }) : null;
  const rackPost = g ? new THREE.MeshStandardMaterial({ color: 0x2c5ca8, roughness: 0.5, metalness: 0.4 }) : null;
  const r = mulberry32(42);
  for (let rx = -12; rx <= 10; rx += 3.6) {
    for (const lv of [0.1, 1.9, 3.7, 5.5]) b.box(rx + 1.8, lv, -7.35, 3.5, 0.12, 1.1, rackMat, { collide: false });
    for (const px of [rx, rx + 3.6]) b.box(px, 3, -7.35, 0.12, 6, 1.1, rackPost, { collide: false });
    if (g) {
      for (const lv of [1.96, 3.76, 5.56]) {
        let x = rx + 0.4;
        while (x < rx + 3.2) {
          const w = Math.round((0.5 + r() * 0.7) * 10) / 10, h = Math.round((0.35 + r() * 0.9) * 10) / 10;
          if (x + w > rx + 3.4) break;
          const m = boxMesh(r() < 0.8 ? 'normal' : 'heavy', w, Math.min(h, 1.5), 0.9);
          m.position.set(x + w / 2, lv + Math.min(h, 1.5) / 2 + 0.06, -7.4);
          m.rotation.y = (r() - 0.5) * 0.1;
          m.castShadow = false;
          g.add(m);
          x += w + 0.06;
        }
      }
    }
  }
  b.wall(0, 3, -7.35, 28, 6, 1.1);

  // 기둥 (게임 내 장애물)
  const pillarMat = g ? new THREE.MeshStandardMaterial({ color: 0x5b6672, roughness: 0.5, metalness: 0.5 }) : null;
  const pillarStripe = g ? new THREE.MeshStandardMaterial({ map: stripeTex('pill', '#f2c418', '#151515', 6), roughness: 0.6 }) : null;
  for (const [px, pz] of [[-6.5, 4.2], [1.5, 5.0], [-11.5, -2.2]]) {
    b.cyl(px, 0.5, pz, 0.22, 1.0, pillarStripe);
    b.cyl(px, 1.02, pz, 0.24, 0.06, pillarMat, { collide: false });
  }

  // 컨베이어
  const beltLen = BELT.x1 - BELT.x0;
  const beltCx = (BELT.x0 + BELT.x1) / 2;
  b.box(beltCx, BELT.h / 2, BELT.z, beltLen, BELT.h, BELT.w, null, { friction: 0.9 });
  b.wall(beltCx, BELT.h + 0.2, BELT.z - BELT.w / 2 - 0.06, beltLen, 0.4, 0.12);
  b.wall(beltCx, BELT.h + 0.2, BELT.z + BELT.w / 2 + 0.06, beltLen, 0.4, 0.12);
  if (g) {
    const frameMat = mats.darkMetal();
    const guard = new THREE.MeshStandardMaterial({ color: 0xf2c418, roughness: 0.5, metalness: 0.3 });
    for (const s of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(beltLen, 0.4, 0.1), guard);
      rail.position.set(beltCx, BELT.h + 0.16, BELT.z + s * (BELT.w / 2 + 0.06));
      rail.castShadow = true; rail.receiveShadow = true;
      g.add(rail);
      const side = new THREE.Mesh(new THREE.BoxGeometry(beltLen, 0.3, 0.08), frameMat);
      side.position.set(beltCx, BELT.h - 0.2, BELT.z + s * (BELT.w / 2));
      g.add(side);
    }
    for (let x = BELT.x0 + 0.5; x < BELT.x1; x += 2.2) {
      for (const s of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, BELT.h - 0.1, 0.1), frameMat);
        leg.position.set(x, (BELT.h - 0.1) / 2, BELT.z + s * (BELT.w / 2 - 0.1));
        leg.castShadow = true;
        g.add(leg);
      }
    }
    // 벨트 표면 (텍스처 스크롤)
    const [bc, bx] = canvas(128, 64);
    bx.fillStyle = '#26282b'; bx.fillRect(0, 0, 128, 64);
    for (let i = 0; i < 8; i++) { bx.fillStyle = '#34373b'; bx.fillRect(i * 16, 0, 8, 64); }
    const beltTex = toTex(bc, { repeat: [beltLen / 1.2, 1] });
    const belt = new THREE.Mesh(new THREE.PlaneGeometry(beltLen, BELT.w - 0.05), new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.75 }));
    belt.rotation.x = -Math.PI / 2;
    belt.position.set(beltCx, BELT.h + 0.005, BELT.z);
    belt.receiveShadow = true;
    g.add(belt);
    refs.beltTex = beltTex;
    // 끝 롤러
    const roller = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, BELT.w, 16).rotateX(Math.PI / 2), mats.metal());
    roller.position.set(BELT.x1, BELT.h - 0.08, BELT.z);
    g.add(roller);
    // 비닐 커튼
    const curtainMat = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false });
    refs.curtain = [];
    for (let i = 0; i < 7; i++) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 1.5), curtainMat);
      strip.position.set(ARENA.minX + 0.05, BELT.h + 0.8, BELT.z - 0.72 + i * 0.24);
      strip.rotation.y = Math.PI / 2;
      strip.userData.dynamic = true;
      g.add(strip);
      refs.curtain.push(strip);
    }
    // 경광등
    const bm = new THREE.MeshStandardMaterial({ color: 0x441100, emissive: 0xff6a00, emissiveIntensity: 0 });
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.22, 14), bm);
    beacon.position.set(BELT.x1 - 0.3, BELT.h + 0.6, BELT.z - BELT.w / 2 - 0.1);
    g.add(beacon);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.5, 8), frameMat);
    pole.position.set(BELT.x1 - 0.3, BELT.h + 0.3, BELT.z - BELT.w / 2 - 0.1);
    g.add(pole);
    refs.beacon = beacon;
    beacon.userData.dynamic = true;
  }

  // 도크 램프 (트럭으로 올라가는 경사판)
  const rampLen = Math.hypot(2.4, TRUCK.bed);
  const rampAng = Math.atan2(TRUCK.bed, 2.4);
  if (b.sim) {
    const q = quatFromAxisAngle(0, 0, 1, rampAng);
    b.sim.addStaticBox(TRUCK.x0 - 1.2, TRUCK.bed / 2 - 0.06, 0, rampLen / 2, 0.06, 2.0, { rot: q, friction: 1 });
  }
  if (g) {
    const rampMat = new THREE.MeshStandardMaterial({ map: grimeTex('diamond', '#7f878e', { blots: 40, noise: 30, tiles: 16, tileColor: 'rgba(255,255,255,0.12)', tileLine: 3 }), roughness: 0.4, metalness: 0.8 });
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(rampLen, 0.12, 4.0), rampMat);
    ramp.position.set(TRUCK.x0 - 1.2, TRUCK.bed / 2 - 0.06, 0);
    ramp.rotation.z = rampAng;
    ramp.receiveShadow = true; ramp.castShadow = true;
    g.add(ramp);
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 4.0), new THREE.MeshStandardMaterial({ map: stripeTex('ramp', '#f2c418', '#151515', 8), roughness: 0.6 }));
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.set(TRUCK.x0 - 2.55, 0.01, 0);
    g.add(stripe);
    // 도크 문 테두리
    const doorFrame = new THREE.MeshStandardMaterial({ color: 0xf2c418, roughness: 0.5 });
    for (const z of [-3.15, 3.15]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.6, 0.3), doorFrame); p.position.set(ARENA.maxX + 0.1, 1.8, z); g.add(p); }
    const shutter = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, 6.0), mats.darkMetal());
    shutter.position.set(ARENA.maxX + 0.1, 3.4, 0); g.add(shutter);
  }

  // 폐기함
  const dumpMat = g ? new THREE.MeshStandardMaterial({ color: 0x1f5fae, roughness: 0.5, metalness: 0.3 }) : null;
  b.box(DUMP.x, 0.08, DUMP.z, DUMP.w, 0.16, DUMP.d, dumpMat);
  b.box(DUMP.x, DUMP.h / 2, DUMP.z - DUMP.d / 2, DUMP.w, DUMP.h, 0.1, dumpMat);
  b.box(DUMP.x, DUMP.h / 2, DUMP.z + DUMP.d / 2, DUMP.w, DUMP.h, 0.1, dumpMat);
  b.box(DUMP.x - DUMP.w / 2, DUMP.h / 2, DUMP.z, 0.1, DUMP.h, DUMP.d, dumpMat);
  b.box(DUMP.x + DUMP.w / 2, DUMP.h / 2, DUMP.z, 0.1, DUMP.h, DUMP.d, dumpMat);
  if (g) {
    const lid = new THREE.Mesh(new THREE.BoxGeometry(DUMP.w + 0.1, 0.08, DUMP.d), new THREE.MeshStandardMaterial({ color: 0x17467f, roughness: 0.5 }));
    lid.geometry.translate(0, 0, -DUMP.d / 2);
    lid.position.set(DUMP.x, DUMP.h, DUMP.z - DUMP.d / 2 + DUMP.d);
    lid.position.z = DUMP.z - DUMP.d / 2;
    lid.rotation.x = -2.1;
    lid.castShadow = true;
    lid.userData.dynamic = true;
    g.add(lid);
    refs.lid = lid;
    decal(g, signTex('폐기', { w: 256, h: 128, bg: '#f4f4f0', fg: '#1f5fae' }), DUMP.x, DUMP.h * 0.55, DUMP.z + DUMP.d / 2 + 0.06, 1.1, 0.55, [0, 0, 0]);
  }

  // 바닥 표시
  if (g) {
    floorLine(g, -2, -3.75, 22, 0.12);
    floorLine(g, -2, 0.0, 22, 0.08, 0xffffff);
    floorLine(g, -2, 3.0, 22, 0.08, 0xffffff);
    decal(g, signTex('지게차 통행로', { w: 768, h: 160, bg: 'rgba(0,0,0,0)', fg: '#f2c418', border: false, grime: false }), -9.5, 0.012, 1.5, 4.6, 0.95, [-Math.PI / 2, 0, 0], { transparent: true });
    decal(g, stripeTex('dock', '#f2c418', '#151515', 10), 4.6, 0.011, 0, 1.1, 5.6, [-Math.PI / 2, 0, 0]);
    // 벽 표지판
    decal(g, signTex('안전제일', { w: 512, h: 192, bg: '#1f8a3a', fg: '#ffffff', border: false }), -5, 4.4, ARENA.minZ + 0.04, 2.6, 0.95, [0, 0, 0]);
    decal(g, signTex('적재 시\n무리하지 마세요', { w: 512, h: 256, bg: '#ffd21f' }), 4.4, 4.6, ARENA.minZ + 0.04, 2.0, 1.0, [0, 0, 0]);
    decal(g, signTex('하차장 B-2', { w: 512, h: 160, bg: '#1a1a1a', fg: '#ffffff', border: false }), 9.8, 4.8, ARENA.minZ + 0.04, 2.8, 0.85, [0, 0, 0]);
    // 화이트보드
    const [wc, wx] = canvas(512, 320);
    wx.fillStyle = '#f7f7f2'; wx.fillRect(0, 0, 512, 320);
    wx.strokeStyle = '#999'; wx.lineWidth = 12; wx.strokeRect(0, 0, 512, 320);
    wx.fillStyle = '#1c3faa'; wx.font = '54px "Gaegu"'; wx.textAlign = 'left';
    wx.fillText('오늘 물량', 30, 70);
    wx.fillStyle = '#d42020'; wx.fillText('많음', 300, 72);
    wx.fillStyle = '#222'; wx.font = '38px "Gaegu"';
    wx.fillText('- 취급주의 던지지 말 것', 30, 140);
    wx.fillText('- 수상한 상자는 폐기함', 30, 195);
    wx.fillText('- 지게차 비켜', 30, 250);
    wx.fillStyle = '#d42020'; wx.font = '30px "Gaegu"'; wx.fillText('* 퇴근은 06시', 300, 300);
    decal(g, toTex(wc), -9.2, 2.4, ARENA.minZ + 0.06, 2.4, 1.5, [0, 0, 0]);
    // 벽시계
    const clockFace = new THREE.Mesh(new THREE.CircleGeometry(0.55, 40), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }));
    clockFace.position.set(0.5, 5.2, ARENA.minZ + 0.06);
    g.add(clockFace);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.05, 8, 40), mats.black());
    rim.position.copy(clockFace.position);
    g.add(rim);
    const handMat = mats.black();
    const hh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.02), handMat); hh.geometry.translate(0, 0.15, 0);
    const mh = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.45, 0.02), handMat); mh.geometry.translate(0, 0.22, 0);
    hh.position.copy(clockFace.position).add(new THREE.Vector3(0, 0, 0.02));
    mh.position.copy(clockFace.position).add(new THREE.Vector3(0, 0, 0.03));
    hh.userData.dynamic = true; mh.userData.dynamic = true;
    g.add(hh, mh);
    refs.clock = { hh, mh };
    for (let i = 0; i < 12; i++) {
      const tick = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.01), handMat);
      const a = (i / 12) * Math.PI * 2;
      tick.position.set(clockFace.position.x + Math.sin(a) * 0.46, clockFace.position.y + Math.cos(a) * 0.46, clockFace.position.z + 0.01);
      tick.rotation.z = -a;
      g.add(tick);
    }
    // 정수기
    const wd = new THREE.Group();
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.5, 1.1, 0.45, 2, 0.05), mats.white());
    body.position.y = 0.55; wd.add(body);
    const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.45, 16), new THREE.MeshStandardMaterial({ color: 0x8fd0ff, transparent: true, opacity: 0.55, roughness: 0.05 }));
    bottle.position.y = 1.35; wd.add(bottle);
    wd.position.set(-1.8, 0, ARENA.minZ + 0.6);
    g.add(wd);
  }
  b.wall(-1.8, 0.7, ARENA.minZ + 0.6, 0.5, 1.4, 0.45);

  // 조명
  if (g) {
    const hemi = new THREE.HemisphereLight(0xb4c2de, 0x4a4238, 0.9);
    g.add(hemi);
    const sun = new THREE.DirectionalLight(0xdfe8ff, 1.6);
    sun.position.set(-6, 18, 9);
    sun.target.position.set(0, 0, 0);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -17; sc.right = 17; sc.top = 13; sc.bottom = -13; sc.near = 1; sc.far = 50;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    g.add(sun, sun.target);
    // 천장등 대신 바닥 빛 웅덩이 (조명 계산 비용 없음)
    for (const [x, z] of [[-9, -2.5], [-3, -2.5], [3, -2.5], [-9, 3.5], [-3, 3.5], [3, 3.5], [9, 3.5]]) lightPool(g, x, z, 4.2, 0xffcf8a, 0.32);
    lightPool(g, 10.5, 0, 3.6, 0xfff0d0, 0.28, TRUCK.bed + 0.01);
    hemi.intensity = 1.15;
  }
  return refs;
}

// ───────────────────────── 로직 (호스트) ─────────────────────────
const DROP_PENALTY = 2000;
const BREAK_PENALTY = 5000;
const BOMB_TRUCK_PENALTY = 15000;

class ParcelLogic {
  constructor(sim, opts) {
    this.sim = sim;
    this.n = opts.players;
    this.rand = mulberry32(opts.seed || 1);
    this.quota = [0, 12, 18, 23, 27, 31][this.n] || 20;
    this.timeMax = 150;
    this.time = this.timeMax;
    this.money = 0;
    this.loaded = 0;
    this.loadedValue = 0;
    this.truckBombs = 0;
    this.broken = 0;
    this.lost = 0;
    this.bombsDefused = 0;
    this.spawnT = 1.0;
    this.heavyT = 22;
    this.bombT = 38;
    this.rushT = 70;
    this.rush = 0;
    this.playing = false;
    this.ledger = [];
    this.flags = { shipped: [] };
    // 트럭
    this.truck = sim.add(new KinEnt(sim, 'truck', { x: TRUCK.x0, y: 0, z: 0 }, 0, truckParts()));
    this.truckX = TRUCK.x0;
    // 지게차
    this.fork = sim.add(new KinEnt(sim, 'forklift', { x: -16, y: 0, z: 1.5 }, Math.PI / 2, [[0, 0.75, 0.15, 0.62, 0.75, 1.0]]));
    this.forkState = 'wait'; this.forkT = 12; this.forkX = -16; this.forkDir = 1;
    // 기본 소품
    const props = [['pallet', -4, 6.2], ['pallet', -2.6, 6.4], ['cone', -1.2, 2.2], ['cone', 5.2, 3.2], ['cone', -12.4, 1.2], ['chair', -0.8, -6.6], ['bucket', 6.2, -6.3]];
    for (const [m, x, z] of props) sim.spawnProp(m, { x, y: 0.5, z }, { yaw: this.rand() * 6 });
    for (let i = 0; i < 3; i++) this.spawnBox('box_m', { x: -6 + i * 2.2, y: 0.5, z: -2 + this.rand() });
  }

  spawnPoints(n) {
    const pts = [];
    for (let i = 0; i < n; i++) pts.push({ x: -4 + i * 1.6, y: 0, z: 1.2 + (i % 2) * 0.8, yaw: Math.PI });
    return pts;
  }
  respawnPoint() { return { x: -2 + this.rand() * 3, y: 0, z: 2 }; }

  spawnBox(model, pos) {
    const e = this.sim.spawnProp(model, pos, { yaw: (this.rand() - 0.5) * 0.4 });
    e.parcel = { loaded: false, settle: 0, inDump: false, fuse: model === 'box_bomb' ? 16 + this.rand() * 4 : 0, fuseMax: 0, hopT: 2 + this.rand() * 3 };
    if (model === 'box_bomb') e.parcel.fuseMax = e.parcel.fuse;
    return e;
  }

  start() { this.playing = true; }

  pickModel() {
    const r = this.rand();
    const t = 1 - this.time / this.timeMax;
    if (r < 0.14) return 'box_fragile';
    if (r < 0.24) return 'box_live';
    if (r < 0.52) return 'box_s';
    return 'box_m';
  }

  preStep(dt) {
    const sim = this.sim;
    // 컨베이어 이동
    for (const e of sim.entities.values()) {
      if (!e.body || e.heldBy || e.kind === 'npc' && !e.body.isDynamic()) continue;
      const t = e.body.translation();
      if (t.x < BELT.x0 || t.x > BELT.x1 || Math.abs(t.z - BELT.z) > BELT.w / 2 + 0.1) continue;
      if (e.kind === 'player') {
        const feet = t.y - 0.835;
        if (e.state === 'carried') continue;
        if (feet > BELT.h - 0.1 && feet < BELT.h + 0.25) e.body.setTranslation({ x: t.x + BELT.speed * (1 + this.rush * 0.6) * dt, y: t.y, z: t.z }, true);
        continue;
      }
      const hh = e.hh || 0.3;
      const bottom = t.y - hh;
      if (bottom > BELT.h - 0.15 && bottom < BELT.h + 0.35) {
        const v = e.body.linvel();
        const target = BELT.speed * (1 + this.rush * 0.6);
        e.body.setLinvel({ x: v.x + (target - v.x) * Math.min(1, 10 * dt), y: v.y, z: v.z + (0 - v.z) * Math.min(1, 4 * dt) }, true);
      }
    }
    if (!this.playing) return;
    // 상자 공급
    this.spawnT -= dt;
    const interval = clamp(2.3 - (1 - this.time / this.timeMax) * 0.9 - this.rush * 0.8, 0.75, 2.4) * (this.n <= 1 ? 1.35 : this.n === 2 ? 1.12 : 1);
    if (this.spawnT <= 0) {
      this.spawnT = interval * (0.8 + this.rand() * 0.4);
      this.spawnBox(this.pickModel(), { x: BELT.x0 + 1.0, y: BELT.h + 0.6, z: BELT.z + (this.rand() - 0.5) * 0.3 });
    }
    this.heavyT -= dt;
    if (this.heavyT <= 0) {
      this.heavyT = 26 + this.rand() * 10;
      this.spawnBox('box_heavy', { x: BELT.x0 + 1.2, y: BELT.h + 0.8, z: BELT.z });
    }
    this.bombT -= dt;
    if (this.bombT <= 0) {
      this.bombT = 28 + this.rand() * 14;
      this.spawnBox('box_bomb', { x: BELT.x0 + 1.0, y: BELT.h + 0.6, z: BELT.z });
    }
    // 물량 폭탄
    this.rushT -= dt;
    if (this.rushT <= 0 && this.rush === 0) {
      this.rush = 1; this.rushEnd = 14;
      sim.emit({ t: 'parcel', a: 'rush', on: 1 });
    }
    if (this.rush) {
      this.rushEnd -= dt;
      if (this.rushEnd <= 0) { this.rush = 0; this.rushT = 45; sim.emit({ t: 'parcel', a: 'rush', on: 0 }); }
    }
    // 지게차
    this.stepForklift(dt);
  }

  stepForklift(dt) {
    if (this.forkState === 'wait') {
      this.forkT -= dt;
      if (this.forkT <= 0) {
        this.forkState = 'drive';
        this.sim.emit({ t: 'sfx', n: 'horn_small', p: [this.forkDir > 0 ? -12 : 6, 1, 1.5] });
      }
      return;
    }
    const sp = 4.6;
    this.forkX += this.forkDir * sp * dt;
    const end = this.forkDir > 0 ? 6.0 : -16;
    if ((this.forkDir > 0 && this.forkX >= end) || (this.forkDir < 0 && this.forkX <= end)) {
      this.forkX = end;
      this.forkDir *= -1;
      this.forkState = 'wait';
      this.forkT = this.forkDir < 0 ? 1.6 : 9 + this.rand() * 6;
    }
    this.fork.moveTo(this.forkX, 0, 1.5, this.forkDir > 0 ? Math.PI / 2 : -Math.PI / 2);
  }

  inTruck(t) {
    return t.x > TRUCK.x0 + 0.05 && t.x < TRUCK.x1 - 0.1 && t.z > TRUCK.z0 + 0.05 && t.z < TRUCK.z1 - 0.05 && t.y > TRUCK.bed - 0.1 && t.y < TRUCK.bed + 3.2;
  }
  inDump(t) {
    return Math.abs(t.x - DUMP.x) < DUMP.w / 2 && Math.abs(t.z - DUMP.z) < DUMP.d / 2 && t.y < DUMP.h + 0.4;
  }

  pop(t, txt, cls) { this.sim.emit({ t: 'pop', p: [t.x, t.y + 0.6, t.z], txt, c: cls }); }

  postStep(dt) {
    const sim = this.sim;
    for (const e of [...sim.entities.values()]) {
      if (!e.parcel || !e.alive) continue;
      const pc = e.parcel;
      const t = e.body.translation();
      const v = e.body.linvel();
      const sp = Math.hypot(v.x, v.y, v.z);
      // 폭탄 타이머
      if (e.model === 'box_bomb' && this.playing) {
        pc.fuse -= dt;
        e.state = Math.round(clamp(1 - pc.fuse / pc.fuseMax, 0, 1) * 255);
        if (pc.fuse <= 0) { this.detonate(e); continue; }
      }
      // 살아있는 상자
      if (e.model === 'box_live') {
        pc.hopT -= dt;
        e.state = pc.hopT < 0.6 ? 1 : 0;
        if (pc.hopT <= 0 && !e.heldBy) {
          pc.hopT = 2.5 + this.rand() * 3.5;
          const a = this.rand() * Math.PI * 2;
          e.body.applyImpulse({ x: Math.cos(a) * 9, y: 18, z: Math.sin(a) * 9 }, true);
          e.body.applyTorqueImpulse({ x: (this.rand() - 0.5) * 2, y: (this.rand() - 0.5) * 2, z: (this.rand() - 0.5) * 2 }, true);
          sim.emit({ t: 'sfx', n: 'cluck', p: [t.x, t.y, t.z] });
        }
      }
      if (e.heldBy) { pc.settle = 0; continue; }
      const inside = this.inTruck(t);
      if (inside && !pc.loaded) {
        if (sp < 1.2) pc.settle += dt; else pc.settle = 0;
        if (pc.settle > 0.35 && this.playing) {
          if (e.model === 'box_bomb') { pc.loaded = true; continue; }
          pc.loaded = true;
          this.loaded++; this.money += e.value; this.loadedValue += e.value;
          this.pop(t, '+' + formatWon(e.value), 'good');
          sim.emit({ t: 'sfx', n: 'ding', p: [t.x, t.y, t.z], v: this.loaded % 5 === 0 ? 1 : 0.7, r: 1 + Math.min(0.5, this.loaded * 0.015) });
          const who = e.thrownBy;
          if (who && who.stats) who.stats.delivered++;
          if (e.model === 'box_heavy') for (const c of e.lastCarriers || []) c.stats.delivered++;
        }
      } else if (!inside && pc.loaded && this.playing) {
        pc.loaded = false;
        if (e.model !== 'box_bomb') {
          this.loaded--; this.money -= e.value; this.loadedValue -= e.value;
          this.pop(t, '-' + formatWon(e.value), 'bad');
          sim.emit({ t: 'sfx', n: 'buzz', p: [t.x, t.y, t.z], v: 0.5 });
        }
      }
      if (e.carriers && e.carriers.length) e.lastCarriers = [...e.carriers];
      // 폐기함
      if (this.inDump(t) && !pc.inDump && sp < 3 && this.playing) {
        pc.inDump = true;
        if (e.model === 'box_bomb') {
          pc.fuse = Math.min(pc.fuse, 0.9);
          this.bombsDefused++;
          this.money += 3000;
          this.pop(t, '+3,000', 'good');
          sim.emit({ t: 'sfx', n: 'ding', p: [t.x, t.y, t.z] });
          sim.emit({ t: 'parcel', a: 'lid' });
        } else {
          this.lost++;
          this.money -= DROP_PENALTY;
          this.pop(t, '-' + formatWon(DROP_PENALTY), 'bad');
          sim.emit({ t: 'sfx', n: 'buzz', p: [t.x, t.y, t.z] });
          sim.despawn(e, 'poof');
        }
      }
    }
    // 트럭 위에 사람이 있으면 기록 (떠날 때 쓰임)
  }

  detonate(e) {
    const t = e.body.translation();
    const inDump = this.inDump(t);
    const inTruck = this.inTruck(t);
    this.sim.despawn(e, 'none');
    if (inDump) {
      this.sim.emit({ t: 'fx', n: 'boom_small', p: [t.x, t.y + 0.4, t.z] });
      this.sim.emit({ t: 'sfx', n: 'boom_muffled', p: [t.x, t.y, t.z] });
      this.sim.emit({ t: 'parcel', a: 'lidpop' });
      this.sim.emit({ t: 'shake', a: 0.3 });
      return;
    }
    this.sim.explode(t, 4.2, 15, {
      onHit: (other, k) => {
        // 폭탄 바람에 깨진 건 박살만 나고 감점은 없음
        if (other.model === 'box_fragile' && other.alive && k > 0.3) this.breakBox(other, true, true);
      },
    });
    if (inTruck) {
      this.truckBombs++;
      this.money -= BOMB_TRUCK_PENALTY;
      this.pop(t, '-' + formatWon(BOMB_TRUCK_PENALTY), 'bad big');
    }
  }

  breakBox(e, silentStats, noPenalty) {
    if (!e.alive) return;
    const t = e.body.translation();
    if (e.parcel && e.parcel.loaded) { this.loaded--; this.money -= e.value; this.loadedValue -= e.value; e.parcel.loaded = false; }
    if (!noPenalty) {
      this.broken++;
      this.money -= BREAK_PENALTY;
      this.pop(t, '-' + formatWon(BREAK_PENALTY), 'bad');
    }
    if (!silentStats && e.thrownBy && e.thrownBy.stats) e.thrownBy.stats.broke++;
    this.sim.emit({ t: 'fx', n: 'shatter', p: [t.x, t.y, t.z] });
    this.sim.emit({ t: 'sfx', n: 'shatter', p: [t.x, t.y, t.z] });
    this.sim.despawn(e, 'box');
  }

  // 취급주의는 플레이어가 던진 그 상자가 세게 부딪혔을 때만 깨짐
  // (트럭에 잘 내려둔 걸 다른 상자가 치거나, 폭탄 바람에 날아간 건 안 깨짐)
  onBreak(e) {
    if (e.model !== 'box_fragile' || !this.playing) return;
    const by = e.thrownBy;
    if (by && by.kind === 'player' && e.thrownT < 1.5) this.breakBox(e);
  }

  onCollision(a, b) {
    for (const [x, y] of [[a, b], [b, a]]) {
      if (x === this.fork && y.kind === 'player' && this.forkState === 'drive') {
        this.sim.knock(y, { x: this.forkDir, z: (y.pos().z - 1.5) * 0.8 }, 11, 7, { force: true });
        this.sim.emit({ t: 'sfx', n: 'bonk', p: [y.pos().x, y.pos().y, y.pos().z] });
        this.sim.emit({ t: 'shake', a: 0.5 });
      }
    }
  }

  onFellOut(e) { this.sim.despawn(e); }

  aimTargets(p, e) {
    if (e.model === 'box_bomb') return [{ x: DUMP.x, y: 0.9, z: DUMP.z }];
    if (!e.parcel) return null;
    const t = p.body.translation();
    return [{ x: clamp(t.x + 4, TRUCK.x0 + 1.2, TRUCK.x1 - 1.2), y: TRUCK.bed + 0.6, z: clamp(t.z, TRUCK.z0 + 0.8, TRUCK.z1 - 0.8) }];
  }

  hud() {
    const k = 1 - this.time / this.timeMax;
    const mins = 22 * 60 + Math.floor(k * 8 * 60);
    return {
      clock: `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`,
      time: this.time, timeMax: this.timeMax,
      goal: { label: '상차', cur: this.loaded, max: this.quota, unit: '박스' },
      money: this.money,
      rush: this.rush,
    };
  }

  // 시간 종료 → 트럭 출발 연출
  endSequence() {
    this.playing = false;
    const sim = this.sim;
    this.captured = [];
    for (const e of sim.entities.values()) {
      if (!e.body || e === this.truck || e === this.fork) continue;
      const t = e.body.translation();
      if (!this.inTruck(t)) continue;
      if (e.kind === 'player' && e.state === 'carried') continue;
      if (e.heldBy) continue;
      const dx = t.x - this.truck.x;
      if (e.kind === 'player') {
        if (e.holding) sim.releaseHeld(e, 'drop');
        if (e.heavy) sim.detachHeavy(e);
        e.frozen = true;
        this.flags.shipped.push(e.slot);
        sim.emit({ t: 'sfx', n: 'clown', p: [t.x, t.y, t.z] });
      }
      e.body.setBodyType(sim.R.RigidBodyType.KinematicPositionBased, true);
      this.captured.push({ e, dx, y: t.y, z: t.z, q: e.body.rotation() });
    }
    sim.emit({ t: 'parcel', a: 'leave' });
    sim.emit({ t: 'sfx', n: 'truck_horn', p: [TRUCK.x0 + 3, 1.5, 0] });
    this.leaveT = 0;
  }

  endStep(dt) {
    if (this.leaveT === undefined) return true;
    this.leaveT += dt;
    if (this.leaveT < 0.9) return false;
    const t = this.leaveT - 0.9;
    const x = TRUCK.x0 + 0.5 * 2.2 * t * t;
    this.truck.moveTo(x, 0, 0);
    for (const c of this.captured) {
      if (!c.e.alive || !c.e.body) continue;
      c.e.body.setNextKinematicTranslation({ x: x + c.dx, y: c.y, z: c.z });
    }
    if (x > TRUCK.x0 + 22) {
      for (const c of this.captured) {
        if (!c.e.alive) continue;
        if (c.e.kind === 'player') {
          sim_hidePlayer(this.sim, c.e);
        } else this.sim.despawn(c.e);
      }
      this.captured = [];
      return true;
    }
    return this.leaveT > 9;
  }

  results() {
    const pass = this.loaded >= this.quota;
    const great = this.loaded >= Math.ceil(this.quota * 1.35);
    const lines = [{ label: '상차 완료', qty: this.loaded, amount: this.loadedValue }];
    if (this.bombsDefused) lines.push({ label: '수상한 상자 처리', qty: this.bombsDefused, amount: this.bombsDefused * 3000 });
    if (this.broken) lines.push({ label: '파손 (취급주의)', qty: this.broken, amount: -this.broken * BREAK_PENALTY });
    if (this.lost) lines.push({ label: '오배송 (폐기함)', qty: this.lost, amount: -this.lost * DROP_PENALTY });
    if (this.truckBombs) lines.push({ label: '트럭 안에서 폭발', qty: this.truckBombs, amount: -this.truckBombs * BOMB_TRUCK_PENALTY });
    return {
      stage: 'parcel', pass, great, money: this.money, lines,
      quota: this.quota, done: this.loaded,
      shipped: this.flags.shipped,
    };
  }
}

function sim_hidePlayer(sim, p) {
  p.frozen = true;
  p.shipped = true;
  sim.emit({ t: 'hideplayer', id: p.id, on: 1 });
}

// ───────────────────────── 화면 쪽 (모든 클라이언트) ─────────────────────────
class ParcelView {
  constructor(ctx, refs) {
    this.ctx = ctx;
    this.refs = refs;
    this.rush = 0;
    this.lidT = 0;
    this.clockMin = 22 * 60;
  }
  onEvent(ev) {
    if (ev.t !== 'parcel') return;
    if (ev.a === 'rush') {
      this.rush = ev.on;
      if (ev.on) { this.ctx.audio?.sfx('alarm', { vol: 0.6 }); this.ctx.hud?.banner('물량 폭탄', 'warn'); }
    }
    if (ev.a === 'lid' || ev.a === 'lidpop') this.lidT = ev.a === 'lidpop' ? 1.2 : 0.5;
    if (ev.a === 'leave') this.ctx.audio?.sfx('truck_engine', { vol: 0.8 });
  }
  update(dt, time, hud) {
    const r = this.refs;
    if (r.beltTex) r.beltTex.offset.x -= dt * BELT.speed * (1 + this.rush * 0.6) / 1.2;
    if (r.beacon) {
      const on = this.rush ? (Math.sin(time * 14) > 0 ? 1 : 0) : 0;
      r.beacon.material.emissiveIntensity = on * 8;
      r.beacon.rotation.y += dt * 10;
    }
    if (r.curtain) r.curtain.forEach((s, i) => { s.rotation.x = Math.sin(time * 2 + i) * 0.05; });
    if (r.lid) {
      this.lidT = Math.max(0, this.lidT - dt);
      r.lid.rotation.x = -2.1 + Math.sin(this.lidT * 20) * this.lidT * 0.5;
    }
    if (r.clock && hud && hud.clock) {
      const [h, m] = hud.clock.split(':').map(Number);
      r.clock.mh.rotation.z = -(m / 60) * Math.PI * 2;
      r.clock.hh.rotation.z = -(((h % 12) + m / 60) / 12) * Math.PI * 2;
    }
  }
  dispose() {}
}

export const parcel = {
  id: 'parcel',
  title: '상하차',
  sub: '택배 물류센터 · 야간조',
  boss: '오늘 물량 좀 많아요 ㅎㅎ\n06시 전에 트럭 보내야 함',
  music: 'trot',
  camera: { bounds: { minX: -4.5, maxX: 4.5, minZ: -2.5, maxZ: 2.5, centerX: 0, centerZ: 0, pull: 0.3 }, minDist: 17, maxDist: 25, pitch: 0.9 },
  buildStatic,
  createView: (ctx, refs) => new ParcelView(ctx, refs),
  createLogic: (sim, opts) => new ParcelLogic(sim, opts),
};
