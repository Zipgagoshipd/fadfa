// 소품 정의 레지스트리. 물리(호스트)와 외형(모든 클라이언트)을 함께 정의.
// def = {
//   shape: 'box'|'ball'|'cyl'|'capsule', size: [...], mass, friction, restitution,
//   heavy: 필요한 인원(0이면 혼자 들기), fragile: 깨지는 충돌 속도, grab: 잡을 수 있는지,
//   animal: true면 다이브로 잡힘, build(init) → THREE.Object3D, impact: 충돌음 종류
// }
export const PROPS = {};
export function defineProp(key, def) {
  PROPS[key] = { grab: true, heavy: 0, mass: 4, friction: 0.7, restitution: 0.15, impact: 'thud', ...def };
}
export function propHalfHeight(def) {
  const s = def.size;
  if (def.shape === 'box') return s[1];
  if (def.shape === 'ball') return s[0];
  if (def.shape === 'cyl') return s[0];
  if (def.shape === 'capsule') return s[0] + s[1];
  return 0.3;
}
export function propRadius(def) {
  const s = def.size;
  if (def.shape === 'box') return Math.hypot(s[0], s[2]);
  if (def.shape === 'ball') return s[0];
  return s[1] || 0.3;
}
