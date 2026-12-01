import * as THREE from 'three';
import { defineProp } from './propdefs.js';
import { PRANK_BY_ID, prankCode, MAX_CARRY } from './catalog.js';
import { Parts, vcMat, mix, hash3 } from './shapes.js';
import { P } from './sim.js';
import { canvas, toTex, cached } from '../engine/canvasTex.js';
import { snapIcon, COSMETIC_BUILDERS } from './cosmetics.js';

// ───────── 장난감 모양 ─────────
const MAT = {
  soft: () => vcMat('prank-soft', { roughness: 0.55 }),
  gloss: () => vcMat('prank-gloss', { roughness: 0.15, metalness: 0.05 }),
  metal: () => vcMat('prank-metal', { roughness: 0.3, metalness: 0.7 }),
};

export function bananaMesh() {
  const Pp = new Parts();
  Pp.add(new THREE.SphereGeometry(0.045, 12, 8), 0xf1d24a, { s: [1, 0.55, 1], p: [0, 0.012, 0] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    const dx = Math.sin(a), dz = Math.cos(a);
    Pp.add(new THREE.SphereGeometry(1, 12, 8), (x, y, z) => {
      const r = Math.hypot(x, z);
      return r > 0.13 ? 0x5a3d14 : mix(0xffe066, 0xe0b12a, r * 6);
    }, { s: [0.034, 0.012, 0.1], r: [0.28, a, 0], order: 'YXZ', p: [dx * 0.075, 0.004, dz * 0.075] });
  }
  Pp.add(new THREE.CylinderGeometry(0.008, 0.012, 0.05, 6), 0x6b4a1c, { p: [0, 0.045, 0], r: [0.3, 0, 0.2] });
  return Pp.mesh(MAT.soft());
}

export function cushionMesh() {
  const Pp = new Parts();
  Pp.add(new THREE.SphereGeometry(1, 20, 12), (x, y) => mix(0xff5f8f, 0xc8245a, -y * 10 + 0.4), { s: [0.17, 0.04, 0.17] });
  Pp.add(new THREE.CylinderGeometry(0.018, 0.026, 0.07, 10), 0xd93a6c, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.19] });
  Pp.add(new THREE.CylinderGeometry(0.03, 0.02, 0.02, 10), 0xc8245a, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.23] });
  return Pp.mesh(MAT.gloss());
}

export function waterballMesh() {
  const Pp = new Parts();
  Pp.add(new THREE.SphereGeometry(0.13, 18, 14), (x, y) => mix(0x9fe0ff, 0x2a8fe8, -y * 4 + 0.5), { s: [1, 0.92, 1] });
  Pp.add(new THREE.ConeGeometry(0.02, 0.04, 8), 0x2a8fe8, { p: [0, 0.135, 0] });
  return Pp.mesh(MAT.gloss());
}

export function canMesh() {
  const Pp = new Parts();
  Pp.add(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 20, 6), (x, y, z) => {
    const ang = Math.atan2(x, z);
    if (Math.abs(y) > 0.085) return 0xc9ced3;
    return Math.abs(y - Math.sin(ang * 3) * 0.03) < 0.018 ? 0xffd21f : 0x16161a;
  });
  Pp.add(new THREE.CylinderGeometry(0.05, 0.06, 0.012, 20), 0xb6bcc2, { p: [0, 0.106, 0] });
  return Pp.mesh(MAT.metal());
}

export function hornMesh() {
  const Pp = new Parts();
  Pp.add(new THREE.CylinderGeometry(0.16, 0.05, 0.34, 20, 1, true), (x, y) => (y > 0.13 ? 0xe8302a : 0xf4f4f0), { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.17] });
  Pp.add(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 14), 0x2a2a2a, { r: [Math.PI / 2, 0, 0], p: [0, 0, -0.02] });
  Pp.add(new THREE.BoxGeometry(0.03, 0.12, 0.04), 0x2a2a2a, { p: [0, -0.09, 0.03] });
  Pp.add(new THREE.TorusGeometry(0.16, 0.012, 6, 24), 0xe8302a, { p: [0, 0, 0.34] });
  return Pp.mesh(MAT.gloss());
}

function couponTex() {
  return cached('coupon', () => {
    const [c, g] = canvas(256, 128);
    g.fillStyle = '#fff3c4'; g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#d7262b'; g.lineWidth = 6; g.setLineDash([10, 7]); g.strokeRect(8, 8, 240, 112); g.setLineDash([]);
    g.fillStyle = '#d7262b'; g.font = '58px "Black Han Sans"'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('꿀밤', 104, 62);
    g.font = '30px "Black Han Sans"'; g.fillStyle = '#1b1b1b'; g.fillText('1회', 200, 70);
    return toTex(c);
  });
}

export function couponMesh() {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: couponTex(), roughness: 0.8 });
  const side = new THREE.MeshStandardMaterial({ color: 0xfff3c4, roughness: 0.8 });
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.13, 0.006), [side, side, side, side, mat, side]);
  m.rotation.z = 0.12;
  g.add(m);
  return g;
}

const PRANK_MESH = { banana: bananaMesh, cushion: cushionMesh, bonk: couponMesh, waterball: waterballMesh, energy: canMesh, horn: hornMesh };
export function prankIcon(id) {
  const f = PRANK_MESH[id];
  if (!f) return '';
  return snapIcon('prank:' + id, f(), id === 'banana' || id === 'cushion' || id === 'horn' ? 'side' : 'front');
}

// ───────── 물리 소품 ─────────
defineProp('prank_banana', {
  shape: 'box', size: [0.2, 0.035, 0.2], mass: 0.5, grab: false, friction: 1.2, restitution: 0.05, impact: 'soft',
  build() { const g = new THREE.Group(); const m = bananaMesh(); m.scale.setScalar(1.8); m.position.y = -0.035; g.add(m); return g; },
});
defineProp('prank_cushion', {
  shape: 'box', size: [0.24, 0.06, 0.24], mass: 0.6, grab: false, friction: 1.2, restitution: 0.1, impact: 'soft',
  build() { const g = new THREE.Group(); const m = cushionMesh(); m.scale.setScalar(1.45); g.add(m); return g; },
});
defineProp('prank_waterball', {
  shape: 'ball', size: [0.13], mass: 0.6, grab: false, friction: 0.5, restitution: 0.2, impact: 'soft',
  build() { const g = new THREE.Group(); g.add(waterballMesh()); return g; },
});

// ───────── 호스트: 장난감 처리 ─────────
export class ItemSystem {
  constructor(sim) {
    this.sim = sim;
    this.traps = new Set();
    this.balls = new Set();
    this.puddles = [];
    this.later = [];
  }

  setKit(p, kit) {
    const def = kit && PRANK_BY_ID[kit.kind];
    p.item = def && kit.n > 0 ? { kind: kit.kind, n: Math.min(MAX_CARRY, kit.n | 0), code: prankCode(kit.kind) } : null;
  }

  preStep(dt) {
    const sim = this.sim;
    for (const p of sim.players) {
      p.itemCD = Math.max(0, p.itemCD - dt);
      if (p.boostT > 0) {
        p.boostT -= dt;
        p.boostMul = 1.45;
        if (p.boostT <= 0) { p.boostT = 0; p.boostMul = 1; this.crash(p); }
      } else p.boostMul = 1;
      let slick = 1;
      if (this.puddles.length && p.body) {
        const t = p.body.translation();
        for (const q of this.puddles) {
          if ((t.x - q.x) ** 2 + (t.z - q.z) ** 2 < q.r * q.r && Math.abs(t.y - P.center - q.y) < 0.6) { slick = 0.1; break; }
        }
      }
      p.slick = slick;
    }
    for (let i = this.puddles.length - 1; i >= 0; i--) {
      this.puddles[i].t -= dt;
      if (this.puddles[i].t <= 0) this.puddles.splice(i, 1);
    }
  }

  use(p) {
    const it = p.item;
    if (!it || it.n <= 0 || p.itemCD > 0 || p.frozen || p.state !== 'normal' || !p.body) return false;
    const fn = this['use_' + it.kind];
    if (!fn || fn.call(this, p) === false) return false;
    it.n--;
    p.itemCD = 0.6;
    p.stats.pranks = (p.stats.pranks || 0) + 1;
    this.sim.emit({ t: 'useitem', slot: p.slot, kind: it.kind });
    if (it.n <= 0) p.item = null;
    return true;
  }

  victim(by, q) {
    if (by && by !== q && by.stats) by.stats.pranked = (by.stats.pranked || 0) + 1;
  }

  // 바나나 / 쿠션: 뒤에 떨굼
  drop(p, model, kind, sfx) {
    const t = p.body.translation(), f = this.sim.facing(p);
    const e = this.sim.spawnProp(model, { x: t.x - f.x * 0.5, y: t.y - P.center + 0.35, z: t.z - f.z * 0.5 }, { yaw: Math.random() * Math.PI * 2 });
    e.body.setLinvel({ x: -f.x * 2.4, y: 2.2, z: -f.z * 2.4 }, true);
    e.prank = { kind, owner: p, age: 0, settled: false };
    this.traps.add(e);
    this.sim.emit({ t: 'sfx', n: sfx, p: [t.x, t.y, t.z] });
    p.grabSeq++;
  }
  use_banana(p) { this.drop(p, 'prank_banana', 'banana', 'peel'); }
  use_cushion(p) { this.drop(p, 'prank_cushion', 'cushion', 'place'); }

  use_bonk(p) {
    const sim = this.sim;
    const t = p.body.translation(), f = sim.facing(p);
    let best = null, bs = 1e9;
    for (const q of sim.players) {
      if (q === p || q.state === 'carried' || !q.body || q.shipped) continue;
      const qt = q.body.translation();
      const dx = qt.x - t.x, dz = qt.z - t.z, d = Math.hypot(dx, dz);
      if (d > 3.2 || Math.abs(qt.y - t.y) > 2) continue;
      const dot = (dx * f.x + dz * f.z) / (d || 1);
      if (dot < 0.15 && d > 1.3) continue;
      const score = d - dot * 1.2;
      if (score < bs) { bs = score; best = q; }
    }
    const target = best || p;
    const tt = target.body.translation();
    sim.emit({ t: 'fx', n: 'bonk', id: target.id, p: [tt.x, tt.y, tt.z] });
    sim.emit({ t: 'voice', id: p.id, v: best ? 'laugh' : 'yelp' });
    this.later.push({ t: 0.26, fn: () => {
      if (!target.body || !target.alive) return;
      const q = target.body.translation();
      const dir = target === p ? { x: -f.x, z: -f.z } : { x: f.x, z: f.z };
      sim.knock(target, dir, 1.2, 1.6, { force: true, time: 2.0, by: p, silent: true });
      sim.emit({ t: 'sfx', n: 'squeak', p: [q.x, q.y + 1, q.z] });
      sim.emit({ t: 'sfx', n: 'bonk', p: [q.x, q.y + 1, q.z] });
      sim.emit({ t: 'voice', id: target.id, v: 'oof' });
      sim.emit({ t: 'shake', a: 0.25 });
      this.victim(p, target);
    } });
  }

  use_waterball(p) {
    const sim = this.sim;
    const t = p.body.translation(), f = sim.facing(p), v = p.body.linvel();
    const e = sim.spawnProp('prank_waterball', { x: t.x + f.x * 0.45, y: t.y + 1.05, z: t.z + f.z * 0.45 }, {});
    const aim = this.aim(p, e);
    e.body.setLinvel(aim || { x: f.x * 9 + v.x * 0.3, y: 4.4, z: f.z * 9 + v.z * 0.3 }, true);
    e.prank = { kind: 'waterball', owner: p, age: 0, hit: false };
    e.onImpact = () => { if (e.prank.age > 0.05) e.prank.hit = true; };
    this.balls.add(e);
    p.throwSeq++;
    sim.emit({ t: 'sfx', n: 'throw', p: [t.x, t.y + 1.2, t.z] });
  }

  // 앞쪽 동료한테 살짝 보정
  aim(p, e) {
    const sim = this.sim;
    const f = sim.facing(p);
    const o = e.body.translation();
    let best = null, ba = 0.45;
    for (const q of sim.players) {
      if (q === p || !q.body || q.state === 'carried' || q.shipped) continue;
      const qt = q.body.translation();
      const dx = qt.x - o.x, dz = qt.z - o.z, D = Math.hypot(dx, dz);
      if (D < 1 || D > 11) continue;
      const a = Math.acos(Math.max(-1, Math.min(1, (dx * f.x + dz * f.z) / D)));
      if (a < ba) { ba = a; best = { dx, dz, D, dy: qt.y - o.y }; }
    }
    if (!best) return null;
    const g = 26;
    const T = Math.max(0.35, Math.min(0.9, 0.3 + best.D * 0.05));
    return { x: best.dx / T, y: (best.dy + 0.5 * g * T * T) / T, z: best.dz / T };
  }

  use_energy(p) {
    const t = p.body.translation();
    p.boostT = 6;
    p.boostMul = 1.45;
    this.sim.emit({ t: 'sfx', n: 'canopen', p: [t.x, t.y + 1, t.z] });
    this.sim.emit({ t: 'fx', n: 'energy', id: p.id, p: [t.x, t.y + 1.2, t.z] });
    this.later.push({ t: 0.35, fn: () => { const q = p.body ? p.body.translation() : t; this.sim.emit({ t: 'sfx', n: 'gulp', p: [q.x, q.y + 1, q.z] }); } });
  }

  // 에너지 드링크 끝: 픽 쓰러짐
  crash(p) {
    if (p.state !== 'normal' || !p.body) return;
    const f = this.sim.facing(p);
    this.sim.knock(p, f, 1.4, 1.2, { force: true, time: 1.5, silent: true });
    this.sim.emit({ t: 'voice', id: p.id, v: 'oof' });
  }

  use_horn(p) {
    const sim = this.sim;
    const t = p.body.translation();
    sim.emit({ t: 'sfx', n: 'airhorn', p: [t.x, t.y + 1, t.z] });
    sim.emit({ t: 'fx', n: 'horn', id: p.id, p: [t.x, t.y, t.z] });
    sim.emit({ t: 'shake', a: 0.55 });
    sim.emit({ t: 'voice', id: p.id, v: 'yell' });
    const R = 4.6;
    for (const q of sim.players) {
      if (q === p || !q.body || q.shipped) continue;
      const qt = q.body.translation();
      const dx = qt.x - t.x, dz = qt.z - t.z, d = Math.hypot(dx, dz);
      if (d > R || Math.abs(qt.y - t.y) > 2.5) continue;
      const k = 1 - d / R;
      if (sim.knock(q, { x: dx || 0.1, z: dz }, 5 + 6 * k, 3 + 3 * k, { force: true, time: 1.4, by: p })) this.victim(p, q);
    }
    for (const e of sim.entities.values()) {
      if (e.kind === 'player' || !e.body || e.heldBy || !e.body.isDynamic() || (e.def && e.def.heavy)) continue;
      const et = e.body.translation();
      const dx = et.x - t.x, dz = et.z - t.z, d = Math.hypot(dx, dz);
      if (d > R || d < 0.01) continue;
      const k = 1 - d / R, m = e.body.mass();
      e.body.applyImpulse({ x: (dx / d) * k * m * 7, y: k * m * 4, z: (dz / d) * k * m * 7 }, true);
      if (e.kind === 'npc') { e.thrownT = 0; e.thrownBy = null; }
    }
  }

  postStep(dt) {
    const sim = this.sim;
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i];
      l.t -= dt;
      if (l.t <= 0) { this.later.splice(i, 1); l.fn(); }
    }
    for (const e of this.traps) {
      if (!e.alive || !e.body) { this.traps.delete(e); continue; }
      const pr = e.prank;
      pr.age += dt;
      const t = e.body.translation();
      if (!pr.settled && pr.age > 0.3) {
        const v = e.body.linvel();
        if ((Math.abs(v.y) < 0.5 && Math.hypot(v.x, v.z) < 0.6) || pr.age > 2.5) {
          e.body.setBodyType(sim.R.RigidBodyType.KinematicPositionBased, true);
          e.setGhost(true);
          pr.settled = true;
        }
      }
      if (pr.age > 40) { sim.despawn(e, 'poof'); this.traps.delete(e); continue; }
      if (pr.age < 0.35) continue;
      for (const q of sim.players) {
        if (q.state === 'carried' || q.state === 'knocked' || !q.body || q.frozen) continue;
        if (q === pr.owner && pr.age < 1.2) continue;
        const qt = q.body.translation();
        if (Math.abs(qt.y - P.center - t.y) > 0.5) continue;
        if (Math.hypot(qt.x - t.x, qt.z - t.z) > 0.42) continue;
        if (pr.kind === 'banana') this.slip(q, e); else this.fart(q, e);
        this.traps.delete(e);
        break;
      }
    }
    for (const e of this.balls) {
      if (!e.alive || !e.body) { this.balls.delete(e); continue; }
      const pr = e.prank;
      pr.age += dt;
      let hit = pr.hit || pr.age > 3;
      if (!hit && pr.age > 0.05) {
        const t = e.body.translation();
        for (const q of sim.players) {
          if ((q === pr.owner && pr.age < 0.5) || !q.body || q.state === 'carried') continue;
          const qt = q.body.translation();
          if (Math.hypot(qt.x - t.x, qt.z - t.z) < 0.55 && t.y > qt.y - 1.0 && t.y < qt.y + 1.1) { hit = true; break; }
        }
      }
      if (hit) { this.splash(e); this.balls.delete(e); }
    }
  }

  slip(q, e) {
    const sim = this.sim;
    const v = q.body.linvel();
    let dx = v.x, dz = v.z;
    const sp = Math.hypot(dx, dz);
    if (sp < 0.6) { const f = sim.facing(q); dx = f.x; dz = f.z; }
    const l = Math.hypot(dx, dz) || 1;
    sim.knock(q, { x: dx, z: dz }, 4 + Math.min(4, sp * 0.5), 7.5, { force: true, time: 1.6, by: e.prank.owner, silent: true });
    q.body.setAngvel({ x: (-dz / l) * 13, y: (Math.random() - 0.5) * 4, z: (dx / l) * 13 }, true);
    const t = e.body.translation();
    sim.emit({ t: 'sfx', n: 'slip', p: [t.x, t.y, t.z] });
    sim.emit({ t: 'voice', id: q.id, v: 'scream' });
    sim.emit({ t: 'fx', n: 'hit', p: [t.x, t.y + 0.3, t.z] });
    this.victim(e.prank.owner, q);
    sim.despawn(e, 'poof');
  }

  fart(q, e) {
    const sim = this.sim;
    const t = e.body.translation();
    sim.knock(q, { x: Math.random() - 0.5, z: Math.random() - 0.5 }, 1.2, 12.5, { force: true, time: 1.8, by: e.prank.owner, silent: true });
    sim.emit({ t: 'sfx', n: 'fart', p: [t.x, t.y, t.z] });
    sim.emit({ t: 'fx', n: 'fart', p: [t.x, t.y, t.z] });
    sim.emit({ t: 'voice', id: q.id, v: 'yelp' });
    this.victim(e.prank.owner, q);
    for (const o of sim.players) {
      if (o === q || !o.body || o.state === 'carried') continue;
      const ot = o.body.translation();
      const dx = ot.x - t.x, dz = ot.z - t.z, d = Math.hypot(dx, dz);
      if (d < 2.3) sim.knock(o, { x: dx || 0.1, z: dz }, 3.5, 2.5, { time: 1.0, by: e.prank.owner });
    }
    sim.despawn(e, null);
  }

  splash(e) {
    const sim = this.sim;
    const t = e.body.translation();
    const owner = e.prank.owner;
    const R = 1.8;
    for (const q of sim.players) {
      if (!q.body || q.state === 'carried' || q.shipped) continue;
      const qt = q.body.translation();
      const dx = qt.x - t.x, dz = qt.z - t.z, d = Math.hypot(dx, dz);
      if (d > R || Math.abs(qt.y - t.y) > 1.8) continue;
      const k = 1 - d / R;
      if (sim.knock(q, { x: dx || 0.1, z: dz }, 2.5 + 4 * k, 3 + 2 * k, { force: q !== owner, time: 1.2, by: owner, silent: true })) {
        sim.emit({ t: 'voice', id: q.id, v: 'yelp' });
        if (q !== owner) this.victim(owner, q);
      }
    }
    const gy = sim.groundHeightAt(t.x, t.y + 0.4, t.z, e.body);
    this.puddles.push({ x: t.x, z: t.z, y: gy, r: 1.5, t: 7 });
    sim.emit({ t: 'sfx', n: 'splash', p: [t.x, t.y, t.z] });
    sim.emit({ t: 'fx', n: 'splash', p: [t.x, gy, t.z], r: 1.5, life: 7 });
    sim.despawn(e, null);
  }
}

// ───────── 모든 기기: 장난감 연출 ─────────
export class PrankFx {
  constructor(ctx) {
    this.ctx = ctx;
    this.list = [];
  }

  handle(ev, views) {
    const f = this.ctx.fx;
    const [x, y, z] = ev.p || [0, 0, 0];
    switch (ev.n) {
      case 'fart':
        f.puff(x, y + 0.25, z, 24, [0.62, 0.8, 0.28], 1.3);
        f.puff(x, y + 0.6, z, 12, [0.5, 0.68, 0.2], 1.6);
        f.rings.spawn(x, y + 0.05, z, 2.4, 0x9ccc3a, 0.5);
        f.shake(0.35);
        return true;
      case 'splash': {
        f.sparks(x, y + 0.3, z, 22, [0.65, 0.88, 1], 5.5);
        f.puff(x, y + 0.2, z, 14, [0.82, 0.93, 1], 0.9);
        f.rings.spawn(x, y + 0.05, z, (ev.r || 1.5) * 1.3, 0x8fd8ff, 0.45);
        this.puddle(x, y, z, ev.r || 1.5, ev.life || 7);
        return true;
      }
      case 'energy': {
        f.sparks(x, y, z, 14, [1, 0.9, 0.2], 3.5);
        f.rings.spawn(x, y - 1.1, z, 1.1, 0xffd21f, 0.35);
        const v = views.get(ev.id);
        if (v) this.prop(v, canMesh(), 0.9, 'drink');
        return true;
      }
      case 'horn': {
        const v = views.get(ev.id);
        if (v) this.prop(v, hornMesh(), 1.1, 'horn');
        for (let i = 0; i < 3; i++) setTimeout(() => f.rings.spawn(x, y + 0.2, z, 4.6 * (0.6 + i * 0.25), 0xfff1c0, 0.5), i * 90);
        f.sparks(x, y + 1.6, z, 10, [1, 1, 0.8], 4);
        return true;
      }
      case 'bonk': {
        const v = views.get(ev.id);
        if (v) this.hammer(v);
        return true;
      }
      default: return false;
    }
  }

  // 바닥 물웅덩이
  puddle(x, y, z, r, life) {
    const geo = new THREE.CircleGeometry(r, 28);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x6cc6ff, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y + 0.02, z);
    m.renderOrder = 2;
    this.ctx.scene.add(m);
    this.list.push({ obj: m, t: 0, life, upd: (o, k) => { m.scale.setScalar(Math.min(1, o.t * 6) * (1 - Math.max(0, k - 0.8) * 2)); mat.opacity = 0.55 * Math.min(1, (1 - k) * 4); } });
  }

  // 손에 든 물건 잠깐 보여주기 (마시기 / 확성기)
  prop(v, mesh, life, kind) {
    const g = new THREE.Group();
    g.add(mesh);
    mesh.scale.setScalar(1.45);
    this.ctx.scene.add(g);
    this.list.push({ obj: g, t: 0, life, upd: (o, k) => {
      const r = v.root;
      g.position.copy(v.headPos);
      const yaw = Math.atan2(2 * (r.quaternion.w * r.quaternion.y + r.quaternion.x * r.quaternion.z), 1 - 2 * (r.quaternion.y * r.quaternion.y + r.quaternion.x * r.quaternion.x));
      g.rotation.set(0, yaw, 0);
      if (kind === 'drink') {
        mesh.position.set(0.05, -0.12, 0.2);
        mesh.rotation.set(-0.6 - Math.min(1, o.t * 3) * 1.4, 0, 0);
      } else {
        mesh.position.set(0, -0.05, 0.22);
        mesh.rotation.set(0, 0, 0);
        const s = 1.45 * (1 + Math.sin(Math.min(1, o.t * 10) * Math.PI) * 0.25);
        mesh.scale.setScalar(s);
      }
      g.visible = !v.hidden;
    } });
  }

  // 머리 위에서 내려치는 뿅망치
  hammer(v) {
    const it = COSMETIC_BUILDERS.hammer();
    const mesh = it.obj;
    const S = 4.2;
    mesh.scale.setScalar(S);
    mesh.rotation.set(0, Math.PI / 2, 0); // 망치 머리를 휘두르는 면 안으로
    const pivot = new THREE.Group();
    pivot.add(mesh);
    this.ctx.scene.add(pivot);
    const L = 0.18 * S;
    this.list.push({ obj: pivot, t: 0, life: 0.8, upd: (o, k) => {
      const hp = v.headPos;
      pivot.position.set(hp.x + L, hp.y + 0.42, hp.z);
      let th;
      if (o.t < 0.26) th = Math.PI / 2 - 1.5 * (1 - (o.t / 0.26) ** 2);
      else th = Math.PI / 2 - Math.sin(Math.min(1, (o.t - 0.26) / 0.2) * Math.PI) * 0.18;
      pivot.rotation.set(0, 0, th);
      const sq = o.t > 0.25 && o.t < 0.36 ? 0.78 : 1;
      mesh.scale.set(S, S, S * sq);
      pivot.visible = !v.hidden && k < 0.97;
    } });
  }

  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const o = this.list[i];
      o.t += dt;
      const k = o.t / o.life;
      if (k >= 1) {
        this.ctx.scene.remove(o.obj);
        o.obj.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); if (m.material && !m.material.vertexColors) m.material.dispose?.(); } });
        this.list.splice(i, 1);
        continue;
      }
      o.upd(o, k);
    }
  }

  clear() {
    for (const o of this.list) this.ctx.scene.remove(o.obj);
    this.list = [];
  }
}
