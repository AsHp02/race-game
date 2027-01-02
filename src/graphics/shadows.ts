import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';

/**
 * Soft Cascaded Shadow Maps (CSM) controller.
 * Provides crisp near-camera shadows for cars, poles, kerbs, and awnings
 * while maintaining wide coverage for skyscrapers, trees, and torii gates.
 */
export class SunShadowController {
  readonly csm: CSM;
  private readonly setupMaterials = new WeakSet<THREE.Material>();
  private mapSize: number;

  constructor(
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    sunDirection: THREE.Vector3,
    initialSize: number,
  ) {
    this.mapSize = initialSize;
    // CSM expects lightDirection pointing FROM light TOWARD scene (-sunDirection)
    const lightDir = sunDirection.clone().negate().normalize();

    this.csm = new CSM({
      maxFar: 220,
      cascades: 3,
      mode: 'practical',
      parent: scene,
      shadowMapSize: initialSize,
      lightDirection: lightDir,
      lightIntensity: 3.1,
      lightNear: 1,
      lightFar: 500,
      lightMargin: 110,
      shadowBias: -0.00025,
      camera,
    });
    this.csm.fade = true;

    for (const light of this.csm.lights) {
      light.color.setHex(0xffbe78);
      light.shadow.normalBias = 0.014;
      light.shadow.radius = 2.2;
    }
  }

  /**
   * Registers a material with CSM while preserving any existing onBeforeCompile hook
   * (such as the wet-road planar reflection shader).
   */
  registerMaterial(mat: THREE.Material): void {
    if (this.setupMaterials.has(mat)) return;
    if (
      !(mat instanceof THREE.MeshStandardMaterial) &&
      !(mat instanceof THREE.MeshPhysicalMaterial)
    ) {
      return;
    }
    this.setupMaterials.add(mat);

    const prevCompile = mat.onBeforeCompile;
    const prevKey = mat.customProgramCacheKey?.bind(mat);

    this.csm.setupMaterial(mat);
    const csmCompile = mat.onBeforeCompile;

    mat.onBeforeCompile = (shader, renderer) => {
      csmCompile?.call(mat, shader, renderer);
      prevCompile?.call(mat, shader, renderer);
    };
    if (prevKey) {
      mat.customProgramCacheKey = () => `${prevKey()}-csm`;
    }
    mat.needsUpdate = true;
  }

  registerScene(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat) this.registerMaterial(mat);
        }
      }
    });
  }

  setMapSize(size: number): void {
    if (this.mapSize === size) return;
    this.mapSize = size;
    this.csm.shadowMapSize = size;
    for (const light of this.csm.lights) {
      light.shadow.mapSize.set(size, size);
      if (light.shadow.map) {
        light.shadow.map.dispose();
        light.shadow.map = null;
      }
    }
    this.csm.updateFrustums();
  }

  updateFrustums(): void {
    this.csm.updateFrustums();
  }

  update(): void {
    this.csm.update();
  }

  dispose(): void {
    this.csm.remove();
    this.csm.dispose();
  }
}
