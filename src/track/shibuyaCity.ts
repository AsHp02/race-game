import * as THREE from 'three';
import { BARRIER_HALF_WIDTH, ROAD_WIDTH, TrackSpline } from './spline';

function isClearOfTrack(pos: THREE.Vector3, spline: TrackSpline, minClearance: number): boolean {
  const nearest = spline.findNearest(pos);
  return nearest.distanceSq >= minClearance * minClearance;
}

function createCrosswalkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 128);
  const bars = 8;
  const step = 512 / bars;
  ctx.fillStyle = 'rgba(226, 232, 240, 0.94)';
  for (let i = 0; i < bars; i++) {
    ctx.fillRect(i * step + 10, 6, step - 22, 116);
  }
  // Light tire wear so crosswalks stay crisp in shadow while blending with tarmac
  for (let x = 0; x < 512; x += 6) {
    for (let y = 0; y < 128; y += 6) {
      if ((x * 37 + y * 17) % 13 === 0) {
        ctx.fillStyle = 'rgba(30, 35, 45, 0.08)';
        ctx.fillRect(x, y, 3, 4);
      }
    }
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
 * Builds Shibuya district crosswalks and high-level skyline neon signs.
 * (AAA sidewalks, kerbs, and all buildings/shops are built in shibuyaBlock.ts.)
 */
export function buildShibuyaCity(spline: TrackSpline): THREE.Group {
  const group = new THREE.Group();

  // Crosswalks across Shibuya straight & bends (footpaths, kerbs, and AAA buildings are built in shibuyaBlock.ts)
  const crossTex = createCrosswalkTexture();
  const crossMat = new THREE.MeshStandardMaterial({
    map: crossTex,
    transparent: true,
    roughness: 0.82,
    metalness: 0.02,
    envMapIntensity: 0.25,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  for (const tCross of [0.015, 0.075, 0.14, 0.215, 0.265]) {
    const s = spline.getSampleAtProgress(tCross);
    const cw = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_WIDTH - 1.8, 3.4), crossMat);
    cw.rotation.order = 'YXZ';
    cw.rotation.y = Math.atan2(s.tangent.x, s.tangent.z);
    cw.rotation.x = -Math.PI / 2;
    cw.position.set(s.point.x, 0.013, s.point.z);
    cw.receiveShadow = true;
    group.add(cw);
  }

  // High-facade & skyline Japanese Neon Signs (past the first showcase block t > 0.115 so ground shopfronts stay crisp)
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

  for (let i = 0; i < 24; i++) {
    const t = 0.118 + (i / 24) * 0.156;
    const s = spline.getSampleAtProgress(t);
    const side = i % 2 === 0 ? 1 : -1;
    const latDist = BARRIER_HALF_WIDTH + 5.8;
    const pos = s.point.clone().addScaledVector(s.right, side * latDist);
    if (!isClearOfTrack(pos, spline, BARRIER_HALF_WIDTH + 3.0)) continue;

    const entry = neonMats[i % neonMats.length];
    const w = entry.vert ? 2.0 : 5.8;
    const h = entry.vert ? 6.4 : 1.9;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), entry.mat);
    const yPos = 10.5 + (i % 4) * 3.2;
    sign.position.set(pos.x, yPos, pos.z);
    sign.rotation.y = Math.atan2(s.tangent.x, s.tangent.z) + Math.PI + (side === 1 ? -0.32 : 0.32);
    group.add(sign);
  }

  return group;
}
