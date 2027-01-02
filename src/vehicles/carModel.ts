import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CarDimensions } from '../types';

export interface CarVisualOptions {
  bodyColor: number;
  accentColor?: number;
  envMap?: THREE.Texture | null;
  enableHeadlightSpot?: boolean;
}

export interface CarVisualRig {
  root: THREE.Group;
  chassis: THREE.Group;
  frontLeftSteer: THREE.Group;
  frontRightSteer: THREE.Group;
  wheelMeshes: THREE.Object3D[];
  tailLightMaterials: THREE.MeshStandardMaterial[];
  headLightMaterial: THREE.MeshStandardMaterial;
  paintMaterials: THREE.MeshPhysicalMaterial[];
  glassMaterials: THREE.MeshPhysicalMaterial[];
  contactShadow: THREE.Mesh;
  dimensions: CarDimensions;
}

let cachedKoenigseggRoot: THREE.Group | null = null;
let cachedDimensions: CarDimensions = { halfWidth: 1.075, halfLength: 2.2, wheelRadius: 0.33 };

function createContactShadowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Soft outer ambient occlusion penumbra
  const outer = ctx.createRadialGradient(w / 2, h / 2, 24, w / 2, h / 2, 124);
  outer.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  outer.addColorStop(0.6, 'rgba(0, 0, 0, 0.28)');
  outer.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = outer;
  ctx.fillRect(0, 0, w, h);

  // Sculpted car underbody shadow footprint
  const bodyGrad = ctx.createRadialGradient(w / 2, h / 2, 18, w / 2, h / 2, 102);
  bodyGrad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
  bodyGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.62)');
  bodyGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.scale(0.88, 1.85);
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(0, 0, 105, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Extra dark tire contact patches at the 4 wheel corners
  const wheelCoords = [
    [w * 0.24, h * 0.24],
    [w * 0.76, h * 0.24],
    [w * 0.23, h * 0.76],
    [w * 0.77, h * 0.76],
  ];
  for (const [wx, wy] of wheelCoords) {
    const wg = ctx.createRadialGradient(wx, wy, 4, wx, wy, 28);
    wg.addColorStop(0, 'rgba(0, 0, 0, 0.9)');
    wg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = wg;
    ctx.beginPath();
    ctx.arc(wx, wy, 28, 0, Math.PI * 2);
    ctx.fill();
  }

  return new THREE.CanvasTexture(canvas);
}

let cachedShadowTex: THREE.CanvasTexture | null = null;

export async function preloadCarModels(): Promise<void> {
  if (cachedKoenigseggRoot) return;
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync('/models/cars/Koenigsegg.glb');
  cachedKoenigseggRoot = gltf.scene;
  cachedKoenigseggRoot.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(cachedKoenigseggRoot);
  const size = new THREE.Vector3();
  box.getSize(size);

  const fl = cachedKoenigseggRoot.getObjectByName('FL');
  let wheelRadius = 0.325;
  if (fl) {
    const wb = new THREE.Box3().setFromObject(fl);
    wheelRadius = (wb.max.y - wb.min.y) * 0.5;
  }

  cachedDimensions = {
    halfWidth: size.x * 0.5,
    halfLength: size.z * 0.5,
    wheelRadius,
  };
}

/**
 * Instantiates the loaded Koenigsegg GLB with separated spinning/steering wheels,
 * glossy clearcoat paint, reflective glass, working brake lights, and a fitted collision box.
 */
export function createSportsCoupe(options: CarVisualOptions): CarVisualRig {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const paintMaterials: THREE.MeshPhysicalMaterial[] = [];
  const glassMaterials: THREE.MeshPhysicalMaterial[] = [];
  const tailLightMaterials: THREE.MeshStandardMaterial[] = [];

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: options.bodyColor,
    metalness: 0.46,
    roughness: 0.19,
    clearcoat: 1.0,
    clearcoatRoughness: 0.09,
    reflectivity: 0.95,
    envMap: options.envMap ?? null,
    envMapIntensity: 1.25,
  });
  paintMaterials.push(paintMat);

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x09101c,
    metalness: 0.12,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    reflectivity: 1.0,
    transparent: true,
    opacity: 0.82,
    envMap: options.envMap ?? null,
    envMapIntensity: 1.85,
  });
  glassMaterials.push(glassMat);

  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0xff1f44,
    emissive: 0xff1744,
    emissiveIntensity: 1.4,
    roughness: 0.16,
  });
  tailLightMaterials.push(tailLightMat);

  const headLightMaterial = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    emissive: 0x000000,
    emissiveIntensity: 0.0,
    roughness: 0.08,
    metalness: 0.6,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: 0x171a22,
    metalness: 0.38,
    roughness: 0.42,
    envMap: options.envMap ?? null,
    envMapIntensity: 0.9,
  });

  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f3b,
    metalness: 0.72,
    roughness: 0.28,
    envMap: options.envMap ?? null,
    envMapIntensity: 1.1,
  });

  const frontLeftSteer = new THREE.Group();
  const frontRightSteer = new THREE.Group();
  const wheelMeshes: THREE.Object3D[] = [];

  if (cachedKoenigseggRoot) {
    const modelClone = cachedKoenigseggRoot.clone(true);

    const remapMaterial = (origMat: THREE.Material): THREE.Material => {
      const lower = (origMat.name || '').toLowerCase();
      if (lower.includes('car texture')) return paintMat;
      if (lower.includes('window') || lower.includes('glass')) return glassMat;
      if (lower.includes('rear light')) return tailLightMat;
      if (lower === 'carbon.002') return alloyMat;
      return carbonMat;
    };

    const bodyObj = modelClone.getObjectByName('Body');
    if (bodyObj) {
      bodyObj.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) {
          const m = node as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          m.material = Array.isArray(m.material)
            ? m.material.map(remapMaterial)
            : remapMaterial(m.material);
        }
      });
      chassis.add(bodyObj);

      // Subtle off-state front headlamp lenses (headlamps & beams turned off for daylight)
      for (const side of [-1, 1]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.055, 0.08), headLightMaterial);
        hl.position.set(side * 0.66, 0.56, 1.82);
        hl.rotation.y = side * -0.32;
        chassis.add(hl);
      }
      void options.enableHeadlightSpot;
    }

    const setupWheel = (name: string, steerPivot?: THREE.Group) => {
      const wheel = modelClone.getObjectByName(name);
      if (!wheel) return;
      wheel.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) {
          const m = node as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
          m.material = Array.isArray(m.material)
            ? m.material.map(remapMaterial)
            : remapMaterial(m.material);
        }
      });

      if (steerPivot) {
        steerPivot.position.copy(wheel.position);
        wheel.position.set(0, 0, 0);
        steerPivot.add(wheel);
        root.add(steerPivot);
      } else {
        root.add(wheel);
      }
      wheelMeshes.push(wheel);
    };

    setupWheel('FL', frontLeftSteer);
    setupWheel('FR', frontRightSteer);
    setupWheel('RL');
    setupWheel('RR');
  }

  // Ground contact shadow fitted to model footprint
  if (!cachedShadowTex) {
    cachedShadowTex = createContactShadowTexture();
  }
  const shadowW = cachedDimensions.halfWidth * 2.55;
  const shadowL = cachedDimensions.halfLength * 2.3;
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(shadowW, shadowL),
    new THREE.MeshBasicMaterial({
      map: cachedShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.022;
  contactShadow.userData.noAO = true;
  root.add(contactShadow);

  return {
    root,
    chassis,
    frontLeftSteer,
    frontRightSteer,
    wheelMeshes,
    tailLightMaterials,
    headLightMaterial,
    paintMaterials,
    glassMaterials,
    contactShadow,
    dimensions: { ...cachedDimensions },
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

  rig.chassis.rotation.z = state.bodyRoll;
  rig.chassis.rotation.x = state.bodyPitch;

  rig.frontLeftSteer.rotation.y = state.steerAngle;
  rig.frontRightSteer.rotation.y = state.steerAngle;

  for (const w of rig.wheelMeshes) {
    w.rotation.x = state.wheelSpin;
  }

  const brakeIntensity = state.isBraking ? 8.4 : 1.75;
  for (const m of rig.tailLightMaterials) {
    m.emissiveIntensity = brakeIntensity;
  }
}
