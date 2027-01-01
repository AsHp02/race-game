import * as THREE from 'three';
import { BARRIER_HALF_WIDTH, TrackSpline } from '../track/spline';
import { CarDimensions, CarInput, CarState } from '../types';

const MAX_FORWARD_SPEED = 60; // ~216 km/h top speed
const MAX_REVERSE_SPEED = 14; // ~50 km/h reverse
const BRAKE_FORCE = 46;
const REVERSE_FORCE = 20;
const DRAG_COEFF = 0.0095;
const ROLLING_DRAG = 2.6;
const ENGINE_BRAKE = 4.2;

/**
 * Multi-gear torque curve so low-end launch, mid-range gear pulls,
 * and top-end acceleration feel natural rather than linear.
 */
function computeNaturalDriveAccel(forwardSpeed: number, throttle: number): number {
  if (throttle <= 0) return 0;
  const s = Math.max(0, forwardSpeed);
  // 5-speed progressive torque curve (m/s^2)
  let baseForce = 18;
  if (s < 12) {
    // 1st gear launch: smooth ramp from 16 -> 26 m/s^2
    baseForce = THREE.MathUtils.lerp(17, 26, s / 12);
  } else if (s < 24) {
    // 2nd gear: strong mid-low pull
    baseForce = THREE.MathUtils.lerp(23, 20, (s - 12) / 12);
  } else if (s < 37) {
    // 3rd gear
    baseForce = THREE.MathUtils.lerp(18.5, 15.5, (s - 24) / 13);
  } else if (s < 49) {
    // 4th gear
    baseForce = THREE.MathUtils.lerp(14.5, 11.5, (s - 37) / 12);
  } else {
    // 5th gear overdrive tapering to top speed
    const topRatio = THREE.MathUtils.clamp((s - 49) / (MAX_FORWARD_SPEED - 49), 0, 1);
    baseForce = THREE.MathUtils.lerp(10.8, 3.8, topRatio);
  }
  return throttle * baseForce;
}

export function createInitialCarState(
  spline: TrackSpline,
  lateralOffset = 0,
  startDist = 0,
  dimensions: CarDimensions = { halfWidth: 1.075, halfLength: 2.2, wheelRadius: 0.33 },
): CarState {
  const t = ((startDist / spline.totalLength) % 1 + 1) % 1;
  const sample = spline.getSampleAtProgress(t);
  const pos = sample.point.clone().addScaledVector(sample.right, lateralOffset);
  const heading = Math.atan2(sample.tangent.x, sample.tangent.z);

  return {
    position: pos,
    heading,
    velocity: new THREE.Vector3(),
    speed: 0,
    steerAngle: 0,
    smoothedSteer: 0,
    sharpTurnTimer: 0,
    wheelSpin: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    isDrifting: false,
    isBraking: false,
    slipAngle: 0,
    trackIndexHint: Math.floor(t * spline.samples.length),
    lapProgress: t,
    wallHitTimer: 0,
    dimensions: { ...dimensions },
  };
}

export function resetCarToTrack(state: CarState, spline: TrackSpline): void {
  const nearest = spline.findNearest(state.position, state.trackIndexHint);
  state.position.copy(nearest.sample.point);
  state.position.y = 0;
  state.heading = Math.atan2(nearest.sample.tangent.x, nearest.sample.tangent.z);
  state.velocity.set(0, 0, 0);
  state.speed = 0;
  state.steerAngle = 0;
  state.smoothedSteer = 0;
  state.sharpTurnTimer = 0;
  state.bodyRoll = 0;
  state.bodyPitch = 0;
  state.isDrifting = false;
  state.isBraking = false;
  state.slipAngle = 0;
  state.trackIndexHint = nearest.index;
  state.lapProgress = nearest.sample.t;
}

/**
 * Arcade-sim hybrid physics:
 * - Progressive multi-gear torque curve for natural acceleration
 * - Smoothed steering input ramp & gentler high-speed sensitivity
 * - Auto-drift on sharp high-speed turns (plus manual Space drift)
 * - Barrier deflection with exact impact point for sparks & shake
 */
export function stepCarPhysics(
  state: CarState,
  input: CarInput,
  spline: TrackSpline,
  dt: number,
): { wallImpactSpeed: number; impactPoint: THREE.Vector3 | null } {
  const clampedDt = Math.min(dt, 0.05);
  state.wallHitTimer = Math.max(0, state.wallHitTimer - clampedDt);

  const forwardX = Math.sin(state.heading);
  const forwardZ = Math.cos(state.heading);
  const rightX = -Math.cos(state.heading);
  const rightZ = Math.sin(state.heading);

  let forwardSpeed = state.velocity.x * forwardX + state.velocity.z * forwardZ;
  const lateralSpeed = state.velocity.x * rightX + state.velocity.z * rightZ;
  const totalSpeed = Math.hypot(state.velocity.x, state.velocity.z);

  const wantsReverse = input.brake > 0.1 && forwardSpeed < 1.2;
  state.isBraking = input.brake > 0.1 && forwardSpeed > 0.5;

  // Natural longitudinal acceleration & engine braking
  let longAccel = computeNaturalDriveAccel(forwardSpeed, input.throttle);

  if (input.brake > 0) {
    if (wantsReverse) {
      if (forwardSpeed > -MAX_REVERSE_SPEED) {
        longAccel -= input.brake * REVERSE_FORCE;
      }
    } else {
      longAccel -= input.brake * BRAKE_FORCE;
    }
  } else if (input.throttle <= 0.05 && forwardSpeed > 1.0) {
    longAccel -= ENGINE_BRAKE;
  }

  const aeroDrag = DRAG_COEFF * forwardSpeed * Math.abs(forwardSpeed);
  const rolling = Math.abs(forwardSpeed) > 0.05 ? Math.sign(forwardSpeed) * ROLLING_DRAG : 0;
  if (input.throttle === 0 && input.brake === 0 && Math.abs(forwardSpeed) < 0.35) {
    forwardSpeed = 0;
  } else {
    forwardSpeed += (longAccel - aeroDrag - rolling) * clampedDt;
  }
  forwardSpeed = THREE.MathUtils.clamp(forwardSpeed, -MAX_REVERSE_SPEED, MAX_FORWARD_SPEED);

  // Smooth steering input ramp (prevents twitchy snap turns on Left/Right key tap)
  const steerRate = Math.abs(input.steer) > 0.05 ? 4.4 : 6.8;
  const steerAlpha = Math.min(1, clampedDt * steerRate);
  state.smoothedSteer = THREE.MathUtils.lerp(state.smoothedSteer, input.steer, steerAlpha);
  if (Math.abs(input.steer) < 0.01 && Math.abs(state.smoothedSteer) < 0.015) {
    state.smoothedSteer = 0;
  }

  const absSpeed = Math.abs(forwardSpeed);
  const speedNorm = THREE.MathUtils.clamp(absSpeed / MAX_FORWARD_SPEED, 0, 1);
  // Calm, controllable steering curve at high speeds
  const highSpeedAttenuation = THREE.MathUtils.lerp(1.0, 0.34, Math.pow(speedNorm, 0.95));
  const steerDir = forwardSpeed >= -0.2 ? 1 : -1;

  // Visual front wheel angle
  const targetSteerAngle = state.smoothedSteer * 0.44 * THREE.MathUtils.lerp(1.0, 0.5, speedNorm);
  state.steerAngle = THREE.MathUtils.lerp(state.steerAngle, targetSteerAngle, Math.min(1, clampedDt * 11));

  // Auto-drift on sustained sharp high-speed turns OR manual Space drift
  const isSharpHighSpeedTurn = absSpeed > 19 && Math.abs(state.smoothedSteer) > 0.55;
  if (isSharpHighSpeedTurn) {
    state.sharpTurnTimer += clampedDt;
  } else {
    state.sharpTurnTimer = Math.max(0, state.sharpTurnTimer - clampedDt * 2.5);
  }
  const autoDrift = state.sharpTurnTimer > 0.22 && absSpeed > 18;
  const manualDrift = input.drift && absSpeed > 11 && (Math.abs(state.smoothedSteer) > 0.1 || state.isDrifting);
  state.isDrifting = manualDrift || autoDrift;

  // Progressive yaw rate (gentle response on small inputs, full turn on deep hold)
  const lowSpeedTurnRamp = THREE.MathUtils.clamp(absSpeed / 5.5, 0, 1);
  const curvedSteer =
    Math.sign(state.smoothedSteer) *
    THREE.MathUtils.lerp(Math.abs(state.smoothedSteer), Math.pow(Math.abs(state.smoothedSteer), 1.35), 0.5);
  const baseYawRate = 1.82 * highSpeedAttenuation * (state.isDrifting ? 1.24 : 1.0);
  const yawDelta = curvedSteer * steerDir * baseYawRate * lowSpeedTurnRamp * clampedDt;
  state.heading += yawDelta;

  const newForwardX = Math.sin(state.heading);
  const newForwardZ = Math.cos(state.heading);
  const newRightX = -Math.cos(state.heading);
  const newRightZ = Math.sin(state.heading);

  const lateralGrip = state.isDrifting ? 2.6 : 9.4;
  const prevWorldVx = forwardSpeed * forwardX + lateralSpeed * rightX;
  const prevWorldVz = forwardSpeed * forwardZ + lateralSpeed * rightZ;
  let newForward = prevWorldVx * newForwardX + prevWorldVz * newForwardZ;
  let newLateral = prevWorldVx * newRightX + prevWorldVz * newRightZ;

  if (state.isDrifting) {
    if (input.throttle > 0) {
      newForward = Math.max(newForward, forwardSpeed * (1 - 0.06 * clampedDt));
    } else {
      newForward *= Math.max(0, 1 - 0.18 * clampedDt);
    }
  }
  newLateral *= Math.exp(-lateralGrip * clampedDt);

  state.velocity.set(
    newForward * newForwardX + newLateral * newRightX,
    0,
    newForward * newForwardZ + newLateral * newRightZ,
  );
  state.speed = newForward;
  state.slipAngle = totalSpeed > 2 ? Math.atan2(newLateral, Math.max(1, Math.abs(newForward))) : 0;

  state.position.x += state.velocity.x * clampedDt;
  state.position.z += state.velocity.z * clampedDt;
  state.position.y = 0;

  state.wheelSpin += (state.speed * clampedDt) / state.dimensions.wheelRadius;
  const targetRoll = THREE.MathUtils.clamp(
    (-state.smoothedSteer * speedNorm * 0.06) + (newLateral * 0.0045),
    -0.085,
    0.085,
  );
  const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.0012, -0.045, 0.045);
  state.bodyRoll = THREE.MathUtils.lerp(state.bodyRoll, targetRoll, Math.min(1, clampedDt * 9));
  state.bodyPitch = THREE.MathUtils.lerp(state.bodyPitch, targetPitch, Math.min(1, clampedDt * 9));

  // Track query & barrier collision
  const nearest = spline.findNearest(state.position, state.trackIndexHint);
  state.trackIndexHint = nearest.index;
  state.lapProgress = nearest.sample.t;

  const trackYaw = Math.atan2(nearest.sample.tangent.x, nearest.sample.tangent.z);
  const relHeading = state.heading - trackYaw;
  const effectiveHalfWidth =
    Math.abs(Math.cos(relHeading)) * state.dimensions.halfWidth +
    Math.abs(Math.sin(relHeading)) * state.dimensions.halfLength;
  const maxOffset = BARRIER_HALF_WIDTH - effectiveHalfWidth;

  let wallImpactSpeed = 0;
  let impactPoint: THREE.Vector3 | null = null;

  if (Math.abs(nearest.lateralOffset) > maxOffset) {
    const sign = Math.sign(nearest.lateralOffset);
    const excess = Math.abs(nearest.lateralOffset) - maxOffset;
    state.position.addScaledVector(nearest.sample.right, -sign * (excess + 0.04));

    const outwardNormalX = nearest.sample.right.x * sign;
    const outwardNormalZ = nearest.sample.right.z * sign;
    const vn = state.velocity.x * outwardNormalX + state.velocity.z * outwardNormalZ;

    if (vn > 0) {
      wallImpactSpeed = Math.max(vn, totalSpeed * 0.28);
      impactPoint = new THREE.Vector3(
        state.position.x + outwardNormalX * state.dimensions.halfWidth,
        0.55,
        state.position.z + outwardNormalZ * state.dimensions.halfWidth,
      );
      state.velocity.x -= outwardNormalX * vn * 1.25;
      state.velocity.z -= outwardNormalZ * vn * 1.25;
      state.velocity.multiplyScalar(0.8);
      state.speed *= 0.8;
      state.wallHitTimer = 0.25;
    }

    let angleDiff = trackYaw - state.heading;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    state.heading += angleDiff * Math.min(1, clampedDt * 6.5);
  }

  return { wallImpactSpeed, impactPoint };
}
