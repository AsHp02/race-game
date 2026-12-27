import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export interface EnvironmentSystem {
  sunDirection: THREE.Vector3;
  dispose(): void;
}

function createFallbackSky(): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(1800, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x1f2347) },
      midColor: { value: new THREE.Color(0x9a4c6b) },
      horizonColor: { value: new THREE.Color(0xfca55d) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.25, h));
        col = mix(col, topColor, smoothstep(0.22, 0.78, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(skyGeo, skyMat);
}

function createSunGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
  grad.addColorStop(0, 'rgba(255, 250, 230, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 210, 130, 0.92)');
  grad.addColorStop(0.45, 'rgba(255, 140, 75, 0.35)');
  grad.addColorStop(1, 'rgba(255, 120, 60, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function setupGoldenHourEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  onEnvReady?: (envMap: THREE.Texture) => void,
): EnvironmentSystem {
  const sunDirection = new THREE.Vector3(-0.66, 0.23, -0.71).normalize();

  // Warm golden-hour twilight fog
  scene.fog = new THREE.FogExp2(0x3a2538, 0.00085);

  // Hemisphere fill: warm sunset amber sky / cool twilight indigo bounce
  const hemiLight = new THREE.HemisphereLight(0xf6a96c, 0x221d38, 0.52);
  scene.add(hemiLight);

  // Instant gradient fallback sky until HDRI loads
  const fallbackSky = createFallbackSky();
  scene.add(fallbackSky);

  // Glowing golden sun sprite in the sky so puddles & lake catch the sun
  const sunMat = new THREE.SpriteMaterial({
    map: createSunGlowTexture(),
    color: 0xffd28e,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const sunSprite = new THREE.Sprite(sunMat);
  sunSprite.position.copy(sunDirection).multiplyScalar(1350);
  sunSprite.scale.set(280, 280, 1);
  scene.add(sunSprite);

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  let envRT: THREE.WebGLRenderTarget | null = null;
  let hdrTex: THREE.DataTexture | null = null;

  const rgbeLoader = new RGBELoader();
  rgbeLoader.load(
    '/assets/sky_golden_hour.hdr',
    (loadedHdr) => {
      loadedHdr.mapping = THREE.EquirectangularReflectionMapping;
      hdrTex = loadedHdr;
      envRT = pmrem.fromEquirectangular(loadedHdr);
      scene.environment = envRT.texture;
      scene.environmentIntensity = 0.58;
      scene.background = loadedHdr;
      scene.backgroundIntensity = 0.42;
      scene.backgroundBlurriness = 0.02;

      scene.remove(fallbackSky);
      fallbackSky.geometry.dispose();
      (fallbackSky.material as THREE.Material).dispose();

      onEnvReady?.(envRT.texture);
    },
    undefined,
    () => {
      // Fallback already active if HDR fails to load
    },
  );

  return {
    sunDirection,
    dispose() {
      pmrem.dispose();
      envRT?.dispose();
      hdrTex?.dispose();
    },
  };
}
