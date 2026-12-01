import * as THREE from 'three';
import { Parts, vcMat, hash3, mix, place, paint } from './shapes.js';
import { COS_BY_ID, SLOTS } from './catalog.js';

// ───────── 캐릭터 치수 (모델 원래 단위, 렌더 실루엣으로 잰 값) ─────────
// 머리: 꼭대기 1.345, 타원체 중심 hcy, 반지름 hrx(좌우) hry(위아래) hrz(앞뒤)
// 몸통 단면: y = 0.6 ~ 1.1 (0.05 간격) 좌우 반폭 rx, 앞 zF, 뒤 zB
const BASE = {
  top: 1.345, hcy: 1.247, hry: 0.1, hrx: 0.08, hrz: 0.098, hcz: 0.032,
  eyeY: 1.23, faceZ: 0.126, noseY: 1.2, noseZ: 0.135, mouthY: 1.168, mouthZ: 0.122, chinY: 1.152,
  shoulderY: 1.085, glasses: false, glassesZ: 0,
};
const CHAR = {
  chichi: {
    hrx: 0.086, hrz: 0.102, faceZ: 0.133, noseZ: 0.138, mouthZ: 0.128, glasses: true, glassesZ: 0.133,
    rx: [0.147, 0.135, 0.135, 0.13, 0.128, 0.128, 0.13, 0.142, 0.155, 0.17, 0.1],
    zF: [0.11, 0.095, 0.11, 0.11, 0.11, 0.11, 0.113, 0.115, 0.1, 0.075, 0.068],
    zB: [-0.063, -0.083, -0.087, -0.08, -0.07, -0.07, -0.07, -0.072, -0.077, -0.07, -0.045],
  },
  jeong: {
    hrx: 0.073, hrz: 0.092, hcz: 0.031, faceZ: 0.121, noseY: 1.19, noseZ: 0.123, mouthZ: 0.117,
    rx: [0.142, 0.135, 0.14, 0.125, 0.122, 0.128, 0.133, 0.138, 0.15, 0.17, 0.098],
    zF: [0.11, 0.098, 0.117, 0.115, 0.122, 0.125, 0.13, 0.125, 0.113, 0.087, 0.058],
    zB: [-0.063, -0.08, -0.085, -0.077, -0.083, -0.077, -0.08, -0.08, -0.077, -0.07, -0.05],
  },
  jw: {
    hrx: 0.071, hrz: 0.096, hcz: 0.03, eyeY: 1.224, faceZ: 0.126, noseZ: 0.147, mouthZ: 0.132, glasses: true, glassesZ: 0.14,
    rx: [0.147, 0.138, 0.138, 0.133, 0.13, 0.13, 0.133, 0.142, 0.155, 0.17, 0.09],
    zF: [0.11, 0.1, 0.113, 0.115, 0.115, 0.115, 0.117, 0.117, 0.1, 0.072, 0.077],
    zB: [-0.068, -0.085, -0.09, -0.083, -0.072, -0.07, -0.072, -0.075, -0.077, -0.07, -0.043],
  },
  pig: {
    hrx: 0.09, hrz: 0.098, hcz: 0.033, eyeY: 1.221, faceZ: 0.128, noseZ: 0.13, mouthZ: 0.123, glasses: true, glassesZ: 0.128,
    rx: [0.18, 0.185, 0.19, 0.172, 0.168, 0.165, 0.16, 0.16, 0.17, 0.19, 0.107],
    zF: [0.122, 0.15, 0.212, 0.237, 0.237, 0.2, 0.168, 0.15, 0.135, 0.102, 0.07],
    zB: [-0.107, -0.12, -0.122, -0.117, -0.115, -0.113, -0.107, -0.105, -0.102, -0.092, -0.075],
  },
  yang: {
    hrx: 0.076, hrz: 0.096, hcz: 0.035, faceZ: 0.128, noseY: 1.215, noseZ: 0.13, mouthZ: 0.12,
    rx: [0.13, 0.13, 0.135, 0.125, 0.115, 0.117, 0.13, 0.135, 0.145, 0.165, 0.098],
    zF: [0.11, 0.09, 0.105, 0.1, 0.105, 0.11, 0.122, 0.12, 0.11, 0.085, 0.052],
    zB: [-0.052, -0.068, -0.075, -0.068, -0.072, -0.07, -0.072, -0.075, -0.072, -0.065, -0.045],
  },
};

export function anchors(charId) {
  const a = { ...BASE, ...(CHAR[charId] || CHAR.jw) };
  a.gz = Math.max(a.faceZ, a.glassesZ) + 0.006; // 안경 앞면
  return a;
}

// y 높이의 몸통 단면 (보간)
export function torso(a, y) {
  const f = Math.max(0, Math.min(10, (y - 0.6) / 0.05));
  const i = Math.min(9, Math.floor(f)), k = f - i;
  const L = (arr) => arr[i] + (arr[i + 1] - arr[i]) * k;
  const zF = L(a.zF), zB = L(a.zB);
  return { rx: L(a.rx), zF, zB, cz: (zF + zB) / 2, rz: (zF - zB) / 2 };
}

// 천이 위에서부터 늘어질 때 앞면 (y ~ yTop 사이 최대)
function hangZ(a, y, yTop) {
  let z = -1;
  for (let yy = y; yy <= yTop + 1e-6; yy += 0.025) z = Math.max(z, torso(a, yy).zF);
  return z;
}

// 머리 윗면 높이 (타원체)
function headY(a, x, z) {
  const u = x / a.hrx, w = (z - a.hcz) / a.hrz;
  const k = 1 - u * u - w * w;
  return a.hcy + a.hry * Math.sqrt(Math.max(0, k));
}

// 몸통을 감싸는 띠. θ = 0 정면, ±π 등. hang = 아래로 갈수록 앞이 안 들어가게(천이 늘어짐)
function torsoBand(a, y0, y1, pad, th0, th1, color, opt = {}) {
  const rows = opt.rows || 6, cols = opt.cols || 20;
  const pos = [], idx = [];
  let hangF = -1;
  for (let r = 0; r <= rows; r++) {
    const y = y1 - (y1 - y0) * (r / rows); // 위에서 아래로
    const t = torso(a, y);
    let zF = t.zF;
    if (opt.hang) { hangF = Math.max(hangF, zF); zF = hangF; }
    const cz = (zF + t.zB) / 2, rz = (zF - t.zB) / 2;
    const rx = t.rx * (opt.wide || 1);
    for (let c = 0; c <= cols; c++) {
      const th = th0 + (th1 - th0) * (c / cols);
      pos.push(Math.sin(th) * (rx + pad), y, cz + Math.cos(th) * (rz + pad));
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = r * (cols + 1) + c;
      idx.push(i, i + cols + 1, i + 1, i + 1, i + cols + 1, i + cols + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color);
}

const MAT = {
  plastic: () => vcMat('cos-plastic', { roughness: 0.42, side: THREE.DoubleSide }),
  cloth: () => vcMat('cos-cloth', { roughness: 0.85, side: THREE.DoubleSide }),
  metal: () => vcMat('cos-metal', { roughness: 0.3, metalness: 0.75, side: THREE.DoubleSide }),
  gold: () => vcMat('cos-gold', { roughness: 0.28, metalness: 0.85 }),
  gloss: () => vcMat('cos-gloss', { roughness: 0.18, metalness: 0.1 }),
  soft: () => vcMat('cos-soft', { roughness: 0.75 }),
};

// ───────── 아이템 만들기 ─────────
// 반환: { bone, obj, anim?(dt, t, m), hideGlasses? }
// obj 좌표는 모델 원래 단위 (뼈 기준 변환은 붙일 때 처리)
const B = {};

B.hardhat = (a) => {
  const P = new Parts();
  const y0 = a.hcy + 0.012;
  P.add(new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), (x, y) => mix(0xffb800, 0xe88a00, (y0 + 0.11 - y) * 6), { p: [0, y0, a.hcz], s: [a.hrx + 0.02, 0.112, a.hrz + 0.02] });
  P.add(new THREE.CylinderGeometry(1, 1, 0.01, 28), 0xffa800, { p: [0, y0 + 0.002, a.hcz + 0.022], s: [a.hrx + 0.032, 1, a.hrz + 0.055] });
  P.add(new THREE.BoxGeometry(0.022, 0.016, (a.hrz + 0.015) * 2), 0xe58f00, { p: [0, y0 + 0.104, a.hcz] });
  P.add(new THREE.CylinderGeometry(1, 1, 0.012, 24, 1, true), 0x2a2a2a, { p: [0, y0 + 0.012, a.hcz], s: [a.hrx + 0.021, 1, a.hrz + 0.021] });
  return { bone: 'head', obj: P.mesh(MAT.plastic()) };
};

B.pot = (a) => {
  const P = new Parts();
  const R = Math.max(a.hrx, a.hrz) + 0.03;
  const y0 = a.hcy - 0.005;
  P.add(new THREE.CylinderGeometry(R * 0.98, R, 0.11, 28, 1, true), (x, y, z) => mix(0xc9d0d5, 0x8f979d, 0.5 + x * 3), { p: [0, y0 + 0.055, 0] });
  P.add(new THREE.CylinderGeometry(R * 0.98, R * 0.98, 0.008, 28), 0xb5bcc2, { p: [0, y0 + 0.111, 0] });
  P.add(new THREE.TorusGeometry(R + 0.002, 0.006, 6, 28), 0xdde2e6, { p: [0, y0, 0], r: [Math.PI / 2, 0, 0] });
  for (const sx of [-1, 1]) {
    P.add(new THREE.TorusGeometry(0.022, 0.006, 6, 14, Math.PI), 0x1d1d1d, { p: [sx * (R + 0.002), y0 + 0.085, 0], r: [Math.PI / 2, 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2] });
  }
  const m = P.mesh(MAT.metal());
  const g = new THREE.Group();
  g.add(m);
  g.position.set(0, 0, a.hcz);
  // 살짝 삐뚤게
  m.position.y = -y0; g.position.y = y0;
  g.rotation.set(-0.08, 0, 0.13);
  return { bone: 'head', obj: g };
};

B.party = (a) => {
  const P = new Parts();
  const H = 0.21;
  P.add(new THREE.ConeGeometry(0.062, H, 24, 8, true), (x, y, z) => {
    const ang = Math.atan2(x, z);
    const band = Math.floor(((ang / (Math.PI * 2)) * 6 + y * 18 + 10) % 2);
    return band ? 0xff3c8e : 0x2fd0ff;
  }, { p: [0, H / 2, 0] });
  P.add(new THREE.SphereGeometry(0.024, 12, 8), (x, y, z) => mix(0xfff6a0, 0xffd200, hash3(x * 90, y * 90, z * 90)), { p: [0, H + 0.008, 0] });
  P.add(new THREE.TorusGeometry(0.061, 0.006, 6, 24), 0xffd200, { p: [0, 0.003, 0], r: [Math.PI / 2, 0, 0] });
  const m = P.mesh(MAT.plastic());
  const g = new THREE.Group();
  g.add(m);
  g.position.set(0.012, headY(a, 0.012, a.hcz) - 0.015, a.hcz);
  g.rotation.set(-0.12, 0, -0.32);
  return { bone: 'head', obj: g };
};

B.beanie = (a) => {
  const P = new Parts();
  const cy = Math.max(a.hcy - 0.008, a.eyeY + 0.038);
  P.add(new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.53), (x, y, z) => {
    const ang = Math.atan2(x, z - a.hcz);
    return Math.floor((ang + Math.PI) * 9) % 2 ? 0xd8412b : 0xc5361f;
  }, { p: [0, cy, a.hcz], s: [a.hrx + 0.014, 0.124, a.hrz + 0.014] });
  P.add(new THREE.CylinderGeometry(1, 1, 0.034, 28, 1, true), (x, y, z) => {
    const ang = Math.atan2(x, z - a.hcz);
    return Math.floor((ang + Math.PI) * 14) % 2 ? 0xb52d1a : 0xe25a40;
  }, { p: [0, cy + 0.006, a.hcz], s: [a.hrx + 0.021, 1, a.hrz + 0.021] });
  P.add(new THREE.IcosahedronGeometry(0.034, 1), (x, y, z) => mix(0xfaf6ee, 0xd8d0c2, hash3(x * 60, y * 60, z * 60)), { p: [0, cy + 0.128, a.hcz] });
  return { bone: 'head', obj: P.mesh(MAT.cloth()) };
};

B.straw = (a) => {
  const pts = [[0, 0.082], [0.07, 0.085], [0.088, 0.074], [0.094, 0.004], [0.13, -0.004], [0.2, -0.026], [0.212, -0.032], [0.2, -0.03], [0.096, -0.008], [0.088, 0.0]].map(([x, y]) => new THREE.Vector2(x, y));
  const P = new Parts();
  P.add(new THREE.LatheGeometry(pts, 32), (x, y, z) => mix(0xf0d58c, 0xc9a55a, hash3(Math.round(x * 300), Math.round(y * 300), Math.round(z * 300)) * 0.6), { s: [(a.hrx + 0.014) / 0.088, 1, (a.hrz + 0.014) / 0.088] });
  P.add(new THREE.CylinderGeometry(0.0905, 0.0915, 0.022, 32, 1, true), 0xc0392b, { p: [0, 0.016, 0], s: [(a.hrx + 0.014) / 0.088, 1, (a.hrz + 0.014) / 0.088] });
  const m = P.mesh(MAT.cloth());
  const g = new THREE.Group();
  g.add(m);
  g.position.set(0, a.hcy + 0.035, a.hcz);
  g.rotation.set(-0.06, 0, 0.05);
  return { bone: 'head', obj: g };
};

B.sprout = (a) => {
  const P = new Parts();
  P.add(new THREE.CylinderGeometry(0.0035, 0.0045, 0.055, 6), 0x4f9a35, { p: [0, 0.0275, 0] });
  for (const s of [-1, 1]) {
    P.add(new THREE.SphereGeometry(1, 12, 6), (x, y, z) => mix(0x8edb5a, 0x4fa33a, Math.abs(x) * 30), { p: [s * 0.024, 0.058, 0], s: [0.027, 0.006, 0.015], r: [0, 0, s * 0.45] });
  }
  P.add(new THREE.BoxGeometry(0.04, 0.007, 0.012), 0xffd84a, { p: [0, 0.001, 0] });
  const m = P.mesh(MAT.plastic());
  const pivot = new THREE.Group();
  pivot.add(m);
  const x = 0.03, z = a.hcz + 0.02;
  pivot.position.set(x, headY(a, x, z) - 0.004, z);
  pivot.rotation.z = -0.25;
  return {
    bone: 'head', obj: pivot,
    anim: (dt, t, mo) => { pivot.rotation.z = -0.25 + Math.sin(t * 9) * (0.06 + mo.speed * 0.03); pivot.rotation.x = Math.sin(t * 7.3) * 0.05; },
  };
};

B.comb = (a) => {
  const P = new Parts();
  P.add(new THREE.TorusGeometry(1, 0.07, 6, 28, Math.PI), 0x262626, { p: [0, a.hcy - 0.03, a.hcz + 0.012], s: [a.hrx + 0.012, a.hry + 0.043, 0.09] });
  const lobes = [[0.07, 0.03], [0.036, 0.042], [0.0, 0.048], [-0.036, 0.041], [-0.066, 0.03]];
  for (const [dz, r] of lobes) {
    const z = a.hcz + dz;
    P.add(new THREE.SphereGeometry(1, 14, 10), (x, y) => mix(0xff4636, 0xc4121c, (y - a.top) * -10 + 0.2), { p: [0, headY(a, 0, z) + r * 0.6, z], s: [r * 0.55, r, r * 0.78] });
  }
  return { bone: 'head', obj: P.mesh(MAT.plastic()) };
};

B.crown = (a) => {
  const P = new Parts();
  const R = 0.062;
  P.add(new THREE.CylinderGeometry(R, R * 0.96, 0.045, 28, 1, true), 0xf2c230, { p: [0, 0.0225, 0] });
  P.add(new THREE.TorusGeometry(R, 0.005, 6, 28), 0xffdd55, { p: [0, 0.001, 0], r: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 6; i++) {
    const th = (i / 6) * Math.PI * 2;
    const x = Math.sin(th) * R, z = Math.cos(th) * R;
    P.add(new THREE.ConeGeometry(0.016, 0.042, 8), 0xf5c935, { p: [x, 0.065, z] });
    P.add(new THREE.SphereGeometry(0.008, 8, 6), 0xfff0a0, { p: [x, 0.088, z] });
    P.add(new THREE.SphereGeometry(0.0095, 8, 6), [0xe8202a, 0x2a6fe8, 0x1fc25a][i % 3], { p: [Math.sin(th + 0.52) * (R + 0.003), 0.022, Math.cos(th + 0.52) * (R + 0.003)] });
  }
  const m = P.mesh(MAT.gold());
  const g = new THREE.Group();
  g.add(m);
  g.position.set(-0.01, headY(a, -0.01, a.hcz) - 0.028, a.hcz);
  g.rotation.set(-0.1, 0, 0.2);
  return { bone: 'head', obj: g };
};

// ───────── 얼굴 ─────────
function temples(P, a, y, color) {
  for (const s of [-1, 1]) {
    P.strip([s * (a.hrx + 0.006), y, a.gz - 0.01], [s * (a.hrx + 0.004), y + 0.004, a.hcz - 0.03], 0.007, 0.007, color, [1, 0, 0]);
  }
}

B.shades = (a) => {
  const P = new Parts();
  const y = a.eyeY + 0.002;
  for (const s of [-1, 1]) {
    P.add(new THREE.CylinderGeometry(1, 1, 0.006, 20), (x, yy) => mix(0x2a3140, 0x07080b, (a.eyeY + 0.02 - yy) * 25), { r: [Math.PI / 2, 0, 0], s: [0.03, 1, 0.021], p: [s * 0.036, y, a.gz] });
    P.add(new THREE.TorusGeometry(1, 0.12, 6, 20), 0x151515, { s: [0.03, 0.021, 0.04], p: [s * 0.036, y, a.gz + 0.001] });
  }
  P.add(new THREE.BoxGeometry(0.15, 0.008, 0.008), 0x151515, { p: [0, y + 0.019, a.gz] });
  temples(P, a, y + 0.014, 0x151515);
  return { bone: 'head', obj: P.mesh(MAT.gloss()), hideGlasses: true };
};

B.pixel = (a) => {
  const P = new Parts();
  const u = 0.0108;
  const rows = [
    '################',
    '.######..######.',
    '.#WW###..#WW###.',
    '..####....####..',
  ];
  const y0 = a.eyeY + 0.02;
  rows.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.') continue;
      P.add(new THREE.BoxGeometry(u, u, u), ch === 'W' ? 0xffffff : 0x0b0b0b, { p: [(c - 7.5) * u, y0 - r * u, a.gz + 0.004] });
    }
  });
  temples(P, a, y0, 0x0b0b0b);
  return { bone: 'head', obj: P.mesh(MAT.gloss()), hideGlasses: true };
};

B.groucho = (a) => {
  const P = new Parts();
  const y = a.eyeY + 0.002;
  for (const s of [-1, 1]) {
    P.add(new THREE.TorusGeometry(0.024, 0.0045, 6, 18), 0x161616, { p: [s * 0.034, y, a.gz] });
    P.add(new THREE.BoxGeometry(0.05, 0.015, 0.016), 0x1a1612, { p: [s * 0.036, y + 0.034, a.gz - 0.004], r: [0, 0, s * -0.12] });
    P.add(new THREE.SphereGeometry(1, 12, 8), 0x1a1410, { p: [s * 0.022, a.noseY - 0.03, a.noseZ - 0.004], s: [0.026, 0.011, 0.012], r: [0, 0, s * 0.25] });
  }
  P.add(new THREE.BoxGeometry(0.02, 0.005, 0.006), 0x161616, { p: [0, y + 0.006, a.gz] });
  temples(P, a, y + 0.006, 0x161616);
  P.add(new THREE.SphereGeometry(0.028, 16, 12), (x, yy, z) => mix(0xf6b39d, 0xe07a66, (z - a.noseZ) * -20 + (yy - a.noseY) * 10), { p: [0, a.noseY - 0.004, a.noseZ + 0.012], s: [0.85, 1, 1.15] });
  return { bone: 'head', obj: P.mesh(MAT.soft()), hideGlasses: true };
};

B.mask = (a) => {
  const P = new Parts();
  const yTop = a.noseY + 0.014, yBot = a.chinY - 0.008;
  const h = yTop - yBot;
  const rz = a.noseZ - a.hcz + 0.006;
  P.add(new THREE.CylinderGeometry(1, 1, 1, 18, 4, true, -1.15, 2.3), (x, y) => (Math.abs(((y - yBot) / h) * 3 % 1 - 0.5) < 0.08 ? 0xdde3ea : 0xf6f8fa), { s: [a.hrx + 0.012, h, rz], p: [0, (yTop + yBot) / 2, a.hcz] });
  for (const s of [-1, 1]) P.strip([s * (a.hrx + 0.006), a.noseY, a.hcz + 0.05], [s * (a.hrx + 0.004), a.noseY + 0.004, a.hcz - 0.015], 0.003, 0.003, 0xe9edf2, [1, 0, 0]);
  return { bone: 'head', obj: P.mesh(MAT.cloth()) };
};

B.clown = (a) => {
  const P = new Parts();
  P.add(new THREE.SphereGeometry(0.024, 18, 14), (x, y) => mix(0xff4a3a, 0xc40e1a, (a.noseY + 0.03 - y) * 18), { p: [0, a.noseY + 0.003, a.noseZ + 0.012] });
  return { bone: 'head', obj: P.mesh(MAT.gloss()) };
};

B.rose = (a) => {
  const P = new Parts();
  const y = a.mouthY, z = a.mouthZ + 0.006;
  P.rod([-0.045, y, z - 0.004], [0.115, y + 0.012, z + 0.02], 0.0038, 0x2f7d2a);
  for (const [t, s] of [[0.35, 1], [0.62, -1]]) {
    P.add(new THREE.SphereGeometry(1, 10, 6), 0x3f9a34, { p: [-0.045 + 0.16 * t, y + 0.01 * s, z + 0.012 * t], s: [0.018, 0.004, 0.009], r: [0, -0.3, s * 0.6] });
  }
  const fx = 0.13, fy = y + 0.016, fz = z + 0.024;
  P.add(new THREE.SphereGeometry(0.014, 12, 10), 0x8e0b22, { p: [fx, fy, fz] });
  for (let i = 0; i < 6; i++) {
    const th = (i / 6) * Math.PI * 2;
    P.add(new THREE.SphereGeometry(1, 10, 8), i % 2 ? 0xc8102e : 0xe0283f, { p: [fx + Math.cos(th) * 0.012, fy + Math.sin(th) * 0.012, fz - 0.003], s: [0.014, 0.012, 0.007], r: [0, 0, th] });
  }
  return { bone: 'head', obj: P.mesh(MAT.soft()) };
};

// ───────── 몸 ─────────
B.vest = (a) => {
  const P = new Parts();
  const neon = (x, y) => (Math.abs(y - 0.905) < 0.01 || Math.abs(y - 0.965) < 0.01 ? 0xe9eef0 : 0xc8f22a);
  P.addRaw(torsoBand(a, 0.84, 1.06, 0.013, 0.2, Math.PI, neon, { rows: 9, cols: 14 }));
  P.addRaw(torsoBand(a, 0.84, 1.06, 0.013, -Math.PI, -0.2, neon, { rows: 9, cols: 14 }));
  const t = torso(a, 1.06);
  for (const s of [-1, 1]) {
    const x = s * 0.085;
    P.strip([x, 1.055, t.zF + 0.01], [x, 1.1, t.cz + 0.02], 0.04, 0.008, 0xc8f22a, [0, 1, 1]);
    P.strip([x, 1.1, t.cz + 0.02], [x, 1.1, t.cz - 0.02], 0.04, 0.008, 0xc8f22a, [0, 1, 0]);
    P.strip([x, 1.1, t.cz - 0.02], [x, 1.055, t.zB - 0.01], 0.04, 0.008, 0xc8f22a, [0, 1, -1]);
  }
  return { bone: 'spine01', obj: P.mesh(MAT.cloth()) };
};

B.tie = (a) => {
  const P = new Parts();
  const yTop = 1.082, yBot = 0.89;
  const t0 = torso(a, yTop - 0.01), t1 = torso(a, yBot);
  const z0 = t0.zF + 0.008, z1 = t1.zF + 0.01;
  const ang = Math.atan2(z1 - z0, yTop - yBot);
  const s = new THREE.Shape();
  s.moveTo(-0.014, 0); s.lineTo(0.014, 0); s.lineTo(0.034, -0.17); s.lineTo(0, -0.21); s.lineTo(-0.034, -0.17); s.closePath();
  const blade = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: false });
  P.add(blade, (x, y) => (((Math.floor((y + x * 0.7) * 55) % 3) + 3) % 3 === 0 ? 0x1d2f6b : 0xd92a2a), { p: [0, yTop - 0.014, z0], r: [-ang, 0, 0] });
  P.add(new THREE.BoxGeometry(0.036, 0.03, 0.016), 0xb21c1c, { p: [0, yTop, z0 + 0.003], r: [-ang, 0, 0] });
  return { bone: 'spine01', obj: P.mesh(MAT.cloth()) };
};

B.apron = (a) => {
  const P = new Parts();
  P.addRaw(torsoBand(a, 0.6, 0.99, 0.015, -1.05, 1.05, (x, y) => (y > 0.7 && y < 0.775 && Math.abs(x) < 0.06 ? 0x14806f : 0x1ea392), { rows: 10, cols: 14, hang: true }));
  P.addRaw(torsoBand(a, 0.825, 0.845, 0.012, 1.05, 2.7, 0x1a8f80, { rows: 1, cols: 8 }));
  P.addRaw(torsoBand(a, 0.825, 0.845, 0.012, -2.7, -1.05, 0x1a8f80, { rows: 1, cols: 8 }));
  const tb = torso(a, 0.835);
  for (const s of [-1, 1]) P.add(new THREE.SphereGeometry(1, 10, 6), 0x1a8f80, { p: [s * 0.022, 0.835, tb.zB - 0.014], s: [0.024, 0.012, 0.008], r: [0, 0, s * 0.4] });
  const tt = torso(a, 0.99);
  for (const s of [-1, 1]) P.strip([s * 0.07, 0.985, tt.zF + 0.013], [s * 0.05, 1.105, 0.03], 0.016, 0.005, 0x1a8f80, [0, 0.3, 1]);
  P.add(new THREE.BoxGeometry(0.07, 0.008, 0.004), 0xffffff, { p: [0, 0.745, hangZ(a, 0.745, 0.99) + 0.019] });
  return { bone: 'spine03', obj: P.mesh(MAT.cloth()) };
};

B.medal = (a) => {
  const P = new Parts();
  const t = torso(a, 0.985);
  const tz = t.zF + 0.012;
  P.strip([-0.05, 1.1, 0.03], [-0.008, 0.99, tz], 0.02, 0.003, 0x2058c8, [0, 0.2, 1]);
  P.strip([0.05, 1.1, 0.03], [0.008, 0.99, tz], 0.02, 0.003, 0xd7262b, [0, 0.2, 1]);
  const ribbon = P.mesh(MAT.cloth());
  const G = new Parts();
  const md = torso(a, 0.955);
  const mz = md.zF + 0.014;
  G.add(new THREE.CylinderGeometry(0.032, 0.032, 0.007, 28), 0xf0c23a, { r: [Math.PI / 2, 0, 0], p: [0, 0.955, mz] });
  G.add(new THREE.CylinderGeometry(0.024, 0.024, 0.004, 28), 0xd9a520, { r: [Math.PI / 2, 0, 0], p: [0, 0.955, mz + 0.004] });
  const st = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.008 : 0.018, th = (i / 10) * Math.PI * 2 + Math.PI / 2; if (i) st.lineTo(Math.cos(th) * r, Math.sin(th) * r); else st.moveTo(Math.cos(th) * r, Math.sin(th) * r); }
  st.closePath();
  G.add(new THREE.ExtrudeGeometry(st, { depth: 0.003, bevelEnabled: false }), 0xffe27a, { p: [0, 0.955, mz + 0.005] });
  G.add(new THREE.TorusGeometry(0.006, 0.002, 6, 10), 0xf0c23a, { p: [0, 0.99, mz - 0.002] });
  const g = new THREE.Group();
  g.add(ribbon, G.mesh(MAT.gold()));
  return { bone: 'spine01', obj: g };
};

B.duckring = (a) => {
  const P = new Parts();
  const y = 0.775;
  const t = torso(a, y);
  const rx = t.rx + 0.07, rz = t.rz + 0.07;
  const rr = (rx + rz) / 2;
  P.add(new THREE.TorusGeometry(1, 0.06 / rr * 1.05, 12, 36), (x, yy, z) => (Math.abs(Math.atan2(x, z - t.cz)) > 2.6 ? 0xffe25a : 0xffd21f), { r: [Math.PI / 2, 0, 0], s: [rx, rz, rr], p: [0, y, t.cz] });
  const fz = t.cz + rz + 0.01;
  P.add(new THREE.SphereGeometry(0.048, 16, 12), 0xffd21f, { p: [0, y + 0.07, fz] });
  P.add(new THREE.CylinderGeometry(0.03, 0.04, 0.06, 12), 0xffd21f, { p: [0, y + 0.03, fz - 0.005] });
  P.add(new THREE.SphereGeometry(1, 12, 8), 0xff8a1f, { p: [0, y + 0.062, fz + 0.048], s: [0.026, 0.01, 0.022] });
  for (const s of [-1, 1]) {
    P.add(new THREE.SphereGeometry(0.009, 8, 6), 0x111111, { p: [s * 0.024, y + 0.085, fz + 0.033] });
    P.add(new THREE.SphereGeometry(0.003, 6, 4), 0xffffff, { p: [s * 0.026, y + 0.089, fz + 0.041] });
  }
  return { bone: 'spine04', obj: P.mesh(MAT.gloss()) };
};

// ───────── 등 ─────────
B.cape = (a) => {
  const t = torso(a, 1.06);
  const top = 1.075, len = 0.6;
  const geo = new THREE.PlaneGeometry(1, 1, 8, 10);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i), v = pos.getY(i) + 0.5; // v: 1 = 위, 0 = 아래
    const w = 0.32 + (1 - v) * 0.2;
    const x = u * w;
    const yy = -(1 - v) * len;
    const z = -(x * x) * 2.2 - (1 - v) * 0.03;
    pos.setXYZ(i, x, yy, z);
  }
  geo.computeVertexNormals();
  const P = new Parts();
  P.add(geo, (x, y) => (y > -0.03 ? 0x9e0f14 : mix(0xd11d22, 0x9e0f14, -y * 1.2)));
  const cape = P.mesh(MAT.cloth());
  const pivot = new THREE.Group();
  pivot.add(cape);
  pivot.position.set(0, top, t.zB - 0.015);
  const C = new Parts();
  for (const s of [-1, 1]) C.strip([s * 0.15, top + 0.012, t.zB - 0.01], [s * 0.05, 1.11, t.zF - 0.002], 0.022, 0.006, 0x9e0f14, [0, 1, 0]);
  C.add(new THREE.CylinderGeometry(0.014, 0.014, 0.008, 16), 0xf2c230, { r: [Math.PI / 2, 0, 0], p: [0, 1.105, t.zF + 0.006] });
  const g = new THREE.Group();
  g.add(pivot, C.mesh(MAT.cloth()));
  let sw = 0.12;
  return {
    bone: 'spine01', obj: g,
    anim: (dt, tm, mo) => {
      const target = 0.12 + Math.min(0.95, mo.speed * 0.12) + (mo.air ? 0.25 : 0);
      sw += (target - sw) * Math.min(1, dt * 6);
      pivot.rotation.x = sw + Math.sin(tm * (5 + mo.speed)) * (0.03 + mo.speed * 0.012);
    },
  };
};

B.backpack = (a) => {
  const P = new Parts();
  const t = torso(a, 0.95);
  const zb = t.zB - 0.058;
  P.add(new THREE.BoxGeometry(0.21, 0.25, 0.11, 2, 2, 2), (x, y, z) => mix(0x2c4778, 0x1d2f52, (0.95 - y) * 3), { p: [0, 0.95, zb] });
  P.add(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0x2c4778, { s: [0.105, 0.04, 0.055], p: [0, 1.075, zb] });
  P.add(new THREE.BoxGeometry(0.16, 0.1, 0.04), 0x3b5a96, { p: [0, 0.89, zb - 0.07] });
  P.add(new THREE.BoxGeometry(0.15, 0.006, 0.006), 0xd8d8d8, { p: [0, 0.94, zb - 0.091] });
  P.add(new THREE.BoxGeometry(0.03, 0.012, 0.012), 0xf2c230, { p: [0.05, 0.94, zb - 0.094] });
  for (const s of [-1, 1]) {
    const tf = torso(a, 0.92);
    P.strip([s * 0.07, 1.06, t.zB - 0.01], [s * 0.085, 1.11, t.cz], 0.032, 0.008, 0x182641, [0, 1, 0]);
    P.strip([s * 0.085, 1.11, t.cz], [s * 0.09, 1.06, torso(a, 1.06).zF + 0.008], 0.032, 0.008, 0x182641, [0, 1, 1]);
    P.strip([s * 0.09, 1.06, torso(a, 1.06).zF + 0.008], [s * 0.1, 0.9, tf.zF + 0.01], 0.032, 0.008, 0x182641, [0, 0, 1]);
  }
  return { bone: 'spine01', obj: P.mesh(MAT.cloth()) };
};

B.wings = (a) => {
  const t = torso(a, 1.0);
  const g = new THREE.Group();
  const pivots = [];
  for (const s of [-1, 1]) {
    const P = new Parts();
    const feathers = [[0.06, 0.13, 0.5], [0.11, 0.17, 0.75], [0.16, 0.19, 1.0], [0.2, 0.18, 1.25], [0.23, 0.14, 1.5], [0.24, 0.09, 1.75]];
    for (const [d, L, ang] of feathers) {
      const th = ang * 0.9;
      P.add(new THREE.SphereGeometry(1, 12, 8), (x, y) => mix(0xffffff, 0xd6dcef, 1 - Math.abs(y) * 5), {
        s: [0.032, L, 0.01], r: [0, 0, -th * s * 0.55], p: [s * (Math.sin(th * 0.55) * L * 0.6 + d * 0.35), Math.cos(th * 0.55) * L * 0.55 - 0.02, 0],
      });
    }
    P.add(new THREE.SphereGeometry(1, 12, 8), 0xf4f6ff, { s: [0.075, 0.05, 0.016], p: [s * 0.05, 0.01, 0.003] });
    const mesh = P.mesh(MAT.soft());
    const pv = new THREE.Group();
    pv.add(mesh);
    pv.position.set(s * 0.035, 1.0, t.zB - 0.02);
    pv.rotation.y = s * 0.35;
    pv.userData.s = s;
    g.add(pv);
    pivots.push(pv);
  }
  return {
    bone: 'spine01', obj: g,
    anim: (dt, tm, mo) => {
      const f = Math.sin(tm * (3 + mo.speed * 1.6)) * (0.18 + Math.min(0.4, mo.speed * 0.05) + (mo.air ? 0.35 : 0));
      for (const pv of pivots) pv.rotation.y = pv.userData.s * (0.35 + f);
    },
  };
};

B.shell = (a) => {
  const P = new Parts();
  const y = 0.9;
  const t = torso(a, y);
  const sx = t.rx + 0.04, sy = 0.22, sz = 0.1;
  P.add(new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), (x, yy, z) => {
    const u = x / 0.07, v = (yy - y) / 0.075;
    const row = Math.floor(v + 10);
    const cu = u + (row % 2) * 0.5;
    const fu = cu - Math.floor(cu), fv = v - Math.floor(v);
    const edge = Math.min(fu, 1 - fu, fv, 1 - fv);
    return edge < 0.09 ? 0x2b5d22 : mix(0x5aa344, 0x3c7f2f, hash3(Math.floor(cu), row, 0));
  }, { r: [-Math.PI / 2, 0, 0], s: [sx, sz, sy], p: [0, y, t.zB + 0.01] });
  P.add(new THREE.TorusGeometry(1, 0.06, 6, 32), 0xd6c07a, { s: [sx + 0.003, sy + 0.003, 0.13], p: [0, y, t.zB + 0.005] });
  return { bone: 'spine01', obj: P.mesh(MAT.plastic()) };
};

B.parcelbox = (a) => {
  const P = new Parts();
  const t = torso(a, 0.95);
  const zb = t.zB - 0.1;
  P.add(new THREE.BoxGeometry(0.26, 0.24, 0.17), (x, y, z) => mix(0xc9a06c, 0xa77d4c, hash3(Math.round(x * 40), Math.round(y * 40), Math.round(z * 40)) * 0.5), { p: [0, 0.95, zb] });
  P.add(new THREE.BoxGeometry(0.262, 0.035, 0.172), 0xdcb98a, { p: [0, 0.95, zb] });
  P.add(new THREE.BoxGeometry(0.035, 0.242, 0.172), 0xdcb98a, { p: [0, 0.95, zb] });
  P.add(new THREE.BoxGeometry(0.1, 0.06, 0.004), 0xf6f6f2, { p: [0.06, 0.885, zb - 0.086] });
  P.add(new THREE.BoxGeometry(0.06, 0.04, 0.004), 0xd7262b, { p: [-0.07, 1.03, zb - 0.086] });
  for (const s of [-1, 1]) {
    P.strip([s * 0.08, 1.07, t.zB - 0.015], [s * 0.088, 1.11, t.cz], 0.03, 0.008, 0x6b4d2e, [0, 1, 0]);
    P.strip([s * 0.088, 1.11, t.cz], [s * 0.095, 0.9, torso(a, 0.9).zF + 0.012], 0.03, 0.008, 0x6b4d2e, [0, 0, 1]);
  }
  return { bone: 'spine01', obj: P.mesh(MAT.soft()) };
};

// ───────── 손 (오른손) ─────────
// 손 좌표계: Y = 쥔 막대 방향, Z = 손가락 방향, X = 손바닥 방향
function handFrame(obj) {
  const g = new THREE.Group();
  g.add(obj);
  g.userData.hand = true;
  return g;
}

B.hammer = () => {
  const P = new Parts();
  P.add(new THREE.CylinderGeometry(0.011, 0.011, 0.22, 10), 0xffd21f, { p: [0, 0.05, 0] });
  P.add(new THREE.CylinderGeometry(0.044, 0.044, 0.12, 18, 4), (x, y, z) => (Math.abs(z) > 0.04 ? (Math.floor(z * 120) % 2 ? 0xffd21f : 0xffe76a) : 0xe8302a), { r: [Math.PI / 2, 0, 0], p: [0, 0.18, 0] });
  return { bone: 'wristR', obj: handFrame(P.mesh(MAT.plastic())) };
};

B.pan = () => {
  const P = new Parts();
  P.add(new THREE.CylinderGeometry(0.011, 0.013, 0.17, 10), 0x2a2420, { p: [0, 0.055, 0] });
  P.add(new THREE.CylinderGeometry(0.1, 0.088, 0.026, 28, 1, true), 0x202020, { r: [Math.PI / 2, 0, 0], p: [0, 0.24, 0] });
  P.add(new THREE.CylinderGeometry(0.088, 0.088, 0.004, 28), 0x3a3a3a, { r: [Math.PI / 2, 0, 0], p: [0, 0.24, 0.012] });
  P.add(new THREE.TorusGeometry(0.1, 0.004, 6, 28), 0x5a5a5a, { p: [0, 0.24, -0.013] });
  return { bone: 'wristR', obj: handFrame(P.mesh(MAT.metal())) };
};

B.leek = () => {
  const P = new Parts();
  const ax = new THREE.Vector3(0, 0.4, -0.92).normalize();
  const at = (d) => [ax.x * d, ax.y * d, ax.z * d];
  P.rod(at(-0.075), at(0.05), 0.015, 0xf2f2e8, 10);
  P.rod(at(0.05), at(0.1), 0.014, 0xbfe08a, 10);
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Vector3((i - 1.5) * 0.02, 0, (i % 2) * 0.01);
    const end = new THREE.Vector3(...at(0.36 + (i % 2) * 0.05)).add(sp.multiplyScalar(4));
    P.rod(at(0.09), [end.x, end.y, end.z], 0.008, i % 2 ? 0x3e9b3a : 0x5cb84a, 6);
  }
  for (let i = 0; i < 5; i++) P.rod(at(-0.075), [ax.x * -0.1 + (i - 2) * 0.008, ax.y * -0.1, ax.z * -0.1 + 0.004 * i], 0.0015, 0xb59a6a, 4);
  return { bone: 'wristR', obj: handFrame(P.mesh(MAT.soft())) };
};

B.balloon = () => {
  // 손에는 표시만, 풍선은 모델 공간에 띄움 (붙일 때 특수 처리)
  const marker = new THREE.Group();
  const P = new Parts();
  P.add(new THREE.SphereGeometry(0.1, 20, 16), (x, y) => mix(0xff5a5f, 0xc8131d, -y * 4 + 0.3), { s: [1, 1.18, 1] });
  P.add(new THREE.ConeGeometry(0.014, 0.022, 8), 0xc8131d, { p: [0, -0.125, 0], r: [Math.PI, 0, 0] });
  const ball = P.mesh(MAT.gloss());
  const string = new THREE.Mesh(paint(new THREE.CylinderGeometry(0.0018, 0.0018, 1, 4), 0xf2f2f2), vcMat('cos-string', { roughness: 0.8 }));
  string.castShadow = false;
  return { bone: 'wristR', obj: handFrame(marker), balloon: { ball, string, marker } };
};

// ───────── 붙이기 ─────────
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _up = new THREE.Vector3(0, 1, 0);

export class Outfit {
  constructor(rig, charId) {
    this.rig = rig;
    this.charId = charId;
    this.a = anchors(charId);
    this.items = {};
    this.holders = {};
    this.bones = {};
    rig.model.traverse((o) => { if (o.isBone) this.bones[o.name] = o; });
    this.glasses = [];
    rig.model.traverse((o) => { if (o.isMesh && /glasses/i.test(o.name)) this.glasses.push(o); });
    this.motion = { speed: 0, air: false };
    this.time = Math.random() * 10;
  }

  holder(boneName) {
    if (this.holders[boneName]) return this.holders[boneName];
    const bone = this.bones[boneName];
    const h = new THREE.Group();
    h.matrixAutoUpdate = false;
    h.matrix.copy(this.rig.template.restMatrix(boneName)).invert();
    h.matrixWorldNeedsUpdate = true;
    bone.add(h);
    this.holders[boneName] = h;
    return h;
  }

  set(cos = {}) {
    for (const s of SLOTS) {
      const want = cos[s.id] && COS_BY_ID[cos[s.id]] && COS_BY_ID[cos[s.id]].slot === s.id ? cos[s.id] : null;
      const cur = this.items[s.id];
      if ((cur ? cur.id : null) === want) continue;
      if (cur) this.remove(s.id);
      if (want) this.add(s.id, want);
    }
    const hide = Object.values(this.items).some((it) => it.hideGlasses);
    for (const g of this.glasses) g.visible = !hide;
  }

  add(slot, id) {
    const build = B[id];
    if (!build) return;
    const it = build(this.a);
    it.id = id;
    if (it.obj.userData.hand) this.placeHand(it.obj);
    this.holder(it.bone).add(it.obj);
    it.obj.traverse((o) => { if (o.isMesh) { o.castShadow = o.castShadow !== false; o.receiveShadow = true; } });
    if (it.balloon) {
      const b = it.balloon;
      this.rig.model.add(b.ball, b.string);
      b.pos = new THREE.Vector3(-0.24, 1.62, -0.06);
      b.vel = new THREE.Vector3();
    }
    this.items[slot] = it;
  }

  // 오른손 주먹 위치/방향에 맞춤
  placeHand(g) {
    const M = this.rig.template.restMatrix('wristR');
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    M.decompose(p, q, s);
    const d = new THREE.Vector3(0, 1, 0).applyQuaternion(q).normalize(); // 손목 → 손가락
    const n = new THREE.Vector3(1, 0, 0); // 손바닥 (몸 쪽)
    const y = new THREE.Vector3().crossVectors(d, n).normalize(); // 쥔 방향
    const x = new THREE.Vector3().crossVectors(y, d).normalize();
    const m = new THREE.Matrix4().makeBasis(x, y, d);
    g.quaternion.setFromRotationMatrix(m);
    g.position.copy(p).addScaledVector(d, 0.058).addScaledVector(x, -0.004);
  }

  remove(slot) {
    const it = this.items[slot];
    if (!it) return;
    it.obj.removeFromParent();
    disposeTree(it.obj);
    if (it.balloon) { it.balloon.ball.removeFromParent(); it.balloon.string.removeFromParent(); disposeTree(it.balloon.ball); it.balloon.string.geometry.dispose(); }
    delete this.items[slot];
  }

  // speed: 이동 속도, air: 공중
  update(dt, speed = 0, air = false) {
    this.time += dt;
    const mo = this.motion;
    mo.speed = speed; mo.air = air;
    for (const it of Object.values(this.items)) {
      if (it.anim) it.anim(dt, this.time, mo);
      if (it.balloon) this.updateBalloon(it.balloon, dt);
    }
  }

  updateBalloon(b, dt) {
    const model = this.rig.model;
    // 손 위치 (모델 공간)
    b.marker.getWorldPosition(_v);
    model.worldToLocal(_v);
    const t = this.time;
    const target = _v2.set(_v.x - 0.05 + Math.sin(t * 1.3) * 0.03, Math.max(_v.y + 0.75, 1.55) + Math.sin(t * 1.9) * 0.02, _v.z - 0.08 - this.motion.speed * 0.025);
    b.vel.addScaledVector(target.sub(b.pos), dt * 30);
    b.vel.multiplyScalar(Math.exp(-dt * 5));
    b.pos.addScaledVector(b.vel, dt);
    const maxLen = 0.95;
    const off = b.pos.clone().sub(_v);
    if (off.length() > maxLen) b.pos.copy(_v).addScaledVector(off.normalize(), maxLen);
    b.ball.position.copy(b.pos);
    b.ball.rotation.z = (b.pos.x - _v.x) * 0.8;
    const knot = b.pos.clone(); knot.y -= 0.13;
    const d = knot.clone().sub(_v);
    const len = d.length();
    b.string.position.copy(_v).addScaledVector(d, 0.5);
    b.string.scale.set(1, len, 1);
    _q.setFromUnitVectors(_up, d.normalize());
    b.string.quaternion.copy(_q);
  }

  dispose() {
    for (const s of Object.keys(this.items)) this.remove(s);
    for (const h of Object.values(this.holders)) h.removeFromParent();
    this.holders = {};
    for (const g of this.glasses) g.visible = true;
  }
}

function disposeTree(o) {
  o.traverse((m) => { if (m.isMesh && m.geometry) m.geometry.dispose(); });
}

// ───────── 상점 아이콘 ─────────
let iconR = null, iconScene = null, iconCam = null;
const iconCache = {};

function iconSetup() {
  if (iconR) return;
  iconR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  iconR.setSize(128, 128);
  iconR.setPixelRatio(1);
  iconR.outputColorSpace = THREE.SRGBColorSpace;
  iconR.toneMapping = THREE.AgXToneMapping;
  iconR.toneMappingExposure = 1.25;
  iconScene = new THREE.Scene();
  iconScene.add(new THREE.HemisphereLight(0xfffaf0, 0x606070, 2.2));
  const k = new THREE.DirectionalLight(0xffffff, 2.4); k.position.set(1.5, 2.5, 3); iconScene.add(k);
  const r = new THREE.DirectionalLight(0xffe0c0, 1.2); r.position.set(-2, 1, -2); iconScene.add(r);
  iconCam = new THREE.PerspectiveCamera(30, 1, 0.01, 20);
}

// obj를 화면에 꽉 차게 찍어서 dataURL
export function snapIcon(key, obj, view = 'front') {
  if (iconCache[key]) return iconCache[key];
  iconSetup();
  const holder = new THREE.Group();
  holder.add(obj);
  iconScene.add(holder);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const r = Math.max(size.x, size.y, size.z) * 0.56 + 0.001;
  const dist = r / Math.tan((iconCam.fov * Math.PI) / 360);
  const dir = view === 'back' ? new THREE.Vector3(-0.45, 0.35, -1) : view === 'side' ? new THREE.Vector3(1, 0.4, 0.5) : new THREE.Vector3(0.5, 0.35, 1);
  dir.normalize();
  iconCam.position.copy(c).addScaledVector(dir, dist);
  iconCam.lookAt(c);
  iconR.render(iconScene, iconCam);
  const url = iconR.domElement.toDataURL('image/png');
  iconScene.remove(holder);
  disposeTree(holder);
  iconCache[key] = url;
  return url;
}

export function cosmeticIcon(id) {
  const key = 'cos:' + id;
  if (iconCache[key]) return iconCache[key];
  const c = COS_BY_ID[id];
  const it = B[id](anchors('jw'));
  let obj = it.obj;
  if (it.balloon) { obj = new THREE.Group(); const b = it.balloon.ball.clone(); obj.add(b); const s = it.balloon.string.clone(); s.scale.set(1, 0.25, 1); s.position.y = -0.25; obj.add(s); }
  const view = c.slot === 'back' ? 'back' : c.slot === 'hand' ? 'side' : 'front';
  return snapIcon(key, obj, view);
}

export const COSMETIC_BUILDERS = B;
