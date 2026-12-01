import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { defineProp } from '../propdefs.js';
import { Ent } from '../sim.js';
import { defineNpc } from '../view.js';
import { RAPIER, yawQuat, quatFromAxisAngle, quatMul } from '../physics.js';
import { GROUPS } from '../../config.js';
import { grimeTex, signTex, canvas, toTex, cached } from '../../engine/canvasTex.js';
import { mats, decal } from './common.js';
import { lightPool } from '../batch.js';
import { humanoidView } from '../npcs.js';
import { mulberry32, clamp, formatWon } from '../../util/math.js';
import { CHARACTERS, CHAR_BY_ID } from '../../config.js';
import { Outfit } from '../cosmetics.js';

const ARENA = { minX: -11, maxX: 11, minZ: -7.2, maxZ: 7 };
const BOSS_SCALE = 2.9;
const REAL_SCALE = 2.45; // 진짜 캐릭터 사장님은 얼굴이 화면에 들어오게 조금 작게
const PRINTER = { x: -6.0, z: 4.6 };
const FAX = { x: 6.2, z: 4.6 };

defineProp('resign', {
  shape: 'box', size: [0.2, 0.03, 0.14], mass: 2.6, impact: 'soft', friction: 0.9, throwMul: 1.15,
  build() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.06, 0.28), [mats.white(), mats.white(), new THREE.MeshStandardMaterial({ map: signTex('사직서', { w: 256, h: 180, bg: '#fbfaf4', fg: '#141414', border: false, size: 64, grime: false }), roughness: 0.8 }), mats.white(), mats.white(), mats.white()]);
    m.castShadow = true;
    g.add(m);
    return g;
  },
});
defineProp('paperstack', {
  shape: 'box', size: [0.3, 0.22, 0.22], mass: 6, impact: 'soft', friction: 0.9,
  build() {
    const g = new THREE.Group();
    const top = new THREE.MeshStandardMaterial({ map: signTex('결재', { w: 256, h: 192, bg: '#ffffff', fg: '#d41a1a', size: 90, border: true }), roughness: 0.8 });
    const side = new THREE.MeshStandardMaterial({ map: (() => { const [c, x] = canvas(128, 128); x.fillStyle = '#f4f2ea'; x.fillRect(0, 0, 128, 128); x.fillStyle = 'rgba(0,0,0,0.12)'; for (let i = 0; i < 128; i += 4) x.fillRect(0, i, 128, 1); return toTex(c); })(), roughness: 0.9 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.44, 0.44), [side, side, top, side, side, side]);
    m.castShadow = true;
    g.add(m);
    return g;
  },
});
defineProp('bigresign', {
  shape: 'box', size: [1.2, 0.3, 0.3], mass: 60, heavy: 2, impact: 'soft', carrySpeed: 0.6,
  build() {
    const g = new THREE.Group();
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 2.2, 24).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ map: signTex('단체 사직서', { w: 512, h: 160, bg: '#fbfaf4', fg: '#141414', border: false, size: 90 }), roughness: 0.8 }));
    roll.castShadow = true;
    g.add(roll);
    for (const x of [-1.15, 1.15]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.1, 20).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8a2a1c, roughness: 0.5 })); cap.position.x = x; g.add(cap); }
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.03, 6, 20), new THREE.MeshStandardMaterial({ color: 0xd42020 })); rib.rotation.y = Math.PI / 2; g.add(rib);
    return g;
  },
});

// ───────── 사장님 (모니터 머리) ─────────
const FACES = ['neutral', 'angry', 'hurt', 'laugh', 'dead', 'talk'];
function monitorFace(kind) {
  return cached('mon:' + kind, () => {
    const [c, g] = canvas(256, 200);
    g.fillStyle = kind === 'angry' ? '#2a0606' : kind === 'dead' ? '#0a0a2a' : '#06160b';
    g.fillRect(0, 0, 256, 200);
    for (let y = 0; y < 200; y += 4) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, y, 256, 2); }
    const col = kind === 'angry' ? '#ff4a3a' : kind === 'dead' ? '#7fb0ff' : '#5dff7a';
    g.fillStyle = col; g.strokeStyle = col; g.lineWidth = 10; g.lineCap = 'round';
    g.shadowColor = col; g.shadowBlur = 14;
    g.font = '64px "Do Hyeon"'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (kind === 'neutral') { g.fillRect(70, 70, 26, 14); g.fillRect(160, 70, 26, 14); g.beginPath(); g.moveTo(90, 140); g.lineTo(166, 140); g.stroke(); }
    if (kind === 'talk') { g.fillRect(70, 70, 26, 14); g.fillRect(160, 70, 26, 14); g.beginPath(); g.ellipse(128, 140, 26, 18, 0, 0, 7); g.stroke(); }
    if (kind === 'angry') { g.beginPath(); g.moveTo(60, 58); g.lineTo(104, 82); g.moveTo(196, 58); g.lineTo(152, 82); g.stroke(); g.beginPath(); g.moveTo(80, 150); g.lineTo(104, 134); g.lineTo(128, 150); g.lineTo(152, 134); g.lineTo(176, 150); g.stroke(); }
    if (kind === 'hurt') { g.fillText('>  <', 128, 80); g.beginPath(); g.arc(128, 150, 20, Math.PI, 0); g.stroke(); }
    if (kind === 'laugh') { g.fillText('ㅋㅋㅋㅋ', 128, 100); }
    if (kind === 'dead') { g.font = '46px "Do Hyeon"'; g.fillText('퇴근합니다', 128, 100); }
    return toTex(c);
  });
}
function makeMonitor() {
  const grp = new THREE.Group();
  const beige = new THREE.MeshStandardMaterial({ color: 0xd8d0bc, roughness: 0.6 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.36, 0.38, 3, 0.04), beige);
  body.castShadow = true;
  const back = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.26, 0.2, 2, 0.04), beige);
  back.position.z = -0.24;
  const screenMat = new THREE.MeshStandardMaterial({ map: monitorFace('neutral'), emissive: 0xffffff, emissiveMap: monitorFace('neutral'), emissiveIntensity: 1.4, roughness: 0.2 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.27), screenMat);
  screen.position.z = 0.192;
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), new THREE.MeshStandardMaterial({ color: 0x00ff66, emissive: 0x00ff66, emissiveIntensity: 3 }));
  led.position.set(0.17, -0.15, 0.19);
  grp.add(body, back, screen, led);
  grp.userData.screen = screenMat;
  return grp;
}

// 아무도 안 고른 캐릭터가 사장님
const BOSS_LINES = {
  angry: ['일 안 해?', '야', '정신 안 차려?', '월급 깎는다'],
  hurt: ['아야', '억', '아 진짜', '누구야'],
  laugh: ['ㅋㅋㅋㅋ', '어림없지', '회사가 장난이야?'],
  dead: ['퇴근합니다'],
  talk: ['자 회의하자', '잠깐 얘기 좀', '회식 가자~'],
};
function realBossView(ctx, ev, base) {
  let face = 'neutral', lastSeq = -1, sayT = 0;
  const stamp = makeStamp();
  const info = CHAR_BY_ID[base];
  const v = humanoidView(ctx, ev, {
    base, scale: REAL_SCALE, center: 0.835 * BOSS_SCALE / REAL_SCALE, style: info ? info.style : 2, plain: true, bubble: true,
    state(view, st, d) {
      const f = FACES[d[2]] || 'neutral';
      if (f !== face) {
        face = f;
        const lines = BOSS_LINES[f];
        if (lines) {
          view.bubble.innerHTML = `<span>${lines[(Math.random() * lines.length) | 0]}</span>`;
          view.bubble.dataset.show = '1';
          sayT = f === 'dead' ? 99 : f === 'angry' ? 1.4 : 1.8;
        }
        if (f === 'hurt') view.hurtT = 0.25;
      }
      st.honk = d[3] === 4 || face === 'angry' ? 1 : 0;
      st.carry = d[3] === 2 ? 1 : 0;
      st.knocked = d[3] === 9;
      st.emote = face === 'laugh' ? 4 : 0;
      if (d[5] !== lastSeq) { if (lastSeq >= 0) view.anim.triggerThrow(); lastSeq = d[5]; }
    },
    update(view, dt) {
      if (sayT > 0) { sayT -= dt; if (sayT <= 0) view.bubble.dataset.show = '0'; }
      view.outfit.update(dt, view.data[1] / 20, false);
      // 맞으면 움찔
      view.hurtT = Math.max(0, (view.hurtT || 0) - dt);
      const k = view.hurtT / 0.25;
      view.rig.model.position.x = Math.sin(k * 40) * 0.05 * k;
    },
  });
  v.outfit = new Outfit(v.rig, base);
  v.outfit.set({ head: 'crown', body: 'tie' });
  v.rig.handBoneR.add(stamp);
  stamp.position.set(0, 0.08, 0.04);
  stamp.rotation.x = Math.PI;
  v.bubble.classList.add('boss-bubble');
  const disp = v.dispose;
  v.dispose = () => { v.outfit.dispose(); disp(); };
  return v;
}

function makeStamp() {
  const stamp = new THREE.Group();
  const stMat = new THREE.MeshStandardMaterial({ color: 0x5a2a12, roughness: 0.5 });
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.22, 10), stMat); handle.position.y = 0.12; stamp.add(handle);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), stMat); knob.position.y = 0.24; stamp.add(knob);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 18), new THREE.MeshStandardMaterial({ color: 0xc42020, roughness: 0.4 })); stamp.add(base);
  return stamp;
}

defineNpc('boss', {
  build(ctx, ev) {
    if (ev.init && ev.init.base && CHAR_BY_ID[ev.init.base]) return realBossView(ctx, ev, ev.init.base);
    let face = 'neutral', lastSeq = -1;
    const stamp = new THREE.Group();
    const stMat = new THREE.MeshStandardMaterial({ color: 0x5a2a12, roughness: 0.5 });
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.22, 10), stMat); handle.position.y = 0.12; stamp.add(handle);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), stMat); knob.position.y = 0.24; stamp.add(knob);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.07, 18), new THREE.MeshStandardMaterial({ color: 0xc42020, roughness: 0.4 })); stamp.add(base);
    const v = humanoidView(ctx, ev, {
      base: 'chichi', scale: BOSS_SCALE, style: 2, suit: true,
      head: () => { const m = makeMonitor(); m.position.y = 0.06; return m; },
      state(view, st, d) {
        const f = FACES[d[2]] || 'neutral';
        if (f !== face) {
          face = f;
          const s = view.bag.userData.screen;
          s.map = monitorFace(f); s.emissiveMap = s.map; s.needsUpdate = true;
        }
        st.honk = d[3] === 4 ? 1 : 0;
        st.carry = d[3] === 2 ? 1 : 0;
        st.knocked = d[3] === 9;
        if (d[5] !== lastSeq) { if (lastSeq >= 0) view.anim.triggerThrow(); lastSeq = d[5]; }
      },
      update(view, dt, time) {
        view.bag.userData.screen.emissiveIntensity = 1.2 + Math.sin(time * 30) * 0.08;
        if (face === 'hurt') view.bag.position.x = Math.sin(time * 60) * 0.01; else view.bag.position.x = 0;
      },
    });
    v.bag.position.set(0, 0.13, 0.02);
    v.bag.scale.setScalar(1.05);
    v.rig.handBoneR.add(stamp);
    stamp.position.set(0, 0.08, 0.04);
    stamp.rotation.x = Math.PI;
    return v;
  },
});

class BossEnt extends Ent {
  constructor(sim, logic, pos, base) {
    super(sim, 'npc', 'boss');
    this.logic = logic;
    this.init = { base: base || null };
    const R = RAPIER;
    this.body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(pos.x, pos.y, pos.z));
    const cd = R.ColliderDesc.capsule(1.45, 0.95).setTranslation(0, 0.25, 0).setCollisionGroups(GROUPS.npc).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS).setFriction(0.5);
    this.collider = sim.world.createCollider(cd, this.body);
    sim.colEnt.set(this.collider.handle, this);
    this.x = pos.x; this.y = pos.y; this.z = pos.z; this.yaw = 0;
    this.d = [0, 0, 0, 0, 0, 0];
    this.readBody(); this.record();
  }
  writeData() {
    const d = this.data;
    d[0] = 0; d[1] = Math.round(Math.min(255, (this.speed || 0) * 20));
    for (let i = 0; i < 10; i++) d[2 + i] = (this.d[i] | 0) & 255;
  }
  move(x, z, yaw, tilt = 0) {
    this.x = x; this.z = z; this.yaw = yaw;
    this.body.setNextKinematicTranslation({ x, y: this.y, z });
    let q = yawQuat(yaw);
    if (tilt) q = quatMul(q, quatFromAxisAngle(1, 0, 0, -tilt));
    this.body.setNextKinematicRotation(q);
  }
}

// ───────── 정적 배치 ─────────
function buildStatic(b) {
  const g = b.group;
  const refs = {};
  if (g) {
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.maxX - ARENA.minX + 1.4, ARENA.maxZ - ARENA.minZ + 1.4), new THREE.MeshStandardMaterial({ map: grimeTex('rooftop', '#4f8a5e', { blots: 160, noise: 22, cracks: 40, repeat: [3, 2] }), roughness: 0.55, metalness: 0.05 }));
    roof.rotation.x = -Math.PI / 2; roof.receiveShadow = true; g.add(roof);
    const helipad = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.7, 48), new THREE.MeshStandardMaterial({ color: 0xf2f2ea, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }));
    helipad.rotation.x = -Math.PI / 2; helipad.position.set(0, 0.006, 1.2); g.add(helipad);
    decal(g, signTex('H', { w: 256, h: 256, bg: 'rgba(0,0,0,0)', fg: '#f2f2ea', border: false, grime: false, size: 220 }), 0, 0.007, 1.2, 2.6, 2.6, [-Math.PI / 2, 0, 0], { transparent: true });
    // 도시 야경
    const r = mulberry32(99);
    const winTex = cached('citywin', () => {
      const [c, x] = canvas(64, 128);
      x.fillStyle = '#10131c'; x.fillRect(0, 0, 64, 128);
      for (let yy = 4; yy < 128; yy += 10) for (let xx = 4; xx < 64; xx += 10) { const on = Math.random() < 0.45; x.fillStyle = on ? (Math.random() < 0.7 ? '#ffd98a' : '#a8d8ff') : '#1a1e2a'; x.fillRect(xx, yy, 6, 6); }
      const t = toTex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
    });
    // 빌딩은 재질 하나를 같이 쓰고 창문 반복은 UV에 구워 넣음 → 한 번에 그려짐
    const cityMat = new THREE.MeshBasicMaterial({ map: winTex, color: 0xd8d8d8 });
    for (let i = 0; i < 60; i++) {
      const a = r() * Math.PI * 2, dist = 22 + r() * 30;
      const x = Math.cos(a) * dist, z = Math.sin(a) * dist * 0.8 - 6;
      if (z > 10 && Math.abs(x) < 25) continue;
      const w = 4 + r() * 6, h = 10 + r() * 40, d = 4 + r() * 6;
      const geo = new THREE.BoxGeometry(w, h, d);
      const uv = geo.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * w / 4, uv.getY(k) * h / 8);
      const m = new THREE.Mesh(geo, cityMat);
      m.position.set(x, -h / 2 + (r() * 8 - 6), z);
      m.castShadow = false; m.receiveShadow = false;
      g.add(m);
    }
    // 네온 간판
    const neon = (txt, color, x, y, z, ry) => {
      const t = signTex(txt, { w: 512, h: 160, bg: '#0b0b12', fg: color, border: false, grime: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.6), new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 2.2 }));
      m.position.set(x, y, z); m.rotation.y = ry; g.add(m);
    };
    neon('노래방', '#ff4fd8', -24, -2, -14, 0.6);
    neon('치킨', '#ffd21f', 22, -4, -12, -0.7);
    neon('PC방', '#4fd8ff', -20, -6, 8, 1.2);
    neon('24시 해장국', '#ff6a3a', 24, -3, 6, -1.3);
    const moon = new THREE.Mesh(new THREE.CircleGeometry(3, 40), new THREE.MeshBasicMaterial({ color: 0xfff6d8 }));
    moon.position.set(-18, 16, -40); g.add(moon);
    g.add(new THREE.Mesh(new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2).translate(0, -45, 0), new THREE.MeshBasicMaterial({ color: 0x07080d })));
  }
  b.box(0, -0.5, 0, 26, 1, 18, null);
  // 난간
  const rail = g ? mats.metal() : null;
  const parapet = g ? new THREE.MeshStandardMaterial({ color: 0x8c8f8a, roughness: 0.9 }) : null;
  const edges = [[0, ARENA.minZ - 0.15, 22.6, 0.3], [ARENA.minX - 0.15, 0, 0.3, 14.6], [ARENA.maxX + 0.15, 0, 0.3, 14.6], [0, ARENA.maxZ + 0.15, 22.6, 0.3]];
  for (const [x, z, w, d] of edges) {
    b.box(x, 0.35, z, w, 0.7, d, parapet);
    b.wall(x, 2, z, w, 4, d);
    if (g) {
      const top = new THREE.Mesh(new THREE.BoxGeometry(w + (w < 1 ? 0 : 0), 0.06, d < 1 ? 0.08 : d), rail);
      top.position.set(x, 1.15, z); g.add(top);
      const n = Math.round(Math.max(w, d) / 1.2);
      for (let i = 0; i <= n; i++) {
        const k = i / n - 0.5;
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.45, 6), rail);
        p.position.set(x + (w > 1 ? k * w : 0), 0.92, z + (d > 1 ? k * d : 0)); g.add(p);
      }
    }
  }
  b.wall(0, 6, 0, 30, 1, 20);
  // 실외기, 물탱크, 출입구
  const acMat = g ? new THREE.MeshStandardMaterial({ color: 0xe8e8e2, roughness: 0.5 }) : null;
  for (const [x, z] of [[-9.6, -2.5], [-9.6, -0.6], [9.6, -1.6]]) {
    b.box(x, 0.45, z, 1.0, 0.9, 1.5, acMat);
    if (g) { const fan = new THREE.Mesh(new THREE.CircleGeometry(0.35, 20), new THREE.MeshStandardMaterial({ color: 0x333333 })); fan.position.set(x + (x < 0 ? 0.51 : -0.51), 0.45, z); fan.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2; g.add(fan); }
  }
  b.cyl(9.2, 1.2, -5.6, 1.1, 2.4, g ? new THREE.MeshStandardMaterial({ color: 0x3a7fc4, roughness: 0.5 }) : null);
  b.box(-9.2, 1.3, -5.8, 2.4, 2.6, 2.2, g ? new THREE.MeshStandardMaterial({ color: 0xbdb7a8, roughness: 0.8 }) : null);
  if (g) {
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.0), new THREE.MeshStandardMaterial({ color: 0x55606c, roughness: 0.6 }));
    door.position.set(-9.2, 1.0, -4.69); g.add(door);
    decal(g, signTex('옥상 출입금지', { w: 512, h: 128, bg: '#d41a1a', fg: '#fff', border: false }), -9.2, 2.25, -4.68, 1.6, 0.4, [0, 0, 0]);
  }
  // 인쇄기 (사직서), 팩스
  const desk = g ? new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.7 }) : null;
  b.box(PRINTER.x, 0.4, PRINTER.z + 0.6, 1.6, 0.8, 0.9, desk);
  b.box(FAX.x, 0.4, FAX.z + 0.6, 1.8, 0.8, 1.0, desk);
  if (g) {
    const pr = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.45, 0.6, 2, 0.05), new THREE.MeshStandardMaterial({ color: 0xf0f0ec, roughness: 0.5 }));
    pr.position.set(PRINTER.x, 1.02, PRINTER.z + 0.6); pr.castShadow = true; g.add(pr);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.02, 0.2), mats.black()); slot.position.set(PRINTER.x, 1.1, PRINTER.z + 0.25); g.add(slot);
    decal(g, signTex('사직서 무한 출력', { w: 512, h: 128, bg: '#141414', fg: '#ffd21f', border: false }), PRINTER.x, 0.5, PRINTER.z + 0.14, 1.4, 0.35, [0, 0, 0]);
    const fx = new THREE.Group();
    const fb = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.7, 0.9, 3, 0.08), new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.4, metalness: 0.4 }));
    fb.position.y = 0.35; fb.castShadow = true; fx.add(fb);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.36, 1.0, 20), new THREE.MeshStandardMaterial({ color: 0x2b2e34, roughness: 0.3, metalness: 0.7 }));
    barrel.rotation.x = -1.1; barrel.position.set(0, 0.85, -0.35); fx.add(barrel);
    fx.position.set(FAX.x, 0.8, FAX.z + 0.6);
    g.add(fx);
    refs.fax = fx;
    decal(g, signTex('팩스 대포', { w: 512, h: 128, bg: '#2557c7', fg: '#fff', border: false }), FAX.x, 0.5, FAX.z + 0.09, 1.5, 0.38, [0, 0, 0]);
    const zone = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.6), new THREE.MeshStandardMaterial({ map: signTex('여기 넣기', { w: 512, h: 320, bg: 'rgba(37,87,199,0.25)', fg: '#ffffff', border: true, grime: false }), transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }));
    zone.rotation.x = -Math.PI / 2; zone.position.set(FAX.x, 0.01, FAX.z - 0.75); g.add(zone);
  }
  // 조명: 밤
  if (g) {
    g.add(new THREE.HemisphereLight(0x8098d8, 0x20242c, 0.85));
    const moonL = new THREE.DirectionalLight(0xc8d4ff, 1.4);
    moonL.position.set(-8, 16, 10); moonL.castShadow = true; moonL.shadow.mapSize.set(2048, 2048);
    const sc = moonL.shadow.camera; sc.left = -14; sc.right = 14; sc.top = 11; sc.bottom = -11; sc.far = 50;
    moonL.shadow.bias = -0.0004; moonL.shadow.normalBias = 0.03;
    g.add(moonL);
    lightPool(g, -6, 4, 4.5, 0xffb070, 0.28);
    lightPool(g, 6, 4, 4.5, 0x8ab8ff, 0.25);
    refs.bossLight = new THREE.PointLight(0xff3a2a, 0, 12, 1.5); refs.bossLight.position.set(0, 5, -3); g.add(refs.bossLight);
  }
  return refs;
}

class BossLogic {
  constructor(sim, opts) {
    this.sim = sim;
    this.n = opts.players;
    this.rand = mulberry32(opts.seed || 21);
    this.timeMax = 170;
    this.time = this.timeMax;
    this.hpMax = 16 + (this.n - 1) * 5;
    this.hp = this.hpMax;
    this.money = 0;
    this.playing = false;
    // 사장님 = 플레이어가 안 고른 캐릭터 중 하나 (다 골랐으면 모니터 머리)
    const used = new Set((opts.roster || []).map((r) => r.charId));
    const free = CHARACTERS.filter((c) => !used.has(c.id));
    const base = free.length ? free[Math.floor(this.rand() * free.length)].id : null;
    this.boss = sim.add(new BossEnt(sim, this, { x: 0, y: 0.835 * BOSS_SCALE, z: -4.4 }, base));
    this.bx = 0; this.bz = -4.4;
    this.atkT = 4;
    this.state = 'idle'; this.st = 0;
    this.faceT = 0;
    this.throwSeq = 0;
    this.pending = [];
    this.bigT = 18;
    this.hits = 0; this.faxHits = 0; this.dead = false;
    for (let i = 0; i < 4; i++) sim.spawnProp('resign', { x: -4 + i * 2.6, y: 0.3, z: 2.6 + this.rand() }, { yaw: this.rand() * 6 });
    sim.spawnProp('bigresign', { x: -6, y: 0.5, z: 0.2 });
    sim.spawnProp('chair', { x: 3.5, y: 0.5, z: -5.8 });
  }
  spawnPoints(n) { const pts = []; for (let i = 0; i < n; i++) pts.push({ x: -2.4 + i * 1.2, y: 0, z: 3.4, yaw: Math.PI }); return pts; }
  respawnPoint() { return { x: 0, y: 0, z: 3 }; }
  start() { this.playing = true; this.say(5, 1.8); }
  say(face, dur) { this.boss.d[0] = face; this.faceT = dur; }

  onGrabEmpty(p) {
    const t = p.body.translation();
    if (Math.hypot(t.x - PRINTER.x, t.z - PRINTER.z) < 1.6) {
      const e = this.sim.spawnProp('resign', { x: t.x, y: t.y + 1.2, z: t.z });
      this.sim.pickUp(p, e);
      this.sim.emit({ t: 'sfx', n: 'print', p: [PRINTER.x, 1, PRINTER.z] });
      return true;
    }
    return false;
  }

  aimTargets(p, e) {
    if (e.kind !== 'prop' || this.dead) return null;
    return [{ x: this.bx, y: 3.4, z: this.bz + 0.6, max: 16 }];
  }

  onCollision(a, b) {
    for (const [x, y] of [[a, b], [b, a]]) {
      if (y !== this.boss || this.dead) continue;
      if (x.kind === 'prop' && x.thrownT < 1.6 && !x.heldBy && x.thrownBy) {
        const lv = x.lastVel;
        const sp = Math.hypot(lv.x, lv.y, lv.z);
        if (sp > 4.5 && !x.bossHit) {
          x.bossHit = true;
          this.damage(1, x.body.translation(), x.thrownBy);
        }
      }
      if (x.kind === 'player' && this.state === 'vacuum') {
        const t = x.body.translation();
        this.sim.knock(x, { x: t.x - this.bx, z: t.z - this.bz + 2 }, 12, 7, { force: true });
      }
    }
  }

  damage(n, p, who) {
    if (this.dead || !this.playing) return;
    this.hp = Math.max(0, this.hp - n);
    this.hits += n === 1 ? 1 : 0;
    if (who && who.stats) who.stats.delivered += n;
    this.sim.emit({ t: 'fx', n: 'hit', p: [p.x, p.y, p.z] });
    this.sim.emit({ t: 'sfx', n: n > 1 ? 'boom' : 'bonk', p: [p.x, p.y, p.z] });
    this.sim.emit({ t: 'pop', p: [p.x, p.y + 0.5, p.z], txt: n > 1 ? '대타격' : '퍽', c: n > 1 ? 'bad big' : 'bad' });
    this.sim.emit({ t: 'sfx', n: 'glitch', p: [this.bx, 4, this.bz] });
    this.sim.emit({ t: 'shake', a: n > 1 ? 0.8 : 0.25 });
    this.say(2, 0.7);
    if (this.hp <= 0) this.die();
  }

  die() {
    this.dead = true;
    this.state = 'dead'; this.st = 0;
    this.boss.d[0] = 4; this.boss.d[1] = 9; this.faceT = 99;
    this.sim.emit({ t: 'boss', a: 'dead' });
    this.sim.emit({ t: 'sfx', n: 'boom', p: [this.bx, 3, this.bz] });
  }

  mark(x, z, r, dur, kind) { this.sim.emit({ t: 'boss', a: 'mark', p: [x, z], r, d: dur, k: kind }); }

  targetPlayer() {
    const ps = this.sim.players.filter((p) => p.state !== 'carried');
    if (!ps.length) return null;
    return ps[(this.rand() * ps.length) | 0];
  }

  preStep(dt) {
    const sim = this.sim;
    const boss = this.boss;
    // 표정 타이머
    if (this.faceT > 0) { this.faceT -= dt; if (this.faceT <= 0) boss.d[0] = this.hp < this.hpMax / 2 ? 1 : 0; }
    // 예약된 공격
    for (const pd of this.pending) { pd.t -= dt; if (pd.t <= 0 && !pd.done) { pd.done = true; pd.fn(); } }
    this.pending = this.pending.filter((p) => !p.done);
    if (this.state === 'dead') {
      this.st += dt;
      const tilt = Math.min(1.45, this.st * 1.2);
      boss.move(this.bx, this.bz, 0, tilt);
      if (this.st > 1.2 && !this.coins) { this.coins = true; sim.emit({ t: 'fx', n: 'confetti', p: [this.bx, 3, this.bz + 1], n2: 140 }); sim.emit({ t: 'boss', a: 'money' }); }
      return;
    }
    if (!this.playing) { boss.move(this.bx, this.bz, 0); return; }
    // 큰 사직서 재공급
    this.bigT -= dt;
    if (this.bigT <= 0) {
      this.bigT = 26;
      const has = [...sim.entities.values()].some((e) => e.model === 'bigresign');
      if (!has) { sim.spawnProp('bigresign', { x: -7 + this.rand() * 3, y: 1.5, z: -0.5 + this.rand() * 2 }); sim.emit({ t: 'pop', p: [-6, 2, 0.5], txt: '단체 사직서 도착', c: 'info' }); }
    }
    // 이동: 플레이어 평균 x 따라감
    let cx = 0; for (const p of sim.players) cx += p.body.translation().x; cx /= Math.max(1, sim.players.length);
    const targetX = clamp(cx * 0.6, -5.5, 5.5);
    const sp = this.state === 'idle' ? 1.2 : 0.4;
    const prevX = this.bx;
    this.bx += clamp(targetX - this.bx, -sp * dt, sp * dt);
    boss.speed = Math.abs(this.bx - prevX) / dt;
    let yaw = 0;
    if (this.state === 'stamp' && this.target) { const tt = this.target.body.translation(); yaw = Math.atan2(tt.x - this.bx, tt.z - this.bz) * 0.6; }
    boss.move(this.bx, this.bz, yaw);
    // 공격 선택
    const phase2 = this.hp <= this.hpMax / 2;
    this.st += dt;
    if (this.state === 'idle') {
      this.atkT -= dt;
      boss.d[1] = 0;
      if (this.atkT <= 0) {
        const r = this.rand();
        if (phase2 && r < 0.25) this.startVacuum();
        else if (r < 0.6) this.startPapers(phase2);
        else this.startStamp();
        this.atkT = (phase2 ? 2.6 : 3.8) + this.rand() * 1.2;
      }
    } else if (this.state === 'stamp') {
      boss.d[1] = this.st < 1.0 ? 2 : 0;
      if (this.st > 1.6) this.state = 'idle';
    } else if (this.state === 'vacuum') {
      boss.d[1] = 4;
      for (const p of sim.players) {
        if (p.state !== 'normal' && p.state !== 'dive') continue;
        const t = p.body.translation();
        const dx = this.bx - t.x, dz = this.bz - t.z;
        const d = Math.hypot(dx, dz) || 1;
        const v = p.body.linvel();
        p.body.setLinvel({ x: v.x + dx / d * 14 * dt, y: v.y, z: v.z + dz / d * 14 * dt }, true);
      }
      for (const e of sim.entities.values()) {
        if (e.kind !== 'prop' || e.heldBy || !e.body || e.def.heavy) continue;
        const t = e.body.translation();
        const dx = this.bx - t.x, dz = this.bz - t.z, d = Math.hypot(dx, dz) || 1;
        e.body.applyImpulse({ x: dx / d * 8 * dt * e.body.mass(), y: 0, z: dz / d * 8 * dt * e.body.mass() }, true);
      }
      if (this.st > 2.8) { this.state = 'idle'; boss.d[1] = 0; }
    } else if (this.state === 'papers') {
      if (this.st > 1.6) this.state = 'idle';
    }
  }

  startPapers(phase2) {
    this.state = 'papers'; this.st = 0;
    this.boss.d[3] = (this.boss.d[3] + 1) & 255; // 던지기 모션
    this.say(1, 1.0);
    this.sim.emit({ t: 'sfx', n: 'throw', p: [this.bx, 4, this.bz] });
    const k = Math.min(6, 2 + this.n + (phase2 ? 2 : 0));
    for (let i = 0; i < k; i++) {
      const tp = this.targetPlayer();
      const base = tp ? tp.body.translation() : { x: 0, z: 2 };
      const x = clamp(base.x + (this.rand() - 0.5) * 3, ARENA.minX + 1, ARENA.maxX - 1);
      const z = clamp(base.z + (this.rand() - 0.5) * 3, -2.4, ARENA.maxZ - 1);
      const delay = 1.1 + i * 0.12;
      this.mark(x, z, 1.1, delay, 'paper');
      this.pending.push({ t: delay - 0.35, fn: () => {
        const e = this.sim.spawnProp('paperstack', { x, y: 5.5, z }, { yaw: this.rand() * 6 });
        e.body.setLinvel({ x: 0, y: -16, z: 0 }, true);
        e.thrownT = 0; e.thrownBy = null; e.lastVel = { x: 0, y: -16, z: 0 };
      } });
    }
  }

  startStamp() {
    const tp = this.targetPlayer();
    if (!tp) return;
    this.state = 'stamp'; this.st = 0; this.target = tp;
    const t = tp.body.translation();
    const x = clamp(t.x, -7, 7), z = clamp(t.z, -2.2, 5);
    this.say(5, 1.2);
    this.mark(x, z, 3.0, 1.15, 'stamp');
    this.sim.emit({ t: 'sfx', n: 'alarm', p: [x, 1, z], v: 0.4 });
    this.pending.push({ t: 1.15, fn: () => {
      this.boss.d[3] = (this.boss.d[3] + 1) & 255;
      this.sim.emit({ t: 'boss', a: 'slam', p: [x, z] });
      this.sim.emit({ t: 'sfx', n: 'stomp', p: [x, 0, z] });
      this.sim.emit({ t: 'shake', a: 1.0 });
      for (const p of this.sim.players) {
        if (!p.grounded || p.state === 'carried') continue;
        const pt = p.body.translation();
        const d = Math.hypot(pt.x - x, pt.z - z);
        if (d < 3.0) this.sim.knock(p, { x: pt.x - x || 0.1, z: pt.z - z }, 9 * (1 - d / 3.2) + 4, 7, { force: true, by: this.boss });
      }
      for (const e of this.sim.entities.values()) {
        if (e.kind !== 'prop' || e.heldBy || !e.body || e.def.heavy) continue;
        const et = e.body.translation();
        const d = Math.hypot(et.x - x, et.z - z);
        if (d < 3.2) e.body.applyImpulse({ x: (et.x - x) * e.body.mass(), y: 5 * e.body.mass(), z: (et.z - z) * e.body.mass() }, true);
      }
    } });
  }

  startVacuum() {
    this.state = 'vacuum'; this.st = 0;
    this.say(5, 2.8);
    this.sim.emit({ t: 'boss', a: 'vacuum' });
    this.sim.emit({ t: 'sfx', n: 'laser', p: [this.bx, 3, this.bz] });
  }

  postStep() {
    // 팩스 대포
    for (const e of [...this.sim.entities.values()]) {
      if (e.model !== 'bigresign' || !e.alive) continue;
      const t = e.body.translation();
      if (Math.abs(t.x - FAX.x) < 1.4 && Math.abs(t.z - (FAX.z - 0.75)) < 1.1) {
        const carriers = [...e.carriers];
        this.sim.despawn(e, 'poof');
        this.faxHits++;
        this.sim.emit({ t: 'sfx', n: 'fax', p: [FAX.x, 1, FAX.z] });
        this.sim.emit({ t: 'pop', p: [FAX.x, 2.2, FAX.z], txt: '전송 중…', c: 'info' });
        this.pending.push({ t: 1.4, fn: () => {
          this.sim.emit({ t: 'boss', a: 'fire', from: [FAX.x, 1.8, FAX.z], to: [this.bx, 4.2, this.bz] });
          this.sim.emit({ t: 'sfx', n: 'cannon', p: [FAX.x, 1, FAX.z] });
          this.pending.push({ t: 0.55, fn: () => this.damage(5, { x: this.bx, y: 4.2, z: this.bz + 0.5 }, carriers[0]) });
        } });
      }
    }
  }

  isDone() { return this.dead && this.state === 'dead' && this.st > 4.5; }

  hud() {
    return {
      clock: `${String(Math.floor(this.time / 60)).padStart(2, '0')}:${String(Math.floor(this.time % 60)).padStart(2, '0')}`,
      time: this.time, timeMax: this.timeMax,
      boss: { hp: this.hp, max: this.hpMax },
      money: this.money,
    };
  }
  endSequence() {
    this.playing = false;
    if (!this.dead) { this.say(3, 99); this.sim.emit({ t: 'boss', a: 'win' }); }
  }
  endStep() { return true; }
  results() {
    const win = this.dead;
    const lines = [];
    if (win) {
      lines.push({ label: '밀린 월급 회수', amount: 30000 });
      lines.push({ label: '빨리 끝낸 보너스', amount: Math.round(this.time) * 200 });
      lines.push({ label: '사장님 비상금', amount: 8282 });
      if (this.faxHits) lines.push({ label: '팩스 전송', qty: this.faxHits, amount: 0 });
    } else {
      lines.push({ label: '월급', amount: 0 });
      lines.push({ label: '다음 달에 줄게', amount: 0 });
    }
    const money = lines.reduce((a, l) => a + l.amount, 0);
    this.money = money;
    return { stage: 'boss', pass: win, great: win && this.time > 60, money, lines, final: true, quota: this.hpMax, done: this.hpMax - this.hp };
  }
}

// ───────── 화면 쪽 ─────────
const ringGeo = new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2);
class BossView {
  constructor(ctx, refs) {
    this.ctx = ctx; this.refs = refs;
    this.marks = [];
    this.shots = [];
    this.vac = 0;
  }
  onEvent(ev) {
    if (ev.t !== 'boss') return;
    const ctx = this.ctx;
    if (ev.a === 'mark') {
      const col = ev.k === 'stamp' ? 0xff2a1a : 0xff8a1a;
      const g = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false }));
      const fill = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, depthWrite: false }));
      g.add(ring, fill);
      g.position.set(ev.p[0], 0.04, ev.p[1]);
      g.scale.setScalar(ev.r);
      fill.scale.setScalar(0.01);
      ctx.scene.add(g);
      if (ev.k === 'stamp') {
        const txt = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: signTex('야근', { w: 256, h: 128, bg: 'rgba(0,0,0,0)', fg: '#ff2a1a', border: true, grime: false }), transparent: true, depthWrite: false }));
        txt.position.y = 0.01; g.add(txt);
        txt.scale.setScalar(1 / ev.r * 1.4);
      }
      this.marks.push({ g, fill, t: 0, d: ev.d });
    } else if (ev.a === 'slam') {
      ctx.fx.rings.spawn(ev.p[0], 0, ev.p[1], 3.4, 0xff4a2a, 0.5);
      ctx.fx.dust(ev.p[0], 0, ev.p[1], 26, 2.2, [0.9, 0.85, 0.8]);
      ctx.fx.puff(ev.p[0], 0.4, ev.p[1], 8, [1, 1, 1], 0.8);
    } else if (ev.a === 'fire') {
      const plane = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.6, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.4 }));
      plane.scale.set(1, 1, 0.25);
      ctx.scene.add(plane);
      this.shots.push({ m: plane, t: 0, from: new THREE.Vector3(...ev.from), to: new THREE.Vector3(...ev.to) });
      ctx.fx.puff(ev.from[0], ev.from[1], ev.from[2], 12, [0.9, 0.9, 0.9], 0.8);
    } else if (ev.a === 'vacuum') {
      this.vac = 2.8;
      ctx.hud?.banner('회식 가자~', 'warn');
    } else if (ev.a === 'dead') {
      ctx.hud?.banner('사장님 멘탈 붕괴', '');
    } else if (ev.a === 'money') {
      for (let i = 0; i < 6; i++) setTimeout(() => ctx.fx.confetti((Math.random() - 0.5) * 8, 6, -2 + Math.random() * 4, 50), i * 250);
      ctx.audio?.sfx('coin');
    } else if (ev.a === 'win') {
      ctx.hud?.banner('다음 달에 줄게~', 'warn');
    }
  }
  update(dt, time, hud) {
    for (const m of this.marks) {
      m.t += dt;
      const k = Math.min(1, m.t / m.d);
      m.fill.scale.setScalar(Math.max(0.01, k));
      m.g.children[0].material.opacity = 0.6 + Math.sin(time * 20) * 0.3;
    }
    this.marks = this.marks.filter((m) => {
      if (m.t > m.d + 0.1) { this.ctx.scene.remove(m.g); return false; }
      return true;
    });
    for (const s of this.shots) {
      s.t += dt;
      const k = Math.min(1, s.t / 0.55);
      s.m.position.lerpVectors(s.from, s.to, k);
      s.m.position.y += Math.sin(k * Math.PI) * 2;
      s.m.lookAt(s.to);
      s.m.rotateX(Math.PI / 2);
      if (Math.random() < 0.6) this.ctx.fx.sparks(s.m.position.x, s.m.position.y, s.m.position.z, 2, [1, 1, 1], 1);
    }
    this.shots = this.shots.filter((s) => { if (s.t > 0.6) { this.ctx.scene.remove(s.m); this.ctx.fx.boom(s.to.x, s.to.y - 1, s.to.z + 0.5, 2.5); return false; } return true; });
    if (this.vac > 0) {
      this.vac -= dt;
      if (Math.random() < 0.5) this.ctx.fx.dust((Math.random() - 0.5) * 18, 0, 4 + Math.random() * 2, 1, 0.5);
    }
    if (this.refs.bossLight && hud && hud.boss) {
      const low = hud.boss.hp <= hud.boss.max / 2;
      this.refs.bossLight.intensity = low ? 10 + Math.sin(time * 6) * 6 : 0;
    }
    this.ctx.hud?.bossBar(hud && hud.boss);
  }
  dispose() {
    for (const m of this.marks) this.ctx.scene.remove(m.g);
    for (const s of this.shots) this.ctx.scene.remove(s.m);
    this.ctx.hud?.bossBar(null);
  }
}

export const boss = {
  id: 'boss',
  title: '월급날',
  sub: '본사 옥상 · 사장님 면담',
  boss: '월급날이네요 ^^\n근데 회사 사정이 좀…',
  music: 'boss',
  camera: { bounds: { minX: -2.5, maxX: 2.5, minZ: -3.2, maxZ: 0.5, centerX: 0, centerZ: -2.4, pull: 0.55 }, minDist: 21, maxDist: 25, pitch: 0.7, lift: 1.3 },
  buildStatic,
  createView: (ctx, refs) => new BossView(ctx, refs),
  createLogic: (sim, opts) => new BossLogic(sim, opts),
};
