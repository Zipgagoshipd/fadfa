import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, FXAAEffect, VignetteEffect,
  ToneMappingEffect, ToneMappingMode, HueSaturationEffect, BrightnessContrastEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { device } from './device.js';

const QUALITY_KEY = 'mwm.quality';
const QAUTO_KEY = 'mwm.qauto';
const ORDER = ['low', 'medium', 'high'];

// 화질 단계
//  low: 후처리 없이 바로 그림 (휴대폰 기본)
//  medium: 블룸 + FXAA (PC 기본)
//  high: 그림자 품질↑ + AO + SMAA
export class Renderer {
  constructor(container) {
    this.container = container;
    const saved = localStorage.getItem(QUALITY_KEY);
    this.auto = localStorage.getItem(QAUTO_KEY) !== '0';
    this.quality = saved && ORDER.includes(saved) ? saved : device.touch ? 'low' : 'medium';
    this.scale = 1; // 동적 해상도 배율
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);
    r.domElement.classList.add('game-canvas');
    this.renderer = r;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 400);
    this.camera.position.set(0, 14, 16);
    this.camera.lookAt(0, 0, 0);

    const pmrem = new THREE.PMREMGenerator(r);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.45;

    this.vignette = document.createElement('div');
    this.vignette.className = 'css-vignette';
    container.appendChild(this.vignette);

    this.perf = { acc: 0, n: 0, slow: 0, fast: 0, cool: 0 };
    this.buildComposer();
    window.addEventListener('resize', () => this.resize());
  }

  basePixelRatio(q) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (q === 'low') return Math.min(dpr, 1.0);
    if (q === 'medium') return Math.min(dpr, device.touch ? 1.0 : 1.25);
    return Math.min(dpr, 1.5);
  }

  get shadowSize() { return this.quality === 'high' ? 2048 : 1024; }

  buildComposer() {
    const r = this.renderer;
    if (this.composer) { this.composer.dispose(); this.composer = null; }
    const q = this.quality;
    document.body.classList.toggle('q-low', q === 'low');
    r.setPixelRatio(this.basePixelRatio(q) * this.scale);
    if (q === 'low') {
      r.toneMapping = THREE.AgXToneMapping;
      r.toneMappingExposure = 1.05;
      this.ao = null;
      this.resize();
      this.applyShadowSize(this.scene);
      return;
    }
    r.toneMapping = THREE.NoToneMapping;
    const composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    composer.addPass(new RenderPass(this.scene, this.camera));
    const w = window.innerWidth, h = window.innerHeight;
    if (q === 'high') {
      const ao = new N8AOPostPass(this.scene, this.camera, w, h);
      ao.configuration.aoRadius = 1.4;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.0;
      ao.configuration.color = new THREE.Color(0x1a1020);
      ao.configuration.halfRes = true;
      ao.setQualityMode('Low');
      ao.configuration.gammaCorrection = false;
      this.ao = ao;
      composer.addPass(ao);
    } else this.ao = null;
    this.bloom = new BloomEffect({ intensity: 0.6, luminanceThreshold: 0.92, luminanceSmoothing: 0.15, mipmapBlur: true, radius: 0.6, levels: q === 'high' ? 8 : 5 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const sat = new HueSaturationEffect({ saturation: 0.16 });
    const bc = new BrightnessContrastEffect({ brightness: 0.02, contrast: 0.1 });
    const vignette = new VignetteEffect({ darkness: 0.42, offset: 0.32 });
    composer.addPass(new EffectPass(this.camera, this.bloom, tone, sat, bc, vignette));
    composer.addPass(new EffectPass(this.camera, q === 'high' ? new SMAAEffect({ preset: SMAAPreset.MEDIUM }) : new FXAAEffect()));
    this.composer = composer;
    this.resize();
    this.applyShadowSize(this.scene);
  }

  // 그림자 맵 크기를 화질에 맞춤
  applyShadowSize(root) {
    const s = this.shadowSize;
    root.traverse((o) => {
      if (o.isLight && o.castShadow && o.shadow && o.shadow.mapSize.x !== s) {
        o.shadow.mapSize.set(s, s);
        if (o.shadow.map) { o.shadow.map.dispose(); o.shadow.map = null; }
      }
    });
  }

  setQuality(q, manual = true) {
    if (!ORDER.includes(q)) return;
    this.quality = q;
    if (manual) {
      localStorage.setItem(QUALITY_KEY, q);
      localStorage.setItem(QAUTO_KEY, '0');
      this.auto = false;
    }
    this.scale = 1;
    this.buildComposer();
    if (this.onQuality) this.onQuality(q);
  }

  setAuto(on) {
    this.auto = on;
    localStorage.setItem(QAUTO_KEY, on ? '1' : '0');
    if (on) localStorage.removeItem(QUALITY_KEY);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.basePixelRatio(this.quality) * this.scale);
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
  }

  // 프레임이 밀리면 해상도부터 낮추고, 그래도 느리면 화질 단계를 내림
  perfTick(raw) {
    const p = this.perf;
    if (raw <= 0 || raw > 0.5 || document.hidden) return;
    p.acc += raw; p.n++;
    p.cool = Math.max(0, p.cool - raw);
    if (p.acc < 1.2) return;
    const avg = p.acc / p.n;
    p.acc = 0; p.n = 0;
    if (p.cool > 0) return;
    if (avg > 1 / 45) {
      p.slow++; p.fast = 0;
      if (this.scale > 0.62) {
        this.scale = Math.max(0.6, this.scale - 0.12);
        this.resize();
        p.cool = 1.5;
      } else if (this.auto && p.slow >= 2) {
        const i = ORDER.indexOf(this.quality);
        if (i > 0) { this.quality = ORDER[i - 1]; this.scale = 0.85; this.buildComposer(); p.cool = 3; p.slow = 0; }
      }
    } else if (avg < 1 / 57) {
      // 60Hz 화면에서는 16.7ms 아래로 안 내려가므로 여유 판단은 57fps 기준
      p.fast++; p.slow = 0;
      if (p.fast >= 4 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.06); this.resize(); p.cool = 2.5; p.fast = 0; }
    } else { p.slow = 0; p.fast = 0; }
  }

  render(dt) {
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }
}
