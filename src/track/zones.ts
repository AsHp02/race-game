import * as THREE from 'three';
import { BARRIER_HALF_WIDTH, TrackSpline, getZoneAtProgress } from './spline';

export interface ScenerySystem {
  group: THREE.Group;
  startLightMaterials: THREE.MeshStandardMaterial[];
  update(dt: number, playerPos: THREE.Vector3, lapProgress: number): void;
  setPetalCount(count: number): void;
}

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

function createBuildingFacadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#151824';
  ctx.fillRect(0, 0, 256, 512);

  const rand = createSeededRandom(42);
  const cols = 6;
  const rows = 14;
  const padX = 10;
  const padY = 10;
  const cellW = (256 - padX * 2) / cols;
  const cellH = (512 - padY * 2) / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const lit = rand();
      const x = padX + c * cellW + 4;
      const y = padY + r * cellH + 5;
      const w = cellW - 8;
      const h = cellH - 10;
      if (lit > 0.62) {
        const huePick = rand();
        ctx.fillStyle =
          huePick > 0.72
            ? '#38bdf8'
            : huePick > 0.45
              ? '#fde68a'
              : huePick > 0.22
                ? '#fb923c'
                : '#f472b6';
      } else {
        ctx.fillStyle = '#1e2433';
      }
      ctx.fillRect(x, y, w, h);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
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

  ctx.fillStyle = '#090b14';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Outer neon border
  ctx.strokeStyle = fgHex;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);

  ctx.fillStyle = bgHex;
  ctx.globalAlpha = 0.22;
  ctx.fillRect(14, 14, canvas.width - 28, canvas.height - 28);
  ctx.globalAlpha = 1;

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = fgHex;
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#ffffff';

  if (vertical) {
    ctx.font = 'bold 42px sans-serif';
    const chars = [...title];
    const step = (canvas.height - 90) / Math.max(1, chars.length);
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, canvas.width / 2, 54 + idx * step);
    });
  } else {
    ctx.font = '900 54px sans-serif';
    ctx.fillText(title, canvas.width / 2, canvas.height * 0.42);
    ctx.font = 'bold 26px sans-serif';
    ctx.fillStyle = fgHex;
    ctx.fillText(subtitle, canvas.width / 2, canvas.height * 0.75);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createVendingTexture(accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 128, 256);

  // Lit drink showcase window
  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(12, 16, 104, 124);

  // Rows of colorful cans
  const colors = ['#ef4444', '#22c55e', '#3b82f6', '#f59e0b', '#ec4899'];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      ctx.fillStyle = colors[(r * 2 + c) % colors.length];
      ctx.fillRect(18 + c * 15, 24 + r * 38, 10, 24);
    }
    ctx.fillStyle = '#334155';
    ctx.fillRect(14, 52 + r * 38, 100, 4);
  }

  // Brand panel + dispenser slot
  ctx.fillStyle = accentHex;
  ctx.fillRect(12, 150, 104, 46);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(18, 210, 92, 28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChevronTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.moveTo(32, 20);
  ctx.lineTo(86, 64);
  ctx.lineTo(32, 108);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMountFuji(): THREE.Mesh {
  const radialSegs = 72;
  const heightSegs = 32;
  const baseRadius = 245;
  const peakHeight = 185;

  const geo = new THREE.ConeGeometry(baseRadius, peakHeight, radialSegs, heightSegs, true);
  geo.translate(0, peakHeight * 0.5, 0);

  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cBase = new THREE.Color(0x282338);
  const cMid = new THREE.Color(0x4a3b52);
  const cSnow = new THREE.Color(0xffe9dc);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);

    const hNorm = THREE.MathUtils.clamp(y / peakHeight, 0, 1);
    const angle = Math.atan2(z, x);

    // Concave volcanic flare near base + gentle ridgelines
    const flare = 1 + (1 - hNorm) * 0.28;
    const ridge = 1 + Math.sin(angle * 7 + hNorm * 3.2) * 0.035 * (1 - hNorm * 0.5);
    x *= flare * ridge;
    z *= flare * ridge;

    // Slight flat crater at summit
    if (hNorm > 0.94) {
      y = peakHeight * 0.95;
    }
    pos.setXYZ(i, x, y, z);

    // Snow line with jagged ridge fingers
    const snowThreshold = 0.62 + Math.sin(angle * 9) * 0.055 + Math.cos(angle * 5) * 0.03;
    if (hNorm > snowThreshold) {
      const snowMix = THREE.MathUtils.smoothstep(hNorm, snowThreshold, snowThreshold + 0.08);
      tmpColor.copy(cMid).lerp(cSnow, snowMix);
    } else {
      tmpColor.copy(cBase).lerp(cMid, THREE.MathUtils.smoothstep(hNorm, 0.0, 0.55));
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.03,
  });

  const fuji = new THREE.Mesh(geo, mat);
  fuji.position.set(-820, -2, 240);
  return fuji;
}

export function buildJapaneseScenery(spline: TrackSpline): ScenerySystem {
  const group = new THREE.Group();
  const rand = createSeededRandom(2026);
  const startLightMaterials: THREE.MeshStandardMaterial[] = [];

  // 1. Ground terrain + Lake Basin (lake sits west of x = -296)
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x1a201b,
    roughness: 0.92,
    metalness: 0.04,
  });
  const eastGround = new THREE.Mesh(new THREE.PlaneGeometry(1800, 2200), groundMat);
  eastGround.rotation.x = -Math.PI / 2;
  eastGround.position.set(604, -0.05, -100);
  eastGround.receiveShadow = true;
  group.add(eastGround);

  // Southern & northern land shoulders framing the lake
  const southShore = new THREE.Mesh(new THREE.PlaneGeometry(1400, 600), groundMat);
  southShore.rotation.x = -Math.PI / 2;
  southShore.position.set(-996, -0.06, 760);
  southShore.receiveShadow = true;
  group.add(southShore);

  const northShore = new THREE.Mesh(new THREE.PlaneGeometry(1400, 600), groundMat);
  northShore.rotation.x = -Math.PI / 2;
  northShore.position.set(-996, -0.06, -800);
  northShore.receiveShadow = true;
  group.add(northShore);

  // Calm twilight lake surface catching golden-hour HDRI & Fuji reflections
  const lakeMat = new THREE.MeshStandardMaterial({
    color: 0x26415e,
    metalness: 0.92,
    roughness: 0.09,
    envMapIntensity: 2.0,
  });
  const lake = new THREE.Mesh(new THREE.PlaneGeometry(1450, 960), lakeMat);
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(-1015, -0.18, -20);
  lake.receiveShadow = true;
  group.add(lake);

  // Mount Fuji & Distant Mountain Ring
  group.add(createMountFuji());

  const ridgeMat = new THREE.MeshStandardMaterial({
    color: 0x2b2338,
    roughness: 0.95,
    metalness: 0.02,
  });
  const ridgeGeo = new THREE.ConeGeometry(230, 82, 16);
  const ridgeCount = 28;
  const ridges = new THREE.InstancedMesh(ridgeGeo, ridgeMat, ridgeCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < ridgeCount; i++) {
    const a = (i / ridgeCount) * Math.PI * 2;
    const dist = 1120 + rand() * 220;
    const sx = Math.cos(a) * dist;
    const sz = Math.sin(a) * dist - 60;
    const hScale = 0.7 + rand() * 0.95;
    dummy.position.set(sx, 22 * hScale, sz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(1.1 + rand() * 0.9, hScale, 0.8 + rand() * 0.6);
    dummy.updateMatrix();
    ridges.setMatrixAt(i, dummy.matrix);
  }
  ridges.instanceMatrix.needsUpdate = true;
  group.add(ridges);

  // 2. Start / Finish Gantry at s = 0
  const startSample = spline.samples[0];
  const startYaw = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  const gantry = new THREE.Group();
  gantry.position.copy(startSample.point);
  gantry.rotation.y = startYaw;

  const trussMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.75, roughness: 0.3 });
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.65, 6.8, 0.65), trussMat);
    leg.position.set(side * 9.2, 3.4, 0);
    leg.castShadow = true;
    gantry.add(leg);
  }
  const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(19.4, 1.3, 0.9), trussMat);
  crossBeam.position.set(0, 6.6, 0);
  crossBeam.castShadow = true;
  gantry.add(crossBeam);

  const bannerTex = createNeonSignTexture('KAZE CIRCUIT', 'GOLDEN HOUR GP // 風', '#e11d48', '#fbbf24');
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    emissiveMap: bannerTex,
    emissive: 0xffffff,
    emissiveIntensity: 1.5,
    roughness: 0.3,
  });
  const bannerFront = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 1.8), bannerMat);
  bannerFront.position.set(0, 6.6, -0.48);
  bannerFront.rotation.y = Math.PI;
  const bannerBack = new THREE.Mesh(new THREE.PlaneGeometry(14.5, 1.8), bannerMat);
  bannerBack.position.set(0, 6.6, 0.48);
  gantry.add(bannerFront, bannerBack);

  // 5 Countdown Light Pods
  for (let i = 0; i < 5; i++) {
    const podMat = new THREE.MeshStandardMaterial({
      color: 0x2a0a12,
      emissive: 0xff1744,
      emissiveIntensity: 0.15,
      roughness: 0.2,
    });
    startLightMaterials.push(podMat);
    const pod = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), podMat);
    pod.position.set((i - 2) * 1.1, 5.5, -0.45);
    gantry.add(pod);
  }
  group.add(gantry);

  // 3. Collect placement transforms by zone
  const buildingTransforms: { pos: THREE.Vector3; yaw: number; w: number; h: number; d: number }[] = [];
  const streetLampTransforms: { pos: THREE.Vector3; yaw: number }[] = [];
  const utilityPoleTransforms: { pos: THREE.Vector3; yaw: number; side: number }[] = [];
  const vendingTransforms: { pos: THREE.Vector3; yaw: number }[] = [];
  const sakuraTransforms: { pos: THREE.Vector3; yaw: number; scale: number }[] = [];
  const stoneLanternTransforms: { pos: THREE.Vector3; yaw: number }[] = [];
  const toriiTransforms: { pos: THREE.Vector3; yaw: number }[] = [];
  const cedarTransforms: { pos: THREE.Vector3; scale: number }[] = [];
  const chevronTransforms: { pos: THREE.Vector3; yaw: number }[] = [];

  const buildingStep = 19;
  const numBuildingSteps = Math.floor(spline.totalLength / buildingStep);
  for (let i = 0; i < numBuildingSteps; i++) {
    const t = i / numBuildingSteps;
    const zone = getZoneAtProgress(t).id;
    const s = spline.getSampleAtProgress(t);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);

    if (zone === 'neon-city') {
      for (const side of [-1, 1]) {
        const w = 10 + rand() * 8;
        const d = 10 + rand() * 8;
        const h = 14 + rand() * 26;
        const lat = side * (16 + d * 0.5 + rand() * 4);
        const pos = s.point.clone().addScaledVector(s.right, lat);
        if (isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + d * 0.55 + 1.5)) {
          buildingTransforms.push({ pos, yaw, w, h, d });
        }
      }
    }
  }

  // Streetlamps in Neon City & Lakeside
  const lampSpacing = 26;
  const numLampSteps = Math.floor(spline.totalLength / lampSpacing);
  for (let i = 0; i < numLampSteps; i++) {
    const t = i / numLampSteps;
    const zone = getZoneAtProgress(t).id;
    if (zone !== 'neon-city' && zone !== 'lakeside-fuji') continue;
    const s = spline.getSampleAtProgress(t);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      // On lakeside, keep outer view slightly open on left/west side every other lamp
      if (zone === 'lakeside-fuji' && side === 1 && i % 2 === 1) continue;
      const pos = s.point.clone().addScaledVector(s.right, side * 9.3);
      if (isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + 0.8)) {
        streetLampTransforms.push({ pos, yaw: side === 1 ? yaw : yaw + Math.PI });
      }
    }
  }

  // Utility poles + Power lines along Neon City
  const poleSpacing = 32;
  const numPoleSteps = Math.floor(spline.totalLength / poleSpacing);
  const poleChains: Record<number, THREE.Vector3[]> = { [-1]: [], [1]: [] };
  for (let i = 0; i < numPoleSteps; i++) {
    const t = i / numPoleSteps;
    if (getZoneAtProgress(t).id !== 'neon-city') continue;
    const s = spline.getSampleAtProgress(t);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const pos = s.point.clone().addScaledVector(s.right, side * 10.4);
      if (isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + 1.4)) {
        utilityPoleTransforms.push({ pos, yaw, side });
        poleChains[side].push(pos.clone());
      }
    }
  }

  // Vending machines in Neon City
  for (let i = 0; i < 16; i++) {
    const t = 0.02 + (i / 16) * 0.24;
    const s = spline.getSampleAtProgress(t);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    const side = i % 2 === 0 ? 1 : -1;
    const pos = s.point.clone().addScaledVector(s.right, side * 10.1);
    if (isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + 1.1)) {
      vendingTransforms.push({ pos, yaw: side === 1 ? yaw - Math.PI / 2 : yaw + Math.PI / 2 });
    }
  }

  // Sakura Trees & Stone Lanterns in Cherry Blossom Avenue
  const sakuraSpacing = 14;
  const numSakuraSteps = Math.floor(spline.totalLength / sakuraSpacing);
  for (let i = 0; i < numSakuraSteps; i++) {
    const t = i / numSakuraSteps;
    const zone = getZoneAtProgress(t).id;
    if (zone !== 'sakura-avenue') continue;
    const s = spline.getSampleAtProgress(t);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    for (const side of [-1, 1]) {
      const treePos = s.point.clone().addScaledVector(s.right, side * (12.2 + rand() * 3.5));
      if (isClearOfTrack(treePos, spline, BARRIER_HALF_WIDTH + 2.8)) {
        sakuraTransforms.push({ pos: treePos, yaw: rand() * Math.PI * 2, scale: 0.85 + rand() * 0.45 });
      }
      if (i % 2 === 0) {
        const lanternPos = s.point.clone().addScaledVector(s.right, side * 9.6);
        if (isClearOfTrack(lanternPos, spline, BARRIER_HALF_WIDTH + 0.9)) {
          stoneLanternTransforms.push({ pos: lanternPos, yaw });
        }
      }
    }
  }

  // Torii Gates, Lanterns & Cedar Forest in Torii Stretch
  const toriiSpacing = 22;
  const numToriiSteps = Math.floor(spline.totalLength / toriiSpacing);
  for (let i = 0; i < numToriiSteps; i++) {
    const t = i / numToriiSteps;
    if (getZoneAtProgress(t).id !== 'torii-stretch') continue;
    const s = spline.getSampleAtProgress(t);
    const yaw = Math.atan2(s.tangent.x, s.tangent.z);
    toriiTransforms.push({ pos: s.point.clone(), yaw });

    for (const side of [-1, 1]) {
      const lanternPos = s.point.clone().addScaledVector(s.right, side * 9.8);
      if (isClearOfTrack(lanternPos, spline, BARRIER_HALF_WIDTH + 0.9)) {
        stoneLanternTransforms.push({ pos: lanternPos, yaw });
      }
      for (let c = 0; c < 2; c++) {
        const cedarPos = s.point.clone().addScaledVector(s.right, side * (14.5 + rand() * 14));
        if (isClearOfTrack(cedarPos, spline, BARRIER_HALF_WIDTH + 3.5)) {
          cedarTransforms.push({ pos: cedarPos, scale: 0.9 + rand() * 0.7 });
        }
      }
    }
  }

  // Road Curve Chevron Signs on high-curvature bends across all zones
  for (let i = 0; i < spline.samples.length; i += 14) {
    const s = spline.samples[i];
    if (Math.abs(s.curvature) > 0.011) {
      const outsideSide = s.curvature > 0 ? 1 : -1;
      const pos = s.point.clone().addScaledVector(s.right, outsideSide * (BARRIER_HALF_WIDTH + 0.95));
      if (isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + 0.4)) {
        const yaw = Math.atan2(s.tangent.x, s.tangent.z);
        chevronTransforms.push({ pos, yaw: outsideSide > 0 ? yaw + Math.PI : yaw });
      }
    }
  }

  // 4. Instantiate Buildings + Original Neon Signs
  if (buildingTransforms.length > 0) {
    const facadeTex = createBuildingFacadeTexture();
    const buildingMat = new THREE.MeshStandardMaterial({
      map: facadeTex,
      emissiveMap: facadeTex,
      emissive: 0xffe4c4,
      emissiveIntensity: 0.48,
      roughness: 0.55,
      metalness: 0.25,
    });
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const bMesh = new THREE.InstancedMesh(bGeo, buildingMat, buildingTransforms.length);
    bMesh.castShadow = true;
    bMesh.receiveShadow = true;

    buildingTransforms.forEach((b, idx) => {
      dummy.position.set(b.pos.x, b.h * 0.5, b.pos.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      bMesh.setMatrixAt(idx, dummy.matrix);
    });
    bMesh.instanceMatrix.needsUpdate = true;
    group.add(bMesh);
  }

  // Original Neon Billboards along Neon City Street
  const neonSpecs = [
    { title: 'KAZE // 風', sub: 'NIGHT EXPRESS', bg: '#ec4899', fg: '#f43f5e', vert: false },
    { title: 'AKARI灯', sub: 'ARCADE', bg: '#06b6d4', fg: '#22d3ee', vert: true },
    { title: 'TSUKI // 月', sub: 'MIDNIGHT RUN', bg: '#8b5cf6', fg: '#c084fc', vert: false },
    { title: 'SHINOBI', sub: '24H', bg: '#f59e0b', fg: '#fbbf24', vert: true },
    { title: 'RAMEN 24', sub: 'HOT BOWL', bg: '#ef4444', fg: '#fb7185', vert: false },
    { title: 'KITSUNE', sub: 'TUNE LAB', bg: '#10b981', fg: '#34d399', vert: true },
  ];

  for (let i = 0; i < 18; i++) {
    const t = 0.025 + (i / 18) * 0.235;
    const s = spline.getSampleAtProgress(t);
    const side = i % 2 === 0 ? 1 : -1;
    const pos = s.point.clone().addScaledVector(s.right, side * 12.2);
    if (!isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + 2.0)) continue;

    const spec = neonSpecs[i % neonSpecs.length];
    const nTex = createNeonSignTexture(spec.title, spec.sub, spec.bg, spec.fg, spec.vert);
    const nMat = new THREE.MeshStandardMaterial({
      map: nTex,
      emissiveMap: nTex,
      emissive: 0xffffff,
      emissiveIntensity: 3.4,
      roughness: 0.2,
      side: THREE.DoubleSide,
    });
    const w = spec.vert ? 2.2 : 6.4;
    const h = spec.vert ? 6.8 : 2.1;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), nMat);
    sign.position.set(pos.x, spec.vert ? 6.4 : 5.2, pos.z);
    // Rotate by +PI so the front face points toward oncoming drivers
    sign.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + Math.PI + (side === 1 ? -0.35 : 0.35);
    group.add(sign);
  }

  // 5. Instanced Streetlamps
  if (streetLampTransforms.length > 0) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff7ed,
      emissive: 0xffb347,
      emissiveIntensity: 3.4,
    });
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 6.2, 8);
    const armGeo = new THREE.BoxGeometry(1.8, 0.12, 0.12);
    const bulbGeo = new THREE.BoxGeometry(0.65, 0.12, 0.28);

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, streetLampTransforms.length);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, streetLampTransforms.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, streetLampTransforms.length);
    poles.castShadow = true;

    streetLampTransforms.forEach((l, idx) => {
      dummy.position.set(l.pos.x, 3.1, l.pos.z);
      dummy.rotation.set(0, l.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      const dirX = Math.cos(l.yaw);
      const dirZ = -Math.sin(l.yaw);
      dummy.position.set(l.pos.x + dirX * 0.8, 6.1, l.pos.z + dirZ * 0.8);
      dummy.updateMatrix();
      arms.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(l.pos.x + dirX * 1.4, 5.98, l.pos.z + dirZ * 1.4);
      dummy.updateMatrix();
      bulbs.setMatrixAt(idx, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    group.add(poles, arms, bulbs);
  }

  // 6. Instanced Utility Poles + Catenary Power Lines
  if (utilityPoleTransforms.length > 0) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.85, metalness: 0.15 });
    const pGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.2, 8);
    const cGeo = new THREE.BoxGeometry(2.1, 0.14, 0.14);

    const poles = new THREE.InstancedMesh(pGeo, woodMat, utilityPoleTransforms.length);
    const crossarms = new THREE.InstancedMesh(cGeo, woodMat, utilityPoleTransforms.length);
    poles.castShadow = true;

    utilityPoleTransforms.forEach((p, idx) => {
      dummy.position.set(p.pos.x, 4.1, p.pos.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(p.pos.x, 7.5, p.pos.z);
      dummy.updateMatrix();
      crossarms.setMatrixAt(idx, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    crossarms.instanceMatrix.needsUpdate = true;
    group.add(poles, crossarms);

    // Sagged catenary power line segments
    const wireVerts: number[] = [];
    for (const side of [-1, 1]) {
      const chain = poleChains[side];
      for (let i = 0; i < chain.length - 1; i++) {
        const a = chain[i];
        const b = chain[i + 1];
        if (a.distanceToSquared(b) > 48 * 48) continue;
        for (const wireH of [7.15, 7.55]) {
          const segs = 6;
          for (let k = 0; k < segs; k++) {
            const u0 = k / segs;
            const u1 = (k + 1) / segs;
            const sag0 = Math.sin(u0 * Math.PI) * 0.75;
            const sag1 = Math.sin(u1 * Math.PI) * 0.75;
            wireVerts.push(
              THREE.MathUtils.lerp(a.x, b.x, u0),
              wireH - sag0,
              THREE.MathUtils.lerp(a.z, b.z, u0),
              THREE.MathUtils.lerp(a.x, b.x, u1),
              wireH - sag1,
              THREE.MathUtils.lerp(a.z, b.z, u1),
            );
          }
        }
      }
    }
    if (wireVerts.length > 0) {
      const wireGeo = new THREE.BufferGeometry();
      wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
      const wireMat = new THREE.LineBasicMaterial({ color: 0x0f172a, transparent: true, opacity: 0.78 });
      group.add(new THREE.LineSegments(wireGeo, wireMat));
    }
  }

  // 7. Instanced Vending Machines
  if (vendingTransforms.length > 0) {
    const vTex = createVendingTexture('#0ea5e9');
    const vMat = new THREE.MeshStandardMaterial({
      map: vTex,
      emissiveMap: vTex,
      emissive: 0xe0f2fe,
      emissiveIntensity: 1.35,
      roughness: 0.3,
    });
    const vGeo = new THREE.BoxGeometry(1.15, 1.95, 0.85);
    const vMesh = new THREE.InstancedMesh(vGeo, vMat, vendingTransforms.length);
    vMesh.castShadow = true;
    vendingTransforms.forEach((v, idx) => {
      dummy.position.set(v.pos.x, 0.975, v.pos.z);
      dummy.rotation.set(0, v.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      vMesh.setMatrixAt(idx, dummy.matrix);
    });
    vMesh.instanceMatrix.needsUpdate = true;
    group.add(vMesh);
  }

  // 8. Instanced Sakura Trees (Trunks + Organic Multi-Cluster Blossom Canopies)
  if (sakuraTransforms.length > 0) {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2824, roughness: 0.9 });
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.44, 4.3, 10);
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, sakuraTransforms.length);
    trunks.castShadow = true;
    trunks.receiveShadow = true;

    const petalCanopyMat = new THREE.MeshStandardMaterial({
      color: 0xf9a8d4,
      emissive: 0xf472b6,
      emissiveIntensity: 0.08,
      roughness: 0.82,
    });
    const clusterGeo = new THREE.IcosahedronGeometry(2.05, 2);
    const cPos = clusterGeo.attributes.position;
    for (let i = 0; i < cPos.count; i++) {
      const vx = cPos.getX(i);
      const vy = cPos.getY(i);
      const vz = cPos.getZ(i);
      const n = 1 + Math.sin(vx * 2.1 + vy * 1.7) * 0.14 + Math.cos(vz * 2.3) * 0.1;
      cPos.setXYZ(i, vx * n, vy * n * 0.78, vz * n);
    }
    clusterGeo.computeVertexNormals();

    const clustersPerTree = 5;
    const canopies = new THREE.InstancedMesh(
      clusterGeo,
      petalCanopyMat,
      sakuraTransforms.length * clustersPerTree,
    );
    canopies.castShadow = true;
    canopies.receiveShadow = true;

    sakuraTransforms.forEach((t, idx) => {
      dummy.position.set(t.pos.x, 2.15 * t.scale, t.pos.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.scale, t.scale, t.scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(idx, dummy.matrix);

      const offsets = [
        [0, 5.2, 0, 1.15],
        [1.5, 4.4, 0.9, 0.88],
        [-1.4, 4.6, -0.8, 0.92],
        [0.8, 4.3, -1.4, 0.82],
        [-1.1, 4.9, 1.2, 0.85],
      ];
      offsets.forEach(([ox, oy, oz, cs], cIdx) => {
        const cos = Math.cos(t.yaw);
        const sin = Math.sin(t.yaw);
        const wx = t.pos.x + (ox * cos - oz * sin) * t.scale;
        const wz = t.pos.z + (ox * sin + oz * cos) * t.scale;
        dummy.position.set(wx, oy * t.scale, wz);
        dummy.scale.setScalar(t.scale * cs);
        dummy.updateMatrix();
        canopies.setMatrixAt(idx * clustersPerTree + cIdx, dummy.matrix);
      });
    });
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    group.add(trunks, canopies);
  }

  // 9. Instanced Stone Lanterns (Toro)
  if (stoneLanternTransforms.length > 0) {
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 });
    const glowMat = new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: 0xff9f1c,
      emissiveIntensity: 3.0,
    });
    const baseGeo = new THREE.CylinderGeometry(0.22, 0.34, 1.35, 6);
    const roofGeo = new THREE.ConeGeometry(0.62, 0.42, 6);
    const boxGeo = new THREE.BoxGeometry(0.32, 0.34, 0.32);

    const bases = new THREE.InstancedMesh(baseGeo, stoneMat, stoneLanternTransforms.length);
    const roofs = new THREE.InstancedMesh(roofGeo, stoneMat, stoneLanternTransforms.length);
    const boxes = new THREE.InstancedMesh(boxGeo, glowMat, stoneLanternTransforms.length);
    bases.castShadow = true;

    stoneLanternTransforms.forEach((l, idx) => {
      dummy.rotation.set(0, l.yaw, 0);
      dummy.scale.set(1, 1, 1);

      dummy.position.set(l.pos.x, 0.675, l.pos.z);
      dummy.updateMatrix();
      bases.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(l.pos.x, 1.5, l.pos.z);
      dummy.updateMatrix();
      boxes.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(l.pos.x, 1.86, l.pos.z);
      dummy.updateMatrix();
      roofs.setMatrixAt(idx, dummy.matrix);
    });
    bases.instanceMatrix.needsUpdate = true;
    boxes.instanceMatrix.needsUpdate = true;
    roofs.instanceMatrix.needsUpdate = true;
    group.add(bases, boxes, roofs);
  }

  // 10. Instanced Vermilion Torii Gates + Cedar Trees
  if (toriiTransforms.length > 0) {
    const vermilionMat = new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.42,
      metalness: 0.08,
    });
    const blackBaseMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.7 });

    const pillarGeo = new THREE.CylinderGeometry(0.34, 0.4, 7.2, 12);
    const plinthGeo = new THREE.CylinderGeometry(0.46, 0.52, 0.85, 12);
    const kasagiGeo = new THREE.BoxGeometry(21.4, 0.55, 0.85);
    const capGeo = new THREE.BoxGeometry(22.0, 0.24, 0.95);
    const nukiGeo = new THREE.BoxGeometry(19.2, 0.36, 0.42);
    const gakuzukaGeo = new THREE.BoxGeometry(0.75, 1.15, 0.35);

    const pillars = new THREE.InstancedMesh(pillarGeo, vermilionMat, toriiTransforms.length * 2);
    const plinths = new THREE.InstancedMesh(plinthGeo, blackBaseMat, toriiTransforms.length * 2);
    const kasagis = new THREE.InstancedMesh(kasagiGeo, vermilionMat, toriiTransforms.length);
    const caps = new THREE.InstancedMesh(capGeo, blackBaseMat, toriiTransforms.length);
    const nukis = new THREE.InstancedMesh(nukiGeo, vermilionMat, toriiTransforms.length);
    const gakuzukas = new THREE.InstancedMesh(gakuzukaGeo, blackBaseMat, toriiTransforms.length);
    pillars.castShadow = true;
    pillars.receiveShadow = true;
    kasagis.castShadow = true;
    caps.castShadow = true;
    nukis.castShadow = true;

    toriiTransforms.forEach((tg, idx) => {
      const cos = Math.cos(tg.yaw);
      const sin = Math.sin(tg.yaw);
      const rightX = -cos;
      const rightZ = sin;

      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const side = sIdx === 0 ? -1 : 1;
        const px = tg.pos.x + rightX * side * 9.0;
        const pz = tg.pos.z + rightZ * side * 9.0;

        dummy.position.set(px, 3.6, pz);
        dummy.rotation.set(0, tg.yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pillars.setMatrixAt(idx * 2 + sIdx, dummy.matrix);

        dummy.position.set(px, 0.425, pz);
        dummy.updateMatrix();
        plinths.setMatrixAt(idx * 2 + sIdx, dummy.matrix);
      }

      dummy.position.set(tg.pos.x, 7.1, tg.pos.z);
      dummy.rotation.set(0, tg.yaw, 0);
      dummy.updateMatrix();
      kasagis.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tg.pos.x, 7.45, tg.pos.z);
      dummy.updateMatrix();
      caps.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tg.pos.x, 5.7, tg.pos.z);
      dummy.updateMatrix();
      nukis.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(tg.pos.x, 6.4, tg.pos.z);
      dummy.updateMatrix();
      gakuzukas.setMatrixAt(idx, dummy.matrix);
    });

    pillars.instanceMatrix.needsUpdate = true;
    plinths.instanceMatrix.needsUpdate = true;
    kasagis.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    nukis.instanceMatrix.needsUpdate = true;
    gakuzukas.instanceMatrix.needsUpdate = true;
    group.add(pillars, plinths, kasagis, caps, nukis, gakuzukas);
  }

  if (cedarTransforms.length > 0) {
    const cedarMat = new THREE.MeshStandardMaterial({ color: 0x183024, roughness: 0.9 });
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2f201b, roughness: 0.92 });
    const trunkGeo = new THREE.CylinderGeometry(0.24, 0.4, 3.8, 8);
    const tierGeo = new THREE.ConeGeometry(2.5, 5.0, 12);

    const cTrunks = new THREE.InstancedMesh(trunkGeo, trunkMat, cedarTransforms.length);
    const cTiers = new THREE.InstancedMesh(tierGeo, cedarMat, cedarTransforms.length * 3);
    cTrunks.castShadow = true;
    cTiers.castShadow = true;
    cTiers.receiveShadow = true;

    cedarTransforms.forEach((c, idx) => {
      dummy.position.set(c.pos.x, 1.9 * c.scale, c.pos.z);
      dummy.rotation.set(0, rand() * Math.PI, 0);
      dummy.scale.setScalar(c.scale);
      dummy.updateMatrix();
      cTrunks.setMatrixAt(idx, dummy.matrix);

      const tierSpecs = [
        [4.5, 1.1],
        [6.8, 0.85],
        [8.9, 0.62],
      ];
      tierSpecs.forEach(([ty, ts], tIdx) => {
        dummy.position.set(c.pos.x, ty * c.scale, c.pos.z);
        dummy.scale.set(c.scale * ts, c.scale * 0.9, c.scale * ts);
        dummy.updateMatrix();
        cTiers.setMatrixAt(idx * 3 + tIdx, dummy.matrix);
      });
    });
    cTrunks.instanceMatrix.needsUpdate = true;
    cTiers.instanceMatrix.needsUpdate = true;
    group.add(cTrunks, cTiers);
  }

  // 11. Curve Chevron Road Signs
  if (chevronTransforms.length > 0) {
    const cTex = createChevronTexture();
    const cMat = new THREE.MeshStandardMaterial({
      map: cTex,
      emissiveMap: cTex,
      emissive: 0xfacc15,
      emissiveIntensity: 0.45,
      roughness: 0.4,
      side: THREE.DoubleSide,
    });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.6, roughness: 0.4 });
    const boardGeo = new THREE.PlaneGeometry(1.4, 1.4);
    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6);

    const boards = new THREE.InstancedMesh(boardGeo, cMat, chevronTransforms.length);
    const posts = new THREE.InstancedMesh(postGeo, postMat, chevronTransforms.length);
    posts.castShadow = true;

    chevronTransforms.forEach((ch, idx) => {
      dummy.position.set(ch.pos.x, 1.75, ch.pos.z);
      dummy.rotation.set(0, ch.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      boards.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(ch.pos.x, 1.1, ch.pos.z);
      dummy.updateMatrix();
      posts.setMatrixAt(idx, dummy.matrix);
    });
    boards.instanceMatrix.needsUpdate = true;
    posts.instanceMatrix.needsUpdate = true;
    group.add(boards, posts);
  }

  // 12. Falling Cherry Blossom Petals (follow player volume)
  const maxPetals = 1000;
  let activePetals = 700;
  const petalGeo = new THREE.PlaneGeometry(0.16, 0.11);
  const petalMat = new THREE.MeshBasicMaterial({
    color: 0xfbcfe8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
  });
  const petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, maxPetals);
  petalMesh.frustumCulled = false;

  const petalOffsets = new Float32Array(maxPetals * 3);
  const petalSpeeds = new Float32Array(maxPetals * 3);
  for (let i = 0; i < maxPetals; i++) {
    petalOffsets[i * 3] = (rand() - 0.5) * 90;
    petalOffsets[i * 3 + 1] = rand() * 16;
    petalOffsets[i * 3 + 2] = (rand() - 0.5) * 90;
    petalSpeeds[i * 3] = 1.4 + rand() * 1.6; // wind X
    petalSpeeds[i * 3 + 1] = 1.3 + rand() * 1.5; // fall Y
    petalSpeeds[i * 3 + 2] = (rand() - 0.5) * 1.2; // wind Z
  }
  group.add(petalMesh);

  let elapsed = 0;

  return {
    group,
    startLightMaterials,
    setPetalCount(count: number) {
      activePetals = Math.min(maxPetals, Math.max(0, count));
      petalMesh.count = activePetals;
    },
    update(dt: number, playerPos: THREE.Vector3, lapProgress: number) {
      elapsed += dt;
      // Show petals prominently in Sakura Avenue (0.28..0.54) and fading through Torii Pass (0.54..0.74)
      let zoneWeight = 0;
      if (lapProgress >= 0.25 && lapProgress <= 0.56) {
        zoneWeight = 1.0;
      } else if (lapProgress > 0.56 && lapProgress <= 0.75) {
        zoneWeight = THREE.MathUtils.lerp(0.85, 0.0, (lapProgress - 0.56) / 0.19);
      } else if (lapProgress > 0.20 && lapProgress < 0.25) {
        zoneWeight = (lapProgress - 0.20) / 0.05;
      }
      const effectiveCount = Math.round(activePetals * zoneWeight);
      petalMesh.count = effectiveCount;
      if (effectiveCount === 0) return;

      for (let i = 0; i < effectiveCount; i++) {
        const idx = i * 3;
        petalOffsets[idx] += petalSpeeds[idx] * dt;
        petalOffsets[idx + 1] -= petalSpeeds[idx + 1] * dt;
        petalOffsets[idx + 2] += petalSpeeds[idx + 2] * dt;

        if (petalOffsets[idx + 1] < 0.1) {
          petalOffsets[idx + 1] = 15 + (i % 5);
        }
        // Wrap around player car smoothly
        if (petalOffsets[idx] > 45) petalOffsets[idx] -= 90;
        if (petalOffsets[idx] < -45) petalOffsets[idx] += 90;
        if (petalOffsets[idx + 2] > 45) petalOffsets[idx + 2] -= 90;
        if (petalOffsets[idx + 2] < -45) petalOffsets[idx + 2] += 90;

        dummy.position.set(
          playerPos.x + petalOffsets[idx],
          petalOffsets[idx + 1],
          playerPos.z + petalOffsets[idx + 2],
        );
        dummy.rotation.set(elapsed * 2.2 + i, elapsed * 1.5 + i * 0.7, elapsed * 1.8);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        petalMesh.setMatrixAt(i, dummy.matrix);
      }
      petalMesh.instanceMatrix.needsUpdate = true;
    },
  };
}
