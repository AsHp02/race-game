import * as THREE from 'three';
import { BARRIER_HALF_WIDTH, TrackSpline } from '../track/spline';
import { CarInput, CarState } from '../types';

const MAX_FORWARD_SPEED = 58; // ~208 km/h arcade top speed
const MAX_REVERSE_SPEED = 14; // ~50 km/h reverse
const ACCEL_FORCE = 34;
const BRAKE_FORCE = 48;
const REVERSE_FORCE = 22;
const DRAG_COEFF = 0.011;
const ROLLING_DRAG = 3.2;
const WHEEL_RADIUS = 0.34;
const CAR_HALF_WIDTH = 0.96;
const CAR_HALF_LENGTH = 2.16;

export function createInitialCarState(spline: TrackSpline, lateralOffset = 0, startDist = 0): CarState {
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
    wheelSpin: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    isDrifting: false,
    isBraking: false,
    slipAngle: 0,
    trackIndexHint: Math.floor(t * spline.samples.length),
    lapProgress: t,
    wallHitTimer: 0,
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
  state.bodyRoll = 0;
  state.bodyPitch = 0;
  state.isDrifting = false;
  state.isBraking = false;
  state.slipAngle = 0;
  state.trackIndexHint = nearest.index;
  state.lapProgress = nearest.sample.t;
}

/**
 * Forgiving arcade car physics step with speed-sensitive steering,
 * controlled drift, and barrier bounce-slide slowdown (no flipping).
 */
export function stepCarPhysics(
  state: CarState,
  input: CarInput,
  spline: TrackSpline,
  dt: number,
): { wallImpactSpeed: number } {
  const clampedDt = Math.min(dt, 0.05);
  state.wallHitTimer = Math.max(0, state.wallHitTimer - clampedDt);

  const forwardX = Math.sin(state.heading);
  const forwardZ = Math.cos(state.heading);
  // Local left vector is (+cos(h), -sin(h)), local right is (-cos(h), +sin(h))
  const rightX = -Math.cos(state.heading);
  const rightZ = Math.sin(state.heading);

  let forwardSpeed = state.velocity.x * forwardX + state.velocity.z * forwardZ;
  let lateralSpeed = state.velocity.x * rightX + state.velocity.z * rightZ;
  const totalSpeed = Math.hypot(state.velocity.x, state.velocity.z);

  // Determine braking vs reversing
  const wantsReverse = input.brake > 0.1 && forwardSpeed < 1.2;
  state.isBraking = input.brake > 0.1 && forwardSpeed > 0.5;

  // Longitudinal acceleration
  let longAccel = 0;
  if (input.throttle > 0) {
    // Smooth power curve tapering near top speed
    const speedRatio = Math.max(0, forwardSpeed / MAX_FORWARD_SPEED);
    const powerFactor = Math.max(0.18, 1 - speedRatio * 0.72);
    longAccel += input.throttle * ACCEL_FORCE * powerFactor;
  }

  if (input.brake > 0) {
    if (wantsReverse) {
      if (forwardSpeed > -MAX_REVERSE_SPEED) {
        longAccel -= input.brake * REVERSE_FORCE;
      }
    } else {
      longAccel -= input.brake * BRAKE_FORCE;
    }
  }

  // Aerodynamic + rolling drag
  const aeroDrag = DRAG_COEFF * forwardSpeed * Math.abs(forwardSpeed);
  const rolling = Math.abs(forwardSpeed) > 0.05 ? Math.sign(forwardSpeed) * ROLLING_DRAG : 0;
  if (input.throttle === 0 && input.brake === 0 && Math.abs(forwardSpeed) < 0.35) {
    forwardSpeed = 0;
  } else {
    forwardSpeed += (longAccel - aeroDrag - rolling) * clampedDt;
  }
  forwardSpeed = THREE.MathUtils.clamp(forwardSpeed, -MAX_REVERSE_SPEED, MAX_FORWARD_SPEED);

  // Speed-sensitive steering: agile at low speed, calmer at top speed
  const absSpeed = Math.abs(forwardSpeed);
  const speedNorm = THREE.MathUtils.clamp(absSpeed / MAX_FORWARD_SPEED, 0, 1);
  const highSpeedAttenuation = THREE.MathUtils.lerp(1.0, 0.42, Math.pow(speedNorm, 1.15));
  const steerDir = forwardSpeed >= -0.2 ? 1 : -1;

  // Visual front wheel angle
  const targetSteerAngle = input.steer * 0.48 * THREE.MathUtils.lerp(1.0, 0.52, speedNorm);
  state.steerAngle = THREE.MathUtils.lerp(state.steerAngle, targetSteerAngle, Math.min(1, clampedDt * 12));

  // Drift engagement when Space held at speed while steering (or mid-drift)
  const canDrift = input.drift && absSpeed > 11 && (Math.abs(input.steer) > 0.1 || state.isDrifting);
  state.isDrifting = canDrift;

  // Yaw rate
  const lowSpeedTurnRamp = THREE.MathUtils.clamp(absSpeed / 4.5, 0, 1);
  const baseYawRate = 2.45 * highSpeedAttenuation * (state.isDrifting ? 1.32 : 1.0);
  const yawDelta = input.steer * steerDir * baseYawRate * lowSpeedTurnRamp * clampedDt;
  state.heading += yawDelta;

  // Update basis after heading rotation
  const newForwardX = Math.sin(state.heading);
  const newForwardZ = Math.cos(state.heading);
  const newRightX = -Math.cos(state.heading);
  const newRightZ = Math.sin(state.heading);

  // Lateral grip: snappy normal grip, looser forgiving slip while drifting
  const lateralGrip = state.isDrifting ? 2.4 : 9.2;
  // Project previous world velocity onto new axes to preserve natural momentum
  const prevWorldVx = forwardSpeed * forwardX + lateralSpeed * rightX;
  const prevWorldVz = forwardSpeed * forwardZ + lateralSpeed * rightZ;
  let newForward = prevWorldVx * newForwardX + prevWorldVz * newForwardZ;
  let newLateral = prevWorldVx * newRightX + prevWorldVz * newRightZ;

  // Slight drift speed scrub + arcade momentum retention
  if (state.isDrifting) {
    if (input.throttle > 0) {
      newForward = Math.max(newForward, forwardSpeed * (1 - 0.08 * clampedDt));
    } else {
      newForward *= Math.max(0, 1 - 0.2 * clampedDt);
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

  // Integrate position (flat road y = 0)
  state.position.x += state.velocity.x * clampedDt;
  state.position.z += state.velocity.z * clampedDt;
  state.position.y = 0;

  // Wheel spin & suspension lean
  state.wheelSpin += (state.speed * clampedDt) / WHEEL_RADIUS;
  const targetRoll = THREE.MathUtils.clamp(
    (-input.steer * speedNorm * 0.065) + (newLateral * 0.0045),
    -0.085,
    0.085,
  );
  const targetPitch = THREE.MathUtils.clamp(-longAccel * 0.0011, -0.045, 0.045);
  state.bodyRoll = THREE.MathUtils.lerp(state.bodyRoll, targetRoll, Math.min(1, clampedDt * 9));
  state.bodyPitch = THREE.MathUtils.lerp(state.bodyPitch, targetPitch, Math.min(1, clampedDt * 9));

  // Track query & barrier collision (slows down cleanly without flipping)
  const nearest = spline.findNearest(state.position, state.trackIndexHint);
  state.trackIndexHint = nearest.index;
  state.lapProgress = nearest.sample.t;

  const trackYaw = Math.atan2(nearest.sample.tangent.x, nearest.sample.tangent.z);
  const relHeading = state.heading - trackYaw;
  const effectiveHalfWidth =
    Math.abs(Math.cos(relHeading)) * CAR_HALF_WIDTH +
    Math.abs(Math.sin(relHeading)) * CAR_HALF_LENGTH;
  const maxOffset = BARRIER_HALF_WIDTH - effectiveHalfWidth;
  let wallImpactSpeed = 0;
  if (Math.abs(nearest.lateralOffset) > maxOffset) {
    const sign = Math.sign(nearest.lateralOffset);
    const excess = Math.abs(nearest.lateralOffset) - maxOffset;
    // Push car cleanly back inside the guardrail
    state.position.addScaledVector(nearest.sample.right, -sign * excess);

    // Velocity component pushing into the wall (along wall outward normal)
    const outwardNormalX = nearest.sample.right.x * sign;
    const outwardNormalZ = nearest.sample.right.z * sign;
    const vn = state.velocity.x * outwardNormalX + state.velocity.z * outwardNormalZ;
    if (vn > 0) {
      wallImpactSpeed = vn;
      // Remove outward component + slight bounce inward, and scrub tangential speed
      state.velocity.x -= outwardNormalX * vn * 1.25;
      state.velocity.z -= outwardNormalZ * vn * 1.25;
      state.velocity.multiplyScalar(0.78);
      state.speed *= 0.78;
      state.wallHitTimer = 0.25;
    }

    // Gently nudge heading parallel to track tangent so car doesn't stay wedged
    let angleDiff = trackYaw - state.heading;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    state.heading += angleDiff * Math.min(1, clampedDt * 6);
  }

  return { wallImpactSpeed };
}
