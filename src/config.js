export const CHARACTERS = [
  { id: 'chichi', name: 'CHICHI', color: '#ff5b2e', hex: 0xff5b2e, voice: 'train', style: 0 },
  { id: 'jeong', name: 'JEONG', color: '#ffc21a', hex: 0xffc21a, voice: 'duck', style: 1 },
  { id: 'jw', name: 'JW', color: '#2e8bff', hex: 0x2e8bff, voice: 'beep', style: 2 },
  { id: 'pig', name: 'PIG', color: '#ff6fae', hex: 0xff6fae, voice: 'oink', style: 3 },
  { id: 'yang', name: 'YANG', color: '#2fcf72', hex: 0x2fcf72, voice: 'baa', style: 4 },
];
export const CHAR_BY_ID = Object.fromEntries(CHARACTERS.map((c, i) => [c.id, { ...c, index: i }]));

export const MAX_PLAYERS = 5;
export const CHAR_SCALE = 1.45; // 모델 1.15m → 약 1.67m

// 물리 충돌 그룹 비트
export const G = {
  STATIC: 0x0001,
  PLAYER: 0x0002,
  PROP: 0x0004,
  NPC: 0x0008,
  SENSOR: 0x0010,
  GHOST: 0x0020,
  DEBRIS: 0x0040,
};
export const groups = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);
export const GROUPS = {
  static: groups(G.STATIC, 0xffff),
  player: groups(G.PLAYER, G.STATIC | G.PLAYER | G.PROP | G.NPC),
  prop: groups(G.PROP, G.STATIC | G.PLAYER | G.PROP | G.NPC | G.SENSOR),
  npc: groups(G.NPC, G.STATIC | G.PLAYER | G.PROP | G.NPC),
  sensor: groups(G.SENSOR, G.PROP | G.PLAYER | G.NPC),
  ghost: groups(G.GHOST, 0),
  debris: groups(G.DEBRIS, G.STATIC),
};

export const NET = {
  snapshotHz: 30,
  interpDelay: 0.085,
  peerPrefix: 'mwm-monsters-',
};

export const STAGE_ORDER = ['parcel', 'store', 'farm', 'boss'];
