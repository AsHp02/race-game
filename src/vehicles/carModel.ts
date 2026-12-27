import * as THREE from 'three';

export interface CarVisualOptions {
  bodyColor: number;
  accentColor?: number;
  envMap?: THREE.Texture | null;
}

export interface CarVisualRig {
  root: THREE.Group;
  chassis: THREE.Group;
  frontLeftSteer: THREE.Group;
  frontRightSteer: THREE.Group;
  wheelMeshes: THREE.Object3D[];
  tailLightMaterial: THREE.MeshStandardMaterial;
  headLightMaterial: THREE.MeshStandardMaterial;
  paintMaterial: THREE.MeshPhysicalMaterial;
  glassMaterial: THREE.MeshPhysicalMaterial;
  contactShadow: THREE.Mesh;
}

const WHEEL_RADIUS = 0.34;

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.38)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

let cachedShadowTex: THREE.CanvasTexture | null = null;

function buildWheel(rimMat: THREE.Material, tireMat: THREE.Material, caliperMat: THREE.Material): THREE.Group {
  const wheelGroup = new THREE.Group();

  // Tire cylinder oriented along X axis
  const tireGeo = new THREE.CylinderGeometry(WHEEL_RADIUS, WHEEL_RADIUS, 0.27, 24);
  tireGeo.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeo, tireMat);
  tire.castShadow = true;
  wheelGroup.add(tire);

  // Inner alloy barrel
  const barrelGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.28, 20);
  barrelGeo.rotateZ(Math.PI / 2);
  const barrel = new THREE.Mesh(barrelGeo, rimMat);
  wheelGroup.add(barrel);

  // 5-spoke rim face
  const spokeGeo = new THREE.BoxGeometry(0.29, 0.38, 0.045);
  for (let i = 0; i < 5; i++) {
    const spoke = new THREE.Mesh(spokeGeo, rimMat);
    spoke.rotation.x = (i * Math.PI) / 5;
    wheelGroup.add(spoke);
  }

  // Center cap / caliper accent
  const capGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.3, 12);
  capGeo.rotateZ(Math.PI / 2);
  const cap = new THREE.Mesh(capGeo, caliperMat);
  wheelGroup.add(cap);

  return wheelGroup;
}

/**
 * Builds an original 4-wheel JDM-inspired sports coupe.
 * Local space: +Z = forward, +Y = up, +X = left.
 */
export function createSportsCoupe(options: CarVisualOptions): CarVisualRig {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: options.bodyColor,
    metalness: 0.45,
    roughness: 0.2,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    reflectivity: 0.95,
    envMap: options.envMap ?? null,
    envMapIntensity: 1.3,
  });

  const glassMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0b1220,
    metalness: 0.1,
    roughness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 1.0,
    transparent: true,
    opacity: 0.86,
    envMap: options.envMap ?? null,
    envMapIntensity: 1.6,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x161922,
    metalness: 0.35,
    roughness: 0.48,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: options.accentColor ?? 0xf43f5e,
    metalness: 0.4,
    roughness: 0.28,
  });

  const headLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfff3c4,
    emissiveIntensity: 3.2,
    roughness: 0.1,
  });

  const tailLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xff1f44,
    emissive: 0xff1744,
    emissiveIntensity: 2.2,
    roughness: 0.15,
  });

  // 1. Lower sculpted chassis tub
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.44, 4.32), paintMaterial);
  lowerBody.position.set(0, 0.44, 0);
  lowerBody.castShadow = true;
  lowerBody.receiveShadow = true;
  chassis.add(lowerBody);

  // Tapered front hood slope
  const hoodGeo = new THREE.BoxGeometry(1.76, 0.18, 1.55);
  const hood = new THREE.Mesh(hoodGeo, paintMaterial);
  hood.position.set(0, 0.65, 1.28);
  hood.rotation.x = 0.095;
  hood.castShadow = true;
  chassis.add(hood);

  // Front splitter & grille intake
  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.08, 0.42), carbonMat);
  splitter.position.set(0, 0.22, 2.04);
  splitter.castShadow = true;
  chassis.add(splitter);

  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.2, 0.1), carbonMat);
  grille.position.set(0, 0.34, 2.14);
  chassis.add(grille);

  // Side skirts & subtle fender flares
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.12, 2.35), carbonMat);
    skirt.position.set(side * 0.94, 0.23, 0);
    chassis.add(skirt);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.09, 0.14), paintMaterial);
    mirror.position.set(side * 0.95, 0.82, 0.52);
    mirror.castShadow = true;
    chassis.add(mirror);
  }

  // 2. Fastback Cabin & Glass Greenhouse
  const cabinCore = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.42, 1.95), glassMaterial);
  cabinCore.position.set(0, 0.86, -0.14);
  cabinCore.castShadow = true;
  chassis.add(cabinCore);

  // Painted roof panel over the glass greenhouse
  const roofPanel = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.07, 1.32), paintMaterial);
  roofPanel.position.set(0, 1.07, -0.18);
  roofPanel.castShadow = true;
  chassis.add(roofPanel);

  // Sloped windshield
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.06, 0.85), glassMaterial);
  windshield.position.set(0, 0.88, 0.84);
  windshield.rotation.x = 0.56;
  chassis.add(windshield);

  // Sloped rear fastback window
  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.44, 0.06, 0.95), glassMaterial);
  rearGlass.position.set(0, 0.88, -1.16);
  rearGlass.rotation.x = -0.45;
  chassis.add(rearGlass);

  // Rear decklid & GT wing spoiler
  const decklid = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.14, 0.72), paintMaterial);
  decklid.position.set(0, 0.67, -1.78);
  decklid.castShadow = true;
  chassis.add(decklid);

  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.05, 0.28), carbonMat);
  wingBlade.position.set(0, 0.96, -2.02);
  wingBlade.rotation.x = 0.12;
  wingBlade.castShadow = true;
  chassis.add(wingBlade);

  for (const side of [-0.52, 0.52]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, 0.16), carbonMat);
    strut.position.set(side, 0.83, -1.98);
    chassis.add(strut);
  }

  // Rear diffuser + twin exhaust tips
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.16, 0.24), carbonMat);
  diffuser.position.set(0, 0.26, -2.1);
  chassis.add(diffuser);

  const exhaustMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.9, roughness: 0.2 });
  const exhaustGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.18, 12);
  exhaustGeo.rotateX(Math.PI / 2);
  for (const ex of [-0.55, -0.4, 0.4, 0.55]) {
    const tip = new THREE.Mesh(exhaustGeo, exhaustMat);
    tip.position.set(ex, 0.24, -2.18);
    chassis.add(tip);
  }

  // Original racing stripe / accent fin
  const hoodAccent = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.015, 1.38), accentMat);
  hoodAccent.position.set(0, 0.745, 1.25);
  hoodAccent.rotation.x = 0.095;
  chassis.add(hoodAccent);

  // 3. Headlights & Tail Lights
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.12), headLightMaterial);
    hl.position.set(side * 0.65, 0.49, 2.13);
    hl.rotation.y = side * -0.14;
    chassis.add(hl);
  }

  // Full-width cyber-JDM LED tail light bar + corner clusters
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.08, 0.08), tailLightMaterial);
  tailBar.position.set(0, 0.56, -2.15);
  chassis.add(tailBar);

  // 4. Four Wheels (Front Left/Right have steering pivots)
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.84, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.25, metalness: 0.88 });
  const caliperMat = new THREE.MeshStandardMaterial({ color: options.accentColor ?? 0xe11d48, roughness: 0.35, metalness: 0.5 });

  const wheelMeshes: THREE.Object3D[] = [];
  const frontLeftSteer = new THREE.Group();
  const frontRightSteer = new THREE.Group();

  const flWheel = buildWheel(rimMat, tireMat, caliperMat);
  const frWheel = buildWheel(rimMat, tireMat, caliperMat);
  const rlWheel = buildWheel(rimMat, tireMat, caliperMat);
  const rrWheel = buildWheel(rimMat, tireMat, caliperMat);

  // +X is left, -X is right; +Z is front, -Z is rear
  frontLeftSteer.position.set(0.88, WHEEL_RADIUS, 1.32);
  frontLeftSteer.add(flWheel);
  frontRightSteer.position.set(-0.88, WHEEL_RADIUS, 1.32);
  frontRightSteer.add(frWheel);

  rlWheel.position.set(0.9, WHEEL_RADIUS, -1.32);
  rrWheel.position.set(-0.9, WHEEL_RADIUS, -1.32);

  root.add(frontLeftSteer, frontRightSteer, rlWheel, rrWheel);
  wheelMeshes.push(flWheel, frWheel, rlWheel, rrWheel);

  // 5. Ground contact shadow quad under the car
  if (!cachedShadowTex) {
    cachedShadowTex = createContactShadowTexture();
  }
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.6, 5.1),
    new THREE.MeshBasicMaterial({
      map: cachedShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.82,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.025;
  root.add(contactShadow);

  return {
    root,
    chassis,
    frontLeftSteer,
    frontRightSteer,
    wheelMeshes,
    tailLightMaterial,
    headLightMaterial,
    paintMaterial,
    glassMaterial,
    contactShadow,
  };
}

export function updateCarVisuals(
  rig: CarVisualRig,
  state: {
    position: THREE.Vector3;
    heading: number;
    steerAngle: number;
    wheelSpin: number;
    bodyRoll: number;
    bodyPitch: number;
    isBraking: boolean;
  },
): void {
  rig.root.position.copy(state.position);
  rig.root.rotation.set(0, state.heading, 0);

  // Body roll & pitch
  rig.chassis.rotation.z = state.bodyRoll;
  rig.chassis.rotation.x = state.bodyPitch;

  // Front wheel steering
  rig.frontLeftSteer.rotation.y = state.steerAngle;
  rig.frontRightSteer.rotation.y = state.steerAngle;

  // Wheel rotation
  for (const w of rig.wheelMeshes) {
    w.rotation.x = state.wheelSpin;
  }

  // Brake light intensity boost
  rig.tailLightMaterial.emissiveIntensity = state.isBraking ? 7.5 : 1.35;
}
