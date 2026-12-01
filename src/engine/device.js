// 휴대폰/태블릿 판별. 터치 전용 기기면 body에 touch, phone|tablet 클래스.
export const device = { touch: false, phone: false, tablet: false, mode: 'auto' };
const KEY = 'mwm.touch';

export function detectDevice() {
  const q = new URLSearchParams(location.search);
  const forced = q.get('touch') ?? localStorage.getItem(KEY);
  device.mode = forced === '1' ? 'on' : forced === '0' ? 'off' : 'auto';
  const tp = navigator.maxTouchPoints || 0;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const anyFine = matchMedia('(any-pointer: fine)').matches;
  const ua = navigator.userAgent || '';
  const mobileUA = /Android|iPhone|iPad|iPod|Mobile|Silk|Kindle|SamsungBrowser/i.test(ua) || (/Macintosh/.test(ua) && tp > 1);
  let touch = (tp > 0 && coarse && !anyFine) || (mobileUA && tp > 0);
  if (device.mode === 'on') touch = true;
  if (device.mode === 'off') touch = false;
  const minSide = Math.min(screen.width || innerWidth, screen.height || innerHeight);
  device.touch = touch;
  device.phone = touch && minSide < 600;
  device.tablet = touch && !device.phone;
  const b = document.body.classList;
  b.toggle('touch', device.touch);
  b.toggle('phone', device.phone);
  b.toggle('tablet', device.tablet);
  return device;
}

export function setTouchMode(mode) {
  if (mode === 'auto') localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, mode === 'on' ? '1' : '0');
  detectDevice();
}

// 브라우저 기본 제스처(핀치 확대, 당겨서 새로고침, 길게 눌러 메뉴) 막기
export function lockGestures() {
  const stop = (e) => e.preventDefault();
  document.addEventListener('gesturestart', stop, { passive: false });
  document.addEventListener('gesturechange', stop, { passive: false });
  document.addEventListener('contextmenu', (e) => { if (device.touch) e.preventDefault(); });
  document.addEventListener('touchmove', (e) => {
    if (!device.touch) return;
    const t = e.target;
    if (t && t.closest && t.closest('.scrollable, input, textarea, .rc-inner, .slip, .modal .panel')) return;
    e.preventDefault();
  }, { passive: false });
  let lastTap = 0;
  document.addEventListener('touchend', (e) => {
    const now = performance.now();
    if (now - lastTap < 300 && !(e.target && e.target.closest && e.target.closest('input'))) e.preventDefault();
    lastTap = now;
  }, { passive: false });
}

export function canFullscreen() {
  const el = document.documentElement;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
}
export function toggleFullscreen() {
  const d = document;
  if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
  else {
    const el = d.documentElement;
    const p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' });
    if (p && p.then) p.then(() => { try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* 지원 안 함 */ } }).catch(() => {});
  }
}
