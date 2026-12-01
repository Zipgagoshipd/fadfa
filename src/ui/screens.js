import { CHARACTERS, CHAR_BY_ID } from '../config.js';
import { DEVICE_LABEL } from '../engine/input.js';
import { formatWon } from '../util/math.js';
import { device, canFullscreen, toggleFullscreen, setTouchMode } from '../engine/device.js';
import { Shop } from './shop.js';

const SHOP_KEY = { kbA: 'R', kbB: "'", pad0: 'RB', pad1: 'RB', pad2: 'RB', pad3: 'RB' };

const STAMP = {
  great: ['great', '정직원\n제안'],
  pass: ['pass', '내일도\n나와'],
  debt: ['fail debt', '월급에서\n깐다'],
  fail: ['fail', '내일부터\n나오지 마'],
};
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

// 키보드/패드로 메뉴 이동
export class MenuNav {
  constructor(app) {
    this.app = app;
    this.items = [];
    this.idx = 0;
    this.active = false;
    this.cool = 0;
    app.input.onKey((code) => {
      if (!this.active || !this.items.length) return;
      if (code === 'ArrowDown' || code === 'KeyS') this.move(1);
      else if (code === 'ArrowUp' || code === 'KeyW') this.move(-1);
      else if (code === 'Enter' || (!this.strict && (code === 'Space' || code === 'KeyJ' || code === 'KeyE'))) this.select();
      else if (code === 'Escape' && this.onBack) this.onBack();
    });
  }
  set(items, onBack, strict = false) {
    this.strict = strict;
    this.items = items.filter(Boolean);
    this.idx = 0;
    this.onBack = onBack;
    this.active = true;
    this.render();
  }
  off() { this.active = false; this.items.forEach((i) => i.classList.remove('focus')); }
  move(d) {
    if (!this.items.length) return;
    this.idx = (this.idx + d + this.items.length) % this.items.length;
    this.render();
    this.app.audio.sfx('hover');
  }
  select() {
    const it = this.items[this.idx];
    if (it && !it.disabled) it.click();
  }
  render() { this.items.forEach((it, i) => it.classList.toggle('focus', i === this.idx)); }
  pollPad(dt) {
    if (!this.active) return;
    this.cool -= dt;
    for (const id of ['pad0', 'pad1', 'pad2', 'pad3']) {
      const s = this.app.input.get(id);
      if (!s) continue;
      if (this.cool <= 0 && Math.abs(s.my) > 0.6) { this.move(s.my > 0 ? 1 : -1); this.cool = 0.22; }
      if (s.pressed & 1 || (!this.strict && s.pressed & 2)) this.select();
      if (s.pressed & 4 && this.onBack) this.onBack();
    }
  }
}

export class Screens {
  constructor(root, app) {
    this.app = app;
    this.root = h('<div class="screens"></div>');
    root.appendChild(this.root);
    this.nav = new MenuNav(app);
    this.cur = null;
  }

  clear() {
    if (this.activeShop) this.activeShop.close();
    this.root.innerHTML = '';
    this.nav.off();
    this.cur = null;
  }

  // ───────── 상점 ─────────
  shop(opts) {
    if (this.lobbyEl) this.lobbyEl.classList.add('shopping');
    const sh = new Shop(this.root, this.app, {
      ...opts,
      onClose: () => {
        this.activeShop = null;
        if (this.lobbyEl) this.lobbyEl.classList.remove('shopping');
        opts.onClose();
      },
    });
    this.activeShop = sh;
    return sh;
  }

  btn(label, cls, onClick) {
    const b = h(`<button class="btn ${cls || ''}"><span>${label}</span></button>`);
    b.addEventListener('click', (e) => { e.preventDefault(); this.app.audio.unlock(); this.app.audio.sfx('click'); onClick(); });
    b.addEventListener('mouseenter', () => { const i = this.nav.items.indexOf(b); if (i >= 0) { this.nav.idx = i; this.nav.render(); } });
    return b;
  }

  // ───────── 타이틀 ─────────
  title({ onHost, onJoin, onSettings }) {
    this.clear();
    const el = h(`<div class="scr title-scr">
      <div class="logo"><span class="l1">최저시급</span><span class="l2">몬스터즈</span><span class="stamp">1~5인</span></div>
      <div class="menu"></div>
    </div>`);
    const menu = el.querySelector('.menu');
    const b1 = this.btn('출근하기', 'big', onHost);
    const b2 = this.btn('친구 가게로 출근', '', onJoin);
    const b3 = this.btn('설정', 'small', onSettings);
    menu.append(b1, b2, b3);
    if (device.touch && canFullscreen()) {
      const fs = this.btn('전체 화면', 'small fsbtn', () => toggleFullscreen());
      el.appendChild(fs);
    }
    this.root.appendChild(el);
    this.nav.set([b1, b2, b3]);
    this.cur = 'title';
  }

  // ───────── 코드 입력 ─────────
  join({ onSubmit, onBack, error }) {
    this.clear();
    const el = h(`<div class="scr join-scr">
      <div class="panel paper">
        <div class="hd">가게 번호</div>
        <input class="code" maxlength="4" spellcheck="false" autocomplete="off" placeholder="ABCD">
        <div class="status">${error || '방장한테 네 글자 받아오세요'}</div>
        <div class="row"></div>
      </div>
    </div>`);
    const input = el.querySelector('.code');
    const status = el.querySelector('.status');
    const row = el.querySelector('.row');
    const go = () => {
      const v = input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (v.length < 4) { status.textContent = '네 글자'; status.className = 'status err'; this.app.audio.sfx('error'); return; }
      status.textContent = '연결 중…'; status.className = 'status';
      onSubmit(v, (msg) => { status.textContent = msg; status.className = 'status err'; this.app.audio.sfx('error'); });
    };
    const ok = this.btn('들어가기', '', go);
    const back = this.btn('뒤로', 'ghost', onBack);
    row.append(back, ok);
    input.addEventListener('input', () => { input.value = input.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') onBack(); });
    this.root.appendChild(el);
    setTimeout(() => input.focus(), 50);
    this.cur = 'join';
    return { setStatus: (t, err) => { status.textContent = t; status.className = 'status' + (err ? ' err' : ''); } };
  }

  // ───────── 대기실 ─────────
  lobby(opts) {
    this.clear();
    const el = h(`<div class="scr lobby-scr">
      <div class="lob-top">
        <div class="tag-title">대기실</div>
        <div class="room"></div>
      </div>
      <div class="sched paper"><div class="hd">근무표</div><div class="list"></div></div>
      <div class="slots"></div>
      <button class="touch-join">참가하기</button>
      <div class="lob-bottom">
        <div class="keys"></div>
        <div class="startwrap"></div>
      </div>
      <button class="corner-btn back">나가기</button>
    </div>`);
    this.root.appendChild(el);
    el.querySelector('.back').addEventListener('click', () => { this.app.audio.sfx('click'); opts.onLeave(); });
    this.lobbyEl = el;
    this.lobbyOpts = opts;
    this.cur = 'lobby';
    this.nav.off();
    // 근무표
    const list = el.querySelector('.sched .list');
    opts.stages.forEach((st, i) => {
      const item = h(`<button class="sched-item" data-id="${st.id}"><span class="d">${i + 1}일차</span><b>${st.title}</b><span class="s">${st.sub}</span></button>`);
      item.addEventListener('click', () => { if (opts.isHost) { this.app.audio.sfx('paper'); opts.onStage(st.id); } });
      list.appendChild(item);
    });
    // 슬롯 카드
    const slots = el.querySelector('.slots');
    for (let i = 0; i < 5; i++) {
      const c = h(`<div class="slot" data-i="${i}">
        <div class="who"></div>
        <div class="pick"><button class="arr l">‹</button><b class="nm"></b><button class="arr r">›</button></div>
        <div class="dev"></div>
        <button class="readybtn">준비</button>
        <div class="wallet"><b class="mn">0</b>원</div>
        <button class="shopbtn">상점<kbd class="k"></kbd></button>
        <div class="stampmark">출근</div>
        <div class="empty">빈자리<small>${device.touch ? '' : '점프나 잡기 버튼'}</small></div>
      </div>`);
      c.querySelector('.readybtn').addEventListener('click', () => { opts.onReady(i); });
      c.querySelector('.arr.l').addEventListener('click', () => opts.onPick(i, -1));
      c.querySelector('.arr.r').addEventListener('click', () => opts.onPick(i, 1));
      c.querySelector('.nm').addEventListener('click', () => opts.onReady(i));
      c.querySelector('.shopbtn').addEventListener('click', () => { this.app.audio.unlock(); opts.onShop && opts.onShop(i); });
      slots.appendChild(c);
    }
    // 키 안내 (터치 기기는 생략)
    el.querySelector('.keys').innerHTML = device.touch ? '' : keyLegend();
    const tj = el.querySelector('.touch-join');
    tj.addEventListener('click', () => { this.app.audio.unlock(); this.app.audio.sfx('click'); opts.onTouchJoin && opts.onTouchJoin(); });
    // 시작 버튼
    const sw = el.querySelector('.startwrap');
    this.startBtn = this.btn(device.touch ? '출근' : '출근 <small>Enter</small>', 'big start', () => opts.onStart());
    sw.appendChild(this.startBtn);
    this.updateLobby(opts.state);
  }

  updateLobby(state) {
    const el = this.lobbyEl;
    if (!el || this.cur !== 'lobby') return;
    const opts = this.lobbyOpts;
    // 방 코드
    const room = el.querySelector('.room');
    if (state.code) {
      room.innerHTML = `<div class="code-box"><span class="lbl">가게 번호</span><b>${state.code}</b><button class="copy">복사</button></div><div class="peers">${state.peers ? `손님 ${state.peers}명 접속` : '친구한테 번호 알려주기'}</div>`;
      room.querySelector('.copy').addEventListener('click', () => {
        const url = location.origin + location.pathname + '?join=' + state.code;
        navigator.clipboard?.writeText(url).then(() => { this.app.audio.sfx('ready'); room.querySelector('.copy').textContent = '복사됨'; }).catch(() => {});
      });
    } else if (opts.isHost) {
      room.innerHTML = '';
      const b = this.btn(state.opening ? '여는 중…' : '온라인으로 열기', 'small online', () => opts.onOnline());
      if (state.opening) b.disabled = true;
      room.appendChild(b);
      if (state.netError) room.appendChild(h(`<div class="peers err">${state.netError}</div>`));
    }
    // 근무표
    el.querySelectorAll('.sched-item').forEach((it) => {
      it.classList.toggle('sel', it.dataset.id === state.stage);
      it.disabled = !opts.isHost;
    });
    // 슬롯
    const cards = el.querySelectorAll('.slot');
    let joined = 0, ready = 0;
    cards.forEach((c, i) => {
      const s = state.slots[i];
      c.classList.toggle('filled', !!s);
      c.classList.toggle('ready', !!(s && s.ready));
      c.classList.toggle('mine', !!(s && s.mine));
      if (s) {
        joined++; if (s.ready) ready++;
        const ch = CHAR_BY_ID[s.charId];
        c.style.setProperty('--c', ch.color);
        c.querySelector('.nm').textContent = ch.name;
        c.querySelector('.dev').textContent = s.away ? '연결 끊김…' : s.remote ? (s.peerName || '온라인') : (DEVICE_LABEL[s.device] || '');
        c.classList.toggle('away', !!s.away);
        c.querySelector('.who').textContent = `${i + 1}P`;
        c.querySelector('.mn').textContent = formatWon(s.money || 0);
        const k = c.querySelector('.shopbtn .k');
        k.textContent = s.mine && !device.touch ? (SHOP_KEY[s.device] || '') : '';
        k.style.display = k.textContent ? '' : 'none';
      }
    });
    el.querySelector('.touch-join').style.display = device.touch && !state.touchJoined && joined < 5 ? '' : 'none';
    cards.forEach((c, i) => { const s = state.slots[i]; const rb = c.querySelector('.readybtn'); rb.textContent = s && s.ready ? '취소' : '준비'; });
    const canStart = opts.isHost && joined > 0 && ready === joined;
    this.startBtn.disabled = !canStart;
    this.startBtn.style.display = opts.isHost ? '' : 'none';
    let wait = el.querySelector('.waithost');
    if (!opts.isHost) {
      if (!wait) { wait = h('<div class="waithost">방장이 출근 누르면 시작</div>'); el.querySelector('.startwrap').appendChild(wait); }
    }
  }

  // ───────── 정산 (영수증) ─────────
  results(res, { isHost, onNext, onRetry, onLobby, stageTitle, dayIndex, roster, last }) {
    this.clear();
    const el = h(`<div class="scr results-scr">
      <div class="receipt">
        <div class="rc-inner">
          <div class="rc-head">몬스터마트 인력사무소</div>
          <div class="rc-sub">${dayIndex + 1}일차 · ${stageTitle}</div>
          <div class="rc-line dash"></div>
          <div class="rc-row small"><span>근무자</span><span>${roster.map((r) => CHAR_BY_ID[r.charId].name).join(', ')}</span></div>
          ${res.quota ? `<div class="rc-row small"><span>목표</span><span>${res.done} / ${res.quota}</span></div>` : ''}
          <div class="rc-line dash"></div>
          <div class="rc-items"></div>
          <div class="rc-line"></div>
          <div class="rc-row total"><span>합계</span><span class="tot">0</span></div>
          <div class="rc-row small"><span>누적</span><span>${formatWon(res.total)}원</span></div>
          ${res.payN > 1 ? `<div class="rc-row small"><span>엔빵 (${res.payN}명)</span><span>1인당 ${formatWon(res.pay || 0)}</span></div>` : ''}
          <div class="rc-wallets"></div>
          <div class="rc-line dash"></div>
          <div class="rc-hd2">특이사항</div>
          <div class="rc-awards"></div>
          <div class="rc-line dash"></div>
          <div class="barcode"></div>
        </div>
        <div class="boss-stamp ${STAMP[res.grade || (res.pass ? (res.great ? 'great' : 'pass') : 'fail')][0]}">${STAMP[res.grade || (res.pass ? (res.great ? 'great' : 'pass') : 'fail')][1]}</div>
      </div>
      <div class="res-btns"></div>
    </div>`);
    this.root.appendChild(el);
    const items = el.querySelector('.rc-items');
    const aw = el.querySelector('.rc-awards');
    const tot = el.querySelector('.tot');
    const audio = this.app.audio;
    let t = 400;
    res.lines.forEach((ln) => {
      setTimeout(() => {
        const row = h(`<div class="rc-row"><span>${ln.label}${ln.qty !== undefined ? ` <i>x${ln.qty}</i>` : ''}</span><span class="${ln.amount < 0 ? 'neg' : ''}">${formatWon(ln.amount)}</span></div>`);
        items.appendChild(row);
        audio.sfx('print');
      }, t);
      t += 380;
    });
    setTimeout(() => { countUp(tot, res.money); audio.sfx('register'); }, t);
    t += 700;
    const wl = el.querySelector('.rc-wallets');
    (res.mine || []).forEach((m) => {
      setTimeout(() => {
        const ch = CHAR_BY_ID[m.charId];
        const d = m.delta ? ` <i class="${m.delta < 0 ? 'neg' : 'pos'}">${m.delta > 0 ? '+' : ''}${formatWon(m.delta)}</i>` : '';
        wl.appendChild(h(`<div class="rc-row wal"><span><b style="color:${ch.color}">${ch.name}</b> 지갑</span><span>${formatWon(m.money)}원${d}</span></div>`));
        audio.sfx(m.delta < 0 ? 'error' : 'coin', { vol: 0.7 });
      }, t);
      t += 260;
    });
    (res.awards || []).forEach((a) => {
      setTimeout(() => {
        const r = roster.find((x) => x.slot === a.slot);
        const ch = r ? CHAR_BY_ID[r.charId] : null;
        aw.appendChild(h(`<div class="aw"><b style="color:${ch ? ch.color : '#000'}">${ch ? ch.name : '?'}</b><span class="t">${a.title}</span><span class="d">${a.desc}</span></div>`));
        audio.sfx('print');
      }, t);
      t += 320;
    });
    setTimeout(() => { el.querySelector('.boss-stamp').classList.add('on'); audio.sfx('stamp'); this.app.fx.shake(0.25); }, t + 200);
    el.querySelector('.barcode').innerHTML = Array.from({ length: 46 }, () => `<i style="width:${1 + ((Math.random() * 3) | 0)}px"></i>`).join('');
    const bw = el.querySelector('.res-btns');
    setTimeout(() => {
      if (isHost) {
        const items2 = [];
        items2.push(this.btn(last ? '월급 받으러 가기' : '다음 날 출근', 'big', onNext));
        items2.push(this.btn('다시 하기', '', onRetry));
        items2.push(this.btn('대기실', 'ghost', onLobby));
        bw.append(...items2);
        this.nav.set(items2, null, true);
      } else bw.appendChild(h('<div class="waithost">방장이 고르는 중</div>'));
    }, t + 500);
    this.cur = 'results';
  }

  // ───────── 최종 급여명세서 ─────────
  payslip(info, { isHost, onLobby, roster }) {
    this.clear();
    const el = h(`<div class="scr payslip-scr">
      <div class="slip paper">
        <div class="hd">급여명세서</div>
        <div class="who">${roster.map((r) => CHAR_BY_ID[r.charId].name).join(' · ')}${(info.n || 1) > 1 ? ' · 1인당' : ''}</div>
        <div class="tbl"></div>
        <div class="cuts"><div class="cut-hd">공제</div><div class="void-stamp"></div></div>
        <div class="sum"><span>실수령액</span><b>0원</b></div>
        <div class="note"></div>
      </div>
      <div class="res-btns"></div>
    </div>`);
    this.root.appendChild(el);
    const tbl = el.querySelector('.tbl');
    for (const r of info.rows) tbl.appendChild(h(`<div class="r"><span>${r.label}</span><span class="${r.amount < 0 ? 'neg' : ''}">${formatWon(r.amount)}</span></div>`));
    const cuts = el.querySelector('.cuts');
    for (const r of info.cuts || []) cuts.insertBefore(h(`<div class="r cut"><span>${r.label}</span><span>${formatWon(r.amount)}</span></div>`), cuts.querySelector('.void-stamp'));
    const stamp = el.querySelector('.void-stamp');
    stamp.innerHTML = (info.voidText || '무효').replace('\n', '<br>');
    if (!info.cuts || !info.cuts.length) cuts.style.display = 'none';
    // 공제가 찍혔다가 → 무효 도장 → 실수령액
    setTimeout(() => { cuts.classList.add('struck'); stamp.classList.add('on'); this.app.audio.sfx('stamp'); this.app.fx.shake(0.2); }, 900);
    setTimeout(() => { countUp(el.querySelector('.sum b'), info.net, '원'); this.app.audio.sfx('register'); }, 1700);
    setTimeout(() => { el.querySelector('.note').textContent = info.note; el.querySelector('.note').classList.add('on'); this.app.audio.sfx('coin'); }, 3000);
    const bw = el.querySelector('.res-btns');
    if (isHost) { const b = this.btn('대기실로', 'big', onLobby); bw.appendChild(b); setTimeout(() => this.nav.set([b], null, true), 3200); } else bw.appendChild(h('<div class="waithost">방장이 고르는 중</div>'));
    this.cur = 'payslip';
  }

  // ───────── 일시정지 / 설정 ─────────
  pause({ onResume, onSettings, onLobby, onQuit, isHost, online }) {
    const el = h(`<div class="modal pause"><div class="panel paper"><div class="hd">${online ? '메뉴' : '잠깐 쉬는 중'}</div><div class="col"></div></div></div>`);
    const col = el.querySelector('.col');
    const items = [this.btn('계속', 'big', onResume), this.btn('설정', '', onSettings)];
    if (isHost) items.push(this.btn('대기실로', '', onLobby));
    items.push(this.btn('타이틀로', 'ghost', onQuit));
    col.append(...items);
    this.root.appendChild(el);
    this.nav.set(items, onResume);
    return el;
  }

  settings({ onClose }) {
    const a = this.app.audio, r = this.app.renderer;
    const el = h(`<div class="modal settings"><div class="panel paper">
      <div class="hd">설정</div>
      <label>전체 소리 <input type="range" min="0" max="1" step="0.05" data-k="master"></label>
      <label>음악 <input type="range" min="0" max="1" step="0.05" data-k="music"></label>
      <label>효과음 <input type="range" min="0" max="1" step="0.05" data-k="sfx"></label>
      <div class="qrow"><span>그래픽</span><div class="seg"><button data-q="auto">자동</button><button data-q="low">낮음</button><button data-q="medium">중간</button><button data-q="high">높음</button></div></div>
      <div class="qrow"><span>전체 화면</span><div class="seg"><button class="fs">켜기/끄기</button></div></div>
      <div class="qrow"><span>터치 조작</span><div class="seg"><button data-t="auto">자동</button><button data-t="on">켜기</button><button data-t="off">끄기</button></div></div>
      <div class="keys">${device.touch ? '' : keyLegend()}</div>
      <div class="credits">
        <b>음악</b> Kevin MacLeod (incompetech.com) · Monkeys Spinning Monkeys, Local Forecast - Elevator, Run Amok, Fluffing a Duck, Hillbilly Swing, Hall of the Mountain King · CC BY 4.0<br>
        <b>효과음</b> Freesound.org 사용자들 (CC0), Kenney.nl (CC0) · 자세한 목록은 CREDITS.md
      </div>
      <div class="row"></div>
    </div></div>`);
    el.querySelectorAll('input[type=range]').forEach((inp) => {
      inp.value = a.vol[inp.dataset.k];
      inp.addEventListener('input', () => a.setVolume(inp.dataset.k, +inp.value));
      inp.addEventListener('change', () => a.sfx('click'));
    });
    const segs = el.querySelectorAll('[data-q]');
    const markQ = () => segs.forEach((b) => b.classList.toggle('on', r.auto ? b.dataset.q === 'auto' : b.dataset.q === r.quality));
    markQ();
    segs.forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.q === 'auto') { r.setAuto(true); r.setQuality(device.touch ? 'low' : 'medium', false); }
      else r.setQuality(b.dataset.q);
      markQ(); a.sfx('click');
    }));
    el.querySelector('.fs').addEventListener('click', () => toggleFullscreen());
    const tsegs = el.querySelectorAll('[data-t]');
    const markT = () => tsegs.forEach((b) => b.classList.toggle('on', b.dataset.t === device.mode));
    markT();
    tsegs.forEach((b) => b.addEventListener('click', () => { setTouchMode(b.dataset.t); markT(); a.sfx('click'); el.querySelector('.keys').innerHTML = device.touch ? '' : keyLegend(); }));
    const close = this.btn('닫기', '', () => { el.remove(); onClose && onClose(); });
    el.querySelector('.row').appendChild(close);
    this.root.appendChild(el);
    this.nav.set([close], () => { el.remove(); onClose && onClose(); });
    return el;
  }

  toast(text, cls = '') {
    const t = h(`<div class="toast ${cls}">${text}</div>`);
    this.root.parentElement.appendChild(t);
    setTimeout(() => t.classList.add('on'), 10);
    setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 400); }, 2600);
  }
}

function countUp(el, target, suffix = '') {
  const t0 = performance.now(), dur = 900;
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur);
    const v = Math.round(target * (1 - Math.pow(1 - k, 3)));
    el.textContent = formatWon(v) + suffix;
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function keyLegend() {
  const k = (s) => `<kbd>${s}</kbd>`;
  return `<div class="legend">
    <div class="lg"><b>키보드 왼쪽</b>${k('W')}${k('A')}${k('S')}${k('D')} 이동 · ${k('Space')} 점프 · ${k('E')}/${k('J')} 잡기 · ${k('Shift')}/${k('K')} 던지기·몸날리기 · ${k('Q')}/${k('L')} 소리 · ${k('R')}/${k('I')} 장난감</div>
    <div class="lg"><b>키보드 오른쪽</b>${k('←↑↓→')} 이동 · ${k('/')} 점프 · ${k('.')} 잡기 · ${k(',')} 던지기 · ${k(';')} 소리 · ${k("'")} 장난감</div>
    <div class="lg"><b>패드</b>스틱 이동 · ${k('A')} 점프 · ${k('X')} 잡기 · ${k('B')} 던지기 · ${k('Y')} 소리 · ${k('RB')} 장난감</div>
  </div>`;
}
