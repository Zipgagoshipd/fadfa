import * as THREE from 'three';
import { clone as skeletonClone } from 'three/examples/jsm/utils/SkeletonUtils.js';

// 애니메이션으로 직접 돌리는 뼈 목록. 순서 = 포즈 버퍼 인덱스.
export const BONE_KEYS = [
  'hips', 'sp1', 'sp2', 'sp3', 'sp4', 'chest', 'neck', 'head', 'jaw',
  'clavL', 'clavR', 'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR',
  'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR',
];
const BONE_NAMES = {
  hips: 'root', sp1: 'spine05', sp2: 'spine04', sp3: 'spine03', sp4: 'spine02', chest: 'spine01',
  neck: 'neck01', head: 'head', jaw: 'jaw',
  clavL: 'clavicleL', clavR: 'clavicleR',
  armL: 'upperarm01L', armR: 'upperarm01R', foreL: 'lowerarm01L', foreR: 'lowerarm01R',
  handL: 'wristL', handR: 'wristR',
  thighL: 'upperleg01L', thighR: 'upperleg01R', shinL: 'lowerleg01L', shinR: 'lowerleg01R',
  footL: 'footL', footR: 'footR',
};
export const B = Object.fromEntries(BONE_KEYS.map((k, i) => [k, i]));
export const NB = BONE_KEYS.length;

const FINGERS = [1, 2, 3, 4, 5];

const _q = new THREE.Quaternion();
const _e = new THREE.Euler(0, 0, 0, 'XYZ');
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();

function restInfo(root, bone) {
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const pm = new THREE.Matrix4().multiplyMatrices(rootInv, bone.parent.matrixWorld);
  const P = new THREE.Quaternion();
  pm.decompose(_v, P, _s);
  P.normalize();
  return { P, Pinv: P.clone().invert(), L: bone.quaternion.clone(), pos: bone.position.clone() };
}

// 템플릿: 로드된 glTF 씬 하나 → 여러 인스턴스 복제
export class CharacterTemplate {
  constructor(id, gltfScene, opts = {}) {
    this.id = id;
    this.scene = gltfScene;
    this.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.scene);
    this.height = box.max.y - box.min.y;
    this.minY = box.min.y;
    this.scene.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        if (o.material) {
          o.material.side = THREE.FrontSide;
          if (o.material.name && /glass/i.test(o.material.name) && !/gold|black/i.test(o.material.name)) {
            o.material.transparent = true;
            o.material.opacity = 0.25;
            o.material.depthWrite = false;
            o.castShadow = false;
          }
          if (o.material.map) o.material.map.anisotropy = 4;
        }
      }
    });
  }

  instantiate() {
    const model = skeletonClone(this.scene);
    return new CharacterRig(this, model);
  }

  // 정지 자세에서 뼈의 모델 공간 행렬 (꾸미기 아이템 붙일 때)
  restMatrix(name) {
    this._rest = this._rest || {};
    if (this._rest[name]) return this._rest[name];
    let bone = null;
    this.scene.traverse((o) => { if (o.isBone && o.name === name) bone = o; });
    if (!bone) throw new Error('bone missing ' + name);
    this.scene.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(this.scene.matrixWorld).invert();
    const m = new THREE.Matrix4().multiplyMatrices(rootInv, bone.matrixWorld);
    this._rest[name] = m;
    return m;
  }
}

export class CharacterRig {
  constructor(template, model) {
    this.template = template;
    this.model = model;
    this.bones = new Array(NB);
    this.rest = new Array(NB);
    const byName = {};
    model.traverse((o) => { if (o.isBone) byName[o.name] = o; });
    model.updateMatrixWorld(true);
    BONE_KEYS.forEach((k, i) => {
      const b = byName[BONE_NAMES[k]];
      if (!b) throw new Error('bone missing ' + BONE_NAMES[k]);
      this.bones[i] = b;
      this.rest[i] = restInfo(model, b);
    });
    this.fingers = { L: [], R: [] };
    for (const side of ['L', 'R']) {
      for (const f of FINGERS) {
        for (let j = 1; j <= 3; j++) {
          const b = byName[`finger${f}-${j}${side}`];
          if (b) this.fingers[side].push({ bone: b, f, j, rest: restInfo(model, b) });
        }
      }
    }
    this.headBone = byName.head;
    this.handBoneL = byName.wristL;
    this.handBoneR = byName.wristR;
    this.meshes = [];
    model.traverse((o) => { if (o.isMesh) this.meshes.push(o); });
    // 옷/신발/안경이 뼈대 하나를 같이 쓰게 함 (프레임마다 뼈 계산 1번)
    let shared = null;
    for (const m of this.meshes) {
      if (!m.isSkinnedMesh) continue;
      if (!shared) { shared = m.skeleton; continue; }
      const sk = m.skeleton;
      if (sk.bones.length !== shared.bones.length) continue;
      let same = true;
      for (let i = 0; i < sk.boneInverses.length && same; i++) {
        const a = sk.boneInverses[i].elements, b = shared.boneInverses[i].elements;
        for (let k = 0; k < 16; k++) if (Math.abs(a[k] - b[k]) > 1e-5) { same = false; break; }
      }
      if (same) m.skeleton = shared;
    }
  }

  // pose: Float32Array(NB*3) 오일러(모델 정지 공간 기준) + grip
  apply(pose, gripL = 0.3, gripR = 0.3, pointR = 0) {
    for (let i = 0; i < NB; i++) {
      const x = pose[i * 3], y = pose[i * 3 + 1], z = pose[i * 3 + 2];
      const r = this.rest[i];
      const bone = this.bones[i];
      if (x === 0 && y === 0 && z === 0) {
        bone.quaternion.copy(r.L);
        continue;
      }
      _e.set(x, y, z, 'XYZ');
      _q.setFromEuler(_e);
      bone.quaternion.copy(r.Pinv).multiply(_q).multiply(r.P).multiply(r.L);
    }
    this._grip('L', gripL, 0);
    this._grip('R', gripR, pointR);
  }

  _grip(side, g, point) {
    const list = this.fingers[side];
    const sgn = side === 'L' ? -1 : 1;
    for (const fd of list) {
      let amt = g;
      if (fd.f === 2 && point > 0) amt = g * (1 - point) - 0.1 * point;
      if (fd.f === 1) amt *= 0.45;
      const a = amt * (fd.j === 1 ? 0.9 : 1.1);
      // 손가락은 손바닥 쪽으로 말림: 정지 상태 손가락은 아래를 향하므로 모델 X축 기준 회전
      _e.set(-a * 0.35, 0, sgn * a, 'XYZ');
      _q.setFromEuler(_e);
      fd.bone.quaternion.copy(fd.rest.Pinv).multiply(_q).multiply(fd.rest.P).multiply(fd.rest.L);
    }
  }

  setBob(y) {
    // 엉덩이 뼈 위치 오프셋 (부모=Rig 노드 스케일 보정)
    const r = this.rest[B.hips];
    const s = this.bones[B.hips].parent.scale.y || 1;
    this.bones[B.hips].position.set(r.pos.x, r.pos.y + y / s, r.pos.z);
  }
}
