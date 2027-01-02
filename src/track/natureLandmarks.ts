import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BARRIER_HALF_WIDTH, TrackSpline } from './spline';
import { createRibbonGeometry } from './roadMesh';

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function createFallbackGrassTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#334227';
  ctx.fillRect(0, 0, size, size);
  const rand = createSeededRandom(911);
  for (let i = 0; i < 6000; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const g = 55 + Math.floor(rand() * 45);
    ctx.fillStyle = `rgb(${Math.floor(g * 0.72)},${g},${Math.floor(g * 0.55)})`;
    ctx.fillRect(x, y, 2, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createStonePathTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  const rand = createSeededRandom(7321);

  // Mossy gravel mortar bed
  ctx.fillStyle = '#47463e';
  ctx.fillRect(0, 0, w, h);

  // Stepping flagstones
  const cols = 3;
  const rows = 4;
  const cw = w / cols;
  const ch = h / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const jitterX = (rand() - 0.5) * 10;
      const sx = col * cw + 6 + jitterX;
      const sy = r * ch + 6;
      const sw = cw - 14;
      const sh = ch - 12;
      const tone = 105 + Math.floor(rand() * 35);
      ctx.fillStyle = `rgb(${tone},${tone - 3},${tone - 9})`;
      ctx.beginPath();
      ctx.roundRect(sx, sy, sw, sh, 8);
      ctx.fill();
      ctx.strokeStyle = '#33362d';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createWaterNormalTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const dx =
        Math.cos(u * 4 + v * 2) * 0.4 +
        Math.cos(u * 9 - v * 5) * 0.25 +
        Math.sin(u * 15 + v * 11) * 0.12;
      const dy =
        Math.sin(v * 5 - u * 3) * 0.4 +
        Math.sin(v * 11 + u * 6) * 0.25 +
        Math.cos(v * 17 - u * 9) * 0.12;
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.round(THREE.MathUtils.clamp(dx * 0.5 + 0.5, 0, 1) * 255);
      img.data[idx + 1] = Math.round(THREE.MathUtils.clamp(dy * 0.5 + 0.5, 0, 1) * 255);
      img.data[idx + 2] = 245;
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Generates an alpha-cutout cherry blossom foliage texture with
 * individual 5-petal sakura flowers, inner shading, and branchlet twigs.
 */
function createSakuraBlossomTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const rand = createSeededRandom(4409);

  ctx.clearRect(0, 0, size, size);

  // Fine dark branchlet twigs inside the cluster
  ctx.strokeStyle = 'rgba(66, 40, 36, 0.72)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 14; i++) {
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.85);
    const ex = size * (0.15 + rand() * 0.7);
    const ey = size * (0.12 + rand() * 0.65);
    ctx.quadraticCurveTo(size * (0.35 + rand() * 0.3), size * 0.5, ex, ey);
    ctx.stroke();
  }

  // Draw ~170 overlapping 5-petal cherry blossoms concentrated inside a soft organic silhouette
  const drawFlower = (cx: number, cy: number, radius: number, rot: number, tone: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    const baseHue = tone > 0.66 ? '#ffe4f0' : tone > 0.3 ? '#fbcfe8' : '#f9a8d4';
    ctx.fillStyle = baseHue;
    for (let p = 0; p < 5; p++) {
      ctx.save();
      ctx.rotate((p * Math.PI * 2) / 5);
      ctx.beginPath();
      ctx.ellipse(0, -radius * 0.58, radius * 0.38, radius * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Deep rose center
    ctx.fillStyle = '#db2777';
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (let i = 0; i < 190; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.65) * (size * 0.42);
    const fx = size * 0.5 + Math.cos(a) * r;
    const fy = size * 0.48 + Math.sin(a) * r * 0.85;
    const fRadius = 14 + rand() * 18;
    drawFlower(fx, fy, fRadius, rand() * Math.PI * 2, rand());
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds textured grass terrain, gravel shoulders, stone walking paths,
 * shoreline stone embankment, and rippled water right beside the lakeside road.
 */
export function buildTerrainAndWater(spline: TrackSpline): {
  group: THREE.Group;
  updateWater(dt: number): void;
} {
  const group = new THREE.Group();
  const texLoader = new THREE.TextureLoader();

  // 1. Textured Grass Terrain
  const fallbackGrass = createFallbackGrassTexture();
  fallbackGrass.repeat.set(95, 95);
  const grassMat = new THREE.MeshStandardMaterial({
    map: fallbackGrass,
    color: 0x8da377,
    roughness: 0.92,
    metalness: 0.02,
  });

  texLoader.load('/assets/grass_diff.jpg', (gDiff) => {
    gDiff.wrapS = THREE.RepeatWrapping;
    gDiff.wrapT = THREE.RepeatWrapping;
    gDiff.repeat.set(95, 95);
    gDiff.colorSpace = THREE.SRGBColorSpace;
    gDiff.anisotropy = 4;
    grassMat.map = gDiff;
    grassMat.needsUpdate = true;
  });

  texLoader.load('/assets/grass_nor.jpg', (gNor) => {
    gNor.wrapS = THREE.RepeatWrapping;
    gNor.wrapT = THREE.RepeatWrapping;
    gNor.repeat.set(95, 95);
    grassMat.normalMap = gNor;
    grassMat.normalScale.set(0.75, 0.75);
    grassMat.needsUpdate = true;
  });

  // Main countryside grass east of Zone 4 lakeside (X >= -140)
  const eastGround = new THREE.Mesh(new THREE.PlaneGeometry(1800, 2200), grassMat);
  eastGround.rotation.x = -Math.PI / 2;
  eastGround.position.set(760, -0.06, -100);
  eastGround.receiveShadow = true;
  group.add(eastGround);

  // Far northern & southern shores framing the lake
  const southShore = new THREE.Mesh(new THREE.PlaneGeometry(1400, 620), grassMat);
  southShore.rotation.x = -Math.PI / 2;
  southShore.position.set(-840, -0.07, 740);
  southShore.receiveShadow = true;
  group.add(southShore);

  const northShore = new THREE.Mesh(new THREE.PlaneGeometry(1400, 620), grassMat);
  northShore.rotation.x = -Math.PI / 2;
  northShore.position.set(-840, -0.07, -760);
  northShore.receiveShadow = true;
  group.add(northShore);

  // Infield grass ribbon hugging the INSIDE (east) of Zone 4 so grass meets the road cleanly
  const infieldGrassGeo = createRibbonGeometry(spline, -125, -BARRIER_HALF_WIDTH, -0.048, -0.048, 1 / 25);
  const infieldGrass = new THREE.Mesh(infieldGrassGeo, grassMat);
  infieldGrass.receiveShadow = true;
  group.add(infieldGrass);

  // 2. Roadside Gravel Shoulders & Japanese Stone Walking Paths (Sakura, Torii & Lakeside)
  const gravelMat = new THREE.MeshStandardMaterial({
    color: 0x9c978d,
    roughness: 0.94,
    metalness: 0.02,
  });
  texLoader.load('/assets/gravel_diff.jpg', (grDiff) => {
    grDiff.wrapS = THREE.RepeatWrapping;
    grDiff.wrapT = THREE.RepeatWrapping;
    grDiff.colorSpace = THREE.SRGBColorSpace;
    grDiff.anisotropy = 4;
    gravelMat.map = grDiff;
    gravelMat.needsUpdate = true;
  });

  const buildZoneStrip = (
    startT: number,
    endT: number,
    innerOff: number,
    outerOff: number,
    y: number,
    vScale: number,
    mat: THREE.Material,
  ) => {
    const startIdx = Math.floor(startT * spline.samples.length);
    const endIdx = Math.floor(endT * spline.samples.length);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    let count = 0;
    for (let i = startIdx; i <= endIdx; i++) {
      const s = spline.samples[i % spline.samples.length];
      const v = s.distance * vScale;
      const p0x = s.point.x + s.right.x * innerOff;
      const p0z = s.point.z + s.right.z * innerOff;
      const p1x = s.point.x + s.right.x * outerOff;
      const p1z = s.point.z + s.right.z * outerOff;
      positions.push(p0x, y, p0z, p1x, y, p1z);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, v, 1, v);
      count++;
    }
    for (let i = 0; i < count - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  // Gravel shoulders on both sides through Sakura Avenue & Torii Pass (0.28 .. 0.74)
  buildZoneStrip(0.28, 0.74, -BARRIER_HALF_WIDTH - 3.6, -BARRIER_HALF_WIDTH, -0.025, 1 / 5, gravelMat);
  buildZoneStrip(0.28, 0.74, BARRIER_HALF_WIDTH, BARRIER_HALF_WIDTH + 3.6, -0.025, 1 / 5, gravelMat);

  // Gravel shoulder on both sides of Lakeside Road (0.74 .. 0.96)
  buildZoneStrip(0.74, 0.96, -BARRIER_HALF_WIDTH - 3.2, -BARRIER_HALF_WIDTH, -0.025, 1 / 5, gravelMat);
  buildZoneStrip(0.74, 0.94, BARRIER_HALF_WIDTH, BARRIER_HALF_WIDTH + 2.4, -0.02, 1 / 5, gravelMat);

  // Stone walking paths flanking Sakura Avenue & Torii Pass
  const pathTex = createStonePathTexture();
  const pathMat = new THREE.MeshStandardMaterial({
    map: pathTex,
    roughness: 0.86,
    metalness: 0.04,
  });
  buildZoneStrip(0.285, 0.735, -BARRIER_HALF_WIDTH - 6.8, -BARRIER_HALF_WIDTH - 3.8, -0.015, 1 / 4, pathMat);
  buildZoneStrip(0.285, 0.735, BARRIER_HALF_WIDTH + 3.8, BARRIER_HALF_WIDTH + 6.8, -0.015, 1 / 4, pathMat);

  // Stone seawall curb dropping from Lakeside gravel shoulder down into the water
  const seawallMat = new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.85 });
  buildZoneStrip(0.73, 0.93, BARRIER_HALF_WIDTH + 2.4, BARRIER_HALF_WIDTH + 3.2, -0.02, 1 / 5, seawallMat);

  // 3. Single Seamless Mirror-Calm Lake Fuji (Zero overlapping water strips + crisp Sakasa-Fuji sky mirror)
  const waterNormal = createWaterNormalTexture();
  waterNormal.repeat.set(30, 30);
  const lakeMat = new THREE.MeshStandardMaterial({
    color: 0x3b6cb5,
    metalness: 0.68,
    roughness: 0.09,
    normalMap: waterNormal,
    normalScale: new THREE.Vector2(0.018, 0.045),
    envMapIntensity: 0.72,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });

  // Reflected sky gradient basin floor beneath the translucent lake surface & Inverted Fuji
  const lakeSkyMirrorMat = new THREE.ShaderMaterial({
    fog: false,
    depthWrite: true,
    uniforms: {
      nearCol: { value: new THREE.Color(0x2d62ba) },
      midCol: { value: new THREE.Color(0x6494d8) },
      farCol: { value: new THREE.Color(0xc5aed0) },
    },
    vertexShader: `
      varying vec3 vLakePos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vLakePos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 nearCol;
      uniform vec3 midCol;
      uniform vec3 farCol;
      varying vec3 vLakePos;
      void main() {
        float t = clamp((-vLakePos.x - 240.0) / 1400.0, 0.0, 1.0);
        vec3 col = mix(nearCol, midCol, smoothstep(0.0, 0.42, t));
        col = mix(col, farCol, smoothstep(0.40, 0.95, t));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const lakeSkyMirror = new THREE.Mesh(new THREE.PlaneGeometry(2300, 1600), lakeSkyMirrorMat);
  lakeSkyMirror.rotation.x = -Math.PI / 2;
  lakeSkyMirror.position.set(-1290, -280, -35);
  lakeSkyMirror.userData.noAO = true;
  group.add(lakeSkyMirror);

  // Single continuous water plane extending cleanly under the seawall (-140 westwards; infield grass covers east)
  const lakeBasin = new THREE.Mesh(new THREE.PlaneGeometry(2250, 1500), lakeMat);
  lakeBasin.rotation.x = -Math.PI / 2;
  lakeBasin.position.set(-1265, -0.146, -35);
  lakeBasin.userData.noAO = true;
  group.add(lakeBasin);

  return {
    group,
    updateWater(dt: number) {
      waterNormal.offset.x = (waterNormal.offset.x + dt * 0.005) % 1;
      waterNormal.offset.y = (waterNormal.offset.y + dt * 0.003) % 1;
    },
  };
}

/**
 * Builds instanced organic branching Sakura trees with alpha-textured blossom cards
 * (no faceted blobs) placed safely clear of the chase camera.
 */
export function buildSakuraTrees(
  transforms: { pos: THREE.Vector3; yaw: number; scale: number }[],
): THREE.Group {
  const group = new THREE.Group();
  if (transforms.length === 0) return group;

  const dummy = new THREE.Object3D();

  // 1. Merged branching trunk + 4 ascending limbs + secondary twigs
  const barkParts: THREE.BufferGeometry[] = [];
  const mainTrunk = new THREE.CylinderGeometry(0.22, 0.42, 3.0, 9);
  mainTrunk.translate(0, 1.5, 0);
  barkParts.push(mainTrunk);

  const limbAngles = [0.2, 1.85, 3.35, 4.9];
  for (let i = 0; i < limbAngles.length; i++) {
    const a = limbAngles[i];
    const len = 2.6 + (i % 2) * 0.45;
    const limb = new THREE.CylinderGeometry(0.09, 0.2, len, 7);
    limb.translate(0, len * 0.5, 0);
    limb.rotateZ(0.56 + (i % 2) * 0.12);
    limb.rotateY(a);
    limb.translate(0, 2.55, 0);
    barkParts.push(limb);

    // Secondary twig extending from upper limb
    const twig = new THREE.CylinderGeometry(0.04, 0.09, 1.4, 6);
    twig.translate(0, 0.7, 0);
    twig.rotateZ(0.85);
    twig.rotateY(a + 0.55);
    twig.translate(Math.sin(a) * 1.1, 4.1, Math.cos(a) * 1.1);
    barkParts.push(twig);
  }

  const mergedBarkGeo = mergeGeometries(barkParts, false)!;
  barkParts.forEach((g) => g.dispose());

  const trunkMat = new THREE.MeshStandardMaterial({
    color: 0x3b2924,
    roughness: 0.92,
    metalness: 0.03,
  });
  const trunks = new THREE.InstancedMesh(mergedBarkGeo, trunkMat, transforms.length);
  trunks.castShadow = true;
  trunks.receiveShadow = true;

  // 2. Textured Sakura Blossom Canopy Cards (3 crossed angled planes per tuft, 5 tufts per tree)
  const blossomTex = createSakuraBlossomTexture();
  const blossomMat = new THREE.MeshStandardMaterial({
    map: blossomTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.8,
    metalness: 0.02,
    emissive: 0xf472b6,
    emissiveIntensity: 0.08,
  });

  const tuftParts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 4; k++) {
    const card = new THREE.PlaneGeometry(3.4, 3.1);
    card.rotateX((k % 2 === 0 ? 1 : -1) * 0.42);
    card.rotateY((k * Math.PI) / 4);
    tuftParts.push(card);
  }
  const horizCard = new THREE.PlaneGeometry(3.5, 3.5);
  horizCard.rotateX(-Math.PI / 2);
  horizCard.translate(0, 0.4, 0);
  tuftParts.push(horizCard);

  const tuftGeo = mergeGeometries(tuftParts, false)!;
  tuftParts.forEach((g) => g.dispose());

  const tuftsPerTree = 5;
  const canopies = new THREE.InstancedMesh(
    tuftGeo,
    blossomMat,
    transforms.length * tuftsPerTree,
  );
  canopies.castShadow = true;
  canopies.receiveShadow = true;

  const palette = [
    new THREE.Color(0xfbcfe8),
    new THREE.Color(0xf9a8d4),
    new THREE.Color(0xfde2e4),
    new THREE.Color(0xfda4af),
  ];

  // Keep canopy height comfortably above chase camera (y >= 4.7m)
  const tuftOffsets: [number, number, number, number][] = [
    [0, 5.9, 0, 1.18],
    [1.65, 5.15, 0.9, 0.92],
    [-1.55, 5.25, -0.85, 0.95],
    [0.9, 5.05, -1.65, 0.88],
    [-1.2, 5.35, 1.45, 0.9],
  ];

  transforms.forEach((t, idx) => {
    dummy.position.set(t.pos.x, 0, t.pos.z);
    dummy.rotation.set(0, t.yaw, 0);
    dummy.scale.setScalar(t.scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);

    const cos = Math.cos(t.yaw);
    const sin = Math.sin(t.yaw);
    tuftOffsets.forEach(([ox, oy, oz, cs], tIdx) => {
      const wx = t.pos.x + (ox * cos - oz * sin) * t.scale;
      const wz = t.pos.z + (ox * sin + oz * cos) * t.scale;
      dummy.position.set(wx, oy * t.scale, wz);
      dummy.rotation.set(0, t.yaw + tIdx * 0.9, 0);
      dummy.scale.setScalar(t.scale * cs);
      dummy.updateMatrix();
      const instId = idx * tuftsPerTree + tIdx;
      canopies.setMatrixAt(instId, dummy.matrix);
      canopies.setColorAt(instId, palette[(idx + tIdx) % palette.length]);
    });
  });

  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;

  group.add(trunks, canopies);
  return group;
}

/**
 * Builds the iconic wide, flat-topped snow-capped Mount Fuji with alpenglow shading,
 * far pine shoreline foothills & village lights, and a mirrored Sakasa-Fuji lake reflection.
 */
export function buildMountFuji(): {
  group: THREE.Group;
  reflectionSkipObjects: THREE.Object3D[];
  update(dt: number): void;
} {
  const group = new THREE.Group();
  const reflectionSkipObjects: THREE.Object3D[] = [];

  const radialSegs = 128;
  const heightSegs = 48;
  const topRadius = 92;
  const baseRadius = 680;
  const peakHeight = 242;

  // Sweeping truncated volcanic cone + Hoeizan shoulder bulge + radial snow gullies
  const rawGeo = new THREE.CylinderGeometry(topRadius, baseRadius, peakHeight, radialSegs, heightSegs, true);
  rawGeo.translate(0, peakHeight * 0.5, 0);
  // Weld UV seam vertices so computeVertexNormals produces zero vertical seam crease
  rawGeo.deleteAttribute('uv');
  rawGeo.deleteAttribute('normal');
  const geo = mergeVertices(rawGeo, 1e-3);
  rawGeo.dispose();

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const reflColors = new Float32Array(pos.count * 3);

  const cForest = new THREE.Color(0x1e2b3c);
  const cLowerRock = new THREE.Color(0x3a324f);
  const cMidVolcanic = new THREE.Color(0x6e3f4e);
  const cWarmSnow = new THREE.Color(0xffdac9); // Alpenglow peach-rose sunlit snow
  const cCoolSnow = new THREE.Color(0x8aa1d1); // Cool periwinkle-violet shaded snow grooves
  const cWaterTint = new THREE.Color(0x5b7ab8);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    const y = pos.getY(i);
    let z = pos.getZ(i);

    const hNorm = THREE.MathUtils.clamp(y / peakHeight, 0, 1);
    const angle = Math.atan2(z, x);

    const currentR = Math.hypot(x, z) || 1;
    const concaveR = THREE.MathUtils.lerp(topRadius, baseRadius, Math.pow(1 - hNorm, 1.65));

    // Classic Hoeizan shoulder bulge on the flank
    const angDiff = Math.atan2(Math.sin(angle + 0.92), Math.cos(angle + 0.92));
    const hoei =
      Math.exp(-(angDiff * angDiff) / 0.14) *
      Math.exp(-Math.pow((hNorm - 0.34) / 0.18, 2)) *
      54;

    // Radial volcanic gullies & ridge flutes descending from crater rim
    const gullyWave = Math.sin(angle * 15 + Math.sin(hNorm * 3.5) * 0.35);
    const ridgeFactor =
      1 +
      gullyWave * 0.028 * (1 - hNorm * 0.35) +
      Math.cos(angle * 27) * 0.014 * (1 - hNorm * 0.25);

    const targetR = (concaveR + hoei) * ridgeFactor;
    const scaleR = targetR / currentR;
    x *= scaleR;
    z *= scaleR;
    pos.setXYZ(i, x, y, z);

    // Sunlit alpenglow gradient across sun-facing slopes vs cool blue-violet grooves
    const sunAngleDiff = Math.atan2(Math.sin(angle - 0.38), Math.cos(angle - 0.38));
    const sunFace = THREE.MathUtils.clamp(Math.cos(sunAngleDiff) * 0.65 + 0.42 + gullyWave * 0.18, 0, 1);

    const snowThreshold =
      0.47 +
      gullyWave * 0.058 +
      Math.cos(angle * 7) * 0.032 +
      Math.sin(angle * 27) * 0.018;

    const snowCol = cCoolSnow.clone().lerp(cWarmSnow, sunFace);
    const rockCol = cLowerRock.clone().lerp(cMidVolcanic, THREE.MathUtils.clamp(sunFace * 0.85 + 0.15, 0, 1));

    if (hNorm > snowThreshold) {
      const snowMix = THREE.MathUtils.smoothstep(hNorm, snowThreshold, snowThreshold + 0.075);
      tmpColor.copy(rockCol).lerp(snowCol, snowMix);
    } else if (hNorm > 0.16) {
      tmpColor.copy(cForest).lerp(rockCol, THREE.MathUtils.smoothstep(hNorm, 0.16, 0.42));
    } else {
      tmpColor.copy(cForest);
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;

    const rCol = tmpColor.clone().lerp(cWaterTint, 0.16);
    reflColors[i * 3] = rCol.r;
    reflColors[i * 3 + 1] = rCol.g;
    reflColors[i * 3 + 2] = rCol.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  // Subtle recessed crater top cap so summit looks solidly sculpted from high angles
  const craterGeo = new THREE.CircleGeometry(topRadius * 1.02, 48);
  craterGeo.rotateX(-Math.PI / 2);
  craterGeo.translate(0, peakHeight - 4, 0);
  const craterMat = new THREE.MeshStandardMaterial({
    color: 0xe6cbbd,
    roughness: 0.92,
    metalness: 0.02,
    emissive: 0x332028,
    emissiveIntensity: 0.28,
    fog: false,
  });

  // fog: false keeps Mount Fuji crisp, deep & alpenglow-rich across the lake (matches reference photo!)
  const fujiMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0.02,
    emissive: 0x2c1b24,
    emissiveIntensity: 0.4,
    fog: false,
  });

  const fujiX = -1260;
  const fujiZ = -105;

  const fuji = new THREE.Mesh(geo, fujiMat);
  fuji.position.set(fujiX, -2, fujiZ);
  const crater = new THREE.Mesh(craterGeo, craterMat);
  crater.position.set(fujiX, -2, fujiZ);
  group.add(fuji, crater);

  // Far pine shoreline ridge along base of Fuji + tiny warm lakeside town lights
  const shoreWidth = 1640;
  const shoreSegs = 80;
  const shoreGeo = new THREE.PlaneGeometry(shoreWidth, 95, shoreSegs, 4);
  shoreGeo.rotateX(-Math.PI / 2);
  const sPos = shoreGeo.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const sx = sPos.getX(i);
    const sz = sPos.getZ(i);
    const edgeFade = 1 - Math.pow(Math.abs(sx) / (shoreWidth * 0.5), 2);
    const ridgeH =
      (sz > -22 && sz < 22 ? 14 + Math.sin(sx * 0.02) * 5 + Math.cos(sx * 0.05) * 3 : 2) *
      Math.max(0.15, edgeFade);
    sPos.setY(i, Math.max(0, ridgeH));
  }
  shoreGeo.computeVertexNormals();
  const shoreMat = new THREE.MeshStandardMaterial({
    color: 0x162230,
    roughness: 0.95,
    metalness: 0.02,
    fog: false,
  });
  const farShoreRidge = new THREE.Mesh(shoreGeo, shoreMat);
  farShoreRidge.rotation.y = Math.PI / 2;
  farShoreRidge.position.set(-660, -0.2, fujiZ);
  group.add(farShoreRidge);

  // Tiny warm lakeshore town lights along far water edge
  const rand = createSeededRandom(4099);
  const lightGeo = new THREE.BoxGeometry(1.4, 1.1, 1.4);
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xffe4b5, fog: false });
  const shoreLights = new THREE.InstancedMesh(lightGeo, lightMat, 110);
  const lDummy = new THREE.Object3D();
  for (let i = 0; i < 110; i++) {
    lDummy.position.set(-615 + rand() * 8, 0.7 + rand() * 1.4, fujiZ + (rand() - 0.5) * 980);
    lDummy.scale.setScalar(0.7 + rand() * 0.8);
    lDummy.updateMatrix();
    shoreLights.setMatrixAt(i, lDummy.matrix);
  }
  shoreLights.instanceMatrix.needsUpdate = true;
  shoreLights.computeBoundingSphere();
  shoreLights.userData.noAO = true;
  group.add(shoreLights);

  // Inverted Mount Fuji ("Sakasa-Fuji") reflected crisply in the lake with calm micro-shimmer
  const reflGeo = geo.clone();
  reflGeo.setAttribute('color', new THREE.BufferAttribute(reflColors, 3));

  const reflTimeUniform = { value: 0 };
  const fujiReflMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.BackSide,
    fog: false,
    transparent: true,
    opacity: 0.96,
  });
  fujiReflMat.onBeforeCompile = (shader) => {
    shader.uniforms.uReflTime = reflTimeUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uReflTime;
        varying float vReflDepth;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wPosR = modelMatrix * vec4(transformed, 1.0);
        float depthFactor = clamp(-wPosR.y / 250.0, 0.0, 1.0);
        float wave = sin(wPosR.y * 0.35 + uReflTime * 1.2) * cos(wPosR.z * 0.05 + uReflTime * 0.7);
        transformed.z += wave * (0.9 + depthFactor * 2.8);
        vReflDepth = depthFactor;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vReflDepth;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.54, 0.78), vReflDepth * 0.24);`,
      );
  };
  fujiReflMat.customProgramCacheKey = () => 'sakasa-fuji-shimmer-v2';

  const fujiReflection = new THREE.Mesh(reflGeo, fujiReflMat);
  fujiReflection.position.set(fujiX, 1.71, fujiZ);
  fujiReflection.scale.set(1, -1, 1);
  fujiReflection.userData.noAO = true;
  fujiReflection.userData.reflectionLOD = 'hide';
  reflectionSkipObjects.push(fujiReflection);

  const shoreReflMat = new THREE.MeshBasicMaterial({
    color: 0x1d2b3e,
    side: THREE.BackSide,
    fog: false,
  });
  const shoreReflection = new THREE.Mesh(shoreGeo, shoreReflMat);
  shoreReflection.rotation.y = Math.PI / 2;
  shoreReflection.position.set(-660, -0.29, fujiZ);
  shoreReflection.scale.set(1, -1, 1);
  shoreReflection.userData.noAO = true;
  shoreReflection.userData.reflectionLOD = 'hide';
  reflectionSkipObjects.push(shoreReflection);

  group.add(fujiReflection, shoreReflection);

  return {
    group,
    reflectionSkipObjects,
    update(dt: number) {
      reflTimeUniform.value += dt;
    },
  };
}
