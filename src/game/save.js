// 캐릭터별 지갑 (이 브라우저에 저장). 친구들은 각자 기기에 자기 지갑이 있음
import { COS_BY_ID, PRANK_BY_ID, SLOTS, MAX_CARRY, MAX_OWN, START_MONEY } from './catalog.js';

const KEY = 'mwm.wallet';
let data = null;

function load() {
  if (data) return data;
  try { data = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { data = null; }
  if (!data || typeof data !== 'object' || typeof data.chars !== 'object' || !data.chars) data = { v: 1, chars: {} };
  return data;
}

function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* 저장 공간 없음 */ }
}

function clean(w) {
  w.money = Math.max(0, Math.round(+w.money || 0));
  w.owned = Array.isArray(w.owned) ? w.owned.filter((id) => COS_BY_ID[id]) : [];
  const eq = {};
  for (const s of SLOTS) {
    const id = w.equip && w.equip[s.id];
    if (id && COS_BY_ID[id] && COS_BY_ID[id].slot === s.id && w.owned.includes(id)) eq[s.id] = id;
  }
  w.equip = eq;
  const items = {};
  for (const [k, n] of Object.entries(w.items || {})) if (PRANK_BY_ID[k] && n > 0) items[k] = Math.min(MAX_OWN, n | 0);
  w.items = items;
  if (!w.carry || !items[w.carry]) w.carry = null;
  return w;
}

export function wallet(charId) {
  const d = load();
  let w = d.chars[charId];
  if (!w) {
    w = d.chars[charId] = { money: START_MONEY, owned: [], equip: {}, items: {}, carry: null };
    persist();
  }
  return clean(w);
}

// 돈 넣고 빼기 (0원 아래로는 안 내려감). 실제로 바뀐 금액을 돌려줌
export function addMoney(charId, amount) {
  const w = wallet(charId);
  const before = w.money;
  w.money = Math.max(0, Math.round(w.money + amount));
  persist();
  return w.money - before;
}

export function buyCosmetic(charId, id) {
  const w = wallet(charId);
  const c = COS_BY_ID[id];
  if (!c) return 'none';
  if (w.owned.includes(id)) return 'owned';
  if (w.money < c.price) return 'poor';
  w.money -= c.price;
  w.owned.push(id);
  w.equip[c.slot] = id;
  persist();
  return 'ok';
}

export function setEquip(charId, slot, id) {
  const w = wallet(charId);
  if (id && (!w.owned.includes(id) || COS_BY_ID[id]?.slot !== slot)) return false;
  if (id) w.equip[slot] = id; else delete w.equip[slot];
  persist();
  return true;
}

export function buyPrank(charId, id) {
  const w = wallet(charId);
  const p = PRANK_BY_ID[id];
  if (!p) return 'none';
  if ((w.items[id] || 0) >= MAX_OWN) return 'full';
  if (w.money < p.price) return 'poor';
  w.money -= p.price;
  w.items[id] = (w.items[id] || 0) + 1;
  if (!w.carry) w.carry = id;
  persist();
  return 'ok';
}

export function setCarry(charId, id) {
  const w = wallet(charId);
  if (id && !w.items[id]) return false;
  w.carry = id || null;
  persist();
  return true;
}

export function useItem(charId, id) {
  const w = wallet(charId);
  if (!w.items[id]) return;
  w.items[id]--;
  if (w.items[id] <= 0) { delete w.items[id]; if (w.carry === id) w.carry = null; }
  persist();
}

// 대기실에 올리는 장비 정보
export function gear(charId) {
  const w = wallet(charId);
  const kit = w.carry ? { kind: w.carry, n: Math.min(MAX_CARRY, w.items[w.carry] || 0) } : null;
  return { cos: { ...w.equip }, kit: kit && kit.n > 0 ? kit : null, money: w.money };
}

export function sameGear(a, b) {
  if (!a || !b) return false;
  return JSON.stringify(a.cos || {}) === JSON.stringify(b.cos || {}) &&
    JSON.stringify(a.kit || null) === JSON.stringify(b.kit || null) && (a.money | 0) === (b.money | 0);
}
