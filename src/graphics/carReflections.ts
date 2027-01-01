import * as THREE from 'three';
import { CarVisualRig } from '../vehicles/carModel';

export class CarReflectionProbe {
  private cubeRT: THREE.WebGLCubeRenderTarget | null = null;
  private cubeCamera: THREE.CubeCamera | null = null;
  private frameCounter = 0;
  private size = 0;
  private updateInterval = 4;

  configure(size: number, updateInterval: number): void {
    this.updateInterval = updateInterval;
    if (size <= 0) {
      this.cubeRT?.dispose();
      this.cubeRT = null;
      this.cubeCamera = null;
      this.size = 0;
      return;
    }

    if (this.size === size && this.cubeRT) return;
    this.cubeRT?.dispose();
    this.size = size;
    this.cubeRT = new THREE.WebGLCubeRenderTarget(size, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      type: THREE.HalfFloatType,
    });
    this.cubeCamera = new THREE.CubeCamera(0.6, 260, this.cubeRT);
    this.frameCounter = 0;
  }

  applyToCar(rig: CarVisualRig, fallbackEnv: THREE.Texture | null): void {
    const env = this.cubeRT ? this.cubeRT.texture : fallbackEnv;
    for (const m of rig.paintMaterials) {
      if (m.envMap !== env) {
        m.envMap = env;
        m.needsUpdate = true;
      }
    }
    for (const m of rig.glassMaterials) {
      if (m.envMap !== env) {
        m.envMap = env;
        m.needsUpdate = true;
      }
    }
  }

  update(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    playerCar: CarVisualRig,
    carPos: THREE.Vector3,
    force = false,
  ): void {
    if (!this.cubeCamera || !this.cubeRT) return;
    this.frameCounter++;
    if (!force && this.frameCounter % this.updateInterval !== 0) return;

    this.cubeCamera.position.set(carPos.x, carPos.y + 0.85, carPos.z);
    const wasVisible = playerCar.root.visible;
    playerCar.root.visible = false;
    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;

    try {
      this.cubeCamera.update(renderer, scene);
    } finally {
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setRenderTarget(prevTarget);
      playerCar.root.visible = wasVisible;
    }

    this.applyToCar(playerCar, scene.environment);
  }

  dispose(): void {
    this.cubeRT?.dispose();
  }
}
