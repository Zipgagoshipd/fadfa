import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { defineProp } from '../propdefs.js';
import { NpcEnt } from '../sim.js';
import { RAPIER } from '../physics.js';
import { GROUPS } from '../../config.js';
import { grimeTex, signTex, canvas, toTex } from '../../engine/canvasTex.js';
import { mats, decal } from './common.js';
import { mulberry32, clamp, formatWon } from '../../util/math.js';

const ARENA = { minX: -12, maxX: 12, minZ: -8, maxZ: 7.5 };
const PEN = { x0: -3.2, x1: 3.2, z0: -7.6, z1: -4.0, h: 0.62 };
const inPen = (t) => t.x > PEN.x0 + 0.15 && t.x < PEN.x1 - 0.15 && t.z > PEN.z0 + 0.15 && t.z < PEN.z1 - 0.12;

defineProp('haybale', {
  shape: 'box', size: [0.55, 0.32, 0.38], mass: 14, impact: 'soft', friction: 0.9,
  build() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new RoundedBoxGeometry(1.1, 0.64, 0.76, 2, 0.08), new THREE.MeshStandardMaterial({ map: grimeTex('hay', '#d9b45a', { blots: 120, noise: 40, repeat: [1, 1] }), roughness: 1 }));
    g.add(m);
    for (const x of [-0.3, 0.3]) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.39, 0.012, 4, 20), new THREE.MeshStandardMaterial({ color: 0x7a4b20 })); b.rotation.y = Math.PI / 2; b.scale.set(1, 0.85, 1); b.position.x = x; g.add(b); }
    return g;
  },
});
defineProp('pail', {
  shape: 'cyl', size: [0.18, 0.18], mass: 1.5, impact: 'metal',
  build() {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.36, 18, 1, true), new THREE.MeshStandardMaterial({ color: 0xa6adb4, metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide }));
    g.add(m);
    return g;
  },
});

// ───────── 닭 / 대장닭 / 양 (호스트) ─────────
class Chicken extends NpcEnt {
  constructor(sim, logic, pos, gold) {
    super(sim, 'chicken', pos, { init: { gold: gold ? 1 : 0 }, grabbable: true, animal: true, half: 0.1, r: 0.2, mass: 2.4, hh: 0.3, radius: 0.24, friction: 0.2 });
    this.logic = logic;
    this.gold = gold;
    this.st = 'wander';
    this.t = Math.random() * 2;
    this.tx = pos.x; this.tz = pos.z;
    this.d = [0, 0];
    this.stun = 0;
    this.impactSound = 'chicken';
    this.inPen = false;
  }
  onPicked(p) { this.st = 'held'; this.sim.emit({ t: 'sfx', n: 'cluck', p: [this.cur.x, this.cur.y, this.cur.z] }); }
  onReleased() { this.st = 'stunned'; this.stun = 1.0; }
  preStep(dt) {
    super.preStep(dt);
    if (!this.body || this.heldBy) return;
    const L = this.logic;
    const t = this.body.translation();
    this.grounded = t.y < 0.42;
    this.t -= dt;
    this.d[0] = 0;
    if (this.stun > 0) { this.stun -= dt; this.d[0] = 2; if (this.stun <= 0) this.st = 'wander'; return; }
    const pen = inPen(t);
    // 가장 가까운 플레이어
    let near = null, nd = 1e9;
    for (const p of this.sim.players) {
      const pt = p.body.translation();
      const d = Math.hypot(pt.x - t.x, pt.z - t.z);
      if (d < nd) { nd = d; near = pt; }
    }
    const speed = this.gold ? 6.0 : 4.9;
    if (!pen && near && nd < 3.6 && L.playing) {
      // 도망: 반대 방향 + 지그재그
      let ax = t.x - near.x, az = t.z - near.z;
      const l = Math.hypot(ax, az) || 1;
      ax /= l; az /= l;
      const jink = Math.sin(this.sim.time * 3 + this.id) * 0.7;
      let fx = ax - az * jink, fz = az + ax * jink;
      // 벽 피하기
      if (t.x < ARENA.minX + 1.2) fx += 1.2; if (t.x > ARENA.maxX - 1.2) fx -= 1.2;
      if (t.z < ARENA.minZ + 1.2) fz += 1.2; if (t.z > ARENA.maxZ - 1.2) fz -= 1.2;
      if (t.z < PEN.z1 + 1 && t.x > PEN.x0 - 0.5 && t.x < PEN.x1 + 0.5) fz += 1;
      this.walkTo(t.x + fx * 3, t.z + fz * 3, speed, dt, 0.1);
      this.d[0] = nd < 1.6 ? 2 : 0;
      if (nd < 1.3 && this.grounded && Math.random() < dt * 2.2) {
        const v = this.body.linvel();
        this.body.setLinvel({ x: v.x * 1.3, y: 4.2, z: v.z * 1.3 }, true);
        this.sim.emit({ t: 'sfx', n: 'cluck', p: [t.x, t.y, t.z] });
      }
    } else {
      if (this.t <= 0) {
        this.t = 1.5 + Math.random() * 2.5;
        if (pen) { this.tx = PEN.x0 + 0.6 + Math.random() * (PEN.x1 - PEN.x0 - 1.2); this.tz = -6.2 + Math.random() * 1.7; }
        else { this.tx = clamp(t.x + (Math.random() - 0.5) * 5, ARENA.minX + 1, ARENA.maxX - 1); this.tz = clamp(t.z + (Math.random() - 0.5) * 5, PEN.z1 + 0.8, ARENA.maxZ - 1); }
        if (Math.random() < 0.3) this.sim.emit({ t: 'sfx', n: 'cluck', p: [t.x, t.y, t.z], v: 0.4 });
      }
      const arrived = this.walkTo(this.tx, this.tz, 1.2, dt, 0.3);
      if (arrived) this.d[0] = 1; // 모이 쪼기
    }
  }
  escape() {
    // 닭장 탈출: 울타리 넘어 점프
    const t = this.body.translation();
    this.body.setLinvel({ x: (Math.random() - 0.5) * 2, y: 7.5, z: 5.5 }, true);
    this.stun = 0.9; this.st = 'stunned';
    this.sim.emit({ t: 'sfx', n: 'flap', p: [t.x, t.y, t.z] });
    this.sim.emit({ t: 'pop', p: [t.x, t.y + 1, t.z], txt: '탈주', c: 'bad' });
  }
}

class Rooster extends NpcEnt {
  constructor(sim, logic, pos) {
    super(sim, 'rooster', pos, { grabbable: false, half: 0.35, r: 0.55, mass: 40, hh: 0.95, radius: 0.6, friction: 0.3 });
    this.logic = logic;
    this.d = [0, 0];
    this.stun = 0;
    this.cool = 2;
    this.windT = 0;
    this.impactSound = 'chicken';
  }
  onPicked(p) {
    this.carrier = p; p.speedMul = 0.62; this.knocked = false;
    this.sim.emit({ t: 'sfx', n: 'cluck', p: [this.cur.x, this.cur.y, this.cur.z] });
  }
  onReleased(p) { if (p) p.speedMul = 1; this.carrier = null; this.stun = 2.2; this.grabbable = true; }
  // 몸날리기나 던진 물건에 맞으면 기절 (그동안 잡을 수 있음)
  stunNow() {
    if (this.stun > 0.5) return;
    const t = this.body.translation();
    this.stun = 4.5; this.grabbable = true; this.windT = 0;
    this.body.setLinvel({ x: 0, y: 3.5, z: 0 }, true);
    this.sim.emit({ t: 'fx', n: 'hit', p: [t.x, t.y + 0.6, t.z] });
    this.sim.emit({ t: 'fx', n: 'feathers', p: [t.x, t.y + 0.4, t.z] });
    this.sim.emit({ t: 'sfx', n: 'bonk', p: [t.x, t.y, t.z] });
    this.sim.emit({ t: 'sfx', n: 'cluck', p: [t.x, t.y, t.z] });
    this.sim.emit({ t: 'pop', p: [t.x, t.y + 1.6, t.z], txt: '기절', c: 'good' });
  }
  preStep(dt) {
    super.preStep(dt);
    if (!this.body) return;
    const t = this.body.translation();
    this.grounded = t.y < 1.1;
    if (this.heldBy) {
      this.holdT = (this.holdT || 0) + dt;
      this.d[0] = 2;
      if (this.holdT > 7 && !inPen(t)) { const p = this.heldBy; this.sim.releaseHeld(p, 'drop'); this.sim.knock(p, { x: Math.random() - 0.5, z: 1 }, 6, 6, { force: true }); this.stun = 0; this.grabbable = false; }
      return;
    }
    this.holdT = 0;
    // 몸날리기 판정은 거리로 (충돌 이벤트를 놓쳐도 잡히게)
    for (const p of this.sim.players) {
      if (p.state !== 'dive' || p.holding || p.heavy) continue;
      const pt = p.body.translation();
      if (Math.hypot(pt.x - t.x, pt.z - t.z) > 1.2 || Math.abs(pt.y - t.y) > 1.5) continue;
      if (this.stun > 0 && p !== this.stunBy) {
        p.state = 'normal'; p.stateT = 0;
        this.sim.pickUp(p, this);
        this.sim.emit({ t: 'fx', n: 'feathers', p: [t.x, t.y, t.z] });
        return;
      }
      if (this.stun > 0) continue;
      this.stunNow();
      // 부딪힌 사람은 튕겨 나옴 → 잡기 버튼이나 한 번 더 몸날리기로 잡음
      this.stunBy = p;
      p.state = 'normal'; p.stateT = 0; p.recover = 0.25;
      const pv = p.body.linvel();
      p.body.setLinvel({ x: -pv.x * 0.3, y: 3, z: -pv.z * 0.3 }, true);
      break;
    }
    if (this.stun > 0) {
      this.stun -= dt; this.grabbable = true; this.knocked = true; this.d[0] = 0;
      if (this.stunBy && this.stun < 4.1) this.stunBy = null;
      // 바닥에서만 미끄러짐 줄이기 (던져서 날아가는 중엔 그대로)
      if (t.y < 1.05) {
        const v = this.body.linvel();
        this.body.setLinvel({ x: v.x * 0.9, y: v.y, z: v.z * 0.9 }, true);
      }
      if (this.stun <= 0) { this.grabbable = false; this.knocked = false; this.cool = 1.2; }
      return;
    }
    this.knocked = false;
    this.grabbable = false;
    if (inPen(t)) { this.walkTo(0, -6, 0.8, dt, 0.5); this.d[0] = 1; return; }
    // 가장 가까운 플레이어 추격 (닭 들고 가는 사람은 봐줌)
    let near = null, nd = 1e9;
    for (const p of this.sim.players) {
      if (p.state !== 'normal' || p.frozen || (p.holding && p.holding.kind === 'npc') || p.grace > 0) continue;
      const pt = p.body.translation();
      const d = Math.hypot(pt.x - t.x, pt.z - t.z);
      if (d < nd) { nd = d; near = p; }
    }
    this.cool -= dt;
    // 한 대 치고 나면 한동안 으스대며 딴 데 돌아다님 (혼자일 때 더 오래)
    if (this.strutT > 0 && this.windT <= 0) {
      this.strutT -= dt;
      if (!this.strutTo || Math.hypot(this.strutTo.x - t.x, this.strutTo.z - t.z) < 0.8) {
        const a = Math.random() * Math.PI * 2;
        this.strutTo = { x: clamp(t.x + Math.cos(a) * 5, ARENA.minX + 2, ARENA.maxX - 2), z: clamp(t.z + Math.sin(a) * 5, PEN.z1 + 2, ARENA.maxZ - 2) };
      }
      this.walkTo(this.strutTo.x, this.strutTo.z, 2.2, dt, 0.5);
      this.d[0] = 1;
      return;
    }
    // 공격 전에 날개 퍼덕이며 멈춤 (이때 몸날리면 됨)
    if (this.windT > 0) {
      this.windT -= dt;
      this.d[0] = 2;
      const v = this.body.linvel();
      this.body.setLinvel({ x: v.x * 0.8, y: v.y, z: v.z * 0.8 }, true);
      if (this.windT <= 0) {
        const n = this.logic.n;
        this.cool = n <= 1 ? 4 : n === 2 ? 2.6 : 1.8;
        if (near && nd < 1.7) {
          const pt = near.body.translation();
          if (this.sim.knock(near, { x: pt.x - t.x, z: pt.z - t.z }, 8, 5, { by: this })) {
            this.strutT = n <= 1 ? 4.5 : n === 2 ? 3 : 2;
            this.strutTo = null;
          }
          this.sim.emit({ t: 'sfx', n: 'bonk', p: [pt.x, pt.y, pt.z] });
        }
        const f = near ? near.body.translation() : t;
        const dx = f.x - t.x, dz = f.z - t.z, l = Math.hypot(dx, dz) || 1;
        this.body.setLinvel({ x: dx / l * 7, y: 2.5, z: dz / l * 7 }, true);
      }
      return;
    }
    if (!near) {
      // 노릴 사람 없으면 어슬렁
      if (!this.strutTo || Math.hypot(this.strutTo.x - t.x, this.strutTo.z - t.z) < 0.8) this.strutTo = { x: clamp(t.x + (Math.random() - 0.5) * 8, ARENA.minX + 2, ARENA.maxX - 2), z: clamp(t.z + (Math.random() - 0.5) * 8, PEN.z1 + 2, ARENA.maxZ - 2) };
      this.walkTo(this.strutTo.x, this.strutTo.z, 1.6, dt, 0.5);
      this.d[0] = 1;
    }
    if (near) {
      const pt = near.body.translation();
      this.walkTo(pt.x, pt.z, nd < 3 ? 4.6 : 2.8, dt, 0.9);
      this.d[0] = 0;
      if (nd < 1.9 && this.cool <= 0) {
        this.windT = 0.55;
        this.sim.emit({ t: 'sfx', n: 'rooster', p: [t.x, t.y, t.z], v: 0.6 });
        this.sim.emit({ t: 'sfx', n: 'flap', p: [t.x, t.y, t.z] });
      }
    }
  }
}

class Sheep extends NpcEnt {
  constructor(sim, logic, pos) {
    super(sim, 'sheep', pos, { grabbable: true, animal: true, half: 0.25, r: 0.4, mass: 30, hh: 0.5, radius: 0.45, friction: 0.4 });
    this.logic = logic;
    this.d = [0, 0];
    this.t = 0;
    this.tx = pos.x; this.tz = pos.z;
    this.impactSound = 'soft';
  }
  onPicked(p) { p.speedMul = 0.6; this.carrier = p; this.sim.emit({ t: 'voice', id: this.id, v: 'baa' }); this.sim.emit({ t: 'sfx', n: 'baa', p: [this.cur.x, this.cur.y, this.cur.z] }); }
  // 던져지면 착지할 때까지 걷기 멈춤 (안 그러면 공중에서 멈춰서 닭장에 못 들어감)
  onReleased(p) { if (p) p.speedMul = 1; this.carrier = null; this.stun = 1.2; }
  preStep(dt) {
    super.preStep(dt);
    if (!this.body || this.heldBy) return;
    if (this.stun > 0) { this.stun -= dt; this.d[0] = 0; return; }
    this.t -= dt;
    const t = this.body.translation();
    if (this.t <= 0) {
      this.t = 3 + Math.random() * 4;
      if (inPen(t)) { this.tx = PEN.x0 + 1 + Math.random() * 4; this.tz = -6.0 + Math.random() * 1.4; }
      else { this.tx = clamp(t.x + (Math.random() - 0.5) * 6, ARENA.minX + 1, ARENA.maxX - 1); this.tz = clamp(t.z + (Math.random() - 0.5) * 6, PEN.z1 + 1, ARENA.maxZ - 1); }
      if (Math.random() < 0.4) this.sim.emit({ t: 'sfx', n: 'baa', p: [t.x, t.y, t.z], v: 0.5 });
    }
    const arrived = this.walkTo(this.tx, this.tz, 0.9, dt, 0.4);
    this.d[0] = arrived ? 1 : 0;
  }
}

// ───────── 정적 배치 ─────────
function fence(b, x0, z0, x1, z1, mat, h = 1.0, opts = {}) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const ang = Math.atan2(z1 - z0, x1 - x0);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  b.box(cx, h / 2, cz, len, h, 0.12, null, { rotY: -ang });
  if (!b.group) return;
  const n = Math.max(1, Math.round(len / 1.6));
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, h + 0.1, 0.12), mat);
    post.position.set(x0 + (x1 - x0) * k, (h + 0.1) / 2, z0 + (z1 - z0) * k);
    post.castShadow = true; b.group.add(post);
  }
  for (const y of opts.rails || [h * 0.4, h * 0.85]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.08, 0.05), mat);
    rail.position.set(cx, y, cz); rail.rotation.y = -ang; rail.castShadow = true; b.group.add(rail);
  }
  if (opts.wire) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(len, h), opts.wire);
    w.position.set(cx, h / 2, cz); w.rotation.y = -ang; b.group.add(w);
  }
}

function buildStatic(b) {
  const g = b.group;
  const refs = {};
  if (g) {
    const grass = new THREE.Mesh(new THREE.PlaneGeometry(90, 70), new THREE.MeshStandardMaterial({ map: grimeTex('grass', '#6f9a3f', { blots: 220, noise: 26, repeat: [14, 11] }), roughness: 1 }));
    grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; g.add(grass);
    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(8.5, 5.2), new THREE.MeshStandardMaterial({ map: grimeTex('dirt', '#8a6a46', { blots: 120, noise: 30, repeat: [2, 1.3] }), roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 }));
    dirt.rotation.x = -Math.PI / 2; dirt.position.set(0, 0.004, -5.8); dirt.receiveShadow = true; g.add(dirt);
    const path = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 12), dirt.material);
    path.rotation.x = -Math.PI / 2; path.position.set(0, 0.003, 2); path.receiveShadow = true; g.add(path);
    const puddle = new THREE.Mesh(new THREE.CircleGeometry(1.6, 28), new THREE.MeshStandardMaterial({ color: 0x4a3622, roughness: 0.08, metalness: 0.3 }));
    puddle.rotation.x = -Math.PI / 2; puddle.scale.set(1.4, 1, 1); puddle.position.set(7, 0.008, 3.5); g.add(puddle);
    refs.puddle = puddle;
  }
  b.box(0, -0.5, 0, 90, 1, 70, null);
  const wood = g ? new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.9 }) : null;
  // 바깥 울타리
  fence(b, ARENA.minX, ARENA.minZ, ARENA.maxX, ARENA.minZ, wood, 1.1);
  fence(b, ARENA.minX, ARENA.minZ, ARENA.minX, ARENA.maxZ, wood, 1.1);
  fence(b, ARENA.maxX, ARENA.minZ, ARENA.maxX, ARENA.maxZ, wood, 1.1);
  b.wall(0, 1.5, ARENA.maxZ + 0.2, 26, 3, 0.4);
  b.wall(0, 4, ARENA.minZ - 0.2, 26, 8, 0.4);
  b.wall(ARENA.minX - 0.2, 4, 0, 0.4, 8, 18);
  b.wall(ARENA.maxX + 0.2, 4, 0, 0.4, 8, 18);
  // 닭장 울타리 (남쪽 면 낮음)
  const wire = g ? new THREE.MeshStandardMaterial({ map: (() => { const [c, x] = canvas(128, 128); x.strokeStyle = 'rgba(210,210,210,0.85)'; x.lineWidth = 3; for (let i = -128; i < 256; i += 16) { x.beginPath(); x.moveTo(i, 0); x.lineTo(i + 128, 128); x.stroke(); x.beginPath(); x.moveTo(i + 128, 0); x.lineTo(i, 128); x.stroke(); } const t = toTex(c, { repeat: [6, 1] }); return t; })(), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.6 }) : null;
  const pw = g ? new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.8 }) : null;
  fence(b, PEN.x0, PEN.z1, PEN.x1, PEN.z1, pw, PEN.h, { rails: [PEN.h], wire });
  fence(b, PEN.x0, PEN.z0, PEN.x0, PEN.z1, pw, PEN.h, { rails: [PEN.h], wire });
  fence(b, PEN.x1, PEN.z0, PEN.x1, PEN.z1, pw, PEN.h, { rails: [PEN.h], wire });
  // 닭집 (뒤쪽)
  if (g) {
    const hut = new THREE.Group();
    const walls = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.6, 1.3), new THREE.MeshStandardMaterial({ map: grimeTex('planks', '#b07a48', { planks: 7, noise: 14 }), roughness: 0.9 }));
    walls.position.y = 0.8; walls.castShadow = true; walls.receiveShadow = true; hut.add(walls);
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xb8322a, roughness: 0.7 });
    for (const s of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.08, 1.0), roofMat);
      r.position.set(0, 1.85, s * 0.36); r.rotation.x = s * 0.55; r.castShadow = true; hut.add(r);
    }
    const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.6), new THREE.MeshStandardMaterial({ color: 0x1a120b }));
    hole.position.set(0, 0.5, 0.66); hut.add(hole);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.42), new THREE.MeshStandardMaterial({ map: signTex('양계장', { w: 512, h: 128, bg: '#f6efdc', fg: '#8a2a1c' }), roughness: 0.7 }));
    sign.position.set(0, 1.3, 0.66); hut.add(sign);
    hut.position.set(0, 0, -7.2);
    g.add(hut);
  }
  b.wall(0, 0.8, -7.2, 3.4, 1.6, 1.3);
  // 헛간 (오른쪽 위), 트랙터, 나무
  if (g) {
    const barn = new THREE.Group();
    const bw = new THREE.Mesh(new THREE.BoxGeometry(5, 3.6, 4), new THREE.MeshStandardMaterial({ color: 0xa8332a, roughness: 0.8 }));
    bw.position.y = 1.8; bw.castShadow = true; barn.add(bw);
    const roof = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 2.9, 5.2, 3, 1, false), new THREE.MeshStandardMaterial({ color: 0x5a3a2a, roughness: 0.8 }));
    roof.rotation.z = Math.PI / 2; roof.rotation.x = Math.PI / 6; roof.position.y = 4.0; roof.scale.set(1, 1, 0.75); barn.add(roof);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.6), new THREE.MeshStandardMaterial({ color: 0xf2e6d0, roughness: 0.8 }));
    door.position.set(0, 1.3, 2.01); barn.add(door);
    barn.position.set(15.2, 0, -5.4);
    g.add(barn);
    // 트랙터
    const tr = new THREE.Group();
    const tb = new THREE.Mesh(new RoundedBoxGeometry(1.4, 1.0, 2.2, 3, 0.15), new THREE.MeshStandardMaterial({ color: 0x2f8a3a, roughness: 0.5 }));
    tb.position.y = 1.0; tb.castShadow = true; tr.add(tb);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.0, 1.0), new THREE.MeshStandardMaterial({ color: 0x2f8a3a, roughness: 0.5 }));
    cab.position.set(0, 1.9, -0.45); tr.add(cab);
    const tire = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 });
    for (const [x, z, r] of [[-0.85, -0.6, 0.65], [0.85, -0.6, 0.65], [-0.75, 0.8, 0.4], [0.75, 0.8, 0.4]]) {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.4, 20).rotateZ(Math.PI / 2), tire); w.position.set(x, r, z); w.castShadow = true; tr.add(w);
    }
    tr.position.set(-9.5, 0, -5.2); tr.rotation.y = 0.5;
    g.add(tr);
    // 나무
    const leaf = new THREE.MeshStandardMaterial({ color: 0x3f7a2e, roughness: 0.9 });
    const trunk = new THREE.MeshStandardMaterial({ color: 0x6a4a2a, roughness: 0.9 });
    for (const [x, z, s] of [[-14, -6, 1.2], [-14.5, 1, 1], [14, -2, 1.3], [14.2, 4, 1], [-13.5, 6, 0.9], [6, -10, 1.4], [-6, -10.5, 1.3]]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.25 * s, 1.6 * s, 8), trunk); t.position.set(x, 0.8 * s, z); t.castShadow = true; g.add(t);
      const l = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 * s, 1), leaf); l.position.set(x, 2.3 * s, z); l.castShadow = true; g.add(l);
    }
    // 허수아비 판
    decal(g, signTex('닭 잡다 다치면\n본인 책임', { w: 512, h: 320, bg: '#f6efdc', fg: '#3a2a1a', size: 64 }), -7.8, 1.3, ARENA.minZ + 0.12, 2.0, 1.25, [0, 0, 0]);
  }
    b.wall(-9.5, 1, -5.2, 1.6, 2, 2.4, { rot: undefined });
  // 조명: 노을
  if (g) {
    g.add(new THREE.HemisphereLight(0xffd9b0, 0x4a5a2a, 0.95));
    const sun = new THREE.DirectionalLight(0xffc07a, 2.6);
    sun.position.set(-14, 11, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera; sc.left = -16; sc.right = 16; sc.top = 13; sc.bottom = -13; sc.far = 50;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
    g.add(sun);
  }
  return refs;
}

class FarmLogic {
  constructor(sim, opts) {
    this.sim = sim;
    this.n = opts.players;
    this.rand = mulberry32(opts.seed || 11);
    this.total = 8 + this.n * 2;
    this.quota = Math.ceil(this.total * 0.6);
    this.timeMax = 140;
    this.time = this.timeMax;
    this.money = 0;
    this.playing = false;
    this.escBase = [0, 34, 22, 17, 15, 15][this.n] || 15;
    this.escT = this.escBase + 7;
    this.chickens = [];
    for (let i = 0; i < this.total; i++) {
      const x = -9 + this.rand() * 18, z = -2.5 + this.rand() * 8.5;
      const c = new Chicken(sim, this, { x, y: 0.4, z }, i < 1 + Math.floor(this.n / 3));
      sim.add(c);
      this.chickens.push(c);
    }
    this.sheep = sim.add(new Sheep(sim, this, { x: 8, y: 0.8, z: 4.5 }));
    this.roosterT = this.n <= 1 ? 55 : 35;
    this.rooster = null;
    for (const [m, x, z] of [['haybale', -6, 1.8], ['haybale', -5.2, 2.3], ['haybale', -5.6, 1.8], ['pail', 4, -2], ['bucket', 5.5, 5.8]]) sim.spawnProp(m, { x, y: 0.5, z }, { yaw: this.rand() * 6 });
    this.sheepIn = false;
    this.roosterIn = false;
  }
  spawnPoints(n) { const pts = []; for (let i = 0; i < n; i++) pts.push({ x: -2.4 + i * 1.2, y: 0, z: -2.6, yaw: Math.PI }); return pts; }
  respawnPoint() { return { x: 0, y: 0, z: 0 }; }
  start() { this.playing = true; }

  onCollision(a, b) {
    for (const [x, y] of [[a, b], [b, a]]) {
      // 다이브로 닭 잡기
      if (x.kind === 'player' && x.state === 'dive' && !x.holding && (y.model === 'chicken' || y.model === 'sheep' || (y.model === 'rooster' && y.stun > 0)) && !y.heldBy) {
        x.state = 'normal'; x.stateT = 0;
        this.sim.pickUp(x, y);
        const t = y.body.translation();
        this.sim.emit({ t: 'fx', n: 'feathers', p: [t.x, t.y, t.z] });
      } else if (x.kind === 'player' && x.state === 'dive' && y.model === 'rooster' && !(y.stun > 0)) {
        y.stunNow();
      } else if (y.model === 'rooster' && (x.kind === 'prop' || x.kind === 'npc') && x.thrownT < 1.2 && !x.heldBy && x.thrownBy) {
        // 던진 물건(닭, 건초 등)에 맞아도 기절
        const lv = x.lastVel;
        if (Math.hypot(lv.x, lv.y, lv.z) > 5) y.stunNow();
      }
    }
  }

  preStep(dt) {
    if (!this.playing) return;
    this.escT -= dt;
    if (this.escT <= 0) {
      this.escT = this.escBase * (this.roosterIn ? 2.2 : 1) + this.rand() * 7;
      const inside = this.chickens.filter((c) => c.alive && !c.heldBy && inPen(c.body.translation()));
      if (inside.length) inside[(this.rand() * inside.length) | 0].escape();
    }
    this.roosterT -= dt;
    if (this.roosterT <= 0 && !this.rooster) {
      this.rooster = this.sim.add(new Rooster(this.sim, this, { x: 10.5, y: 1.2, z: -4.5 }));
      this.sim.emit({ t: 'farm', a: 'rooster' });
      this.sim.emit({ t: 'sfx', n: 'rooster', p: [10.5, 1, -4.5] });
    }
    for (const p of this.sim.players) {
      const t = p.body.translation();
      const mud = Math.hypot((t.x - 7) / 1.4, t.z - 3.5) < 1.6;
      p.traction = mud ? 0.12 : 1;
    }
  }

  postStep() {
    let inside = 0, gold = 0;
    for (const c of this.chickens) {
      if (!c.alive) continue;
      const pin = !c.heldBy && inPen(c.body.translation());
      if (pin !== c.inPen) {
        c.inPen = pin;
        const t = c.body.translation();
        const v = c.gold ? 5000 : 1500;
        if (pin) { this.sim.emit({ t: 'pop', p: [t.x, t.y + 0.7, t.z], txt: '+' + formatWon(v), c: 'good' }); this.sim.emit({ t: 'sfx', n: 'ding', p: [t.x, t.y, t.z] }); if (c.thrownBy && c.thrownBy.stats) c.thrownBy.stats.delivered++; }
        else this.sim.emit({ t: 'pop', p: [t.x, t.y + 0.7, t.z], txt: '-' + formatWon(v), c: 'bad' });
      }
      if (c.inPen) { inside++; if (c.gold) gold++; }
    }
    this.inside = inside; this.goldIn = gold;
    const sIn = this.sheep && this.sheep.alive && !this.sheep.heldBy && inPen(this.sheep.body.translation());
    if (sIn && !this.sheepIn && !this.sheepPopped) {
      this.sheepPopped = true;
      const t = this.sheep.body.translation();
      this.sim.emit({ t: 'pop', p: [t.x, t.y + 1, t.z], txt: '양계장 완성 +7,000', c: 'good big' });
      this.sim.emit({ t: 'farm', a: 'sheep' });
      this.sim.emit({ t: 'sfx', n: 'baa', p: [t.x, t.y, t.z] });
    }
    this.sheepIn = sIn;
    const rIn = this.rooster && this.rooster.alive && !this.rooster.heldBy && inPen(this.rooster.body.translation());
    if (rIn && !this.roosterIn && !this.roosterPopped) {
      this.roosterPopped = true;
      const t = this.rooster.body.translation();
      this.sim.emit({ t: 'pop', p: [t.x, t.y + 1.5, t.z], txt: '대장 검거 +5,000', c: 'good big' });
      this.sim.emit({ t: 'sfx', n: 'ding', p: [t.x, t.y, t.z] });
    }
    this.roosterIn = rIn;
    this.money = (inside - gold) * 1500 + gold * 5000 + (this.sheepIn ? 7000 : 0) + (this.roosterIn ? 5000 : 0);
  }

  aimTargets(p, e) {
    if (e.kind !== 'npc') return null;
    const t = p.body.translation();
    return [{ x: clamp(t.x, PEN.x0 + 1, PEN.x1 - 1), y: 0.5, z: -5.4 }];
  }

  onFellOut(e) { if (e.kind === 'npc') e.body.setTranslation({ x: 0, y: 1, z: 2 }, true); else this.sim.despawn(e); }

  hud() {
    const k = 1 - this.time / this.timeMax;
    const mins = 16 * 60 + Math.floor(k * 3 * 60);
    return {
      clock: `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`,
      time: this.time, timeMax: this.timeMax,
      goal: { label: '닭장', cur: this.inside || 0, max: this.quota, unit: '마리' },
      money: this.money,
    };
  }
  endSequence() { this.playing = false; this.sim.emit({ t: 'farm', a: 'end' }); }
  endStep() { return true; }
  results() {
    const lines = [{ label: '닭 귀가', qty: (this.inside || 0) - (this.goldIn || 0), amount: ((this.inside || 0) - (this.goldIn || 0)) * 1500 }];
    if (this.goldIn) lines.push({ label: '황금닭', qty: this.goldIn, amount: this.goldIn * 5000 });
    if (this.roosterIn) lines.push({ label: '대장닭 검거', qty: 1, amount: 5000 });
    lines.push({ label: '양 입고 (민원 해결)', qty: this.sheepIn ? 1 : 0, amount: this.sheepIn ? 7000 : 0 });
    const pass = (this.inside || 0) >= this.quota;
    return { stage: 'farm', pass, great: (this.inside || 0) >= this.total - 1, money: this.money, lines, quota: this.quota, done: this.inside || 0 };
  }
}

class FarmView {
  constructor(ctx, refs) { this.ctx = ctx; this.refs = refs; }
  onEvent(ev) {
    if (ev.t !== 'farm') return;
    if (ev.a === 'rooster') this.ctx.hud?.banner('대장닭 등장', 'warn');
    if (ev.a === 'sheep') this.ctx.hud?.banner('양계장 완성', '');
  }
  update() {}
  dispose() {}
}

export const farm = {
  id: 'farm',
  title: '양계장',
  sub: '시골 농장 · 주말 알바',
  boss: '닭들이 다 탈출했어요 ㅠㅠ\n그리고 양계장인데 양이 없다고\n민원 들어옴. 양도 넣어주세요',
  music: 'farm',
  stepSfx: 'step_grass',
  camera: { bounds: { minX: -5, maxX: 5, minZ: -3.4, maxZ: 1.8, centerX: 0, centerZ: -1.8, pull: 0.35 }, minDist: 17, maxDist: 25, pitch: 0.92 },
  buildStatic,
  createView: (ctx, refs) => new FarmView(ctx, refs),
  createLogic: (sim, opts) => new FarmLogic(sim, opts),
};
