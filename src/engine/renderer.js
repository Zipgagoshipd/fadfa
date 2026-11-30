import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, SMAAPreset, VignetteEffect,
  ToneMappingEffect, ToneMappingMode, HueSaturationEffect, BrightnessContrastEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const QUALITY_KEY = 'mwm.quality';

export class Renderer {
  constructor(container) {
    this.container = container;
    this.quality = localStorage.getItem(QUALITY_KEY) || 'high';
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, depth: true });
    r.setPixelRatio(this.pixelRatioFor(this.quality));
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NoToneMapping;
    container.appendChild(r.domElement);
    r.domElement.classList.add('game-canvas');
    this.renderer = r;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.1, 400);
    this.camera.position.set(0, 14, 16);
    this.camera.lookAt(0, 0, 0);

    const pmrem = new THREE.PMREMGenerator(r);
    this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.45;

    this.buildComposer();
    window.addEventListener('resize', () => this.resize());
  }

  pixelRatioFor(q) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (q === 'low') return Math.min(dpr, 1);
    if (q === 'medium') return Math.min(dpr, 1.25);
    return Math.min(dpr, 1.5);
  }

  buildComposer() {
    const r = this.renderer;
    if (this.composer) this.composer.dispose();
    this.composer = null;
    const q = this.quality;
    r.setPixelRatio(this.pixelRatioFor(q));
    r.shadowMap.type = q === 'low' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    const composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.renderPass = new RenderPass(this.scene, this.camera);
    composer.addPass(this.renderPass);
    const w = window.innerWidth, h = window.innerHeight;
    if (q === 'high') {
      const ao = new N8AOPostPass(this.scene, this.camera, w, h);
      ao.configuration.aoRadius = 1.4;
      ao.configuration.distanceFalloff = 0.8;
      ao.configuration.intensity = 2.2;
      ao.configuration.color = new THREE.Color(0x1a1020);
      ao.configuration.halfRes = true;
      ao.setQualityMode('Medium');
      ao.configuration.gammaCorrection = false;
      this.ao = ao;
      composer.addPass(ao);
    } else this.ao = null;
    this.bloom = new BloomEffect({ intensity: 0.75, luminanceThreshold: 0.82, luminanceSmoothing: 0.2, mipmapBlur: true, radius: 0.7 });
    const vignette = new VignetteEffect({ darkness: 0.42, offset: 0.32 });
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.AGX });
    const sat = new HueSaturationEffect({ saturation: 0.16 });
    const bc = new BrightnessContrastEffect({ brightness: 0.02, contrast: 0.1 });
    const effects = q === 'low' ? [tone, sat, bc, vignette] : [this.bloom, tone, sat, bc, vignette];
    composer.addPass(new EffectPass(this.camera, ...effects));
    if (q !== 'low') composer.addPass(new EffectPass(this.camera, new SMAAEffect({ preset: SMAAPreset.HIGH })));
    this.composer = composer;
    this.resize();
  }

  setQuality(q) {
    this.quality = q;
    localStorage.setItem(QUALITY_KEY, q);
    this.buildComposer();
    if (this.onQuality) this.onQuality(q);
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) this.composer.setSize(w, h);
  }

  render(dt) {
    this.composer.render(dt);
  }
}
