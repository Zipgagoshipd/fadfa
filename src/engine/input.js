// 키보드 2배치 + 게임패드 최대 4개. 각 장치는 로컬 플레이어 하나에 배정된다.
const KB = {
  kbA: {
    up: ['KeyW'], down: ['KeyS'], left: ['KeyA'], right: ['KeyD'],
    jump: ['Space'], grab: ['KeyE', 'KeyJ'], throw: ['ShiftLeft', 'KeyK'], honk: ['KeyQ', 'KeyL'], item: ['KeyR', 'KeyI'],
  },
  kbB: {
    up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'],
    jump: ['Slash', 'Numpad0', 'ShiftRight'], grab: ['Period', 'Numpad1'], throw: ['Comma', 'Numpad2'], honk: ['Semicolon', 'Numpad3'], item: ['Quote', 'Numpad4'],
  },
};
const ARROWS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const GAME_KEYS = new Set(Object.values(KB).flatMap((m) => Object.values(m).flat()));
const BTN = ['jump', 'grab', 'throw', 'honk', 'item'];
export const BIT = { jump: 1, grab: 2, throw: 4, honk: 8, item: 16 };
export const NBTN = BTN.length;

export class InputManager {
  constructor() {
    this.down = new Set();
    this.tapped = new Set(); // 다음 poll 전에 눌렀다 뗀 키도 한 번은 누른 걸로 (프레임 낮을 때 입력 씹힘 방지)
    this.devState = {};
    this.kbBActive = false;
    this.enabled = true;
    this.listeners = [];
    window.addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.down.add(e.code);
      this.tapped.add(e.code);
      for (const l of this.listeners) l(e.code, e);
    });
    window.addEventListener('keyup', (e) => { this.down.delete(e.code); });
    window.addEventListener('blur', () => { this.down.clear(); this.tapped.clear(); });
    for (const id of ['kbA', 'kbB', 'pad0', 'pad1', 'pad2', 'pad3', 'touch']) {
      this.devState[id] = { mx: 0, my: 0, held: 0, prevHeld: 0, pressed: 0, counters: [0, 0, 0, 0, 0], any: false };
    }
  }

  onKey(fn) { this.listeners.push(fn); return () => { this.listeners = this.listeners.filter((l) => l !== fn); }; }

  poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const id of Object.keys(this.devState)) {
      const s = this.devState[id];
      let mx = 0, my = 0, held = 0;
      if (id === 'touch') {
        const t = this.touch && this.touch.visible ? this.touch.state : null;
        if (t) { mx = t.mx; my = t.my; held = t.held | (t.tapped || 0); t.tapped = 0; }
      } else if (id === 'kbA' || id === 'kbB') {
        const m = KB[id];
        const k = (list) => list.some((c) => this.down.has(c) || this.tapped.has(c));
        let up = k(m.up), dn = k(m.down), lf = k(m.left), rt = k(m.right);
        if (id === 'kbA' && !this.kbBActive) {
          up = up || this.down.has(ARROWS.up); dn = dn || this.down.has(ARROWS.down);
          lf = lf || this.down.has(ARROWS.left); rt = rt || this.down.has(ARROWS.right);
        }
        mx = (rt ? 1 : 0) - (lf ? 1 : 0);
        my = (dn ? 1 : 0) - (up ? 1 : 0);
        BTN.forEach((b) => { if (k(m[b])) held |= BIT[b]; });
      } else {
        const gp = pads[+id.slice(3)];
        if (gp && gp.connected) {
          let ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
          const mag = Math.hypot(ax, ay);
          if (mag < 0.22) { ax = 0; ay = 0; } else { const k = Math.min(1, (mag - 0.22) / 0.7) / mag; ax *= k; ay *= k; }
          const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
          if (b(12)) ay = -1; if (b(13)) ay = 1; if (b(14)) ax = -1; if (b(15)) ax = 1;
          mx = ax; my = ay;
          if (b(0)) held |= BIT.jump;
          if (b(2) || b(6)) held |= BIT.grab;
          if (b(1) || b(7)) held |= BIT.throw;
          if (b(3)) held |= BIT.honk;
          if (b(4) || b(5)) held |= BIT.item;
          s.start = b(9);
        }
      }
      const len = Math.hypot(mx, my);
      if (len > 1) { mx /= len; my /= len; }
      s.mx = mx; s.my = my;
      s.prevHeld = s.held;
      s.held = held;
      s.pressed = held & ~s.prevHeld;
      BTN.forEach((bn, i) => { if (s.pressed & BIT[bn]) s.counters[i] = (s.counters[i] + 1) & 255; });
      s.any = held !== 0 || len > 0.5;
    }
    this.tapped.clear();
  }

  get(id) { return this.devState[id]; }

  // 아직 배정 안 된 장치 중 버튼 누른 것
  detectJoin(assigned) {
    for (const id of Object.keys(this.devState)) {
      if (assigned.has(id) || id === 'touch') continue;
      const s = this.devState[id];
      if (s.pressed & (BIT.jump | BIT.grab)) return id;
    }
    return null;
  }

  padConnected(i) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    return !!(pads[i] && pads[i].connected);
  }
}

function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
}

export const DEVICE_LABEL = { kbA: '키보드 왼쪽', kbB: '키보드 오른쪽', pad0: '패드 1', pad1: '패드 2', pad2: '패드 3', pad3: '패드 4', touch: '터치' };
