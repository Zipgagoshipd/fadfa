import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { defineNpc } from './view.js';
import { Animator } from './anim.js';
import { canvas, toTex, cached } from '../engine/canvasTex.js';
import { CHAR_SCALE } from '../config.js';
import { damp, clamp } from '../util/math.js';

// ───────── 봉투 얼굴 텍스처 ─────────
export const FACES = ['idle', 'want', 'happy', 'angry', 'shock', 'dizzy'];
function bagFace(kind) {
  return cached('bagface:' + kind, () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = '#c9a26b'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(90,60,20,${Math.random() * 0.12})`; g.fillRect(Math.random() * 256, 0, 2 + Math.random() * 3, 256); }
    for (let i = 0; i < 6; i++) { g.strokeStyle = 'rgba(80,50,20,0.25)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, Math.random() * 256); g.lineTo(256, Math.random() * 256); g.stroke(); }
    g.strokeStyle = '#1b1b1b'; g.fillStyle = '#1b1b1b'; g.lineWidth = 9; g.lineCap = 'round'; g.lineJoin = 'round';
    const eye = (x, y) => { g.beginPath(); g.arc(x, y, 10, 0, Math.PI * 2); g.fill(); };
    if (kind === 'idle') { eye(92, 110); eye(164, 110); g.beginPath(); g.moveTo(100, 172); g.lineTo(156, 172); g.stroke(); }
    if (kind === 'want') { eye(92, 108); eye(164, 108); g.beginPath(); g.arc(128, 172, 14, 0, Math.PI * 2); g.stroke(); }
    if (kind === 'happy') { for (const x of [92, 164]) { g.beginPath(); g.arc(x, 116, 18, Math.PI * 1.1, Math.PI * 1.9); g.stroke(); } g.beginPath(); g.arc(128, 150, 36, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke(); }
    if (kind === 'angry') { g.beginPath(); g.moveTo(72, 92); g.lineTo(110, 112); g.moveTo(184, 92); g.lineTo(146, 112); g.stroke(); eye(96, 122); eye(160, 122); g.beginPath(); g.moveTo(92, 180); for (let i = 0; i < 6; i++) g.lineTo(100 + i * 12, i % 2 ? 168 : 182); g.stroke(); }
    if (kind === 'shock') { g.beginPath(); g.arc(92, 108, 16, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(164, 108, 16, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.ellipse(128, 178, 16, 24, 0, 0, Math.PI * 2); g.fill(); }
    if (kind === 'dizzy') { for (const x of [92, 164]) { g.beginPath(); g.moveTo(x - 14, 96); g.lineTo(x + 14, 124); g.moveTo(x + 14, 96); g.lineTo(x - 14, 124); g.stroke(); } g.beginPath(); g.moveTo(96, 176); g.quadraticCurveTo(128, 150, 160, 176); g.stroke(); }
    return toTex(c);
  });
}
const bagSide = () => cached('bagside', () => {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#c29a62'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(90,60,20,${Math.random() * 0.12})`; g.fillRect(Math.random() * 128, 0, 2, 128); }
  return toTex(c);
});

function makeBag(faceKind) {
  const side = new THREE.MeshStandardMaterial({ map: bagSide(), roughness: 0.95 });
  const face = new THREE.MeshStandardMaterial({ map: bagFace(faceKind), roughness: 0.95 });
  const geo = new THREE.BoxGeometry(0.27, 0.33, 0.27, 2, 3, 2);
  // 구겨진 느낌
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    pos.setX(i, pos.getX(i) * (1 + (Math.random() - 0.5) * 0.08));
    pos.setZ(i, pos.getZ(i) * (1 + (Math.random() - 0.5) * 0.08));
    if (y > 0.15) pos.setY(i, y + (Math.random() - 0.3) * 0.04);
  }
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, [side, side, side, side, face, side]);
  m.castShadow = true;
  m.userData.face = face;
  return m;
}

const TINTS = [0xe05a47, 0x3d7fd6, 0x58a55c, 0xd9a03a, 0x8b67c9, 0x444444, 0xd96aa0, 0x2fa3a3, 0xb0b0b0];
export const tintCount = TINTS.length;

// 사람형 NPC (봉투 머리)
export function humanoidView(ctx, ev, opts = {}) {
  const base = opts.base || 'jw';
  const rig = ctx.assets.makeCharacter(base);
  const scale = (opts.scale || 1) * CHAR_SCALE;
  rig.model.scale.setScalar(scale);
  const tint = new THREE.Color(TINTS[(ev.init.tint || 0) % TINTS.length]);
  if (!opts.plain) rig.model.traverse((o) => {
    if (!o.isMesh) return;
    if (/glass/i.test(o.name) || /glass/i.test(o.material?.name || '')) { o.visible = false; return; }
    if (/cloth/i.test(o.material?.name || '') || /cloth/i.test(o.name)) {
      o.material = o.material.clone();
      o.material.color.copy(tint).multiplyScalar(1.35);
    }
    if (opts.suit && /cloth/i.test(o.name)) o.material.color.setHex(0x2a2d34);
  });
  const bag = opts.plain ? new THREE.Group() : opts.head ? opts.head() : makeBag('idle');
  bag.position.set(0, 0.11, 0.015);
  rig.headBone.add(bag);
  const anim = new Animator(opts.style ?? 0, (ev.id % 17) * 1.3);
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  inner.add(rig.model);
  rig.model.position.y = -(opts.center ?? 0.835) * (opts.scale || 1);
  ctx.scene.add(root);
  const st = { speed: 0, grounded: true, vy: 0, carry: 0, carried: false, knocked: false, knockSpeed: 0, dive: false, honk: 0, emote: 0, struggle: 0, yawRate: 0 };
  let face = 'idle';
  const bubble = opts.bubble ? document.createElement('div') : null;
  if (bubble) { bubble.className = 'npc-bubble'; ctx.overlay.appendChild(bubble); }
  const tmpV = new THREE.Vector3();
  const view = {
    root, rig, anim, bag, data: new Uint8Array(12), bubble,
    apply(s) {
      root.position.set(s.x, s.y, s.z);
      root.quaternion.copy(s.q);
      if (s.data) view.data.set(s.data);
    },
    setFace(k) {
      if (k === face || !bag.userData.face) return;
      face = k;
      bag.userData.face.map = bagFace(k);
      bag.userData.face.needsUpdate = true;
    },
    update(dt, cam, time) {
      const d = view.data;
      st.speed = d[1] / 20;
      st.carried = !!(d[0] & 1);
      st.knocked = !!(d[0] & 2);
      st.grounded = !(d[0] & 4);
      if (opts.state) opts.state(view, st, d, time);
      const pose = anim.update(dt, st);
      rig.apply(pose, anim.gripL, anim.gripR, anim.pointR);
      rig.setBob(anim.bob);
      inner.rotation.set(anim.bodyPitch, 0, anim.bodyRoll);
      if (opts.update) opts.update(view, dt, time);
      if (bubble) {
        rig.headBone.getWorldPosition(tmpV);
        tmpV.y += 0.75 * (opts.scale || 1);
        tmpV.project(cam);
        const vis = bubble.dataset.show === '1' && tmpV.z < 1;
        bubble.style.display = vis ? 'flex' : 'none';
        if (vis) {
          const w = window.innerWidth, h = window.innerHeight;
          const bx = clamp((tmpV.x * 0.5 + 0.5) * w, 70, w - 70), by = clamp((-tmpV.y * 0.5 + 0.5) * h, 56, h - 6);
          bubble.style.transform = `translate(${bx}px, ${by}px) translate(-50%, -100%)`;
        }
      }
    },
    dispose() { ctx.scene.remove(root); if (bubble) bubble.remove(); },
  };
  return view;
}

// 여러 부품을 정점 색으로 합쳐 메시 하나로 (그리기 호출 줄이기)
const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
function mergeDirect(group, cast = true) {
  const parts = group.children.filter((c) => c.isMesh && !c.userData.keep);
  if (parts.length < 2) return;
  const geos = parts.map((m) => {
    m.updateMatrix();
    const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position);
    g.setAttribute('normal', src.attributes.normal);
    g.applyMatrix4(m.matrix);
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    const c = m.material.color;
    for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  const merged = mergeGeometries(geos, false);
  if (!merged) return;
  for (const m of parts) group.remove(m);
  const mesh = new THREE.Mesh(merged, vcMat);
  mesh.castShadow = cast;
  group.add(mesh);
}
function compact(p) {
  mergeDirect(p.g);
  if (p.neck) mergeDirect(p.neck, false);
  if (p.legs) p.legs.forEach((l) => mergeDirect(l, false));
  if (p.wings) p.wings.forEach((w) => mergeDirect(w, false));
  return p;
}

// ───────── 닭 ─────────
function chickenMesh(opts = {}) {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: opts.color || 0xf6f3ea, roughness: 0.85 });
  const red = new THREE.MeshStandardMaterial({ color: 0xe0281e, roughness: 0.6 });
  const yel = new THREE.MeshStandardMaterial({ color: 0xf2a516, roughness: 0.6 });
  const blk = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 });
  const s = opts.scale || 1;
  const torso = new THREE.Mesh(new THREE.SphereGeometry(0.22, 18, 14), body);
  torso.scale.set(1, 0.9, 1.25); torso.position.y = 0.32; torso.castShadow = true; g.add(torso);
  const neck = new THREE.Group(); neck.position.set(0, 0.42, 0.18); g.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), body);
  head.position.set(0, 0.14, 0.06); head.castShadow = true; neck.add(head);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 8), yel);
  beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.13, 0.19); neck.add(beak);
  const wattle = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), red);
  wattle.scale.set(1, 1.6, 1); wattle.position.set(0, 0.06, 0.15); neck.add(wattle);
  for (let i = 0; i < 3; i++) {
    const comb = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), red);
    comb.position.set(0, 0.26 + (i === 1 ? 0.02 : 0), 0.02 + i * 0.04); comb.scale.set(0.7, 1.3, 1); neck.add(comb);
  }
  for (const x of [-0.055, 0.055]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), blk); e.position.set(x, 0.17, 0.15); neck.add(e); }
  const wings = [];
  for (const x of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(x * 0.2, 0.36, 0); g.add(w);
    const wm = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), body);
    wm.scale.set(0.35, 0.75, 1.1); wm.position.set(x * 0.03, -0.04, -0.02); wm.castShadow = true; w.add(wm);
    wings.push(w);
  }
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.25, 8), body);
  tail.position.set(0, 0.45, -0.26); tail.rotation.x = -0.9; g.add(tail);
  const legs = [];
  for (const x of [-0.08, 0.08]) {
    const l = new THREE.Group(); l.position.set(x, 0.17, 0); g.add(l);
    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.17, 6), yel);
    shin.position.y = -0.085; l.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.015, 0.09), yel);
    foot.position.set(0, -0.17, 0.03); l.add(foot);
    legs.push(l);
  }
  g.scale.setScalar(s);
  return { g, neck, wings, legs, torso };
}

function animalView(ctx, ev, makeMesh, opts = {}) {
  const parts = makeMesh(ev.init || {});
  const root = new THREE.Group();
  const inner = new THREE.Group();
  root.add(inner);
  inner.add(parts.g);
  parts.g.position.y = -(opts.center ?? 0.3);
  ctx.scene.add(root);
  let phase = Math.random() * 6;
  const view = {
    root, data: new Uint8Array(12), parts,
    apply(s) { root.position.set(s.x, s.y, s.z); root.quaternion.copy(s.q); if (s.data) view.data.set(s.data); },
    update(dt, cam, time) {
      const d = view.data;
      const sp = d[1] / 20;
      const held = d[0] & 1, knocked = d[0] & 2, air = d[0] & 4;
      phase += dt * (4 + sp * 6);
      const flap = held || air || d[2] === 2;
      const fa = flap ? Math.sin(time * 38) * 0.9 : Math.sin(phase * 0.5) * 0.05;
      if (parts.wings) parts.wings.forEach((w, i) => { w.rotation.z = (i ? -1 : 1) * (0.1 + Math.max(0, fa)); });
      if (parts.legs) parts.legs.forEach((l, i) => { l.rotation.x = held ? Math.sin(time * 25 + i * 3) * 0.6 : Math.sin(phase + i * Math.PI) * Math.min(0.8, sp * 0.25); });
      if (parts.neck) parts.neck.rotation.x = held ? Math.sin(time * 18) * 0.3 : Math.sin(phase * 2) * Math.min(0.35, sp * 0.1) + (d[2] === 1 ? 0.6 + Math.sin(time * 14) * 0.25 : 0);
      inner.rotation.z = knocked ? Math.sin(time * 9) * 0.4 : 0;
      parts.g.position.y = -(opts.center ?? 0.3) + (sp > 0.5 && !air ? Math.abs(Math.sin(phase)) * 0.04 : 0);
      if (opts.update) opts.update(view, dt, time);
    },
    dispose() { ctx.scene.remove(root); },
  };
  return view;
}

defineNpc('chicken', { build: (ctx, ev) => animalView(ctx, ev, (i) => compact(chickenMesh({ color: i.gold ? 0xffc62e : 0xf6f3ea })), { center: 0.3 }) });
defineNpc('rooster', {
  build: (ctx, ev) => animalView(ctx, ev, () => {
    const p = chickenMesh({ color: 0x8a3b1c, scale: 3.2 });
    // 큰 꼬리 깃털
    const tailMat = new THREE.MeshStandardMaterial({ color: 0x1f3d2a, roughness: 0.4, metalness: 0.3 });
    for (let i = 0; i < 4; i++) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.45, 6), tailMat);
      f.position.set((i - 1.5) * 0.06, 0.55, -0.3); f.rotation.x = -0.4 - i * 0.12; p.g.add(f);
    }
    return compact(p);
  }, { center: 0.95 }),
});
defineNpc('pigeon', {
  build: (ctx, ev) => animalView(ctx, ev, () => {
    const p = chickenMesh({ color: 0x8d95a3, scale: 0.75 });
    p.neck.children.forEach((c) => { if (c.material && c.material.color.getHex() === 0xe0281e) c.visible = false; });
    const sheen = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), new THREE.MeshStandardMaterial({ color: 0x3f8f6b, roughness: 0.3, metalness: 0.5 }));
    sheen.position.set(0, 0.36, 0.14); sheen.scale.set(1, 0.7, 0.8); p.g.add(sheen);
    return compact(p);
  }, { center: 0.22 }),
});
defineNpc('sheep', {
  build: (ctx, ev) => animalView(ctx, ev, () => {
    const g = new THREE.Group();
    const wool = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 1 });
    const face = new THREE.MeshStandardMaterial({ color: 0x2b2522, roughness: 0.8 });
    for (let i = 0; i < 14; i++) {
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.22 + Math.random() * 0.08, 10, 8), wool);
      b.position.set((Math.random() - 0.5) * 0.45, 0.62 + (Math.random() - 0.5) * 0.2, (Math.random() - 0.5) * 0.75);
      b.castShadow = true; g.add(b);
    }
    const neck = new THREE.Group(); neck.position.set(0, 0.7, 0.42); g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), face);
    head.scale.set(0.85, 1, 1.3); head.position.set(0, 0, 0.1); neck.add(head);
    for (const x of [-1, 1]) {
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), face);
      ear.scale.set(1.8, 0.5, 0.8); ear.position.set(x * 0.16, 0.05, 0.02); neck.add(ear);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff }));
      eye.position.set(x * 0.07, 0.05, 0.2); neck.add(eye);
    }
    const legs = [];
    for (const [x, z] of [[-0.15, 0.25], [0.15, 0.25], [-0.15, -0.25], [0.15, -0.25]]) {
      const l = new THREE.Group(); l.position.set(x, 0.42, z); g.add(l);
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.42, 6), face);
      m.position.y = -0.21; l.add(m); legs.push(l);
    }
    return compact({ g, neck, legs });
  }, { center: 0.5 }),
});
