import * as THREE from 'three';
import { BARRIER_HALF_WIDTH, TrackSpline } from './spline';

export interface ShibuyaBlockResult {
  group: THREE.Group;
  reflectionSkipObjects: THREE.Object3D[];
}

function createSeededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function loadPBRTextures(
  prefix: 'brick' | 'concrete' | 'tile_wall' | 'paving',
  repeatX: number,
  repeatY: number,
  maxAniso: number,
): {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  aoMap: THREE.Texture;
} {
  const loader = new THREE.TextureLoader();
  const setup = (suffix: string, isColor: boolean): THREE.Texture => {
    const tex = loader.load(`/assets/pbr/${prefix}_${suffix}.jpg`);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = Math.min(8, maxAniso);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    map: setup('diff', true),
    normalMap: setup('nor', false),
    roughnessMap: setup('rough', false),
    aoMap: setup('ao', false),
  };
}

/**
 * Creates a physical glass window material with Interior Mapping parallax rooms behind
 * the glass (only ~28% warmly lit, rest shadowy with crisp sky/HDRI glass reflection).
 */
function createInteriorWindowMaterial(): THREE.MeshPhysicalMaterial {
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0x0c131d,
    metalness: 0.15,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 1.0,
    envMapIntensity: 1.35,
  });

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWinWorldPos;
        varying vec3 vWinWorldNorm;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 wPos = modelMatrix * vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wPos = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
          vWinWorldNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        #else
          vWinWorldNorm = normalize(mat3(modelMatrix) * normal);
        #endif
        vWinWorldPos = wPos.xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWinWorldPos;
        varying vec3 vWinWorldNorm;

        float winHash(vec3 p) {
          p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        // Interior Mapping virtual rooms (3.2m wide x 3.0m floor height x 4.0m deep)
        vec3 nW = normalize(vWinWorldNorm);
        vec3 upW = vec3(0.0, 1.0, 0.0);
        vec3 tangentW = normalize(abs(nW.y) < 0.9 ? cross(upW, nW) : vec3(1.0, 0.0, 0.0));
        vec3 bitanW = cross(nW, tangentW);

        vec3 rayW = normalize(vWinWorldPos - cameraPosition);
        // Ray components in facade-room space (u horizontal, v vertical, w depth inward)
        vec3 rayR = vec3(dot(rayW, tangentW), dot(rayW, bitanW), -dot(rayW, nW));

        vec3 roomSize = vec3(3.2, 3.0, 4.0);
        vec3 posR = vec3(dot(vWinWorldPos, tangentW), vWinWorldPos.y, 0.0);
        vec3 roomId = floor(vec3(posR.x / roomSize.x, posR.y / roomSize.y, 0.0));
        vec3 localUV = vec3(fract(posR.x / roomSize.x), fract(posR.y / roomSize.y), 0.0);

        // Ray-box intersection with room back wall (z=1), ceiling (y=1), floor (y=0), side walls (x=0,1)
        vec3 invRay = 1.0 / (rayR + sign(rayR) * 0.0001);
        vec3 tMax = (step(0.0, rayR) - localUV) * invRay;
        tMax.z = (1.0) * abs(invRay.z);
        float tHit = min(min(tMax.x, tMax.y), tMax.z);
        vec3 hitPos = localUV + rayR * tHit;

        float rnd = winHash(roomId + vec3(floor(vWinWorldPos.z * 0.1), 0.0, 0.0));
        bool isLit = rnd > 0.71;

        vec3 roomColor = vec3(0.025, 0.032, 0.045);
        if (isLit) {
          float warmShift = fract(rnd * 13.7);
          vec3 warmTone = mix(vec3(0.95, 0.68, 0.36), vec3(0.82, 0.88, 0.96), step(0.75, warmShift));
          // Ceiling light fixture & soft interior wall bounce
          float ceilingBoost = smoothstep(0.82, 0.98, hitPos.y) * 1.35 + 0.55;
          // Subtle window blind/shelf silhouette
          float shelf = smoothstep(0.03, 0.06, abs(hitPos.y - 0.35));
          roomColor = warmTone * ceilingBoost * mix(0.45, 1.0, shelf) * 0.72;
        } else {
          // Dim unlit office/apartment room depth
          roomColor = mix(vec3(0.015, 0.02, 0.03), vec3(0.04, 0.05, 0.07), hitPos.y) * (1.0 - hitPos.z * 0.45);
        }

        // Attenuate interior by Fresnel so grazing angles show crisp sky reflections
        float fres = pow(1.0 - clamp(abs(dot(-rayW, nW)), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += roomColor * (1.0 - fres * 0.72);`,
      );
  };

  mat.customProgramCacheKey = () => 'kaze-interior-mapping-v1';
  return mat;
}

/**
 * Creates 30cm yellow tactile paving tile texture (dots & directional bars)
 * with paired normal map for realistic relief under golden sunlight.
 */
function createTactileTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colC = document.createElement('canvas');
  colC.width = size;
  colC.height = size;
  const ctx = colC.getContext('2d')!;

  const nrmC = document.createElement('canvas');
  nrmC.width = size;
  nrmC.height = size;
  const nCtx = nrmC.getContext('2d')!;

  // Tile base (30cm tile border seam + weathered safety yellow)
  ctx.fillStyle = '#d9a411';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = '#9c7308';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, size - 4, size - 4);

  nCtx.fillStyle = 'rgb(128, 128, 255)';
  nCtx.fillRect(0, 0, size, size);
  // Tile seam depression
  nCtx.strokeStyle = 'rgb(128, 80, 255)';
  nCtx.lineWidth = 4;
  nCtx.strokeRect(2, 2, size - 4, size - 4);

  // Left half: raised directional bar ridges; Right half: raised dot bumps
  for (let i = 0; i < 4; i++) {
    const x = 18 + i * 26;
    ctx.fillStyle = '#eab826';
    ctx.fillRect(x, 16, 12, size - 32);
    ctx.fillStyle = '#b48409';
    ctx.fillRect(x + 12, 16, 3, size - 32);

    nCtx.fillStyle = 'rgb(185, 128, 255)';
    nCtx.fillRect(x, 16, 6, size - 32);
    nCtx.fillStyle = 'rgb(70, 128, 255)';
    nCtx.fillRect(x + 6, 16, 6, size - 32);
  }

  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 3; c++) {
      const cx = 148 + c * 36;
      const cy = 26 + r * 48;
      ctx.fillStyle = '#f0c035';
      ctx.beginPath();
      ctx.arc(cx, cy, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#a87d0a';
      ctx.lineWidth = 2;
      ctx.stroke();

      const ng = nCtx.createRadialGradient(cx - 2, cy - 2, 1, cx, cy, 11);
      ng.addColorStop(0, 'rgb(160, 175, 255)');
      ng.addColorStop(0.7, 'rgb(95, 95, 255)');
      ng.addColorStop(1, 'rgb(128, 128, 255)');
      nCtx.fillStyle = ng;
      nCtx.beginPath();
      nCtx.arc(cx, cy, 11, 0, Math.PI * 2);
      nCtx.fill();
    }
  }

  const map = new THREE.CanvasTexture(colC);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = Math.min(8, maxAniso);

  const normalMap = new THREE.CanvasTexture(nrmC);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.anisotropy = Math.min(8, maxAniso);

  return { map, normalMap };
}

function createAwningStripesTexture(primaryHex: string, secondaryHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const stripes = 8;
  const sw = 256 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? primaryHex : secondaryHex;
    ctx.fillRect(i * sw, 0, sw, 128);
    // Subtle fabric rib shadow
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(i * sw, 0, 3, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createShopSignTexture(
  title: string,
  sub: string,
  bgHex: string,
  borderHex: string,
  textHex: string,
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 160;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 144);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = textHex;
  ctx.font = '900 50px sans-serif';
  ctx.fillText(title, 256, 62);
  ctx.font = 'bold 24px sans-serif';
  ctx.fillStyle = borderHex;
  ctx.fillText(sub, 256, 118);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMenuBoardTexture(title: string, items: string[], bgHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 240;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#3b281c';
  ctx.fillRect(0, 0, 160, 240);
  ctx.fillStyle = bgHex;
  ctx.fillRect(10, 10, 140, 220);
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(title, 80, 44);
  ctx.fillStyle = 'rgba(255,245,225,0.85)';
  ctx.font = '16px sans-serif';
  items.forEach((it, idx) => {
    ctx.fillText(it, 80, 86 + idx * 34);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNorenTexture(label: string, colorHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 256, 128);
  // 4 split hanging panels
  for (let i = 0; i < 4; i++) {
    const x = i * 64 + 3;
    ctx.fillStyle = colorHex;
    ctx.fillRect(x, 0, 58, 122);
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.strokeRect(x + 2, 2, 54, 116);
  }
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 60);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createShutterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#474c54';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    ctx.fillStyle = '#5c626c';
    ctx.fillRect(0, y, 128, 3);
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(0, y + 5, 128, 3);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createStackedSignTexture(lines: string[], accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#12151f';
  ctx.fillRect(0, 0, 160, 512);
  const slotH = 512 / lines.length;
  lines.forEach((txt, i) => {
    const y0 = i * slotH + 6;
    ctx.fillStyle = i % 2 === 0 ? accentHex : '#1e293b';
    ctx.fillRect(10, y0, 140, slotH - 12);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.strokeRect(10, y0, 140, slotH - 12);
    ctx.fillStyle = '#fffbeb';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(txt, 80, y0 + (slotH - 12) * 0.5);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

type BuildingKind =
  | 'glass-office'
  | 'tiled-apartment'
  | 'narrow-zakkyo'
  | 'concrete-midrise'
  | 'brick-heritage'
  | 'convenience-store';

type ShopKind = 'ramen' | 'cafe' | 'bookshop' | 'arcade' | 'convenience';

/**
 * Builds ONE full AAA-quality Shibuya city block (t = 0.008 .. 0.112)
 * with 6 distinct building types, interior-mapped recessed windows, 5 unique
 * detailed shops with visible interiors, and a 15cm kerb footpath with
 * interlocking stone pavers, 30cm tactile tiles, drain grates, manholes, bollards,
 * benches, planters, bicycles, and wet stains.
 */
export function buildShowcaseShibuyaBlock(
  spline: TrackSpline,
  maxAniso: number,
  vendingTex: THREE.Texture,
): ShibuyaBlockResult {
  const group = new THREE.Group();
  const reflectionSkipObjects: THREE.Object3D[] = [];
  const rand = createSeededRandom(2027);
  const dummy = new THREE.Object3D();

  // 1. Load CC0 Poly Haven PBR texture sets at real-world scale
  const brickPBR = loadPBRTextures('brick', 3.6, 4.8, maxAniso);
  const concretePBR = loadPBRTextures('concrete', 3.2, 4.8, maxAniso);
  const tilePBR = loadPBRTextures('tile_wall', 3.8, 5.2, maxAniso);
  const pavingPBR = loadPBRTextures('paving', 1.0, 1.0, maxAniso);

  const brickMat = new THREE.MeshStandardMaterial({
    ...brickPBR,
    color: 0xb88678,
    roughness: 0.9,
    aoMapIntensity: 0.85,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    ...concretePBR,
    color: 0xa4a19d,
    roughness: 0.86,
    aoMapIntensity: 0.85,
  });
  const tileWallMat = new THREE.MeshStandardMaterial({
    ...tilePBR,
    color: 0xc2bcb3,
    roughness: 0.72,
    aoMapIntensity: 0.8,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x262b35,
    metalness: 0.65,
    roughness: 0.36,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x1e222b,
    metalness: 0.78,
    roughness: 0.42,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x5c3c28,
    roughness: 0.82,
    metalness: 0.04,
  });
  const interiorWindowMat = createInteriorWindowMaterial();
  const clearShopGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    metalness: 0.05,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.28,
    envMapIntensity: 1.6,
  });

  // 2. Footpath: 15cm Kerb, Recessed Gutter, Drain Grates, Small Stone Pavers (NO grass!), 30cm Tactile Tiles
  const buildStrip = (
    spanStartT: number,
    spanEndT: number,
    innerOff: number,
    outerOff: number,
    yInner: number,
    yOuter: number,
    uTileMeters: number,
    vTileMeters: number,
    mat: THREE.Material,
    castShadow = false,
  ): THREE.Mesh => {
    const startIdx = Math.floor(spanStartT * spline.samples.length);
    const endIdx = Math.ceil(spanEndT * spline.samples.length);
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const widthMeters = Math.abs(outerOff - innerOff);
    let count = 0;
    for (let i = startIdx; i <= endIdx; i++) {
      const s = spline.samples[i % spline.samples.length];
      const u = s.distance / uTileMeters;
      const p0x = s.point.x + s.right.x * innerOff;
      const p0z = s.point.z + s.right.z * innerOff;
      const p1x = s.point.x + s.right.x * outerOff;
      const p1z = s.point.z + s.right.z * outerOff;
      positions.push(p0x, yInner, p0z, p1x, yOuter, p1z);
      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(u, 0, u, widthMeters / vTileMeters);
      count++;
    }
    for (let i = 0; i < count - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      if (outerOff > innerOff) {
        indices.push(a, b, c, b, d, c);
      } else {
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = castShadow;
    group.add(mesh);
    return mesh;
  };

  // Footpath paving material with subtle rain wet patches & dark urban stains
  const pavingMat = new THREE.MeshStandardMaterial({
    ...pavingPBR,
    color: 0xa8a5a0,
    roughness: 0.78,
    aoMapIntensity: 0.9,
  });
  pavingMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPavWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPavWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPavWorld;')
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        float stain = sin(vPavWorld.x * 0.45) * cos(vPavWorld.z * 0.37) + sin(vPavWorld.z * 0.9) * 0.5;
        float wetPatch = smoothstep(0.45, 0.95, stain);
        roughnessFactor = mix(roughnessFactor, 0.48, wetPatch * 0.55);`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float pStain = sin(vPavWorld.x * 0.45) * cos(vPavWorld.z * 0.37) + sin(vPavWorld.z * 0.9) * 0.5;
        diffuseColor.rgb *= mix(1.0, 0.72, smoothstep(0.35, 1.0, pStain));`,
      );
  };
  pavingMat.customProgramCacheKey = () => 'kaze-paving-wet-stains-v1';

  const kerbMat = new THREE.MeshStandardMaterial({
    ...concretePBR,
    color: 0x918e89,
    roughness: 0.84,
  });
  const gutterMat = new THREE.MeshStandardMaterial({
    color: 0x2c2f36,
    roughness: 0.72,
    metalness: 0.1,
  });
  const tactileTex = createTactileTextures(maxAniso);
  const tactileMat = new THREE.MeshStandardMaterial({
    map: tactileTex.map,
    normalMap: tactileTex.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  // Build footpath + 15cm raised kerb + gutter across ENTIRE Shibuya city district (0.965..1.0 + 0.0..0.284)
  const shibuyaFootpathSpans: [number, number][] = [
    [0.965, 1.0],
    [0.0, 0.284],
  ];
  for (const [spanS, spanE] of shibuyaFootpathSpans) {
    for (const side of [-1, 1]) {
      const kerbX = side * (BARRIER_HALF_WIDTH + 0.35); // 8.20m
      buildStrip(spanS, spanE, side * (BARRIER_HALF_WIDTH - 0.1), kerbX, 0.008, 0.008, 2.0, 2.0, gutterMat);
      buildStrip(spanS, spanE, kerbX, kerbX + side * 0.14, 0.008, 0.15, 1.5, 0.3, kerbMat, true);
      buildStrip(spanS, spanE, kerbX + side * 0.14, kerbX + side * 0.34, 0.15, 0.15, 1.5, 0.3, kerbMat, true);
      buildStrip(spanS, spanE, kerbX + side * 0.34, side * 26.8, 0.15, 0.15, 1.8, 1.8, pavingMat);
      buildStrip(spanS, spanE, kerbX + side * 0.48, kerbX + side * 1.08, 0.154, 0.154, 0.3, 0.3, tactileMat);
    }
  }

  // 3. Instanced Drain Grates, Manhole Covers, Bollards, Benches & Curb Petals across full Shibuya
  const gratePositions: { pos: THREE.Vector3; yaw: number }[] = [];
  const manholePositions: THREE.Vector3[] = [];
  const bollardPositions: THREE.Vector3[] = [];
  const benchPositions: { pos: THREE.Vector3; yaw: number }[] = [];

  for (const [spanS, spanE] of shibuyaFootpathSpans) {
    const sDist = spanS * spline.totalLength;
    const eDist = spanE * spline.totalLength;
    for (let d = sDist + 6; d < eDist - 6; d += 16) {
      const s = spline.getSampleAtProgress((d / spline.totalLength) % 1);
      const yaw = Math.atan2(s.tangent.x, s.tangent.z);
      for (const side of [-1, 1]) {
        gratePositions.push({
          pos: s.point.clone().addScaledVector(s.right, side * (BARRIER_HALF_WIDTH + 0.12)),
          yaw,
        });
        if (Math.floor(d) % 32 < 16) {
          manholePositions.push(
            s.point.clone().addScaledVector(s.right, side * (BARRIER_HALF_WIDTH + 2.3)),
          );
        }
        bollardPositions.push(
          s.point.clone().addScaledVector(s.right, side * (BARRIER_HALF_WIDTH + 0.56)),
        );
        if (Math.floor(d) % 48 < 16) {
          benchPositions.push({
            pos: s.point.clone().addScaledVector(s.right, side * (BARRIER_HALF_WIDTH + 3.4)),
            yaw: side === 1 ? yaw - Math.PI / 2 : yaw + Math.PI / 2,
          });
        }
      }
    }
  }

  // Drain grates
  const grateGeo = new THREE.BoxGeometry(0.4, 0.02, 0.85);
  const grates = new THREE.InstancedMesh(grateGeo, ironMat, gratePositions.length);
  grates.receiveShadow = true;
  grates.userData.reflectionLOD = 'hide';
  gratePositions.forEach((g, idx) => {
    dummy.position.set(g.pos.x, 0.012, g.pos.z);
    dummy.rotation.set(0, g.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    grates.setMatrixAt(idx, dummy.matrix);
  });
  grates.instanceMatrix.needsUpdate = true;
  grates.computeBoundingSphere();
  group.add(grates);
  reflectionSkipObjects.push(grates);

  // Manhole covers
  const manholeGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.018, 16);
  const manholes = new THREE.InstancedMesh(manholeGeo, ironMat, manholePositions.length);
  manholes.receiveShadow = true;
  manholePositions.forEach((p, idx) => {
    dummy.position.set(p.x, 0.154, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    manholes.setMatrixAt(idx, dummy.matrix);
  });
  manholes.instanceMatrix.needsUpdate = true;
  manholes.computeBoundingSphere();
  group.add(manholes);
  reflectionSkipObjects.push(manholes);

  // Steel bollards casting crisp shadows onto footpath
  const bollardGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.88, 10);
  const bollards = new THREE.InstancedMesh(bollardGeo, darkMetalMat, bollardPositions.length);
  bollards.castShadow = true;
  bollards.receiveShadow = true;
  bollardPositions.forEach((p, idx) => {
    dummy.position.set(p.x, 0.15 + 0.44, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    bollards.setMatrixAt(idx, dummy.matrix);
  });
  bollards.instanceMatrix.needsUpdate = true;
  bollards.computeBoundingSphere();
  group.add(bollards);
  reflectionSkipObjects.push(bollards);

  // Benches
  const benchSeatGeo = new THREE.BoxGeometry(1.7, 0.1, 0.55);
  const benchBackGeo = new THREE.BoxGeometry(1.7, 0.42, 0.08);
  const benchSeats = new THREE.InstancedMesh(benchSeatGeo, woodMat, benchPositions.length);
  const benchBacks = new THREE.InstancedMesh(benchBackGeo, woodMat, benchPositions.length);
  benchSeats.castShadow = true;
  benchBacks.castShadow = true;
  benchPositions.forEach((b, idx) => {
    dummy.position.set(b.pos.x, 0.15 + 0.45, b.pos.z);
    dummy.rotation.set(0, b.yaw, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    benchSeats.setMatrixAt(idx, dummy.matrix);

    const bx = b.pos.x - Math.sin(b.yaw) * 0.24;
    const bz = b.pos.z - Math.cos(b.yaw) * 0.24;
    dummy.position.set(bx, 0.15 + 0.72, bz);
    dummy.updateMatrix();
    benchBacks.setMatrixAt(idx, dummy.matrix);
  });
  benchSeats.instanceMatrix.needsUpdate = true;
  benchBacks.instanceMatrix.needsUpdate = true;
  benchSeats.computeBoundingSphere();
  benchBacks.computeBoundingSphere();
  group.add(benchSeats, benchBacks);
  reflectionSkipObjects.push(benchSeats, benchBacks);

  // Scattered fallen petals resting near kerb & planters across Shibuya
  const kerbPetalGeo = new THREE.PlaneGeometry(0.11, 0.08);
  kerbPetalGeo.rotateX(-Math.PI / 2);
  const kerbPetalMat = new THREE.MeshBasicMaterial({
    color: 0xfbcfe8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.75,
  });
  const kerbPetals = new THREE.InstancedMesh(kerbPetalGeo, kerbPetalMat, 180);
  kerbPetals.userData.noAO = true;
  for (let i = 0; i < 180; i++) {
    const t = i < 25 ? 0.968 + rand() * 0.032 : rand() * 0.28;
    const s = spline.getSampleAtProgress(t);
    const side = rand() > 0.5 ? 1 : -1;
    const off = side * (BARRIER_HALF_WIDTH + 0.45 + rand() * 3.8);
    dummy.position.set(s.point.x + s.right.x * off, 0.156, s.point.z + s.right.z * off);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.setScalar(0.8 + rand() * 0.6);
    dummy.updateMatrix();
    kerbPetals.setMatrixAt(i, dummy.matrix);
  }
  kerbPetals.instanceMatrix.needsUpdate = true;
  kerbPetals.computeBoundingSphere();
  group.add(kerbPetals);
  reflectionSkipObjects.push(kerbPetals);

  // 4. Build Varied Buildings + Ground-Floor Unique Shops Across the ENTIRE Shibuya District!
  interface LotDef {
    tCenter: number;
    side: -1 | 1;
    width: number; // along road
    depth: number;
    height: number;
    setback: number; // extra setback from footpath line
    buildingKind: BuildingKind;
    shopKind: ShopKind;
  }

  // Hero showcase lots at start straight (t = 0.014 .. 0.107) kept verbatim
  const lots: LotDef[] = [
    { tCenter: 0.014, side: -1, width: 15.5, depth: 13, height: 34, setback: 1.0, buildingKind: 'glass-office', shopKind: 'cafe' },
    { tCenter: 0.029, side: -1, width: 13.5, depth: 12, height: 24, setback: 0.2, buildingKind: 'tiled-apartment', shopKind: 'ramen' },
    { tCenter: 0.043, side: -1, width: 7.4, depth: 11, height: 21, setback: 0.0, buildingKind: 'narrow-zakkyo', shopKind: 'arcade' },
    { tCenter: 0.054, side: -1, width: 12.2, depth: 12, height: 17, setback: 0.8, buildingKind: 'brick-heritage', shopKind: 'bookshop' },
    { tCenter: 0.069, side: -1, width: 14.2, depth: 13, height: 27, setback: 0.4, buildingKind: 'concrete-midrise', shopKind: 'convenience' },
    { tCenter: 0.085, side: -1, width: 14.8, depth: 13, height: 38, setback: 1.4, buildingKind: 'glass-office', shopKind: 'arcade' },
    { tCenter: 0.101, side: -1, width: 13.0, depth: 12, height: 22, setback: 0.3, buildingKind: 'tiled-apartment', shopKind: 'ramen' },

    { tCenter: 0.014, side: 1, width: 14.0, depth: 12, height: 20, setback: 0.4, buildingKind: 'brick-heritage', shopKind: 'bookshop' },
    { tCenter: 0.029, side: 1, width: 14.6, depth: 13, height: 9.2, setback: 0.6, buildingKind: 'convenience-store', shopKind: 'convenience' },
    { tCenter: 0.042, side: 1, width: 7.8, depth: 11, height: 18, setback: 0.0, buildingKind: 'narrow-zakkyo', shopKind: 'ramen' },
    { tCenter: 0.078, side: 1, width: 13.6, depth: 12, height: 15, setback: 0.5, buildingKind: 'concrete-midrise', shopKind: 'cafe' },
    { tCenter: 0.094, side: 1, width: 14.5, depth: 13, height: 26, setback: 0.9, buildingKind: 'tiled-apartment', shopKind: 'arcade' },
    { tCenter: 0.107, side: 1, width: 12.0, depth: 12, height: 11, setback: 0.2, buildingKind: 'convenience-store', shopKind: 'convenience' },
  ];

  // Track-safe procedural lots across the rest of Shibuya (approach 0.969..0.994 & mid/late 0.118..0.275)
  const buildingCycle: BuildingKind[] = [
    'glass-office',
    'tiled-apartment',
    'brick-heritage',
    'narrow-zakkyo',
    'concrete-midrise',
    'convenience-store',
  ];
  const shopCycle: ShopKind[] = ['ramen', 'cafe', 'bookshop', 'arcade', 'convenience'];

  const appendLotsInSpan = (spanStartT: number, spanEndT: number) => {
    for (const side of [-1, 1] as const) {
      let prevPos: THREE.Vector3 | null = null;
      let prevHalfW = 0;
      let stepIdx = side === 1 ? 2 : 0;
      let d = spanStartT * spline.totalLength;
      const limitDist = spanEndT * spline.totalLength;

      while (d < limitDist) {
        const bKind = buildingCycle[(stepIdx + (side === 1 ? 2 : 0)) % buildingCycle.length];
        const sKind = shopCycle[(stepIdx + (side === 1 ? 3 : 0)) % shopCycle.length];
        const width =
          bKind === 'narrow-zakkyo' ? 7.6 + rand() * 1.2 : 12.0 + rand() * 3.6;
        const depth = 11.2 + rand() * 1.8;
        const height =
          bKind === 'convenience-store'
            ? 8.8 + rand() * 2.4
            : bKind === 'glass-office'
              ? 28 + rand() * 12
              : 16 + rand() * 15;
        const setback = bKind === 'narrow-zakkyo' ? 0.0 : 0.25 + rand() * 1.0;

        const tCenter = d / spline.totalLength;
        const s = spline.getSampleAtProgress(tCenter);
        const yaw = Math.atan2(s.tangent.x, s.tangent.z);
        const frontFaceDist = BARRIER_HALF_WIDTH + 5.2 + setback;
        const centerDist = frontFaceDist + depth * 0.5;
        const lotPos = s.point.clone().addScaledVector(s.right, side * centerDist);

        // Verify building center + all 4 footprint corners stay well clear of track road & kerbs
        const lotYaw = side === 1 ? yaw : yaw + Math.PI;
        const cosY = Math.cos(lotYaw);
        const sinY = Math.sin(lotYaw);
        const halfD = depth * 0.5;
        const halfW = width * 0.5;
        const minClrSq = (BARRIER_HALF_WIDTH + 3.5) * (BARRIER_HALF_WIDTH + 3.5);
        let clear = spline.findNearest(lotPos).distanceSq >= minClrSq;
        if (clear) {
          for (const lx of [-halfD, halfD]) {
            for (const lz of [-halfW, halfW]) {
              const cx = lotPos.x + lx * cosY + lz * sinY;
              const cz = lotPos.z - lx * sinY + lz * cosY;
              if (spline.findNearest(new THREE.Vector3(cx, 0, cz)).distanceSq < minClrSq) {
                clear = false;
                break;
              }
            }
            if (!clear) break;
          }
        }
        // Prevent adjacent lots overlapping on tight inside bends
        if (clear && prevPos && lotPos.distanceTo(prevPos) < prevHalfW + halfW + 1.4) {
          clear = false;
        }

        if (clear) {
          lots.push({
            tCenter,
            side,
            width,
            depth,
            height,
            setback,
            buildingKind: bKind,
            shopKind: sKind,
          });
          prevPos = lotPos;
          prevHalfW = halfW;
        }

        stepIdx++;
        const streetGap = stepIdx % 5 === 0 ? 7.5 : 1.6 + rand() * 1.4;
        d += width + streetGap;
      }
    }
  };

  appendLotsInSpan(0.969, 0.992);
  appendLotsInSpan(0.119, 0.274);

  // Shared materials for shop interiors & props
  const warmInteriorWallMat = new THREE.MeshStandardMaterial({
    color: 0xf0c99a,
    emissive: 0xffc88a,
    emissiveIntensity: 0.62, // Soft warm interior light (never pure white)
    roughness: 0.8,
  });
  const shelfColors = [0x3b82f6, 0xef4444, 0xf59e0b, 0x10b981, 0xa855f7];
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x3f2e21, roughness: 0.8 });
  const arcadeScreenMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.9,
  });
  const shutterMat = new THREE.MeshStandardMaterial({
    map: createShutterTexture(),
    roughness: 0.55,
    metalness: 0.45,
  });
  const lanternMat = new THREE.MeshStandardMaterial({
    color: 0xfef2f2,
    emissive: 0xef4444,
    emissiveIntensity: 2.2,
    roughness: 0.4,
  });
  const shelfItemMats = shelfColors.map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }),
  );
  const convVendingMat = new THREE.MeshStandardMaterial({
    map: vendingTex,
    emissiveMap: vendingTex,
    emissive: 0xffe8c8,
    emissiveIntensity: 0.85,
    roughness: 0.32,
  });
  const planterPotMat = new THREE.MeshStandardMaterial({ color: 0x44403c, roughness: 0.88 });
  const plantLeafMat = new THREE.MeshStandardMaterial({ color: 0x2f5e34, roughness: 0.85 });

  const instDarkShadow: THREE.Matrix4[] = [];
  const instDarkNoShadow: THREE.Matrix4[] = [];
  const instWindowGlass: THREE.Matrix4[] = [];
  const instBrickWall: THREE.Matrix4[] = [];
  const instTileWall: THREE.Matrix4[] = [];
  const instConcreteShadow: THREE.Matrix4[] = [];
  const instConcreteNoShadow: THREE.Matrix4[] = [];
  const instWarmInterior: THREE.Matrix4[] = [];
  const instShopGlass: THREE.Matrix4[] = [];
  const instShutter: THREE.Matrix4[] = [];
  const instWoodInterior: THREE.Matrix4[] = [];
  const instShelfInterior: THREE.Matrix4[] = [];
  const instShelfItems: THREE.Matrix4[][] = shelfColors.map(() => []);
  const instArcadeScreens: THREE.Matrix4[] = [];
  const instIronShadow: THREE.Matrix4[] = [];
  const instLanterns: THREE.Matrix4[] = [];
  const instPots: THREE.Matrix4[] = [];
  const instBushes: THREE.Matrix4[] = [];
  const instTanks: THREE.Matrix4[] = [];
  const instAnts: THREE.Matrix4[] = [];
  const instVending: THREE.Matrix4[] = [];
  const instNorens: THREE.Matrix4[] = [];
  const instStackCyan: THREE.Matrix4[] = [];
  const instStackRose: THREE.Matrix4[] = [];
  const instBikeWheels: THREE.Matrix4[] = [];
  const instBikeFrames: THREE.Matrix4[] = [];

  const shopSignSpec: Record<
    ShopKind,
    { title: string; sub: string; bg: string; border: string; text: string }
  > = {
    ramen: { title: '麺 KAZE RAMEN', sub: 'TONKOTSU // 24H', bg: '#1c120e', border: '#f59e0b', text: '#fef3c7' },
    cafe: { title: 'KISSA AKARI', sub: 'ESPRESSO & TOAST', bg: '#2c1d18', border: '#fbbf24', text: '#fffbeb' },
    bookshop: { title: 'TSUKI BOOKS', sub: 'MANGA & ART', bg: '#1a241f', border: '#34d399', text: '#ecfdf5' },
    arcade: { title: 'GAME SHIBUYA', sub: 'ARCADE // 100Y', bg: '#171029', border: '#38bdf8', text: '#f0f9ff' },
    convenience: { title: 'KAZE MART 24', sub: 'FOOD // DRINKS // ATM', bg: '#0c2330', border: '#fb923c', text: '#fff7ed' },
  };
  const signMats: Record<ShopKind, THREE.MeshStandardMaterial> = {
    ramen: new THREE.MeshStandardMaterial({ roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 1.85 }),
    cafe: new THREE.MeshStandardMaterial({ roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 1.85 }),
    bookshop: new THREE.MeshStandardMaterial({ roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 1.85 }),
    arcade: new THREE.MeshStandardMaterial({ roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 1.85 }),
    convenience: new THREE.MeshStandardMaterial({ roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 1.85 }),
  };
  const instSigns: Record<ShopKind, THREE.Matrix4[]> = {
    ramen: [],
    cafe: [],
    bookshop: [],
    arcade: [],
    convenience: [],
  };
  (['ramen', 'cafe', 'bookshop', 'arcade', 'convenience'] as ShopKind[]).forEach((k) => {
    const sp = shopSignSpec[k];
    const tex = createShopSignTexture(sp.title, sp.sub, sp.bg, sp.border, sp.text);
    signMats[k].map = tex;
    signMats[k].emissiveMap = tex;
  });

  const awningMats: Record<'cafe' | 'ramen' | 'bookshop', THREE.MeshStandardMaterial> = {
    cafe: new THREE.MeshStandardMaterial({
      map: createAwningStripesTexture('#991b1b', '#f5e6c8'),
      roughness: 0.78,
      side: THREE.DoubleSide,
    }),
    ramen: new THREE.MeshStandardMaterial({
      map: createAwningStripesTexture('#1e3a8a', '#f5e6c8'),
      roughness: 0.78,
      side: THREE.DoubleSide,
    }),
    bookshop: new THREE.MeshStandardMaterial({
      map: createAwningStripesTexture('#166534', '#f5e6c8'),
      roughness: 0.78,
      side: THREE.DoubleSide,
    }),
  };
  const instAwnings: Record<'cafe' | 'ramen' | 'bookshop', THREE.Matrix4[]> = {
    cafe: [],
    ramen: [],
    bookshop: [],
  };

  const norenMat = new THREE.MeshStandardMaterial({
    map: createNorenTexture('らーめん', '#1e3a8a'),
    transparent: true,
    alphaTest: 0.3,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });

  const menuMats: Record<'ramen' | 'cafe' | 'other', THREE.MeshStandardMaterial> = {
    ramen: new THREE.MeshStandardMaterial({
      map: createMenuBoardTexture('RAMEN', ['Shoyu 850Y', 'Miso 900Y', 'Gyoza 450Y'], '#1e2420'),
      roughness: 0.75,
    }),
    cafe: new THREE.MeshStandardMaterial({
      map: createMenuBoardTexture('COFFEE', ['Latte 520Y', 'Matcha 580Y', 'Toast 480Y'], '#1e2420'),
      roughness: 0.75,
    }),
    other: new THREE.MeshStandardMaterial({
      map: createMenuBoardTexture('OPEN', ['Welcome', '24 Hours', 'Tax Free'], '#1e2420'),
      roughness: 0.75,
    }),
  };
  const instMenus: Record<'ramen' | 'cafe' | 'other', THREE.Matrix4[]> = {
    ramen: [],
    cafe: [],
    other: [],
  };

  const stackCyanTex = createStackedSignTexture(['KAZE', 'BAR月', 'KARAOKE', 'CLINIC', 'STUDIO'], '#0ea5e9');
  const stackCyanMat = new THREE.MeshStandardMaterial({
    map: stackCyanTex,
    emissiveMap: stackCyanTex,
    emissive: 0xffffff,
    emissiveIntensity: 2.5,
    roughness: 0.25,
  });
  const stackRoseTex = createStackedSignTexture(['KAZE', 'BAR月', 'KARAOKE', 'CLINIC', 'STUDIO'], '#e11d48');
  const stackRoseMat = new THREE.MeshStandardMaterial({
    map: stackRoseTex,
    emissiveMap: stackRoseTex,
    emissive: 0xffffff,
    emissiveIntensity: 2.5,
    roughness: 0.25,
  });
  const bikeFrameMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.6, roughness: 0.35 });
  const batchDummy = new THREE.Object3D();

  for (let idx = 0; idx < lots.length; idx++) {
    const lot = lots[idx];
    const s = spline.getSampleAtProgress(lot.tCenter);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);

    // Local space of lot: +X points toward the street road, +Z points forward along road
    const frontFaceDist = BARRIER_HALF_WIDTH + 5.2 + lot.setback; // 13.05m + setback
    const centerDist = frontFaceDist + lot.depth * 0.5;
    const lotWorldPos = s.point.clone().addScaledVector(s.right, lot.side * centerDist);
    const lotYaw = lot.side === 1 ? yaw : yaw + Math.PI;

    const lotMatrix = new THREE.Matrix4()
      .makeRotationY(lotYaw)
      .setPosition(lotWorldPos.x, 0.15, lotWorldPos.z);
    const pushBox = (
      arr: THREE.Matrix4[],
      lx: number,
      ly: number,
      lz: number,
      sx: number,
      sy: number,
      sz: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => {
      batchDummy.position.set(lx, ly, lz);
      batchDummy.rotation.set(rx, ry, rz);
      batchDummy.scale.set(sx, sy, sz);
      batchDummy.updateMatrix();
      arr.push(lotMatrix.clone().multiply(batchDummy.matrix));
    };

    const shopH = 4.4;
    const upperH = Math.max(4.5, lot.height - shopH);
    const frontX = lot.depth * 0.5; // local +X is the street-facing wall

    // A. Upper Building Body (batched across 4 PBR materials)
    const wallList =
      lot.buildingKind === 'brick-heritage'
        ? instBrickWall
        : lot.buildingKind === 'tiled-apartment'
          ? instTileWall
          : lot.buildingKind === 'glass-office'
            ? instDarkShadow
            : instConcreteShadow;

    pushBox(wallList, 0, shopH + upperH * 0.5, 0, lot.depth, upperH, lot.width);

    // Recessed window bays & frames on upper facade (batched into instanced meshes!)
    if (lot.buildingKind === 'glass-office') {
      pushBox(instWindowGlass, frontX + 0.04, shopH + upperH * 0.5, 0, 0.12, upperH - 0.8, lot.width - 0.6);

      const cols = Math.max(3, Math.floor(lot.width / 2.6));
      for (let c = 0; c <= cols; c++) {
        const mz = -lot.width * 0.46 + (c / cols) * (lot.width * 0.92);
        pushBox(instDarkShadow, frontX + 0.08, shopH + upperH * 0.5, mz, 0.24, upperH, 0.14);
      }
      for (let fy = shopH + 3.0; fy < lot.height - 0.6; fy += 3.2) {
        pushBox(instDarkShadow, frontX + 0.08, fy, 0, 0.26, 0.35, lot.width + 0.08);
      }
    } else if (lot.buildingKind === 'convenience-store') {
      const cols = Math.max(2, Math.floor((lot.width - 2.0) / 3.2));
      const wy = shopH + upperH * 0.52;
      for (let c = 0; c < cols; c++) {
        const wz = -lot.width * 0.5 + 1.6 + ((c + 0.5) / cols) * (lot.width - 3.2);
        pushBox(instDarkNoShadow, frontX + 0.05, wy, wz, 0.24, 1.65, 2.35);
        pushBox(instWindowGlass, frontX + 0.14, wy, wz, 0.08, 1.4, 2.1);
      }
      pushBox(instDarkShadow, frontX + 0.1, shopH + 0.22, 0, 0.32, 0.24, lot.width + 0.15);
    } else {
      const floors = Math.max(1, Math.floor((upperH + 0.4) / 3.2));
      const cols = Math.max(2, Math.floor((lot.width - 1.4) / 2.6));
      for (let fl = 0; fl < floors; fl++) {
        const wy = shopH + 1.8 + fl * 3.2;
        if (wy + 0.95 > lot.height) continue;
        for (let c = 0; c < cols; c++) {
          const wz = -lot.width * 0.5 + 1.3 + ((c + 0.5) / cols) * (lot.width - 2.6);
          pushBox(instDarkNoShadow, frontX + 0.05, wy, wz, 0.22, 1.85, 1.65);
          pushBox(instWindowGlass, frontX + 0.13, wy, wz, 0.08, 1.62, 1.42);
        }

        if (lot.buildingKind === 'tiled-apartment' && fl > 0) {
          pushBox(instConcreteShadow, frontX + 0.55, wy - 0.95, 0, 1.15, 0.18, lot.width * 0.86);
          pushBox(instDarkShadow, frontX + 1.08, wy - 0.08, 0, 0.06, 0.06, lot.width * 0.86);

          const postCount = 6;
          for (let p = 0; p <= postCount; p++) {
            const pz = -lot.width * 0.41 + (p / postCount) * (lot.width * 0.82);
            pushBox(instDarkShadow, frontX + 1.08, wy - 0.48, pz, 0.04, 0.88, 0.04);
          }
        }
      }
    }

    // Side-wall recessed windows & architectural floor bands (instanced so draw calls stay minimal)
    if (lot.buildingKind !== 'convenience-store') {
      const sideFloors = Math.max(1, Math.floor((upperH + 0.4) / 3.2));
      const sideCols = Math.max(2, Math.floor((lot.depth - 2.4) / 3.2));
      for (const sSide of [-1, 1]) {
        const wallZ = sSide * (lot.width * 0.5);
        for (let fl = 0; fl < sideFloors; fl++) {
          const wy = shopH + 1.8 + fl * 3.2;
          if (wy + 0.95 > lot.height) continue;
          if (lot.buildingKind === 'glass-office') {
            pushBox(instWindowGlass, 0, wy, wallZ + sSide * 0.04, lot.depth - 1.2, 1.9, 0.1);
          } else {
            for (let c = 0; c < sideCols; c++) {
              const wx = -lot.depth * 0.5 + 1.5 + ((c + 0.5) / sideCols) * (lot.depth - 3.0);
              pushBox(instDarkNoShadow, wx, wy, wallZ + sSide * 0.04, 1.65, 1.8, 0.2);
              pushBox(instWindowGlass, wx, wy, wallZ + sSide * 0.11, 1.42, 1.56, 0.08);
            }
          }
        }
      }
      for (let fy = shopH + 3.2; fy < lot.height - 0.8; fy += 6.4) {
        pushBox(instConcreteNoShadow, 0, fy, 0, lot.depth + 0.24, 0.2, lot.width + 0.24);
      }
    }

    // Drain pipes & wall-mounted AC outdoor units
    if (lot.buildingKind !== 'glass-office') {
      pushBox(instDarkShadow, frontX + 0.1, lot.height * 0.5, lot.width * 0.46, 0.12, lot.height - 0.5, 0.12);
      for (let ay = shopH + 2.2; ay < lot.height - 2; ay += 6.4) {
        pushBox(instConcreteShadow, frontX + 0.24, ay, -lot.width * 0.4, 0.42, 0.56, 0.82);
      }
    }

    // Narrow Zakkyo Building: stacked vertical illuminated tenant signboards
    if (lot.buildingKind === 'narrow-zakkyo') {
      pushBox(idx % 2 === 0 ? instStackCyan : instStackRose, frontX + 0.95, shopH + 6.2, lot.width * 0.34, 0.28, 9.5, 1.45);
    }

    // Rooftop details: parapet cornice, HVAC units, water tank & antenna
    pushBox(instConcreteShadow, 0, lot.height + 0.32, 0, lot.depth + 0.4, 0.65, lot.width + 0.4);
    pushBox(instDarkShadow, -1.2, lot.height + 1.2, 0.8, lot.depth * 0.36, 1.8, lot.width * 0.34);

    if (lot.height > 20) {
      pushBox(instTanks, 1.5, lot.height + 1.5, -lot.width * 0.24, 1, 1, 1);
      pushBox(instAnts, -1.2, lot.height + 4.2, 0.8, 1, 1, 1);
    }

    // B. Ground-Level Detailed Shopfront (Solid rear ground core + open-front recessed alcove, glass doors, shelves/counters)
    const recessDepth = 1.25;

    pushBox(wallList, -recessDepth * 0.5, shopH * 0.5, 0, lot.depth - recessDepth, shopH, lot.width);

    for (const sz of [-(lot.width * 0.5 - 0.25), lot.width * 0.5 - 0.25]) {
      pushBox(wallList, frontX - recessDepth * 0.5, shopH * 0.5, sz, recessDepth, shopH, 0.5);
    }

    // Open-front recessed interior alcove (batched!)
    pushBox(instWarmInterior, frontX - recessDepth + 0.06, (shopH - 0.6) * 0.5, 0, 0.12, shopH - 0.6, lot.width - 0.96);
    for (const sz of [-(lot.width * 0.5 - 0.56), lot.width * 0.5 - 0.56]) {
      pushBox(instWarmInterior, frontX - recessDepth * 0.5, (shopH - 0.6) * 0.5, sz, recessDepth - 0.12, shopH - 0.6, 0.12);
    }
    pushBox(instWarmInterior, frontX - recessDepth * 0.5, shopH - 0.92, 0, recessDepth - 0.08, 0.14, lot.width - 0.96);
    pushBox(instConcreteNoShadow, frontX - recessDepth * 0.5, 0.04, 0, recessDepth - 0.08, 0.08, lot.width - 0.96);

    // Structural front fascia header & side surround piers framing the recessed shop
    pushBox(instDarkShadow, frontX - 0.15, shopH - 0.5, 0, 0.55, 1.05, lot.width + 0.1);
    for (const pz of [-lot.width * 0.46, 0, lot.width * 0.46]) {
      pushBox(instDarkShadow, frontX - 0.15, shopH * 0.5, pz, 0.45, shopH, 0.45);
    }

    // Transparent glossy glass storefront doors/windows sitting cleanly in the recessed bay
    pushBox(instShopGlass, frontX - 0.24, (shopH - 1.0) * 0.5, 0, 0.04, shopH - 1.05, lot.width - 1.1);
    pushBox(instDarkNoShadow, frontX - 0.24, 2.25, 0, 0.1, 0.08, lot.width - 0.9);

    // Interior furniture clearly visible through glass (batched!)
    const ix = frontX - 0.68;
    if (lot.shopKind === 'ramen' || lot.shopKind === 'cafe') {
      pushBox(instWoodInterior, ix, 0.525, 0, 0.55, 1.05, lot.width * 0.55);
      for (let st = -2; st <= 2; st++) {
        pushBox(instDarkNoShadow, ix + 0.32, 0.31, st * 0.9, 0.34, 0.62, 0.34);
      }
    } else if (lot.shopKind === 'bookshop' || lot.shopKind === 'convenience') {
      for (let row = -1; row <= 1; row++) {
        const rz = row * (lot.width * 0.28);
        pushBox(instShelfInterior, ix, 1.1, rz, 0.45, 2.2, lot.width * 0.24);
        for (let lv = 0; lv < 4; lv++) {
          pushBox(
            instShelfItems[(lv + Math.abs(row)) % shelfColors.length],
            ix + 0.02,
            0.5 + lv * 0.48,
            rz,
            0.48,
            0.26,
            lot.width * 0.21,
          );
        }
      }
    } else if (lot.shopKind === 'arcade') {
      const cabCount = Math.max(3, Math.floor(lot.width / 2.2));
      for (let c = 0; c < cabCount; c++) {
        const cz = -lot.width * 0.35 + (c / Math.max(1, cabCount - 1)) * (lot.width * 0.7);
        pushBox(instDarkNoShadow, ix, 0.925, cz, 0.65, 1.85, 0.72);
        pushBox(instArcadeScreens, ix + 0.34, 1.25, cz, 0.04, 0.45, 0.55);
      }
    }

    // Half-open metal roll-up shutter on one bay for bookshop/arcade realism
    if (lot.shopKind === 'bookshop' || lot.shopKind === 'arcade') {
      pushBox(instShutter, frontX - 0.12, shopH - 1.0 - 0.92, -lot.width * 0.24, 0.1, 1.85, lot.width * 0.42);
    }

    // Shop signboard (cached & instanced!)
    pushBox(instSigns[lot.shopKind], frontX + 0.16, shopH - 0.52, 0, 0.14, 0.85, Math.min(8.2, lot.width * 0.65));

    // Folded striped fabric awning with steel support arms
    if (lot.shopKind === 'cafe' || lot.shopKind === 'bookshop' || lot.shopKind === 'ramen') {
      const awningW = lot.width * 0.72;
      pushBox(instAwnings[lot.shopKind], frontX + 0.82, 3.18, 0, 1.65, 0.08, awningW, 0, 0, -0.32);
      for (const sz of [-awningW * 0.42, 0, awningW * 0.42]) {
        pushBox(instIronShadow, frontX + 0.68, 2.88, sz, 1.4, 0.05, 0.05, 0, 0, 0.34);
      }
    }

    // Noren curtains + paper lanterns for Ramen shop
    if (lot.shopKind === 'ramen') {
      pushBox(instNorens, frontX + 0.14, 2.35, 0, 1, 1, 1, 0, Math.PI / 2, 0);
      for (const lz of [-2.2, 2.2]) {
        pushBox(instLanterns, frontX + 0.35, 2.65, lz, 1, 1, 1);
      }
    }

    // Sidewalk Shop Props: Menu board, planters, vending machine, bicycles
    const menuKey = lot.shopKind === 'ramen' ? 'ramen' : lot.shopKind === 'cafe' ? 'cafe' : 'other';
    pushBox(instMenus[menuKey], frontX + 0.75, 0.55, lot.width * 0.25, 0.08, 1.05, 0.68, 0, 0, 0.12);

    for (const pz of [-lot.width * 0.38, lot.width * 0.38]) {
      pushBox(instPots, frontX + 0.55, 0.225, pz, 0.55, 0.45, 0.55);
      pushBox(instBushes, frontX + 0.55, 0.65, pz, 1, 1, 1);
    }

    if (lot.shopKind === 'convenience') {
      for (let v = 0; v < 2; v++) {
        pushBox(instVending, frontX + 0.52, 0.975, -lot.width * 0.28 + v * 1.25, 0.85, 1.95, 1.12);
      }
    }

    if (idx % 2 === 0) {
      const bx = frontX + 1.1;
      const bz = -lot.width * 0.18;
      const byaw = 0.35;
      const cB = Math.cos(byaw);
      const sB = Math.sin(byaw);
      for (const wz of [-0.46, 0.46]) {
        pushBox(instBikeWheels, bx + wz * sB, 0.31, bz + wz * cB, 1, 1, 1, 0, Math.PI / 2 + byaw, 0);
      }
      pushBox(instBikeFrames, bx, 0.58, bz, 0.05, 0.05, 0.92, 0, byaw, 0);
      pushBox(instDarkNoShadow, bx + 0.32 * sB, 0.9, bz + 0.32 * cB, 0.46, 0.035, 0.035, 0, byaw, 0);
    }
  }

  // Finalize instanced batches for the entire Shibuya city district (~35 draws total!)
  const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
  const buildGeoBatch = (
    geo: THREE.BufferGeometry,
    matrices: THREE.Matrix4[],
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean,
    skipReflection = false,
    noAO = false,
  ) => {
    if (matrices.length === 0) return;
    const im = new THREE.InstancedMesh(geo, mat, matrices.length);
    im.castShadow = castShadow;
    im.receiveShadow = receiveShadow;
    for (let i = 0; i < matrices.length; i++) {
      im.setMatrixAt(i, matrices[i]);
    }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    if (noAO) im.userData.noAO = true;
    if (skipReflection) {
      im.userData.reflectionLOD = 'hide';
      reflectionSkipObjects.push(im);
    }
    group.add(im);
  };
  const buildBatch = (
    matrices: THREE.Matrix4[],
    mat: THREE.Material,
    castShadow: boolean,
    receiveShadow: boolean,
    skipReflection = false,
    noAO = false,
  ) => buildGeoBatch(unitBoxGeo, matrices, mat, castShadow, receiveShadow, skipReflection, noAO);

  buildBatch(instBrickWall, brickMat, true, true);
  buildBatch(instTileWall, tileWallMat, true, true);
  buildBatch(instDarkShadow, darkMetalMat, true, true);
  buildBatch(instDarkNoShadow, darkMetalMat, false, true);
  buildBatch(instWindowGlass, interiorWindowMat, false, false);
  buildBatch(instConcreteShadow, concreteMat, true, true);
  buildBatch(instConcreteNoShadow, concreteMat, false, true);
  buildBatch(instWarmInterior, warmInteriorWallMat, false, true, true);
  buildBatch(instShopGlass, clearShopGlassMat, false, false, true, true);
  buildBatch(instShutter, shutterMat, true, true, true);
  buildBatch(instWoodInterior, woodMat, false, false, true);
  buildBatch(instShelfInterior, shelfMat, false, false, true);
  instShelfItems.forEach((arr, i) => buildBatch(arr, shelfItemMats[i], false, false, true));
  buildBatch(instArcadeScreens, arcadeScreenMat, false, false, true);
  buildBatch(instIronShadow, ironMat, true, true, true);
  buildBatch(instVending, convVendingMat, true, true, false);
  buildBatch(instPots, planterPotMat, true, true, true);
  buildBatch(instStackCyan, stackCyanMat, true, true, false);
  buildBatch(instStackRose, stackRoseMat, true, true, false);
  buildBatch(instBikeFrames, bikeFrameMat, false, false, true);

  (['ramen', 'cafe', 'bookshop', 'arcade', 'convenience'] as ShopKind[]).forEach((k) => {
    buildBatch(instSigns[k], signMats[k], false, false, false);
  });
  (['cafe', 'ramen', 'bookshop'] as ('cafe' | 'ramen' | 'bookshop')[]).forEach((k) => {
    buildBatch(instAwnings[k], awningMats[k], true, true, true);
  });
  (['ramen', 'cafe', 'other'] as ('ramen' | 'cafe' | 'other')[]).forEach((k) => {
    buildBatch(instMenus[k], menuMats[k], true, false, true);
  });

  buildGeoBatch(new THREE.IcosahedronGeometry(0.42, 1), instBushes, plantLeafMat, true, false, true);
  buildGeoBatch(new THREE.CylinderGeometry(1.0, 1.0, 2.4, 10), instTanks, concreteMat, true, false);
  buildGeoBatch(new THREE.CylinderGeometry(0.04, 0.08, 4.8, 6), instAnts, ironMat, false, false, true);
  buildGeoBatch(new THREE.CylinderGeometry(0.2, 0.2, 0.56, 10), instLanterns, lanternMat, true, false, true);
  buildGeoBatch(new THREE.PlaneGeometry(3.2, 1.05), instNorens, norenMat, true, false, true);
  buildGeoBatch(new THREE.TorusGeometry(0.3, 0.035, 8, 14), instBikeWheels, ironMat, true, false, true);

  return { group, reflectionSkipObjects };
}
