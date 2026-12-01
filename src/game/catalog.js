// 상점 물건 목록. 꾸미기(영구) + 장난감(소모품)
export const SLOTS = [
  { id: 'head', name: '머리' },
  { id: 'face', name: '얼굴' },
  { id: 'body', name: '몸' },
  { id: 'back', name: '등' },
  { id: 'hand', name: '손' },
];

export const COSMETICS = [
  { id: 'hardhat', slot: 'head', name: '안전모', price: 5000 },
  { id: 'pot', slot: 'head', name: '냄비', price: 3000 },
  { id: 'party', slot: 'head', name: '고깔모자', price: 3500 },
  { id: 'beanie', slot: 'head', name: '비니', price: 4000 },
  { id: 'straw', slot: 'head', name: '밀짚모자', price: 6000 },
  { id: 'sprout', slot: 'head', name: '새싹 핀', price: 2500 },
  { id: 'comb', slot: 'head', name: '닭 볏', price: 7000 },
  { id: 'crown', slot: 'head', name: '왕관', price: 30000 },
  { id: 'shades', slot: 'face', name: '선글라스', price: 4000 },
  { id: 'pixel', slot: 'face', name: '8비트 안경', price: 9000 },
  { id: 'groucho', slot: 'face', name: '코주부 안경', price: 6000 },
  { id: 'mask', slot: 'face', name: '마스크', price: 2000 },
  { id: 'clown', slot: 'face', name: '빨간 코', price: 2500 },
  { id: 'rose', slot: 'face', name: '입에 장미', price: 3000 },
  { id: 'vest', slot: 'body', name: '형광 조끼', price: 8000 },
  { id: 'tie', slot: 'body', name: '넥타이', price: 4500 },
  { id: 'apron', slot: 'body', name: '앞치마', price: 6500 },
  { id: 'medal', slot: 'body', name: '금메달', price: 12000 },
  { id: 'duckring', slot: 'body', name: '오리 튜브', price: 7500 },
  { id: 'cape', slot: 'back', name: '망토', price: 15000 },
  { id: 'backpack', slot: 'back', name: '배낭', price: 9000 },
  { id: 'wings', slot: 'back', name: '천사 날개', price: 25000 },
  { id: 'shell', slot: 'back', name: '거북이 등껍질', price: 11000 },
  { id: 'parcelbox', slot: 'back', name: '택배 상자', price: 4000 },
  { id: 'hammer', slot: 'hand', name: '뿅망치', price: 5000 },
  { id: 'pan', slot: 'hand', name: '프라이팬', price: 7000 },
  { id: 'leek', slot: 'hand', name: '대파', price: 3000 },
  { id: 'balloon', slot: 'hand', name: '풍선', price: 4000 },
];
export const COS_BY_ID = Object.fromEntries(COSMETICS.map((c) => [c.id, c]));

// 장난감: 판마다 한 종류만 챙겨 감
export const PRANKS = [
  { id: 'banana', name: '바나나 껍질', price: 1500, desc: '뒤에 깔아둠. 밟으면 슝' },
  { id: 'cushion', name: '방귀 쿠션', price: 2000, desc: '밟는 순간 하늘로' },
  { id: 'bonk', name: '꿀밤 쿠폰', price: 2500, desc: '앞사람 머리 한 대. 아무도 없으면 나한테' },
  { id: 'waterball', name: '물풍선', price: 2500, desc: '던지면 터짐. 바닥 미끌' },
  { id: 'energy', name: '에너지 드링크', price: 2000, desc: '6초 동안 빨라짐. 끝나면 뻗음' },
  { id: 'horn', name: '확성기', price: 3500, desc: '주변 사람 다 날려버림' },
];
export const PRANK_BY_ID = Object.fromEntries(PRANKS.map((p) => [p.id, p]));
// 네트워크용 번호 (0 = 없음)
export const prankCode = (id) => (id ? PRANKS.findIndex((p) => p.id === id) + 1 : 0);
export const prankFromCode = (c) => (c > 0 ? PRANKS[c - 1]?.id || null : null);

export const MAX_CARRY = 5; // 한 판에 들고 가는 최대 개수
export const MAX_OWN = 20; // 종류별 최대 보유
export const START_MONEY = 3000;
