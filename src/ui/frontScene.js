import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Animator } from '../game/anim.js';
import { CHARACTERS, CHAR_BY_ID } from '../config.js';
import { grimeTex, signTex, canvas, toTex } from '../engine/canvasTex.js';
import { damp } from '../util/math.js';
import { batchStatic } from '../game/batch.js';
import { Outfit } from '../game/cosmetics.js';

// 타이틀/대기실 배경: 밤 편의점 앞. 캐릭터들이 플라스틱 상자 위에 서 있다.
export class FrontScene {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.slots = [];
    this.time = 0;
    this.mode = 'title';
    this.camT = { pos: new THREE.Vector3(0, 2.2, 9), look: new THREE.Vector3(0, 1.3, 0) };
    this.cam = { pos: new THREE.Vector3(0, 2.2, 9), look: new THREE.Vector3(0, 1.3, 0) };
    this.build();
  }

  build() {
    const g = this.group;
    // 바닥: 인도 + 차도
    const side = new THREE.Mesh(new THREE.PlaneGeometry(40, 9), new THREE.MeshStandardMaterial({ map: grimeTex('sidewalk', '#8f8b86', { tiles: 6, tileColor: 'rgba(0,0,0,0.22)', blots: 80, noise: 18, repeat: [8, 2] }), roughness: 0.9 }));
    side.rotation.x = -Math.PI / 2; side.position.set(0, 0, -1.5); side.receiveShadow = true; g.add(side);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(40, 14), new THREE.MeshStandardMaterial({ map: grimeTex('asphalt', '#2a2b2e', { blots: 140, noise: 30, repeat: [6, 3] }), roughness: 0.95 }));
    road.rotation.x = -Math.PI / 2; road.position.set(0, -0.12, 10); road.receiveShadow = true; g.add(road);
    const curb = new THREE.Mesh(new THREE.BoxGeometry(40, 0.14, 0.3), new THREE.MeshStandardMaterial({ color: 0xa9a59f, roughness: 0.8 }));
    curb.position.set(0, -0.05, 3.05); curb.receiveShadow = true; g.add(curb);
    for (let i = -6; i <= 6; i++) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.18), new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.8 }));
      line.rotation.x = -Math.PI / 2; line.position.set(i * 3.2, -0.11, 8); g.add(line);
    }
    // 가게 외벽
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xd9d6cf, roughness: 0.8 });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(22, 6, 0.4), wallMat);
    wall.position.set(0, 3, -6.2); wall.receiveShadow = true; g.add(wall);
    // 유리창 (안쪽 밝음)
    const [wc, wx] = canvas(1024, 512);
    const grd = wx.createLinearGradient(0, 0, 0, 512);
    grd.addColorStop(0, '#fffaf0'); grd.addColorStop(1, '#f3efe4');
    wx.fillStyle = grd; wx.fillRect(0, 0, 1024, 512);
    const cols = ['#e64b3c', '#f6c33b', '#3c8de6', '#3fbf6f', '#ef7fb0', '#8b5cf6', '#ff8a3d'];
    for (let shelf = 0; shelf < 4; shelf++) {
      const y = 120 + shelf * 95;
      wx.fillStyle = '#b9b4a8'; wx.fillRect(0, y + 60, 1024, 8);
      for (let x = 10; x < 1010;) {
        const w = 18 + Math.random() * 28, h = 30 + Math.random() * 30;
        wx.fillStyle = cols[(Math.random() * cols.length) | 0];
        wx.fillRect(x, y + 60 - h, w, h);
        wx.fillStyle = 'rgba(255,255,255,0.4)'; wx.fillRect(x + 3, y + 64 - h, 4, h - 10);
        x += w + 4;
      }
    }
    wx.fillStyle = 'rgba(40,40,40,0.25)';
    for (let i = 1; i < 4; i++) wx.fillRect(i * 256 - 6, 0, 12, 512);
    const winTex = toTex(wc);
    const win = new THREE.Mesh(new THREE.PlaneGeometry(16, 3.4), new THREE.MeshStandardMaterial({ map: winTex, emissive: 0xffffff, emissiveMap: winTex, emissiveIntensity: 0.62, roughness: 0.2 }));
    win.position.set(-1, 1.95, -5.98); g.add(win);
    // 문
    const door = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.9), new THREE.MeshStandardMaterial({ color: 0xfff6e6, emissive: 0xfff3dd, emissiveIntensity: 0.55, roughness: 0.2 }));
    door.position.set(8.4, 1.45, -5.98); g.add(door);
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.4, metalness: 0.6 });
    for (const x of [-9, -5, -1, 3, 7, 9.6]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.14, 3.5, 0.14), frameMat); f.position.set(x, 1.95, -5.9); g.add(f); }
    // 간판
    const [sc, sx] = canvas(1024, 160);
    sx.fillStyle = '#18b3a4'; sx.fillRect(0, 0, 1024, 160);
    sx.fillStyle = '#e8323a'; sx.fillRect(0, 118, 1024, 42);
    sx.fillStyle = '#fff'; sx.font = '96px "Black Han Sans"'; sx.textBaseline = 'middle';
    sx.fillText('몬스터마트', 60, 64);
    sx.font = '120px "Black Han Sans"'; sx.fillStyle = '#ffe14a'; sx.fillText('24', 840, 66);
    const signT = toTex(sc);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(14, 1.6, 0.3), [frameMat, frameMat, frameMat, frameMat, new THREE.MeshStandardMaterial({ map: signT, emissive: 0xffffff, emissiveMap: signT, emissiveIntensity: 0.85 }), frameMat]);
    sign.position.set(-1, 4.6, -5.85); g.add(sign);
    // 파라솔 + 테이블
    const tableMat = new THREE.MeshStandardMaterial({ color: 0x2f8f46, roughness: 0.5 });
    for (const [x, z] of [[-6.6, -2.6], [6.0, -2.4]]) {
      const top = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.06, 28), tableMat);
      top.position.set(x, 0.74, z); top.castShadow = true; g.add(top);
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.74, 10), tableMat);
      leg.position.set(x, 0.37, z); g.add(leg);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 2.6, 8), new THREE.MeshStandardMaterial({ color: 0xdddddd }));
      pole.position.set(x, 1.3, z); g.add(pole);
      const um = new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.55, 12, 1, true), new THREE.MeshStandardMaterial({ color: x < 0 ? 0xe8323a : 0x18b3a4, roughness: 0.7, side: THREE.DoubleSide }));
      um.position.set(x, 2.55, z); um.castShadow = true; g.add(um);
      for (const a of [0.4, 2.2, 4.0]) {
        const ch = new THREE.Mesh(new RoundedBoxGeometry(0.45, 0.45, 0.45, 2, 0.04), new THREE.MeshStandardMaterial({ color: 0xd8332a, roughness: 0.5 }));
        ch.position.set(x + Math.cos(a) * 1.05, 0.23, z + Math.sin(a) * 1.05); ch.castShadow = true; g.add(ch);
      }
    }
    // 자판기
    const vm = new THREE.Mesh(new RoundedBoxGeometry(1.1, 2.1, 0.8, 2, 0.05), new THREE.MeshStandardMaterial({ color: 0xc23030, roughness: 0.4 }));
    vm.position.set(-10, 1.05, -5.4); vm.castShadow = true; g.add(vm);
    const vmw = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 1.0), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xcfe9ff, emissiveIntensity: 1.3 }));
    vmw.position.set(-10.1, 1.35, -4.99); g.add(vmw);
    // 가로등
    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 5.4, 10), frameMat);
    lampPole.position.set(4.2, 2.7, 3.6); g.add(lampPole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 0.35), frameMat);
    head.position.set(3.85, 5.35, 3.6); g.add(head);
    const bulb = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.25), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffc985, emissiveIntensity: 5 }));
    bulb.rotation.x = Math.PI / 2; bulb.position.set(3.85, 5.28, 3.6); g.add(bulb);

    // 조명
    g.add(new THREE.HemisphereLight(0x6f86c0, 0x2a2420, 0.85));
    const storeLight = new THREE.PointLight(0xfff0d8, 16, 14, 1.6);
    storeLight.position.set(-1, 2.4, -3.6); g.add(storeLight);
    const street = new THREE.SpotLight(0xffc98a, 70, 22, 0.8, 0.5, 1.2);
    street.position.set(3.85, 5.2, 3.6); street.target.position.set(1, 0, 0);
    street.castShadow = false;
    g.add(street, street.target);
    const key = new THREE.DirectionalLight(0xbfd0ff, 0.7);
    key.position.set(-5, 8, 8); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
    const kc = key.shadow.camera; kc.left = -8; kc.right = 8; kc.top = 6; kc.bottom = -4;
    g.add(key);


    // 슬롯 (상자 받침 + 캐릭터)
    const crateMats = [0x2f9a4a, 0xf0b81d, 0x2a6fd0, 0xe24b3c, 0x8e8e8e].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 }));
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 1.55;
      const stack = 1 + (i % 2);
      const holder = new THREE.Group();
      holder.position.set(x, 0, 0);
      let h = 0;
      for (let k = 0; k < stack; k++) {
        const crate = this.makeCrate(crateMats[(i + k) % crateMats.length]);
        crate.position.y = h + 0.17;
        crate.rotation.y = (Math.sin(i * 3 + k) * 0.15);
        holder.add(crate);
        h += 0.34;
      }
      g.add(holder);
      const slot = { i, x, top: h, holder, rig: null, anim: null, charId: null, ready: false, root: new THREE.Group(), spin: 0, pop: 0 };
      slot.root.userData.dynamic = true;
      slot.root.position.set(x, h, 0.05);
      g.add(slot.root);
      this.slots.push(slot);
    }
    this.batch = batchStatic(this.group);
  }

  makeCrate(mat) {
    const grp = new THREE.Group();
    const w = 0.8, h = 0.34, d = 0.56;
    const parts = [[0, -h / 2 + 0.02, 0, w, 0.04, d], [0, 0, d / 2 - 0.02, w, h, 0.04], [0, 0, -d / 2 + 0.02, w, h, 0.04], [w / 2 - 0.02, 0, 0, 0.04, h, d], [-w / 2 + 0.02, 0, 0, 0.04, h, d]];
    for (const p of parts) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(p[3], p[4], p[5]), mat);
      m.position.set(p[0], p[1], p[2]); m.castShadow = true; m.receiveShadow = true; grp.add(m);
    }
    return grp;
  }

  show() {
    this.app.renderer.scene.add(this.group);
    this.visible = true;
    for (const s of this.slots) if (s.tag) s.tag.style.display = '';
  }
  hide() {
    this.app.renderer.scene.remove(this.group);
    this.visible = false;
    for (const s of this.slots) if (s.tag) s.tag.style.display = 'none';
  }

  setMode(m) {
    this.mode = m;
    this.focusSlot = -1;
    if (m === 'title') {
      CHARACTERS.forEach((c, i) => this.setSlot(i, c.id, false, null));
      this.camT.pos.set(2.6, 2.3, 8.4); this.camT.look.set(-0.4, 1.45, 0);
    } else this.unfocus();
  }

  // 상점 열면 그 캐릭터 가까이 (화면 왼쪽에 오게)
  focus(i) {
    const s = this.slots[i];
    if (!s) return;
    this.focusSlot = i;
    const narrow = innerWidth / innerHeight < 1.5;
    const dx = narrow ? 0.95 : 0.8;
    this.camT.pos.set(s.x + dx, s.top + 1.75, 3.1);
    this.camT.look.set(s.x + dx * 0.78, s.top + 1.22, 0);
  }
  unfocus() {
    this.focusSlot = -1;
    if (this.mode === 'title') return;
    this.camT.pos.set(0, 2.5, 8.6); this.camT.look.set(0, 1.25, 0);
  }
  // 상점에서 등에 메는 걸 보면 뒤돌기
  setTurn(i, yaw) { const s = this.slots[i]; if (s) s.turn = yaw; }

  setSlot(i, charId, ready, cos) {
    const s = this.slots[i];
    if (s.charId !== charId) {
      if (s.rig) { if (s.outfit) s.outfit.dispose(); s.outfit = null; s.root.remove(s.rig.model); s.rig = null; }
      s.charId = charId;
      s.cosKey = null;
      if (charId) {
        s.rig = this.app.assets.makeCharacter(charId);
        s.anim = new Animator(CHAR_BY_ID[charId].style, i * 2.3 + 1);
        s.outfit = new Outfit(s.rig, charId);
        s.root.add(s.rig.model);
        s.rig.model.rotation.y = 0;
        s.pop = 1;
        if (this.visible && this.mode !== 'title') this.app.fx.puff(s.x, s.top + 0.9, 0.2, 10, [1, 1, 1], 0.6);
      }
    }
    if (s.outfit && cos !== undefined) {
      const key = JSON.stringify(cos || {});
      if (key !== s.cosKey) {
        const first = s.cosKey !== null;
        s.cosKey = key;
        s.outfit.set(cos || {});
        if (first && this.visible) s.pop = Math.max(s.pop, 0.5);
      }
    }
    s.ready = ready;
  }

  honk(i) {
    const s = this.slots[i];
    if (!s || !s.anim) return;
    s.honkT = 0.7;
    this.app.audio.voice(s.charId, 'honk', { pos: null });
  }

  update(dt) {
    if (!this.visible) return;
    this.time += dt;
    const cam = this.app.renderer.camera;
    this.cam.pos.x = damp(this.cam.pos.x, this.camT.pos.x, 2.5, dt);
    this.cam.pos.y = damp(this.cam.pos.y, this.camT.pos.y, 2.5, dt);
    this.cam.pos.z = damp(this.cam.pos.z, this.camT.pos.z, 2.5, dt);
    this.cam.look.lerp(this.camT.look, 1 - Math.exp(-2.5 * dt));
    cam.position.copy(this.cam.pos);
    cam.position.x += Math.sin(this.time * 0.25) * 0.15;
    cam.position.y += Math.sin(this.time * 0.31) * 0.05;
    cam.lookAt(this.cam.look);
    for (const s of this.slots) {
      if (!s.rig) continue;
      s.honkT = Math.max(0, (s.honkT || 0) - dt);
      const st = { speed: 0, grounded: true, vy: 0, carry: 0, honk: s.honkT > 0 ? 1 : 0, emote: s.ready ? 1 + ((s.i * 2 + 1) % 5) : 0 };
      const pose = s.anim.update(dt, st);
      s.rig.apply(pose, s.anim.gripL, s.anim.gripR, s.anim.pointR);
      s.rig.setBob(s.anim.bob);
      if (s.outfit) s.outfit.update(dt, 0, false);
      s.pop = Math.max(0, s.pop - dt * 3);
      const k = s.pop;
      s.root.scale.set(1 + k * 0.15, 1 - k * 0.2 + Math.sin(k * 12) * k * 0.1, 1 + k * 0.15);
      const want = this.focusSlot === s.i ? (s.turn || 0) + Math.sin(this.time * 0.8) * 0.15 : Math.sin(this.time * 0.6 + s.i) * 0.12;
      s.yaw = damp(s.yaw || 0, want, 5, dt);
      s.root.rotation.y = s.yaw;
    }

  }
}
