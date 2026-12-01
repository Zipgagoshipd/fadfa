import '@fontsource/black-han-sans/400.css';
import '@fontsource/jua/400.css';
import '@fontsource/do-hyeon/400.css';
import '@fontsource/nanum-gothic-coding/400.css';
import '@fontsource/nanum-gothic-coding/700.css';
import '@fontsource/gaegu/400.css';
import './style.css';
import './ui/screens.css';
import { Renderer } from './engine/renderer.js';
import { Assets } from './engine/assets.js';
import { InputManager } from './engine/input.js';
import { FX } from './engine/fx.js';
import { AudioEngine } from './engine/audio.js';
import { initPhysics } from './game/physics.js';
import { Session } from './game/session.js';
import { Hud } from './ui/hud.js';
import { App } from './app.js';
import { detectDevice, lockGestures, device } from './engine/device.js';
import { TouchControls } from './ui/touch.js';
import './ui/touch.css';
import { Bot } from './dev/bot.js';
import { CHARACTERS } from './config.js';

const app = {};
window.__app = app;

async function boot() {
  const root = document.getElementById('app');
  const loading = document.getElementById('loading');
  const bar = loading.querySelector('.fill');
  const q = new URLSearchParams(location.search);
  if (q.get('q')) localStorage.setItem('mwm.quality', q.get('q'));
  detectDevice();
  lockGestures();
  app.device = device;
  const renderer = new Renderer(root);
  const overlay = document.createElement('div');
  overlay.className = 'overlay3d';
  root.appendChild(overlay);
  app.renderer = renderer;
  app.assets = new Assets();
  app.input = new InputManager();
  app.audio = new AudioEngine();
  const unlock = () => app.audio.unlock();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('touchend', unlock);
  window.addEventListener('keydown', unlock);
  app.fx = new FX(renderer.scene, overlay, renderer.camera);
  app.ctx = { scene: renderer.scene, camera: renderer.camera, assets: app.assets, audio: app.audio, fx: app.fx, overlay, renderer };
  app.hud = new Hud(root, app);
  app.ctx.hud = app.hud;
  app.touch = new TouchControls(app);
  app.input.touch = app.touch;
  let pa = 0, pb = 0;
  const prog = () => { bar.style.transform = `scaleX(${pa * 0.75 + pb * 0.25})`; };
  await Promise.all([app.assets.load((k) => { pa = k; prog(); }), app.audio.preload((k) => { pb = k; prog(); }), initPhysics()]);
  app.assets.renderPortraits();
  loading.classList.add('done');
  setTimeout(() => loading.remove(), 600);

  const ctl = new App(app);
  app.ctl = ctl;
  if (q.get('dev')) {
    // 개발용: 바로 스테이지 시작 (봇 포함)
    const n = +(q.get('n') || 1);
    const roster = [];
    for (let i = 0; i < n; i++) {
      const bot = i > 0 || q.get('bots');
      const kit = q.get('kit') ? { kind: q.get('kit').split(',')[i % q.get('kit').split(',').length], n: 5 } : null;
      const cos = q.get('cos') ? Object.fromEntries(q.get('cos').split(',').map((x) => x.split(':'))) : null;
      roster.push({ slot: i, charId: CHARACTERS[i].id, name: CHARACTERS[i].name, local: !bot, device: device.touch ? 'touch' : 'kbA', bot: bot ? new Bot(i + 1) : null, kit, cos });
    }
    ctl.state = 'game';
    ctl.session = new Session(app, 'host', null);
    app.session = ctl.session;
    ctl.session.onResults = (res) => ctl.onResults(res);
    ctl.stageIdx = Math.max(0, ['parcel', 'store', 'farm', 'boss'].indexOf(q.get('dev')));
    app.stageIndex = ctl.stageIdx;
    ctl.session.startStage(q.get('dev'), roster, 12345);
    if (q.get('skip')) ctl.session.setPhase('play');
    if (q.get('t')) ctl.session.logic.time = +q.get('t');
  } else if (q.get('join')) {
    ctl.toTitle();
    ctl.toJoin();
    setTimeout(() => {
      const inp = document.querySelector('.join-scr .code');
      if (inp) { inp.value = q.get('join').toUpperCase().slice(0, 4); inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); }
    }, 200);
  } else ctl.toTitle();
  if (q.get('speed')) app.timeScale = +q.get('speed');

  let last = performance.now();
  let fpsAcc = 0, fpsN = 0;
  function frame(now) {
    const raw = Math.max(0, (now - last) / 1000);
    const dt = Math.min(0.1, raw) * (app.timeScale || 1);
    last = now;
    fpsAcc += raw; fpsN++;
    renderer.perfTick(raw);
    if (fpsAcc > 1) { window.__fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; }
    app.input.poll();
    ctl.update(dt);
    const ct = app.session ? app.session.view.camRig.target : null;
    if (ct) app.audio.setListener(ct.x, ct.z); else app.audio.setListener(0, 0);
    if (!app.session) app.fx.update(dt, renderer.camera);
    renderer.render(dt);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  // 방장이 다른 탭을 보고 있어도 게임이 멈추지 않게: 숨겨진 동안은 워커 타이머로 진행
  try {
    const w = new Worker(URL.createObjectURL(new Blob(['setInterval(() => postMessage(0), 50);'], { type: 'text/javascript' })));
    let hiddenLast = performance.now();
    w.onmessage = () => {
      const now = performance.now();
      if (!document.hidden) { hiddenLast = now; return; }
      const dt = Math.min(0.1, (now - hiddenLast) / 1000);
      hiddenLast = now;
      if (app.session && app.session.role === 'host' && app.session.net) { app.input.poll(); ctl.update(dt); }
    };
  } catch (e) { /* 워커 못 쓰는 환경 */ }
  window.__ready = true;
}

boot().catch((e) => {
  console.error(e);
  const l = document.getElementById('loading');
  if (l) l.querySelector('.msg').textContent = '불러오기 실패. 새로고침 해보세요.';
});
