import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export class PostProcessPipeline {
  private readonly composer: EffectComposer;
  private readonly gtaoPass: GTAOPass;
  private readonly bloomPass: UnrealBloomPass;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private bloomEnabled = true;
  private aoEnabled = true;
  private aoScale = 0.5;

  // Lightweight 2D radial speed lines overlay
  private readonly speedCanvas: HTMLCanvasElement;
  private readonly speedCtx: CanvasRenderingContext2D;
  private readonly lines: { angle: number; dist: number; len: number; speed: number; alpha: number }[] = [];

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      samples: 2,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));

    // GTAO ambient occlusion in corners, recessed window frames, and kerbs
    const aoW = Math.max(256, Math.floor(width * this.aoScale));
    const aoH = Math.max(256, Math.floor(height * this.aoScale));
    this.gtaoPass = new GTAOPass(scene, camera, aoW, aoH);
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.8;
    this.gtaoPass.updateGtaoMaterial({
      radius: 0.9,
      distanceExponent: 1.65,
      thickness: 1.0,
      scale: 1.05,
      samples: 8,
    });
    this.gtaoPass.updatePdMaterial({
      rings: 1,
      samples: 8,
      radius: 6,
    });

    // Exclude sky dome, clouds, mist, contact shadows, skid marks & particles from AO G-buffer
    const baseOverride = this.gtaoPass.overrideVisibility.bind(this.gtaoPass);
    const cache = (this.gtaoPass as unknown as { _visibilityCache: Map<THREE.Object3D, boolean> })._visibilityCache;
    this.gtaoPass.overrideVisibility = () => {
      baseOverride();
      scene.traverse((obj) => {
        if (obj.userData?.noAO) {
          if (!cache.has(obj)) cache.set(obj, obj.visible);
          obj.visible = false;
        }
      });
    };
    this.composer.addPass(this.gtaoPass);

    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.16,
      0.34,
      2.35,
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Speed lines overlay canvas
    this.speedCanvas = document.createElement('canvas');
    this.speedCanvas.id = 'speed-lines-canvas';
    this.speedCanvas.style.cssText =
      'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:5;';
    this.speedCanvas.width = width;
    this.speedCanvas.height = height;
    document.getElementById('app')!.appendChild(this.speedCanvas);
    this.speedCtx = this.speedCanvas.getContext('2d')!;

    for (let i = 0; i < 42; i++) {
      this.lines.push({
        angle: Math.random() * Math.PI * 2,
        dist: 0.45 + Math.random() * 0.45,
        len: 0.08 + Math.random() * 0.14,
        speed: 0.7 + Math.random() * 0.9,
        alpha: 0.25 + Math.random() * 0.55,
      });
    }
  }

  configureQuality(
    bloomEnabled: boolean,
    aoEnabled: boolean,
    aoScale: number,
    aoSamples: number,
    width: number,
    height: number,
  ): void {
    this.bloomEnabled = bloomEnabled;
    this.bloomPass.enabled = bloomEnabled;
    this.aoEnabled = aoEnabled;
    this.aoScale = aoScale;
    this.gtaoPass.enabled = aoEnabled;
    if (aoEnabled) {
      this.gtaoPass.updateGtaoMaterial({ samples: aoSamples });
      this.gtaoPass.setSize(
        Math.max(256, Math.floor(width * aoScale)),
        Math.max(256, Math.floor(height * aoScale)),
      );
    }
  }

  resize(width: number, height: number): void {
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.bloomPass.setSize(width, height);
    if (this.aoEnabled) {
      this.gtaoPass.setSize(
        Math.max(256, Math.floor(width * this.aoScale)),
        Math.max(256, Math.floor(height * this.aoScale)),
      );
    }
    this.speedCanvas.width = width;
    this.speedCanvas.height = height;
  }

  render(dt: number, speedRatio: number): void {
    if (this.bloomEnabled || this.aoEnabled) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.drawSpeedLines(dt, speedRatio);
  }

  private drawSpeedLines(dt: number, speedRatio: number): void {
    const w = this.speedCanvas.width;
    const h = this.speedCanvas.height;
    const ctx = this.speedCtx;
    ctx.clearRect(0, 0, w, h);

    const intensity = THREE.MathUtils.smoothstep(speedRatio, 0.58, 0.98);
    if (intensity <= 0.01) return;

    const cx = w * 0.5;
    const cy = h * 0.5;
    const maxR = Math.hypot(cx, cy);

    ctx.save();
    ctx.lineCap = 'round';
    for (const line of this.lines) {
      line.dist += line.speed * dt * (1.2 + intensity * 1.4);
      if (line.dist > 1.05) {
        line.dist = 0.42 + Math.random() * 0.15;
        line.angle = Math.random() * Math.PI * 2;
      }
      const r0 = line.dist * maxR;
      const r1 = (line.dist + line.len * (0.6 + intensity * 0.7)) * maxR;
      const cos = Math.cos(line.angle);
      const sin = Math.sin(line.angle);

      ctx.strokeStyle = `rgba(255, 232, 200, ${line.alpha * intensity * 0.42})`;
      ctx.lineWidth = 1.4 + intensity * 1.5;
      ctx.beginPath();
      ctx.moveTo(cx + cos * r0, cy + sin * r0);
      ctx.lineTo(cx + cos * r1, cy + sin * r1);
      ctx.stroke();
    }
    ctx.restore();
  }
}
