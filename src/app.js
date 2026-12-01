import { Session } from './game/session.js';
import { FrontScene } from './ui/frontScene.js';
import { Screens } from './ui/screens.js';
import { NetHost, NetClient, normCode } from './net/net.js';
import { CHARACTERS, MAX_PLAYERS, STAGE_ORDER } from './config.js';
import { STAGES } from './game/stages/index.js';
import { BIT } from './engine/input.js';
import { Bot } from './dev/bot.js';
import { device } from './engine/device.js';
import { CHAR_BY_ID } from './config.js';
import { gear, sameGear, addMoney, useItem, wallet } from './game/save.js';
import { COS_BY_ID, PRANK_BY_ID, SLOTS, MAX_CARRY } from './game/catalog.js';

// 앱 상태: title → lobby → game(results) → ...
export class App {
  constructor(app) {
    this.a = app;
    this.front = new FrontScene(app);
    this.screens = new Screens(document.getElementById('app'), app);
    this.state = 'boot';
    this.role = 'host';
    this.host = null;
    this.client = null;
    this.lobby = { slots: [null, null, null, null, null], stage: STAGE_ORDER[0], code: null, peers: 0 };
    this.session = null;
    this.myId = 'host';
    this.devCool = {};
    this.inputT = 0;
    this.paused = false;
    this.stageIdx = 0;
    app.input.onKey((code) => this.onKey(code));
    if (app.touch) app.touch.onPause = () => { if (this.state === 'game' && !this.pauseEl) this.openPause(); };
  }

  // ───────── 화면 전환 ─────────
  toTitle() {
    this.leaveNet();
    this.stopSession();
    this.state = 'title';
    this.a.hud.show(false);
    this.front.show();
    this.front.setMode('title');
    this.a.audio.music('title');
    this.screens.title({
      onHost: () => this.toLobbyAsHost(),
      onJoin: () => this.toJoin(),
      onSettings: () => this.screens.settings({ onClose: () => this.toTitle() }),
    });
  }

  toJoin(err) {
    this.state = 'join';
    const ui = this.screens.join({
      error: err,
      onBack: () => this.toTitle(),
      onSubmit: (code, fail) => this.joinRoom(code, fail),
    });
    this.joinUi = ui;
  }

  toLobbyAsHost() {
    this.role = 'host';
    this.myId = 'host';
    this.lobby = { slots: [null, null, null, null, null], stage: this.lobby.stage || STAGE_ORDER[0], code: this.host ? this.host.code : null, peers: this.host ? this.host.count : 0 };
    this.enterLobby();
  }

  enterLobby() {
    this.stopSession();
    this.state = 'lobby';
    this.a.hud.show(false);
    this.front.show();
    this.front.setMode('lobby');
    this.a.audio.music('lobby');
    this.screens.lobby({
      isHost: this.role === 'host',
      stages: STAGE_ORDER.map((id) => STAGES[id]).filter(Boolean),
      state: this.lobbyView(),
      onStage: (id) => { this.lobby.stage = id; this.pushLobby(); },
      onPick: (i, d) => this.slotAction(i, 'pick', d),
      onReady: (i) => this.slotAction(i, 'ready'),
      onStart: () => this.hostStart(),
      onOnline: () => this.openOnline(),
      onLeave: () => this.toTitle(),
      onTouchJoin: () => this.touchJoin(),
      onShop: (i) => this.openShop(i),
    });
    this.refreshMyGear();
    this.syncFront();
  }

  // ───────── 지갑 / 장비 ─────────
  // 내 기기 슬롯의 장비 정보를 대기실에 올림
  refreshMyGear() {
    this.lobby.slots.forEach((s, i) => {
      if (!s || s.owner !== this.myId) return;
      const g = gear(s.charId);
      if (sameGear(g, s)) return;
      if (this.role === 'host') { Object.assign(s, g); this.gearDirty = true; }
      else if (this.client) {
        const key = s.charId + JSON.stringify(g);
        if (this.sentGear?.[i] === key && performance.now() - (this.sentGearT?.[i] || 0) < 1500) return;
        this.sentGear = this.sentGear || {}; this.sentGearT = this.sentGearT || {};
        this.sentGear[i] = key; this.sentGearT[i] = performance.now();
        this.client.send({ t: 'slot', i, op: 'gear', arg: g });
      }
    });
    if (this.gearDirty) { this.gearDirty = false; if (this.state === 'lobby') this.pushLobby(); }
  }

  isMine(i) {
    const s = this.lobby.slots[i];
    return !!(s && s.owner === this.myId);
  }

  openShop(i) {
    if (this.state !== 'lobby' || !this.isMine(i)) return;
    const s = this.lobby.slots[i];
    if (this.shop) {
      if (this.shop.slot !== i) this.screens.toast('줄 서세요');
      return;
    }
    if (s.ready) this.slotAction(i, 'ready');
    this.a.audio.sfx('doorbell', { vol: 0.6 });
    this.front.focus(i);
    this.shop = this.screens.shop({
      slot: i, charId: s.charId, device: s.device,
      onPreview: (cos, turn) => { this.front.setSlot(i, s.charId, false, cos); this.front.setTurn(i, turn); },
      onChange: () => this.refreshMyGear(),
      onClose: () => {
        this.shop = null;
        this.front.unfocus();
        this.front.setTurn(i, 0);
        this.refreshMyGear();
        this.syncFront();
      },
    });
  }

  onItemUsed(ev) {
    const s = this.lobby.slots[ev.slot];
    if (!s) return;
    if (this.role === 'host' && s.kit && s.kit.kind === ev.kind) {
      s.kit.n = Math.max(0, s.kit.n - 1);
      if (s.kit.n <= 0) s.kit = null;
    }
    if (s.owner === this.myId) useItem(s.charId, ev.kind);
  }

  // 휴대폰/태블릿: 이 기기 한 대 = 한 명
  touchJoin() {
    if (this.lobby.slots.some((s) => s && s.owner === this.myId && s.device === 'touch')) return;
    this.a.audio.unlock();
    if (this.role === 'host') this.hostJoin('host', 'touch');
    else if (this.client) this.client.send({ t: 'join', device: 'touch' });
  }

  lobbyView() {
    const L = this.lobby;
    return {
      touchJoined: L.slots.some((s) => s && s.owner === this.myId && s.device === 'touch'),
      code: L.code, peers: L.peers, stage: L.stage, opening: this.opening, netError: this.netError,
      slots: L.slots.map((s) => s && { ...s, mine: s.owner === this.myId, remote: s.owner !== this.myId && s.owner !== 'host' ? true : (this.role === 'client' && s.owner === 'host') }),
    };
  }

  syncFront() {
    this.lobby.slots.forEach((s, i) => {
      if (this.shop && this.shop.slot === i) return;
      this.front.setSlot(i, s ? s.charId : null, s ? s.ready : false, s ? (s.cos || {}) : null);
    });
  }

  pushLobby() {
    if (this.role === 'host' && this.host) this.host.broadcast({ t: 'lobby', l: this.lobby });
    this.screens.updateLobby(this.lobbyView());
    this.syncFront();
  }

  // ───────── 슬롯 (방장이 관리) ─────────
  freeChar(exceptSlot, start = 0, dir = 1) {
    const taken = new Set(this.lobby.slots.filter((s, i) => s && i !== exceptSlot).map((s) => s.charId));
    for (let k = 0; k < CHARACTERS.length; k++) {
      const idx = (((start + dir * k) % CHARACTERS.length) + CHARACTERS.length) % CHARACTERS.length;
      if (!taken.has(CHARACTERS[idx].id)) return CHARACTERS[idx].id;
    }
    return null;
  }

  hostJoin(owner, device, peerName) {
    const L = this.lobby;
    if (L.slots.some((s) => s && s.owner === owner && s.device === device)) return;
    const i = L.slots.findIndex((s) => !s);
    if (i < 0) { if (owner === 'host') this.screens.toast('다섯 명 꽉 참'); return; }
    const charId = this.freeChar(i, i, 1);
    L.slots[i] = { owner, device, charId, ready: false, peerName: peerName || '', cos: {}, kit: null, money: 0 };
    if (owner === 'host') Object.assign(L.slots[i], gear(charId));
    this.a.audio.sfx('join');
    this.front.honk(i);
    this.pushLobby();
  }

  hostSlotOp(owner, i, op, arg) {
    const L = this.lobby;
    const s = L.slots[i];
    if (!s || s.owner !== owner) return;
    if (op === 'pick' && !s.ready) {
      if (this.shop && this.shop.slot === i) return;
      const cur = CHARACTERS.findIndex((c) => c.id === s.charId);
      s.charId = this.freeChar(i, cur + arg, arg) || s.charId;
      if (owner === 'host') Object.assign(s, gear(s.charId));
      else { s.cos = {}; s.kit = null; s.money = 0; }
      this.a.audio.sfx('click');
    } else if (op === 'gear') {
      const g = arg || {};
      const cos = {};
      for (const sl of SLOTS) { const id = g.cos && g.cos[sl.id]; if (id && COS_BY_ID[id] && COS_BY_ID[id].slot === sl.id) cos[sl.id] = id; }
      s.cos = cos;
      s.kit = g.kit && PRANK_BY_ID[g.kit.kind] && g.kit.n > 0 ? { kind: g.kit.kind, n: Math.min(MAX_CARRY, g.kit.n | 0) } : null;
      s.money = Math.max(0, g.money | 0);
    } else if (op === 'ready') {
      s.ready = !s.ready;
      this.a.audio.sfx(s.ready ? 'stamp' : 'click');
      if (s.ready) this.front.honk(i);
    } else if (op === 'leave') {
      if (s.ready) s.ready = false; else { L.slots[i] = null; this.a.audio.sfx('leave'); }
    } else if (op === 'honk') {
      this.front.honk(i);
      if (this.host) this.host.broadcast({ t: 'honk', i });
    }
    this.pushLobby();
  }

  slotAction(i, op, arg) {
    if (this.role === 'host') this.hostSlotOp(this.lobby.slots[i]?.owner === 'host' ? 'host' : '__none', i, op, arg);
    else this.client && this.client.send({ t: 'slot', i, op, arg });
  }

  // 대기실에서 로컬 장치 처리
  lobbyInput(dt) {
    const input = this.a.input;
    const L = this.lobby;
    const mine = new Map();
    L.slots.forEach((s, i) => { if (s && s.owner === this.myId) mine.set(s.device, i); });
    input.kbBActive = mine.has('kbB');
    const dev = input.detectJoin(new Set(mine.keys()));
    if (dev) {
      if (this.role === 'host') this.hostJoin('host', dev);
      else this.client.send({ t: 'join', device: dev });
      return;
    }
    for (const [device, i] of mine) {
      const s = input.get(device);
      this.devCool[device] = Math.max(0, (this.devCool[device] || 0) - dt);
      const send = (op, arg) => {
        if (this.role === 'host') this.hostSlotOp('host', i, op, arg);
        else this.client.send({ t: 'slot', i, op, arg });
      };
      if (this.shop && this.shop.slot === i) {
        // 상점 조작
        if (Math.abs(s.mx) > 0.6 && this.devCool[device] <= 0) { this.shop.move(s.mx > 0 ? 1 : -1, 0); this.devCool[device] = 0.2; }
        if (Math.abs(s.my) > 0.6 && this.devCool[device] <= 0) { this.shop.move(0, s.my > 0 ? 1 : -1); this.devCool[device] = 0.2; }
        if (Math.abs(s.mx) < 0.3 && Math.abs(s.my) < 0.3) this.devCool[device] = 0;
        if (s.pressed & (BIT.grab | BIT.jump)) this.shop.confirm();
        if (s.pressed & BIT.honk) this.shop.alt();
        if (s.pressed & (BIT.throw | BIT.item)) this.shop.close();
        continue;
      }
      if (Math.abs(s.mx) > 0.6 && this.devCool[device] <= 0) { send('pick', s.mx > 0 ? 1 : -1); this.devCool[device] = 0.25; }
      if (Math.abs(s.mx) < 0.3) this.devCool[device] = 0;
      if (s.pressed & (BIT.grab | BIT.jump)) send('ready');
      if (s.pressed & BIT.throw) send('leave');
      if (s.pressed & BIT.honk) send('honk');
      if (s.pressed & BIT.item) this.openShop(i);
    }
  }

  // ───────── 온라인 ─────────
  async openOnline() {
    if (this.host || this.opening) return;
    this.opening = true; this.netError = null;
    this.pushLobby();
    try {
      const host = new NetHost();
      await host.open();
      this.host = host;
      this.lobby.code = host.code;
      host.on('join', (pid) => {
        this.lobby.peers = host.count;
        host.send(pid, { t: 'welcome', you: pid, l: this.lobby });
        this.pushLobby();
        this.a.audio.sfx('join');
        this.screens.toast('누가 들어옴');
      });
      host.on('leave', (pid) => {
        this.lobby.peers = host.count;
        this.lobby.slots = this.lobby.slots.map((s) => (s && s.owner === pid ? null : s));
        if (this.session) this.session.remoteInputs.forEach((v, k) => { const r = this.session.roster.find((x) => x.slot === k); if (r && r.owner === pid) this.session.remoteInputs.delete(k); });
        this.pushLobby();
        this.screens.toast('누가 나감');
      });
      // 잠깐 끊김: 자리는 그대로 두고 입력만 멈춤
      host.on('away', (pid) => {
        this.lobby.peers = host.count;
        this.lobby.slots.forEach((s) => { if (s && s.owner === pid) { s.away = true; s.ready = false; } });
        if (this.session) this.session.remoteInputs.forEach((v, k) => { const r = this.session.roster.find((x) => x.slot === k); if (r && r.owner === pid) this.session.remoteInputs.set(k, { mx: 0, my: 0, held: 0, counters: v.counters }); });
        this.pushLobby();
        this.screens.toast('누가 연결 끊김');
      });
      // 같은 사람이 다시 들어옴: 자리 이어받기
      host.on('rejoin', (oldPid, pid) => {
        this.lobby.peers = host.count;
        this.lobby.slots.forEach((s) => { if (s && s.owner === oldPid) { s.owner = pid; s.away = false; } });
        if (this.session) for (const r of this.session.roster) if (r.owner === oldPid) r.owner = pid;
        if (this.lastRoster) for (const r of this.lastRoster) if (r.owner === oldPid) r.owner = pid;
        host.send(pid, { t: 'welcome', you: pid, l: this.lobby, rejoin: true });
        if (this.state === 'game' && this.session && this.session.sim) {
          host.send(pid, { t: 'day', day: this.stageIdx });
          this.session.resyncFor(pid);
        }
        this.pushLobby();
        this.screens.toast('다시 들어옴');
      });
      host.on('msg', (pid, m) => this.hostMsg(pid, m));
    } catch (e) {
      this.netError = '연결 실패. 잠시 뒤 다시';
      console.warn(e);
    }
    this.opening = false;
    this.pushLobby();
  }

  hostMsg(pid, m) {
    if (m.t === 'join' && this.state === 'lobby') this.hostJoin(pid, m.device, m.name);
    else if (m.t === 'slot' && this.state === 'lobby') this.hostSlotOp(pid, m.i, m.op, m.arg);
    else if (m.t === 'in' && this.session) {
      for (const a of m.s) {
        const r = this.session.roster.find((x) => x.slot === a[0]);
        if (!r || r.owner !== pid) continue;
        this.session.remoteInputs.set(a[0], { mx: a[1], my: a[2], held: a[3], counters: [a[4], a[5], a[6], a[7], a[8]] });
      }
    }
  }

  async joinRoom(code, fail) {
    code = normCode(code);
    this.leaveNet();
    const c = new NetClient();
    try {
      await c.connect(code);
    } catch (e) {
      const t = e && e.type === 'peer-unavailable' ? '그런 가게 없음' : '연결 실패';
      fail(t);
      return;
    }
    this.client = c;
    this.role = 'client';
    c.on('msg', (m) => this.clientMsg(m));
    c.on('bin', (b) => { if (this.session) this.session.clientBinary(b); });
    c.on('close', () => { this.client = null; this.netBadge(null); this.toTitle(); this.screens.toast('방장이랑 연결 끊김'); });
    c.on('unstable', () => this.netBadge('연결 불안정'));
    c.on('stable', () => this.netBadge(null));
    c.on('reconnecting', () => this.netBadge('다시 연결 중…'));
    c.on('reconnected', () => this.netBadge(null));
  }

  // 화면 위쪽 작은 연결 상태 표시
  netBadge(text) {
    let b = document.querySelector('.net-badge');
    if (!text) { if (b) b.classList.remove('on'); return; }
    if (!b) { b = document.createElement('div'); b.className = 'net-badge'; document.getElementById('app').appendChild(b); }
    b.textContent = text;
    b.classList.add('on');
  }

  clientMsg(m) {
    if (m.t === 'welcome') {
      this.myId = m.you;
      this.lobby = m.l;
      // 다시 들어온 경우 게임 중이면 방장이 판 정보를 다시 보내 줌
      if (!m.rejoin || this.state !== 'game') this.enterLobby();
    } else if (m.t === 'lobby') {
      this.lobby = m.l;
      if (this.state === 'lobby') { this.pushLobby(); this.refreshMyGear(); }
    } else if (m.t === 'honk') this.front.honk(m.i);
    else if (m.t === 'day') { this.stageIdx = m.day; this.a.stageIndex = m.day; }
    else if (m.t === 'stage') {
      if (!this.session || this.state !== 'game') this.beginGameView();
      this.screens.clear();
      this.closePause();
      this.stageIdx = m.day ?? this.stageIdx;
      this.a.stageIndex = this.stageIdx;
      this.session.clientMessage(m);
    } else if (m.t === 'tolobby') this.enterLobby();
    else if (m.t === 'payslip') this.showPayslip(m.p);
    else if (this.session) this.session.clientMessage(m);
  }

  leaveNet() {
    if (this.host) { this.host.close(); this.host = null; }
    if (this.client) { const c = this.client; this.client = null; c.close(); }
    this.netBadge(null);
    this.lobby.code = null; this.lobby.peers = 0;
    this.role = 'host'; this.myId = 'host';
  }

  // ───────── 게임 ─────────
  beginGameView() {
    this.front.hide();
    this.screens.clear();
    this.state = 'game';
    this.stopSession();
    const net = this.role === 'host' && this.host ? this.host : null;
    this.session = new Session(this.a, this.role, net);
    this.a.session = this.session;
    this.session.onResults = (res) => this.onResults(res);
    this.session.onItemUsed = (ev) => this.onItemUsed(ev);
  }

  roster() {
    return this.lobby.slots.map((s, i) => s && {
      slot: i, charId: s.charId, name: s.charId, owner: s.owner,
      local: s.owner === 'host', device: s.owner === 'host' ? s.device : null,
      cos: s.cos || null, kit: s.kit ? { ...s.kit } : null,
    }).filter(Boolean);
  }

  hostStart(stageId) {
    if (this.role !== 'host') return;
    const roster = this.roster();
    if (!roster.length) return;
    const id = stageId || this.lobby.stage;
    this.stageIdx = Math.max(0, STAGE_ORDER.indexOf(id));
    this.a.stageIndex = this.stageIdx;
    this.a.input.kbBActive = roster.some((r) => r.device === 'kbB');
    if (!this.session || this.state !== 'game') this.beginGameView();
    this.screens.clear();
    this.closePause();
    this.session.history = this.session.history || [];
    this.lastRoster = roster;
    if (this.host) this.host.broadcast({ t: 'day', day: this.stageIdx });
    this.session.startStage(id, roster);
  }

  onResults(res) {
    this.lastResults = res;
    // 내 기기 캐릭터 지갑에 몫 넣기 (같은 정산을 두 번 받지 않게)
    let paid = [];
    try { paid = JSON.parse(sessionStorage.getItem('mwm.paid') || '[]'); } catch (e) { paid = []; }
    const fresh = !res.rid || !paid.includes(res.rid);
    if (res.rid && fresh) { paid.push(res.rid); try { sessionStorage.setItem('mwm.paid', JSON.stringify(paid.slice(-30))); } catch (e) { /* 무시 */ } }
    const mine = [];
    for (const r of this.session.roster) {
      if (!this.isMine(r.slot)) continue;
      const delta = fresh && res.pay ? addMoney(r.charId, res.pay) : 0;
      mine.push({ charId: r.charId, delta, money: wallet(r.charId).money });
    }
    res.mine = mine;
    if (this.role === 'host') this.lobby.slots.forEach((s) => { if (s && s.owner === this.myId) Object.assign(s, gear(s.charId)); });
    const last = this.stageIdx >= STAGE_ORDER.length - 1;
    const st = STAGES[STAGE_ORDER[this.stageIdx]];
    this.screens.results(res, {
      isHost: this.role === 'host',
      stageTitle: st ? st.title : '',
      dayIndex: this.stageIdx,
      roster: this.session.roster,
      last,
      onNext: () => this.nextDay(),
      onRetry: () => this.hostStart(STAGE_ORDER[this.stageIdx]),
      onLobby: () => this.backToLobby(),
    });
  }

  nextDay() {
    const next = STAGE_ORDER[this.stageIdx + 1];
    if (!next || !STAGES[next]) { this.finalPayslip(); return; }
    this.hostStart(next);
  }

  finalPayslip() {
    const s = this.session;
    const n = Math.max(1, s.roster.length);
    // 1인당 실제로 지갑에 들어간 돈 그대로 (다시 한 판도 포함)
    const seen = {};
    const rows = (s.history || []).map((hh) => {
      const day = STAGE_ORDER.indexOf(hh.stage) + 1;
      const again = seen[hh.stage];
      seen[hh.stage] = true;
      return { label: `${day}일차 ${STAGES[hh.stage]?.title || ''}${again ? ' (다시)' : ''}`, amount: hh.pay ?? Math.trunc(hh.money / n / 10) * 10 };
    });
    const net = rows.reduce((a, r) => a + r.amount, 0);
    const base = Math.max(0, net);
    // 사장님이 떼 가려던 돈 (도장 찍혀서 무효)
    const cuts = [
      { label: '4대보험', amount: -Math.round(base * 0.094) },
      { label: '유니폼 대여료', amount: -15000 },
      { label: '부서진 거 변상', amount: -Math.round(base * 0.37) },
      { label: '사장님 기분', amount: -Math.round(base * 0.2) },
    ];
    const bossDown = (s.history || []).some((hh) => hh.stage === 'boss' && hh.pass);
    const p = {
      rows, cuts, net, n,
      voidText: bossDown ? '사장님\n퇴사로 무효' : '노동청\n신고함',
      note: net > 0 ? (n > 1 ? `${n}명 다 지갑으로 들어감` : '전부 지갑으로 들어감') : '이번 주는 공쳤음',
    };
    if (this.host) this.host.broadcast({ t: 'payslip', p });
    this.showPayslip(p);
  }

  showPayslip(p) {
    this.screens.payslip(p, { isHost: this.role === 'host', roster: this.session ? this.session.roster : [], onLobby: () => this.backToLobby() });
    this.a.audio.music(p.net > 0 ? 'win' : 'lose');
  }

  backToLobby() {
    if (this.role === 'host') {
      this.lobby.slots.forEach((s) => { if (s) s.ready = false; });
      if (this.host) this.host.broadcast({ t: 'tolobby' });
      this.enterLobby();
      this.pushLobby();
    }
  }

  stopSession() {
    if (this.session) { this.session.stop(); this.session = null; this.a.session = null; }
    this.a.hud.show(false);
  }

  // ───────── 일시정지 ─────────
  onKey(code) {
    if (performance.now() - (this.justClosed || 0) < 80) return;
    if (code === 'Escape' && this.state === 'game' && !this.pauseEl) this.openPause();
    if (code === 'Enter' && this.state === 'lobby' && this.role === 'host') {
      const v = this.lobbyView();
      const joined = v.slots.filter(Boolean);
      if (joined.length && joined.every((s) => s.ready)) this.hostStart();
    }
  }

  openPause() {
    const online = !!(this.host || this.client);
    if (!online && this.session) this.paused = true;
    this.pauseEl = this.screens.pause({
      online, isHost: this.role === 'host',
      onResume: () => this.closePause(),
      onSettings: () => { this.screens.settings({ onClose: () => this.screens.nav.set([...this.pauseEl.querySelectorAll('.btn')], () => this.closePause()) }); },
      onLobby: () => { this.closePause(); this.backToLobby(); },
      onQuit: () => { this.closePause(); this.toTitle(); },
    });
  }
  closePause() {
    if (this.pauseEl) { this.pauseEl.remove(); this.pauseEl = null; }
    this.justClosed = performance.now();
    this.paused = false;
    this.screens.nav.off();
  }

  // 터치 버튼: 내 캐릭터가 게임 중일 때만
  updateTouch() {
    const t = this.a.touch;
    if (!t) return;
    const s = this.session;
    let mine = null;
    if (s && s.roster) mine = s.roster.find((r) => (this.role === 'host' ? r.local && r.device === 'touch' : this.lobby.slots[r.slot] && this.lobby.slots[r.slot].owner === this.myId && this.lobby.slots[r.slot].device === 'touch'));
    const show = device.touch && this.state === 'game' && !this.paused && !this.pauseEl && s && s.phase !== 'results' && s.phase !== 'none' && !!mine;
    t.setVisible(show);
    document.body.classList.toggle('touch-playing', !!show);
    if (show) {
      const v = [...s.view.views.values()].find((x) => x.charId && x.slot === mine.slot);
      const ch = CHAR_BY_ID[mine.charId];
      t.setPlayer(mine.charId, ch ? ch.color : '#fff', !!(v && v.st && v.st.carry > 0), v && v.st ? v.st.item : null, !!(v && v.st && v.st.giveable));
    }
  }

  // ───────── 매 프레임 ─────────
  update(dt) {
    this.screens.nav.pollPad(dt);
    if (this.state === 'title' || this.state === 'lobby' || this.state === 'join') this.front.update(dt);
    if (this.state === 'lobby') this.lobbyInput(dt);
    if (this.session && !this.paused) this.session.update(dt);
    this.updateTouch();
    // 클라이언트 입력 전송
    if (this.role === 'client' && this.client && this.session && this.state === 'game') {
      this.inputT -= dt;
      if (this.inputT <= 0) {
        this.inputT = 1 / 30;
        const s = [];
        for (const sl of this.lobby.slots.map((x, i) => x && { ...x, i }).filter((x) => x && x.owner === this.myId)) {
          const d = this.a.input.get(sl.device);
          s.push([sl.i, +d.mx.toFixed(2), +d.my.toFixed(2), d.held, ...d.counters]);
        }
        if (s.length) this.client.send({ t: 'in', s });
      }
    }
  }
}

export { Bot };
