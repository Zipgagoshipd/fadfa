// 판 끝나고 한 명당 칭호 하나. 높을수록 그 칭호 받을 자격.
const AWARDS = [
  { key: 'delivered', title: '혼자 다 함', desc: (v) => `${v}개 처리`, min: 1 },
  { key: 'knockedDown', title: '인간 볼링핀', desc: (v) => `${v}번 넘어짐`, min: 2 },
  { key: 'knockedOthers', title: '팀킬 장인', desc: (v) => `동료 ${v}명 쓰러뜨림`, min: 1 },
  { key: 'thrown', title: '투포환 국가대표', desc: (v) => `${v}번 던짐`, min: 3 },
  { key: 'carriedTime', title: '짐짝', desc: (v) => `${v.toFixed(1)}초 동안 들려 다님`, min: 2 },
  { key: 'carriedOthers', title: '납치범', desc: (v) => `동료 ${v}명 들어올림`, min: 1 },
  { key: 'honks', title: '목청 담당', desc: (v) => `${v}번 소리 지름`, min: 5 },
  { key: 'broke', title: '파손 전문', desc: (v) => `${v}개 깨뜨림`, min: 1 },
  { key: 'dives', title: '슬라이딩 중독', desc: (v) => `${v}번 몸 날림`, min: 4 },
  { key: 'airTime', title: '체공왕', desc: (v) => `${v.toFixed(1)}초 공중 체류`, min: 4 },
  { key: 'distance', title: '그냥 뛰어다님', desc: (v) => `${Math.round(v)}m 달림`, min: 50 },
  { key: 'pranked', title: '민폐 끼침', desc: (v) => `장난감으로 ${v}번 골탕`, min: 1 },
  { key: 'pranks', title: '장난감 중독', desc: (v) => `장난감 ${v}개 씀`, min: 2 },
];
const FALLBACK = [
  { title: '있었음', desc: () => '출근은 함' },
  { title: '월급 루팡', desc: () => '조용히 시간만 보냄' },
  { title: '분위기 메이커', desc: () => '아마도' },
];

export function computeAwards(players, res) {
  const taken = new Set();
  const out = [];
  // 칭호별 1등 찾기 (점수 = 값 / 평균)
  const cands = [];
  for (const a of AWARDS) {
    const vals = players.map((p) => p.stats[a.key] || 0);
    const avg = vals.reduce((s, v) => s + v, 0) / Math.max(1, vals.length) || 1;
    players.forEach((p, i) => {
      const v = vals[i];
      if (v >= a.min) cands.push({ slot: p.slot, a, v, score: v / avg + (v === Math.max(...vals) ? 1 : 0) + (a.key === 'delivered' ? 0.3 : 0) });
    });
  }
  cands.sort((x, y) => y.score - x.score);
  const given = new Set();
  for (const c of cands) {
    if (given.has(c.slot) || taken.has(c.a.key)) continue;
    given.add(c.slot); taken.add(c.a.key);
    out.push({ slot: c.slot, title: c.a.title, desc: c.a.desc(c.v) });
  }
  let fi = 0;
  for (const p of players) {
    if (given.has(p.slot)) continue;
    const f = FALLBACK[fi++ % FALLBACK.length];
    out.push({ slot: p.slot, title: f.title, desc: f.desc() });
  }
  if (res && res.shipped) {
    for (const s of res.shipped) {
      const o = out.find((x) => x.slot === s);
      if (o) { o.title = '택배로 발송됨'; o.desc = '트럭 타고 떠남'; }
    }
  }
  return out.sort((a, b) => a.slot - b.slot);
}
