// 녹음된 무료 음원 재생 (Freesound CC0, Kenney CC0, Kevin MacLeod CC BY 4.0). 출처는 CREDITS.md
const VOL_KEY = 'mwm.vol';
const BASE = (import.meta.env && import.meta.env.BASE_URL) || './';

// 소리별 기본 볼륨, 음높이 흔들림
const SFX = {
  step: [0.32, 0.18], step_grass: [0.3, 0.18], jump: [0.45, 0.1], dive: [0.55, 0.12], grab: [0.55, 0.15], grabheavy: [0.55, 0.1],
  place: [0.5, 0.1], throw: [0.55, 0.12], getup: [0.4, 0.15],
  impact_box: [0.6, 0.18], impact_glassbox: [0.55, 0.12], impact_plastic: [0.5, 0.15], impact_wood: [0.55, 0.15], impact_metal: [0.5, 0.12],
  impact_thud: [0.65, 0.12], impact_soft: [0.5, 0.15], impact_chicken: [0.5, 0.12],
  ding: [0.55, 0.04], coin: [0.5, 0.08], buzz: [0.5, 0.03], boom: [1.0, 0.08], boom_muffled: [0.9, 0.08], shatter: [0.75, 0.08],
  tick: [0.45, 0.02], cluck: [0.55, 0.12], rooster: [0.7, 0.04], baa: [0.6, 0.08], beep: [0.35, 0], horn_small: [0.5, 0.03],
  truck_horn: [0.7, 0], truck_engine: [0.6, 0], alarm: [0.5, 0], bonk: [0.65, 0.1], whistle: [0.6, 0.02], whistle_long: [0.65, 0],
  count: [0.5, 0], clocktick: [0.45, 0], poof: [0.5, 0.12], click: [0.45, 0.05], hover: [0.25, 0.05], stamp: [0.8, 0.05],
  print: [0.45, 0.08], paper: [0.45, 0.1], join: [0.5, 0], leave: [0.45, 0], ready: [0.5, 0], error: [0.5, 0], doorbell: [0.55, 0],
  register: [0.6, 0.03], splat: [0.6, 0.12], flap: [0.5, 0.12], coo: [0.55, 0.06], stomp: [0.95, 0.05], laser: [0.7, 0],
  glitch: [0.5, 0.1], fax: [0.55, 0], cannon: [0.9, 0.04], cheer: [0.55, 0], clown: [0.6, 0.05],
  fart: [0.8, 0.12], squeak: [0.6, 0.1], splash: [0.75, 0.08], gulp: [0.55, 0.06], canopen: [0.55, 0.05], buy: [0.6, 0.02],
  airhorn: [0.75, 0.03], slip: [0.6, 0.1], peel: [0.55, 0.1], equip: [0.5, 0.1],
};
// 캐릭터별 목소리 높낮이 (사람 목소리에만)
const PITCH = { chichi: 1.0, jeong: 1.16, jw: 0.88, pig: 0.84, yang: 1.08 };
const MUSIC = ['title', 'lobby', 'trot', 'store', 'farm', 'boss'];

export class AudioEngine {
  constructor() {
    this.ac = null;
    this.ready = false;
    const saved = JSON.parse(localStorage.getItem(VOL_KEY) || '{}');
    this.vol = { master: saved.master ?? 0.8, music: saved.music ?? 0.5, sfx: saved.sfx ?? 0.9 };
    this.listener = { x: 0, z: 0 };
    this.raw = {};
    this.buf = {};
    this.lastPlay = {};
    this.lastVariant = {};
    this.active = 0;
    this.tracks = {};
    this.cur = null;
    this.pendingSong = null;
    this.loading = null;
  }

  // 부팅 때 파일만 미리 받아둠 (디코딩은 첫 입력 뒤)
  preload(onProgress) {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      let index = {};
      try { index = await (await fetch(`${BASE}assets/sfx/index.json`)).json(); } catch (e) { return; }
      const jobs = [];
      for (const [name, n] of Object.entries(index)) {
        this.raw[name] = new Array(n);
        for (let i = 0; i < n; i++) {
          jobs.push(fetch(`${BASE}assets/sfx/${name}_${i}.mp3`).then((r) => r.arrayBuffer()).then((ab) => { this.raw[name][i] = ab; }).catch(() => {}));
        }
      }
      let done = 0;
      await Promise.all(jobs.map((j) => j.then(() => { done++; onProgress && onProgress(done / jobs.length); })));
    })();
    return this.loading;
  }

  unlock() {
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ac = new AC({ latencyHint: 'interactive' });
    this.ac = ac;
    this.master = ac.createGain();
    this.comp = ac.createDynamicsCompressor();
    this.comp.threshold.value = -10; this.comp.ratio.value = 3; this.comp.attack.value = 0.004; this.comp.release.value = 0.25;
    this.master.connect(this.comp).connect(ac.destination);
    this.musicBus = ac.createGain(); this.musicBus.connect(this.master);
    this.sfxBus = ac.createGain(); this.sfxBus.connect(this.master);
    this.applyVolume();
    this.ready = true;
    (this.loading || this.preload()).then(() => this.decodeAll());
    if (this.pendingSong) { const s = this.pendingSong; this.pendingSong = null; this.music(s); }
  }

  async decodeAll() {
    const ac = this.ac;
    const jobs = [];
    for (const [name, list] of Object.entries(this.raw)) {
      this.buf[name] = this.buf[name] || [];
      list.forEach((ab, i) => {
        if (!ab) return;
        jobs.push(new Promise((res) => {
          ac.decodeAudioData(ab.slice(0), (b) => { this.buf[name][i] = b; res(); }, () => res());
        }));
      });
    }
    await Promise.all(jobs);
  }

  setVolume(k, v) { this.vol[k] = v; localStorage.setItem(VOL_KEY, JSON.stringify(this.vol)); this.applyVolume(); }
  applyVolume() {
    if (!this.ac) return;
    this.master.gain.value = this.vol.master;
    this.musicBus.gain.value = this.vol.music;
    this.sfxBus.gain.value = this.vol.sfx;
  }
  setListener(x, z) { this.listener.x = x; this.listener.z = z; }

  spatial(pos, vol = 1) {
    if (!pos) return { pan: 0, vol };
    const dx = pos.x - this.listener.x, dz = pos.z - this.listener.z;
    const pan = Math.max(-0.75, Math.min(0.75, dx / 14));
    return { pan, vol: vol / (1 + Math.hypot(dx, dz) * 0.03) };
  }

  play(name, { vol = 1, rate = 1, pitchVar = 0, pan = 0, bus = null } = {}) {
    const list = this.buf[name];
    if (!list || !list.length || this.active > 40) return null;
    const ok = list.filter(Boolean);
    if (!ok.length) return null;
    let idx = (Math.random() * ok.length) | 0;
    if (ok.length > 1 && idx === this.lastVariant[name]) idx = (idx + 1) % ok.length;
    this.lastVariant[name] = idx;
    const ac = this.ac;
    const s = ac.createBufferSource();
    s.buffer = ok[idx];
    s.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * pitchVar);
    const g = ac.createGain();
    g.gain.value = vol;
    const p = ac.createStereoPanner();
    p.pan.value = pan;
    s.connect(g).connect(p).connect(bus || this.sfxBus);
    s.start();
    this.active++;
    s.onended = () => { this.active--; s.disconnect(); g.disconnect(); p.disconnect(); };
    return s;
  }

  sfx(name, opts = {}) {
    if (!this.ready) return;
    const now = this.ac.currentTime;
    const gap = name === 'step' || name === 'step_grass' ? 0.04 : name.startsWith('impact') ? 0.05 : 0.03;
    if (now - (this.lastPlay[name] || 0) < gap) return;
    this.lastPlay[name] = now;
    const def = SFX[name] || [0.5, 0.05];
    const sp = this.spatial(opts.pos, (opts.vol ?? 1) * def[0]);
    if (sp.vol < 0.015) return;
    this.play(name, { vol: sp.vol, rate: opts.rate || 1, pitchVar: def[1], pan: sp.pan });
  }

  voice(charId, kind, opts = {}) {
    if (!this.ready) return;
    const now = this.ac.currentTime;
    const key = charId + kind;
    if (now - (this.lastPlay[key] || 0) < 0.1) return;
    this.lastPlay[key] = now;
    const sp = this.spatial(opts.pos, opts.vol ?? 1);
    if (kind === 'honk') {
      const name = `v_${charId}_honk`;
      if (this.buf[name]) { this.play(name, { vol: sp.vol * 0.75, rate: 1, pitchVar: 0.05, pan: sp.pan }); return; }
    }
    const map = { oof: 'v_oof', scream: 'v_scream', yell: 'v_yell', yelp: 'v_yelp', laugh: 'v_laugh', baa: 'baa' };
    const name = map[kind];
    if (!name) return;
    const pitch = kind === 'baa' ? 1 : (PITCH[charId] || 1);
    this.play(name, { vol: sp.vol * (kind === 'scream' ? 0.75 : 0.65), rate: pitch, pitchVar: 0.06, pan: sp.pan });
  }

  // ───── 음악: 긴 곡은 스트리밍, 결과 징글은 효과음처럼 ─────
  music(name) {
    if (!this.ready) { this.pendingSong = name; return; }
    if (this.cur && this.cur.name === name) return;
    this.fadeOutCurrent();
    if (name === 'win' || name === 'lose') {
      this.cur = { name };
      this.play(name === 'win' ? 'jingle_win' : 'jingle_lose', { vol: 0.8, bus: this.musicBus });
      if (name === 'win') setTimeout(() => this.play('cheer', { vol: 0.45 }), 250);
      return;
    }
    if (!MUSIC.includes(name)) { this.cur = null; return; }
    let t = this.tracks[name];
    if (!t) {
      const el = new Audio(`${BASE}assets/music/${name}.mp3`);
      el.loop = true;
      el.preload = 'auto';
      el.crossOrigin = 'anonymous';
      const src = this.ac.createMediaElementSource(el);
      const g = this.ac.createGain();
      g.gain.value = 0;
      src.connect(g).connect(this.musicBus);
      t = this.tracks[name] = { name, el, g };
    }
    t.el.currentTime = 0;
    const now = this.ac.currentTime;
    t.g.gain.cancelScheduledValues(now);
    t.g.gain.setValueAtTime(0, now);
    t.g.gain.linearRampToValueAtTime(0.9, now + 0.8);
    const p = t.el.play();
    if (p && p.catch) p.catch(() => {});
    this.cur = t;
  }

  fadeOutCurrent() {
    const t = this.cur;
    if (!t || !t.el) { this.cur = null; return; }
    const now = this.ac.currentTime;
    t.g.gain.cancelScheduledValues(now);
    t.g.gain.setValueAtTime(t.g.gain.value, now);
    t.g.gain.linearRampToValueAtTime(0, now + 0.7);
    const el = t.el;
    setTimeout(() => { if (this.cur !== t) el.pause(); }, 800);
    this.cur = null;
  }
}
