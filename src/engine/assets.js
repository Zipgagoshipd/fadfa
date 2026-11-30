import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { CharacterTemplate } from '../game/rig.js';
import { Animator } from '../game/anim.js';
import { CHARACTERS, CHAR_SCALE } from '../config.js';

const BASE = import.meta.env.BASE_URL || './';

export class Assets {
  constructor() {
    this.chars = {};
    this.portraits = {};
    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);
  }

  async load(onProgress) {
    let done = 0;
    const total = CHARACTERS.length + 1;
    const tick = () => { done++; onProgress && onProgress(done / total); };
    const fontP = this.loadFonts().then(tick);
    const charP = CHARACTERS.map(async (c) => {
      const g = await this.loader.loadAsync(`${BASE}assets/chars/${c.id}.glb`);
      this.chars[c.id] = new CharacterTemplate(c.id, g.scene);
      tick();
    });
    await Promise.all([fontP, ...charP]);
  }

  async loadFonts() {
    const sample = '최저시급몬스터즈상하차편의점양계장사장님출근퇴근영수증취급주의이쪽이위로깨짐주의수상한상자0123456789,원+-×CHICHIJEONGJWPIGYANG';
    const fams = ['Black Han Sans', 'Jua', 'Do Hyeon', 'Nanum Gothic Coding', 'Gaegu'];
    try {
      await Promise.all(fams.map((f) => document.fonts.load(`40px "${f}"`, sample)));
      await Promise.all(fams.map((f) => document.fonts.load(`bold 40px "${f}"`, sample)));
    } catch (e) { /* 폰트 실패해도 진행 */ }
  }

  // 캐릭터 인스턴스 생성 (스케일 적용 그룹 반환)
  makeCharacter(id) {
    const t = this.chars[id];
    const rig = t.instantiate();
    rig.model.scale.setScalar(CHAR_SCALE);
    return rig;
  }

  // UI용 얼굴 초상화 렌더 (한 번)
  renderPortraits(size = 256) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setSize(size, size);
    r.setPixelRatio(1);
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = 1.15;
    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xfff4e8, 0x5a5a70, 2.4);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.6); key.position.set(1.5, 2.2, 3); scene.add(key);
    const rim = new THREE.DirectionalLight(0xffd7a8, 1.8); rim.position.set(-2, 1.5, -2); scene.add(rim);
    const cam = new THREE.PerspectiveCamera(22, 1, 0.05, 20);
    const out = {};
    for (const c of CHARACTERS) {
      const rig = this.makeCharacter(c.id);
      const an = new Animator(c.style, 2);
      const pose = an.update(1 / 60, { speed: 0, grounded: true });
      rig.apply(pose, 0.35, 0.35, 0);
      scene.add(rig.model);
      rig.model.updateMatrixWorld(true);
      const hp = new THREE.Vector3();
      rig.headBone.getWorldPosition(hp);
      cam.position.set(hp.x + 0.18, hp.y + 0.06, hp.z + 1.55);
      cam.lookAt(hp.x, hp.y - 0.02, hp.z);
      r.render(scene, cam);
      out[c.id] = r.domElement.toDataURL('image/png');
      // 전신 샷
      cam.position.set(0.4, 1.05, 4.6);
      cam.lookAt(0, 0.95, 0);
      scene.remove(rig.model);
    }
    r.dispose();
    r.forceContextLoss();
    this.portraits = out;
    return out;
  }
}
