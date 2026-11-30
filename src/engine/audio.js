// WebAudio 합성 사운드: 효과음, 캐릭터 목소리, 음악 시퀀서. 외부 음원 없음.
import { SONGS } from './songs.js';

const VOL_KEY = 'mwm.vol';
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ac = null;
    this.ready = false;
    const saved = JSON.parse(localStorage.getItem(VOL_KEY) || '{}');
    this.vol = { master: saved.master ?? 0.8, music: saved.music ?? 0.55, sfx: saved.sfx ?? 0.9 };
    this.listener = { x: 0, z: 0 };
    this.active = 0;
    this.song = null;
    this.pendingSong = null;
    this.lastPlay = {};
  }

  unlock() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC({ latencyHint: 'interactive' });
    this.ac = ac;
    this.master = ac.createGain();
    this.comp = ac.createDynamicsCompressor();
    this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.attack.value = 0.003; this.comp.release.value = 0.2;
    this.master.connect(this.comp).connect(ac.destination);
    this.musicBus = ac.createGain(); this.musicBus.connect(this.master);
    this.sfxBus = ac.createGain(); this.sfxBus.connect(this.master);
    this.reverb = ac.createConvolver();
    this.reverb.buffer = this.makeIR(1.6, 2.6);
    this.revSend = ac.createGain(); this.revSend.gain.value = 0.22;
    this.revSend.connect(this.reverb).connect(this.master);
    this.noiseBuf = this.makeNoise(2);
    this.applyVolume();
    this.ready = true;
    // 스케줄러
    this.timer = setInterval(() => this.schedule(), 25);
    if (this.pendingSong) { const s = this.pendingSong; this.pendingSong = null; this.music(s); }
  }

  setVolume(k, v) { this.vol[k] = v; localStorage.setItem(VOL_KEY, JSON.stringify(this.vol)); this.applyVolume(); }
  applyVolume() {
    if (!this.ac) return;
    this.master.gain.value = this.vol.master;
    this.musicBus.gain.value = this.vol.music * 0.7;
    this.sfxBus.gain.value = this.vol.sfx;
  }

  makeNoise(sec) {
    const ac = this.ac;
    const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  makeIR(sec, decay) {
    const ac = this.ac;
    const len = ac.sampleRate * sec;
    const b = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }

  setListener(x, z) { this.listener.x = x; this.listener.z = z; }

  // 위치 → 팬/볼륨
  spatial(pos, vol = 1) {
    if (!pos) return { pan: 0, vol };
    const dx = pos.x - this.listener.x, dz = pos.z - this.listener.z;
    const pan = Math.max(-0.8, Math.min(0.8, dx / 14));
    const d = Math.hypot(dx, dz);
    return { pan, vol: vol / (1 + d * 0.035) };
  }

  out(pan = 0, rev = 0.15, bus = null) {
    const ac = this.ac;
    const g = ac.createGain();
    const p = ac.createStereoPanner();
    p.pan.value = pan;
    g.connect(p).connect(bus || this.sfxBus);
    if (rev > 0) { const s = ac.createGain(); s.gain.value = rev; g.connect(s).connect(this.revSend); }
    return g;
  }

  // ───── 합성 블록 ─────
  tone(dst, type, f0, t, dur, { f1 = f0, a = 0.005, peak = 0.3, rel = 0.05, curve = 'exp', detune = 0, vib = 0, vibRate = 6 } = {}) {
    const ac = this.ac;
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) {
      if (curve === 'exp') o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      else o.frequency.linearRampToValueAtTime(f1, t + dur);
    }
    o.detune.value = detune;
    if (vib) {
      const l = ac.createOscillator(); const lg = ac.createGain();
      l.frequency.value = vibRate; lg.gain.value = vib;
      l.connect(lg).connect(o.frequency);
      l.start(t); l.stop(t + dur + rel + 0.05);
    }
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + Math.max(a, dur - rel));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
    o.connect(g).connect(dst);
    o.start(t); o.stop(t + dur + rel + 0.05);
    return { o, g };
  }

  noise(dst, t, dur, { type = 'bandpass', f = 1000, f1 = f, q = 1, peak = 0.3, a = 0.003, rel = 0.05 } = {}) {
    const ac = this.ac;
    const s = ac.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const fl = ac.createBiquadFilter();
    fl.type = type; fl.Q.value = q;
    fl.frequency.setValueAtTime(f, t);
    if (f1 !== f) fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
    s.connect(fl).connect(g).connect(dst);
    s.start(t, Math.random() * 1.5); s.stop(t + dur + rel + 0.05);
  }

  // 포먼트 목소리: 톱니파 → 병렬 대역통과
  vox(dst, t, dur, { f0 = 200, f1 = f0, formants = [[700, 1], [1200, 0.5], [2600, 0.2]], peak = 0.5, vib = 0, vibRate = 6, a = 0.01, rel = 0.08, q = 9, glide = 'exp', noiseAmt = 0 } = {}) {
    const ac = this.ac;
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) { if (glide === 'exp') o.frequency.exponentialRampToValueAtTime(f1, t + dur); else o.frequency.linearRampToValueAtTime(f1, t + dur); }
    if (vib) {
      const l = ac.createOscillator(); const lg = ac.createGain();
      l.frequency.value = vibRate; lg.gain.value = vib;
      l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + rel + 0.1);
    }
    const env = ac.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(peak, t + a);
    env.gain.setValueAtTime(peak, t + Math.max(a, dur - rel));
    env.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
    env.connect(dst);
    for (const [ff, gain] of formants) {
      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = ff; bp.Q.value = q;
      const gg = ac.createGain(); gg.gain.value = gain * 2.2;
      o.connect(bp).connect(gg).connect(env);
    }
    if (noiseAmt) this.noise(env, t, dur, { type: 'highpass', f: 2500, peak: noiseAmt, a: 0.01 });
    o.start(t); o.stop(t + dur + rel + 0.1);
  }

  // ───── 공개 API ─────
  sfx(name, opts = {}) {
    if (!this.ready) return;
    const now = this.ac.currentTime;
    // 같은 소리 과다 재생 방지
    const lp = this.lastPlay[name] || 0;
    const minGap = name === 'step' ? 0.03 : name.startsWith('impact') ? 0.04 : 0.02;
    if (now - lp < minGap) return;
    this.lastPlay[name] = now;
    const sp = this.spatial(opts.pos, opts.vol ?? 1);
    if (sp.vol < 0.02) return;
    const fn = SFX[name];
    if (!fn) return;
    const dst = this.out(sp.pan, opts.rev ?? 0.12);
    dst.gain.value = sp.vol;
    fn(this, dst, now + 0.005, opts.rate || 1, opts);
  }

  voice(charId, kind, opts = {}) {
    if (!this.ready) return;
    const now = this.ac.currentTime;
    const key = charId + kind;
    if (now - (this.lastPlay[key] || 0) < 0.08) return;
    this.lastPlay[key] = now;
    const sp = this.spatial(opts.pos, opts.vol ?? 1);
    const dst = this.out(sp.pan, 0.18);
    dst.gain.value = sp.vol;
    const V = VOICES[charId] || VOICES.jw;
    const fn = V[kind] || GENERIC[kind];
    if (fn) fn(this, dst, now + 0.005, V.pitch || 1);
  }

  // ───── 음악 ─────
  music(name) {
    if (!this.ready) { this.pendingSong = name; return; }
    if (this.song && this.song.name === name) return;
    const old = this.song;
    if (old) {
      old.gain.gain.setTargetAtTime(0, this.ac.currentTime, 0.25);
      setTimeout(() => old.gain.disconnect(), 1500);
    }
    const def = SONGS[name];
    if (!def) { this.song = null; return; }
    const g = this.ac.createGain();
    g.gain.value = def.gain ?? 0.8;
    g.connect(this.musicBus);
    this.song = { name, def, gain: g, step: 0, next: this.ac.currentTime + 0.12, bar: 0 };
  }

  schedule() {
    const s = this.song;
    if (!s || !this.ac) return;
    const def = s.def;
    const stepDur = 60 / def.bpm / 4;
    const ahead = this.ac.currentTime + 0.12;
    while (s.next < ahead) {
      const totalSteps = def.bars * 16;
      if (!def.loop && s.step >= totalSteps) { this.song = null; return; }
      const st = s.step % totalSteps;
      const bar = Math.floor(st / 16), inBar = st % 16;
      const swing = def.swing && inBar % 2 === 1 ? stepDur * def.swing : 0;
      for (const tr of def.tracks) {
        const ev = tr.events[st];
        if (!ev) continue;
        for (const e of ev) {
          const inst = INST[tr.inst];
          if (inst) inst(this, s.gain, s.next + swing, e.n, e.len * stepDur, tr.vol ?? 0.5, e, tr);
        }
      }
      s.next += stepDur;
      s.step++;
    }
  }
}

// ───────────────── 악기 ─────────────────
const INST = {
  kick(A, dst, t, n, len, vol) {
    A.tone(dst, 'sine', 150, t, 0.16, { f1: 42, peak: vol, a: 0.002, rel: 0.12 });
    A.noise(dst, t, 0.01, { type: 'lowpass', f: 3000, peak: vol * 0.3 });
  },
  snare(A, dst, t, n, len, vol) {
    A.noise(dst, t, 0.12, { type: 'bandpass', f: 1800, q: 0.7, peak: vol, rel: 0.08 });
    A.tone(dst, 'triangle', 220, t, 0.06, { f1: 160, peak: vol * 0.5 });
  },
  clap(A, dst, t, n, len, vol) {
    for (let i = 0; i < 3; i++) A.noise(dst, t + i * 0.011, 0.02, { type: 'bandpass', f: 1300, q: 1.5, peak: vol * 0.8 });
    A.noise(dst, t + 0.03, 0.12, { type: 'bandpass', f: 1300, q: 1.2, peak: vol * 0.6, rel: 0.1 });
  },
  hat(A, dst, t, n, len, vol) { A.noise(dst, t, 0.025, { type: 'highpass', f: 7500, peak: vol, rel: 0.02 }); },
  ohat(A, dst, t, n, len, vol) { A.noise(dst, t, 0.18, { type: 'highpass', f: 6500, peak: vol, rel: 0.1 }); },
  shaker(A, dst, t, n, len, vol) { A.noise(dst, t, 0.04, { type: 'bandpass', f: 6000, q: 2, peak: vol, a: 0.012 }); },
  rim(A, dst, t, n, len, vol) { A.tone(dst, 'square', 1700, t, 0.02, { peak: vol * 0.4 }); A.noise(dst, t, 0.02, { f: 2500, q: 3, peak: vol * 0.5 }); },
  tom(A, dst, t, n, len, vol) { A.tone(dst, 'sine', mtof(n), t, 0.2, { f1: mtof(n) * 0.6, peak: vol }); },
  bass(A, dst, t, n, len, vol) {
    const f = mtof(n);
    A.tone(dst, 'triangle', f, t, len * 0.9, { peak: vol, rel: 0.04 });
    A.tone(dst, 'square', f, t, Math.min(len, 0.12), { peak: vol * 0.18, rel: 0.04 });
  },
  slap(A, dst, t, n, len, vol) {
    const f = mtof(n);
    const ac = A.ac;
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 6;
    fl.frequency.setValueAtTime(2400, t); fl.frequency.exponentialRampToValueAtTime(300, t + 0.15);
    fl.connect(dst);
    A.tone(fl, 'sawtooth', f, t, len * 0.8, { peak: vol, rel: 0.05 });
  },
  tuba(A, dst, t, n, len, vol) {
    const f = mtof(n);
    const ac = A.ac;
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 2;
    fl.frequency.setValueAtTime(300, t); fl.frequency.linearRampToValueAtTime(900, t + 0.05); fl.frequency.linearRampToValueAtTime(400, t + len);
    fl.connect(dst);
    A.tone(fl, 'sawtooth', f, t, len * 0.85, { peak: vol, a: 0.02, rel: 0.05 });
  },
  epiano(A, dst, t, n, len, vol) {
    const ac = A.ac;
    const f = mtof(n);
    const car = ac.createOscillator(); car.type = 'sine'; car.frequency.value = f;
    const mod = ac.createOscillator(); mod.type = 'sine'; mod.frequency.value = f * 14;
    const mg = ac.createGain(); mg.gain.setValueAtTime(f * 1.4, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + 0.4);
    mod.connect(mg).connect(car.frequency);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(vol * 0.25, t + 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.4);
    car.connect(g).connect(dst);
    car.start(t); mod.start(t); car.stop(t + len + 0.5); mod.stop(t + len + 0.5);
  },
  organ(A, dst, t, n, len, vol) {
    const f = mtof(n);
    for (const [m, v] of [[1, 1], [2, 0.5], [4, 0.25], [3, 0.2]]) A.tone(dst, 'sine', f * m, t, len * 0.92, { peak: vol * v * 0.5, a: 0.005, rel: 0.03 });
  },
  stab(A, dst, t, n, len, vol) {
    const f = mtof(n);
    const ac = A.ac;
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 3;
    fl.frequency.setValueAtTime(3500, t); fl.frequency.exponentialRampToValueAtTime(600, t + 0.12);
    fl.connect(dst);
    A.tone(fl, 'sawtooth', f, t, Math.min(len, 0.14), { peak: vol, detune: -8, rel: 0.04 });
    A.tone(fl, 'sawtooth', f, t, Math.min(len, 0.14), { peak: vol, detune: 8, rel: 0.04 });
  },
  // 뽕짝 리드: 비브라토 강한 톱니+사각
  trotlead(A, dst, t, n, len, vol, e) {
    const f = mtof(n);
    const ac = A.ac;
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 2600; fl.Q.value = 1.5;
    fl.connect(dst);
    const startF = e.bend ? f * Math.pow(2, e.bend / 12) : f;
    const o = ac.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(startF, t);
    if (e.bend) o.frequency.exponentialRampToValueAtTime(f, t + 0.08);
    const o2 = ac.createOscillator(); o2.type = 'square';
    o2.frequency.setValueAtTime(startF * 1.003, t);
    if (e.bend) o2.frequency.exponentialRampToValueAtTime(f * 1.003, t + 0.08);
    const lfo = ac.createOscillator(); lfo.frequency.value = 5.8;
    const lg = ac.createGain();
    lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(f * 0.022, t + Math.min(0.35, len * 0.6));
    lfo.connect(lg); lg.connect(o.frequency); lg.connect(o2.frequency);
    const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.015);
    g.gain.setValueAtTime(vol, t + len * 0.85);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.06);
    const g2 = ac.createGain(); g2.gain.value = 0.35;
    o.connect(g).connect(fl); o2.connect(g2).connect(g);
    for (const x of [o, o2, lfo]) { x.start(t); x.stop(t + len + 0.1); }
  },
  kazoo(A, dst, t, n, len, vol) {
    const f = mtof(n);
    A.vox(dst, t, len * 0.9, { f0: f, formants: [[500, 1], [1500, 0.8], [2500, 0.6]], peak: vol, vib: f * 0.02, vibRate: 6.5, q: 5, noiseAmt: vol * 0.15, rel: 0.04 });
  },
  chip(A, dst, t, n, len, vol, e, tr) {
    A.tone(dst, tr.wave || 'square', mtof(n), t, len * 0.8, { peak: vol * 0.5, rel: 0.02 });
  },
  pluck(A, dst, t, n, len, vol) {
    const f = mtof(n);
    const ac = A.ac;
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 4;
    fl.frequency.setValueAtTime(5000, t); fl.frequency.exponentialRampToValueAtTime(500, t + 0.25);
    fl.connect(dst);
    A.tone(fl, 'sawtooth', f, t, 0.25, { peak: vol, a: 0.002, rel: 0.2 });
    A.tone(fl, 'square', f * 2, t, 0.08, { peak: vol * 0.3, a: 0.002, rel: 0.05 });
  },
  brass(A, dst, t, n, len, vol) {
    const f = mtof(n);
    const ac = A.ac;
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 1;
    fl.frequency.setValueAtTime(600, t); fl.frequency.linearRampToValueAtTime(3200, t + 0.06); fl.frequency.linearRampToValueAtTime(1800, t + len);
    fl.connect(dst);
    for (const d of [-7, 0, 7]) A.tone(fl, 'sawtooth', f, t, len * 0.9, { peak: vol * 0.45, a: 0.03, rel: 0.06, detune: d, vib: f * 0.008, vibRate: 5 });
  },
  choir(A, dst, t, n, len, vol) {
    const f = mtof(n);
    for (const d of [-5, 5]) A.vox(dst, t, len, { f0: f * Math.pow(2, d / 1200), formants: [[750, 1], [1150, 0.6], [2700, 0.25]], peak: vol, vib: f * 0.012, vibRate: 5.2, a: 0.12, rel: 0.25, q: 7 });
  },
  bell(A, dst, t, n, len, vol) {
    const f = mtof(n);
    A.tone(dst, 'sine', f, t, 0.6, { peak: vol, a: 0.002, rel: 0.6 });
    A.tone(dst, 'sine', f * 2.76, t, 0.25, { peak: vol * 0.4, a: 0.002, rel: 0.25 });
  },
  wah(A, dst, t, n, len, vol) {
    const f = mtof(n);
    const ac = A.ac;
    const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 7;
    fl.frequency.setValueAtTime(350, t); fl.frequency.linearRampToValueAtTime(1500, t + len * 0.4); fl.frequency.linearRampToValueAtTime(400, t + len);
    fl.connect(dst);
    A.tone(fl, 'sawtooth', f, t, len * 0.95, { f1: f * 0.97, peak: vol, a: 0.03, rel: 0.1, vib: f * 0.015, vibRate: 4 });
  },
};

// ───────────────── 효과음 ─────────────────
const SFX = {
  step(A, d, t) { A.noise(d, t, 0.03, { type: 'bandpass', f: 380 + Math.random() * 200, q: 1.2, peak: 0.25 }); },
  jump(A, d, t) { A.tone(d, 'sine', 260, t, 0.16, { f1: 720, peak: 0.25, vib: 40, vibRate: 30 }); A.tone(d, 'triangle', 520, t, 0.12, { f1: 1300, peak: 0.08 }); },
  dive(A, d, t) { A.noise(d, t, 0.3, { type: 'bandpass', f: 600, f1: 2400, q: 1.5, peak: 0.35 }); },
  grab(A, d, t) { A.tone(d, 'sine', 300, t, 0.07, { f1: 900, peak: 0.3 }); A.noise(d, t, 0.02, { f: 1500, peak: 0.15 }); },
  grabheavy(A, d, t) { A.tone(d, 'sine', 140, t, 0.12, { f1: 90, peak: 0.4 }); A.noise(d, t, 0.06, { type: 'lowpass', f: 600, peak: 0.3 }); },
  place(A, d, t) { A.tone(d, 'sine', 200, t, 0.06, { f1: 120, peak: 0.25 }); },
  throw(A, d, t) { A.noise(d, t, 0.22, { type: 'bandpass', f: 500, f1: 2200, q: 2, peak: 0.4 }); },
  getup(A, d, t) { A.tone(d, 'sine', 400, t, 0.1, { f1: 600, peak: 0.12 }); },
  impact_box(A, d, t, r, o) { const v = o.vol ?? 0.6; A.noise(d, t, 0.07, { type: 'bandpass', f: 280 + Math.random() * 120, q: 1.2, peak: 0.6 * v + 0.1 }); A.tone(d, 'sine', 110, t, 0.06, { f1: 70, peak: 0.4 * v }); },
  impact_glassbox(A, d, t, r, o) { SFX.impact_box(A, d, t, r, o); A.tone(d, 'sine', 2600 + Math.random() * 800, t, 0.05, { peak: 0.08 }); },
  impact_plastic(A, d, t) { A.noise(d, t, 0.04, { type: 'bandpass', f: 1200, q: 2, peak: 0.4 }); A.tone(d, 'square', 520, t, 0.03, { f1: 380, peak: 0.08 }); },
  impact_wood(A, d, t) { A.tone(d, 'triangle', 240, t, 0.07, { f1: 160, peak: 0.4 }); A.noise(d, t, 0.04, { f: 900, q: 2, peak: 0.25 }); },
  impact_metal(A, d, t) { for (const f of [820, 1240, 1770]) A.tone(d, 'sine', f, t, 0.22, { peak: 0.09, rel: 0.2 }); A.noise(d, t, 0.03, { f: 3000, peak: 0.2 }); },
  impact_thud(A, d, t) { A.tone(d, 'sine', 120, t, 0.08, { f1: 60, peak: 0.5 }); },
  impact_soft(A, d, t) { A.noise(d, t, 0.06, { type: 'lowpass', f: 500, peak: 0.4 }); },
  impact_chicken(A, d, t) { SFX.cluck(A, d, t); },
  ding(A, d, t, r) { A.tone(d, 'sine', 1318 * r, t, 0.12, { peak: 0.28, rel: 0.25 }); A.tone(d, 'sine', 1760 * r, t + 0.07, 0.2, { peak: 0.25, rel: 0.35 }); A.tone(d, 'triangle', 2637 * r, t + 0.07, 0.1, { peak: 0.06, rel: 0.2 }); },
  coin(A, d, t) { A.tone(d, 'square', 988, t, 0.06, { peak: 0.12 }); A.tone(d, 'square', 1319, t + 0.06, 0.18, { peak: 0.12, rel: 0.15 }); },
  buzz(A, d, t) { A.tone(d, 'sawtooth', 110, t, 0.3, { peak: 0.25 }); A.tone(d, 'square', 116, t, 0.3, { peak: 0.12 }); },
  boom(A, d, t) {
    A.tone(d, 'sine', 90, t, 0.6, { f1: 28, peak: 1.0, a: 0.002, rel: 0.4 });
    A.noise(d, t, 0.9, { type: 'lowpass', f: 2400, f1: 200, peak: 0.9, rel: 0.5 });
    A.noise(d, t, 0.15, { type: 'highpass', f: 3000, peak: 0.4 });
  },
  boom_muffled(A, d, t) { A.tone(d, 'sine', 70, t, 0.4, { f1: 30, peak: 0.9 }); A.noise(d, t, 0.5, { type: 'lowpass', f: 400, f1: 120, peak: 0.6 }); A.tone(d, 'sine', 300, t + 0.25, 0.2, { f1: 900, peak: 0.15, vib: 60, vibRate: 25 }); },
  shatter(A, d, t) {
    A.noise(d, t, 0.35, { type: 'highpass', f: 2500, peak: 0.45, rel: 0.25 });
    for (let i = 0; i < 9; i++) A.tone(d, 'sine', 2500 + Math.random() * 4000, t + Math.random() * 0.18, 0.06, { peak: 0.07, rel: 0.1 });
  },
  tick(A, d, t, r) { A.tone(d, 'square', 2200 * r, t, 0.012, { peak: 0.18, rel: 0.01 }); },
  cluck(A, d, t) {
    const b = 600 + Math.random() * 200;
    A.vox(d, t, 0.06, { f0: b, f1: b * 1.3, formants: [[1100, 1], [2400, 0.7]], peak: 0.4, q: 5 });
    A.vox(d, t + 0.09, 0.05, { f0: b * 1.1, f1: b * 0.9, formants: [[1100, 1], [2400, 0.7]], peak: 0.35, q: 5 });
    A.vox(d, t + 0.17, 0.16, { f0: b * 1.4, f1: b * 0.8, formants: [[1000, 1], [2200, 0.6]], peak: 0.4, q: 5, vib: 40, vibRate: 18 });
  },
  rooster(A, d, t) {
    A.vox(d, t, 0.18, { f0: 520, f1: 700, formants: [[900, 1], [2200, 0.6]], peak: 0.45, q: 5 });
    A.vox(d, t + 0.2, 0.14, { f0: 700, f1: 650, formants: [[900, 1], [2200, 0.6]], peak: 0.45, q: 5 });
    A.vox(d, t + 0.36, 0.7, { f0: 820, f1: 560, formants: [[1000, 1], [2400, 0.6]], peak: 0.5, q: 5, vib: 30, vibRate: 9 });
  },
  baa(A, d, t) { A.vox(d, t, 0.6, { f0: 260, f1: 240, formants: [[520, 1], [1850, 0.7], [2600, 0.3]], peak: 0.4, vib: 35, vibRate: 8, q: 8 }); },
  beep(A, d, t) { A.tone(d, 'square', 1450, t, 0.18, { peak: 0.13, a: 0.002, rel: 0.01 }); },
  horn_small(A, d, t) { A.tone(d, 'square', 470, t, 0.25, { peak: 0.18 }); A.tone(d, 'square', 590, t, 0.25, { peak: 0.14 }); },
  truck_horn(A, d, t) {
    for (const [f, dt] of [[220, 0], [277, 0], [220, 0.45], [277, 0.45]]) A.tone(d, 'sawtooth', f, t + dt, 0.35, { peak: 0.16, a: 0.02, rel: 0.05 });
  },
  truck_engine(A, d, t) {
    A.tone(d, 'sawtooth', 38, t, 3.6, { f1: 90, peak: 0.25, a: 0.3, rel: 0.6, curve: 'lin', vib: 5, vibRate: 13 });
    A.noise(d, t, 3.6, { type: 'lowpass', f: 200, f1: 600, peak: 0.25, a: 0.3, rel: 0.6 });
  },
  alarm(A, d, t) { for (let i = 0; i < 4; i++) A.tone(d, 'square', 880, t + i * 0.32, 0.16, { f1: 660, peak: 0.16, curve: 'lin' }); },
  bonk(A, d, t) { A.tone(d, 'sine', 700, t, 0.12, { f1: 180, peak: 0.45 }); A.tone(d, 'square', 350, t, 0.05, { f1: 120, peak: 0.12 }); },
  whistle(A, d, t) { A.tone(d, 'sine', 2600, t, 0.35, { peak: 0.3, vib: 140, vibRate: 32 }); A.noise(d, t, 0.35, { type: 'bandpass', f: 2600, q: 4, peak: 0.08 }); },
  whistle_long(A, d, t) { A.tone(d, 'sine', 2500, t, 0.9, { peak: 0.3, vib: 130, vibRate: 30 }); A.noise(d, t, 0.9, { type: 'bandpass', f: 2500, q: 4, peak: 0.07 }); },
  count(A, d, t) { A.tone(d, 'square', 660, t, 0.1, { peak: 0.15, rel: 0.08 }); },
  clocktick(A, d, t) { A.tone(d, 'square', 1600, t, 0.015, { peak: 0.2 }); A.tone(d, 'sine', 800, t, 0.03, { peak: 0.15 }); },
  poof(A, d, t) { A.noise(d, t, 0.25, { type: 'bandpass', f: 800, f1: 300, q: 1, peak: 0.4 }); },
  // UI
  click(A, d, t) { A.tone(d, 'square', 900, t, 0.02, { f1: 700, peak: 0.12 }); A.noise(d, t, 0.015, { f: 3000, peak: 0.1 }); },
  hover(A, d, t) { A.tone(d, 'sine', 1200, t, 0.02, { peak: 0.05 }); },
  stamp(A, d, t) { A.tone(d, 'sine', 160, t, 0.12, { f1: 60, peak: 0.8 }); A.noise(d, t, 0.08, { type: 'lowpass', f: 1500, peak: 0.6 }); },
  print(A, d, t) { for (let i = 0; i < 6; i++) A.noise(d, t + i * 0.045, 0.02, { type: 'bandpass', f: 2200, q: 3, peak: 0.12 }); },
  paper(A, d, t) { A.noise(d, t, 0.18, { type: 'bandpass', f: 3000, f1: 1500, q: 0.8, peak: 0.18 }); },
  join(A, d, t) { [523, 659, 784].forEach((f, i) => A.tone(d, 'square', f, t + i * 0.06, 0.08, { peak: 0.1 })); },
  leave(A, d, t) { [784, 659, 523].forEach((f, i) => A.tone(d, 'square', f, t + i * 0.06, 0.08, { peak: 0.1 })); },
  ready(A, d, t) { A.tone(d, 'sine', 880, t, 0.08, { peak: 0.2 }); A.tone(d, 'sine', 1320, t + 0.08, 0.15, { peak: 0.2, rel: 0.2 }); },
  error(A, d, t) { A.tone(d, 'square', 200, t, 0.12, { peak: 0.15 }); A.tone(d, 'square', 150, t + 0.13, 0.15, { peak: 0.15 }); },
  doorbell(A, d, t) { A.tone(d, 'sine', 659, t, 0.4, { peak: 0.25, rel: 0.4 }); A.tone(d, 'sine', 523, t + 0.35, 0.6, { peak: 0.25, rel: 0.6 }); },
  register(A, d, t) { A.noise(d, t, 0.05, { f: 2500, q: 2, peak: 0.3 }); A.tone(d, 'sine', 2093, t + 0.06, 0.4, { peak: 0.2, rel: 0.5 }); A.tone(d, 'sine', 2637, t + 0.06, 0.4, { peak: 0.12, rel: 0.5 }); },
  splat(A, d, t) { A.noise(d, t, 0.15, { type: 'lowpass', f: 900, f1: 200, peak: 0.6 }); A.tone(d, 'sine', 300, t, 0.1, { f1: 80, peak: 0.3 }); },
  flap(A, d, t) { for (let i = 0; i < 4; i++) A.noise(d, t + i * 0.05, 0.035, { type: 'bandpass', f: 700, q: 1, peak: 0.25 }); },
  coo(A, d, t) { A.vox(d, t, 0.35, { f0: 320, f1: 260, formants: [[400, 1], [800, 0.4]], peak: 0.35, vib: 25, vibRate: 9, q: 6 }); },
  stomp(A, d, t) { A.tone(d, 'sine', 70, t, 0.35, { f1: 30, peak: 1 }); A.noise(d, t, 0.3, { type: 'lowpass', f: 800, f1: 100, peak: 0.7 }); },
  laser(A, d, t) { A.tone(d, 'sawtooth', 1800, t, 0.25, { f1: 200, peak: 0.2 }); },
  glitch(A, d, t) { for (let i = 0; i < 6; i++) A.tone(d, 'square', 200 + Math.random() * 2000, t + i * 0.03, 0.025, { peak: 0.12 }); },
  fax(A, d, t) { [1100, 2100, 1650, 980].forEach((f, i) => A.tone(d, 'square', f, t + i * 0.12, 0.11, { peak: 0.1 })); A.noise(d, t + 0.5, 0.4, { type: 'bandpass', f: 1800, q: 1, peak: 0.15 }); },
  cannon(A, d, t) { A.tone(d, 'sine', 120, t, 0.3, { f1: 40, peak: 0.9 }); A.noise(d, t, 0.4, { type: 'lowpass', f: 3000, f1: 300, peak: 0.7 }); },
  sadtrombone(A, d, t) { [[466, 0], [440, 0.45], [415, 0.9]].forEach(([f, dt]) => INST.wah(A, d, t + dt, Math.round(69 + 12 * Math.log2(f / 440)), 0.42, 0.35)); INST.wah(A, d, t + 1.35, 67, 1.4, 0.35); },
};

// ───────────────── 목소리 ─────────────────
const GENERIC = {
  oof(A, d, t, p) { A.vox(d, t, 0.13, { f0: 170 * p, f1: 120 * p, formants: [[450, 1], [850, 0.5], [2400, 0.2]], peak: 0.55 }); },
  scream(A, d, t, p) { A.vox(d, t, 0.95, { f0: 420 * p, f1: 210 * p, formants: [[850, 1], [1250, 0.7], [2800, 0.3]], peak: 0.5, vib: 18 * p, vibRate: 7, rel: 0.15, noiseAmt: 0.04 }); },
  yell(A, d, t, p) { A.vox(d, t, 0.32, { f0: 230 * p, f1: 340 * p, formants: [[800, 1], [1200, 0.6], [2600, 0.25]], peak: 0.5 }); },
  yelp(A, d, t, p) { A.vox(d, t, 0.18, { f0: 260 * p, f1: 460 * p, formants: [[600, 1], [1000, 0.6], [2500, 0.25]], peak: 0.5 }); },
  laugh(A, d, t, p) { for (let i = 0; i < 4; i++) A.vox(d, t + i * 0.13, 0.08, { f0: (300 - i * 15) * p, formants: [[750, 1], [1200, 0.5]], peak: 0.4 }); },
  sigh(A, d, t, p) { A.vox(d, t, 0.6, { f0: 160 * p, f1: 110 * p, formants: [[600, 1], [1000, 0.4]], peak: 0.25, noiseAmt: 0.15 }); },
};

const VOICES = {
  // 기차 기적
  chichi: {
    pitch: 1.05,
    honk(A, d, t) {
      for (const [f, dt] of [[392, 0], [494, 0], [587, 0]]) A.tone(d, 'sawtooth', f * 0.97, t + dt, 0.62, { f1: f, peak: 0.07, a: 0.04, rel: 0.12, curve: 'lin', vib: 4, vibRate: 5 });
      A.noise(d, t, 0.62, { type: 'bandpass', f: 1600, q: 2, peak: 0.1, a: 0.04 });
    },
  },
  // 오리
  jeong: {
    pitch: 1.2,
    honk(A, d, t) {
      A.vox(d, t, 0.16, { f0: 640, f1: 420, formants: [[1050, 1], [2300, 0.6], [3300, 0.3]], peak: 0.5, q: 4 });
      A.vox(d, t + 0.2, 0.12, { f0: 600, f1: 410, formants: [[1050, 1], [2300, 0.6]], peak: 0.4, q: 4 });
    },
  },
  // 삐- (방송 검열음)
  jw: {
    pitch: 0.85,
    honk(A, d, t) { A.tone(d, 'sine', 1000, t, 0.55, { peak: 0.28, a: 0.002, rel: 0.005 }); },
  },
  // 꿀꿀
  pig: {
    pitch: 0.9,
    honk(A, d, t) {
      for (const dt of [0, 0.17]) {
        A.vox(d, t + dt, 0.12, { f0: 150, f1: 115, formants: [[520, 1], [950, 0.7], [2200, 0.2]], peak: 0.6, q: 4, vib: 30, vibRate: 40, noiseAmt: 0.05 });
        A.noise(d, t + dt, 0.1, { type: 'bandpass', f: 700, q: 1.5, peak: 0.15 });
      }
    },
  },
  // 메에에
  yang: {
    pitch: 1.15,
    honk(A, d, t) {
      A.vox(d, t, 0.7, { f0: 330, f1: 300, formants: [[520, 1], [1850, 0.7], [2600, 0.3]], peak: 0.45, vib: 40, vibRate: 8.5, q: 8, glide: 'lin' });
    },
  },
};
