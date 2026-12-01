import * as THREE from 'three';
import { Animator } from './anim.js';
import { PROPS } from './propdefs.js';
import { CHAR_BY_ID } from '../config.js';
import { P } from './sim.js';
import { damp, clamp } from '../util/math.js';
import { device } from '../engine/device.js';
import { Outfit } from './cosmetics.js';
import { prankFromCode, PRANK_BY_ID } from './catalog.js';
import { prankIcon } from './items.js';

export const NPCS = {}; // model → { build(init, ctx) → view {root, apply(state), update(dt), dispose()} }
export function defineNpc(key, def) { NPCS[key] = def; }

// ───────── 상태 공급원: 호스트(직접 보간) / 클라이언트(스냅샷 버퍼) ─────────
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();

export class HostSource {
  constructor(sim) { this.sim = sim; this.alpha = 1; this.st = { x: 0, y: 0, z: 0, q: new THREE.Quaternion(), data: null }; }
  get(id) {
    const e = this.sim.entities.get(id);
    if (!e) return null;
    const a = this.alpha, p = e.prev, c = e.cur, s = this.st;
    s.x = p.x + (c.x - p.x) * a; s.y = p.y + (c.y - p.y) * a; s.z = p.z + (c.z - p.z) * a;
    _qa.set(p.qx, p.qy, p.qz, p.qw); _qb.set(c.qx, c.qy, c.qz, c.qw);
    s.q.slerpQuaternions(_qa, _qb, a);
    e.writeData();
    s.data = e.data;
    return s;
  }
}

export class ClientSource {
  constructor() {
    this.snaps = [];
    this.offset = null; // serverTime - localTime
    this.st = { x: 0, y: 0, z: 0, q: new THREE.Quaternion(), data: null };
    this.renderT = 0;
    this.delay = 0.09;
  }
  push(snap) {
    // 순서 상관없는 연결이라 늦게 온 옛날 스냅샷은 버림
    const lastS = this.snaps[this.snaps.length - 1];
    if (lastS && snap.t <= lastS.t) return;
    const now = performance.now() / 1000;
    const off = snap.t - now;
    if (this.offset === null) this.offset = off;
    else if (off > this.offset) this.offset = off; // 빨리 도착한 패킷 기준
    else this.offset += (off - this.offset) * 0.02;
    this.snaps.push(snap);
    if (this.snaps.length > 40) this.snaps.shift();
  }
  update() {
    const now = performance.now() / 1000;
    if (this.offset === null) return;
    this.renderT = now + this.offset - this.delay;
    // 오래된 스냅샷 제거 (보간용으로 하나는 남김)
    while (this.snaps.length > 2 && this.snaps[1].t < this.renderT) this.snaps.shift();
  }
  get(id) {
    const sn = this.snaps;
    if (!sn.length) return null;
    let a = null, b = null;
    for (let i = 0; i < sn.length; i++) {
      if (sn[i].t <= this.renderT) a = sn[i]; else { b = sn[i]; break; }
    }
    if (!a) a = sn[0];
    let ea = a.ents.get(id);
    let eb = b ? b.ents.get(id) : null;
    if (!ea && eb) { ea = eb; }
    if (!ea) {
      // 가장 최근 스냅샷에서라도
      const last = sn[sn.length - 1].ents.get(id);
      if (!last) return null;
      ea = last; eb = null;
    }
    const s = this.st;
    if (eb && b !== a) {
      let k = (this.renderT - a.t) / (b.t - a.t);
      k = clamp(k, 0, 1.2);
      s.x = ea.x + (eb.x - ea.x) * k; s.y = ea.y + (eb.y - ea.y) * k; s.z = ea.z + (eb.z - ea.z) * k;
      _qa.set(ea.qx, ea.qy, ea.qz, ea.qw); _qb.set(eb.qx, eb.qy, eb.qz, eb.qw);
      s.q.slerpQuaternions(_qa, _qb, Math.min(1, k));
      s.data = k < 0.5 ? ea.data : eb.data;
    } else {
      s.x = ea.x; s.y = ea.y; s.z = ea.z;
      s.q.set(ea.qx, ea.qy, ea.qz, ea.qw);
      s.data = ea.data;
    }
    return s;
  }
}

// ───────── 플레이어 외형 ─────────
const ringGeo = new THREE.RingGeometry(0.42, 0.56, 40).rotateX(-Math.PI / 2);
const arrowGeo = (() => { const s = new THREE.Shape(); s.moveTo(0, 0.85); s.lineTo(0.16, 0.6); s.lineTo(-0.16, 0.6); s.closePath(); return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2); })();
const starGeo = (() => {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.045 : 0.11, a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: false });
})();
const starMat = new THREE.MeshBasicMaterial({ color: 0xffe14a });
const _eul = new THREE.Euler();
const _tagV = new THREE.Vector3();

export class PlayerView {
  constructor(ctx, ev) {
    this.ctx = ctx;
    this.id = ev.id;
    this.charId = ev.model;
    this.slot = ev.init.slot;
    const info = CHAR_BY_ID[this.charId];
    this.info = info;
    this.rig = ctx.assets.makeCharacter(this.charId);
    this.anim = new Animator(info.style, this.slot * 3.7 + 1);
    this.root = new THREE.Group();
    this.inner = new THREE.Group();
    this.root.add(this.inner);
    this.inner.add(this.rig.model);
    this.rig.model.position.y = -P.center;
    this.outfit = new Outfit(this.rig, this.charId);
    this.outfit.set(ev.init.cos || {});
    ctx.scene.add(this.root);
    // 바닥 링
    this.ring = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({ color: info.hex, transparent: true, opacity: 0.85, depthWrite: false });
    const r1 = new THREE.Mesh(ringGeo, ringMat);
    const a1 = new THREE.Mesh(arrowGeo, ringMat);
    this.ring.add(r1, a1);
    this.ring.renderOrder = 3;
    ctx.scene.add(this.ring);
    // 기절 별
    this.stars = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const m = new THREE.Mesh(starGeo, starMat);
      this.stars.add(m);
    }
    this.stars.visible = false;
    ctx.scene.add(this.stars);
    // 이름표
    this.tag = document.createElement('div');
    this.tag.className = 'nametag';
    this.tag.style.setProperty('--c', info.color);
    this.tag.innerHTML = `<span class="nm"></span><span class="it"></span>`;
    this.tag.querySelector('.nm').textContent = info.name;
    this.tagItem = this.tag.querySelector('.it');
    this.itemCode = -1;
    this.boostT = 0;
    ctx.overlay.appendChild(this.tag);
    this.groundY = 0;
    this.lastThrow = -1;
    this.lastGrab = -1;
    this.st = { speed: 0, grounded: true, vy: 0, carry: 0, carried: false, knocked: false, knockSpeed: 0, dive: false, honk: 0, emote: 0, struggle: 0, yawRate: 0, push: false };
    this.headPos = new THREE.Vector3();
    this.footstepPhase = 0;
    this.knockedT = 0;
    this.visible = true;
    this.lastPos = new THREE.Vector3();
    this.hidden = false;
  }

  apply(s) {
    this.root.position.set(s.x, s.y, s.z);
    this.root.quaternion.copy(s.q);
    const d = s.data;
    const st = this.st;
    st.grounded = !!(d[0] & 1);
    st.knocked = !!(d[0] & 2);
    st.carried = !!(d[0] & 4);
    st.dive = !!(d[0] & 8);
    st.push = !!(d[0] & 16);
    st.struggle = d[0] & 32 ? 1 : 0;
    st.carry = d[1] === 3 ? 1 : d[1];
    st.giveable = d[1] === 3;
    const give = (d[10] >> 1) / 127;
    if (give !== this.give) {
      this.give = give;
      this.tag.classList.toggle('giving', give > 0);
      this.tag.style.setProperty('--give', give.toFixed(2));
    }
    st.honk = d[2] / 255;
    st.emote = d[3];
    st.speed = d[6] / 10;
    st.vy = (d[7] - 128) / 4;
    st.knockSpeed = d[8] / 10;
    st.yawRate = (d[9] - 128) / 20;
    st.boost = !!(d[0] & 128);
    if (d[11] !== this.itemCode) this.setItem(d[11]);
    if (this.lastThrow >= 0 && d[4] !== this.lastThrow) this.anim.triggerThrow();
    if (this.lastGrab >= 0 && d[5] !== this.lastGrab) this.anim.triggerGrab();
    this.lastThrow = d[4]; this.lastGrab = d[5];
    if (st.grounded && !st.knocked && !st.carried) this.groundY = s.y - P.center;
  }

  update(dt, camera, time) {
    const st = this.st;
    const pose = this.anim.update(dt, st);
    this.rig.apply(pose, this.anim.gripL, this.anim.gripR, this.anim.pointR);
    this.rig.setBob(this.anim.bob);
    this.inner.rotation.set(this.anim.bodyPitch, 0, this.anim.bodyRoll);
    this.inner.position.y = -0.42 * this.anim.wDive;
    const sq = this.anim.squash;
    this.inner.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
    this.outfit.update(dt, st.speed, !st.grounded && !st.knocked);
    // 에너지 드링크: 발밑 번개
    if (st.boost && !this.hidden) {
      this.boostT -= dt;
      if (this.boostT <= 0) {
        this.boostT = 0.06;
        const rp = this.root.position;
        this.ctx.fx.sparks(rp.x, rp.y - 0.6, rp.z, 2, [1, 0.85, 0.2], 2.2);
        if (st.speed > 3) this.ctx.fx.dust(rp.x, this.groundY, rp.z, 2, 0.5);
      }
    }
    // 링
    const onGround = !st.carried;
    this.ring.visible = onGround && !this.hidden;
    this.ring.position.set(this.root.position.x, this.groundY + 0.035, this.root.position.z);
    _eul.setFromQuaternion(this.root.quaternion, 'YXZ');
    this.ring.rotation.y = st.knocked ? this.ring.rotation.y : _eul.y;
    const air = clamp((this.root.position.y - P.center - this.groundY) / 3, 0, 1);
    this.ring.scale.setScalar(1 - air * 0.4);
    // 머리 위치
    this.rig.headBone.getWorldPosition(this.headPos);
    // 별
    if (st.knocked) this.knockedT += dt; else this.knockedT = 0;
    const showStars = st.knocked && this.knockedT > 0.35 && st.knockSpeed < 2.5;
    this.stars.visible = showStars && !this.hidden;
    if (showStars) {
      this.stars.position.copy(this.headPos); this.stars.position.y += 0.3;
      this.stars.children.forEach((m, i) => {
        const a = time * 5 + (i / 3) * Math.PI * 2;
        m.position.set(Math.cos(a) * 0.28, Math.sin(a * 2) * 0.04, Math.sin(a) * 0.28);
        m.rotation.y = a * 2;
      });
    }
    // 이름표
    const v = _tagV.copy(this.headPos);
    v.y += 0.45;
    v.project(camera);
    const w = window.innerWidth, h = window.innerHeight;
    const offscreen = v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05;
    this.tag.style.display = this.hidden ? 'none' : 'block';
    const x = clamp((v.x * 0.5 + 0.5) * w, 40, w - 40), y = clamp((-v.y * 0.5 + 0.5) * h, 40, h - 40);
    this.tag.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    this.tag.classList.toggle('off', offscreen);
    // 발소리
    if (st.grounded && !st.knocked && !st.carried && st.speed > 1 && this.ctx.audio) {
      const prev = this.footstepPhase;
      this.footstepPhase = this.anim.phase;
      if (Math.floor(prev / Math.PI) !== Math.floor(this.footstepPhase / Math.PI)) {
        this.ctx.audio.sfx(this.ctx.stepSfx || 'step', { pos: this.root.position, vol: 0.7 + Math.min(0.3, st.speed / 20) });
        if (st.speed > 4.5 && Math.random() < 0.5) this.ctx.fx.dust(this.root.position.x, this.groundY, this.root.position.z, 2, 0.5);
      }
    } else this.footstepPhase = this.anim.phase;
  }

  // 들고 온 장난감 표시 (이름표 옆)
  setItem(code) {
    this.itemCode = code;
    const id = prankFromCode(code >> 4), n = code & 15;
    this.st.item = id && n > 0 ? { id, n } : null;
    if (!id || n <= 0) { this.tagItem.innerHTML = ''; this.tag.classList.remove('has-item'); return; }
    const p = PRANK_BY_ID[id];
    this.tagItem.innerHTML = `<img src="${prankIcon(id)}" alt="${p.name}"><b>${n}</b>`;
    this.tag.classList.add('has-item');
  }

  setHidden(h) {
    this.hidden = h;
    this.root.visible = !h;
  }

  dispose() {
    this.outfit.dispose();
    this.ctx.scene.remove(this.root);
    this.ctx.scene.remove(this.ring);
    this.ctx.scene.remove(this.stars);
    this.tag.remove();
  }
}

// ───────── 소품 외형 ─────────
export class PropView {
  constructor(ctx, ev) {
    this.ctx = ctx;
    this.id = ev.id;
    this.def = PROPS[ev.model];
    this.model = ev.model;
    this.root = this.def.build(ev.init || {}, ctx);
    this.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    ctx.scene.add(this.root);
    this.data = new Uint8Array(12);
    this.t = 0;
  }
  apply(s) {
    this.root.position.set(s.x, s.y, s.z);
    this.root.quaternion.copy(s.q);
    if (s.data) this.data.set(s.data);
  }
  update(dt, camera, time) {
    this.t += dt;
    if (this.def.viewUpdate) this.def.viewUpdate(this.root, this.data, dt, time, this.ctx);
  }
  dispose() {
    this.ctx.scene.remove(this.root);
    if (this.def.viewDispose) this.def.viewDispose(this.root, this.ctx);
  }
}

export function makeEntView(ctx, ev) {
  if (ev.kind === 'player') return new PlayerView(ctx, ev);
  if (ev.kind === 'prop') return new PropView(ctx, ev);
  if (ev.kind === 'npc') {
    const def = NPCS[ev.model];
    if (!def) { console.warn('npc def missing', ev.model); return null; }
    return def.build(ctx, ev);
  }
  return null;
}

// ───────── 카메라 ─────────
export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.target = new THREE.Vector3(0, 0, 0);
    this.dist = 20;
    this.pitch = 0.95; // 라디안 (아래로 내려다보는 각)
    this.yaw = 0;
    this.bounds = { minX: -10, maxX: 10, minZ: -8, maxZ: 8 };
    this.minDist = 13; this.maxDist = 26;
    this.fixed = null;
    this.shake = 0;
    this.punch = 0;
    this.tmp = new THREE.Vector3();
    this.override = null;
  }
  setStage(cfg) {
    // 이전 스테이지 설정이 남지 않게 기본값부터
    Object.assign(this, { pitch: 0.95, yaw: 0, minDist: 13, maxDist: 26, lift: 0, bounds: { minX: -10, maxX: 10, minZ: -8, maxZ: 8 }, override: null }, cfg);
    this.snap = true;
  }
  update(dt, points, fxShake = 0, time = 0) {
    let cx = 0, cz = 0, n = 0;
    let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
    for (const p of points) {
      cx += p.x; cz += p.z; n++;
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const b = this.bounds;
    let tx, tz, dist;
    if (this.override) {
      tx = this.override.x; tz = this.override.z; dist = this.override.dist;
    } else if (n) {
      cx /= n; cz /= n;
      const mid = { x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 };
      tx = mid.x * 0.6 + cx * 0.4; tz = mid.z * 0.6 + cz * 0.4;
      const spanX = maxX - minX, spanZ = maxZ - minZ;
      const aspect = this.camera.aspect;
      const needX = (spanX + 7) / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * aspect);
      const needZ = (spanZ + 6) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)) * 1.15;
      const zk = device.phone ? 0.88 : 1;
      dist = clamp(Math.max(needX, needZ, this.minDist * zk), this.minDist * zk, this.maxDist * zk);
      tx = b.centerX !== undefined ? tx * (1 - (b.pull ?? 0.35)) + b.centerX * (b.pull ?? 0.35) : tx;
      tz = b.centerZ !== undefined ? tz * (1 - (b.pull ?? 0.35)) + b.centerZ * (b.pull ?? 0.35) : tz;
      tx = clamp(tx, b.minX, b.maxX); tz = clamp(tz, b.minZ, b.maxZ);
    } else { tx = b.centerX || 0; tz = b.centerZ || 0; dist = this.maxDist; }
    if (this.snap) {
      this.target.set(tx, 0, tz); this.dist = dist; this.snap = false;
    } else {
      this.target.x = damp(this.target.x, tx, 3.2, dt);
      this.target.z = damp(this.target.z, tz, 3.2, dt);
      this.dist = damp(this.dist, dist, 2.2, dt);
    }
    this.punch = damp(this.punch, 0, 6, dt);
    const d = this.dist * (1 - this.punch * 0.08);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const cam = this.camera;
    const lift = this.lift || 0;
    cam.position.set(this.target.x + Math.sin(this.yaw) * cp * d, this.target.y + sp * d + lift, this.target.z + Math.cos(this.yaw) * cp * d);
    const sh = fxShake * fxShake * 0.35;
    if (sh > 0.001) {
      cam.position.x += (Math.sin(time * 71) + Math.sin(time * 37)) * sh;
      cam.position.y += (Math.sin(time * 53) + Math.sin(time * 29)) * sh;
    }
    cam.lookAt(this.target.x, this.target.y + 0.6 + lift, this.target.z);
  }
}
