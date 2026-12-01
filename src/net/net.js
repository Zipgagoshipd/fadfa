import { Peer } from 'peerjs';
import { NET } from '../config.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeCode(n = 4) {
  let s = '';
  for (let i = 0; i < n; i++) s += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
  return s;
}
export function normCode(s) { return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }

// 같은 탭이면 새로고침해도 같은 사람으로 알아봄 (끊겼다 다시 들어올 때 자리 유지)
export function myToken() {
  let t = null;
  try { t = sessionStorage.getItem('mwm.token'); } catch (e) { /* 무시 */ }
  if (!t) {
    t = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { sessionStorage.setItem('mwm.token', t); } catch (e) { /* 무시 */ }
  }
  return t;
}

// STUN 여러 개 + PeerJS TURN (사파리/아이패드, 휴대폰 데이터에서 연결 잘 되게)
const ICE = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun2.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' },
];

let peerOpts = null;
async function getPeerOptions() {
  if (peerOpts) return peerOpts;
  const q = new URLSearchParams(location.search);
  const custom = q.get('peer');
  if (custom) {
    // 형식: host:port/path (s 접두사면 https)
    const m = /^(s:)?([^:/]+)(?::(\d+))?(\/.*)?$/.exec(custom);
    if (m) peerOpts = { host: m[2], port: +(m[3] || (m[1] ? 443 : 80)), path: m[4] || '/', secure: !!m[1] };
  }
  if (!peerOpts) {
    try {
      const r = await fetch(new URL('peer-config.json', document.baseURI), { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        if (j && j.path) peerOpts = { host: j.host || location.hostname, port: +(j.port || location.port || (location.protocol === 'https:' ? 443 : 80)), path: j.path, secure: j.secure ?? location.protocol === 'https:' };
      }
    } catch (e) { /* 클라우드 사용 */ }
  }
  if (!peerOpts) peerOpts = {};
  peerOpts.debug = 0;
  peerOpts.config = { iceServers: ICE, sdpSemantics: 'unified-plan' };
  peerOpts.pingInterval = 4000;
  return peerOpts;
}

class Emitter {
  constructor() { this.h = {}; }
  on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); return this; }
  emit(ev, ...a) { (this.h[ev] || []).forEach((f) => f(...a)); }
}

function parse(d) {
  if (typeof d !== 'string') return null;
  try { return JSON.parse(d); } catch (e) { return null; }
}

function toArrayBuffer(d) {
  if (d instanceof ArrayBuffer) return d;
  if (d && d.buffer instanceof ArrayBuffer) return d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
  return null;
}

// ───────────────────────── 방장 ─────────────────────────
// 손님마다: 제어 연결(c, 순서 보장) + 스냅샷 연결(s, 순서 상관없음)
// 연결이 끊겨도 바로 내보내지 않고 잠깐 기다림 → 같은 손님(토큰)이 다시 오면 자리 이어받음
export class NetHost extends Emitter {
  constructor() {
    super();
    this.conns = new Map(); // pid → 제어 연결
    this.snaps = new Map(); // pid → 스냅샷 연결
    this.tokens = new Map(); // token → pid
    this.pidToken = new Map();
    this.awayT = new Map(); // pid → 내보내기 타이머
    this.lastRecv = new Map();
    this.peer = null;
    this.code = null;
    this.hbTimer = null;
  }

  async open(tries = 4) {
    const opts = await getPeerOptions();
    for (let i = 0; i < tries; i++) {
      const code = makeCode(4);
      try {
        await new Promise((res, rej) => {
          const p = new Peer(NET.peerPrefix + code, opts);
          const to = setTimeout(() => { p.destroy(); rej(new Error('timeout')); }, 12000);
          p.on('open', () => { clearTimeout(to); this.peer = p; this.code = code; res(); });
          p.on('error', (e) => { clearTimeout(to); p.destroy(); rej(e); });
        });
        break;
      } catch (e) {
        if (e && e.type === 'unavailable-id') continue;
        throw e;
      }
    }
    if (!this.peer) throw new Error('방을 열지 못함');
    this.peer.on('connection', (conn) => this.accept(conn));
    this.peer.on('disconnected', () => this.resignal());
    this.peer.on('error', (e) => this.emit('error', e));
    // 살아있다는 신호 (손님이 끊김을 빨리 알아채게)
    this.hbTimer = setInterval(() => this.tick(), 1000);
    return this.code;
  }

  // 신호 서버만 끊긴 경우: 기존 연결은 그대로 두고 다시 붙기
  resignal() {
    if (!this.peer || this.peer.destroyed) return;
    let n = 0;
    const tryIt = () => {
      if (!this.peer || this.peer.destroyed || !this.peer.disconnected) return;
      try { this.peer.reconnect(); } catch (e) { /* 무시 */ }
      if (++n < 8) setTimeout(tryIt, 1500 * n);
    };
    tryIt();
  }

  tick() {
    const now = performance.now();
    const hb = JSON.stringify({ t: 'hb' });
    for (const [pid, c] of this.conns) {
      if (c.open) { try { c.send(hb); } catch (e) { /* 무시 */ } }
      // 오래 조용하면 끊긴 걸로 (사파리는 close 이벤트가 늦거나 안 옴)
      const last = this.lastRecv.get(pid) || now;
      if (now - last > 12000) { try { c.close(); } catch (e) { /* 무시 */ } this.dropped(pid, c); }
    }
  }

  accept(conn) {
    const pid = conn.peer;
    if (conn.label === 's') {
      conn.on('open', () => { this.snaps.set(pid, conn); });
      const gone = () => { if (this.snaps.get(pid) === conn) this.snaps.delete(pid); };
      conn.on('close', gone);
      conn.on('error', gone);
      return;
    }
    conn.on('open', () => {
      this.conns.set(pid, conn);
      this.lastRecv.set(pid, performance.now());
    });
    conn.on('data', (d) => {
      this.lastRecv.set(pid, performance.now());
      const m = parse(d);
      if (!m) return;
      if (m.t === 'hb') return;
      if (m.t === 'hello') { this.hello(pid, m); return; }
      this.emit('msg', pid, m);
    });
    const gone = () => this.dropped(pid, conn);
    conn.on('close', gone);
    conn.on('error', gone);
  }

  hello(pid, m) {
    const token = typeof m.token === 'string' ? m.token.slice(0, 64) : null;
    const old = token ? this.tokens.get(token) : null;
    if (token) { this.tokens.set(token, pid); this.pidToken.set(pid, token); }
    if (old && old !== pid) {
      // 같은 사람이 새 연결로 돌아옴
      const t = this.awayT.get(old);
      if (t) { clearTimeout(t); this.awayT.delete(old); }
      const oc = this.conns.get(old);
      if (oc) { this.conns.delete(old); try { oc.close(); } catch (e) { /* 무시 */ } }
      this.snaps.delete(old);
      this.pidToken.delete(old);
      this.emit('rejoin', old, pid);
      return;
    }
    if (old === pid && this.awayT.has(pid)) {
      clearTimeout(this.awayT.get(pid)); this.awayT.delete(pid);
      this.emit('rejoin', pid, pid);
      return;
    }
    this.emit('join', pid);
  }

  dropped(pid, conn) {
    if (this.conns.get(pid) !== conn) return;
    this.conns.delete(pid);
    const sc = this.snaps.get(pid);
    if (sc) { this.snaps.delete(pid); try { sc.close(); } catch (e) { /* 무시 */ } }
    if (this.awayT.has(pid)) return;
    this.emit('away', pid);
    // 25초 안에 안 돌아오면 진짜로 나감
    this.awayT.set(pid, setTimeout(() => {
      this.awayT.delete(pid);
      const tk = this.pidToken.get(pid);
      if (tk && this.tokens.get(tk) === pid) this.tokens.delete(tk);
      this.pidToken.delete(pid);
      this.emit('leave', pid);
    }, 25000));
  }

  broadcast(obj) {
    const s = JSON.stringify(obj);
    for (const c of this.conns.values()) if (c.open) { try { c.send(s); } catch (e) { /* 무시 */ } }
  }
  send(peerId, obj) {
    const c = this.conns.get(peerId);
    if (c && c.open) { try { c.send(JSON.stringify(obj)); } catch (e) { /* 무시 */ } }
  }
  sendBinary(buf) {
    for (const [pid, c] of this.conns) {
      const s = this.snaps.get(pid);
      const ch = s && s.open ? s : c;
      if (!ch.open) continue;
      // 버퍼가 밀리면 스냅샷은 건너뜀 (최신 것만 의미 있음)
      const dc = ch.dataChannel;
      if (dc && dc.bufferedAmount > 64 * 1024) continue;
      try { ch.send(buf); } catch (e) { /* 무시 */ }
    }
  }
  kick(peerId) { const c = this.conns.get(peerId); if (c) c.close(); }
  close() {
    clearInterval(this.hbTimer);
    for (const t of this.awayT.values()) clearTimeout(t);
    this.awayT.clear();
    for (const c of this.conns.values()) { try { c.close(); } catch (e) { /* 무시 */ } }
    for (const c of this.snaps.values()) { try { c.close(); } catch (e) { /* 무시 */ } }
    this.conns.clear();
    this.snaps.clear();
    if (this.peer) this.peer.destroy();
    this.peer = null;
  }
  get count() { return this.conns.size; }
}

// ───────────────────────── 손님 ─────────────────────────
export class NetClient extends Emitter {
  constructor() {
    super();
    this.peer = null;
    this.conn = null;
    this.snap = null;
    this.code = null;
    this.token = myToken();
    this.closing = false;
    this.reconnecting = false;
    this.lastRecv = 0;
    this.unstable = false;
    this.timer = null;
    this.lastSnapT = -1;
    this.onVis = () => { if (!document.hidden && !this.closing) this.check(true); };
  }

  async newPeer() {
    const opts = await getPeerOptions();
    if (this.peer && !this.peer.destroyed) {
      if (!this.peer.disconnected) return this.peer;
      try { this.peer.destroy(); } catch (e) { /* 무시 */ }
    }
    return new Promise((res, rej) => {
      const p = new Peer(undefined, opts);
      const to = setTimeout(() => { p.destroy(); rej(new Error('timeout')); }, 15000);
      p.on('open', () => { clearTimeout(to); res(p); });
      p.on('error', (e) => { clearTimeout(to); rej(e); });
      p.on('disconnected', () => { if (this.peer === p && !p.destroyed && !this.closing) { try { p.reconnect(); } catch (e) { /* 무시 */ } } });
      this.peer = p;
    });
  }

  async openConn(code) {
    const p = await this.newPeer();
    const conn = await new Promise((res, rej) => {
      const c = p.connect(NET.peerPrefix + code, { reliable: true, serialization: 'raw', label: 'c' });
      const to = setTimeout(() => { try { c.close(); } catch (e) { /* 무시 */ } rej(new Error('timeout')); }, 15000);
      c.on('open', () => { clearTimeout(to); res(c); });
      c.on('error', (e) => { clearTimeout(to); rej(e); });
      p.once('error', (e) => { clearTimeout(to); rej(e); });
    });
    this.conn = conn;
    this.lastRecv = performance.now();
    conn.on('data', (d) => {
      this.lastRecv = performance.now();
      if (this.unstable) { this.unstable = false; this.emit('stable'); }
      if (typeof d === 'string') {
        const m = parse(d);
        if (m && m.t !== 'hb') this.emit('msg', m);
      } else {
        const b = toArrayBuffer(d);
        if (b) this.emit('bin', b);
      }
    });
    conn.on('close', () => { if (this.conn === conn) this.lost(); });
    conn.on('error', () => { if (this.conn === conn) this.lost(); });
    conn.send(JSON.stringify({ t: 'hello', token: this.token }));
    // 스냅샷 전용 연결 (안 되면 제어 연결로 받음)
    try {
      const s = p.connect(NET.peerPrefix + code, { reliable: false, serialization: 'raw', label: 's' });
      s.on('data', (d) => {
        this.lastRecv = performance.now();
        const b = toArrayBuffer(d);
        if (b) this.emit('bin', b);
      });
      s.on('open', () => { this.snap = s; });
      s.on('close', () => { if (this.snap === s) this.snap = null; });
    } catch (e) { /* 무시 */ }
    return conn;
  }

  async connect(code) {
    this.code = code;
    await this.openConn(code);
    this.timer = setInterval(() => this.check(false), 1000);
    document.addEventListener('visibilitychange', this.onVis);
  }

  // 조용하면 불안정 표시, 더 조용하면 다시 연결
  check(fromVisible) {
    if (this.closing || this.reconnecting || !this.conn) return;
    const quiet = performance.now() - this.lastRecv;
    if (quiet > 3000 && !this.unstable) { this.unstable = true; this.emit('unstable'); }
    if (!this.conn.open || quiet > 9000 || (fromVisible && quiet > 4000)) this.lost();
    else if (this.conn.open) { try { this.conn.send('{"t":"hb"}'); } catch (e) { /* 무시 */ } }
  }

  async lost() {
    if (this.closing || this.reconnecting) return;
    this.reconnecting = true;
    this.emit('reconnecting');
    const old = this.conn;
    this.conn = null;
    if (old) { try { old.close(); } catch (e) { /* 무시 */ } }
    if (this.snap) { try { this.snap.close(); } catch (e) { /* 무시 */ } this.snap = null; }
    for (let i = 0; i < 6 && !this.closing; i++) {
      try {
        await this.openConn(this.code);
        this.reconnecting = false;
        this.unstable = false;
        this.emit('reconnected');
        return;
      } catch (e) {
        // 피어 자체가 망가졌으면 새로 만들기
        if (this.peer && (this.peer.destroyed || this.peer.disconnected)) { try { this.peer.destroy(); } catch (er) { /* 무시 */ } this.peer = null; }
        await new Promise((r) => setTimeout(r, 1000 + i * 1200));
      }
    }
    this.reconnecting = false;
    if (!this.closing) this.emit('close');
  }

  send(obj) {
    if (this.conn && this.conn.open) { try { this.conn.send(JSON.stringify(obj)); } catch (e) { /* 무시 */ } }
  }
  close() {
    this.closing = true;
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.onVis);
    if (this.conn) { try { this.conn.close(); } catch (e) { /* 무시 */ } }
    if (this.snap) { try { this.snap.close(); } catch (e) { /* 무시 */ } }
    if (this.peer) this.peer.destroy();
    this.conn = null; this.snap = null; this.peer = null;
  }
}
