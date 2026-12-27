import * as THREE from 'three';
import { TrackSample, ZoneId } from '../types';

export const ROAD_WIDTH = 14;
export const SHOULDER_WIDTH = 1.6;
export const BARRIER_HALF_WIDTH = ROAD_WIDTH * 0.5 + 0.85;

export interface ZoneSpan {
  id: ZoneId;
  label: string;
  startT: number;
  endT: number;
}

export const TRACK_ZONES: ZoneSpan[] = [
  { id: 'neon-city', label: 'SHIBUYA NEON EXPRESS', startT: 0.0, endT: 0.28 },
  { id: 'sakura-avenue', label: 'SAKURA BLOSSOM AVENUE', startT: 0.28, endT: 0.54 },
  { id: 'torii-stretch', label: 'VERMILION TORII PASS', startT: 0.54, endT: 0.74 },
  { id: 'lakeside-fuji', label: 'FUJI LAKESIDE HIGHWAY', startT: 0.74, endT: 1.0 },
];

export function getZoneAtProgress(t: number): ZoneSpan {
  const wrapped = ((t % 1) + 1) % 1;
  // Starting grid right behind the Start/Finish gantry belongs to Shibuya Neon Express
  if (wrapped >= 0.98) {
    return TRACK_ZONES[0];
  }
  for (const z of TRACK_ZONES) {
    if (wrapped >= z.startT && wrapped < z.endT) {
      return z;
    }
  }
  return TRACK_ZONES[0];
}

/**
 * Closed-loop flat XZ track spline with pre-sampled arc-length lookup.
 */
export class TrackSpline {
  readonly curve: THREE.CatmullRomCurve3;
  readonly samples: TrackSample[];
  readonly totalLength: number;

  constructor(controlPoints: THREE.Vector3[], sampleCount = 1600) {
    this.curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.45);
    this.totalLength = this.curve.getLength();
    this.samples = [];

    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < sampleCount; i++) {
      const t = i / sampleCount;
      const point = this.curve.getPointAt(t);
      point.y = 0;
      const tangent = this.curve.getTangentAt(t);
      tangent.y = 0;
      tangent.normalize();
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();

      this.samples.push({
        distance: t * this.totalLength,
        t,
        point,
        tangent,
        right,
        curvature: 0,
      });
    }

    // Compute signed curvature using neighbor tangents
    const stepDist = this.totalLength / sampleCount;
    for (let i = 0; i < sampleCount; i++) {
      const prev = this.samples[(i - 1 + sampleCount) % sampleCount];
      const next = this.samples[(i + 1) % sampleCount];
      const dTanX = next.tangent.x - prev.tangent.x;
      const dTanZ = next.tangent.z - prev.tangent.z;
      const crossY = this.samples[i].tangent.z * dTanX - this.samples[i].tangent.x * dTanZ;
      this.samples[i].curvature = crossY / (2 * stepDist);
    }
  }

  getSampleAtProgress(t: number): TrackSample {
    const wrapped = ((t % 1) + 1) % 1;
    const idx = Math.floor(wrapped * this.samples.length) % this.samples.length;
    return this.samples[idx];
  }

  /**
   * Finds nearest track sample to a world XZ position.
   * Uses a local search window around hintIndex first, falling back to full scan.
   */
  findNearest(pos: THREE.Vector3, hintIndex = -1): {
    index: number;
    sample: TrackSample;
    lateralOffset: number;
    distanceSq: number;
  } {
    const n = this.samples.length;
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex >= 0 && hintIndex < n) {
      const windowRadius = 55;
      for (let offset = -windowRadius; offset <= windowRadius; offset++) {
        const idx = (hintIndex + offset + n) % n;
        const p = this.samples[idx].point;
        const dx = pos.x - p.x;
        const dz = pos.z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
      if (bestDistSq < 60 * 60) {
        const sample = this.samples[bestIdx];
        const dx = pos.x - sample.point.x;
        const dz = pos.z - sample.point.z;
        const lateralOffset = dx * sample.right.x + dz * sample.right.z;
        return { index: bestIdx, sample, lateralOffset, distanceSq: bestDistSq };
      }
    }

    for (let i = 0; i < n; i++) {
      const p = this.samples[i].point;
      const dx = pos.x - p.x;
      const dz = pos.z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }

    const sample = this.samples[bestIdx];
    const dx = pos.x - sample.point.x;
    const dz = pos.z - sample.point.z;
    const lateralOffset = dx * sample.right.x + dz * sample.right.z;
    return { index: bestIdx, sample, lateralOffset, distanceSq: bestDistSq };
  }
}

/**
 * Full ~2,520m closed-loop Japanese circuit (~65-80s per lap).
 * Flows through Neon City -> Sakura Avenue -> Torii Stretch -> Lakeside & Mount Fuji.
 */
export function createCircuitSpline(): TrackSpline {
  const rawPts: [number, number][] = [
    // Zone 1: Neon City Street (main straight + fast right sweeper + chicane)
    [0, -210],
    [0, -35],
    [0, 145],
    [35, 275],
    [145, 330],
    [260, 285],
    [275, 165],
    [215, 70],

    // Zone 2: Cherry Blossom Avenue (flowing S-curves through sakura grove)
    [295, -40],
    [365, -165],
    [300, -285],
    [175, -310],

    // Zone 3: Torii Gate Stretch (shrine forest sweep & dramatic straight)
    [85, -395],
    [-65, -435],
    [-215, -390],

    // Zone 4: Lakeside Road with Mount Fuji looming west/northwest across the water
    [-315, -280],
    [-310, -135],
    [-225, -55],
    [-145, -135],
    [-100, -250],
    [-30, -285],
  ];

  const scale = 0.88;
  const pts = rawPts.map(([x, z]) => new THREE.Vector3(x * scale, 0, z * scale));
  return new TrackSpline(pts, 1600);
}
