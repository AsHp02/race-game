import * as THREE from 'three';

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function tileableValueNoise(u: number, v: number, period: number): number {
  const x = ((u % 1) + 1) % 1 * period;
  const y = ((v % 1) + 1) % 1 * period;
  const x0 = Math.floor(x) % period;
  const y0 = Math.floor(y) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const a = hash2D(x0, y0);
  const b = hash2D(x1, y0);
  const c = hash2D(x0, y1);
  const d = hash2D(x1, y1);

  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(a, b, sx),
    THREE.MathUtils.lerp(c, d, sx),
    sy,
  );
}

/**
 * Generates an irregular domain-warped tileable puddle mask texture:
 * R = irregular broken puddle patches (~18-22% coverage)
 * G, B = micro-ripple tangent perturbation
 */
function createPuddleMaskTexture(): THREE.DataTexture {
  const size = 512;
  const data = new Uint8Array(size * size * 4);
  const heights = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Domain warp for irregular organic puddle shapes (breaks up large blobs)
      const warpU = u + (tileableValueNoise(u + 0.17, v + 0.31, 4) - 0.5) * 0.18;
      const warpV = v + (tileableValueNoise(u + 0.73, v + 0.19, 4) - 0.5) * 0.18;

      const n1 = tileableValueNoise(warpU, warpV, 5);
      const n2 = tileableValueNoise(warpU * 1.1, warpV * 1.1, 10) * 0.55;
      const n3 = tileableValueNoise(u, v, 22) * 0.3;
      const raw = (n1 + n2 + n3) / 1.85;

      // Subtle, soft-edged organic rain-dampened patches (sparser coverage, zero harsh glare sheets)
      const puddle = THREE.MathUtils.smoothstep(raw, 0.54, 0.84);
      heights[y * size + x] = raw;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(puddle * 255);
      data[idx + 3] = 255;
    }
  }

  // Tangent perturbation in G/B channels
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      const dx = (heights[y * size + xp] - heights[y * size + xm]) * 7.0;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * 7.0;
      const idx = (y * size + x) * 4;
      data[idx + 1] = Math.round(THREE.MathUtils.clamp(dx * 0.5 + 0.5, 0, 1) * 255);
      data[idx + 2] = Math.round(THREE.MathUtils.clamp(dy * 0.5 + 0.5, 0, 1) * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export class PlanarReflectionSystem {
  readonly renderTarget: THREE.WebGLRenderTarget;
  readonly virtualCamera: THREE.PerspectiveCamera;
  readonly textureMatrix: THREE.Matrix4;
  readonly puddleMask: THREE.DataTexture;

  private readonly timeUniform = { value: 0 };
  private readonly texelUniform = { value: new THREE.Vector2(1 / 640, 1 / 360) };

  private scale: number;
  private readonly normal = new THREE.Vector3(0, 1, 0);
  private readonly reflectorPos = new THREE.Vector3(0, 0, 0);
  private readonly camPos = new THREE.Vector3();
  private readonly view = new THREE.Vector3();
  private readonly lookAtPos = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly rotMat = new THREE.Matrix4();
  private readonly reflPlane = new THREE.Plane();
  private readonly clipPlane = new THREE.Vector4();
  private readonly q = new THREE.Vector4();

  constructor(width: number, height: number, scale: number) {
    this.scale = scale;
    this.virtualCamera = new THREE.PerspectiveCamera();
    this.textureMatrix = new THREE.Matrix4();
    this.puddleMask = createPuddleMaskTexture();

    const rtW = Math.max(128, Math.floor(width * scale));
    const rtH = Math.max(128, Math.floor(height * scale));
    this.texelUniform.value.set(1 / rtW, 1 / rtH);

    this.renderTarget = new THREE.WebGLRenderTarget(rtW, rtH, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
  }

  resize(width: number, height: number, scale = this.scale): void {
    this.scale = scale;
    const rtW = Math.max(128, Math.floor(width * scale));
    const rtH = Math.max(128, Math.floor(height * scale));
    this.renderTarget.setSize(rtW, rtH);
    this.texelUniform.value.set(1 / rtW, 1 / rtH);
  }

  updateTime(elapsedSec: number): void {
    this.timeUniform.value = elapsedSec;
  }

  /**
   * Renders the mirrored y=0 reflection pass with oblique near-plane clipping.
   */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera,
    hiddenDuringReflection: THREE.Object3D[],
  ): void {
    mainCamera.updateMatrixWorld();
    this.camPos.setFromMatrixPosition(mainCamera.matrixWorld);

    this.view.subVectors(this.reflectorPos, this.camPos);
    if (this.view.dot(this.normal) > 0) return;

    this.view.reflect(this.normal).negate().add(this.reflectorPos);

    this.rotMat.extractRotation(mainCamera.matrixWorld);
    this.lookAtPos.set(0, 0, -1).applyMatrix4(this.rotMat).add(this.camPos);

    this.target.subVectors(this.reflectorPos, this.lookAtPos);
    this.target.reflect(this.normal).negate().add(this.reflectorPos);

    this.virtualCamera.position.copy(this.view);
    this.virtualCamera.up.set(0, 1, 0).applyMatrix4(this.rotMat).reflect(this.normal);
    this.virtualCamera.lookAt(this.target);
    this.virtualCamera.far = mainCamera.far;
    this.virtualCamera.updateMatrixWorld();
    this.virtualCamera.projectionMatrix.copy(mainCamera.projectionMatrix);

    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    this.textureMatrix.multiply(this.virtualCamera.projectionMatrix);
    this.textureMatrix.multiply(this.virtualCamera.matrixWorldInverse);

    this.reflPlane.setFromNormalAndCoplanarPoint(this.normal, this.reflectorPos);
    this.reflPlane.applyMatrix4(this.virtualCamera.matrixWorldInverse);
    this.clipPlane.set(
      this.reflPlane.normal.x,
      this.reflPlane.normal.y,
      this.reflPlane.normal.z,
      this.reflPlane.constant,
    );

    const pm = this.virtualCamera.projectionMatrix;
    this.q.x = (Math.sign(this.clipPlane.x) + pm.elements[8]) / pm.elements[0];
    this.q.y = (Math.sign(this.clipPlane.y) + pm.elements[9]) / pm.elements[5];
    this.q.z = -1.0;
    this.q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    this.clipPlane.multiplyScalar(2.0 / this.clipPlane.dot(this.q));

    pm.elements[2] = this.clipPlane.x;
    pm.elements[6] = this.clipPlane.y;
    pm.elements[10] = this.clipPlane.z + 1.0 - 0.003;
    pm.elements[14] = this.clipPlane.w;

    const prevVisibility = hiddenDuringReflection.map((obj) => obj.visible);
    for (const obj of hiddenDuringReflection) {
      obj.visible = false;
    }

    const prevTarget = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;

    try {
      renderer.setRenderTarget(this.renderTarget);
      renderer.state.buffers.depth.setMask(true);
      renderer.clear();
      renderer.render(scene, this.virtualCamera);
    } finally {
      renderer.shadowMap.autoUpdate = prevShadowAuto;
      renderer.setRenderTarget(prevTarget);
      hiddenDuringReflection.forEach((obj, i) => {
        obj.visible = prevVisibility[i];
      });
    }
  }

  /**
   * Injects irregular rippled & softly blurred puddle reflections over
   * rougher dark asphalt while preserving all received sun shadows.
   */
  attachToRoadMaterial(material: THREE.MeshStandardMaterial): void {
    const uReflectMap = { value: this.renderTarget.texture };
    const uReflectMatrix = { value: this.textureMatrix };
    const uPuddleMap = { value: this.puddleMask };
    const uTime = this.timeUniform;
    const uReflTexel = this.texelUniform;

    material.onBeforeCompile = (shader) => {
      shader.uniforms.uReflectMap = uReflectMap;
      shader.uniforms.uReflectMatrix = uReflectMatrix;
      shader.uniforms.uPuddleMap = uPuddleMap;
      shader.uniforms.uTime = uTime;
      shader.uniforms.uReflTexel = uReflTexel;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform mat4 uReflectMatrix;
          varying vec4 vReflectCoord;
          varying vec3 vRoadWorldPos;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec4 roadWorldPos = modelMatrix * vec4(transformed, 1.0);
          vRoadWorldPos = roadWorldPos.xyz;
          vReflectCoord = uReflectMatrix * roadWorldPos;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uReflectMap;
          uniform sampler2D uPuddleMap;
          uniform float uTime;
          uniform vec2 uReflTexel;
          varying vec4 vReflectCoord;
          varying vec3 vRoadWorldPos;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          vec4 puddleSampleRough = texture2D(uPuddleMap, vRoadWorldPos.xz * 0.044);
          float puddleMaskVal = puddleSampleRough.r;
          roughnessFactor = mix(max(roughnessFactor, 0.88), 0.36, puddleMaskVal * 0.85);`,
        )
        .replace(
          '#include <opaque_fragment>',
          `
          if (vReflectCoord.w > 0.001) {
            vec4 puddleSample = texture2D(uPuddleMap, vRoadWorldPos.xz * 0.044);
            float puddle = puddleSample.r;
            if (puddle > 0.01) {
              vec2 animRipple = vec2(
                sin(vRoadWorldPos.x * 3.1 + uTime * 2.0) * cos(vRoadWorldPos.z * 2.7 - uTime * 1.6),
                cos(vRoadWorldPos.z * 3.3 + uTime * 1.8) * sin(vRoadWorldPos.x * 2.4 + uTime * 1.4)
              ) * 0.0022;
              vec2 ripple = ((puddleSample.gb - 0.5) * 0.009 + animRipple) * puddle;
              vec2 baseUv = clamp(vReflectCoord.xy / vReflectCoord.w + ripple, vec2(0.004), vec2(0.996));

              // Soft blurred planar reflection with compressed sky highlights so puddles never glare white
              vec2 blurStep = uReflTexel * mix(2.6, 1.5, puddle);
              vec3 reflCol = texture2D(uReflectMap, baseUv).rgb * 0.36;
              reflCol += texture2D(uReflectMap, clamp(baseUv + vec2(blurStep.x, blurStep.y), vec2(0.004), vec2(0.996))).rgb * 0.16;
              reflCol += texture2D(uReflectMap, clamp(baseUv + vec2(-blurStep.x, blurStep.y), vec2(0.004), vec2(0.996))).rgb * 0.16;
              reflCol += texture2D(uReflectMap, clamp(baseUv + vec2(blurStep.x, -blurStep.y), vec2(0.004), vec2(0.996))).rgb * 0.16;
              reflCol += texture2D(uReflectMap, clamp(baseUv + vec2(-blurStep.x, -blurStep.y), vec2(0.004), vec2(0.996))).rgb * 0.16;
              reflCol = reflCol / (1.0 + reflCol * 0.85);

              vec3 viewDirW = normalize(cameraPosition - vRoadWorldPos);
              float ndv = clamp(viewDirW.y, 0.0, 1.0);
              float fresnel = mix(0.06, 0.24, pow(1.0 - ndv, 3.0));

              // Subtle feathered reflection preserving shadows without excessive water shine
              vec3 puddleBase = outgoingLight * mix(1.0, 0.76, puddle);
              float reflBlend = puddle * fresnel * 0.55;
              outgoingLight = mix(puddleBase, reflCol, reflBlend);
            }
          }
          #include <opaque_fragment>`,
        );
    };

    material.customProgramCacheKey = () => 'kaze-wet-road-planar-v2';
    material.needsUpdate = true;
  }

  dispose(): void {
    this.renderTarget.dispose();
    this.puddleMask.dispose();
  }
}
