import { B, NB } from './rig.js';

// 절차적 애니메이션. 각 뼈 회전은 "정지 자세 모델 공간" 기준 오일러(XYZ).
// +X 회전: 아래를 향한 팔다리는 뒤로, 위를 향한 척추/머리는 앞으로 숙임.
// +Z 회전: 왼쪽(+X) 방향으로 들어올림. 오른팔 벌리기는 -Z.

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => t * t * (3 - 2 * t);
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

function set(p, bone, x, y, z) { const i = bone * 3; p[i] = x; p[i + 1] = y; p[i + 2] = z; }
function add(p, bone, x, y, z) { const i = bone * 3; p[i] += x; p[i + 1] += y; p[i + 2] += z; }
function zero(p) { p.fill(0); }
function blend(out, src, w, from = 0, to = NB) {
  if (w <= 0) return;
  if (w >= 1) { for (let i = from * 3; i < to * 3; i++) out[i] = src[i]; return; }
  for (let i = from * 3; i < to * 3; i++) out[i] += (src[i] - out[i]) * w;
}
function blendBones(out, src, w, bones) {
  if (w <= 0) return;
  for (const b of bones) {
    const i = b * 3;
    out[i] += (src[i] - out[i]) * w;
    out[i + 1] += (src[i + 1] - out[i + 1]) * w;
    out[i + 2] += (src[i + 2] - out[i + 2]) * w;
  }
}
const ARMS = [B.clavL, B.clavR, B.armL, B.armR, B.foreL, B.foreR, B.handL, B.handR];
const UPPER = [B.sp3, B.sp4, B.chest, B.neck, B.head, B.jaw, ...ARMS];

// 간단한 노이즈 (부드러운 흔들림용)
function noise1(t, seed) {
  return Math.sin(t * 1.7 + seed) * 0.5 + Math.sin(t * 2.9 + seed * 1.3) * 0.3 + Math.sin(t * 4.3 + seed * 2.1) * 0.2;
}

export const RUN_STYLES = ['naruto', 'duck', 'march', 'windmill', 'prance'];

export class Animator {
  constructor(style = 0, seed = Math.random() * 100) {
    this.style = style;
    this.seed = seed;
    this.pose = new Float32Array(NB * 3);
    this.tmp = new Float32Array(NB * 3);
    this.tmp2 = new Float32Array(NB * 3);
    this.phase = 0;
    this.time = 0;
    this.wMove = 0; this.wRun = 0; this.wAir = 0; this.wCarry = 0; this.wHeavy = 0;
    this.wHonk = 0; this.wDive = 0; this.wKnock = 0; this.wCarried = 0; this.wEmote = 0;
    this.wPush = 0;
    this.idleT = 0;
    this.fidget = null; this.fidgetT = 0; this.nextFidget = 4 + Math.random() * 4;
    this.land = 0;
    this.prevGrounded = true;
    this.throwT = 99;
    this.grabT = 99;
    this.getupT = 99;
    this.prevKnock = false;
    this.lean = 0;
    this.bob = 0;
    this.gripL = 0.3; this.gripR = 0.3; this.pointR = 0;
    this.bodyPitch = 0; this.bodyRoll = 0; this.squash = 1;
    this.jaw = 0;
    this.emoteId = 0;
    this.lieAmt = 0;
  }

  triggerThrow() { this.throwT = 0; }
  triggerGrab() { this.grabT = 0; }

  // s: 상태 {speed, grounded, vy, carry(0/1/2), carried, knocked, knockSpeed, dive, honk(0..1), emote, struggle, yawRate, push}
  update(dt, s) {
    dt = dt > 0 ? Math.min(dt, 0.1) : 0;
    this.time += dt;
    const t = this.time;
    const p = this.pose;
    const tmp = this.tmp;
    const sp = s.speed || 0;

    // 가중치 추적
    const moving = s.grounded && sp > 0.35 && !s.knocked && !s.carried && !s.dive;
    this.wMove = damp(this.wMove, moving ? clamp(sp / 2.2, 0, 1) : 0, 10, dt);
    this.wRun = damp(this.wRun, clamp((sp - 3.2) / 2.2, 0, 1), 6, dt);
    this.wAir = damp(this.wAir, !s.grounded && !s.knocked && !s.carried && !s.dive ? 1 : 0, 14, dt);
    this.wCarry = damp(this.wCarry, s.carry === 1 ? 1 : 0, 14, dt);
    this.wHeavy = damp(this.wHeavy, s.carry === 2 ? 1 : 0, 10, dt);
    this.wHonk = damp(this.wHonk, s.honk > 0 ? 1 : 0, s.honk > 0 ? 22 : 8, dt);
    this.wDive = damp(this.wDive, s.dive ? 1 : 0, 16, dt);
    this.wKnock = damp(this.wKnock, s.knocked ? 1 : 0, s.knocked ? 20 : 6, dt);
    this.wCarried = damp(this.wCarried, s.carried ? 1 : 0, 12, dt);
    this.wEmote = damp(this.wEmote, s.emote > 0 ? 1 : 0, 6, dt);
    this.wPush = damp(this.wPush, s.push ? 1 : 0, 8, dt);
    if (s.emote > 0) this.emoteId = s.emote;

    if (!this.prevGrounded && s.grounded && !s.knocked) this.land = 1;
    this.prevGrounded = s.grounded;
    this.land = Math.max(0, this.land - dt * 6);
    if (this.prevKnock && !s.knocked) this.getupT = 0;
    this.prevKnock = s.knocked;
    this.throwT += dt; this.grabT += dt; this.getupT += dt;

    // 보폭 위상
    const stride = 0.55 + this.wRun * 0.45;
    this.phase = (this.phase + dt * (sp / (2 * stride)) * TAU * 0.5) % (TAU * 1000);
    const ph = this.phase;

    zero(p);
    this.relaxed(p, t);
    this.bob = 0; this.bodyPitch = 0; this.bodyRoll = 0; this.jaw = 0;
    this.gripL = 0.35; this.gripR = 0.35; this.pointR = 0;

    // 대기 동작
    const idle = s.grounded && sp < 0.35 && !s.knocked && !s.carried && !s.dive && !(s.carry > 0) && !(s.emote > 0);
    if (idle) this.idleT += dt; else { this.idleT = 0; this.fidget = null; }
    this.updateFidget(dt, p);

    // 이동
    if (this.wMove > 0.001) {
      zero(tmp);
      this.relaxed(tmp, t);
      this.walk(tmp, ph, 1);
      const wb = this.walkBob;
      this.styleJaw = 0; this.stylePitch = 0.08;
      if (this.wRun > 0.001) {
        zero(this.tmp2);
        this.relaxed(this.tmp2, t);
        this.styleRun(this.tmp2, ph, t);
        blend(tmp, this.tmp2, this.wRun);
        this.walkBob = wb + (this.walkBob - wb) * this.wRun;
        this.jaw = Math.max(this.jaw, this.styleJaw * this.wRun * this.wMove);
        this.bodyPitch += this.stylePitch * this.wRun * this.wMove;
      }
      blend(p, tmp, this.wMove);
      this.bob += this.walkBob * this.wMove;
    }

    // 공중
    if (this.wAir > 0.001) {
      zero(tmp);
      this.relaxed(tmp, t);
      this.air(tmp, s.vy || 0, t);
      blend(p, tmp, this.wAir);
    }

    // 착지 찌그러짐
    if (this.land > 0) {
      const l = smooth(this.land);
      add(p, B.thighL, -0.35 * l, 0, 0); add(p, B.thighR, -0.35 * l, 0, 0);
      add(p, B.shinL, 0.7 * l, 0, 0); add(p, B.shinR, 0.7 * l, 0, 0);
      add(p, B.footL, -0.35 * l, 0, 0); add(p, B.footR, -0.35 * l, 0, 0);
      add(p, B.chest, 0.15 * l, 0, 0);
      this.bob -= 0.07 * l;
    }

    // 밀기(무거운 물건 혼자 끌기)
    if (this.wPush > 0.001) {
      zero(tmp); this.relaxed(tmp, t); this.walk(tmp, ph, 0.7); this.pushPose(tmp, t);
      blend(p, tmp, this.wPush);
    }

    // 머리 위로 들기
    if (this.wCarry > 0.001) {
      zero(tmp);
      this.carryOverhead(tmp, t, sp);
      blendBones(p, tmp, this.wCarry, ARMS);
      this.gripL = this.gripL + (0.7 - this.gripL) * this.wCarry;
      this.gripR = this.gripR + (0.7 - this.gripR) * this.wCarry;
    }
    // 무거운 것 앞으로 들기
    if (this.wHeavy > 0.001) {
      zero(tmp);
      this.relaxed(tmp, t);
      this.walk(tmp, ph, 0.55);
      this.heavyCarry(tmp, t, sp);
      blend(p, tmp, this.wHeavy);
      this.gripL = this.gripL + (0.85 - this.gripL) * this.wHeavy;
      this.gripR = this.gripR + (0.85 - this.gripR) * this.wHeavy;
    }

    // 던지기
    if (this.throwT < 0.45) this.throwPose(p, this.throwT);
    // 집기 (몸 숙이기)
    if (this.grabT < 0.3 && this.wCarry < 0.5) this.grabPose(p, this.grabT);

    // 소리지르기
    if (this.wHonk > 0.001) {
      zero(tmp);
      for (let i = 0; i < NB * 3; i++) tmp[i] = p[i];
      this.honkPose(tmp, t, s.carry);
      blend(p, tmp, this.wHonk);
      this.jaw = Math.max(this.jaw, 0.9 * this.wHonk);
    }

    // 춤
    if (this.wEmote > 0.001) {
      zero(tmp);
      this.relaxed(tmp, t);
      this.dance(tmp, this.emoteId, t);
      blend(p, tmp, this.wEmote);
    }

    // 다이브
    if (this.wDive > 0.001) {
      zero(tmp);
      this.divePose(tmp, t);
      blend(p, tmp, this.wDive);
      this.bodyPitch += 1.35 * this.wDive;
      this.jaw = Math.max(this.jaw, 0.5 * this.wDive);
    }

    // 넉다운(래그돌 느낌의 허우적)
    if (this.wKnock > 0.001) {
      zero(tmp);
      const ks = s.knockSpeed || 0;
      this.lieAmt = damp(this.lieAmt, ks < 1.2 ? 1 : 0, 3, dt);
      this.flail(tmp, t, 1 - this.lieAmt * 0.8);
      blend(p, tmp, this.wKnock);
      this.jaw = Math.max(this.jaw, (0.7 - this.lieAmt * 0.5) * this.wKnock);
    } else this.lieAmt = 0;

    // 들려 있음 (통나무 자세)
    if (this.wCarried > 0.001) {
      zero(tmp);
      this.plank(tmp, t, s.struggle || 0);
      blend(p, tmp, this.wCarried);
      this.jaw = Math.max(this.jaw, 0.35 * this.wCarried + 0.4 * (s.struggle || 0));
    }

    // 일어나기 반동
    if (this.getupT < 0.5) {
      const g = 1 - this.getupT / 0.5;
      add(p, B.chest, 0.4 * g, 0, 0);
      add(p, B.thighL, -0.5 * g, 0, 0); add(p, B.thighR, -0.5 * g, 0, 0);
      add(p, B.shinL, 0.9 * g, 0, 0); add(p, B.shinR, 0.9 * g, 0, 0);
      add(p, B.armL, -0.6 * g, 0, 0.5 * g); add(p, B.armR, -0.6 * g, 0, -0.5 * g);
      this.bob -= 0.12 * g;
    }

    // 회전 기울임
    this.lean = damp(this.lean, clamp(-(s.yawRate || 0) * sp * 0.025, -0.35, 0.35), 8, dt);
    if (!s.knocked && !s.carried) this.bodyRoll += this.lean;

    p[B.jaw * 3] += this.jaw * 0.32;
    this.squash = 1 - this.land * 0.06;
    return p;
  }

  relaxed(p, t) {
    const br = Math.sin(t * 1.9 + this.seed);
    set(p, B.armL, -0.06, 0, 0.04 + br * 0.01);
    set(p, B.armR, -0.06, 0, -0.04 - br * 0.01);
    set(p, B.foreL, -0.28, 0, 0);
    set(p, B.foreR, -0.28, 0, 0);
    set(p, B.chest, 0.02 + br * 0.018, 0, 0);
    set(p, B.clavL, 0, 0, br * 0.015);
    set(p, B.clavR, 0, 0, -br * 0.015);
    set(p, B.head, -0.02 - br * 0.01, 0, 0);
  }

  walk(p, ph, amt) {
    const s = Math.sin(ph), c = Math.cos(ph);
    add(p, B.thighL, -0.5 * amt * s, 0, 0);
    add(p, B.thighR, 0.5 * amt * s, 0, 0);
    const kl = 0.12 + 0.85 * Math.pow(Math.max(0, c), 1.5);
    const kr = 0.12 + 0.85 * Math.pow(Math.max(0, -c), 1.5);
    add(p, B.shinL, kl * amt, 0, 0);
    add(p, B.shinR, kr * amt, 0, 0);
    add(p, B.footL, (-0.25 * Math.max(0, c) + 0.15 * s) * amt, 0, 0);
    add(p, B.footR, (-0.25 * Math.max(0, -c) - 0.15 * s) * amt, 0, 0);
    add(p, B.armL, 0.45 * amt * s, 0, 0.05);
    add(p, B.armR, -0.45 * amt * s, 0, -0.05);
    add(p, B.foreL, -0.25 * amt * Math.max(0, -s), 0, 0);
    add(p, B.foreR, -0.25 * amt * Math.max(0, s), 0, 0);
    add(p, B.chest, 0.04 * amt, 0.12 * amt * s, 0);
    add(p, B.hips, 0, -0.1 * amt * s, 0.04 * amt * c);
    add(p, B.head, 0, -0.08 * amt * s, 0);
    this.walkBob = 0.025 * amt * Math.cos(2 * ph);
  }

  styleRun(p, ph, t) {
    const s = Math.sin(ph), c = Math.cos(ph);
    const s2 = Math.sin(2 * ph);
    const style = RUN_STYLES[this.style] || 'naruto';
    // 공통 다리: 큰 보폭
    const legs = (amp, knee, lift = 1) => {
      add(p, B.thighL, -amp * s - 0.15 * lift, 0, 0);
      add(p, B.thighR, amp * s - 0.15 * lift, 0, 0);
      add(p, B.shinL, (0.25 + knee * Math.pow(Math.max(0, c), 1.3)) * lift, 0, 0);
      add(p, B.shinR, (0.25 + knee * Math.pow(Math.max(0, -c), 1.3)) * lift, 0, 0);
      add(p, B.footL, -0.3 * Math.max(0, c), 0, 0);
      add(p, B.footR, -0.3 * Math.max(0, -c), 0, 0);
    };
    if (style === 'naruto') {
      legs(0.85, 1.5);
      set(p, B.sp2, 0.2, 0, 0); set(p, B.sp3, 0.15, 0, 0); set(p, B.sp4, 0.12, 0, 0);
      set(p, B.chest, 0.12, 0.05 * s, 0);
      set(p, B.neck, -0.35, 0, 0); set(p, B.head, -0.35, 0, 0);
      set(p, B.armL, 1.25 + 0.05 * s, 0, 0.18);
      set(p, B.armR, 1.25 - 0.05 * s, 0, -0.18);
      set(p, B.foreL, -0.05, 0, 0); set(p, B.foreR, -0.05, 0, 0);
      set(p, B.handL, 0.4, 0, 0); set(p, B.handR, 0.4, 0, 0);
      this.stylePitch = 0.42;
      this.walkBob = 0.03 * Math.abs(c);
    } else if (style === 'duck') {
      // 팔꿈치 들고 파닥파닥, 뒤뚱
      legs(0.45, 0.9, 0.8);
      add(p, B.thighL, 0, 0, 0.08); add(p, B.thighR, 0, 0, -0.08);
      const flap = Math.sin(t * 24);
      set(p, B.armL, 0.35, 0, 0.95 + 0.45 * flap);
      set(p, B.armR, 0.35, 0, -0.95 - 0.45 * flap);
      set(p, B.foreL, -2.2, 0, -0.35); set(p, B.foreR, -2.2, 0, 0.35);
      set(p, B.handL, 0, 0, 0.5 * flap); set(p, B.handR, 0, 0, -0.5 * flap);
      set(p, B.hips, 0, 0.15 * s, 0.2 * c);
      set(p, B.chest, 0.05, -0.12 * s, -0.18 * c);
      this.stylePitch = 0.12;
      set(p, B.neck, 0.25 + 0.2 * Math.sin(2 * ph), 0, 0);
      set(p, B.head, -0.3 - 0.2 * Math.sin(2 * ph), 0, 0.1 * c);
      this.walkBob = 0.035 * Math.abs(s2);
    } else if (style === 'march') {
      // 각 잡힌 제식 행진: 무릎 안 굽힘
      add(p, B.thighL, -0.85 * s - 0.1, 0, 0);
      add(p, B.thighR, 0.85 * s - 0.1, 0, 0);
      add(p, B.shinL, 0.05, 0, 0); add(p, B.shinR, 0.05, 0, 0);
      add(p, B.footL, 0.3 * Math.max(0, s), 0, 0); add(p, B.footR, 0.3 * Math.max(0, -s), 0, 0);
      set(p, B.armL, 1.05 * s, 0, 0.06);
      set(p, B.armR, -1.05 * s, 0, -0.06);
      set(p, B.foreL, -0.02, 0, 0); set(p, B.foreR, -0.02, 0, 0);
      set(p, B.chest, -0.12, 0, 0);
      set(p, B.head, -0.12, 0, 0); set(p, B.neck, 0, 0, 0);
      this.stylePitch = 0;
      this.gripL = 0.9; this.gripR = 0.9;
      this.walkBob = 0.045 * Math.abs(c);
    } else if (style === 'windmill') {
      // 팔 풍차 돌리며 허둥지둥
      legs(0.8, 1.3);
      const a = t * 15;
      set(p, B.armL, -1.4 + 1.6 * Math.sin(a), 0, 0.5 + 0.5 * Math.cos(a));
      set(p, B.armR, -1.4 + 1.6 * Math.sin(a + Math.PI), 0, -0.5 - 0.5 * Math.cos(a + Math.PI));
      set(p, B.foreL, -0.4, 0, 0); set(p, B.foreR, -0.4, 0, 0);
      set(p, B.chest, -0.1, 0.15 * s, 0.08 * Math.sin(t * 7));
      set(p, B.neck, 0, 0.2 * Math.sin(t * 9), 0);
      set(p, B.head, -0.25, 0.25 * Math.sin(t * 11), 0.15 * Math.sin(t * 7));
      this.styleJaw = 0.55; this.stylePitch = 0.12;
      this.walkBob = 0.04 * Math.abs(c);
    } else {
      // 양 깡총: 무릎 높이 + 앞발처럼 손목 꺾기
      legs(0.55, 2.0, 1.2);
      add(p, B.thighL, -0.45 * Math.max(0, c), 0, 0);
      add(p, B.thighR, -0.45 * Math.max(0, -c), 0, 0);
      set(p, B.armL, -1.25, 0, 0.12);
      set(p, B.armR, -1.25, 0, -0.12);
      set(p, B.foreL, -0.4 - 0.4 * Math.abs(s), 0, 0); set(p, B.foreR, -0.4 - 0.4 * Math.abs(s), 0, 0);
      set(p, B.handL, 1.2, 0, 0); set(p, B.handR, 1.2, 0, 0);
      set(p, B.chest, -0.05, 0, 0);
      set(p, B.head, -0.15 + 0.15 * Math.sin(2 * ph), 0, 0);
      this.walkBob = 0.11 * Math.abs(c);
    }
  }

  air(p, vy, t) {
    const rising = clamp(vy / 6, -1, 1);
    const up = Math.max(0, rising), down = Math.max(0, -rising);
    // 올라갈 때 무릎 접기, 내려올 때 다리 펴고 팔 허우적
    set(p, B.thighL, -1.0 * up - 0.25 * down, 0, 0.05);
    set(p, B.thighR, 0.15 * up - 0.1 * down, 0, -0.05);
    set(p, B.shinL, 1.3 * up + 0.3 * down, 0, 0);
    set(p, B.shinR, 0.6 * up + 0.2 * down, 0, 0);
    set(p, B.footL, 0.3 * up, 0, 0); set(p, B.footR, 0.2 * up, 0, 0);
    const w = Math.sin(t * 13) * down;
    set(p, B.armL, -0.7 * up - 0.3 * down + 0.5 * w, 0, 0.6 * up + 1.25 * down);
    set(p, B.armR, -0.7 * up - 0.3 * down - 0.5 * w, 0, -0.6 * up - 1.25 * down);
    set(p, B.foreL, -0.5, 0, 0); set(p, B.foreR, -0.5, 0, 0);
    set(p, B.chest, -0.05 * up + 0.1 * down, 0, 0);
    set(p, B.head, -0.15 * up, 0, 0);
    this.gripL = 0; this.gripR = 0;
  }

  carryOverhead(p, t, sp) {
    const wob = Math.sin(t * 9) * 0.04 * clamp(sp / 4, 0, 1);
    set(p, B.clavL, 0, 0, 0.18); set(p, B.clavR, 0, 0, -0.18);
    set(p, B.armL, -2.75 + wob, 0, 0.35);
    set(p, B.armR, -2.75 - wob, 0, -0.35);
    set(p, B.foreL, -0.15, 0, -0.75);
    set(p, B.foreR, -0.15, 0, 0.75);
    set(p, B.handL, 0, 0, -0.4); set(p, B.handR, 0, 0, 0.4);
  }

  heavyCarry(p, t, sp) {
    const tr = Math.sin(t * 31) * 0.02;
    set(p, B.armL, -1.05 + tr, 0, 0.18);
    set(p, B.armR, -1.05 - tr, 0, -0.18);
    set(p, B.foreL, -0.55, 0, -0.35);
    set(p, B.foreR, -0.55, 0, 0.35);
    add(p, B.chest, -0.15, 0, 0);
    add(p, B.sp2, -0.06, 0, 0);
    add(p, B.thighL, -0.2, 0, 0.12); add(p, B.thighR, -0.2, 0, -0.12);
    add(p, B.shinL, 0.35, 0, 0); add(p, B.shinR, 0.35, 0, 0);
    add(p, B.head, 0.05 + tr * 2, 0, 0);
    this.bob -= 0.04;
    this.jaw = Math.max(this.jaw, 0.25 + Math.sin(t * 5) * 0.1);
  }

  pushPose(p, t) {
    set(p, B.armL, -1.45, 0, 0.12); set(p, B.armR, -1.45, 0, -0.12);
    set(p, B.foreL, -0.25, 0, 0); set(p, B.foreR, -0.25, 0, 0);
    add(p, B.chest, 0.3, 0, 0); add(p, B.sp2, 0.15, 0, 0);
    add(p, B.head, -0.35, 0, 0);
    this.jaw = Math.max(this.jaw, 0.4);
  }

  throwPose(p, tt) {
    // 0~0.1 젖히기, 0.1~0.22 휘두르기, 이후 복귀
    let a, w;
    if (tt < 0.1) { a = smooth(tt / 0.1); w = -1; }
    else if (tt < 0.22) { a = smooth((tt - 0.1) / 0.12); w = 0; }
    else { a = 1 - smooth((tt - 0.22) / 0.23); w = 1; }
    if (w === -1) {
      p[B.armL * 3] += (-2.9 - p[B.armL * 3]) * a; p[B.armR * 3] += (-2.9 - p[B.armR * 3]) * a;
      p[B.chest * 3] += (-0.3 - p[B.chest * 3]) * a;
      p[B.foreL * 3] += (-0.9 - p[B.foreL * 3]) * a; p[B.foreR * 3] += (-0.9 - p[B.foreR * 3]) * a;
    } else if (w === 0) {
      const x = -2.9 + (1.6) * a;
      p[B.armL * 3] = x; p[B.armR * 3] = x;
      p[B.chest * 3] = -0.3 + 0.75 * a;
      p[B.foreL * 3] = -0.9 + 0.8 * a; p[B.foreR * 3] = -0.9 + 0.8 * a;
      p[B.armL * 3 + 2] = 0.2; p[B.armR * 3 + 2] = -0.2;
    } else {
      p[B.armL * 3] += (-1.3 - p[B.armL * 3]) * a; p[B.armR * 3] += (-1.3 - p[B.armR * 3]) * a;
      p[B.chest * 3] += (0.45 - p[B.chest * 3]) * a;
    }
    this.jaw = Math.max(this.jaw, tt > 0.08 && tt < 0.3 ? 0.6 : 0);
  }

  grabPose(p, tt) {
    const a = Math.sin(Math.PI * tt / 0.3);
    add(p, B.chest, 0.35 * a, 0, 0); add(p, B.sp2, 0.2 * a, 0, 0);
    add(p, B.armL, -0.9 * a, 0, 0); add(p, B.armR, -0.9 * a, 0, 0);
    add(p, B.thighL, -0.3 * a, 0, 0); add(p, B.thighR, -0.3 * a, 0, 0);
    add(p, B.shinL, 0.5 * a, 0, 0); add(p, B.shinR, 0.5 * a, 0, 0);
    this.bob -= 0.04 * a;
  }

  honkPose(p, t, carry) {
    const v = Math.sin(t * 40) * 0.03;
    set(p, B.head, -0.45 + v, 0, 0);
    set(p, B.neck, -0.15, 0, 0);
    set(p, B.chest, -0.2, 0, 0);
    if (!carry) {
      set(p, B.armL, -0.55, 0, 0.85 + v); set(p, B.armR, -0.55, 0, -0.85 - v);
      set(p, B.foreL, -0.6, 0, 0); set(p, B.foreR, -0.6, 0, 0);
    }
    this.gripL = -0.2; this.gripR = -0.2;
  }

  divePose(p, t) {
    const k = Math.sin(t * 20) * 0.12;
    set(p, B.armL, -2.95, 0, 0.2); set(p, B.armR, -2.95, 0, -0.2);
    set(p, B.foreL, -0.05, 0, 0); set(p, B.foreR, -0.05, 0, 0);
    set(p, B.thighL, 0.12 + k, 0, 0.06); set(p, B.thighR, 0.12 - k, 0, -0.06);
    set(p, B.shinL, 0.3, 0, 0); set(p, B.shinR, 0.3, 0, 0);
    set(p, B.footL, 0.5, 0, 0); set(p, B.footR, 0.5, 0, 0);
    set(p, B.neck, -0.45, 0, 0); set(p, B.head, -0.55, 0, 0);
    this.gripL = -0.3; this.gripR = -0.3;
  }

  flail(p, t, e) {
    const sd = this.seed;
    const n = (k, f) => Math.sin(t * f + sd * k) * e;
    // 큰 대자(大) 자세 + 허우적
    set(p, B.armL, -0.6 + n(1, 11) * 1.2, 0, 1.25 + n(2, 9) * 0.6);
    set(p, B.armR, -0.6 + n(3, 10) * 1.2, 0, -1.25 - n(4, 8.5) * 0.6);
    set(p, B.foreL, -0.5 + n(5, 13) * 0.5, 0, 0); set(p, B.foreR, -0.5 + n(6, 12) * 0.5, 0, 0);
    set(p, B.thighL, -0.4 + n(7, 10) * 0.8, 0, 0.35); set(p, B.thighR, -0.4 + n(8, 11) * 0.8, 0, -0.35);
    set(p, B.shinL, 0.6 + n(9, 14) * 0.5, 0, 0); set(p, B.shinR, 0.6 + n(10, 13) * 0.5, 0, 0);
    set(p, B.chest, n(11, 7) * 0.3, n(12, 6) * 0.3, 0);
    set(p, B.head, n(13, 8) * 0.4, n(14, 5) * 0.5, n(15, 6) * 0.3);
    this.gripL = -0.3; this.gripR = -0.3;
  }

  plank(p, t, struggle) {
    const k = Math.sin(t * 18) * (0.08 + struggle * 0.5);
    set(p, B.armL, 0.05 + k, 0, -0.08); set(p, B.armR, 0.05 - k, 0, 0.08);
    set(p, B.foreL, -0.05, 0, 0); set(p, B.foreR, -0.05, 0, 0);
    set(p, B.thighL, k * 1.2, 0, 0.02); set(p, B.thighR, -k * 1.2, 0, -0.02);
    set(p, B.shinL, Math.max(0, k) * 1.5, 0, 0); set(p, B.shinR, Math.max(0, -k) * 1.5, 0, 0);
    set(p, B.head, -0.25 + Math.sin(t * 7) * 0.1 * struggle, Math.sin(t * 9) * 0.3 * struggle, 0);
    this.gripL = 0.1; this.gripR = 0.1;
  }

  dance(p, id, t) {
    const bpm = 128;
    const b = t * bpm / 60 * Math.PI; // 반박 단위
    const s = Math.sin(b), c = Math.cos(b);
    if (id === 1) {
      // 관광버스: 오른손 검지 하늘로, 왼손 허리, 골반 흔들기
      set(p, B.armR, -2.55 + 0.25 * Math.sin(b), 0, -0.25);
      set(p, B.foreR, -0.25, 0, 0);
      set(p, B.armL, 0.1, 0, 0.55); set(p, B.foreL, -1.5, 0, -0.6);
      set(p, B.hips, 0, 0.25 * Math.sin(b * 0.25), 0.16 * s);
      set(p, B.chest, 0, 0.1 * Math.sin(b * 0.25), -0.12 * s);
      set(p, B.thighL, -0.15 - 0.15 * Math.max(0, s), 0, 0.05); set(p, B.thighR, -0.15 - 0.15 * Math.max(0, -s), 0, -0.05);
      set(p, B.shinL, 0.35 + 0.3 * Math.abs(s), 0, 0); set(p, B.shinR, 0.35 + 0.3 * Math.abs(s), 0, 0);
      set(p, B.head, -0.1, 0.2 * s, 0.1 * s);
      this.pointR = 1; this.gripR = 1;
      this.bob = -0.04 * Math.abs(s);
    } else if (id === 2) {
      // 닭 춤
      set(p, B.armL, 0.2, 0, 0.8 + 0.4 * Math.sin(b * 2)); set(p, B.armR, 0.2, 0, -0.8 - 0.4 * Math.sin(b * 2));
      set(p, B.foreL, -2.0, 0, 0); set(p, B.foreR, -2.0, 0, 0);
      set(p, B.neck, 0.3 * s, 0, 0); set(p, B.head, -0.3 * s, 0, 0);
      set(p, B.thighL, -0.3 * Math.max(0, s), 0, 0.1); set(p, B.thighR, -0.3 * Math.max(0, -s), 0, -0.1);
      set(p, B.shinL, 0.6 * Math.max(0, s) + 0.2, 0, 0); set(p, B.shinR, 0.6 * Math.max(0, -s) + 0.2, 0, 0);
      this.bob = -0.03 * Math.abs(c);
    } else if (id === 3) {
      // T자
      set(p, B.armL, 0, 0, 1.5); set(p, B.armR, 0, 0, -1.5);
      set(p, B.foreL, 0, 0, 0); set(p, B.foreR, 0, 0, 0);
      set(p, B.head, -0.1, 0, 0);
      this.gripL = 0; this.gripR = 0;
    } else if (id === 4) {
      // 두 팔 위로 흔들기
      set(p, B.armL, -2.6, 0, 0.35 + 0.3 * s); set(p, B.armR, -2.6, 0, -0.35 + 0.3 * s);
      set(p, B.foreL, -0.2, 0, 0); set(p, B.foreR, -0.2, 0, 0);
      set(p, B.hips, 0, 0, 0.12 * s); set(p, B.chest, 0, 0, -0.2 * s);
      set(p, B.head, 0, 0, 0.15 * s);
      set(p, B.shinL, 0.25 + 0.25 * Math.abs(c), 0, 0); set(p, B.shinR, 0.25 + 0.25 * Math.abs(c), 0, 0);
      set(p, B.thighL, -0.12, 0, 0); set(p, B.thighR, -0.12, 0, 0);
      this.gripL = -0.2; this.gripR = -0.2;
      this.bob = -0.03 * Math.abs(c);
    } else {
      // 디스코 찌르기
      const up = Math.sin(b * 0.5) > 0;
      set(p, B.armR, up ? -2.7 : -0.3, 0, up ? -0.6 : -0.5); set(p, B.foreR, -0.1, 0, 0);
      set(p, B.armL, 0.1, 0, 0.5); set(p, B.foreL, -1.6, 0, -0.5);
      set(p, B.hips, 0, 0, 0.12 * (up ? 1 : -1));
      set(p, B.chest, 0, up ? -0.2 : 0.2, 0);
      set(p, B.head, up ? -0.3 : 0.25, up ? -0.4 : 0.3, 0);
      set(p, B.thighL, -0.1, 0, up ? 0.25 : 0); set(p, B.shinL, 0.2, 0, 0);
      this.pointR = 1; this.gripR = 1;
    }
  }

  updateFidget(dt, p) {
    if (this.idleT > this.nextFidget && !this.fidget) {
      const r = Math.random();
      const list = ['look', 'yawn', 'scratch', 'phone', 'butt', 'look', 'stretch'];
      this.fidget = r < 0.04 ? 'tpose' : list[(Math.random() * list.length) | 0];
      this.fidgetT = 0;
      this.nextFidget = this.idleT + 5 + Math.random() * 6;
    }
    if (!this.fidget) return;
    this.fidgetT += dt;
    const ft = this.fidgetT;
    const dur = { look: 3, yawn: 2.6, scratch: 2.2, phone: 3.5, butt: 2, stretch: 2.4, tpose: 1.6 }[this.fidget];
    if (ft > dur) { this.fidget = null; return; }
    const env = smooth(clamp(ft / 0.35, 0, 1)) * smooth(clamp((dur - ft) / 0.35, 0, 1));
    const tmp = this.tmp;
    for (let i = 0; i < NB * 3; i++) tmp[i] = p[i];
    switch (this.fidget) {
      case 'look': {
        const y = ft < 1 ? 0.8 : ft < 2 ? -0.8 : 0;
        set(tmp, B.head, -0.05, y * 0.7, 0); set(tmp, B.neck, 0, y * 0.4, 0);
        break;
      }
      case 'yawn': case 'stretch': {
        set(tmp, B.armL, -2.85, 0, 0.35); set(tmp, B.armR, -2.85, 0, -0.35);
        set(tmp, B.foreL, -0.5, 0, -0.6); set(tmp, B.foreR, -0.5, 0, 0.6);
        set(tmp, B.chest, -0.25, 0, 0); set(tmp, B.head, -0.3, 0, 0);
        if (this.fidget === 'yawn') this.jaw = Math.max(this.jaw, env * 1.0);
        this.gripL = -0.3; this.gripR = -0.3;
        break;
      }
      case 'scratch': {
        const k = Math.sin(ft * 25) * 0.12;
        set(tmp, B.armR, -1.2, 0, -1.25); set(tmp, B.foreR, -2.3 + k, 0, 0.4);
        set(tmp, B.handR, 0.3, 0, 0);
        set(tmp, B.head, 0.05, 0, -0.12);
        this.gripR = 0.6;
        break;
      }
      case 'phone': {
        set(tmp, B.armR, -0.65, 0, -0.1); set(tmp, B.foreR, -1.75, 0, 0.35);
        set(tmp, B.armL, -0.55, 0, 0.1); set(tmp, B.foreL, -1.6, 0, -0.45);
        set(tmp, B.head, 0.45, 0, 0); set(tmp, B.neck, 0.15, 0, 0);
        this.gripL = 0.7; this.gripR = 0.5 + Math.sin(ft * 14) * 0.2;
        break;
      }
      case 'butt': {
        const k = Math.sin(ft * 22) * 0.15;
        set(tmp, B.armR, 0.45, 0, -0.25); set(tmp, B.foreR, -1.1 + k, 0, 0.6);
        set(tmp, B.hips, 0, 0.15, -0.08);
        set(tmp, B.head, -0.05, -0.45, 0);
        this.gripR = 0.5;
        break;
      }
      case 'tpose': {
        set(tmp, B.armL, 0, 0, 1.5); set(tmp, B.armR, 0, 0, -1.5);
        set(tmp, B.foreL, 0, 0, 0); set(tmp, B.foreR, 0, 0, 0);
        set(tmp, B.head, -0.1, 0, 0);
        this.gripL = 0; this.gripR = 0;
        break;
      }
    }
    blend(p, tmp, env);
  }
}
