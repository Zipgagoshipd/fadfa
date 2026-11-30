import * as THREE from 'three';

function softDot(size = 64) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const VERT = `
attribute float size;
attribute float alpha;
attribute vec3 pcolor;
varying float vAlpha;
varying vec3 vColor;
uniform float uScale;
void main() {
  vAlpha = alpha;
  vColor = pcolor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = size * uScale / -mv.z;
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
uniform sampler2D map;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 t = texture2D(map, gl_PointCoord);
  gl_FragColor = vec4(vColor, t.a * vAlpha);
  if (gl_FragColor.a < 0.01) discard;
}`;

class PointPool {
  constructor(scene, max, blending = THREE.NormalBlending) {
    this.max = max;
    this.n = 0;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('pcolor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: softDot() }, uScale: { value: 600 } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
    this.p = [];
  }
  spawn(o) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({
      x: o.x, y: o.y, z: o.z, vx: o.vx || 0, vy: o.vy || 0, vz: o.vz || 0,
      life: o.life || 1, t: 0, s0: o.size || 0.5, s1: o.size1 ?? (o.size || 0.5) * 1.8,
      a0: o.alpha ?? 0.8, r: o.r ?? 1, g: o.g ?? 1, b: o.b ?? 1, grav: o.grav ?? 0, drag: o.drag ?? 2,
    });
  }
  update(dt) {
    const arr = this.p;
    let w = 0;
    for (let i = 0; i < arr.length; i++) {
      const q = arr[i];
      q.t += dt;
      if (q.t >= q.life) continue;
      q.vy += q.grav * dt;
      const d = Math.exp(-q.drag * dt);
      q.vx *= d; q.vy *= q.grav ? 1 : d; q.vz *= d;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.y < 0.02 && q.grav) { q.y = 0.02; q.vy *= -0.3; q.vx *= 0.6; q.vz *= 0.6; }
      arr[w++] = q;
    }
    arr.length = w;
    for (let i = 0; i < w; i++) {
      const q = arr[i];
      const k = q.t / q.life;
      this.pos[i * 3] = q.x; this.pos[i * 3 + 1] = q.y; this.pos[i * 3 + 2] = q.z;
      this.col[i * 3] = q.r; this.col[i * 3 + 1] = q.g; this.col[i * 3 + 2] = q.b;
      this.size[i] = q.s0 + (q.s1 - q.s0) * k;
      this.alpha[i] = q.a0 * (1 - k) * Math.min(1, q.t * 12);
    }
    this.geo.setDrawRange(0, w);
    for (const n of ['position', 'pcolor', 'size', 'alpha']) this.geo.attributes[n].needsUpdate = true;
  }
}

// 상자 조각 같은 작은 파편
class Debris {
  constructor(scene, max = 160) {
    this.max = max;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    this.mesh = new THREE.InstancedMesh(geo, this.mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    scene.add(this.mesh);
    this.p = [];
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.s = new THREE.Vector3();
    this.c = new THREE.Color();
  }
  spawn(o) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({ ...o, t: 0, rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6, wx: (Math.random() - 0.5) * 16, wy: (Math.random() - 0.5) * 16, life: o.life || 2.2 });
  }
  update(dt) {
    let w = 0;
    for (const q of this.p) {
      q.t += dt;
      if (q.t > q.life) continue;
      q.vy -= 22 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      const floor = q.floor ?? 0;
      if (q.y < floor + q.sy * 0.5) { q.y = floor + q.sy * 0.5; q.vy *= -0.35; q.vx *= 0.7; q.vz *= 0.7; q.wx *= 0.6; q.wy *= 0.6; }
      q.rx += q.wx * dt; q.ry += q.wy * dt;
      this.p[w++] = q;
    }
    this.p.length = w;
    for (let i = 0; i < w; i++) {
      const q = this.p[i];
      const fade = q.t > q.life - 0.4 ? (q.life - q.t) / 0.4 : 1;
      this.e.set(q.rx, q.ry, q.rz);
      this.q.setFromEuler(this.e);
      this.v.set(q.x, q.y, q.z);
      this.s.set(q.sx * fade, q.sy * fade, q.sz * fade);
      this.m.compose(this.v, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      this.c.setHex(q.color || 0xc49a6c);
      this.mesh.setColorAt(i, this.c);
    }
    this.mesh.count = w;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

class Rings {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.geo = new THREE.RingGeometry(0.85, 1, 48);
    this.geo.rotateX(-Math.PI / 2);
  }
  spawn(x, y, z, r, color = 0xffffff, life = 0.45) {
    const m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false }));
    m.position.set(x, y + 0.03, z);
    m.renderOrder = 4;
    this.scene.add(m);
    this.list.push({ m, t: 0, life, r });
  }
  update(dt) {
    this.list = this.list.filter((o) => {
      o.t += dt;
      const k = o.t / o.life;
      if (k >= 1) { this.scene.remove(o.m); o.m.material.dispose(); return false; }
      const s = 0.2 + o.r * (1 - Math.pow(1 - k, 3));
      o.m.scale.setScalar(s);
      o.m.material.opacity = 0.9 * (1 - k);
      return true;
    });
  }
}

class Flashes {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.geo = new THREE.IcosahedronGeometry(1, 2);
  }
  boom(x, y, z, r) {
    const light = new THREE.PointLight(0xffa040, 60, r * 5, 2);
    light.position.set(x, y + 1, z);
    this.scene.add(light);
    const mat = new THREE.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 1, depthWrite: false });
    const ball = new THREE.Mesh(this.geo, mat);
    ball.position.set(x, y + 0.6, z);
    this.scene.add(ball);
    this.list.push({ light, ball, t: 0, r });
  }
  update(dt) {
    this.list = this.list.filter((o) => {
      o.t += dt;
      const k = o.t / 0.45;
      if (k >= 1) { this.scene.remove(o.light); this.scene.remove(o.ball); o.ball.material.dispose(); return false; }
      o.light.intensity = 60 * (1 - k);
      o.ball.scale.setScalar(0.3 + o.r * 0.55 * Math.pow(k, 0.4));
      o.ball.material.opacity = 1 - k;
      o.ball.material.color.setHSL(0.1 - k * 0.08, 1, 0.75 - k * 0.4);
      return true;
    });
  }
}

export class FX {
  constructor(scene, overlay, camera) {
    this.scene = scene;
    this.camera = camera;
    this.overlay = overlay;
    this.smoke = new PointPool(scene, 900, THREE.NormalBlending);
    this.glow = new PointPool(scene, 500, THREE.AdditiveBlending);
    this.debris = new Debris(scene);
    this.rings = new Rings(scene);
    this.flashes = new Flashes(scene);
    this.shakeAmt = 0;
    this.popups = [];
    this.tmpV = new THREE.Vector3();
  }

  dust(x, y, z, n = 6, spread = 1, color = [0.92, 0.88, 0.8]) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = (0.8 + Math.random() * 1.8) * spread;
      this.smoke.spawn({ x: x + Math.cos(a) * 0.15, y: y + 0.08, z: z + Math.sin(a) * 0.15, vx: Math.cos(a) * s, vy: 0.4 + Math.random() * 0.8, vz: Math.sin(a) * s, life: 0.45 + Math.random() * 0.35, size: 0.35 * spread + 0.15, size1: 0.9 * spread + 0.3, alpha: 0.55, r: color[0], g: color[1], b: color[2], drag: 4 });
    }
  }

  puff(x, y, z, n = 14, color = [1, 1, 1], size = 1) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI - Math.PI / 2;
      const s = 1.5 + Math.random() * 2.5;
      this.smoke.spawn({ x, y, z, vx: Math.cos(a) * Math.cos(b) * s, vy: Math.sin(b) * s + 0.8, vz: Math.sin(a) * Math.cos(b) * s, life: 0.6 + Math.random() * 0.5, size: 0.5 * size, size1: 1.6 * size, alpha: 0.85, r: color[0], g: color[1], b: color[2], drag: 3 });
    }
  }

  sparks(x, y, z, n = 10, color = [1, 0.85, 0.3], speed = 5) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random());
      this.glow.spawn({ x, y, z, vx: Math.cos(a) * s, vy: 2 + Math.random() * 4, vz: Math.sin(a) * s, life: 0.35 + Math.random() * 0.3, size: 0.22, size1: 0.05, alpha: 1, r: color[0], g: color[1], b: color[2], grav: -14, drag: 1 });
    }
  }

  confetti(x, y, z, n = 60) {
    const cols = [[1, 0.35, 0.2], [1, 0.8, 0.1], [0.2, 0.6, 1], [1, 0.45, 0.7], [0.2, 0.85, 0.45]];
    for (let i = 0; i < n; i++) {
      const c = cols[i % cols.length];
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * 5;
      this.glow.spawn({ x, y, z, vx: Math.cos(a) * s, vy: 5 + Math.random() * 7, vz: Math.sin(a) * s, life: 1.6 + Math.random(), size: 0.18, size1: 0.14, alpha: 1, r: c[0], g: c[1], b: c[2], grav: -9, drag: 1.4 });
    }
  }

  boom(x, y, z, r = 4) {
    this.flashes.boom(x, y, z, r);
    this.puff(x, y + 0.5, z, 26, [0.35, 0.33, 0.32], 1.6);
    this.sparks(x, y + 0.5, z, 30, [1, 0.7, 0.2], 9);
    this.rings.spawn(x, y, z, r * 1.2, 0xfff1c0, 0.5);
  }

  pieces(x, y, z, n = 10, color = 0xc49a6c, size = 0.18, speed = 4) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random());
      this.debris.spawn({ x, y, z, vx: Math.cos(a) * s, vy: 3 + Math.random() * 4, vz: Math.sin(a) * s, sx: size * (0.6 + Math.random()), sy: size * 0.25, sz: size * (0.6 + Math.random()), color });
    }
  }

  shake(a) { this.shakeAmt = Math.min(1.6, this.shakeAmt + a); }

  // 화면 위 숫자 팝업 (DOM)
  popup(x, y, z, text, cls = '') {
    const el = document.createElement('div');
    el.className = 'popup ' + cls;
    el.textContent = text;
    this.overlay.appendChild(el);
    this.popups.push({ el, x, y, z, t: 0, life: 1.3 });
  }

  update(dt, camera) {
    this.smoke.update(dt);
    this.glow.update(dt);
    this.debris.update(dt);
    this.rings.update(dt);
    this.flashes.update(dt);
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.2);
    const w = window.innerWidth, h = window.innerHeight;
    this.popups = this.popups.filter((p) => {
      p.t += dt;
      if (p.t > p.life) { p.el.remove(); return false; }
      this.tmpV.set(p.x, p.y + p.t * 1.2, p.z).project(camera);
      const k = p.t / p.life;
      const sc = k < 0.15 ? 0.6 + k / 0.15 * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.6);
      p.el.style.transform = `translate(${(this.tmpV.x * 0.5 + 0.5) * w}px, ${(-this.tmpV.y * 0.5 + 0.5) * h}px) translate(-50%, -50%) scale(${sc})`;
      p.el.style.opacity = k > 0.7 ? (1 - k) / 0.3 : 1;
      return true;
    });
  }

  clear() {
    for (const p of this.popups) p.el.remove();
    this.popups = [];
  }
}
