import { RAPIER, yawQuat, quatToYaw, quatFromBasis, quatSlerp, rotateVec, quatFromAxisAngle, quatMul } from './physics.js';
import { PROPS, propHalfHeight, propRadius } from './propdefs.js';
import { GROUPS, G, groups, CHAR_BY_ID } from '../config.js';
import { BIT } from '../engine/input.js';
import { clamp, angleWrap } from '../util/math.js';

export const GRAVITY = -26;
export const P = {
  radius: 0.3, half: 0.535, center: 0.835, mass: 70,
  speed: 6.4, accelG: 62, accelA: 20, jumpV: 8.3,
  throwH: 10.5, throwV: 4.6, diveH: 9.6, diveV: 3.4,
};
const HOLD_Y = 1.02; // 몸 중심에서 머리 위 들기 높이(물체 바닥까지)
const GRAB_RANGE = 1.35;
export const GIVE_T = 0.4; // 꾹 눌러 건네기

let _id = 1;

export class Ent {
  constructor(sim, kind, model) {
    this.sim = sim;
    this.id = _id++;
    this.kind = kind;
    this.model = model;
    this.data = new Uint8Array(12);
    this.cur = { x: 0, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
    this.prev = { ...this.cur };
    this.body = null;
    this.alive = true;
    this.init = {};
  }
  readBody() {
    if (!this.body) return;
    const t = this.body.translation(), r = this.body.rotation();
    const c = this.cur;
    c.x = t.x; c.y = t.y; c.z = t.z; c.qx = r.x; c.qy = r.y; c.qz = r.z; c.qw = r.w;
  }
  record() {
    const p = this.prev, c = this.cur;
    p.x = c.x; p.y = c.y; p.z = c.z; p.qx = c.qx; p.qy = c.qy; p.qz = c.qz; p.qw = c.qw;
    this.readBody();
  }
  pos() { return this.body ? this.body.translation() : { x: this.cur.x, y: this.cur.y, z: this.cur.z }; }
  vel() { return this.body ? this.body.linvel() : { x: 0, y: 0, z: 0 }; }
  preStep() {}
  postStep() {}
  writeData() {}
  destroy() {
    if (this.body) {
      for (let i = 0; i < this.body.numColliders(); i++) this.sim.colEnt.delete(this.body.collider(i).handle);
      this.sim.world.removeRigidBody(this.body);
      this.body = null;
    }
  }
}

// ───────────────────────────── 소품 ─────────────────────────────
export class PropEnt extends Ent {
  constructor(sim, model, pos, opts = {}) {
    super(sim, 'prop', model);
    const def = PROPS[model];
    if (!def) throw new Error('unknown prop ' + model);
    this.def = def;
    this.init = opts.init || {};
    this.heldBy = null;
    this.carriers = [];
    this.thrownBy = null;
    this.thrownT = 99;
    this.lastVel = { x: 0, y: 0, z: 0 };
    this.lastImpact = 0;
    this.value = opts.value ?? def.value ?? 0;
    this.tag = opts.tag || null;
    this.state = 0;
    this.lifted = false;
    this.noGrabT = 0;
    const R = RAPIER;
    const rot = opts.rot || yawQuat(opts.yaw || 0);
    const desc = (opts.fixed ? R.RigidBodyDesc.fixed() : R.RigidBodyDesc.dynamic())
      .setTranslation(pos.x, pos.y, pos.z).setRotation(rot)
      .setLinearDamping(def.linDamp ?? 0.05).setAngularDamping(def.angDamp ?? 0.4).setCcdEnabled(true);
    this.body = sim.world.createRigidBody(desc);
    if (def.heavy) this.body.setEnabledRotations(false, true, false, true);
    const s = def.size;
    let cd;
    if (def.shape === 'box') cd = R.ColliderDesc.cuboid(s[0], s[1], s[2]);
    else if (def.shape === 'ball') cd = R.ColliderDesc.ball(s[0]);
    else if (def.shape === 'cyl') cd = R.ColliderDesc.cylinder(s[0], s[1]);
    else cd = R.ColliderDesc.capsule(s[0], s[1]);
    cd.setMass(def.mass).setFriction(def.friction).setRestitution(def.restitution)
      .setCollisionGroups(GROUPS.prop)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS | R.ActiveEvents.CONTACT_FORCE_EVENTS)
      .setContactForceEventThreshold(def.mass * 60 * 1.2);
    if (def.offsetY) cd.setTranslation(0, def.offsetY, 0);
    this.collider = sim.world.createCollider(cd, this.body);
    sim.colEnt.set(this.collider.handle, this);
    this.hh = propHalfHeight(def);
    this.radius = propRadius(def);
    this.readBody(); this.record();
  }

  setGhost(on) {
    this.collider.setCollisionGroups(on ? GROUPS.ghost : GROUPS.prop);
  }

  preStep(dt) {
    this.thrownT += dt;
    this.noGrabT = Math.max(0, this.noGrabT - dt);
    if (this.body && !this.heldBy) {
      const v = this.body.linvel();
      this.lastVel.x = v.x; this.lastVel.y = v.y; this.lastVel.z = v.z;
    }
  }

  writeData() {
    const d = this.data;
    d[0] = (this.heldBy ? 1 : 0) | (this.lifted ? 2 : 0) | (this.carriers.length ? 4 : 0);
    d[1] = this.state & 255;
    d[2] = this.carriers.length;
  }
}

// ───────────────────────────── 플레이어 ─────────────────────────────
export class PlayerEnt extends Ent {
  constructor(sim, info, pos) {
    super(sim, 'player', info.charId);
    this.slot = info.slot;
    this.charId = info.charId;
    this.info = info;
    this.init = { slot: info.slot, name: info.name, cos: info.cos || null };
    const R = RAPIER;
    this.yaw = pos.yaw || 0;
    const desc = R.RigidBodyDesc.dynamic().setTranslation(pos.x, (pos.y || 0) + P.center + 0.02, pos.z)
      .setRotation(yawQuat(this.yaw)).lockRotations().setCcdEnabled(true).setLinearDamping(0.0).setAngularDamping(0.6);
    this.body = sim.world.createRigidBody(desc);
    const cd = R.ColliderDesc.capsule(P.half, P.radius).setMass(P.mass).setFriction(0)
      .setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0)
      .setCollisionGroups(GROUPS.player).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    this.collider = sim.world.createCollider(cd, this.body);
    sim.colEnt.set(this.collider.handle, this);
    this.input = { mx: 0, my: 0, held: 0, counters: [0, 0, 0, 0, 0] };
    this.lastCounters = [0, 0, 0, 0, 0];
    this.item = null; // { kind, n } 장난감
    this.itemCD = 0;
    this.boostT = 0;
    this.boostMul = 1;
    this.slick = 1;
    this.state = 'normal';
    this.stateT = 0;
    this.grounded = false;
    this.groundT = 0;
    this.airT = 0;
    this.coyote = 0;
    this.jumpBuf = 0;
    this.jumpCut = false;
    this.holding = null;
    this.heavy = null;
    this.heavySlot = null;
    this.carriedBy = null;
    this.knockT = 0;
    this.grace = 0;
    this.recover = 0;
    this.honkT = 0;
    this.honkCD = 0;
    this.throwSeq = 0;
    this.grabSeq = 0;
    this.emote = 0;
    this.struggle = 0;
    this.struggleT = 0;
    this.diveUsed = false;
    this.lastYaw = this.yaw;
    this.yawRate = 0;
    this.frozen = false;
    this.maxFallV = 0;
    this.desired = { x: 0, z: 0 };
    this.stats = { delivered: 0, thrown: 0, knockedDown: 0, knockedOthers: 0, carriedTime: 0, carriedOthers: 0, honks: 0, broke: 0, dives: 0, airTime: 0, distance: 0, pranks: 0, pranked: 0 };
    this.readBody(); this.record();
  }

  pressed(bitIndex) {
    const c = this.input.counters[bitIndex];
    if (c !== this.lastCounters[bitIndex]) return true;
    return false;
  }

  consumePresses() {
    const res = [0, 1, 2, 3, 4].map((i) => this.pressed(i));
    for (let i = 0; i < 5; i++) this.lastCounters[i] = this.input.counters[i];
    return { jump: res[0], grab: res[1], throw: res[2], honk: res[3], item: res[4] };
  }

  writeData() {
    const d = this.data;
    const v = this.body ? this.body.linvel() : { x: 0, y: 0, z: 0 };
    const sp = Math.hypot(v.x, v.z);
    d[0] = (this.grounded ? 1 : 0) | (this.state === 'knocked' ? 2 : 0) | (this.state === 'carried' ? 4 : 0) |
      (this.state === 'dive' ? 8 : 0) | (this.pushing ? 16 : 0) | (this.struggleT > 0 ? 32 : 0) | (this.frozen ? 64 : 0) | (this.boostT > 0 ? 128 : 0);
    d[1] = this.heavy ? 2 : this.holding ? (this.holding.giveable ? 3 : 1) : 0;
    d[2] = Math.round(clamp(this.honkT / 0.7, 0, 1) * 255);
    d[3] = this.emote;
    d[4] = this.throwSeq & 255;
    d[5] = this.grabSeq & 255;
    d[6] = Math.round(clamp(sp * 10, 0, 255));
    d[7] = Math.round(clamp(v.y * 4 + 128, 0, 255));
    d[8] = Math.round(clamp(Math.hypot(v.x, v.y, v.z) * 10, 0, 255));
    d[9] = Math.round(clamp(this.yawRate * 20 + 128, 0, 255));
    d[10] = (this.holding && this.holding.kind === 'player' ? 1 : 0) | (this.giving ? Math.min(127, Math.round((this.giveT / GIVE_T) * 127)) << 1 : 0);
    d[11] = this.item && this.item.n > 0 ? ((this.item.code & 15) << 4) | Math.min(15, this.item.n) : 0;
  }
}

// ───────────────────────────── NPC 기본 ─────────────────────────────
export class NpcEnt extends Ent {
  constructor(sim, model, pos, opts = {}) {
    super(sim, 'npc', model);
    this.init = opts.init || {};
    this.heldBy = null;
    this.carriers = [];
    this.thrownBy = null;
    this.thrownT = 99;
    this.lastVel = { x: 0, y: 0, z: 0 };
    this.grabbable = !!opts.grabbable;
    this.animal = !!opts.animal;
    this.hh = opts.hh || 0.3;
    this.radius = opts.radius || 0.3;
    this.noGrabT = 0;
    this.lastImpact = 0;
    const R = RAPIER;
    const desc = (opts.kinematic ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic())
      .setTranslation(pos.x, pos.y, pos.z).setRotation(yawQuat(opts.yaw || 0)).setCcdEnabled(true)
      .setLinearDamping(opts.linDamp ?? 0.1).setAngularDamping(1.0);
    this.body = sim.world.createRigidBody(desc);
    if (opts.lockRot !== false) this.body.lockRotations(true, true);
    const cd = opts.collider || R.ColliderDesc.capsule(opts.half ?? 0.2, opts.r ?? 0.25);
    cd.setMass(opts.mass ?? 8).setFriction(opts.friction ?? 0.3).setRestitution(0.1)
      .setCollisionGroups(opts.groups ?? GROUPS.npc).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS);
    this.collider = sim.world.createCollider(cd, this.body);
    sim.colEnt.set(this.collider.handle, this);
    this.baseGroups = opts.groups ?? GROUPS.npc;
    this.readBody(); this.record();
  }
  setGhost(on) { this.collider.setCollisionGroups(on ? GROUPS.ghost : this.baseGroups); }
  writeData() {
    const d = this.data;
    const v = this.body ? this.body.linvel() : { x: 0, y: 0, z: 0 };
    d[0] = (this.heldBy ? 1 : 0) | (this.knocked ? 2 : 0) | (this.grounded === false ? 4 : 0);
    d[1] = Math.round(Math.min(255, Math.hypot(v.x, v.z) * 20));
    for (let i = 0; i < 10; i++) d[2 + i] = (this.d && this.d[i]) | 0;
  }
  // 목표 지점으로 걷기 (속도 제어). 도착하면 true
  walkTo(tx, tz, speed, dt, stopDist = 0.25) {
    const t = this.body.translation();
    const v = this.body.linvel();
    const dx = tx - t.x, dz = tz - t.z;
    const d = Math.hypot(dx, dz);
    let vx = 0, vz = 0;
    if (d > stopDist) { vx = dx / d * speed; vz = dz / d * speed; }
    const k = Math.min(1, 10 * dt);
    this.body.setLinvel({ x: v.x + (vx - v.x) * k, y: v.y, z: v.z + (vz - v.z) * k }, true);
    if (d > stopDist) this.faceTo(Math.atan2(dx, dz), dt);
    return d <= stopDist;
  }
  faceTo(yaw, dt, k = 10) {
    let a = yaw - (this.yaw || 0);
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    this.yaw = (this.yaw || 0) + a * Math.min(1, k * dt);
    this.body.setRotation(yawQuat(this.yaw), true);
  }
  preStep(dt) {
    this.thrownT += dt;
    this.noGrabT = Math.max(0, this.noGrabT - dt);
    if (this.body && !this.heldBy) {
      const v = this.body.linvel();
      this.lastVel.x = v.x; this.lastVel.y = v.y; this.lastVel.z = v.z;
    }
  }
}

// ───────────────────────────── 시뮬레이션 ─────────────────────────────
export class Sim {
  constructor(opts = {}) {
    const R = RAPIER;
    this.R = R;
    this.world = new R.World({ x: 0, y: GRAVITY, z: 0 });
    this.world.integrationParameters.numSolverIterations = 6;
    this.eq = new R.EventQueue(true);
    this.entities = new Map();
    this.colEnt = new Map();
    this.players = [];
    this.time = 0;
    this.tick = 0;
    this.out = [];
    this.listeners = [];
    this.stage = null;
    this.rayDown = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.queryGroups = groups(0xffff, G.STATIC | G.PLAYER | G.PROP | G.NPC);
    this.staticGroups = groups(0xffff, G.STATIC);
    this.paused = false;
    this.playerCount = opts.playerCount || 1;
  }

  emit(ev) {
    this.out.push(ev);
    for (const l of this.listeners) l(ev);
  }
  onEvent(fn) { this.listeners.push(fn); }
  takeOutgoing() { const o = this.out; this.out = []; return o; }

  spawnEvent(e) {
    e.writeData();
    return { t: 'spawn', id: e.id, kind: e.kind, model: e.model, init: e.init, s: stateArr(e) };
  }

  add(e) {
    this.entities.set(e.id, e);
    if (e.kind === 'player') this.players.push(e);
    this.emit(this.spawnEvent(e));
    return e;
  }
  spawnProp(model, pos, opts) { return this.add(new PropEnt(this, model, pos, opts)); }
  spawnPlayer(info, pos) { return this.add(new PlayerEnt(this, info, pos)); }

  despawn(e, fx) {
    if (!e.alive) return;
    e.alive = false;
    if (e.heldBy) this.releaseHeld(e.heldBy, 'drop');
    if (e.carriers && e.carriers.length) for (const c of [...e.carriers]) this.detachHeavy(c);
    if (e.kind === 'player') {
      if (e.holding) this.releaseHeld(e, 'drop');
      if (e.heavy) this.detachHeavy(e);
      this.players = this.players.filter((p) => p !== e);
    }
    e.destroy();
    this.entities.delete(e.id);
    this.emit({ t: 'despawn', id: e.id, fx: fx || null });
  }

  // 정적 지형 콜라이더
  addStaticBox(x, y, z, hx, hy, hz, opts = {}) {
    const R = this.R;
    const cd = R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z)
      .setFriction(opts.friction ?? 0.8).setRestitution(opts.restitution ?? 0.05)
      .setCollisionGroups(opts.groups ?? GROUPS.static);
    if (opts.rot) cd.setRotation(opts.rot);
    if (opts.sensor) cd.setSensor(true);
    const c = this.world.createCollider(cd);
    if (opts.tag) this.colEnt.set(c.handle, { kind: 'static', tag: opts.tag });
    return c;
  }
  addStaticCyl(x, y, z, hh, r, opts = {}) {
    const R = this.R;
    const cd = R.ColliderDesc.cylinder(hh, r).setTranslation(x, y, z).setFriction(opts.friction ?? 0.8)
      .setCollisionGroups(opts.groups ?? GROUPS.static);
    return this.world.createCollider(cd);
  }

  // ─────────── 입력/플레이어 로직 ───────────
  setInput(slot, inp) {
    const p = this.players.find((q) => q.slot === slot);
    if (!p) return;
    p.input.mx = inp.mx; p.input.my = inp.my; p.input.held = inp.held;
    for (let i = 0; i < 5; i++) if (inp.counters[i] !== undefined) p.input.counters[i] = inp.counters[i];
  }

  groundCheck(p) {
    const t = p.body.translation();
    this.rayDown.origin.x = t.x; this.rayDown.origin.y = t.y; this.rayDown.origin.z = t.z;
    const maxToi = P.half + P.radius + 0.12;
    const hit = this.world.castRay(this.rayDown, maxToi, true, this.R.QueryFilterFlags.EXCLUDE_SENSORS, this.queryGroups, undefined, p.body);
    let g = !!hit;
    if (!g) {
      // 가장자리 보정: 네 방향 살짝 옆에서
      for (const [ox, oz] of [[0.18, 0], [-0.18, 0], [0, 0.18], [0, -0.18]]) {
        this.rayDown.origin.x = t.x + ox; this.rayDown.origin.z = t.z + oz;
        const h = this.world.castRay(this.rayDown, maxToi - 0.03, true, this.R.QueryFilterFlags.EXCLUDE_SENSORS, this.queryGroups, undefined, p.body);
        if (h) { g = true; break; }
      }
    }
    return g;
  }

  groundHeightAt(x, y, z, exclude) {
    this.rayDown.origin.x = x; this.rayDown.origin.y = y; this.rayDown.origin.z = z;
    const hit = this.world.castRay(this.rayDown, 30, true, this.R.QueryFilterFlags.EXCLUDE_SENSORS, this.staticGroups, undefined, exclude);
    return hit ? y - hit.timeOfImpact : 0;
  }

  facing(p) { return { x: Math.sin(p.yaw), z: Math.cos(p.yaw) }; }

  stepPlayer(p, dt) {
    const presses = p.consumePresses();
    p.stateT += dt;
    p.thrownT = (p.thrownT ?? 99) + dt;
    p.grace = Math.max(0, p.grace - dt);
    p.recover = Math.max(0, p.recover - dt);
    p.honkT = Math.max(0, p.honkT - dt);
    p.honkCD = Math.max(0, p.honkCD - dt);
    p.struggleT = Math.max(0, p.struggleT - dt);
    p.pushing = false;
    const body = p.body;

    if (presses.honk && p.honkCD <= 0 && p.state !== 'carried') {
      p.honkT = 0.7; p.honkCD = 0.35; p.stats.honks++;
      const t = body.translation();
      this.emit({ t: 'voice', id: p.id, v: 'honk', p: [t.x, t.y + 1, t.z] });
      if (this.stage && this.stage.onHonk) this.stage.onHonk(p);
    }
    if (p.frozen) { const v = body.linvel(); body.setLinvel({ x: v.x * 0.8, y: v.y, z: v.z * 0.8 }, true); return; }

    if (p.state === 'carried') {
      p.stats.carriedTime += dt;
      if (presses.jump || presses.grab || presses.throw) {
        p.struggle += 1; p.struggleT = 0.25;
      }
      // 버둥거리면 빠져나옴. 안 버둥거려도 6초 지나면 내려줌 (계속 들고 다니는 장난 방지)
      if ((p.struggle >= 8 || p.stateT > 6) && p.carriedBy) {
        const c = p.carriedBy;
        this.releaseHeld(c, 'escape');
        this.emit({ t: 'voice', id: p.id, v: 'oof' });
      }
      return;
    }

    if (p.state === 'knocked') {
      p.knockT -= dt;
      const v = body.linvel();
      const sp = Math.hypot(v.x, v.y, v.z);
      if ((p.knockT <= 0 && sp < 2.2) || p.knockT < -2.5) this.getUp(p);
      return;
    }

    const grounded = p.grounded;
    const v = body.linvel();

    if (p.state === 'dive') {
      // 엎어져 미끄러지기
      if (grounded && p.stateT > 0.12) {
        const sp = Math.hypot(v.x, v.z);
        const ns = Math.max(0, sp - 13 * dt);
        const k = sp > 0.001 ? ns / sp : 0;
        body.setLinvel({ x: v.x * k, y: v.y, z: v.z * k }, true);
        if (ns < 1.2 || p.stateT > 1.1) { p.state = 'normal'; p.stateT = 0; p.recover = 0.22; }
      } else if (p.stateT > 1.6) { p.state = 'normal'; p.stateT = 0; }
      return;
    }

    // ── normal ──
    let mx = p.input.mx, mz = p.input.my;
    if (p.recover > 0) { mx *= 0.2; mz *= 0.2; }
    let speed = P.speed * (p.speedMul ?? 1) * p.boostMul;
    if (p.holding) speed *= p.holding.kind === 'player' ? 0.82 : 0.93;
    p.desired.x = mx * speed; p.desired.z = mz * speed;

    if (presses.item && this.items) this.items.use(p);

    if (p.heavy) {
      // 무거운 물건은 별도 처리 (heavyStep). 여기선 점프/던지기 버튼만.
      if (presses.grab || presses.throw || presses.jump) this.detachHeavy(p);
      return;
    }

    const accel = (grounded ? P.accelG : P.accelA) * Math.min(p.traction ?? 1, p.slick);
    let dvx = p.desired.x - v.x, dvz = p.desired.z - v.z;
    const dl = Math.hypot(dvx, dvz), maxd = accel * dt;
    if (dl > maxd) { dvx *= maxd / dl; dvz *= maxd / dl; }
    let vy = v.y;

    // 점프
    if (presses.jump) p.jumpBuf = 0.14; else p.jumpBuf = Math.max(0, p.jumpBuf - dt);
    if (grounded) { p.coyote = 0.1; p.diveUsed = false; } else p.coyote = Math.max(0, p.coyote - dt);
    if (p.jumpBuf > 0 && p.coyote > 0) {
      vy = P.jumpV * (p.holding && p.holding.kind === 'player' ? 0.85 : 1) * (p.boostT > 0 ? 1.12 : 1);
      p.jumpBuf = 0; p.coyote = 0; p.jumpCut = false;
      const t = body.translation();
      this.emit({ t: 'sfx', n: 'jump', p: [t.x, t.y, t.z], s: p.slot });
    }
    if (!(p.input.held & BIT.jump) && vy > 2 && !p.jumpCut && !grounded) { vy *= 0.6; p.jumpCut = true; }
    // 떨어질 때 더 빠르게
    if (!grounded && vy < 0) vy += GRAVITY * 0.45 * dt;
    body.setLinvel({ x: v.x + dvx, y: vy, z: v.z + dvz }, true);

    // 바라보는 방향
    const ml = Math.hypot(mx, mz);
    if (ml > 0.15) {
      const target = Math.atan2(mx, mz);
      const d = angleWrap(target - p.yaw);
      p.yaw = angleWrap(p.yaw + d * (1 - Math.exp(-16 * dt)));
    }
    body.setRotation(yawQuat(p.yaw), true);

    // 잡기 / 놓기 (건넬 수 있는 물건은 꾹 누르면 건네기, 짧게 누르면 놓기)
    if (presses.grab) {
      if (p.holding) {
        if (this.stage && this.stage.canGive && this.stage.canGive(p, p.holding)) { p.giving = true; p.giveT = 0; }
        else this.releaseHeld(p, 'place');
      } else this.tryGrab(p);
    }
    if (p.giving) {
      if (!p.holding) { p.giving = false; p.giveT = 0; }
      else if (p.input.held & BIT.grab) {
        p.giveT += dt;
        if (p.giveT >= GIVE_T) {
          p.giving = false; p.giveT = 0;
          if (this.stage.give(p, p.holding) === 'place') this.releaseHeld(p, 'place');
        }
      } else { p.giving = false; p.giveT = 0; this.releaseHeld(p, 'place'); }
    }
    // 던지기 / 다이브
    if (presses.throw) {
      if (p.holding) this.releaseHeld(p, 'throw');
      else if (!p.diveUsed && p.recover <= 0) this.startDive(p);
    }
  }

  startDive(p) {
    const f = this.facing(p);
    const v = p.body.linvel();
    const grounded = p.grounded;
    p.state = 'dive'; p.stateT = 0; p.diveUsed = true; p.stats.dives++;
    const h = grounded ? P.diveH : P.diveH * 0.8;
    p.body.setLinvel({ x: f.x * h + v.x * 0.15, y: grounded ? P.diveV : Math.max(v.y, 1.5), z: f.z * h + v.z * 0.15 }, true);
    const t = p.body.translation();
    this.emit({ t: 'sfx', n: 'dive', p: [t.x, t.y, t.z] });
    this.emit({ t: 'voice', id: p.id, v: 'yell' });
  }

  knock(p, dir, power = 7, up = 4.5, opts = {}) {
    if (p.state === 'carried') return false;
    if (p.grace > 0 && !opts.force) return false;
    if (p.holding) this.releaseHeld(p, 'drop');
    if (p.heavy) this.detachHeavy(p);
    const wasKnocked = p.state === 'knocked';
    p.state = 'knocked'; p.stateT = 0;
    p.knockT = opts.time ?? 1.5;
    p.body.lockRotations(false, true);
    p.collider.setFriction(0.6);
    p.collider.setFrictionCombineRule(this.R.CoefficientCombineRule.Average);
    p.body.setAngularDamping(1.2);
    const dl = Math.hypot(dir.x, dir.z) || 1;
    const dx = dir.x / dl, dz = dir.z / dl;
    p.body.setLinvel({ x: dx * power, y: up, z: dz * power }, true);
    // 앞으로 고꾸라지는 회전 + 약간 랜덤
    const ax = dz, az = -dx; // 진행 방향의 수직축
    const spin = 5 + Math.random() * 6;
    p.body.setAngvel({ x: ax * spin + (Math.random() - 0.5) * 3, y: (Math.random() - 0.5) * 8, z: az * spin + (Math.random() - 0.5) * 3 }, true);
    if (!wasKnocked) p.stats.knockedDown++;
    const t = p.body.translation();
    if (!opts.silent) {
      this.emit({ t: 'voice', id: p.id, v: power > 9 ? 'scream' : 'oof' });
      this.emit({ t: 'fx', n: 'hit', p: [t.x, t.y + 0.4, t.z] });
    }
    if (this.stage && this.stage.onKnock) this.stage.onKnock(p, opts.by);
    return true;
  }

  getUp(p) {
    const t = p.body.translation();
    const q = p.body.rotation();
    // 현재 몸 앞방향 대략 → yaw
    const fwd = rotateVec(q, { x: 0, y: 0, z: 1 });
    const up = rotateVec(q, { x: 0, y: 1, z: 0 });
    let yaw = Math.atan2(fwd.x, fwd.z);
    if (Math.abs(fwd.y) > 0.7) yaw = Math.atan2(-up.x * Math.sign(fwd.y), -up.z * Math.sign(fwd.y));
    p.yaw = isFinite(yaw) ? yaw : p.yaw;
    p.body.lockRotations(true, true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setRotation(yawQuat(p.yaw), true);
    p.collider.setFriction(0);
    p.collider.setFrictionCombineRule(this.R.CoefficientCombineRule.Min);
    const gy = this.groundHeightAt(t.x, t.y + 0.6, t.z, p.body);
    p.body.setTranslation({ x: t.x, y: Math.max(t.y, gy + P.center + 0.05), z: t.z }, true);
    p.body.setLinvel({ x: 0, y: 1.5, z: 0 }, true);
    p.state = 'normal'; p.stateT = 0;
    p.grace = 0.7; p.recover = 0.18;
    this.emit({ t: 'sfx', n: 'getup', p: [t.x, t.y, t.z] });
  }

  // ─────────── 잡기 ───────────
  grabbable(p, e) {
    if (e === p || !e.alive || !e.body) return false;
    if (e.kind === 'prop') {
      if (!e.def.grab || e.heldBy || e.noGrabT > 0) return false;
      if (e.def.heavy && e.carriers.length >= 4) return false;
      return true;
    }
    if (e.kind === 'player') {
      if (e.state === 'carried' || e.heavy || e.holding?.kind === 'player') return false;
      if (p.carriedBy === e) return false;
      return true;
    }
    if (e.kind === 'npc') return e.grabbable && !e.heldBy && e.noGrabT <= 0;
    return false;
  }

  tryGrab(p) {
    const t = p.body.translation();
    const f = this.facing(p);
    // 물건과 동료를 따로 고름: 손 닿는 물건이 있으면 물건 먼저
    let best = null, bestScore = 1e9, mate = null, mateScore = 1e9, mateDist = 9, mateDot = 0, objDist = 9;
    for (const e of this.entities.values()) {
      if (!this.grabbable(p, e)) continue;
      const et = e.body.translation();
      const dx = et.x - t.x, dz = et.z - t.z, dy = et.y - t.y;
      if (dy < -1.3 || dy > 1.4) continue;
      const r = e.radius || 0.3;
      const dist = Math.max(0, Math.hypot(dx, dz) - r * 0.8);
      if (dist > GRAB_RANGE) continue;
      const dot = (dx * f.x + dz * f.z) / (Math.hypot(dx, dz) || 1);
      if (dot < -0.35 && dist > 0.35) continue;
      const score = dist - dot * 0.6;
      if (e.kind === 'player') {
        if (score < mateScore) { mateScore = score; mate = e; mateDist = dist; mateDot = dot; }
      } else if (score < bestScore) { bestScore = score; best = e; objDist = dist; }
    }
    // 동료는 물건이 없거나, 동료가 확실히 더 가깝고 바로 앞에 있을 때만
    if (mate && (!best || (mateDot > 0.7 && mateDist < objDist - 0.45))) best = mate;
    p.grabSeq++;
    // 진열대/냉동고 바로 앞이면 지나가는 손님이나 동료보다 물건 꺼내기가 먼저
    if (best && best.kind !== 'prop' && this.stage && this.stage.preferEmpty && this.stage.preferEmpty(p)) best = null;
    if (!best) {
      if (this.stage && this.stage.onGrabEmpty) return this.stage.onGrabEmpty(p);
      return false;
    }
    if (best.kind === 'prop' && best.def.heavy) { this.attachHeavy(p, best); return true; }
    this.pickUp(p, best);
    return true;
  }

  pickUp(p, e) {
    if (e.kind === 'player') {
      if (e.holding) this.releaseHeld(e, 'drop');
      if (e.heavy) this.detachHeavy(e);
      e.state = 'carried'; e.stateT = 0; e.carriedBy = p; e.struggle = 0;
      e.body.lockRotations(false, true);
      e.body.setBodyType(this.R.RigidBodyType.KinematicPositionBased, true);
      e.collider.setCollisionGroups(GROUPS.ghost);
      p.stats.carriedOthers++;
      this.emit({ t: 'voice', id: e.id, v: 'yelp' });
    } else {
      e.heldBy = p;
      e.body.setBodyType(this.R.RigidBodyType.KinematicPositionBased, true);
      e.setGhost(true);
      if (e.onPicked) e.onPicked(p);
    }
    p.holding = e;
    const t = e.body.translation();
    this.emit({ t: 'sfx', n: 'grab', p: [t.x, t.y, t.z] });
    if (this.stage && this.stage.onGrab) this.stage.onGrab(p, e);
  }

  holdTarget(p, e) {
    const t = p.body.translation();
    const f = this.facing(p);
    if (e.kind === 'player') {
      // 어깨 위에 가로로 눕힘: 몸 Y축 → 운반자 오른쪽, 몸 Z(얼굴) → 하늘
      const right = { x: -f.z, y: 0, z: f.x };
      const yax = { x: -right.x, y: 0, z: -right.z };
      const zax = { x: 0, y: 1, z: 0 };
      const xax = { x: yax.y * zax.z - yax.z * zax.y, y: yax.z * zax.x - yax.x * zax.z, z: yax.x * zax.y - yax.y * zax.x };
      const wob = Math.sin(this.time * 9 + p.id) * 0.04;
      return { pos: { x: t.x + f.x * 0.05, y: t.y + 1.32 + wob, z: t.z + f.z * 0.05 }, rot: quatFromBasis(xax, yax, zax) };
    }
    const hh = e.hh || 0.3;
    const wob = Math.sin(this.time * 10 + p.id) * 0.03;
    const yaw = p.yaw + (e.holdYaw || 0);
    return { pos: { x: t.x + f.x * 0.08, y: t.y + HOLD_Y + hh + wob, z: t.z + f.z * 0.08 }, rot: yawQuat(yaw) };
  }

  updateHeld(p) {
    const e = p.holding;
    if (!e) return;
    if (!e.alive || !e.body) { p.holding = null; return; }
    const ht = this.holdTarget(p, e);
    e.body.setNextKinematicTranslation(ht.pos);
    e.body.setNextKinematicRotation(ht.rot);
  }

  releaseHeld(p, mode) {
    const e = p.holding;
    if (!e) return;
    p.holding = null;
    if (!e.alive || !e.body) return;
    const t = p.body.translation();
    const v = p.body.linvel();
    const f = this.facing(p);
    if (e.kind === 'player') {
      e.carriedBy = null;
      e.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
      e.collider.setCollisionGroups(GROUPS.player);
      if (mode === 'throw') {
        e.state = 'knocked'; e.knockT = 1.3; e.grace = 0;
        e.body.setTranslation({ x: t.x + f.x * 0.5, y: t.y + 1.35, z: t.z + f.z * 0.5 }, true);
        this.knock(e, f, P.throwH * 0.95 + Math.hypot(v.x, v.z) * 0.3, P.throwV + 2.2, { force: true, silent: true, by: p });
        e.thrownBy = p; e.thrownT = 0;
        p.throwSeq++; p.stats.thrown++;
        this.emit({ t: 'voice', id: e.id, v: 'scream' });
        this.emit({ t: 'sfx', n: 'throw', p: [t.x, t.y + 1.5, t.z] });
      } else {
        // 내려놓기 / 탈출
        const side = mode === 'escape' ? 0.9 : 0.8;
        e.body.setTranslation({ x: t.x + f.x * side, y: t.y + 0.6, z: t.z + f.z * side }, true);
        e.state = 'knocked'; e.knockT = mode === 'escape' ? 0.05 : 0.15;
        this.knock(e, mode === 'escape' ? { x: -f.x, z: -f.z } : f, 1.5, 2.5, { force: true, silent: true, time: 0.15 });
      }
      e.thrownT = mode === 'throw' ? 0 : 99;
      if (this.stage && this.stage.onRelease) this.stage.onRelease(p, e, mode);
      return;
    }
    e.heldBy = null;
    e.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
    e.setGhost(false);
    e.noGrabT = 0.15;
    if (mode === 'throw') {
      const h = P.throwH * (e.def?.throwMul || 1);
      const aim = this.aimAssist(p, e, f);
      if (aim) e.body.setLinvel(aim, true);
      else e.body.setLinvel({ x: f.x * h + v.x * 0.4, y: P.throwV + Math.max(0, v.y) * 0.3, z: f.z * h + v.z * 0.4 }, true);
      e.body.setAngvel({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 8 }, true);
      e.thrownBy = p; e.thrownT = 0;
      p.throwSeq++; p.stats.thrown++;
      this.emit({ t: 'sfx', n: 'throw', p: [t.x, t.y + 1.5, t.z] });
    } else if (mode === 'place') {
      const hh = e.hh || 0.3;
      const r = e.radius || 0.3;
      const gy = this.groundHeightAt(t.x + f.x * (0.55 + r), t.y + 1.6, t.z + f.z * (0.55 + r), p.body);
      e.body.setTranslation({ x: t.x + f.x * (0.5 + r), y: Math.max(gy + hh + 0.04, t.y - P.center + hh + 0.04), z: t.z + f.z * (0.5 + r) }, true);
      e.body.setRotation(yawQuat(p.yaw + (e.holdYaw || 0)), true);
      e.body.setLinvel({ x: v.x * 0.3, y: 0, z: v.z * 0.3 }, true);
      e.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      e.thrownBy = p; e.thrownT = 5;
      p.grabSeq++;
      this.emit({ t: 'sfx', n: 'place', p: [t.x, t.y, t.z] });
    } else {
      e.body.setLinvel({ x: v.x, y: 1, z: v.z }, true);
      e.thrownBy = p; e.thrownT = 5;
    }
    if (e.onReleased) e.onReleased(p, mode);
    if (this.stage && this.stage.onRelease) this.stage.onRelease(p, e, mode);
  }

  // 던질 때 목표 쪽으로 살짝 보정
  aimAssist(p, e, f) {
    if (!this.stage || !this.stage.aimTargets) return null;
    const list = this.stage.aimTargets(p, e);
    if (!list || !list.length) return null;
    const o = e.body.translation();
    let best = null, bestA = 0.5;
    for (const tg of list) {
      const dx = tg.x - o.x, dz = tg.z - o.z;
      const D = Math.hypot(dx, dz);
      if (D < 1.2 || D > (tg.max || 13)) continue;
      const a = Math.acos(clamp((dx * f.x + dz * f.z) / D, -1, 1));
      if (a < bestA) { bestA = a; best = { tg, dx, dz, D }; }
    }
    if (!best) return null;
    const g = -GRAVITY;
    const T = clamp(0.36 + best.D * 0.045, 0.4, 0.95);
    const dy = best.tg.y - o.y;
    return { x: best.dx / T, y: (dy + 0.5 * g * T * T) / T, z: best.dz / T };
  }

  // ─────────── 무거운 물건 (협동) ───────────
  attachHeavy(p, e) {
    const t = p.body.translation();
    const et = e.body.translation();
    const q = e.body.rotation();
    const inv = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
    const local = rotateVec(inv, { x: t.x - et.x, y: 0, z: t.z - et.z });
    const s = e.def.size;
    const hx = s[0] + 0.42, hz = (e.def.shape === 'box' ? s[2] : s[0]) + 0.42;
    // 가장자리로 투영
    let lx = local.x, lz = local.z;
    const ax = Math.abs(lx) / hx, az = Math.abs(lz) / hz;
    if (ax > az) { lx = Math.sign(lx) * hx; lz = clamp(lz, -hz + 0.2, hz - 0.2); }
    else { lz = Math.sign(lz || 1) * hz; lx = clamp(lx, -hx + 0.2, hx - 0.2); }
    // 다른 사람과 겹치면 살짝 이동
    for (const c of e.carriers) {
      if (c.heavySlot && Math.hypot(c.heavySlot.x - lx, c.heavySlot.z - lz) < 0.6) {
        if (ax > az) lz = clamp(lz + (lz >= c.heavySlot.z ? 0.65 : -0.65), -hz, hz);
        else lx = clamp(lx + (lx >= c.heavySlot.x ? 0.65 : -0.65), -hx, hx);
      }
    }
    p.heavy = e; p.heavySlot = { x: lx, z: lz };
    e.carriers.push(p);
    p.grabSeq++;
    this.emit({ t: 'sfx', n: 'grabheavy', p: [et.x, et.y, et.z] });
    if (this.stage && this.stage.onGrab) this.stage.onGrab(p, e);
  }

  detachHeavy(p) {
    const e = p.heavy;
    if (!e) return;
    e.carriers = e.carriers.filter((c) => c !== p);
    p.heavy = null; p.heavySlot = null;
    if (e.carriers.length === 0) e.lifted = false;
    p.recover = 0.1;
  }

  heavyStep(e, dt) {
    if (!e.carriers.length || !e.body) return;
    const need = Math.max(1, Math.min(e.def.heavy, this.players.length));
    const k = e.carriers.length;
    const lifted = k >= need;
    e.lifted = lifted;
    const et = e.body.translation();
    const q = e.body.rotation();
    let ax = 0, az = 0, torque = 0;
    for (const c of e.carriers) {
      const dx = c.input.mx, dz = c.input.my;
      ax += dx; az += dz;
      const slot = rotateVec(q, { x: c.heavySlot.x, y: 0, z: c.heavySlot.z });
      torque += slot.z * dx - slot.x * dz; // (r × f).y
    }
    ax /= k; az /= k;
    const spd = lifted ? P.speed * (e.def.carrySpeed ?? 0.62) : P.speed * 0.17 * (k / need + 0.3);
    const v = e.body.linvel();
    let vy = v.y;
    if (lifted) {
      const gy = this.groundHeightAt(et.x, et.y + 0.2, et.z, e.body);
      const targetY = gy + e.hh + 0.32;
      vy = (targetY - et.y) * 10;
    }
    e.body.setLinvel({ x: ax * spd, y: vy, z: az * spd }, true);
    const rotK = lifted ? 1.6 : 0.6;
    e.body.setAngvel({ x: 0, y: clamp(torque * rotK / Math.max(1, k), -2.2, 2.2), z: 0 }, true);
    if (lifted) e.body.setGravityScale(0, true); else e.body.setGravityScale(1, true);
    // 운반자들을 자리로 끌어당김
    const ev = e.body.linvel();
    for (const c of [...e.carriers]) {
      const slot = rotateVec(q, { x: c.heavySlot.x, y: 0, z: c.heavySlot.z });
      const tx = et.x + slot.x, tz = et.z + slot.z;
      const ct = c.body.translation();
      const dx = tx - ct.x, dz = tz - ct.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1.6 || c.state !== 'normal') { this.detachHeavy(c); continue; }
      const cv = c.body.linvel();
      c.body.setLinvel({ x: ev.x + dx * 12, y: cv.y, z: ev.z + dz * 12 }, true);
      const fy = Math.atan2(et.x - ct.x, et.z - ct.z);
      c.yaw = angleWrap(c.yaw + angleWrap(fy - c.yaw) * (1 - Math.exp(-14 * dt)));
      c.body.setRotation(yawQuat(c.yaw), true);
      c.pushing = !lifted;
    }
    if (!e.carriers.length) e.body.setGravityScale(1, true);
  }

  // ─────────── 폭발 ───────────
  explode(pos, radius = 4, power = 14, opts = {}) {
    for (const e of [...this.entities.values()]) {
      if (!e.body || !e.alive) continue;
      const t = e.body.translation();
      const dx = t.x - pos.x, dy = t.y - pos.y, dz = t.z - pos.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > radius) continue;
      const k = 1 - d / radius;
      if (e.kind === 'player') {
        if (e.state === 'carried') continue;
        this.knock(e, { x: dx || 0.1, z: dz }, power * k + 4, 6 + 6 * k, { force: true, time: 2.0 });
      } else if (e.heldBy) continue;
      else if (e.body.isDynamic()) {
        const m = e.body.mass();
        const n = d || 1;
        e.body.applyImpulse({ x: dx / n * power * k * m * 0.6, y: (0.6 + k) * power * m * 0.4, z: dz / n * power * k * m * 0.6 }, true);
        e.thrownT = 0; e.thrownBy = null;
        if (opts.onHit) opts.onHit(e, k);
      }
    }
    this.emit({ t: 'fx', n: 'boom', p: [pos.x, pos.y, pos.z], r: radius });
    this.emit({ t: 'sfx', n: 'boom', p: [pos.x, pos.y, pos.z] });
    this.emit({ t: 'shake', a: 0.9 });
  }

  // ─────────── 충돌 처리 ───────────
  handleCollision(a, b) {
    if (!a || !b) return;
    if (a.kind === 'player' && b.kind === 'player') {
      this.playerVsPlayer(a, b); this.playerVsPlayer(b, a);
    }
    for (const [x, y] of [[a, b], [b, a]]) {
      if (y.kind === 'player' && (x.kind === 'prop' || x.kind === 'npc') && x.thrownT < 1.2 && x.thrownBy !== y) {
        const lv = x.lastVel;
        const sp = Math.hypot(lv.x, lv.y, lv.z);
        const heavyEnough = x.kind === 'npc' || (x.def && x.def.mass >= 2.5);
        if (sp > 6.5 && heavyEnough && y.state !== 'knocked' && y.state !== 'carried') {
          this.knock(y, { x: lv.x, z: lv.z }, Math.min(9, sp * 0.6), 4, { by: x.thrownBy });
          if (x.thrownBy && x.thrownBy.stats) x.thrownBy.stats.knockedOthers++;
        }
      }
    }
    if (this.stage && this.stage.onCollision) this.stage.onCollision(a, b);
  }

  playerVsPlayer(att, vic) {
    if (vic.state === 'knocked' || vic.state === 'carried' || vic.grace > 0) return;
    const av = att.body.linvel();
    const sp = Math.hypot(av.x, av.z);
    const flying = att.state === 'knocked' && att.thrownT < 1.0 && Math.hypot(av.x, av.y, av.z) > 6;
    if ((att.state === 'dive' && sp > 4) || flying) {
      this.knock(vic, { x: av.x, z: av.z }, Math.min(10, sp * 0.85), 4.5, { by: att });
      att.stats.knockedOthers++;
      this.emit({ t: 'shake', a: 0.35 });
    }
  }

  // ─────────── 메인 스텝 ───────────
  step(dt) {
    if (this.paused) return;
    this.time += dt;
    this.tick++;
    for (const e of this.entities.values()) e.preStep(dt);
    if (this.items) this.items.preStep(dt);
    for (const p of this.players) this.stepPlayer(p, dt);
    for (const e of this.entities.values()) if (e.carriers && e.carriers.length) this.heavyStep(e, dt);
    for (const p of this.players) {
      this.updateHeld(p);
      if (p.state === 'carried' && p.carriedBy == null) { /* 안전 */ }
    }
    if (this.stage && this.stage.preStep) this.stage.preStep(dt);

    this.world.timestep = dt;
    this.world.step(this.eq);

    this.eq.drainCollisionEvents((h1, h2, started) => {
      if (!started) return;
      this.handleCollision(this.colEnt.get(h1), this.colEnt.get(h2));
    });
    this.eq.drainContactForceEvents((ev) => {
      const a = this.colEnt.get(ev.collider1()), b = this.colEnt.get(ev.collider2());
      this.impact(a, b, ev.maxForceMagnitude());
    });

    for (const p of this.players) {
      if (!p.body) continue;
      const wasG = p.grounded;
      p.grounded = p.state === 'carried' ? false : this.groundCheck(p);
      const v = p.body.linvel();
      if (!p.grounded) { p.airT += dt; p.maxFallV = Math.min(p.maxFallV, v.y); p.stats.airTime += dt; }
      if (p.grounded && !wasG) {
        if (p.airT > 0.25 && p.state !== 'carried') {
          const t = p.body.translation();
          this.emit({ t: 'fx', n: 'land', p: [t.x, t.y - P.center, t.z], a: clamp(-p.maxFallV / 12, 0.2, 1.4) });
          if (p.maxFallV < -16 && p.state === 'normal') this.knock(p, { x: v.x, z: v.z }, 2, 2, { time: 1.0 });
        }
        p.airT = 0; p.maxFallV = 0;
      }
      const yawNow = p.state === 'normal' ? p.yaw : p.lastYaw;
      p.yawRate = angleWrap(yawNow - p.lastYaw) / dt;
      p.lastYaw = yawNow;
      p.stats.distance += Math.hypot(v.x, v.z) * dt;
      // 낙사 방지
      const t = p.body.translation();
      if (t.y < -12) this.respawnPlayer(p);
    }
    for (const e of this.entities.values()) {
      if (e.kind !== 'player' && e.body && e.body.translation().y < -15) {
        if (this.stage && this.stage.onFellOut) this.stage.onFellOut(e); else this.despawn(e);
      }
    }
    if (this.items) this.items.postStep(dt);
    for (const e of this.entities.values()) e.postStep(dt);
    if (this.stage && this.stage.postStep) this.stage.postStep(dt);
    for (const e of this.entities.values()) e.record();
  }

  impact(a, b, force) {
    for (const e of [a, b]) {
      if (!e || (e.kind !== 'prop' && e.kind !== 'npc') || !e.body || e.heldBy) continue;
      const v = e.body.linvel();
      const lv = e.lastVel;
      const dv = Math.hypot(v.x - lv.x, v.y - lv.y, v.z - lv.z);
      if (this.time - e.lastImpact > 0.09 && dv > 1.6) {
        e.lastImpact = this.time;
        const t = e.body.translation();
        const snd = e.def ? e.def.impact : (e.impactSound || 'thud');
        this.emit({ t: 'sfx', n: 'impact_' + snd, p: [t.x, t.y, t.z], v: clamp(dv / 10, 0.1, 1) });
      }
      if (e.def && e.def.fragile && dv > e.def.fragile && e.alive) {
        if (this.stage && this.stage.onBreak) this.stage.onBreak(e, dv);
      }
      if (e.onImpact) e.onImpact(dv);
    }
  }

  respawnPlayer(p, at) {
    const sp = at || (this.stage && this.stage.respawnPoint ? this.stage.respawnPoint(p) : { x: 0, y: 2, z: 0 });
    if (p.holding) this.releaseHeld(p, 'drop');
    if (p.heavy) this.detachHeavy(p);
    if (p.state === 'carried' && p.carriedBy) this.releaseHeld(p.carriedBy, 'drop');
    p.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
    p.collider.setCollisionGroups(GROUPS.player);
    p.body.setTranslation({ x: sp.x, y: (sp.y || 0) + P.center + 1.5, z: sp.z }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.state = 'knocked'; p.knockT = 0.4;
    p.body.lockRotations(false, true);
    this.emit({ t: 'fx', n: 'poof', p: [sp.x, (sp.y || 0) + 1.5, sp.z] });
    this.emit({ t: 'voice', id: p.id, v: 'yelp' });
  }

  // 플레이어 직접 이동 (컷신/시작 위치)
  placePlayer(p, x, y, z, yaw = 0) {
    if (p.holding) this.releaseHeld(p, 'drop');
    if (p.heavy) this.detachHeavy(p);
    p.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
    p.collider.setCollisionGroups(GROUPS.player);
    p.body.lockRotations(true, true);
    p.collider.setFriction(0);
    p.collider.setFrictionCombineRule(this.R.CoefficientCombineRule.Min);
    p.yaw = yaw;
    p.body.setRotation(yawQuat(yaw), true);
    p.body.setTranslation({ x, y: y + P.center + 0.02, z }, true);
    p.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    p.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    p.state = 'normal'; p.carriedBy = null;
    p.readBody(); p.record();
  }

  dispose() {
    this.world.free();
    this.eq.free();
  }
}

export function stateArr(e) {
  const c = e.cur;
  return [c.x, c.y, c.z, c.qx, c.qy, c.qz, c.qw, Array.from(e.data)];
}

export { quatSlerp, quatMul, quatFromAxisAngle };
export function charName(id) { return CHAR_BY_ID[id]?.name || id; }
