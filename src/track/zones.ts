import * as THREE from 'three';
import { BARRIER_HALF_WIDTH, TrackSpline, getZoneAtProgress } from './spline';
import { buildShibuyaCity } from './shibuyaCity';
import { buildMountFuji, buildSakuraTrees, buildTerrainAndWater } from './natureLandmarks';

export interface ScenerySystem {
  group: THREE.Group;
  startLightMaterials: THREE.MeshStandardMaterial[];
  lampLightPositions: THREE.Vector3[];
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

function createLampPoolTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  grad.addColorStop(0, 'rgba(255, 198, 115, 0.58)');
  grad.addColorStop(0.35, 'rgba(255, 162, 72, 0.28)');
  grad.addColorStop(0.7, 'rgba(255, 130, 50, 0.08)');
  grad.addColorStop(1, 'rgba(255, 120, 40, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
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

export function buildJapaneseScenery(spline: TrackSpline): ScenerySystem {
  const group = new THREE.Group();
  const rand = createSeededRandom(2026);
  const startLightMaterials: THREE.MeshStandardMaterial[] = [];

  // 1. Textured Grass Terrain, Gravel Shoulders, Stone Paths & Lakeside Water
  const terrainWater = buildTerrainAndWater(spline);
  group.add(terrainWater.group);

  // Monumental Snow-Capped Mount Fuji & Distant Mountain Ring
  group.add(buildMountFuji());

  const ridgeMat = new THREE.MeshStandardMaterial({
    color: 0x2b2338,
    roughness: 0.95,
    metalness: 0.02,
  });
  const ridgeGeo = new THREE.ConeGeometry(210, 68, 16);
  const ridgeCount = 26;
  const ridges = new THREE.InstancedMesh(ridgeGeo, ridgeMat, ridgeCount);
  const dummy = new THREE.Object3D();
  let ridgePlaced = 0;
  for (let i = 0; i < ridgeCount; i++) {
    const a = (i / ridgeCount) * Math.PI * 2;
    const dist = 1180 + rand() * 220;
    const sx = Math.cos(a) * dist;
    const sz = Math.sin(a) * dist - 60;
    // Keep sightline in front of Mount Fuji clear
    if (sx < -420 && Math.abs(sz - 95) < 460) continue;
    const hScale = 0.65 + rand() * 0.75;
    dummy.position.set(sx, 18 * hScale, sz);
    dummy.rotation.set(0, rand() * Math.PI, 0);
    dummy.scale.set(1.1 + rand() * 0.8, hScale, 0.8 + rand() * 0.6);
    dummy.updateMatrix();
    ridges.setMatrixAt(ridgePlaced++, dummy.matrix);
  }
  ridges.count = ridgePlaced;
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
  group.add(buildShibuyaCity(spline));

  const streetLampTransforms: { pos: THREE.Vector3; yaw: number }[] = [];
  const utilityPoleTransforms: { pos: THREE.Vector3; yaw: number; side: number }[] = [];
  const vendingTransforms: { pos: THREE.Vector3; yaw: number }[] = [];
  const sakuraTransforms: { pos: THREE.Vector3; yaw: number; scale: number }[] = [];
  const stoneLanternTransforms: { pos: THREE.Vector3; yaw: number }[] = [];
  const toriiTransforms: { pos: THREE.Vector3; yaw: number }[] = [];
  const cedarTransforms: { pos: THREE.Vector3; scale: number }[] = [];
  const chevronTransforms: { pos: THREE.Vector3; yaw: number }[] = [];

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
      // Keep trunks & low branches comfortably clear of the road and chase camera
      const treePos = s.point.clone().addScaledVector(s.right, side * (14.6 + rand() * 5.0));
      if (isClearOfTrack(treePos, spline, BARRIER_HALF_WIDTH + 5.2)) {
        sakuraTransforms.push({ pos: treePos, yaw: rand() * Math.PI * 2, scale: 0.74 + rand() * 0.66 });
      }
      if (i % 2 === 0) {
        const lanternPos = s.point.clone().addScaledVector(s.right, side * 9.8);
        if (isClearOfTrack(lanternPos, spline, BARRIER_HALF_WIDTH + 1.0)) {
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

  // 5. Instanced Streetlamps + Warm Road Light Pools
  const lampLightPositions: THREE.Vector3[] = [];
  if (streetLampTransforms.length > 0) {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.8, roughness: 0.3 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff7ed,
      emissive: 0xffb347,
      emissiveIntensity: 4.2,
    });
    const poleGeo = new THREE.CylinderGeometry(0.09, 0.13, 6.2, 8);
    const armGeo = new THREE.BoxGeometry(1.8, 0.12, 0.12);
    const bulbGeo = new THREE.BoxGeometry(0.65, 0.12, 0.28);

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, streetLampTransforms.length);
    const arms = new THREE.InstancedMesh(armGeo, poleMat, streetLampTransforms.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, streetLampTransforms.length);
    poles.castShadow = true;
    poles.receiveShadow = true;
    arms.castShadow = true;

    const poolGeo = new THREE.PlaneGeometry(11.5, 11.5);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMat = new THREE.MeshBasicMaterial({
      map: createLampPoolTexture(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const pools = new THREE.InstancedMesh(poolGeo, poolMat, streetLampTransforms.length);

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

      const bx = l.pos.x + dirX * 1.4;
      const bz = l.pos.z + dirZ * 1.4;
      dummy.position.set(bx, 5.98, bz);
      dummy.updateMatrix();
      bulbs.setMatrixAt(idx, dummy.matrix);

      // Record bulb overhead world pos for pooled dynamic point lights
      lampLightPositions.push(new THREE.Vector3(bx, 5.6, bz));

      // Warm pool of light on the road surface directly below lamp head
      dummy.position.set(bx, 0.015, bz);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      pools.setMatrixAt(idx, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    arms.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    pools.instanceMatrix.needsUpdate = true;
    group.add(poles, arms, bulbs, pools);
  }

  // 6. Instanced Utility Poles + Catenary Power Lines
  if (utilityPoleTransforms.length > 0) {
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.85, metalness: 0.15 });
    const pGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.2, 8);
    const cGeo = new THREE.BoxGeometry(2.1, 0.14, 0.14);

    const poles = new THREE.InstancedMesh(pGeo, woodMat, utilityPoleTransforms.length);
    const crossarms = new THREE.InstancedMesh(cGeo, woodMat, utilityPoleTransforms.length);
    poles.castShadow = true;
    poles.receiveShadow = true;
    crossarms.castShadow = true;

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
    vMesh.receiveShadow = true;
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

  // 8. Instanced Organic Branching Sakura Trees (no faceted blobs, clear of camera)
  group.add(buildSakuraTrees(sakuraTransforms));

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
    bases.receiveShadow = true;
    roofs.castShadow = true;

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
    boards.castShadow = true;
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
    lampLightPositions,
    setPetalCount(count: number) {
      activePetals = Math.min(maxPetals, Math.max(0, count));
      petalMesh.count = activePetals;
    },
    update(dt: number, playerPos: THREE.Vector3, lapProgress: number) {
      elapsed += dt;
      terrainWater.updateWater(dt);
      // Petals fall ONLY while driving through the cherry blossom trees area (0.28..0.54)
      let zoneWeight = 0;
      if (lapProgress >= 0.285 && lapProgress <= 0.535) {
        zoneWeight = 1.0;
      } else if (lapProgress > 0.275 && lapProgress < 0.285) {
        zoneWeight = (lapProgress - 0.275) / 0.01;
      } else if (lapProgress > 0.535 && lapProgress <= 0.545) {
        zoneWeight = 1.0 - (lapProgress - 0.535) / 0.01;
      }
      const effectiveCount = Math.round(activePetals * zoneWeight);
      petalMesh.visible = effectiveCount > 0;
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
