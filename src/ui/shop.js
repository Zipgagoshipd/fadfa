import { CHAR_BY_ID } from '../config.js';
import { SLOTS, COSMETICS, PRANKS, MAX_OWN } from '../game/catalog.js';
import { wallet, buyCosmetic, setEquip, buyPrank, setCarry } from '../game/save.js';
import { cosmeticIcon } from '../game/cosmetics.js';
import { prankIcon } from '../game/items.js';
import { formatWon } from '../util/math.js';
import { device } from '../engine/device.js';

const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

const KEYS = {
  kbA: { ok: 'Space', alt: 'Q', back: 'Shift' },
  kbB: { ok: '/', alt: ';', back: ',' },
  pad: { ok: 'A', alt: 'Y', back: 'B' },
};

// 대기실 상점. 한 번에 한 명 (그 사람 장치로 조작, 마우스·터치도 됨)
export class Shop {
  constructor(root, app, opts) {
    this.app = app;
    this.opts = opts;
    this.slot = opts.slot;
    this.charId = opts.charId;
    this.tab = 'cos';
    this.sub = 'head';
    this.focus = { row: 2, col: 0 };
    this.closed = false;
    const ch = CHAR_BY_ID[this.charId];
    const dv = opts.device && opts.device.startsWith('pad') ? 'pad' : opts.device;
    const k = KEYS[dv];
    this.el = h(`<div class="modal shop-modal">
      <div class="shop-panel paper" style="--c:${ch.color}">
        <div class="shop-hd">
          <div class="ttl">몬스터마트 <b>잡화</b></div>
          <div class="wal"><span class="who">${ch.name}</span><b class="won">0</b><span class="u">원</span></div>
        </div>
        <div class="shop-tabs row-tabs"><button data-tab="cos">꾸미기</button><button data-tab="prank">장난감</button></div>
        <div class="shop-subs row-subs">${SLOTS.map((s) => `<button data-sub="${s.id}">${s.name}</button>`).join('')}</div>
        <div class="shop-grid"></div>
        <div class="shop-foot">
          ${k && !device.touch ? `<div class="keys"><kbd>${k.ok}</kbd> 사기·입기 <kbd>${k.alt}</kbd> 챙기기 <kbd>${k.back}</kbd> 닫기</div>` : '<div class="keys"></div>'}
          <button class="btn small shop-close"><span>닫기</span></button>
        </div>
      </div>
    </div>`);
    root.appendChild(this.el);
    this.grid = this.el.querySelector('.shop-grid');
    this.wonEl = this.el.querySelector('.won');
    this.el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { this.app.audio.sfx('click'); this.setTab(b.dataset.tab); }));
    this.el.querySelectorAll('[data-sub]').forEach((b) => b.addEventListener('click', () => { this.app.audio.sfx('click'); this.setSub(b.dataset.sub); }));
    this.el.querySelector('.shop-close').addEventListener('click', () => this.close());
    this.el.addEventListener('pointerdown', (e) => { if (e.target === this.el) this.close(); });
    this.onKey = (e) => { if (e.code === 'Escape') { e.preventDefault(); this.close(); } };
    window.addEventListener('keydown', this.onKey);
    this.money = wallet(this.charId).money;
    this.wonEl.textContent = formatWon(this.money);
    this.render();
  }

  w() { return wallet(this.charId); }

  setTab(t) {
    if (this.tab === t) return;
    this.tab = t;
    this.focus = { row: 2, col: 0 };
    this.render();
  }

  setSub(s) {
    if (this.sub === s) return;
    this.sub = s;
    this.focus = { row: 2, col: 0 };
    this.render();
  }

  list() {
    return this.tab === 'cos' ? COSMETICS.filter((c) => c.slot === this.sub) : PRANKS;
  }

  render() {
    const w = this.w();
    this.el.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === this.tab));
    this.el.querySelector('.shop-subs').style.display = this.tab === 'cos' ? '' : 'none';
    this.el.querySelectorAll('[data-sub]').forEach((b) => {
      b.classList.toggle('on', b.dataset.sub === this.sub);
      b.classList.toggle('worn', !!w.equip[b.dataset.sub]);
    });
    this.grid.className = 'shop-grid ' + this.tab;
    this.grid.innerHTML = '';
    this.cards = [];
    const items = this.list();
    items.forEach((it, i) => {
      const c = this.tab === 'cos' ? this.cosCard(it, w) : this.prankCard(it, w);
      c.dataset.i = i;
      c.addEventListener('click', (e) => {
        if (e.target.closest('.carry')) return;
        this.focusCard(i, false);
        this.confirm();
      });
      c.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') this.focusCard(i, false); });
      this.grid.appendChild(c);
      this.cards.push(c);
    });
    // 아이콘은 조금씩 나눠서 그림 (처음 열 때 멈칫 안 하게)
    const todo = [...this.cards];
    const step = () => {
      if (this.closed) return;
      for (let n = 0; n < 3 && todo.length; n++) {
        const c = todo.shift();
        const img = c.querySelector('img');
        if (img && !img.src) img.src = this.tab === 'cos' ? cosmeticIcon(c.dataset.id) : prankIcon(c.dataset.id);
      }
      if (todo.length) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    this.paintFocus();
    this.preview();
  }

  cosCard(it, w) {
    const owned = w.owned.includes(it.id);
    const worn = w.equip[it.slot] === it.id;
    const poor = !owned && w.money < it.price;
    const c = h(`<button class="card${owned ? ' owned' : ''}${worn ? ' worn' : ''}${poor ? ' poor' : ''}" data-id="${it.id}">
      <img alt=""><span class="nm">${it.name}</span>
      <span class="pr">${worn ? '입는 중' : owned ? '보유' : formatWon(it.price) + '원'}</span>
    </button>`);
    return c;
  }

  prankCard(it, w) {
    const n = w.items[it.id] || 0;
    const carry = w.carry === it.id;
    const poor = w.money < it.price;
    const c = h(`<button class="card prank${carry ? ' carry-on' : ''}${poor ? ' poor' : ''}" data-id="${it.id}">
      <img alt=""><span class="nm">${it.name}</span><span class="ds">${it.desc}</span>
      <span class="pr">${formatWon(it.price)}원</span>
      <span class="cnt">${n ? `${n}개` : ''}</span>
      <span class="carry">${carry ? '챙김' : n ? '챙기기' : ''}</span>
    </button>`);
    c.querySelector('.carry').addEventListener('click', (e) => { e.stopPropagation(); this.focusCard(+c.dataset.i, false); this.alt(); });
    return c;
  }

  // 줄: 0 = 탭, 1 = 부위(꾸미기만), 2~ = 카드 줄
  cols() {
    const cs = getComputedStyle(this.grid).gridTemplateColumns.split(' ').filter(Boolean).length;
    return Math.max(1, cs || 4);
  }

  focusCard(i, sound = true) {
    const n = this.cols();
    this.focus = { row: 2 + Math.floor(i / n), col: i % n };
    this.paintFocus();
    this.preview();
    if (sound) this.app.audio.sfx('hover');
  }

  current() {
    if (this.focus.row < 2) return null;
    const i = (this.focus.row - 2) * this.cols() + this.focus.col;
    return this.list()[i] ? { it: this.list()[i], i } : null;
  }

  paintFocus() {
    this.el.querySelectorAll('.kfocus').forEach((e) => e.classList.remove('kfocus'));
    const f = this.focus;
    if (f.row === 0) this.el.querySelectorAll('[data-tab]')[f.col]?.classList.add('kfocus');
    else if (f.row === 1) this.el.querySelectorAll('[data-sub]')[f.col]?.classList.add('kfocus');
    else {
      const cur = this.current();
      if (cur) {
        const c = this.cards[cur.i];
        c.classList.add('kfocus');
        c.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  move(dx, dy) {
    const f = this.focus;
    const n = this.cols();
    const count = this.list().length;
    const lastRow = 2 + Math.floor((count - 1) / n);
    if (dy) {
      let r = f.row + dy;
      if (r === 1 && this.tab !== 'cos') r += dy;
      r = Math.max(0, Math.min(lastRow, r));
      f.row = r;
      if (r === 0) f.col = this.tab === 'cos' ? 0 : 1;
      else if (r === 1) f.col = SLOTS.findIndex((s) => s.id === this.sub);
      else f.col = Math.min(f.col, Math.min(n, count - (r - 2) * n) - 1);
    } else if (dx) {
      if (f.row === 0) { f.col = Math.max(0, Math.min(1, f.col + dx)); this.setTab(f.col ? 'prank' : 'cos'); this.focus = { row: 0, col: f.col }; }
      else if (f.row === 1) { f.col = Math.max(0, Math.min(SLOTS.length - 1, f.col + dx)); this.setSub(SLOTS[f.col].id); this.focus = { row: 1, col: f.col }; }
      else {
        const rowLen = Math.min(n, count - (f.row - 2) * n);
        f.col = Math.max(0, Math.min(rowLen - 1, f.col + dx));
      }
    }
    this.app.audio.sfx('hover');
    this.paintFocus();
    this.preview();
  }

  // 고른 꾸미기를 미리 입혀 봄
  preview() {
    const w = this.w();
    const cos = { ...w.equip };
    let turn = 0.35;
    if (this.tab === 'cos') {
      const cur = this.current();
      const it = cur ? cur.it : null;
      if (it) cos[it.slot] = it.id;
      const sub = it ? it.slot : this.sub;
      if (sub === 'back') turn = Math.PI * 0.85;
      else if (sub === 'hand') turn = -0.6;
    }
    this.opts.onPreview(cos, turn);
  }

  confirm() {
    if (this.focus.row < 2) { this.move(0, 1); return; }
    const cur = this.current();
    if (!cur) return;
    const it = cur.it;
    const a = this.app.audio;
    if (this.tab === 'cos') {
      const w = this.w();
      if (!w.owned.includes(it.id)) {
        const r = buyCosmetic(this.charId, it.id);
        if (r === 'poor') { this.nope(cur.i); return; }
        a.sfx('buy');
        this.bump(-it.price);
      } else if (w.equip[it.slot] === it.id) { setEquip(this.charId, it.slot, null); a.sfx('equip'); }
      else { setEquip(this.charId, it.slot, it.id); a.sfx('equip'); }
    } else {
      const r = buyPrank(this.charId, it.id);
      if (r === 'poor') { this.nope(cur.i); return; }
      if (r === 'full') { this.nope(cur.i, `${MAX_OWN}개까지`); return; }
      a.sfx('buy');
      this.bump(-it.price);
    }
    const keep = { ...this.focus };
    this.render();
    this.focus = keep;
    this.paintFocus();
    this.preview();
    this.cards[cur.i]?.classList.add('pop');
    this.opts.onChange();
  }

  // 장난감: 이번 판에 챙겨 갈 것 고르기
  alt() {
    if (this.tab !== 'prank') return;
    const cur = this.current();
    if (!cur) return;
    const w = this.w();
    if (!w.items[cur.it.id]) { this.nope(cur.i, '없음'); return; }
    setCarry(this.charId, w.carry === cur.it.id ? null : cur.it.id);
    this.app.audio.sfx('equip');
    const keep = { ...this.focus };
    this.render();
    this.focus = keep;
    this.paintFocus();
    this.opts.onChange();
  }

  nope(i, txt = '돈 부족') {
    this.app.audio.sfx('error');
    const c = this.cards[i];
    if (c) {
      c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake');
      const pr = c.querySelector('.pr');
      if (pr) { const old = pr.textContent; pr.textContent = txt; setTimeout(() => { if (pr.isConnected) pr.textContent = old; }, 900); }
    }
    const wl = this.el.querySelector('.wal');
    wl.classList.remove('shake'); void wl.offsetWidth; wl.classList.add('shake');
  }

  // 지갑 숫자 굴리기
  bump() {
    const target = this.w().money;
    const from = this.money;
    this.money = target;
    const t0 = performance.now();
    const el = this.wonEl;
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 450);
      el.textContent = formatWon(Math.round(from + (target - from) * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && !this.closed) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    const wl = this.el.querySelector('.wal');
    wl.classList.remove('spend'); void wl.offsetWidth; wl.classList.add('spend');
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    window.removeEventListener('keydown', this.onKey);
    this.el.classList.add('out');
    setTimeout(() => this.el.remove(), 180);
    this.app.audio.sfx('click');
    this.opts.onClose();
  }
}
