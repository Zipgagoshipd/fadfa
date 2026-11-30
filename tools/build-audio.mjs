// 받아둔 무료 음원(Freesound CC0, Kenney CC0, Kevin MacLeod CC BY 4.0)을 게임용으로 다듬는다.
// 사용: node tools/build-audio.mjs <원본폴더>
// 원본폴더 구조: fs/, fs2/ (Freesound 미리듣기 mp3), kenney/x_<팩>/Audio/, music/
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const srcRoot = process.argv[2];
if (!srcRoot) { console.error('원본 폴더를 지정하세요'); process.exit(1); }
const manifest = JSON.parse(fs.readFileSync(new URL('./audio-manifest.json', import.meta.url), 'utf8'));
const outSfx = path.resolve('public/assets/sfx');
const outMusic = path.resolve('public/assets/music');
fs.mkdirSync(outSfx, { recursive: true });
fs.mkdirSync(outMusic, { recursive: true });

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr.slice(-400));
  return r.stderr;
};

const index = {};
for (const [name, list] of Object.entries(manifest.sfx)) {
  index[name] = list.length;
  list.forEach((e, i) => {
    const src = path.join(srcRoot, e.src);
    const out = path.join(outSfx, `${name}_${i}.mp3`);
    const parts = ['silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.01'];
    if (e.af) parts.push(e.af);
    if (e.dur) parts.push(`atrim=0:${e.dur}`, `afade=t=out:st=${Math.max(0, e.dur - 0.08).toFixed(2)}:d=0.08`);
    const chain = parts.join(',');
    const ss = e.start ? ['-ss', String(e.start)] : [];
    const log = ff([...ss, '-i', src, '-af', chain + ',volumedetect', '-f', 'null', '-']);
    const m = /max_volume:\s*(-?[\d.]+) dB/.exec(log);
    const gain = -1.0 - (m ? +m[1] : 0);
    ff(['-y', '-loglevel', 'error', ...ss, '-i', src, '-af', `${chain},volume=${gain.toFixed(2)}dB`, '-ac', '1', '-ar', '44100', '-b:a', '96k', out]);
  });
}

for (const [name, e] of Object.entries(manifest.music)) {
  const src = path.join(srcRoot, e.src);
  const out = path.join(outMusic, `${name}.mp3`);
  ff(['-y', '-loglevel', 'error', '-i', src, '-af', 'loudnorm=I=-17:TP=-1.5:LRA=11', '-ac', '2', '-ar', '44100', '-b:a', '112k', out]);
}
fs.writeFileSync(path.join(outSfx, 'index.json'), JSON.stringify(index));
console.log('sfx', Object.keys(index).length, 'music', Object.keys(manifest.music).length);
