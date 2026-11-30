// 음악 데이터. 마디마다 토큰 문자열 (기본 16분음표 16칸, res로 변경).
// 토큰: 음이름(A4, C#5, Bb3), 화음(A3+C4+E4), x(타악기), -(앞 음 늘이기), .(쉼표), 음^2 (2반음 위에서 미끄러져 내려옴)
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
function midi(tok) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(tok);
  if (!m) return null;
  return 12 * (+m[3] + 1) + NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
}

function track(inst, vol, bars, opts = {}) {
  const res = opts.res || 16;
  const mul = 16 / res;
  const events = [];
  let last = null;
  bars.forEach((bar, bi) => {
    const toks = bar.trim().split(/\s+/);
    toks.forEach((tok, i) => {
      const step = bi * 16 + i * mul;
      if (tok === '-') { if (last) last.forEach((e) => (e.len += mul)); return; }
      if (tok === '.') { last = null; return; }
      const list = [];
      for (const part of tok.split('+')) {
        let bend = 0;
        let p = part;
        if (p.includes('^')) { const [a, b] = p.split('^'); p = a; bend = +b; }
        const n = p === 'x' ? 60 : midi(p);
        if (n === null) continue;
        list.push({ n, len: mul, bend });
      }
      if (!list.length) return;
      (events[step] = events[step] || []).push(...list);
      last = list;
    });
  });
  return { inst, vol, events, ...opts };
}
const rep = (arr, n) => Array.from({ length: n }, () => arr).flat();

// ───────── 뽕짝 (스테이지) ─────────
const TROT_CHORDS = ['Am', 'Am', 'Dm', 'Am', 'E7', 'E7', 'Am', 'Am', 'Dm', 'Am', 'E7', 'Am', 'F', 'E7', 'Am', 'Am'];
const CH = {
  Am: { root: 'A2', fifth: 'E2', stab: 'A3+C4+E4' },
  Dm: { root: 'D2', fifth: 'A2', stab: 'A3+D4+F4' },
  E7: { root: 'E2', fifth: 'B2', stab: 'G#3+B3+D4' },
  F: { root: 'F2', fifth: 'C3', stab: 'A3+C4+F4' },
  C: { root: 'C2', fifth: 'G2', stab: 'G3+C4+E4' },
  G: { root: 'G2', fifth: 'D2', stab: 'G3+B3+D4' },
  G7: { root: 'G2', fifth: 'D2', stab: 'F3+B3+D4' },
};
const trotBass = TROT_CHORDS.map((c) => `${CH[c].root} . . . ${CH[c].fifth} . . . ${CH[c].root} . . . ${CH[c].fifth} . ${CH[c].fifth} .`);
const trotStab = TROT_CHORDS.map((c) => `. . ${CH[c].stab} . . . ${CH[c].stab} . . . ${CH[c].stab} . . . ${CH[c].stab} .`);
const trotLead = [
  'A4 - C5 - E5 - - -', 'D5 C5 B4 C5 A4 - - -', 'F4 - A4 - D5 - C5 B4', 'A4 - - - - - E5^2 D5',
  'E5 - F5 E5 B4 - C5 B4', 'A4 - B4 C5 B4 - - -', 'E5 - E5 F5 E5 - C5 -', 'A4 - - - - - . .',
  'F5 - - E5 D5 - E5 F5', 'E5 - C5 - A4 - - -', 'B4 - C5 B4 E5 - - D5', 'C5 - B4 - A4 - - -',
  'A5^2 - - G5 F5 - E5 -', 'F5 - E5 - B4 - E5 -', 'C5 - B4 C5 A4 - - -', 'A4 - - - . . E5 D5',
];

export const SONGS = {
  trot: {
    bpm: 138, bars: 16, loop: true, gain: 0.55,
    tracks: [
      track('kick', 0.7, rep(['x . . . x . . . x . . . x . . .'], 16)),
      track('clap', 0.32, rep(['. . . . x . . . . . . . x . . .'], 16)),
      track('ohat', 0.12, rep(['. . x . . . x . . . x . . . x .'], 16)),
      track('shaker', 0.07, rep(['x x x x x x x x x x x x x x x x'], 16)),
      track('bass', 0.42, trotBass),
      track('organ', 0.16, trotStab),
      track('trotlead', 0.2, trotLead, { res: 8 }),
    ],
  },
  title: {
    bpm: 100, bars: 8, loop: true, gain: 0.6,
    tracks: [
      track('rim', 0.3, rep(['x . . x . . x . . . x . . x . .'], 8)),
      track('shaker', 0.06, rep(['x . x x x . x x x . x x x . x x'], 8)),
      track('kick', 0.35, rep(['x . . . . . . . x . . . . . . .'], 8)),
      track('bass', 0.4, [
        'D2 . . . . . A2 . D2 . . . . . A2 .', 'G2 . . . . . D2 . G2 . . . . . D2 .',
        'C2 . . . . . G2 . C2 . . . . . G2 .', 'A1 . . . . . E2 . A1 . . . . . E2 .',
        'D2 . . . . . A2 . D2 . . . . . A2 .', 'G2 . . . . . D2 . G2 . . . . . D2 .',
        'C2 . . . . . G2 . E2 . . . . . G2 .', 'A1 . . . . . C#2 . E2 . . . . . A1 .',
      ]),
      track('epiano', 0.12, rep([
        'F3+A3+C4+E4 . . F3+A3+C4+E4 . . F3+A3+C4+E4 - . . F3+A3+C4+E4 . F3+A3+C4+E4 - . .',
        'F3+B3+E4 . . F3+B3+E4 . . F3+B3+E4 - . . F3+B3+E4 . F3+B3+E4 - . .',
        'E3+G3+B3+D4 . . E3+G3+B3+D4 . . E3+G3+B3+D4 - . . E3+G3+B3+D4 . E3+G3+B3+D4 - . .',
        'G3+C#4+F4 . . G3+C#4+F4 . . G3+C#4+F4 - . . G3+C#4+E4 . G3+C#4+E4 - . .',
      ], 2)),
      track('bell', 0.1, [
        '. . . . A4 - - - C5 - - - E5 - - -', 'D5 - - - . . . . . . . . . . . .',
        '. . . . G4 - - - B4 - - - D5 - - -', 'C#5 - - - . . . . . . . . . . . .',
        '. . . . A4 - - - C5 - - - F5 - - -', 'E5 - - - D5 - - - . . . . . . . .',
        '. . . . E5 - D5 - C5 - B4 - G4 - - -', 'A4 - - - - - - - . . . . . . . .',
      ]),
    ],
  },
  lobby: {
    bpm: 84, bars: 4, loop: true, gain: 0.55, swing: 0.25,
    tracks: [
      track('kick', 0.45, rep(['x . . . . . . x . . x . . . . .'], 4)),
      track('snare', 0.18, rep(['. . . . x . . . . . . . x . . .'], 4)),
      track('hat', 0.07, rep(['x . x . x . x . x . x . x . x x'], 4)),
      track('bass', 0.38, ['F2 - - - . . . . . . F2 . . . E2 .', 'D2 - - - . . . . . . D2 . . . C2 .', 'Bb1 - - - . . . . . . Bb1 . . . C2 .', 'C2 - - - . . . . . . C2 . . . C2 .']),
      track('epiano', 0.11, ['A3+C4+E4+G4 - - - - - - - . . . . . . . .', 'F3+A3+C4+E4 - - - - - - - . . . . . . . .', 'D3+F3+A3+C4 - - - - - - - . . . . . . . .', 'E3+G3+Bb3+D4 - - - - - - - . . . . . . . .']),
    ],
  },
  store: {
    bpm: 152, bars: 8, loop: true, gain: 0.45,
    tracks: [
      track('kick', 0.55, rep(['x . . . . . x . x . . . . . . .'], 8)),
      track('snare', 0.25, rep(['. . . . x . . . . . . . x . . x'], 8)),
      track('hat', 0.08, rep(['x . x . x . x . x . x . x . x .'], 8)),
      track('chip', 0.22, rep(['C3 . C3 . G2 . G2 . A2 . A2 . F2 . G2 .'], 8), { wave: 'triangle' }),
      track('chip', 0.18, [
        'E5 . G5 . C6 - . . B5 . G5 . A5 - . .', 'G5 . E5 . D5 . C5 . D5 - - . . . . .',
        'E5 . G5 . C6 - . . D6 . C6 . A5 - . .', 'G5 - - . . . . . . . . . . . . .',
        'F5 . A5 . C6 - . . B5 . G5 . E5 - . .', 'D5 . E5 . F5 . E5 . D5 - - . . . . .',
        'C5 . E5 . G5 . C6 . B5 . A5 . G5 . F5 .', 'E5 - D5 - C5 - - - . . . . . . . .',
      ], { wave: 'square' }),
      track('chip', 0.07, rep(['C4+E4 . . . C4+E4 . . . C4+F4 . . . B3+D4 . . .'], 8), { wave: 'square' }),
    ],
  },
  farm: {
    bpm: 140, bars: 8, loop: true, gain: 0.5,
    tracks: [
      track('kick', 0.45, rep(['x . . . . . . . x . . . . . . .'], 8)),
      track('clap', 0.2, rep(['. . . . x . . . . . . . x . . .'], 8)),
      track('tuba', 0.35, ['G2 . . . D2 . . . G2 . . . D2 . . .', 'C2 . . . G2 . . . C2 . . . G2 . . .', 'G2 . . . D2 . . . G2 . . . B2 . . .', 'D2 . . . A2 . . . D2 . . . F#2 . . .', 'G2 . . . D2 . . . G2 . . . D2 . . .', 'C2 . . . G2 . . . C2 . . . E2 . . .', 'D2 . . . A2 . . . D2 . . . A2 . . .', 'G2 . . . D2 . . . G2 . . . . . . .']),
      track('pluck', 0.12, ['G3 B3 D4 B3 G3 B3 D4 B3 G3 B3 D4 B3 G3 B3 D4 B3', 'C4 E4 G4 E4 C4 E4 G4 E4 C4 E4 G4 E4 C4 E4 G4 E4', 'G3 B3 D4 B3 G3 B3 D4 B3 G3 B3 D4 B3 G3 B3 D4 B3', 'D4 F#4 A4 F#4 D4 F#4 A4 F#4 D4 F#4 A4 F#4 D4 F#4 A4 F#4', 'G3 B3 D4 B3 G3 B3 D4 B3 G3 B3 D4 B3 G3 B3 D4 B3', 'C4 E4 G4 E4 C4 E4 G4 E4 C4 E4 G4 E4 C4 E4 G4 E4', 'D4 F#4 A4 F#4 D4 F#4 A4 F#4 D4 F#4 A4 F#4 D4 F#4 A4 F#4', 'G3 B3 D4 B3 G3 B3 D4 B3 G3 - - - . . . .']),
      track('kazoo', 0.16, ['D5 - B4 - G4 - B4 D5', 'E5 - - - C5 - - -', 'D5 - B4 - G4 - A4 B4', 'A4 - - - - - . .', 'D5 - B4 - G4 - B4 D5', 'E5 - G5 - E5 - C5 -', 'D5 - C5 - B4 - A4 -', 'G4 - - - . . D5 -'], { res: 8 }),
    ],
  },
  boss: {
    bpm: 150, bars: 8, loop: true, gain: 0.5,
    tracks: [
      track('kick', 0.75, rep(['x . . x x . . . x . . x x . . .'], 8)),
      track('snare', 0.32, rep(['. . . . x . . . . . . . x . . x'], 8)),
      track('hat', 0.08, rep(['x x x x x x x x x x x x x x x x'], 8)),
      track('tom', 0.3, rep(['. . . . . . . . . . . . . . . .'], 7).concat(['. . . . . . . . A2 . G2 . E2 . D2 .'])),
      track('slap', 0.32, rep(['A1 . A1 A2 . A1 . . A1 . A1 A2 . G1 . .'], 4).concat(rep(['F1 . F1 F2 . F1 . . E1 . E1 E2 . E1 . .'], 4))),
      track('choir', 0.13, ['A3+C4+E4 - - - - - - - - - - - - - - -', 'A3+C4+E4 - - - - - - - G3+C4+E4 - - - - - - -', 'F3+A3+C4 - - - - - - - - - - - - - - -', 'E3+G#3+B3 - - - - - - - - - - - - - - -', 'A3+C4+E4 - - - - - - - - - - - - - - -', 'A3+C4+E4 - - - - - - - G3+C4+E4 - - - - - - -', 'F3+A3+C4 - - - - - - - - - - - - - - -', 'E3+G#3+B3 - - - - - - - E3+G#3+D4 - - - - - - -']),
      track('brass', 0.14, ['A4 . . A4 . . C5 . . . B4 . . . G4 .', 'A4 - - - . . . . . . . . E5 . D5 .', 'C5 . . C5 . . D5 . . . E5 . . . F5 .', 'E5 - - - - - - - G#4 - - - B4 - - -', 'A4 . . A4 . . C5 . . . B4 . . . G4 .', 'A4 - - - . . . . . . . . E5 . F5 .', 'E5 . . D5 . . C5 . . . B4 . . . C5 .', 'B4 - - - - - - - E5 - - - - - - -']),
    ],
  },
  win: {
    bpm: 130, bars: 2, loop: false, gain: 0.6,
    tracks: [
      track('brass', 0.3, ['C5 . E5 . G5 . C6 - - - G5 . C6 - - -', 'C6 - - - - - - - . . . . . . . .']),
      track('kick', 0.6, ['x . . . x . . . x . . . x . x x', 'x . . . . . . . . . . . . . . .']),
      track('snare', 0.3, ['. . . . . . . . x x x x x x x x', 'x . . . . . . . . . . . . . . .']),
      track('bass', 0.4, ['C3 . . . E3 . . . G3 . . . C3 . . .', 'C2 - - - - - - - . . . . . . . .']),
    ],
  },
  lose: {
    bpm: 70, bars: 2, loop: false, gain: 0.7,
    tracks: [
      track('wah', 0.35, ['Bb4 - - - A4 - - - Ab4 - - - G4 - - -', '- - - - - - - - . . . . . . . .']),
    ],
  },
};
