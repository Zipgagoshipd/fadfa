import * as THREE from 'three';
import { makeEntView, CameraRig } from './view.js';
import { Builder } from './build.js';
import { batchStatic } from './batch.js';
import { PrankFx } from './items.js';

// 모든 클라이언트 공통: 엔티티 외형 관리 + 이벤트 연출 + 카메라
export class GameView {
  constructor(ctx) {
    this.ctx = ctx;
    this.views = new Map();
    this.stageGroup = null;
    this.stageView = null;
    this.camRig = new CameraRig(ctx.camera);
    this.source = null;
    this.hudState = null;
    this.time = 0;
    this.focus = null;
    this.camPoints = [];
    this.prankFx = new PrankFx(ctx);
  }

  buildStage(stage, seed, sim) {
    this.clear();
    const group = new THREE.Group();
    group.name = 'stage';
    this.ctx.scene.add(group);
    this.stageGroup = group;
    const b = new Builder(group, sim || null);
    const refs = stage.buildStatic(b, { seed });
    this.stageView = stage.createView ? stage.createView(this.ctx, refs) : null;
    this.batchInfo = batchStatic(group);
    if (this.ctx.renderer) {
      this.ctx.renderer.applyShadowSize(group);
      this.warmup();
    }
    this.camRig.setStage(stage.camera || {});
    this.ctx.stepSfx = stage.stepSfx || 'step';
    this.stage = stage;
    // 그림자 캐스팅 정리
    group.traverse((o) => { if (o.isMesh && o.castShadow === undefined) o.castShadow = true; });
    return refs;
  }

  // 처음 쓰는 재질을 미리 컴파일 (게임 중 첫 폭발 같은 순간에 멈추지 않게)
  warmup() {
    const fx = this.ctx.fx;
    const r = this.ctx.renderer.renderer;
    const tmp = [];
    if (fx.debris) { fx.debris.mesh.count = 1; }
    const ball = new THREE.Mesh(fx.flashes.geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }));
    const ring = new THREE.Mesh(fx.rings.geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }));
    ball.position.set(0, -50, 0); ring.position.set(0, -50, 0);
    this.ctx.scene.add(ball, ring);
    tmp.push(ball, ring);
    try { r.compile(this.ctx.scene, this.ctx.camera); } catch (e) { /* 무시 */ }
    for (const m of tmp) { this.ctx.scene.remove(m); m.material.dispose(); }
    if (fx.debris) fx.debris.mesh.count = 0;
  }

  handle(ev) {
    const ctx = this.ctx;
    switch (ev.t) {
      case 'spawn': {
        if (this.views.has(ev.id)) return;
        const v = makeEntView(ctx, ev);
        if (!v) return;
        this.views.set(ev.id, v);
        if (ev.s && v.apply) {
          const s = ev.s;
          v.apply({ x: s[0], y: s[1], z: s[2], q: new THREE.Quaternion(s[3], s[4], s[5], s[6]), data: Uint8Array.from(s[7]) });
        }
        break;
      }
      case 'despawn': {
        const v = this.views.get(ev.id);
        if (!v) return;
        const p = v.root ? v.root.position : null;
        if (p && ev.fx === 'box') ctx.fx.pieces(p.x, p.y, p.z, 12, 0xc49a6c, 0.22, 4);
        if (p && ev.fx === 'poof') ctx.fx.puff(p.x, p.y, p.z, 10, [0.9, 0.9, 0.9], 0.7);
        v.dispose();
        this.views.delete(ev.id);
        break;
      }
      case 'sfx':
        ctx.audio && ctx.audio.sfx(ev.n, { pos: ev.p ? new THREE.Vector3(ev.p[0], ev.p[1], ev.p[2]) : null, vol: ev.v, rate: ev.r });
        if (ev.n === 'jump' && ev.p) ctx.fx.dust(ev.p[0], ev.p[1] - 0.83, ev.p[2], 4, 0.6);
        break;
      case 'voice': {
        const v = this.views.get(ev.id);
        if (v && ctx.audio) ctx.audio.voice(v.charId, ev.v, { pos: v.root.position });
        if (v && ev.v === 'honk') this.honkFx(v);
        break;
      }
      case 'fx': this.fx(ev); break;
      case 'shake': ctx.fx.shake(ev.a); break;
      case 'pop': ctx.fx.popup(ev.p[0], ev.p[1], ev.p[2], ev.txt, ev.c || ''); break;
      case 'hideplayer': {
        const v = this.views.get(ev.id);
        if (v && v.setHidden) v.setHidden(!!ev.on);
        break;
      }
      case 'hud': this.hudState = ev; break;
      case 'useitem': break;
      default:
        if (this.stageView && this.stageView.onEvent) this.stageView.onEvent(ev);
    }
  }

  honkFx(v) {
    const p = v.headPos;
    this.ctx.fx.rings.spawn(p.x, p.y - 1.4, p.z, 1.4, v.info.hex, 0.35);
    this.ctx.fx.popup(p.x, p.y + 0.5, p.z, honkText(v.charId), 'honk c-' + v.charId);
  }

  fx(ev) {
    if (this.prankFx.handle(ev, this.views)) return;
    const f = this.ctx.fx;
    const [x, y, z] = ev.p || [0, 0, 0];
    switch (ev.n) {
      case 'land': f.dust(x, y, z, Math.round(4 + ev.a * 8), 0.6 + ev.a * 0.6); if (ev.a > 0.8) f.rings.spawn(x, y, z, 1.6 * ev.a, 0xffffff, 0.3); break;
      case 'hit': f.sparks(x, y, z, 8, [1, 0.95, 0.6], 4); f.rings.spawn(x, y - 0.8, z, 1.2, 0xffffff, 0.25); break;
      case 'boom': f.boom(x, y, z, ev.r || 4); break;
      case 'boom_small': f.puff(x, y, z, 16, [0.4, 0.4, 0.4], 1.1); f.sparks(x, y, z, 12, [1, 0.6, 0.2], 5); break;
      case 'shatter': f.sparks(x, y, z, 16, [0.8, 0.95, 1], 5); f.pieces(x, y, z, 10, 0xc49a6c, 0.2, 3.5); break;
      case 'poof': f.puff(x, y, z, 18, [1, 1, 1], 1); break;
      case 'confetti': f.confetti(x, y, z, ev.n2 || 80); break;
      case 'feathers': f.pieces(x, y, z, 10, 0xffffff, 0.12, 3); break;
      default: break;
    }
  }

  setSource(src) { this.source = src; }

  frame(dt) {
    this.time += dt;
    const src = this.source;
    if (src && src.update) src.update();
    const camPts = this.camPoints;
    camPts.length = 0;
    for (const [id, v] of this.views) {
      if (src) {
        const s = src.get(id);
        if (s) v.apply(s);
      }
      v.update(dt, this.ctx.camera, this.time);
      if (v.charId && !v.hidden && v.root) camPts.push(v.root.position);
    }
    if (this.stageView) this.stageView.update(dt, this.time, this.hudState);
    this.camRig.update(dt, camPts, this.ctx.fx.shakeAmt, this.time);
    this.prankFx.update(dt);
    this.ctx.fx.update(dt, this.ctx.camera);
  }

  playerViews() { return [...this.views.values()].filter((v) => v.charId); }

  clear() {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    if (this.stageView && this.stageView.dispose) this.stageView.dispose();
    this.stageView = null;
    if (this.stageGroup) {
      this.ctx.scene.remove(this.stageGroup);
      this.stageGroup.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
      });
      this.stageGroup = null;
    }
    this.ctx.fx.clear();
    this.prankFx.clear();
    this.hudState = null;
  }
}

const HONK = {
  chichi: ['뿌우우', '칙칙폭폭', '뿌-'],
  jeong: ['꽥', '꽤액', '꽥꽥'],
  jw: ['삐-', '삐--', '삐이'],
  pig: ['꿀꿀', '꾸울', '꿀!'],
  yang: ['메에에', '음메', '메에'],
};
function honkText(id) {
  const a = HONK[id] || ['야!'];
  return a[(Math.random() * a.length) | 0];
}
