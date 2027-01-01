import * as THREE from 'three';

const SHADOW_FRUSTUM_HALF = 76;
const SHADOW_DISTANCE = 175;

export class SunShadowController {
  readonly light: THREE.DirectionalLight;
  private readonly sunDir: THREE.Vector3;
  private mapSize: number;

  constructor(scene: THREE.Scene, sunDirection: THREE.Vector3, initialSize: number) {
    this.sunDir = sunDirection.clone().normalize();
    this.mapSize = initialSize;

    // Natural warm golden-hour sunlight
    this.light = new THREE.DirectionalLight(0xffdfb0, 2.85);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(initialSize, initialSize);
    this.light.shadow.camera.near = 10;
    this.light.shadow.camera.far = 380;
    this.light.shadow.camera.left = -SHADOW_FRUSTUM_HALF;
    this.light.shadow.camera.right = SHADOW_FRUSTUM_HALF;
    this.light.shadow.camera.top = SHADOW_FRUSTUM_HALF;
    this.light.shadow.camera.bottom = -SHADOW_FRUSTUM_HALF;
    this.light.shadow.bias = -0.00035;
    this.light.shadow.normalBias = 0.02;
    this.light.shadow.radius = 2.6;

    scene.add(this.light);
    scene.add(this.light.target);
  }

  setMapSize(size: number): void {
    if (this.mapSize === size) return;
    this.mapSize = size;
    this.light.shadow.mapSize.set(size, size);
    if (this.light.shadow.map) {
      this.light.shadow.map.dispose();
      this.light.shadow.map = null;
    }
  }

  /**
   * Moves the directional shadow frustum with the player car and snaps to
   * world texel increments to eliminate shadow-edge crawling/shimmer.
   */
  update(playerPos: THREE.Vector3): void {
    const texelWorldSize = (SHADOW_FRUSTUM_HALF * 2) / this.mapSize;
    const snapX = Math.round(playerPos.x / texelWorldSize) * texelWorldSize;
    const snapZ = Math.round(playerPos.z / texelWorldSize) * texelWorldSize;

    this.light.target.position.set(snapX, 0, snapZ);
    this.light.target.updateMatrixWorld();

    this.light.position.set(
      snapX + this.sunDir.x * SHADOW_DISTANCE,
      this.sunDir.y * SHADOW_DISTANCE,
      snapZ + this.sunDir.z * SHADOW_DISTANCE,
    );
  }
}
