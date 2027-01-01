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
    laneOffset: -2.8,
    baseSkill: 0.99,
  },
  {
    id: 'ai-2',
    name: 'REN // AKARI-07',
    bodyColor: 0xf1f5f9,
    accentColor: 0xe11d48,
    dotColor: '#f8fafc',
    laneOffset: 2.8,
    baseSkill: 0.95,
  },
  {
    id: 'ai-3',
    name: 'SORA // TSUKI-11',
    bodyColor: 0x8b5cf6,
    accentColor: 0xfbbf24,
    dotColor: '#c084fc',
    laneOffset: -0.2,
    baseSkill: 0.92,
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
  const lookaheadMeters = THREE.MathUtils.clamp(15 + speed * 0.42, 15, 34);
  const lookaheadT = aiState.lapProgress + lookaheadMeters / spline.totalLength;
  const targetSample = spline.getSampleAtProgress(lookaheadT);

  // Side-by-side & ahead car separation so AI cars never lock or rub endlessly
  let avoidOffset = 0;
  const fwdX = Math.sin(aiState.heading);
  const fwdZ = Math.cos(aiState.heading);
  const rightX = -Math.cos(aiState.heading);
  const rightZ = Math.sin(aiState.heading);

  for (const other of allCars) {
    if (other === aiState) continue;
    const dx = other.position.x - aiState.position.x;
    const dz = other.position.z - aiState.position.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 16 * 16 || distSq < 0.01) continue;

    const ahead = dx * fwdX + dz * fwdZ;
    const lateral = dx * rightX + dz * rightZ;

    // Steer apart if side-by-side OR overtaking someone ahead
    if (ahead > -3.5 && ahead < 16 && Math.abs(lateral) < 3.6) {
      const pushDir = lateral >= 0 ? -1 : 1;
      const urgency = ahead < 4.5 ? 4.2 : 3.2;
      avoidOffset += pushDir * urgency;
    }
  }

  const desiredOffset = THREE.MathUtils.clamp(config.laneOffset + avoidOffset, -4.8, 4.8);
  const targetX = targetSample.point.x + targetSample.right.x * desiredOffset;
  const targetZ = targetSample.point.z + targetSample.right.z * desiredOffset;

  const toTargetX = targetX - aiState.position.x;
  const toTargetZ = targetZ - aiState.position.z;
  const desiredHeading = Math.atan2(toTargetX, toTargetZ);

  let angleDiff = desiredHeading - aiState.heading;
  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

  const steer = THREE.MathUtils.clamp(angleDiff * 2.2, -1, 1);

  let maxCurve = 0;
  for (const probeMeters of [18, 34, 52]) {
    const s = spline.getSampleAtProgress(aiState.lapProgress + probeMeters / spline.totalLength);
    maxCurve = Math.max(maxCurve, Math.abs(s.curvature));
  }

  const gap = playerTotalProgress - aiTotalProgress;
  const paceBoost = THREE.MathUtils.clamp(gap * 0.45, -0.05, 0.1);
  const skill = config.baseSkill + paceBoost;

  const cornerSpeedLimit =
    maxCurve > 0.022
      ? 26
      : maxCurve > 0.015
        ? 35
        : maxCurve > 0.009
          ? 45
          : 57;
  const targetSpeed = cornerSpeedLimit * skill;

  let throttle = 0;
  let brake = 0;
  if (aiState.speed < targetSpeed - 1.2) {
    throttle = THREE.MathUtils.clamp(0.75 + (targetSpeed - aiState.speed) * 0.06, 0.55, 1.0);
  } else if (aiState.speed > targetSpeed + 5.0) {
    brake = THREE.MathUtils.clamp((aiState.speed - targetSpeed) * 0.08, 0.15, 0.8);
  } else {
    throttle = 0.45;
  }

  return {
    throttle,
    brake,
    steer,
    drift: false,
  };
}

export interface CarCollisionResult {
  playerImpactSpeed: number;
  impactPoints: THREE.Vector3[];
}

/**
 * Resolves dual-sphere car-to-car collisions cleanly without sticky speed locks.
 * Separates cars with extra buffer and only scrubs speed on real closing impacts.
 */
export function resolveCarCollisions(cars: CarState[]): CarCollisionResult {
  let playerImpactSpeed = 0;
  const impactPoints: THREE.Vector3[] = [];

  for (let i = 0; i < cars.length; i++) {
    const a = cars[i];
    const aRad = a.dimensions.halfWidth * 0.96;
    const aSpan = Math.max(0.4, a.dimensions.halfLength - aRad);
    const afx = Math.sin(a.heading) * aSpan;
    const afz = Math.cos(a.heading) * aSpan;

    for (let j = i + 1; j < cars.length; j++) {
      const b = cars[j];
      const bRad = b.dimensions.halfWidth * 0.96;
      const bSpan = Math.max(0.4, b.dimensions.halfLength - bRad);
      const bfx = Math.sin(b.heading) * bSpan;
      const bfz = Math.cos(b.heading) * bSpan;

      const minDist = aRad + bRad;
      const minDistSq = minDist * minDist;

      let bestOverlap = 0;
      let bestNx = 0;
      let bestNz = 0;
      let bestMidX = 0;
      let bestMidZ = 0;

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
              bestMidX = (ax + bx) * 0.5;
              bestMidZ = (az + bz) * 0.5;
            }
          }
        }
      }

      if (bestOverlap > 0) {
        // Push apart with extra separation buffer so cars never stick together across frames
        const push = (bestOverlap + 0.1) * 0.55;
        a.position.x += bestNx * push;
        a.position.z += bestNz * push;
        b.position.x -= bestNx * push;
        b.position.z -= bestNz * push;

        const rvx = a.velocity.x - b.velocity.x;
        const rvz = a.velocity.z - b.velocity.z;
        const relNormal = rvx * bestNx + rvz * bestNz;

        if (relNormal < -0.5) {
          // Elastic bounce separation impulse
          const impulse = -relNormal * 0.85 + 1.2;
          a.velocity.x += bestNx * impulse;
          a.velocity.z += bestNz * impulse;
          b.velocity.x -= bestNx * impulse;
          b.velocity.z -= bestNz * impulse;

          // Only scrub forward speed on genuine crashes (prevents gentle side-rubs from stalling cars)
          if (relNormal < -2.2) {
            const scrub = 0.9;
            a.velocity.multiplyScalar(scrub);
            b.velocity.multiplyScalar(scrub);
            a.speed *= scrub;
            b.speed *= scrub;

            impactPoints.push(new THREE.Vector3(bestMidX, 0.55, bestMidZ));
            if (i === 0 || j === 0) {
              playerImpactSpeed = Math.max(playerImpactSpeed, -relNormal);
            }
          }
        }
      }
    }
  }

  return { playerImpactSpeed, impactPoints };
}
