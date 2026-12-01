import { formatWon } from '../util/math.js';
import { CHAR_BY_ID } from '../config.js';

const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

export class Hud {
  constructor(root, app) {
    this.app = app;
    this.root = el('div', 'hud hidden');
    root.appendChild(this.root);
    this.root.innerHTML = `
      <div class="hud-stage"><span class="day"></span><b class="name"></b></div>
      <div class="hud-clock">
        <div class="lcd"><span class="time">22:00</span></div>
        <div class="bar"><i></i></div>
        <div class="goal"><span class="lbl"></span><b class="cur">0</b><span class="sep">/</span><span class="max">0</span><span class="unit"></span></div>
        <div class="goalbar"><i></i></div>
      </div>
      <div class="hud-money"><span class="won">0</span><span class="u">원</span></div>
      <div class="hud-boss"><div class="nm">사장님 멘탈</div><div class="bar"><i></i><b></b></div></div>
      <div class="hud-banner"></div>
      <div class="hud-count"></div>
      <div class="hud-intro">
        <div class="card"><div class="day"></div><div class="title"></div><div class="sub"></div></div>
        <div class="phone"><div class="from">사장님</div><div class="msg"></div><div class="when">방금</div></div>
      </div>
      <div class="hud-roster"></div>
    `;
    this.q = (s) => this.root.querySelector(s);
    this.lastMoney = 0;
    this.bannerT = 0;
    this.countT = 0;
  }

  show(on) {
    this.root.classList.toggle('hidden', !on);
    if (!on) document.body.classList.remove('phase-results');
  }

  setStage(stage, roster) {
    this.show(true);
    this.stage = stage;
    const idx = (this.app.stageIndex ?? 0) + 1;
    this.q('.hud-stage .day').textContent = `${idx}일차`;
    this.q('.hud-stage .name').textContent = stage.title;
    this.q('.hud-intro .day').textContent = `${idx}일차`;
    this.q('.hud-intro .title').textContent = stage.title;
    this.q('.hud-intro .sub').textContent = stage.sub || '';
    this.q('.hud-intro .msg').textContent = stage.boss || '';
    this.q('.hud-money .won').textContent = '0';
    this.lastMoney = 0;
    const r = this.q('.hud-roster');
    r.innerHTML = '';
    for (const p of roster) {
      const c = CHAR_BY_ID[p.charId];
      const d = el('div', 'chip');
      d.style.setProperty('--c', c.color);
      const img = this.app.assets.portraits[p.charId];
      d.innerHTML = `${img ? `<img src="${img}" alt="">` : ''}<span>${c.name}</span>`;
      r.appendChild(d);
    }
    this.root.classList.remove('urgent');
  }

  phase(ev, stage) {
    const intro = this.q('.hud-intro');
    if (ev.ph === 'intro') {
      intro.classList.remove('out');
      intro.classList.add('on');
      this.root.classList.add('intro');
    } else {
      if (intro.classList.contains('on')) { intro.classList.add('out'); setTimeout(() => intro.classList.remove('on', 'out'), 500); }
      this.root.classList.remove('intro');
    }
    if (ev.ph === 'count') this.countdown();
    if (ev.ph === 'end') this.bigText('퇴근', 'end');
    if (ev.ph === 'results') this.root.classList.add('results');
    else this.root.classList.remove('results');
    document.body.classList.toggle('phase-results', ev.ph === 'results');
  }

  countdown() {
    const c = this.q('.hud-count');
    const seq = ['3', '2', '1', '출근'];
    seq.forEach((s, i) => setTimeout(() => {
      c.textContent = s;
      c.className = 'hud-count pop' + (i === 3 ? ' go' : '');
      void c.offsetWidth;
      c.classList.add('anim');
      if (this.app.audio) this.app.audio.sfx(i === 3 ? 'whistle' : 'count', { vol: 0.8 });
    }, i * 1000));
    setTimeout(() => { c.className = 'hud-count'; c.textContent = ''; }, 4000);
  }

  bigText(t, cls = '') {
    const c = this.q('.hud-count');
    c.textContent = t;
    c.className = 'hud-count pop ' + cls;
    void c.offsetWidth;
    c.classList.add('anim');
    if (cls === 'end' && this.app.audio) this.app.audio.sfx('whistle_long', { vol: 0.9 });
    setTimeout(() => { if (c.textContent === t) { c.className = 'hud-count'; c.textContent = ''; } }, 2200);
  }

  banner(text, cls = '') {
    const b = this.q('.hud-banner');
    b.textContent = text;
    b.className = 'hud-banner on ' + cls;
    this.bannerT = 2.6;
  }

  update(h) {
    if (h.clock) this.q('.lcd .time').textContent = h.clock;
    if (h.timeMax) {
      const k = Math.max(0, h.time / h.timeMax);
      this.q('.hud-clock .bar i').style.transform = `scaleX(${k})`;
      this.root.classList.toggle('urgent', h.time < 20 && h.phase === 'play');
      if (h.time < 10 && h.phase === 'play') {
        const sec = Math.ceil(h.time);
        if (sec !== this.lastSec && this.app.audio) this.app.audio.sfx('clocktick', { vol: 0.5 + (10 - sec) * 0.04 });
        this.lastSec = sec;
      }
    }
    this.q('.hud-clock .goal').style.display = h.goal ? '' : 'none';
    this.q('.hud-clock .goalbar').style.display = h.goal ? '' : 'none';
    if (h.goal) {
      this.q('.goal .lbl').textContent = h.goal.label;
      this.q('.goal .cur').textContent = h.goal.cur;
      this.q('.goal .max').textContent = h.goal.max;
      this.q('.goal .unit').textContent = h.goal.unit || '';
      const k = Math.min(1, h.goal.cur / Math.max(1, h.goal.max));
      this.q('.goalbar i').style.transform = `scaleX(${k})`;
      this.q('.hud-clock').classList.toggle('done', h.goal.cur >= h.goal.max);
    }
    if (h.money !== undefined && h.money !== this.lastMoney) {
      const m = this.q('.hud-money');
      m.classList.remove('up', 'down');
      void m.offsetWidth;
      m.classList.add(h.money > this.lastMoney ? 'up' : 'down');
      this.lastMoney = h.money;
      this.q('.hud-money .won').textContent = formatWon(h.money);
    }
  }

  bossBar(b) {
    const el = this.q('.hud-boss');
    if (!b || this.root.classList.contains('results')) { el.classList.remove('on'); return; }
    el.classList.add('on');
    const k = Math.max(0, b.hp / b.max);
    if (this.lastBossK !== undefined && k < this.lastBossK) { el.classList.remove('hit'); void el.offsetWidth; el.classList.add('hit'); }
    this.lastBossK = k;
    el.querySelector('.bar i').style.transform = `scaleX(${k})`;
    el.querySelector('.bar b').style.transform = `scaleX(${k})`;
    el.classList.toggle('low', k <= 0.5);
  }

  tick(dt) {
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.q('.hud-banner').classList.remove('on');
    }
  }
}
