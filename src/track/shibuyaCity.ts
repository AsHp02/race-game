import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BARRIER_HALF_WIDTH, ROAD_WIDTH, TrackSpline, getZoneAtProgress } from './spline';

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function isClearOfTrack(pos: THREE.Vector3, spline: TrackSpline, minClearance: number): boolean {
  const nearest = spline.findNearest(pos);
  return nearest.distanceSq >= minClearance * minClearance;
}

/**
 * Generates paired architectural PBR facade textures (albedo, emissive, roughness, normal)
 * with realistic small framed windows, vertical mullions, and subtle natural interior lighting.
 */
function createArchitecturalFacadeTextures(
  baseWallHex: string,
  bandHex: string,
  glassTintHex: string,
  litRatio: number,
  seed: number,
): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 1024;
  const rand = createSeededRandom(seed);

  const colorC = document.createElement('canvas');
  colorC.width = w;
  colorC.height = h;
  const cCtx = colorC.getContext('2d')!;

  const emC = document.createElement('canvas');
  emC.width = w;
  emC.height = h;
  const eCtx = emC.getContext('2d')!;

  const rghC = document.createElement('canvas');
  rghC.width = w;
  rghC.height = h;
  const rCtx = rghC.getContext('2d')!;

  const nrmC = document.createElement('canvas');
  nrmC.width = w;
  nrmC.height = h;
  const nCtx = nrmC.getContext('2d')!;

  cCtx.fillStyle = baseWallHex;
  cCtx.fillRect(0, 0, w, h);

  // Subtle concrete/tile micro-texture
  for (let i = 0; i < 6500; i++) {
    const px = rand() * w;
    const py = rand() * h;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    cCtx.fillRect(px, py, 3, 2);
  }

  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);

  rCtx.fillStyle = '#d6d6d6';
  rCtx.fillRect(0, 0, w, h);

  nCtx.fillStyle = 'rgb(128, 128, 255)';
  nCtx.fillRect(0, 0, w, h);

  const cols = 8;
  const rows = 20;
  const padX = 18;
  const padY = 18;
  const cellW = (w - padX * 2) / cols;
  const cellH = (h - padY * 2) / rows;

  for (let r = 0; r < rows; r++) {
    const sy = padY + r * cellH;
    cCtx.fillStyle = bandHex;
    cCtx.fillRect(0, sy, w, 7);
    nCtx.fillStyle = 'rgb(128, 175, 255)';
    nCtx.fillRect(0, sy, w, 3);
    nCtx.fillStyle = 'rgb(128, 82, 255)';
    nCtx.fillRect(0, sy + 3, w, 4);
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = padX + c * cellW + 8;
      const wy = padY + r * cellH + 10;
      const ww = cellW - 16;
      const wh = cellH - 18;

      // Dark anodized window frame
      cCtx.fillStyle = '#1b1f29';
      cCtx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

      // Deep recessed normal bevel
      nCtx.fillStyle = 'rgb(128, 72, 255)';
      nCtx.fillRect(wx, wy, ww, 4);
      nCtx.fillStyle = 'rgb(128, 188, 255)';
      nCtx.fillRect(wx, wy + wh - 4, ww, 4);
      nCtx.fillStyle = 'rgb(72, 128, 255)';
      nCtx.fillRect(wx, wy, 3, wh);
      nCtx.fillStyle = 'rgb(184, 128, 255)';
      nCtx.fillRect(wx + ww - 3, wy, 3, wh);

      // Glossy glass roughness
      rCtx.fillStyle = '#1c1c1c';
      rCtx.fillRect(wx, wy, ww, wh);

      const roll = rand();
      if (roll > 1 - litRatio) {
        const tone = rand();
        const litCol = tone > 0.35 ? '#ffd8a8' : '#e0f2fe';
        cCtx.fillStyle = litCol;
        cCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        eCtx.fillStyle = litCol;
        eCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        // Blinds / divider
        cCtx.fillStyle = '#334155';
        cCtx.fillRect(wx + 2, wy + wh * 0.48, ww - 4, 2);
        eCtx.fillStyle = '#1e293b';
        eCtx.fillRect(wx + 2, wy + wh * 0.48, ww - 4, 2);
      } else {
        cCtx.fillStyle = glassTintHex;
        cCtx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        cCtx.fillStyle = '#273040';
        cCtx.fillRect(wx + ww * 0.5 - 1, wy + 2, 2, wh - 4);
      }
    }
  }

  const map = new THREE.CanvasTexture(colorC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const emissiveMap = new THREE.CanvasTexture(emC);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(rghC);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalMap = new THREE.CanvasTexture(nrmC);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;

  return { map, emissiveMap, roughnessMap, normalMap };
}

function createShopfrontTextures(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 512;
  const h = 256;
  const rand = createSeededRandom(8842);

  const colorC = document.createElement('canvas');
  colorC.width = w;
  colorC.height = h;
  const cCtx = colorC.getContext('2d')!;

  const emC = document.createElement('canvas');
  emC.width = w;
  emC.height = h;
  const eCtx = emC.getContext('2d')!;

  const rghC = document.createElement('canvas');
  rghC.width = w;
  rghC.height = h;
  const rCtx = rghC.getContext('2d')!;

  cCtx.fillStyle = '#2d2d34';
  cCtx.fillRect(0, 0, w, h);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, w, h);
  rCtx.fillStyle = '#bbbbbb';
  rCtx.fillRect(0, 0, w, h);

  const bays = 3;
  const bayW = w / bays;
  const palettes = [
    { glow: '#fef3c7', sign: '#dc2626', open: true },
    { glow: '#e0f2fe', sign: '#0284c7', open: true },
    { glow: '#ffedd5', sign: '#d97706', open: false },
  ];

  for (let b = 0; b < bays; b++) {
    const x0 = b * bayW + 10;
    const bw = bayW - 20;
    const pal = palettes[(b + Math.floor(rand() * 3)) % palettes.length];

    cCtx.fillStyle = pal.sign;
    cCtx.fillRect(x0, 18, bw, 34);
    eCtx.fillStyle = pal.sign;
    eCtx.fillRect(x0 + 4, 22, bw - 8, 26);

    if (pal.open) {
      cCtx.fillStyle = pal.glow;
      cCtx.fillRect(x0 + 8, 66, bw - 16, 170);
      eCtx.fillStyle = pal.glow;
      eCtx.fillRect(x0 + 10, 68, bw - 20, 166);
      rCtx.fillStyle = '#181818';
      rCtx.fillRect(x0 + 8, 66, bw - 16, 170);

      // Door mullions & interior counter shadow
      cCtx.fillStyle = '#1e293b';
      cCtx.fillRect(x0 + bw * 0.5 - 3, 66, 6, 170);
      cCtx.fillStyle = 'rgba(20, 24, 36, 0.45)';
      cCtx.fillRect(x0 + 16, 154, bw - 32, 32);
      eCtx.fillStyle = '#1e293b';
      eCtx.fillRect(x0 + bw * 0.5 - 3, 66, 6, 170);
      eCtx.fillStyle = '#475569';
      eCtx.fillRect(x0 + 16, 154, bw - 32, 32);
    } else {
      cCtx.fillStyle = '#4b4d57';
      cCtx.fillRect(x0 + 8, 66, bw - 16, 170);
      for (let sy = 76; sy < 232; sy += 12) {
        cCtx.fillStyle = '#2c2d34';
        cCtx.fillRect(x0 + 8, sy, bw - 16, 3);
      }
    }
  }

  const map = new THREE.CanvasTexture(colorC);
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(emC);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rghC);
  return { map, emissiveMap, roughnessMap };
}

function createSidewalkTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#525661';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#363942';
  ctx.lineWidth = 3;
  for (let y = 0; y <= h; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  for (let x = 0; x <= w; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Japanese yellow tactile paving strip near curb
  ctx.fillStyle = '#eab308';
  ctx.fillRect(14, 0, 14, h);
  ctx.fillStyle = '#ca8a04';
  for (let y = 4; y < h; y += 16) {
    ctx.fillRect(17, y, 8, 8);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createCrosswalkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 128);
  const bars = 8;
  const step = 512 / bars;
  ctx.fillStyle = 'rgba(241, 245, 249, 0.9)';
  for (let i = 0; i < bars; i++) {
    ctx.fillRect(i * step + 10, 8, step - 22, 112);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNeonSignTexture(
  title: string,
  subtitle: string,
  bgHex: string,
  fgHex: string,
  vertical = false,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = vertical ? 160 : 512;
  canvas.height = vertical ? 512 : 160;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0c0f1a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = fgHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = bgHex;
  ctx.globalAlpha = 0.24;
  ctx.fillRect(14, 14, canvas.width - 28, canvas.height - 28);
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = fgHex;
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#ffffff';

  if (vertical) {
    ctx.font = 'bold 40px sans-serif';
    const chars = [...title];
    const step = (canvas.height - 90) / Math.max(1, chars.length);
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, canvas.width / 2, 54 + idx * step);
    });
  } else {
    ctx.font = '900 52px sans-serif';
    ctx.fillText(title, canvas.width / 2, canvas.height * 0.42);
    ctx.font = 'bold 25px sans-serif';
    ctx.fillStyle = fgHex;
    ctx.fillText(subtitle, canvas.width / 2, canvas.height * 0.75);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Builds a realistic 3D architectural rib/column/ledge exoskeleton (unit 1x1x1 scale)
 * so every building has protruding vertical pilasters, horizontal floor slabs, and rooftop parapet.
 */
function createArchitecturalFrameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];

  // 4 corner structural columns + 2 intermediate facade pilasters on each face
  const colPositions: [number, number][] = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [-0.5, 0.5],
    [0.5, 0.5],
    [-0.5, -0.17],
    [-0.5, 0.17],
    [0.5, -0.17],
    [0.5, 0.17],
    [-0.17, -0.5],
    [0.17, -0.5],
    [-0.17, 0.5],
    [0.17, 0.5],
  ];
  for (const [cx, cz] of colPositions) {
    const col = new THREE.BoxGeometry(0.05, 1.0, 0.05);
    col.translate(cx, 0, cz);
    parts.push(col);
  }

  // Horizontal concrete slab ledges / balconies at 5 tiers + rooftop cornice
  for (const ly of [-0.36, -0.16, 0.04, 0.24, 0.44, 0.5]) {
    const ledge = new THREE.BoxGeometry(1.06, 0.028, 1.06);
    ledge.translate(0, ly, 0);
    parts.push(ledge);
  }

  const merged = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Builds realistic Shibuya City:
 * - Multi-style PBR buildings with 3D structural pilasters, horizontal floor ledges/balconies,
 *   recessed ground-floor shopfront colonnades, awnings, and rooftop mechanical units/water tanks
 * - Raised sidewalks with yellow tactile paving, pedestrian railings, and zebra crosswalks
 * - 34 roadside + facade-mounted neon signs
 */
export function buildShibuyaCity(spline: TrackSpline): THREE.Group {
  const group = new THREE.Group();
  const rand = createSeededRandom(5510);
  const dummy = new THREE.Object3D();

  // 1. Raised Sidewalks spanning Neon City zone
  const sidewalkTex = createSidewalkTexture();
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: sidewalkTex,
    roughness: 0.76,
    metalness: 0.06,
  });

  const buildCitySidewalks = (startT: number, endT: number) => {
    const startIdx = Math.floor(startT * spline.samples.length);
    const endIdx = Math.floor(endT * spline.samples.length);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (const side of [-1, 1]) {
      const inner = side * (BARRIER_HALF_WIDTH + 0.15);
      const outer = side * (BARRIER_HALF_WIDTH + 6.4);
      const baseVert = positions.length / 3;
      let count = 0;

      for (let i = startIdx; i <= endIdx; i++) {
        const s = spline.samples[i % spline.samples.length];
        const v = s.distance / 6.0;
        const p0x = s.point.x + s.right.x * (side === 1 ? inner : outer);
        const p0z = s.point.z + s.right.z * (side === 1 ? inner : outer);
        const p1x = s.point.x + s.right.x * (side === 1 ? outer : inner);
        const p1z = s.point.z + s.right.z * (side === 1 ? outer : inner);

        positions.push(p0x, 0.14, p0z, p1x, 0.14, p1z);
        normals.push(0, 1, 0, 0, 1, 0);
        uvs.push(side === 1 ? 0 : 1, v, side === 1 ? 1 : 0, v);
        count++;
      }

      for (let i = 0; i < count - 1; i++) {
        const a = baseVert + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mesh = new THREE.Mesh(geo, sidewalkMat);
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  buildCitySidewalks(0.0, 0.285);
  buildCitySidewalks(0.965, 1.0);

  // 2. Pedestrian Railings
  const railPostCoords: { pos: THREE.Vector3; yaw: number }[] = [];
  const railSpacing = 4.2;
  const numRailSteps = Math.floor(spline.totalLength / railSpacing);

  for (let i = 0; i < numRailSteps; i++) {
    const t = i / numRailSteps;
    if (getZoneAtProgress(t).id !== 'neon-city') continue;
    const s = spline.samples[i % spline.samples.length];
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const pos = s.point.clone().addScaledVector(s.right, side * (BARRIER_HALF_WIDTH + 0.52));
      if (isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + 0.35)) {
        railPostCoords.push({ pos, yaw });
      }
    }
  }

  if (railPostCoords.length > 0) {
    const pedRailMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.72,
      roughness: 0.32,
    });
    const postGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.95, 6);
    const barGeo = new THREE.BoxGeometry(0.05, 0.06, railSpacing + 0.1);

    const posts = new THREE.InstancedMesh(postGeo, pedRailMat, railPostCoords.length);
    const barsTop = new THREE.InstancedMesh(barGeo, pedRailMat, railPostCoords.length);
    const barsMid = new THREE.InstancedMesh(barGeo, pedRailMat, railPostCoords.length);
    posts.castShadow = true;
    barsTop.castShadow = true;

    railPostCoords.forEach((p, idx) => {
      dummy.position.set(p.pos.x, 0.62, p.pos.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.pos.x, 1.04, p.pos.z);
      dummy.updateMatrix();
      barsTop.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.pos.x, 0.65, p.pos.z);
      dummy.updateMatrix();
      barsMid.setMatrixAt(idx, dummy.matrix);
    });
    posts.instanceMatrix.needsUpdate = true;
    barsTop.instanceMatrix.needsUpdate = true;
    barsMid.instanceMatrix.needsUpdate = true;
    group.add(posts, barsTop, barsMid);
  }

  // 3. Crosswalks
  const crossTex = createCrosswalkTexture();
  const crossMat = new THREE.MeshStandardMaterial({
    map: crossTex,
    transparent: true,
    roughness: 0.74,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  for (const tCross of [0.015, 0.075, 0.14, 0.215]) {
    const s = spline.getSampleAtProgress(tCross);
    const cw = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_WIDTH - 0.8, 3.6), crossMat);
    cw.rotation.x = -Math.PI / 2;
    cw.rotation.z = -Math.atan2(s.tangent.x, s.tangent.z);
    cw.position.set(s.point.x, 0.013, s.point.z);
    cw.receiveShadow = true;
    group.add(cw);
  }

  // 4. Realistic Multi-Style 3D Shibuya Buildings
  interface BuildingSpec {
    pos: THREE.Vector3;
    yaw: number;
    w: number;
    h: number;
    d: number;
    side: number;
    style: 0 | 1 | 2;
    hasSetback: boolean;
    hasAwning: boolean;
  }

  const buildings: BuildingSpec[] = [];
  const buildingStep = 17.0;
  const numBuildingSteps = Math.floor(spline.totalLength / buildingStep);

  for (let i = 0; i < numBuildingSteps; i++) {
    const t = i / numBuildingSteps;
    if (getZoneAtProgress(t).id !== 'neon-city') continue;
    const s = spline.getSampleAtProgress(t);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);

    for (const side of [-1, 1]) {
      const w = 10.5 + rand() * 6.5;
      const d = 11.5 + rand() * 5.5;
      const h = 15 + rand() * 32;
      const lat = side * (BARRIER_HALF_WIDTH + 6.6 + w * 0.5 + rand() * 1.8);
      const pos = s.point.clone().addScaledVector(s.right, lat);
      if (isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + Math.max(w, d) * 0.55 + 2.2)) {
        buildings.push({
          pos,
          yaw,
          w,
          h,
          d,
          side,
          style: (Math.floor(rand() * 3) as 0 | 1 | 2),
          hasSetback: h > 24 && rand() > 0.35,
          hasAwning: rand() > 0.3,
        });
      }
    }
  }

  if (buildings.length > 0) {
    // Three distinct realistic architectural PBR materials
    const f0 = createArchitecturalFacadeTextures('#706b66', '#8a8278', '#1b2838', 0.18, 101); // warm concrete/sandstone mid-rise
    const f1 = createArchitecturalFacadeTextures('#3e4756', '#5c6675', '#22384f', 0.24, 202); // steel-and-glass curtain tower
    const f2 = createArchitecturalFacadeTextures('#5c4d49', '#73605b', '#19212e', 0.22, 303); // warm brick/terracotta mixed-use

    const towerMats = [f0, f1, f2].map((f, idx) =>
      new THREE.MeshStandardMaterial({
        map: f.map,
        emissiveMap: f.emissiveMap,
        emissive: 0xffe4bd,
        emissiveIntensity: idx === 1 ? 0.72 : 0.62,
        roughnessMap: f.roughnessMap,
        roughness: idx === 1 ? 0.55 : 0.82,
        normalMap: f.normalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        metalness: idx === 1 ? 0.45 : 0.18,
        envMapIntensity: idx === 1 ? 1.35 : 0.85,
      }),
    );

    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x7b7874,
      roughness: 0.76,
      metalness: 0.22,
      envMapIntensity: 0.9,
    });

    const shopTex = createShopfrontTextures();
    const shopMat = new THREE.MeshStandardMaterial({
      map: shopTex.map,
      emissiveMap: shopTex.emissiveMap,
      emissive: 0xfff1d6,
      emissiveIntensity: 1.35,
      roughnessMap: shopTex.roughnessMap,
      roughness: 0.5,
      metalness: 0.2,
    });

    const colonnadeMat = new THREE.MeshStandardMaterial({
      color: 0x52525b,
      roughness: 0.72,
      metalness: 0.25,
    });

    const hvacMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.5,
      metalness: 0.55,
    });

    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff2244,
      emissive: 0xff1e42,
      emissiveIntensity: 3.6,
    });

    const awningMat = new THREE.MeshStandardMaterial({
      color: 0x9f1239,
      roughness: 0.75,
    });

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const frameGeo = createArchitecturalFrameGeometry();
    const shopFloorH = 4.3;

    // Group towers by material style (3 instanced draw calls)
    const styleGroups: BuildingSpec[][] = [[], [], []];
    buildings.forEach((b) => styleGroups[b.style].push(b));

    styleGroups.forEach((list, sIdx) => {
      if (list.length === 0) return;
      const tMesh = new THREE.InstancedMesh(unitBox, towerMats[sIdx], list.length);
      tMesh.castShadow = true;
      tMesh.receiveShadow = true;
      list.forEach((b, idx) => {
        const upperH = Math.max(7, b.h - shopFloorH);
        dummy.position.set(b.pos.x, shopFloorH + upperH * 0.5, b.pos.z);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(b.w, upperH, b.d);
        dummy.updateMatrix();
        tMesh.setMatrixAt(idx, dummy.matrix);
      });
      tMesh.instanceMatrix.needsUpdate = true;
      group.add(tMesh);
    });

    // 3D architectural pilaster & floor-ledge frames across all buildings
    const frames = new THREE.InstancedMesh(frameGeo, frameMat, buildings.length);
    frames.castShadow = true;
    frames.receiveShadow = true;

    // Recessed ground-floor shopfronts + colonnade pillars + overhang canopy
    const shopBases = new THREE.InstancedMesh(unitBox, shopMat, buildings.length);
    const colonnadeCanopies = new THREE.InstancedMesh(unitBox, colonnadeMat, buildings.length);
    const colonnadePillars = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.55, shopFloorH, 0.55),
      colonnadeMat,
      buildings.length * 2,
    );
    const hvacs = new THREE.InstancedMesh(unitBox, hvacMat, buildings.length);
    const waterTanks = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1.1, 1.1, 2.2, 12),
      hvacMat,
      buildings.length,
    );

    const setbacks = new THREE.InstancedMesh(
      unitBox,
      towerMats[1],
      Math.max(1, buildings.filter((b) => b.hasSetback).length),
    );
    const awnings = new THREE.InstancedMesh(
      unitBox,
      awningMat,
      Math.max(1, buildings.filter((b) => b.hasAwning).length),
    );

    const tallBuildings = buildings.filter((b) => b.h > 28);
    const antennas = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.05, 0.09, 5.4, 6),
      hvacMat,
      Math.max(1, tallBuildings.length),
    );
    const beacons = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.18, 8, 8),
      beaconMat,
      Math.max(1, tallBuildings.length),
    );

    shopBases.castShadow = true;
    shopBases.receiveShadow = true;
    colonnadeCanopies.castShadow = true;
    colonnadePillars.castShadow = true;
    setbacks.castShadow = true;
    setbacks.receiveShadow = true;
    hvacs.castShadow = true;
    waterTanks.castShadow = true;

    let sbIdx = 0;
    let awIdx = 0;
    let tallIdx = 0;

    buildings.forEach((b, idx) => {
      const upperH = Math.max(7, b.h - shopFloorH);
      const rightX = -Math.cos(b.yaw);
      const rightZ = Math.sin(b.yaw);
      const fwdX = Math.sin(b.yaw);
      const fwdZ = Math.cos(b.yaw);

      // 3D architectural exoskeleton
      dummy.position.set(b.pos.x, shopFloorH + upperH * 0.5, b.pos.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, upperH, b.d);
      dummy.updateMatrix();
      frames.setMatrixAt(idx, dummy.matrix);

      // Recessed ground-floor retail bay
      dummy.position.set(b.pos.x, shopFloorH * 0.5, b.pos.z);
      dummy.scale.set(b.w - 0.55, shopFloorH, b.d - 0.3);
      dummy.updateMatrix();
      shopBases.setMatrixAt(idx, dummy.matrix);

      // Overhanging ground-floor arcade canopy slab
      dummy.position.set(b.pos.x, shopFloorH + 0.18, b.pos.z);
      dummy.scale.set(b.w + 0.9, 0.38, b.d + 0.6);
      dummy.updateMatrix();
      colonnadeCanopies.setMatrixAt(idx, dummy.matrix);

      // Two front colonnade pillars framing the recessed shopfront
      const faceOff = -b.side * (b.w * 0.5 + 0.15);
      for (let pIdx = 0; pIdx < 2; pIdx++) {
        const zOff = (pIdx === 0 ? -1 : 1) * (b.d * 0.38);
        dummy.position.set(
          b.pos.x + rightX * faceOff + fwdX * zOff,
          shopFloorH * 0.5,
          b.pos.z + rightZ * faceOff + fwdZ * zOff,
        );
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        colonnadePillars.setMatrixAt(idx * 2 + pIdx, dummy.matrix);
      }

      // Rooftop HVAC + water tank
      const hvacH = 1.8 + (idx % 3) * 0.65;
      dummy.position.set(b.pos.x, b.h + 0.25 + hvacH * 0.5, b.pos.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w * 0.42, hvacH, b.d * 0.36);
      dummy.updateMatrix();
      hvacs.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(
        b.pos.x + fwdX * (b.d * 0.25),
        b.h + 1.25,
        b.pos.z + fwdZ * (b.d * 0.25),
      );
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      waterTanks.setMatrixAt(idx, dummy.matrix);

      if (b.hasSetback) {
        const tierH = 6.5 + (idx % 4) * 2.2;
        dummy.position.set(b.pos.x, b.h + tierH * 0.5, b.pos.z);
        dummy.scale.set(b.w * 0.66, tierH, b.d * 0.66);
        dummy.updateMatrix();
        setbacks.setMatrixAt(sbIdx++, dummy.matrix);
      }

      if (b.hasAwning) {
        const awnOff = -b.side * (b.w * 0.5 + 0.65);
        dummy.position.set(
          b.pos.x + rightX * awnOff,
          3.45,
          b.pos.z + rightZ * awnOff,
        );
        dummy.rotation.set(0, b.yaw, b.side * 0.28);
        dummy.scale.set(1.35, 0.14, b.d * 0.68);
        dummy.updateMatrix();
        awnings.setMatrixAt(awIdx++, dummy.matrix);
      }

      if (b.h > 28) {
        const topY = b.h + (b.hasSetback ? 8.5 : 1.8);
        dummy.position.set(b.pos.x, topY + 2.7, b.pos.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        antennas.setMatrixAt(tallIdx, dummy.matrix);

        dummy.position.set(b.pos.x, topY + 5.45, b.pos.z);
        dummy.updateMatrix();
        beacons.setMatrixAt(tallIdx, dummy.matrix);
        tallIdx++;
      }
    });

    frames.instanceMatrix.needsUpdate = true;
    shopBases.instanceMatrix.needsUpdate = true;
    colonnadeCanopies.instanceMatrix.needsUpdate = true;
    colonnadePillars.instanceMatrix.needsUpdate = true;
    hvacs.instanceMatrix.needsUpdate = true;
    waterTanks.instanceMatrix.needsUpdate = true;
    setbacks.count = sbIdx;
    setbacks.instanceMatrix.needsUpdate = true;
    awnings.count = awIdx;
    awnings.instanceMatrix.needsUpdate = true;
    antennas.count = tallIdx;
    antennas.instanceMatrix.needsUpdate = true;
    beacons.count = tallIdx;
    beacons.instanceMatrix.needsUpdate = true;

    group.add(frames, shopBases, colonnadeCanopies, colonnadePillars, hvacs, waterTanks);
    if (sbIdx > 0) group.add(setbacks);
    if (awIdx > 0) group.add(awnings);
    if (tallIdx > 0) group.add(antennas, beacons);
  }

  // 5. Building-Mounted & Roadside Original Japanese Neon Signs (34 total)
  const neonSpecs = [
    { title: 'KAZE // 風', sub: 'NIGHT EXPRESS', bg: '#ec4899', fg: '#f43f5e', vert: false },
    { title: 'AKARI灯', sub: 'ARCADE', bg: '#06b6d4', fg: '#22d3ee', vert: true },
    { title: 'TSUKI // 月', sub: 'MIDNIGHT RUN', bg: '#8b5cf6', fg: '#c084fc', vert: false },
    { title: 'SHINOBI', sub: '24H', bg: '#f59e0b', fg: '#fbbf24', vert: true },
    { title: 'RAMEN 24', sub: 'HOT BOWL', bg: '#ef4444', fg: '#fb7185', vert: false },
    { title: 'KITSUNE', sub: 'TUNE LAB', bg: '#10b981', fg: '#34d399', vert: true },
    { title: 'TOKYO GP', sub: 'APEX CLUB', bg: '#3b82f6', fg: '#60a5fa', vert: false },
    { title: 'HIKARI光', sub: 'COFFEE', bg: '#f97316', fg: '#fb923c', vert: true },
  ];

  const neonMats = neonSpecs.map((spec) => {
    const tex = createNeonSignTexture(spec.title, spec.sub, spec.bg, spec.fg, spec.vert);
    return {
      vert: spec.vert,
      mat: new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: 0xffffff,
        emissiveIntensity: 3.2,
        roughness: 0.2,
        side: THREE.DoubleSide,
      }),
    };
  });

  for (let i = 0; i < 34; i++) {
    const t = 0.015 + (i / 34) * 0.255;
    const s = spline.getSampleAtProgress(t);
    const side = i % 2 === 0 ? 1 : -1;
    const isHighFacade = i >= 16;
    const latDist = isHighFacade ? BARRIER_HALF_WIDTH + 6.2 : BARRIER_HALF_WIDTH + 4.3;
    const pos = s.point.clone().addScaledVector(s.right, side * latDist);
    if (!isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + 2.0)) continue;

    const entry = neonMats[i % neonMats.length];
    const w = entry.vert ? 2.1 : 6.2;
    const h = entry.vert ? 6.8 : 2.0;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), entry.mat);
    const yPos = isHighFacade ? 9.5 + (i % 4) * 3.4 : entry.vert ? 6.2 : 5.1;
    sign.position.set(pos.x, yPos, pos.z);
    sign.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + Math.PI + (side === 1 ? -0.32 : 0.32);
    group.add(sign);
  }

  return group;
}
