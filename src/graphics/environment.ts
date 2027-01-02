import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export interface EnvironmentSystem {
  sunDirection: THREE.Vector3;
  update(dt: number, lapProgress: number): void;
  dispose(): void;
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createClearGoldenSky(sunDir: THREE.Vector3): THREE.Mesh {
  const skyGeo = new THREE.SphereGeometry(2000, 48, 28);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      topColor: { value: new THREE.Color(0x1856d6) },
      midColor: { value: new THREE.Color(0x528ee4) },
      horizonColor: { value: new THREE.Color(0xc7b1d1) },
      sunGlowColor: { value: new THREE.Color(0xffdcb8) },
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
      uniform vec3 uSunDir;
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunGlowColor;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.24, h));
        col = mix(col, topColor, smoothstep(0.20, 0.72, h));

        float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
        col += sunGlowColor * pow(sunDot, 10.0) * 0.36;
        col += vec3(1.0, 0.96, 0.85) * smoothstep(0.9982, 0.9997, sunDot) * 1.4;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(skyGeo, skyMat);
}

function createSoftCloudTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const puffs = [
    [128, 134, 68, 0.62],
    [84, 146, 52, 0.52],
    [172, 146, 54, 0.52],
    [108, 106, 54, 0.58],
    [152, 110, 50, 0.54],
    [54, 158, 38, 0.4],
    [200, 158, 38, 0.4],
  ];
  for (const [px, py, pr, alpha] of puffs) {
    const g = ctx.createRadialGradient(px, py, pr * 0.12, px, py, pr);
    g.addColorStop(0, `rgba(255, 250, 244, ${alpha})`);
    g.addColorStop(0.55, `rgba(255, 232, 208, ${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(255, 224, 195, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMistTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 8, 128, 128, 124);
  grad.addColorStop(0, 'rgba(226, 220, 235, 0.32)');
  grad.addColorStop(0.5, 'rgba(218, 212, 228, 0.14)');
  grad.addColorStop(1, 'rgba(210, 205, 220, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function setupGoldenHourEnvironment(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  onEnvReady?: (envMap: THREE.Texture) => void,
): EnvironmentSystem {
  // Low golden-hour sun from one side (~15 deg elevation) casting long diagonal shadows
  const sunDirection = new THREE.Vector3(-0.74, 0.26, -0.62).normalize();
  const rand = createSeededRandom(7701);

  // Clean atmospheric fog that deepens slightly in mountain & nature zones
  const fog = new THREE.FogExp2(0x9fb0c7, 0.00028);
  scene.fog = fog;

  // Restrained ambient hemisphere fill so shaded faces & cast shadows are clearly darker
  const hemiLight = new THREE.HemisphereLight(0x8bb6e8, 0x221f26, 0.28);
  scene.add(hemiLight);

  // Clear color-graded sky dome (excluded from AO pass)
  const skyDome = createClearGoldenSky(sunDirection);
  skyDome.userData.noAO = true;
  scene.add(skyDome);

  // Layered drifting clouds high in the upper sky (keeps distant Mount Fuji peak clean against blue sky)
  const cloudCount = 68;
  const cloudTex = createSoftCloudTexture();
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTex,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  const cloudGeo = new THREE.PlaneGeometry(240, 120);
  const cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  cloudMesh.frustumCulled = false;
  cloudMesh.userData.noAO = true;

  const cloudData: { angle: number; dist: number; y: number; scale: number; speed: number }[] = [];
  const dummy = new THREE.Object3D();
  for (let i = 0; i < cloudCount; i++) {
    cloudData.push({
      angle: rand() * Math.PI * 2,
      dist: 680 + rand() * 820,
      y: 330 + rand() * 190,
      scale: 0.8 + rand() * 1.4,
      speed: 0.0018 + rand() * 0.0022,
    });
  }
  scene.add(cloudMesh);

  // Volumetric-style drifting valley & mountain mist banks (Mount Fuji, Lake, Sakura & Torii nature areas)
  const mistCount = 72;
  const mistMat = new THREE.MeshBasicMaterial({
    map: createMistTexture(),
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mistGeo = new THREE.PlaneGeometry(180, 62);
  const mistMesh = new THREE.InstancedMesh(mistGeo, mistMat, mistCount);
  mistMesh.frustumCulled = false;
  mistMesh.userData.noAO = true;

  const mistCenters: { x: number; y: number; z: number; yaw: number; scale: number; phase: number }[] = [];
  for (let i = 0; i < mistCount; i++) {
    // Cluster mist softly along valley bases & sakura/torii forest (keep Mount Fuji's snowpeak clear!)
    const isFujiValley = i < 20;
    const x = isFujiValley ? -860 + (rand() - 0.5) * 320 : -520 + rand() * 980;
    const z = isFujiValley ? -55 + (rand() - 0.5) * 760 : -460 + rand() * 520;
    const safeX = x > -60 && x < 240 && z > -240 && z < 320 ? x - 480 : x;
    mistCenters.push({
      x: safeX,
      y: isFujiValley ? 4 + rand() * 10 : 10 + rand() * 18,
      z,
      yaw: rand() * Math.PI,
      scale: isFujiValley ? 1.1 + rand() * 0.9 : 0.75 + rand() * 0.9,
      phase: rand() * Math.PI * 2,
    });
  }
  scene.add(mistMesh);

  // Poly Haven CC0 HDRI exclusively for crisp PBR reflections on cars, glass, buildings & water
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
      // Keep IBL moderate so shaded sides and road shadows maintain strong contrast
      scene.environmentIntensity = 0.36;
      onEnvReady?.(envRT.texture);
    },
    undefined,
    () => {
      // Fallback safely if HDRI unavailable
    },
  );

  let elapsed = 0;

  const updatePositions = (dt: number, lapProgress: number) => {
    elapsed += dt;

    // Gentle sky cloud drift
    for (let i = 0; i < cloudCount; i++) {
      const c = cloudData[i];
      c.angle += c.speed * dt;
      const cx = Math.cos(c.angle) * c.dist;
      const cz = Math.sin(c.angle) * c.dist;
      dummy.position.set(cx, c.y, cz);
      dummy.lookAt(0, c.y * 0.5, 0);
      dummy.scale.setScalar(c.scale);
      dummy.updateMatrix();
      cloudMesh.setMatrixAt(i, dummy.matrix);
    }
    cloudMesh.instanceMatrix.needsUpdate = true;

    // Gentle valley & mountain mist drift
    for (let i = 0; i < mistCount; i++) {
      const m = mistCenters[i];
      const driftX = Math.sin(elapsed * 0.14 + m.phase) * 14;
      const driftZ = Math.cos(elapsed * 0.11 + m.phase) * 10;
      dummy.position.set(m.x + driftX, m.y, m.z + driftZ);
      dummy.rotation.set(0, m.yaw + elapsed * 0.01, 0);
      dummy.scale.setScalar(m.scale);
      dummy.updateMatrix();
      mistMesh.setMatrixAt(i, dummy.matrix);
    }
    mistMesh.instanceMatrix.needsUpdate = true;

    // Slightly deeper mist in forest zones, light crisp air at Lakeside so Mount Fuji & reflection stay clear
    const inForest = lapProgress >= 0.27 && lapProgress < 0.74;
    const targetDensity = inForest ? 0.00038 : 0.00020;
    fog.density = THREE.MathUtils.lerp(fog.density, targetDensity, Math.min(1, dt * 1.5));
  };

  updatePositions(0, 0);

  return {
    sunDirection,
    update: updatePositions,
    dispose() {
      pmrem.dispose();
      envRT?.dispose();
      hdrTex?.dispose();
      cloudTex.dispose();
    },
  };
}
