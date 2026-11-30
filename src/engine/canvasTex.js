import * as THREE from 'three';

const cache = new Map();

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

export function toTex(c, opts = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opts.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opts.repeat[0], opts.repeat[1]); }
  t.needsUpdate = true;
  return t;
}

export function cached(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// 콘크리트/바닥 같은 얼룩 텍스처
export function grimeTex(key, base, opts = {}) {
  return cached('grime:' + key, () => {
    const size = opts.size || 512;
    const [c, g] = canvas(size, size);
    const r = rng(opts.seed || 7);
    g.fillStyle = base;
    g.fillRect(0, 0, size, size);
    // 큰 얼룩
    for (let i = 0; i < (opts.blots ?? 60); i++) {
      const x = r() * size, y = r() * size, rad = 20 + r() * 90;
      const grd = g.createRadialGradient(x, y, 0, x, y, rad);
      const dark = r() < 0.6;
      grd.addColorStop(0, dark ? `rgba(0,0,0,${0.04 + r() * 0.06})` : `rgba(255,255,255,${0.03 + r() * 0.05})`);
      grd.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = grd;
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
    // 잔 점
    const img = g.getImageData(0, 0, size, size);
    const d = img.data;
    const amt = opts.noise ?? 14;
    for (let i = 0; i < d.length; i += 4) {
      const n = (r() - 0.5) * amt;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
    // 금
    if (opts.cracks) {
      g.strokeStyle = 'rgba(0,0,0,0.18)';
      g.lineWidth = 1;
      for (let i = 0; i < opts.cracks; i++) {
        let x = r() * size, y = r() * size;
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); }
        g.stroke();
      }
    }
    if (opts.tiles) {
      g.strokeStyle = opts.tileColor || 'rgba(0,0,0,0.25)';
      g.lineWidth = opts.tileLine || 2;
      const n = opts.tiles;
      for (let i = 0; i <= n; i++) {
        const p = (i / n) * size;
        g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
        g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
      }
    }
    if (opts.planks) {
      const n = opts.planks;
      for (let i = 0; i < n; i++) {
        const y = (i / n) * size;
        g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.08})`;
        g.fillRect(0, y, size, size / n);
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(0, y, size, 2);
        for (let k = 0; k < 8; k++) {
          g.strokeStyle = `rgba(60,30,10,${0.08 + r() * 0.1})`;
          g.beginPath();
          const yy = y + r() * (size / n);
          g.moveTo(0, yy);
          g.bezierCurveTo(size * 0.3, yy + (r() - 0.5) * 8, size * 0.6, yy + (r() - 0.5) * 8, size, yy);
          g.stroke();
        }
      }
    }
    return toTex(c, { repeat: opts.repeat || [1, 1] });
  });
}

export function stripeTex(key, a, b, n = 8, angle = true) {
  return cached('stripe:' + key, () => {
    const [c, g] = canvas(256, 256);
    g.fillStyle = a; g.fillRect(0, 0, 256, 256);
    g.fillStyle = b;
    if (angle) {
      for (let i = -n; i < n * 2; i++) {
        g.beginPath();
        const x = (i / n) * 256;
        g.moveTo(x, 0); g.lineTo(x + 256 / n / 2, 0); g.lineTo(x + 256 / n / 2 + 256, 256); g.lineTo(x + 256, 256);
        g.closePath(); g.fill();
      }
    } else {
      for (let i = 0; i < n; i++) g.fillRect((i / n) * 256, 0, 256 / n / 2, 256);
    }
    return toTex(c, { repeat: [1, 1] });
  });
}

// 표지판 (한글)
export function signTex(text, opts = {}) {
  const key = 'sign:' + text + JSON.stringify(opts);
  return cached(key, () => {
    const w = opts.w || 512, h = opts.h || 256;
    const [c, g] = canvas(w, h);
    g.fillStyle = opts.bg || '#ffd21f';
    g.fillRect(0, 0, w, h);
    if (opts.border !== false) {
      g.strokeStyle = opts.fg || '#111';
      g.lineWidth = opts.borderW || 14;
      g.strokeRect(10, 10, w - 20, h - 20);
    }
    g.fillStyle = opts.fg || '#111';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const lines = text.split('\n');
    const fs = opts.size || Math.min(h * 0.62 / lines.length, (w * 0.9) / Math.max(...lines.map((l) => l.length)) * 1.15);
    g.font = `${opts.weight || ''} ${fs}px "${opts.font || 'Black Han Sans'}", sans-serif`;
    lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * fs * 1.12 + (opts.dy || 0)));
    if (opts.grime !== false) {
      const r = rng(text.length * 31 + 3);
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(0,0,0,${r() * 0.07})`;
        const x = r() * w, y = r() * h, s = 10 + r() * 60;
        g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill();
      }
    }
    return toTex(c);
  });
}

// 택배 상자 텍스처: 옆면 라벨 & 테이프
export function boxTex(kind) {
  return cached('box:' + kind, () => {
    const s = 512;
    const [c, g] = canvas(s, s);
    const r = rng(kind.length * 97 + 11);
    const base = kind === 'heavy' ? '#b98a55' : kind === 'bomb' ? '#8d7458' : '#c99a62';
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    // 골판지 결
    for (let i = 0; i < s; i += 6) { g.fillStyle = `rgba(90,55,20,${0.03 + r() * 0.03})`; g.fillRect(0, i, s, 3); }
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(60,35,10,${r() * 0.08})`;
      g.beginPath(); g.arc(r() * s, r() * s, 5 + r() * 40, 0, Math.PI * 2); g.fill();
    }
    // 테이프
    g.fillStyle = 'rgba(205,170,110,0.9)';
    g.fillRect(s / 2 - 34, 0, 68, s);
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(s / 2 - 34, 0, 10, s);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const stamp = (txt, x, y, size, color, rot = 0, font = 'Black Han Sans', box = true) => {
      g.save(); g.translate(x, y); g.rotate(rot);
      g.font = `${size}px "${font}"`;
      const m = g.measureText(txt).width;
      if (box) { g.strokeStyle = color; g.lineWidth = size * 0.09; g.strokeRect(-m / 2 - size * 0.25, -size * 0.65, m + size * 0.5, size * 1.3); }
      g.fillStyle = color; g.globalAlpha = 0.92; g.fillText(txt, 0, size * 0.04); g.globalAlpha = 1;
      g.restore();
    };
    const label = (x, y) => {
      g.fillStyle = '#f4f1ea'; g.fillRect(x, y, 170, 110);
      g.fillStyle = '#222';
      for (let i = 0; i < 28; i++) g.fillRect(x + 12 + i * 5, y + 64, r() < 0.5 ? 2 : 3, 32);
      g.font = '20px "Nanum Gothic Coding"'; g.textAlign = 'left';
      g.fillText('받는분: ' + ['김*수', '이*영', '박*호', '최*정', '정*민'][Math.floor(r() * 5)], x + 10, y + 22);
      g.fillText(['서울', '부산', '대구', '광주', '제주'][Math.floor(r() * 5)] + ' ' + Math.floor(r() * 900 + 100) + '-' + Math.floor(r() * 90 + 10), x + 10, y + 46);
      g.textAlign = 'center';
    };
    if (kind === 'small' || kind === 'normal') {
      label(40, 330);
      stamp('이쪽이 위로', 370, 120, 44, '#6b2f1a', -0.05);
      g.strokeStyle = '#6b2f1a'; g.lineWidth = 10;
      g.beginPath(); g.moveTo(110, 200); g.lineTo(110, 70); g.moveTo(80, 100); g.lineTo(110, 65); g.lineTo(140, 100); g.stroke();
    } else if (kind === 'heavy') {
      stamp('중량물', 256, 150, 96, '#7a1d12', -0.03);
      stamp('2인 이상', 256, 300, 64, '#7a1d12', 0.02);
      label(320, 380);
    } else if (kind === 'fragile') {
      stamp('취급주의', 256, 130, 86, '#d41a1a', -0.04);
      // 깨진 잔
      g.strokeStyle = '#d41a1a'; g.lineWidth = 10;
      g.beginPath(); g.moveTo(170, 230); g.lineTo(200, 380); g.lineTo(312, 380); g.lineTo(342, 230); g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(256, 380); g.lineTo(256, 450); g.moveTo(210, 455); g.lineTo(302, 455); g.stroke();
      g.beginPath(); g.moveTo(230, 240); g.lineTo(250, 290); g.lineTo(236, 320); g.lineTo(262, 360); g.stroke();
      stamp('FRAGILE', 256, 490, 30, '#d41a1a', 0, 'Black Han Sans', false);
    } else if (kind === 'live') {
      stamp('생물', 256, 140, 110, '#1d6b2b', -0.06);
      for (let i = 0; i < 6; i++) { g.fillStyle = '#2a1608'; g.beginPath(); g.arc(120 + (i % 3) * 136, 300 + Math.floor(i / 3) * 90, 18, 0, Math.PI * 2); g.fill(); }
      stamp('뒤집지 마세요', 256, 470, 40, '#1d6b2b', 0.03, 'Jua', false);
    } else if (kind === 'bomb') {
      stamp('수상함', 256, 120, 96, '#222', 0.05);
      g.font = '120px "Black Han Sans"'; g.fillStyle = '#222'; g.fillText('?', 256, 300);
      stamp('발신인 없음', 256, 450, 40, '#222', -0.04, 'Jua', false);
    }
    return toTex(c);
  });
}

export function textTex(text, opts = {}) {
  const key = 'text:' + text + JSON.stringify(opts);
  return cached(key, () => {
    const w = opts.w || 512, h = opts.h || 128;
    const [c, g] = canvas(w, h);
    if (opts.bg) { g.fillStyle = opts.bg; g.fillRect(0, 0, w, h); }
    g.fillStyle = opts.color || '#fff';
    g.textAlign = opts.align || 'center';
    g.textBaseline = 'middle';
    g.font = `${opts.size || 64}px "${opts.font || 'Black Han Sans'}"`;
    if (opts.stroke) { g.strokeStyle = opts.stroke; g.lineWidth = opts.strokeW || 8; g.lineJoin = 'round'; g.strokeText(text, opts.align === 'left' ? 10 : w / 2, h / 2); }
    g.fillText(text, opts.align === 'left' ? 10 : w / 2, h / 2);
    return toTex(c);
  });
}
