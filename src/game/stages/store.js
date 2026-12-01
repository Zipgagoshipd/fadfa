import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { defineProp } from '../propdefs.js';
import { NpcEnt } from '../sim.js';
import { defineNpc } from '../view.js';
import { RAPIER } from '../physics.js';
import { GROUPS, G, groups } from '../../config.js';
import { grimeTex, signTex, canvas, toTex, cached } from '../../engine/canvasTex.js';
import { mats, decal } from './common.js';
import { humanoidView, tintCount } from '../npcs.js';
import { mulberry32, clamp, formatWon } from '../../util/math.js';

// ───────── 상품 ─────────
export const ITEMS = [
  { key: 'kimbap', name: '삼각김밥', price: 1300, color: '#e24b3c' },
  { key: 'ramen', name: '컵라면', price: 1500, color: '#d8332a' },
  { key: 'milk', name: '바나나우유', price: 1700, color: '#f2c94c' },
  { key: 'snack', name: '과자', price: 2000, color: '#3c8de6' },
  { key: 'ice', name: '아이스크림', price: 1600, color: '#7ad0f0' },
];
const ITEM_IDX = Object.fromEntries(ITEMS.map((it, i) => [it.key, i]));

function labelTex(text, bg, fg = '#fff', w = 256, h = 128, size = 44) {
  return cached(`lbl:${text}:${bg}`, () => {
    const [c, g] = canvas(w, h);
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, h * 0.62, w, h * 0.08);
    g.fillStyle = fg; g.font = `${size}px "Black Han Sans"`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2);
    return toTex(c);
  });
}

function itemMesh(key) {
  const g = new THREE.Group();
  if (key === 'kimbap') {
    const shape = new THREE.Shape();
    shape.moveTo(-0.13, -0.1); shape.lineTo(0.13, -0.1); shape.lineTo(0, 0.13); shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.07, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
    geo.center();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.25, transparent: true, opacity: 0.95 }));
    const nori = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.11), new THREE.MeshStandardMaterial({ color: 0x1d2a1d, roughness: 0.7 }));
    nori.position.y = -0.04;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.07), new THREE.MeshStandardMaterial({ map: labelTex('참치마요', '#e24b3c'), roughness: 0.5 }));
    lab.position.set(0, 0.0, 0.06);
    g.add(m, nori, lab);
  } else if (key === 'ramen') {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.2, 20), [new THREE.MeshStandardMaterial({ map: labelTex('매운맛', '#d8332a', '#fff', 512, 128, 60), roughness: 0.5 }), new THREE.MeshStandardMaterial({ color: 0xf2f2f2 }), new THREE.MeshStandardMaterial({ color: 0xf2f2f2 })]);
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.012, 20), new THREE.MeshStandardMaterial({ color: 0xd0d0d0, metalness: 0.7, roughness: 0.3 }));
    lid.position.y = 0.106;
    g.add(cup, lid);
  } else if (key === 'milk') {
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.14, 0.2, 0.14, 2, 0.03), new THREE.MeshStandardMaterial({ map: labelTex('바나나', '#f2c94c', '#6b3f12', 256, 128, 48), roughness: 0.4 }));
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0x2a7bd0 }));
    cap.position.y = 0.12;
    g.add(body, cap);
  } else if (key === 'snack') {
    const geo = new RoundedBoxGeometry(0.28, 0.34, 0.1, 3, 0.05);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, p.getZ(i) * (1.4 - Math.abs(y) * 2.5)); }
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: labelTex('감자칩', '#3c8de6', '#ffe14a', 256, 128, 54), roughness: 0.35, metalness: 0.3 }));
    g.add(m);
  } else {
    const bar = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.06, 0.3, 2, 0.02), new THREE.MeshStandardMaterial({ map: labelTex('얼음바', '#7ad0f0', '#173a6b', 256, 128, 50), roughness: 0.3 }));
    const stick = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.01, 0.08), mats.wood());
    stick.position.z = -0.18;
    g.add(bar, stick);
  }
  return g;
}

const ITEM_SIZE = { kimbap: [0.13, 0.11, 0.06], ramen: [0.13, 0.11, 0.13], milk: [0.07, 0.11, 0.07], snack: [0.14, 0.17, 0.07], ice: [0.05, 0.04, 0.16] };
for (const it of ITEMS) {
  defineProp('item_' + it.key, {
    shape: 'box', size: ITEM_SIZE[it.key], mass: 0.7, value: it.price, impact: 'plastic', friction: 0.8,
    build: () => itemMesh(it.key),
  });
}
defineProp('restock', {
  shape: 'box', size: [0.32, 0.24, 0.26], mass: 5, impact: 'box',
  build() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.48, 0.52, 2, 0.03), new THREE.MeshStandardMaterial({ map: signTex('재고', { w: 256, h: 192, bg: '#c99a62', fg: '#5a2d12', border: false, size: 80 }), roughness: 0.9 }));
    g.add(m);
    return g;
  },
});
defineProp('wetsign', {
  shape: 'box', size: [0.2, 0.32, 0.15], mass: 1.2, impact: 'plastic',
  build() {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ map: signTex('미끄럼\n주의', { w: 256, h: 320, bg: '#ffd21f', fg: '#111' }), roughness: 0.5 });
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.62, 0.02), mat);
      p.position.z = s * 0.07; p.rotation.x = s * 0.22; g.add(p);
    }
    return g;
  },
});

// ───────── 손님 / 비둘기 외형 ─────────
const FACE_BY_STATE = ['idle', 'want', 'happy', 'angry', 'shock', 'dizzy'];
const iconCache = {};
function itemIcon(i) {
  if (iconCache[i]) return iconCache[i];
  const it = ITEMS[i];
  const [c, g] = canvas(96, 96);
  g.fillStyle = it.color; g.strokeStyle = '#141414'; g.lineWidth = 5;
  if (it.key === 'kimbap') { g.beginPath(); g.moveTo(14, 78); g.lineTo(82, 78); g.lineTo(48, 14); g.closePath(); g.fillStyle = '#f4f4f0'; g.fill(); g.stroke(); g.fillStyle = '#1d2a1d'; g.fillRect(34, 50, 28, 28); g.strokeRect(34, 50, 28, 28); }
  else if (it.key === 'ramen') { g.beginPath(); g.moveTo(18, 24); g.lineTo(78, 24); g.lineTo(70, 82); g.lineTo(26, 82); g.closePath(); g.fill(); g.stroke(); g.fillStyle = '#ddd'; g.fillRect(14, 16, 68, 10); g.strokeRect(14, 16, 68, 10); }
  else if (it.key === 'milk') { g.fillRect(26, 22, 44, 60); g.strokeRect(26, 22, 44, 60); g.fillStyle = '#2a7bd0'; g.fillRect(38, 10, 20, 12); g.strokeRect(38, 10, 20, 12); }
  else if (it.key === 'snack') { g.beginPath(); g.moveTo(20, 16); g.lineTo(76, 16); g.quadraticCurveTo(86, 48, 76, 82); g.lineTo(20, 82); g.quadraticCurveTo(10, 48, 20, 16); g.fill(); g.stroke(); g.fillStyle = '#ffe14a'; g.beginPath(); g.arc(48, 50, 13, 0, 7); g.fill(); }
  else { g.fillRect(30, 12, 36, 56); g.strokeRect(30, 12, 36, 56); g.fillStyle = '#c8a06a'; g.fillRect(42, 66, 12, 20); g.strokeRect(42, 66, 12, 20); }
  iconCache[i] = c.toDataURL();
  return iconCache[i];
}

defineNpc('customer', {
  build(ctx, ev) {
    let lastWant = -1, lastPat = -1;
    const v = humanoidView(ctx, ev, {
      base: ev.init.base || 'jw', bubble: true, style: 2,
      state(view, st, d) {
        view.setFace(FACE_BY_STATE[d[2]] || 'idle');
        const want = d[3];
        const show = d[5] === 1 && want < ITEMS.length;
        view.bubble.dataset.show = show ? '1' : '0';
        if (show && want !== lastWant) {
          lastWant = want;
          view.bubble.innerHTML = `<img src="${itemIcon(want)}"><span>${ITEMS[want].name}</span><i class="pat"><b></b></i>`;
        }
        if (show && d[4] !== lastPat) {
          lastPat = d[4];
          const b = view.bubble.querySelector('.pat b');
          if (b) { b.style.transform = `scaleX(${d[4] / 255})`; b.style.background = d[4] < 70 ? '#e63a2e' : d[4] < 140 ? '#ffb11a' : '#3fbf6f'; }
          view.bubble.classList.toggle('hurry', d[4] < 70);
        }
        if (d[2] === 3) st.honk = 1; else st.honk = 0;
        st.emote = d[2] === 2 ? 2 : 0;
      },
    });
    return v;
  },
});

// ───────── 정적 배치 ─────────
const ARENA = { minX: -10, maxX: 10, minZ: -6.8, maxZ: 6.8 };
const COUNTER = { x: 6.6, z0: -1.4, z1: 3.9, w: 0.9, h: 1.0 };
const QUEUE = [[5.4, 3.3], [5.4, 2.1], [5.4, 0.9], [5.4, -0.3], [4.3, -0.9], [3.2, -0.9]];
const DOOR = { x: -7.6, z: ARENA.maxZ };
const DISP = [
  { item: 'kimbap', x: -3.8, z: -5.55, w: 3.0, face: 1 },
  { item: 'milk', x: 1.6, z: -5.55, w: 3.0, face: 1 },
  { item: 'ramen', x: -4.0, z: -0.85, w: 3.2, face: 1 },
  { item: 'snack', x: 0.6, z: -0.85, w: 3.2, face: 1 },
  { item: 'ice', x: -5.6, z: 3.3, w: 2.2, face: -1 },
];
const STORAGE = { x: -8.8, z: -4.2 };
// 꺼낼 수 있는 진열대 범위 (실제 선반/냉동고 상자)
const DISP_BOX = DISP.map((d) => (d.item === 'ice' ? { x0: -6.8, x1: -4.4, z0: 3.45, z1: 4.55 }
  : d.z < -5 ? { x0: d.x - d.w / 2, x1: d.x + d.w / 2, z0: -6.8, z1: -5.9 }
    : { x0: d.x - d.w / 2, x1: d.x + d.w / 2, z0: -2.05, z1: -0.95 }));
const WET = { x0: -6, x1: 3.6, z0: -5.2, z1: -3.0 };

function buildStatic(b) {
  const g = b.group;
  const refs = { disp: [] };
  if (g) {
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ARENA.maxX - ARENA.minX + 1, ARENA.maxZ - ARENA.minZ + 1), new THREE.MeshStandardMaterial({ map: grimeTex('storetile', '#d6d2ca', { tiles: 8, tileColor: 'rgba(0,0,0,0.1)', blots: 40, noise: 8, repeat: [5, 3.5] }), roughness: 0.35, metalness: 0.05 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; g.add(floor);
    const outside = new THREE.Mesh(new THREE.PlaneGeometry(80, 60), new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 1 }));
    outside.rotation.x = -Math.PI / 2; outside.position.y = -0.02; g.add(outside);
  }
  b.box(0, -0.5, 0, 80, 1, 60, null);
  const wallMat = g ? new THREE.MeshStandardMaterial({ color: 0xd9d3c7, roughness: 0.85 }) : null;
  const trim = g ? new THREE.MeshStandardMaterial({ color: 0x18b3a4, roughness: 0.6 }) : null;
  b.box(0, 2.2, ARENA.minZ - 0.2, 22, 4.4, 0.4, wallMat);
  b.box(ARENA.minX - 0.2, 1.3, -2.6, 0.4, 2.6, 8.8, wallMat);
  b.box(ARENA.minX - 0.2, 1.3, 4.3, 0.4, 2.6, 5.0, wallMat);
  b.box(ARENA.maxX + 0.2, 1.3, 0, 0.4, 2.6, 14, wallMat);
  b.box(0, 0.06, ARENA.minZ + 0.02, 20, 0.12, 0.06, trim, { collide: false });
  // 남쪽: 유리 (투명, 충돌만) + 출입문 열림
  b.wall(1.5, 2, ARENA.maxZ + 0.2, 17.2, 4, 0.4);
  b.wall(-9.6, 2, ARENA.maxZ + 0.2, 0.8, 4, 0.4);
  if (b.sim) b.sim.addStaticBox(DOOR.x, 2, ARENA.maxZ + 0.3, 1.2, 2, 0.15, { groups: groups(G.STATIC, G.PLAYER) });
  b.wall(0, 6, 0, 30, 1, 20);
  if (g) {
    // 남쪽 유리 프레임 (낮게)
    const frame = mats.darkMetal();
    const sill = new THREE.Mesh(new THREE.BoxGeometry(20.4, 0.35, 0.25), frame);
    sill.position.set(0, 0.17, ARENA.maxZ + 0.15); g.add(sill);
    // 문 매트
    decal(g, signTex('어서오세요', { w: 512, h: 200, bg: '#2b3a55', fg: '#ffffff', border: false, size: 70 }), DOOR.x, 0.012, ARENA.maxZ - 0.8, 2.0, 0.8);
  }
  // 냉장고 벽 (북쪽)
  const fridgeFrame = g ? new THREE.MeshStandardMaterial({ color: 0x2f3338, roughness: 0.4, metalness: 0.6 }) : null;
  b.box(-1, 1.15, ARENA.minZ + 0.45, 13, 2.3, 0.9, fridgeFrame);
  if (g) {
    const [fc, fx] = canvas(1024, 256);
    fx.fillStyle = '#e8f6ff'; fx.fillRect(0, 0, 1024, 256);
    const bottle = ['#e24b3c', '#3fbf6f', '#f2c94c', '#3c8de6', '#ff8a3d', '#c45ad6', '#ffffff'];
    for (let row = 0; row < 3; row++) {
      for (let x = 8; x < 1016; x += 22) {
        fx.fillStyle = bottle[(Math.random() * bottle.length) | 0];
        const bh = 50 + Math.random() * 18;
        fx.fillRect(x, row * 84 + 80 - bh, 16, bh);
      }
      fx.fillStyle = '#9aa7b0'; fx.fillRect(0, row * 84 + 80, 1024, 4);
    }
    for (let i = 1; i < 6; i++) { fx.fillStyle = '#2f3338'; fx.fillRect(i * 170, 0, 6, 256); }
    const ft = toTex(fc);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 2.0), new THREE.MeshStandardMaterial({ map: ft, emissive: 0xffffff, emissiveMap: ft, emissiveIntensity: 0.4, roughness: 0.15, metalness: 0.1 }));
    glass.position.set(-1, 1.2, ARENA.minZ + 0.91); g.add(glass);
    decal(g, signTex('음료 · 유제품', { w: 512, h: 128, bg: '#18b3a4', fg: '#fff', border: false }), -1, 2.55, ARENA.minZ + 0.92, 3, 0.6, [0, 0, 0]);
  }
  // 진열대 (가운데 두 줄)
  const shelfMat = g ? new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.5, metalness: 0.2 }) : null;
  b.box(-1.7, 0.7, -1.5, 8.0, 1.4, 1.1, shelfMat);
  b.box(-1.7, 0.7, 1.4, 6.0, 1.4, 1.0, shelfMat);
  if (g) {
    const prodCols = [0xe24b3c, 0xf2c94c, 0x3c8de6, 0x3fbf6f, 0xff8a3d, 0xc45ad6, 0xf6f1e7];
    const pgeo = new THREE.BoxGeometry(1, 1, 1);
    const pm = new THREE.MeshStandardMaterial({ roughness: 0.5 });
    const inst = new THREE.InstancedMesh(pgeo, pm, 360);
    const m4 = new THREE.Matrix4(); const col = new THREE.Color();
    let n = 0;
    const r = mulberry32(5);
    const fill = (cx, cz, w, d, levels) => {
      for (const lv of levels) for (let x = cx - w / 2 + 0.12; x < cx + w / 2 - 0.12 && n < 360; x += 0.22 + r() * 0.05) {
        for (const side of [-1, 1]) {
          if (n >= 360) break;
          const hh = 0.14 + r() * 0.16;
          m4.makeScale(0.17, hh, 0.18);
          m4.setPosition(x, lv + hh / 2, cz + side * (d / 2 - 0.12));
          inst.setMatrixAt(n, m4); inst.setColorAt(n, col.setHex(prodCols[(r() * prodCols.length) | 0])); n++;
        }
      }
    };
    fill(-1.7, -1.5, 8.0, 1.1, [1.4]);
    fill(-1.7, 1.4, 6.0, 1.0, [1.4]);
    inst.count = n; inst.castShadow = true; inst.receiveShadow = true;
    g.add(inst);
  }
  // 아이스크림 냉동고
  const freezer = g ? new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 }) : null;
  b.box(-5.6, 0.45, 4.0, 2.4, 0.9, 1.1, freezer);
  if (g) {
    const glassTop = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.95), new THREE.MeshStandardMaterial({ color: 0x9fdcff, emissive: 0x7ad0f0, emissiveIntensity: 0.6, roughness: 0.05, transparent: true, opacity: 0.85 }));
    glassTop.rotation.x = -Math.PI / 2; glassTop.position.set(-5.6, 0.91, 4.0); g.add(glassTop);
    decal(g, signTex('아이스크림', { w: 512, h: 128, bg: '#2a6fd0', fg: '#fff', border: false }), -5.6, 0.5, 4.56, 1.6, 0.4, [0, 0, 0]);
  }
  // 계산대
  const counterMat = g ? new THREE.MeshStandardMaterial({ map: grimeTex('counterwood', '#b88a5a', { planks: 6, noise: 10 }), roughness: 0.6 }) : null;
  const cz = (COUNTER.z0 + COUNTER.z1) / 2, cl = COUNTER.z1 - COUNTER.z0;
  b.box(COUNTER.x, COUNTER.h / 2, cz, COUNTER.w, COUNTER.h, cl, counterMat);
  if (g) {
    const top = new THREE.Mesh(new THREE.BoxGeometry(COUNTER.w + 0.12, 0.05, cl + 0.12), new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.3 }));
    top.position.set(COUNTER.x, COUNTER.h + 0.025, cz); top.receiveShadow = true; g.add(top);
    const reg = new THREE.Group();
    const regBody = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.25, 0.45, 2, 0.04), mats.darkMetal());
    regBody.position.y = 0.13; reg.add(regBody);
    const scr = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.4), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x2a8f5a, emissiveIntensity: 0.8 }));
    scr.position.set(0.15, 0.38, 0); scr.rotation.z = 0.3; reg.add(scr);
    reg.position.set(COUNTER.x + 0.1, COUNTER.h + 0.05, COUNTER.z0 + 0.4);
    g.add(reg);
    decal(g, signTex('계산', { w: 256, h: 128, bg: '#e8323a', fg: '#fff', border: false }), COUNTER.x - COUNTER.w / 2 - 0.01, 0.6, COUNTER.z0 + 0.5, 0.8, 0.4, [0, -Math.PI / 2, 0]);
    // 담배/영수증 선반 (벽)
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.4, 4.6), new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.5 }));
    rack.position.set(ARENA.maxX - 0.15, 1.7, 1.2); g.add(rack);
    // 포스터
    decal(g, signTex('1+1\n하나 사면 하나 더 사야 함', { w: 512, h: 384, bg: '#ffe14a', fg: '#d81f1f', size: 56 }), ARENA.maxX - 0.03, 1.8, -4.5, 1.6, 1.2, [0, -Math.PI / 2, 0]);
    decal(g, signTex('알바 구함\n(지금 그쪽)', { w: 512, h: 384, bg: '#ffffff', fg: '#141414', size: 60 }), ARENA.minX + 0.03, 1.7, 1.5, 1.4, 1.05, [0, Math.PI / 2, 0]);
  }
  // 창고 (재고 상자 더미)
  if (g) {
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.2), new THREE.MeshStandardMaterial({ color: 0x5b6470, roughness: 0.6 }));
    door.position.set(ARENA.minX + 0.02, 1.1, -5.4); door.rotation.y = Math.PI / 2; g.add(door);
    decal(g, signTex('창고', { w: 256, h: 128, bg: '#141414', fg: '#ffd21f', border: false }), ARENA.minX + 0.04, 2.45, -5.4, 0.8, 0.4, [0, Math.PI / 2, 0]);
    const pal = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.14, 1.1), mats.wood());
    pal.position.set(STORAGE.x, 0.07, STORAGE.z); g.add(pal);
    const crate = new THREE.MeshStandardMaterial({ map: signTex('재고', { w: 256, h: 192, bg: '#c99a62', fg: '#5a2d12', border: false, size: 80 }), roughness: 0.9 });
    for (const [x, y, z] of [[-0.3, 0.38, -0.25], [0.32, 0.38, -0.22], [-0.28, 0.38, 0.28], [0.3, 0.38, 0.27], [0, 0.86, 0]]) {
      const c = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.48, 0.5, 2, 0.03), crate);
      c.position.set(STORAGE.x + x, y, STORAGE.z + z); c.castShadow = true; g.add(c);
    }
  }
  b.wall(STORAGE.x, 0.55, STORAGE.z, 1.3, 1.1, 1.1);
  // 진열 표지 + 품절 표시
  if (g) {
    for (const d of DISP) {
      const it = ITEMS[ITEM_IDX[d.item]];
      const tag = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.34), new THREE.MeshStandardMaterial({ map: signTex(it.name, { w: 512, h: 128, bg: it.color, fg: '#fff', border: false }), roughness: 0.5 }));
      const y = d.item === 'ice' ? 0.95 : d.z < -5 ? 2.25 : 1.6;
      tag.position.set(d.x, y, d.z + (d.item === 'ice' ? 0 : -0.02));
      if (d.item === 'ice') { tag.position.set(d.x, 1.3, 3.4); }
      g.add(tag);
      const sold = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.5), new THREE.MeshStandardMaterial({ map: signTex('품절', { w: 256, h: 128, bg: '#e8323a', fg: '#fff', border: false }), roughness: 0.5, transparent: true }));
      sold.position.copy(tag.position).add(new THREE.Vector3(0, 0.5, 0.05));
      sold.visible = false;
      sold.userData.dynamic = true;
      g.add(sold);
      refs.disp.push({ sold, tag });
    }
  }
  // 조명 (형광등 느낌)
  if (g) {
    g.add(new THREE.HemisphereLight(0xeef4ff, 0x77716a, 0.95));
    const sun = new THREE.DirectionalLight(0xffffff, 1.05);
    sun.position.set(-5, 16, 8); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -13; sc.right = 13; sc.top = 10; sc.bottom = -10; sc.far = 40;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    g.add(sun);

    // 바닥 물기 (이벤트)
    const wet = new THREE.Mesh(new THREE.PlaneGeometry(WET.x1 - WET.x0, WET.z1 - WET.z0), new THREE.MeshStandardMaterial({ color: 0x8fc9ff, transparent: true, opacity: 0.0, roughness: 0.02, metalness: 0.4, depthWrite: false }));
    wet.rotation.x = -Math.PI / 2; wet.position.set((WET.x0 + WET.x1) / 2, 0.01, (WET.z0 + WET.z1) / 2);
    wet.userData.dynamic = true;
    g.add(wet);
    refs.wet = wet;
  }
  return refs;
}

// ───────── 손님 (호스트) ─────────
const PATIENCE = 38;
class Customer extends NpcEnt {
  constructor(sim, logic, pos, want, tint, base) {
    super(sim, 'customer', pos, { init: { tint, base }, grabbable: true, half: 0.5, r: 0.28, mass: 60, hh: 0.8, radius: 0.3 });
    this.logic = logic;
    this.want = want;
    this.st = 'enter';
    this.d = [0, 255, 255, 0]; // 얼굴, 원하는 상품, 인내심, 말풍선
    this.pat = PATIENCE * (logic.n <= 1 ? 1.35 : 1);
    this.patMax = this.pat;
    this.wait = 0;
    this.yaw = Math.PI;
    this.spot = -1;
    this.t = 0;
  }
  onPicked() {
    this.prevSt = this.st === 'held' ? this.prevSt : this.st;
    this.st = 'held';
    this.logic.leaveQueue(this);
    this.sim.emit({ t: 'voice', id: this.id, v: 'yelp' });
  }
  onReleased(p, mode) {
    const leaving = this.done || this.prevSt === 'leaveHappy' || this.prevSt === 'leaveAngry' || this.prevSt === 'thrown';
    this.t = 0;
    if (leaving) {
      // 나가던 손님: 내려놔도 던져도 계속 나감 (문밖으로 던지면 바로 퇴장)
      this.st = mode === 'throw' ? 'thrown' : (this.prevSt === 'leaveHappy' ? 'leaveHappy' : 'leaveAngry');
      if (this.st === 'leaveHappy') this.t = 2;
      return;
    }
    this.st = 'thrown';
    if (mode === 'throw') this.logic.customerThrown(this);
    else this.logic.customerThrown(this, true);
  }
  // 나가는 중엔 다른 손님이랑 안 부딪힘 (문 앞 정체 방지)
  setLeaving(on) {
    if (this.leavingGroups === on) return;
    this.leavingGroups = on;
    this.baseGroups = on ? groups(G.NPC, G.STATIC | G.PLAYER | G.PROP) : GROUPS.npc;
    if (!this.heldBy) this.collider.setCollisionGroups(this.baseGroups);
  }
  preStep(dt) {
    super.preStep(dt);
    if (!this.body || this.heldBy) return;
    this.t += dt;
    const L = this.logic;
    const d = this.d;
    if (this.st === 'enter') {
      d[0] = 0; d[3] = 0;
      if (this.walkTo(DOOR.x, ARENA.maxZ - 1.6, 2.4, dt, 0.4)) { this.st = 'queue'; L.joinQueue(this); }
    } else if (this.st === 'queue' || this.st === 'wait') {
      const q = QUEUE[Math.min(this.spot, QUEUE.length - 1)] || QUEUE[QUEUE.length - 1];
      const arrived = this.walkTo(q[0], q[1], 2.4, dt, 0.25);
      if (arrived) { this.st = 'wait'; this.faceTo(Math.PI / 2, dt, 6); }
      d[3] = 1; d[1] = this.want;
      this.wait += dt;
      this.pat -= dt * (L.playing ? 1 : 0);
      d[2] = Math.round(clamp(this.pat / this.patMax, 0, 1) * 255);
      d[0] = this.pat < this.patMax * 0.28 ? 4 : 1;
      if (this.pat <= 0) { L.customerAngry(this); }
    } else if (this.st === 'thrown') {
      d[0] = 5; d[3] = 0;
      this.done = true;
      const v = this.body.linvel();
      const tp = this.body.translation();
      if (tp.z > ARENA.maxZ + 0.6 || tp.y < -3) { this.sim.despawn(this, 'poof'); return; }
      if (this.t > 1.2 && Math.hypot(v.x, v.y, v.z) < 1) { this.st = 'leaveAngry'; this.t = 0; }
    } else if (this.st === 'leaveHappy' || this.st === 'leaveAngry') {
      d[0] = this.st === 'leaveHappy' ? 2 : 3; d[3] = 0;
      this.done = true;
      this.setLeaving(true);
      if (this.t < 1.0 && this.st === 'leaveHappy') { this.body.setLinvel({ x: 0, y: this.body.linvel().y, z: 0 }, true); return; }
      const sp = this.st === 'leaveAngry' ? 3.6 : 2.6;
      const tp = this.body.translation();
      // 문 앞까지 간 다음 밖으로. 도착 판정 없이 계속 걸음
      const atDoor = Math.abs(tp.x - DOOR.x) < 0.75 && tp.z > ARENA.maxZ - 2.0;
      if (atDoor) this.walkTo(DOOR.x, ARENA.maxZ + 4, sp, dt, 0.01);
      else this.walkTo(DOOR.x, ARENA.maxZ - 0.9, sp, dt, 0.01);
      if (tp.z > ARENA.maxZ + 1.6) { this.sim.despawn(this); return; }
      // 끼어서 못 움직이면 정리
      this.stuckT = (this.stuckT || 0) + dt;
      if (this.stuckT > 1.5) {
        const moved = this.lastP ? Math.hypot(tp.x - this.lastP.x, tp.z - this.lastP.z) : 1;
        this.lastP = { x: tp.x, z: tp.z };
        this.stuckT = 0;
        this.stuckN = moved < 0.25 ? (this.stuckN || 0) + 1 : 0;
        if (this.stuckN >= 3) { this.sim.despawn(this, 'poof'); return; }
      }
      if (this.t > 25) this.sim.despawn(this, 'poof');
    }
    // 화난 손님은 길막하는 사람을 밀쳐냄
  }
}

class Pigeon extends NpcEnt {
  constructor(sim, logic, pos) {
    super(sim, 'pigeon', pos, { grabbable: true, animal: true, half: 0.05, r: 0.16, mass: 1.2, hh: 0.2, radius: 0.2, linDamp: 0.5 });
    this.logic = logic;
    this.st = 'fly';
    this.target = null;
    this.t = 0;
    this.life = 22;
    this.d = [0, 0, 0];
    this.body.setGravityScale(0, true);
    this.grounded = false;
    this.impactSound = 'soft';
  }
  onPicked() { this.st = 'held'; this.sim.emit({ t: 'sfx', n: 'flap', p: [this.cur.x, this.cur.y, this.cur.z] }); if (this.target) this.target = null; }
  onReleased() { this.st = 'stunned'; this.t = 0; this.body.setGravityScale(1, true); }
  preStep(dt) {
    super.preStep(dt);
    if (!this.body || this.heldBy) return;
    this.t += dt; this.life -= dt;
    const t = this.body.translation();
    const L = this.logic;
    this.grounded = t.y < 0.35;
    this.d[0] = this.st === 'peck' ? 1 : this.grounded ? 0 : 2;
    if (this.st === 'stunned') {
      if (t.z > ARENA.maxZ + 0.3 || t.x < ARENA.minX || t.x > ARENA.maxX) { L.pigeonOut(this); return; }
      if (this.t > 1.4) { this.st = 'fly'; this.body.setGravityScale(0, true); }
      return;
    }
    if (this.life <= 0 && this.st !== 'leave') this.st = 'leave';
    const fly = (x, y, z, sp) => {
      const v = this.body.linvel();
      const dx = x - t.x, dy = y - t.y, dz = z - t.z;
      const d = Math.hypot(dx, dy, dz) || 1;
      const k = Math.min(1, 4 * dt);
      this.body.setLinvel({ x: v.x + (dx / d * sp - v.x) * k, y: v.y + (dy / d * sp - v.y) * k, z: v.z + (dz / d * sp - v.z) * k }, true);
      if (Math.hypot(dx, dz) > 0.2) this.faceTo(Math.atan2(dx, dz), dt, 8);
      return d;
    };
    if (this.st === 'fly') {
      if (t.z > ARENA.maxZ - 0.6) { fly(DOOR.x, 1.9, ARENA.maxZ - 1.4, 4.5); return; }
      if (!this.target || !this.target.alive || this.target.heldBy) this.target = L.pickPigeonTarget(this);
      if (!this.target) { fly(t.x + Math.sin(this.t) * 2, 1.8, t.z + Math.cos(this.t * 0.7) * 2, 3); return; }
      const tt = this.target.body.translation();
      const d = fly(tt.x, tt.y + 0.25, tt.z, 4.5);
      if (d < 0.45) { this.st = 'peck'; this.t = 0; }
    } else if (this.st === 'peck') {
      this.body.setLinvel({ x: 0, y: -0.5, z: 0 }, true);
      if (!this.target || !this.target.alive || this.target.heldBy) { this.st = 'fly'; return; }
      if (this.t > 1.1) { L.pigeonSteal(this, this.target); this.st = 'leave'; this.target = null; }
    } else if (this.st === 'leave') {
      const nearDoor = Math.abs(t.x - DOOR.x) < 1.2;
      const d = nearDoor ? fly(DOOR.x, 2.2, ARENA.maxZ + 4, 5.5) : fly(DOOR.x, 2.0, ARENA.maxZ - 1.2, 5);
      if (t.z > ARENA.maxZ + 3) this.sim.despawn(this);
    }
  }
}

class StoreLogic {
  constructor(sim, opts) {
    this.sim = sim;
    this.n = opts.players;
    this.rand = mulberry32(opts.seed || 3);
    this.quota = [0, 11, 12, 15, 18, 21][this.n] || 12; // 혼자는 손님이 몰리지 않아서 목표 조금 높게
    this.timeMax = 150;
    this.time = this.timeMax;
    this.money = 0;
    this.served = 0;
    this.servedValue = 0;
    this.tips = 0;
    this.angry = 0;
    this.thrown = 0;
    this.stolen = 0;
    this.pigeonsOut = 0;
    this.queue = [];
    this.stock = DISP.map(() => 6);
    this.custT = 2;
    this.pigeonT = 32;
    this.wetT = 45; this.wetOn = 0; this.wetLeft = 0;
    this.playing = false;
    const props = [['chair', 8.6, 5.0], ['bucket', 8.8, -5.6], ['cone', -2, 5.6]];
    for (const [m, x, z] of props) sim.spawnProp(m, { x, y: 0.5, z }, { yaw: this.rand() * 6 });
    for (let i = 0; i < 2; i++) sim.spawnProp('restock', { x: STORAGE.x + 1.1, y: 0.4 + i * 0.5, z: STORAGE.z + 1.2 });
  }
  spawnPoints(n) { const pts = []; for (let i = 0; i < n; i++) pts.push({ x: 2.6 + (i % 3) * 1.1, y: 0, z: 4.2 + Math.floor(i / 3) * 1.1, yaw: Math.PI }); return pts; }
  respawnPoint() { return { x: 2, y: 0, z: 4 }; }
  start() { this.playing = true; this.spawnCustomer(); }

  spawnCustomer() {
    if (this.queue.length >= QUEUE.length) return;
    let alive = 0;
    for (const e of this.sim.entities.values()) if (e.model === 'customer' && !e.done) alive++;
    if (alive >= QUEUE.length + 1) return;
    const want = (this.rand() * ITEMS.length) | 0;
    const c = new Customer(this.sim, this, { x: DOOR.x, y: 0.85, z: ARENA.maxZ + 2.2 }, want, (this.rand() * tintCount) | 0, this.rand() < 0.5 ? 'jw' : 'chichi');
    this.sim.add(c);
    this.sim.emit({ t: 'sfx', n: 'doorbell', p: [DOOR.x, 1, ARENA.maxZ] });
  }
  joinQueue(c) { if (!this.queue.includes(c)) this.queue.push(c); this.reindex(); }
  leaveQueue(c) { this.queue = this.queue.filter((q) => q !== c); this.reindex(); }
  reindex() { this.queue.forEach((c, i) => { c.spot = i; }); }

  customerAngry(c) {
    this.leaveQueue(c);
    c.st = 'leaveAngry'; c.t = 0; c.done = true;
    this.angry++;
    this.money -= 2000;
    const t = c.body.translation();
    this.pop(t, '-2,000', 'bad');
    this.sim.emit({ t: 'voice', id: c.id, v: 'scream' });
    this.sim.emit({ t: 'store', a: 'angry', p: [t.x, t.y + 1.2, t.z] });
  }
  customerThrown(c, gentle) {
    if (gentle) { c.st = 'queue'; this.joinQueue(c); return; }
    this.thrown++;
    this.money -= 3000;
    const t = c.body.translation();
    this.pop(t, '-3,000', 'bad');
    this.sim.emit({ t: 'sfx', n: 'clown', p: [t.x, t.y, t.z] });
  }
  pop(t, txt, cls) { this.sim.emit({ t: 'pop', p: [t.x, t.y + 1.0, t.z], txt, c: cls }); }

  // 플레이어 앞 진열대 번호 (없으면 -1)
  dispAt(p, reach = 0.95) {
    const t = p.body.translation();
    const f = this.sim.facing(p);
    let best = -1, bd = 1e9;
    for (let i = 0; i < DISP_BOX.length; i++) {
      const b = DISP_BOX[i];
      const cx = clamp(t.x, b.x0, b.x1), cz = clamp(t.z, b.z0, b.z1);
      const dx = cx - t.x, dz = cz - t.z, d = Math.hypot(dx, dz);
      if (d > reach) continue;
      if (d > 0.45 && (dx * f.x + dz * f.z) / d < -0.15) continue;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  preferEmpty(p) { return this.dispAt(p, 0.8) >= 0; }

  // 들고 있는 상품은 꾹 눌러서 손님한테 건넬 수 있음
  canGive(p, e) { return e.item !== undefined && e.kind === 'prop'; }
  give(p, e) {
    const t = p.body.translation();
    let best = null, bd = 1e9;
    for (const c of this.queue) {
      if (c.heldBy || !c.body || !c.alive) continue;
      const ct = c.body.translation();
      const d = Math.hypot(ct.x - t.x, ct.z - t.z);
      if (d > 3.1) continue;
      const score = d + (c.want === e.item ? 0 : 10);
      if (score < bd) { bd = score; best = c; }
    }
    if (!best) return 'place';
    if (best.want !== e.item) {
      const ct = best.body.translation();
      this.sim.emit({ t: 'pop', p: [ct.x, ct.y + 1.3, ct.z], txt: '이거 말고요', c: 'honk' });
      this.sim.emit({ t: 'sfx', n: 'buzz', p: [ct.x, ct.y, ct.z], v: 0.5 });
      return 'keep';
    }
    p.holding = null;
    e.heldBy = null;
    e.thrownBy = p;
    p.throwSeq++;
    this.serve(best, e);
    return 'ok';
  }

  // 빈손으로 잡기 → 진열대/창고에서 꺼내기
  onGrabEmpty(p) {
    const t = p.body.translation();
    // 창고
    if (Math.hypot(t.x - STORAGE.x, t.z - STORAGE.z) < 1.7) {
      const e = this.sim.spawnProp('restock', { x: t.x, y: t.y + 1.3, z: t.z });
      this.sim.pickUp(p, e);
      return true;
    }
    const di = this.dispAt(p);
    for (let i = 0; i < DISP.length; i++) {
      const d = DISP[i];
      if (i !== di) continue;
      if (this.stock[i] <= 0) { this.sim.emit({ t: 'sfx', n: 'buzz', p: [t.x, t.y, t.z], v: 0.4 }); this.sim.emit({ t: 'pop', p: [t.x, t.y + 1.4, t.z], txt: '품절', c: 'info' }); return true; }
      this.stock[i]--;
      if (this.stock[i] <= 0) this.sim.emit({ t: 'store', a: 'stock', i, v: 0 });
      const e = this.sim.spawnProp('item_' + d.item, { x: t.x, y: t.y + 1.2, z: t.z });
      e.item = ITEM_IDX[d.item];
      e.giveable = true;
      this.sim.pickUp(p, e);
      return true;
    }
    return false;
  }

  aimTargets(p, e) {
    if (e.model === 'pigeon') return [{ x: DOOR.x, y: 1.2, z: ARENA.maxZ + 1.5, max: 16 }];
    if (e.item !== undefined) {
      const t = p.body.translation();
      return [{ x: COUNTER.x, y: COUNTER.h + 0.2, z: clamp(t.z, COUNTER.z0 + 0.3, COUNTER.z1 - 0.3) }];
    }
    if (e.model === 'restock') return DISP.map((d) => ({ x: d.x, y: d.z < -5 ? 1.2 : 1.6, z: d.item === 'ice' ? 4.0 : d.z < -5 ? d.z - 0.2 : -1.5 }));
    return null;
  }

  pickPigeonTarget(pg) {
    let best = null, bd = 1e9;
    const t = pg.body.translation();
    for (const e of this.sim.entities.values()) {
      if (e.kind !== 'prop' || e.heldBy || e.item === undefined || !e.alive) continue;
      if (this.sim.entities.size && [...this.sim.entities.values()].some((o) => o !== pg && o.target === e)) continue;
      const et = e.body.translation();
      const d = Math.hypot(et.x - t.x, et.z - t.z);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }
  pigeonSteal(pg, item) {
    if (!item.alive) return;
    const t = item.body.translation();
    this.stolen++;
    this.money -= 1000;
    this.pop(t, '-1,000', 'bad');
    this.sim.emit({ t: 'sfx', n: 'coo', p: [t.x, t.y, t.z] });
    this.sim.despawn(item, 'poof');
  }
  pigeonOut(pg) {
    const t = pg.body.translation();
    this.pigeonsOut++;
    this.money += 1000;
    this.pop(t, '+1,000', 'good');
    this.sim.emit({ t: 'sfx', n: 'ding', p: [t.x, t.y, t.z] });
    this.sim.despawn(pg, 'poof');
  }

  preStep(dt) {
    if (!this.playing) return;
    // 손님
    this.custT -= dt;
    const interval = (this.n <= 1 ? 9 : this.n === 2 ? 7.2 : 6) * (1 - (1 - this.time / this.timeMax) * 0.3);
    if (this.custT <= 0) { this.custT = interval * (0.75 + this.rand() * 0.5); this.spawnCustomer(); }
    // 비둘기
    this.pigeonT -= dt;
    if (this.pigeonT <= 0) {
      this.pigeonT = 34 + this.rand() * 14;
      const k = 2 + ((this.rand() * 2) | 0);
      for (let i = 0; i < k; i++) this.sim.add(new Pigeon(this.sim, this, { x: DOOR.x + (i - 1) * 0.6, y: 2.2, z: ARENA.maxZ + 3 + i }));
      this.sim.emit({ t: 'store', a: 'pigeon' });
    }
    // 물청소
    this.wetT -= dt;
    if (this.wetT <= 0 && !this.wetOn) {
      this.wetOn = 1; this.wetLeft = 16;
      this.sign = this.sim.spawnProp('wetsign', { x: (WET.x0 + WET.x1) / 2, y: 0.5, z: WET.z1 + 0.3 });
      this.sim.emit({ t: 'store', a: 'wet', on: 1 });
    }
    if (this.wetOn) {
      this.wetLeft -= dt;
      if (this.wetLeft <= 0) { this.wetOn = 0; this.wetT = 40 + this.rand() * 15; this.sim.emit({ t: 'store', a: 'wet', on: 0 }); if (this.sign && this.sign.alive) this.sim.despawn(this.sign, 'poof'); }
    }
    for (const p of this.sim.players) {
      const t = p.body.translation();
      const wet = this.wetOn && t.x > WET.x0 && t.x < WET.x1 && t.z > WET.z0 && t.z < WET.z1;
      p.traction = wet ? 0.08 : 1;
    }
  }

  postStep() {
    const sim = this.sim;
    for (const e of [...sim.entities.values()]) {
      if (!e.alive || !e.body) continue;
      const t = e.body.translation();
      // 계산대 위 상품 → 손님
      if (e.kind === 'prop' && e.item !== undefined && !e.heldBy) {
        const onCounter = Math.abs(t.x - COUNTER.x) < COUNTER.w / 2 + 0.35 && t.z > COUNTER.z0 - 0.2 && t.z < COUNTER.z1 + 0.2 && t.y > COUNTER.h - 0.1;
        const nearCust = !onCounter && this.queue.find((c) => c.st === 'wait' && Math.hypot(c.body.translation().x - t.x, c.body.translation().z - t.z) < 0.9 && c.want === e.item);
        if (onCounter || nearCust) {
          const c = nearCust || this.queue.filter((q) => q.st === 'wait' && q.want === e.item).sort((a, b) => b.wait - a.wait)[0];
          if (c) this.serve(c, e);
        }
      }
      // 재고 상자 → 진열대
      if (e.kind === 'prop' && e.model === 'restock' && !e.heldBy) {
        for (let i = 0; i < DISP.length; i++) {
          const d = DISP[i];
          const dz = d.item === 'ice' ? 4.0 : d.z < -5 ? d.z - 0.3 : -1.5;
          if (Math.abs(t.x - d.x) < d.w / 2 + 0.2 && Math.abs(t.z - dz) < 1.25 && this.stock[i] < 6) {
            this.stock[i] = 6;
            sim.emit({ t: 'store', a: 'stock', i, v: 6 });
            sim.emit({ t: 'sfx', n: 'ding', p: [t.x, t.y, t.z], v: 0.6 });
            this.pop(t, '채움', 'info');
            sim.despawn(e, 'box');
            break;
          }
        }
      }
    }
  }

  serve(c, item) {
    const t = c.body.translation();
    const it = ITEMS[c.want];
    const tip = c.pat > c.patMax * 0.6 ? 500 : 0;
    this.served++;
    this.servedValue += it.price;
    this.tips += tip;
    this.money += it.price + tip;
    this.pop(t, '+' + formatWon(it.price + tip), 'good');
    this.sim.emit({ t: 'sfx', n: 'register', p: [t.x, t.y, t.z] });
    if (item.thrownBy && item.thrownBy.stats) item.thrownBy.stats.delivered++;
    this.sim.despawn(item, 'poof');
    this.leaveQueue(c);
    c.st = 'leaveHappy'; c.t = 0;
    this.sim.emit({ t: 'voice', id: c.id, v: 'laugh' });
  }

  hud() {
    const k = 1 - this.time / this.timeMax;
    const mins = 23 * 60 + Math.floor(k * 7 * 60);
    return {
      clock: `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`,
      time: this.time, timeMax: this.timeMax,
      goal: { label: '응대', cur: this.served, max: this.quota, unit: '명' },
      money: this.money,
    };
  }
  endSequence() {
    this.playing = false;
    for (const c of this.queue) { c.st = 'leaveAngry'; c.t = 0; }
    this.queue = [];
    this.sim.emit({ t: 'store', a: 'close' });
  }
  endStep(dt) { return true; }
  results() {
    const pass = this.served >= this.quota;
    const lines = [{ label: '손님 응대', qty: this.served, amount: this.servedValue }];
    if (this.tips) lines.push({ label: '빠른 응대 팁', amount: this.tips });
    if (this.pigeonsOut) lines.push({ label: '비둘기 퇴치', qty: this.pigeonsOut, amount: this.pigeonsOut * 1000 });
    if (this.angry) lines.push({ label: '컴플레인', qty: this.angry, amount: -this.angry * 2000 });
    if (this.thrown) lines.push({ label: '손님 투척', qty: this.thrown, amount: -this.thrown * 3000 });
    if (this.stolen) lines.push({ label: '비둘기 절도', qty: this.stolen, amount: -this.stolen * 1000 });
    return { stage: 'store', pass, great: this.served >= Math.ceil(this.quota * 1.35), money: this.money, lines, quota: this.quota, done: this.served };
  }
}

class StoreView {
  constructor(ctx, refs) { this.ctx = ctx; this.refs = refs; this.wet = 0; this.wetTarget = 0; }
  onEvent(ev) {
    if (ev.t !== 'store') return;
    if (ev.a === 'stock' && this.refs.disp[ev.i]) this.refs.disp[ev.i].sold.visible = ev.v <= 0;
    if (ev.a === 'pigeon') { this.ctx.hud?.banner('비둘기 출현', 'warn'); this.ctx.audio?.sfx('flap', { vol: 0.8 }); }
    if (ev.a === 'wet') { this.wetTarget = ev.on ? 0.45 : 0; if (ev.on) this.ctx.hud?.banner('바닥 물청소 중', ''); }
    if (ev.a === 'angry' && ev.p) this.ctx.fx.popup(ev.p[0], ev.p[1] + 0.6, ev.p[2], ['아 진짜', '장난함?', '사장 나와', '여기 별로네'][(Math.random() * 4) | 0], 'honk');
  }
  update(dt) {
    this.wet += (this.wetTarget - this.wet) * Math.min(1, dt * 3);
    if (this.refs.wet) this.refs.wet.material.opacity = this.wet;
  }
  dispose() {}
}

export const store = {
  id: 'store',
  title: '편의점',
  sub: '몬스터마트 · 야간 알바',
  boss: '손님 오면 알아서 잘~\n물건은 손님 앞에서 꾹 눌러서 건네요\n비둘기 들어오면 내보내고',
  music: 'store',
  camera: { bounds: { minX: -2.5, maxX: 2.5, minZ: -1.5, maxZ: 1.5, centerX: 0, centerZ: 0, pull: 0.3 }, minDist: 16, maxDist: 21, pitch: 0.95 },
  buildStatic,
  createView: (ctx, refs) => new StoreView(ctx, refs),
  createLogic: (sim, opts) => new StoreLogic(sim, opts),
};
