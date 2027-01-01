import * as THREE from 'three';

export type QualityLevel = 'low' | 'medium' | 'high';

export type CameraMode = 'chase-far' | 'chase-close' | 'hood' | 'cinematic';

export type ZoneId = 'neon-city' | 'sakura-avenue' | 'torii-stretch' | 'lakeside-fuji';

export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left) in yaw-up coords, normalized in physics
  drift: boolean;
}

export interface CarDimensions {
  halfWidth: number;
  halfLength: number;
  wheelRadius: number;
}

export interface CarState {
  position: THREE.Vector3;
  heading: number; // radians, 0 = +Z, +PI/2 = +X
  velocity: THREE.Vector3;
  speed: number; // signed forward speed (m/s)
  steerAngle: number; // visual front wheel angle (radians)
  smoothedSteer: number; // damped steering input (-1..1)
  sharpTurnTimer: number; // tracks sustained sharp turns for auto-drift
  wheelSpin: number; // cumulative wheel rotation (radians)
  bodyRoll: number; // radians
  bodyPitch: number; // radians
  isDrifting: boolean;
  isBraking: boolean;
  slipAngle: number; // radians between heading and velocity
  trackIndexHint: number;
  lapProgress: number; // 0..1 along circuit
  wallHitTimer: number; // >0 briefly after barrier impact
  dimensions: CarDimensions;
}

export interface TrackSample {
  distance: number; // arc length from start (m)
  t: number; // 0..1 normalized arc length
  point: THREE.Vector3;
  tangent: THREE.Vector3; // unit forward in XZ
  right: THREE.Vector3; // unit right in XZ (tangent x up)
  curvature: number; // signed curvature for AI & road signs
}
