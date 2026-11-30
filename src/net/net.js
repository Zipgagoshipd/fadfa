import { Peer } from 'peerjs';
import { NET } from '../config.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeCode(n = 4) {
  let s = '';
  for (let i = 0; i < n; i++) s += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
  return s;
}
export function normCode(s) { return (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); }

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
  return peerOpts;
}

class Emitter {
  constructor() { this.h = {}; }
  on(ev, fn) { (this.h[ev] = this.h[ev] || []).push(fn); return this; }
  emit(ev, ...a) { (this.h[ev] || []).forEach((f) => f(...a)); }
}

export class NetHost extends Emitter {
  constructor() {
    super();
    this.conns = new Map();
    this.peer = null;
    this.code = null;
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
    this.peer.on('disconnected', () => { if (this.peer && !this.peer.destroyed) this.peer.reconnect(); });
    this.peer.on('error', (e) => this.emit('error', e));
    return this.code;
  }

  accept(conn) {
    conn.on('open', () => {
      this.conns.set(conn.peer, conn);
      this.emit('join', conn.peer);
    });
    conn.on('data', (d) => {
      if (typeof d === 'string') {
        let m; try { m = JSON.parse(d); } catch (e) { return; }
        this.emit('msg', conn.peer, m);
      }
    });
    const gone = () => { if (this.conns.delete(conn.peer)) this.emit('leave', conn.peer); };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  broadcast(obj) {
    const s = JSON.stringify(obj);
    for (const c of this.conns.values()) if (c.open) c.send(s);
  }
  send(peerId, obj) {
    const c = this.conns.get(peerId);
    if (c && c.open) c.send(JSON.stringify(obj));
  }
  sendBinary(buf) {
    for (const c of this.conns.values()) {
      if (!c.open) continue;
      // 버퍼가 밀리면 스냅샷은 건너뜀
      const dc = c.dataChannel;
      if (dc && dc.bufferedAmount > 256 * 1024) continue;
      c.send(buf);
    }
  }
  kick(peerId) { const c = this.conns.get(peerId); if (c) c.close(); }
  close() {
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    if (this.peer) this.peer.destroy();
    this.peer = null;
  }
  get count() { return this.conns.size; }
}

export class NetClient extends Emitter {
  constructor() {
    super();
    this.peer = null;
    this.conn = null;
  }

  async connect(code) {
    const opts = await getPeerOptions();
    await new Promise((res, rej) => {
      const p = new Peer(undefined, opts);
      const to = setTimeout(() => { rej(new Error('timeout')); }, 15000);
      p.on('open', () => {
        const conn = p.connect(NET.peerPrefix + code, { reliable: true, serialization: 'raw' });
        conn.on('open', () => { clearTimeout(to); this.conn = conn; res(); });
        conn.on('error', (e) => { clearTimeout(to); rej(e); });
      });
      p.on('error', (e) => { clearTimeout(to); rej(e); });
      this.peer = p;
    });
    this.conn.on('data', (d) => {
      if (typeof d === 'string') {
        let m; try { m = JSON.parse(d); } catch (e) { return; }
        this.emit('msg', m);
      } else if (d instanceof ArrayBuffer) this.emit('bin', d);
      else if (d && d.buffer instanceof ArrayBuffer) this.emit('bin', d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
    });
    this.conn.on('close', () => this.emit('close'));
    this.peer.on('error', (e) => this.emit('error', e));
    this.peer.on('disconnected', () => { if (this.peer && !this.peer.destroyed) this.peer.reconnect(); });
  }

  send(obj) { if (this.conn && this.conn.open) this.conn.send(JSON.stringify(obj)); }
  close() {
    if (this.conn) this.conn.close();
    if (this.peer) this.peer.destroy();
    this.conn = null; this.peer = null;
  }
}
