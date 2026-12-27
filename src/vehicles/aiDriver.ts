import * as THREE from 'three';
import { TrackSpline } from '../track/spline';
import { CarInput, CarState } from '../types';

export interface AIConfig {
  id: string;
  name: string;
  bodyColor: number;
  accentColor: number;
  dotColor: string;
  laneOffset: number;
  baseSkill: number;
}

export const AI_OPPONENTS: AIConfig[] = [
  {
    id: 'ai-1',
    name: 'YUKI // KAZE-02',
    bodyColor: 0x06b6d4,
    accentColor: 0xf8fafc,
    dotColor: '#22d3ee',
    laneOffset: -2.6,
    baseSkill: 0.99,
  },
  {
    id: 'ai-2',
    name: 'REN // AKARI-07',
    bodyColor: 0xf1f5f9,
    accentColor: 0xe11d48,
    dotColor: '#f8fafc',
    laneOffset: 2.6,
    baseSkill: 0.95,
  },
  {
    id: 'ai-3',
    name: 'SORA // TSUKI-11',
    bodyColor: 0x8b5cf6,
    accentColor: 0xfbbf24,
    dotColor: '#c084fc',
    laneOffset: -0.4,
    baseSkill: 0.91,
  },
];

export function computeAIInput(
  aiState: CarState,
  config: AIConfig,
  allCars: CarState[],
  spline: TrackSpline,
  playerTotalProgress: number,
  aiTotalProgress: number,
): CarInput {
  const speed = Math.abs(aiState.speed);
  const lookaheadMeters = THREE.MathUtils.clamp(14 + speed * 0.42, 14, 34);
  const lookaheadT = aiState.lapProgress + lookaheadMeters / spline.totalLength;
  const targetSample = spline.getSampleAtProgress(lookaheadT);

  // Subtle overtaking avoidance if another car is close ahead
  let avoidOffset = 0;
  const fwdX = Math.sin(aiState.heading);
  const fwdZ = Math.cos(aiState.heading);
  for (const other of allCars) {
    if (other === aiState) continue;
    const dx = other.position.x - aiState.position.x;
    const dz = other.position.z - aiState.position.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 16 * 16 || distSq < 0.01) continue;
    const ahead = dx * fwdX + dz * fwdZ;
    if (ahead > 0 && ahead < 15) {
      const rightX = -Math.cos(aiState.heading);
      const rightZ = Math.sin(aiState.heading);
      const lateral = dx * rightX + dz * rightZ;
      if (Math.abs(lateral) < 3.4) {
        avoidOffset += (lateral >= 0 ? -3.0 : 3.0);
      }
    }
  }

  const desiredOffset = THREE.MathUtils.clamp(config.laneOffset + avoidOffset, -4.5, 4.5);
  const targetX = targetSample.point.x + targetSample.right.x * desiredOffset;
  const targetZ = targetSample.point.z + targetSample.right.z * desiredOffset;

  const toTargetX = targetX - aiState.position.x;
  const toTargetZ = targetZ - aiState.position.z;
  const desiredHeading = Math.atan2(toTargetX, toTargetZ);

  let angleDiff = desiredHeading - aiState.heading;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

  const steer = THREE.MathUtils.clamp(angleDiff * 2.1, -1, 1);

  // Inspect upcoming curvature to modulate speed smoothly into corners
  let maxCurve = 0;
  for (const probeMeters of [18, 34, 52]) {
    const s = spline.getSampleAtProgress(aiState.lapProgress + probeMeters / spline.totalLength);
    maxCurve = Math.max(maxCurve, Math.abs(s.curvature));
  }

  // Gentle competitive rubber-band within fair bounds so races stay lively
  const gap = playerTotalProgress - aiTotalProgress;
  const paceBoost = THREE.MathUtils.clamp(gap * 0.45, -0.06, 0.09);
  const skill = config.baseSkill + paceBoost;

  const cornerSpeedLimit =
    maxCurve > 0.022
      ? 25
      : maxCurve > 0.015
        ? 34
        : maxCurve > 0.009
          ? 44
          : 56;
  const targetSpeed = cornerSpeedLimit * skill;

  let throttle = 0;
  let brake = 0;
  if (aiState.speed < targetSpeed - 1.5) {
    throttle = THREE.MathUtils.clamp(0.7 + (targetSpeed - aiState.speed) * 0.05, 0.45, 1.0);
  } else if (aiState.speed > targetSpeed + 4.5) {
    brake = THREE.MathUtils.clamp((aiState.speed - targetSpeed) * 0.09, 0.15, 0.85);
  } else {
    throttle = 0.32;
  }

  return {
    throttle,
    brake,
    steer,
    drift: false,
  };
}

/**
 * Resolves dual-sphere car-to-car collisions in XZ without flipping.
 * Returns the strongest impact speed involving car index 0 (player).
 */
export function resolveCarCollisions(cars: CarState[]): number {
  const sphereOffset = 1.1;
  const radius = 1.02;
  const minDist = radius * 2;
  const minDistSq = minDist * minDist;

  let playerImpact = 0;

  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    const afx = Math.sin(a.heading) * sphereOffset;
    const afz = Math.cos(a.heading) * sphereOffset;

    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      const bfx = Math.sin(b.heading) * sphereOffset;
      const bfz = Math.cos(b.heading) * sphereOffset;

      let bestOverlap = 0;
      let bestNx = 0;
      let bestNz = 0;

      for (const sa of [-1, 1]) {
        const ax = a.position.x + afx * sa;
        const az = a.position.z + afz * sa;
        for (const sb of [-1, 1]) {
          const bx = b.position.x + bfx * sb;
          const bz = b.position.z + bfz * sb;
          const dx = ax - bx;
          const dz = az - bz;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDistSq && dSq > 1e-6) {
            const dist = Math.sqrt(dSq);
            const overlap = minDist - dist;
            if (overlap > bestOverlap) {
              bestOverlap = overlap;
              bestNx = dx / dist;
              bestNz = dz / dist;
            }
          }
        }
      }

      if (bestOverlap > 0) {
        // Separate both cars cleanly
        const push = bestOverlap * 0.52;
        a.position.x += bestNx * push;
        a.position.z += bestNz * push;
        b.position.x -= bestNx * push;
        b.position.z -= bestNz * push;

        // Relative velocity along normal
        const rvx = a.velocity.x - b.velocity.x;
        const rvz = a.velocity.z - b.velocity.z;
        const relNormal = rvx * bestNx + rvz * bestNz;

        if (relNormal < 0) {
          const impulse = -relNormal * 0.72;
          a.velocity.x += bestNx * impulse;
          a.velocity.z += bestNz * impulse;
          b.velocity.x -= bestNx * impulse;
          b.velocity.z -= bestNz * impulse;

          // Scrub forward speed slightly on contact
          a.velocity.multiplyScalar(0.88);
          b.velocity.multiplyScalar(0.88);
          a.speed *= 0.88;
          b.speed *= 0.88;

          if (i === 0 || j === 0) {
            playerImpact = Math.max(playerImpact, -relNormal);
          }
        }
      }
    }
  }

  return playerImpact;
}
