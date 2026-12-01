import { BIT } from '../engine/input.js';
import { device } from '../engine/device.js';
import { prankIcon } from '../game/items.js';

const HONK_LABEL = { chichi: '뿌우', jeong: '꽥', jw: '삐-', pig: '꿀꿀', yang: '메에' };

// 휴대폰/태블릿용 가상 조이스틱 + 버튼
export class TouchControls {
  constructor(app) {
    this.app = app;
    this.state = { mx: 0, my: 0, held: 0, tapped: 0 };
    this.visible = false;
    this.joyId = null;
    this.origin = { x: 0, y: 0 };
    this.btnPointers = new Map();
    this.labels = { holding: null, char: null };
    this.build();
  }

  build() {
    const root = document.createElement('div');
    root.className = 'touch-ui';
    root.innerHTML = `
      <div class="tz-joy"></div>
      <div class="joy idle"><div class="joy-base"></div><div class="joy-knob"></div></div>
      <div class="tbtns">
        <button class="tb tb-jump" data-b="jump"><span>점프</span></button>
        <button class="tb tb-grab" data-b="grab"><span>잡기</span></button>
        <button class="tb tb-throw" data-b="throw"><span>몸날리기</span></button>
        <button class="tb tb-honk" data-b="honk"><span>소리</span></button>
        <button class="tb tb-item" data-b="item"><img alt=""><b class="n"></b></button>
      </div>
      <button class="tpause" aria-label="메뉴"><i></i><i></i></button>`;
    document.getElementById('app').appendChild(root);
    this.root = root;
    this.zone = root.querySelector('.tz-joy');
    this.joy = root.querySelector('.joy');
    this.knob = root.querySelector('.joy-knob');
    this.btns = [...root.querySelectorAll('.tb')];
    this.throwLabel = root.querySelector('.tb-throw span');
    this.grabLabel = root.querySelector('.tb-grab span');
    this.labels.give = null;
    this.honkBtn = root.querySelector('.tb-honk');
    this.honkLabel = root.querySelector('.tb-honk span');
    this.pauseBtn = root.querySelector('.tpause');
    this.itemBtn = root.querySelector('.tb-item');
    this.itemImg = this.itemBtn.querySelector('img');
    this.itemN = this.itemBtn.querySelector('.n');
    this.labels.item = null;

    // 조이스틱: 왼쪽 영역 아무 데나 누르면 그 자리에 생김
    const z = this.zone;
    z.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.joyId !== null) return;
      this.joyId = e.pointerId;
      try { z.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      const R = this.radius();
      const ox = Math.min(Math.max(e.clientX, R + 12), innerWidth * 0.5 - R);
      const oy = Math.min(Math.max(e.clientY, R + 12), innerHeight - R - 12);
      this.origin.x = ox; this.origin.y = oy;
      this.joy.classList.remove('idle');
      this.joy.style.left = ox + 'px';
      this.joy.style.top = oy + 'px';
      this.move(e.clientX, e.clientY);
      this.app.audio.unlock();
    });
    z.addEventListener('pointermove', (e) => { if (e.pointerId === this.joyId) { e.preventDefault(); this.move(e.clientX, e.clientY); } });
    const end = (e) => { if (e.pointerId === this.joyId) this.releaseJoy(); };
    z.addEventListener('pointerup', end);
    z.addEventListener('pointercancel', end);
    z.addEventListener('lostpointercapture', end);

    // 버튼
    for (const b of this.btns) {
      const bit = BIT[b.dataset.b];
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { b.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
        this.btnPointers.set(e.pointerId, bit);
        this.state.tapped |= bit;
        b.classList.add('on');
        this.recalc();
        if (navigator.vibrate) navigator.vibrate(8);
        this.app.audio.unlock();
      });
      const up = (e) => {
        if (!this.btnPointers.has(e.pointerId)) return;
        this.btnPointers.delete(e.pointerId);
        if (![...this.btnPointers.values()].includes(bit)) b.classList.remove('on');
        this.recalc();
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    this.pauseBtn.addEventListener('click', (e) => { e.preventDefault(); if (this.onPause) this.onPause(); });

    const rot = document.createElement('div');
    rot.className = 'rotate-hint';
    rot.innerHTML = '<div class="ph"><i></i></div><b>가로로 돌려주세요</b>';
    document.body.appendChild(rot);
  }

  radius() { return Math.max(44, Math.min(70, innerHeight * 0.13)); }

  move(x, y) {
    const R = this.radius();
    const dx = x - this.origin.x, dy = y - this.origin.y;
    const len = Math.hypot(dx, dy);
    const nx = len > 0 ? dx / len : 0, ny = len > 0 ? dy / len : 0;
    const cl = Math.min(len, R);
    this.knob.style.transform = `translate(calc(-50% + ${nx * cl}px), calc(-50% + ${ny * cl}px))`;
    const dead = R * 0.14;
    if (len < dead) { this.state.mx = 0; this.state.my = 0; return; }
    const mag = Math.min(1, (len - dead) / (R * 0.8));
    this.state.mx = nx * mag;
    this.state.my = ny * mag;
  }

  releaseJoy() {
    this.joyId = null;
    this.state.mx = 0; this.state.my = 0;
    this.knob.style.transform = 'translate(-50%, -50%)';
    this.joy.classList.add('idle');
    this.joy.style.left = '';
    this.joy.style.top = '';
  }

  recalc() {
    let held = 0;
    for (const bit of this.btnPointers.values()) held |= bit;
    this.state.held = held;
  }

  reset() {
    this.releaseJoy();
    this.btnPointers.clear();
    this.btns.forEach((b) => b.classList.remove('on'));
    this.state.held = 0;
  }

  setVisible(v) {
    v = !!(v && device.touch);
    if (v === this.visible) return;
    this.visible = v;
    this.root.classList.toggle('on', v);
    if (!v) this.reset();
  }

  // 들고 있는지, 어떤 캐릭터인지에 따라 버튼 글자 바꿈
  setPlayer(charId, color, holding, item, giveable) {
    const gv = holding ? (giveable ? 'give' : 'drop') : 'grab';
    if (gv !== this.labels.give) {
      this.labels.give = gv;
      this.grabLabel.innerHTML = gv === 'give' ? '건네기<small>꾹</small>' : gv === 'drop' ? '놓기' : '잡기';
      this.root.classList.toggle('giveable', gv === 'give');
    }
    const key = item ? item.id + ':' + item.n : '';
    if (key !== this.labels.item) {
      this.labels.item = key;
      this.root.classList.toggle('has-item', !!item);
      if (item) {
        const src = prankIcon(item.id);
        if (this.itemImg.getAttribute('src') !== src) this.itemImg.src = src;
        this.itemN.textContent = item.n;
      }
    }
    if (charId !== this.labels.char) {
      this.labels.char = charId;
      this.honkLabel.textContent = HONK_LABEL[charId] || '소리';
      this.honkBtn.style.setProperty('--c', color || '#fff');
    }
    if (holding !== this.labels.holding) {
      this.labels.holding = holding;
      this.throwLabel.textContent = holding ? '던지기' : '몸날리기';
      this.root.classList.toggle('holding', !!holding);
    }
  }
}
