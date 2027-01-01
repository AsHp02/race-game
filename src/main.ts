import * as THREE from 'three';
import './style.css';
import { QUALITY_PRESETS } from './config/quality';
import { setupGoldenHourEnvironment } from './graphics/environment';
import { SunShadowController } from './graphics/shadows';
import { PlanarReflectionSystem } from './graphics/planarReflection';
import { CarReflectionProbe } from './graphics/carReflections';
import { PostProcessPipeline } from './graphics/postprocess';
import { SparksSystem, TireMarksSystem } from './graphics/effects';
import { createCircuitSpline } from './track/spline';
import { buildRoadMesh } from './track/roadMesh';
import { buildJapaneseScenery } from './track/zones';
import { CarVisualRig, createSportsCoupe, preloadCarModels, updateCarVisuals } from './vehicles/carModel';
import { createInitialCarState, resetCarToTrack, stepCarPhysics } from './vehicles/physics';
import { AI_OPPONENTS, computeAIInput, resolveCarCollisions } from './vehicles/aiDriver';
import { RaceManager } from './game/raceManager';
import { SoundEngine } from './audio/soundEngine';
import { MinimapEntry, RaceHUD } from './ui/hud';
import { RaceMenus } from './ui/menus';
import { CameraMode, CarInput, CarState, QualityLevel } from './types';

const CAMERA_MODES: CameraMode[] = ['chase-far', 'chase-close', 'hood', 'cinematic'];

async function main(): Promise<void> {
  await preloadCarModels();
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root')!;

  let currentQuality: QualityLevel = 'medium';
  const initialPreset = QUALITY_PRESETS[currentQuality];

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, initialPreset.dprCap));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.88;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 2600);

  // Track & Scenery
  const spline = createCircuitSpline();
  const road = buildRoadMesh(spline);
  scene.add(road.group);

  const scenery = buildJapaneseScenery(spline);
  scene.add(scenery.group);

  // Tire skid marks & Crash sparks
  const tireMarks = new TireMarksSystem(scene);
  const sparks = new SparksSystem(scene);

  // Vehicles: Player (index 0) + 3 AI Opponents (headlamps turned off for daytime)
  const playerCarRig = createSportsCoupe({
    bodyColor: 0xe11d48,
    accentColor: 0xfbbf24,
  });
  scene.add(playerCarRig.root);

  const aiRigs: CarVisualRig[] = AI_OPPONENTS.map((cfg) => {
    const rig = createSportsCoupe({
      bodyColor: cfg.bodyColor,
      accentColor: cfg.accentColor,
    });
    scene.add(rig.root);
    return rig;
  });

  const allRigs = [playerCarRig, ...aiRigs];

  // Grid positions behind Start/Finish gantry (2x2 staggered grid)
  const gridSlots = [
    { distBack: 24, lateral: -2.4 }, // Player (P4)
    { distBack: 14, lateral: 2.4 }, // AI 1 (P1)
    { distBack: 14, lateral: -2.4 }, // AI 2 (P2)
    { distBack: 24, lateral: 2.4 }, // AI 3 (P3)
  ];

  let carStates: CarState[] = [];
  const raceManager = new RaceManager();
  const soundEngine = new SoundEngine();

  const resetRaceGrid = () => {
    carStates = gridSlots.map((slot, idx) =>
      createInitialCarState(spline, slot.lateral, spline.totalLength - slot.distBack, allRigs[idx].dimensions),
    );
    carStates.forEach((st, i) => updateCarVisuals(allRigs[i], st));
    tireMarks.clear();

    raceManager.initGrid([
      { id: 'player', name: 'PLAYER', isPlayer: true, initialT: carStates[0].lapProgress },
      ...AI_OPPONENTS.map((cfg, idx) => ({
        id: cfg.id,
        name: cfg.name,
        isPlayer: false,
        initialT: carStates[idx + 1].lapProgress,
      })),
    ]);
  };

  resetRaceGrid();

  // Graphics Systems
  const carProbe = new CarReflectionProbe();
  const envSystem = setupGoldenHourEnvironment(scene, renderer, (envMap) => {
    allRigs.forEach((rig) => carProbe.applyToCar(rig, envMap));
  });
  const shadowCtrl = new SunShadowController(scene, envSystem.sunDirection, initialPreset.shadowMapSize);
  const planarRefl = new PlanarReflectionSystem(
    window.innerWidth,
    window.innerHeight,
    initialPreset.planarScale,
  );
  planarRefl.attachToRoadMaterial(road.roadMaterial);

  const postProcess = new PostProcessPipeline(renderer, scene, camera, window.innerWidth, window.innerHeight);

  // 2 recycled warm streetlamp PointLights tracking nearest lamps to player
  const lampPointLights = [
    new THREE.PointLight(0xffa94d, 20, 26, 1.5),
    new THREE.PointLight(0xffa94d, 20, 26, 1.5),
  ];
  lampPointLights.forEach((pl) => scene.add(pl));

  const hud = new RaceHUD(hudRoot, spline);
  hud.setVisible(false);

  let menus: RaceMenus;

  const applyQuality = (level: QualityLevel) => {
    currentQuality = level;
    const p = QUALITY_PRESETS[level];
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, p.dprCap));
    renderer.setSize(window.innerWidth, window.innerHeight);
    shadowCtrl.setMapSize(p.shadowMapSize);
    planarRefl.resize(window.innerWidth, window.innerHeight, p.planarScale);
    carProbe.configure(p.cubeMapSize, p.cubeUpdateInterval);
    carProbe.applyToCar(playerCarRig, scene.environment);
    postProcess.setBloomEnabled(p.bloomEnabled);
    postProcess.resize(window.innerWidth, window.innerHeight);
    scenery.setPetalCount(p.petalCount);
    menus?.syncQualityPills(level);
  };

  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const snapCamToPlayer = () => {
    const p = carStates[0];
    const fwdX = Math.sin(p.heading);
    const fwdZ = Math.cos(p.heading);
    camPos.set(p.position.x - fwdX * 7.6, 2.95, p.position.z - fwdZ * 7.6);
    camLook.set(p.position.x + fwdX * 9.5, 1.1, p.position.z + fwdZ * 9.5);
  };
  snapCamToPlayer();

  let shakeTrauma = 0;

  const startNewRace = () => {
    soundEngine.unlock();
    soundEngine.setMuted(false);
    shakeTrauma = 0;
    resetRaceGrid();
    snapCamToPlayer();
    raceManager.startCountdown();
    hud.setVisible(true);
    menus.updateFromSnapshot(raceManager.getSnapshot());
  };

  menus = new RaceMenus(hudRoot, {
    onStartRace: startNewRace,
    onResumeRace: () => {
      if (raceManager.phase === 'paused') {
        raceManager.phase = 'racing';
        soundEngine.setMuted(false);
        menus.updateFromSnapshot(raceManager.getSnapshot());
      }
    },
    onRestartRace: startNewRace,
    onSelectQuality: (q) => applyQuality(q),
  });

  applyQuality('medium');
  menus.updateFromSnapshot(raceManager.getSnapshot());

  // Input Handling
  const keys = new Set<string>();
  let cameraModeIdx = 0;

  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'KeyC') {
      cameraModeIdx = (cameraModeIdx + 1) % CAMERA_MODES.length;
    } else if (e.code === 'KeyR' && raceManager.phase === 'racing') {
      resetCarToTrack(carStates[0], spline);
      snapCamToPlayer();
    } else if (e.code === 'KeyF') {
      hud.toggleFps();
    } else if (e.code === 'Escape') {
      if (raceManager.phase === 'racing') {
        raceManager.phase = 'paused';
        soundEngine.setMuted(true);
        menus.updateFromSnapshot(raceManager.getSnapshot());
      } else if (raceManager.phase === 'paused') {
        raceManager.phase = 'racing';
        soundEngine.setMuted(false);
        menus.updateFromSnapshot(raceManager.getSnapshot());
      }
    } else if (e.code === 'Enter' && raceManager.phase === 'menu') {
      startNewRace();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  window.addEventListener('resize', () => {
    const p = QUALITY_PRESETS[currentQuality];
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, p.dprCap));
    renderer.setSize(window.innerWidth, window.innerHeight);
    planarRefl.resize(window.innerWidth, window.innerHeight, p.planarScale);
    postProcess.resize(window.innerWidth, window.innerHeight);
  });

  const minimapEntries: MinimapEntry[] = [
    { state: carStates[0], color: '#fb7185', isPlayer: true },
    ...AI_OPPONENTS.map((cfg, i) => ({
      state: carStates[i + 1],
      color: cfg.dotColor,
      isPlayer: false,
    })),
  ];

  const hiddenInReflection: THREE.Object3D[] = [
    road.roadMesh,
    ...allRigs.map((r) => r.contactShadow),
  ];

  let lastTime = performance.now();
  let elapsedSec = 0;
  let fpsAccum = 0;
  let fpsFrames = 0;
  let firstCubeCaptured = false;
  let menuOrbitAngle = 0;

  function updateStartGantryLights(phase: string, countdownStep: number): void {
    scenery.startLightMaterials.forEach((mat, i) => {
      if (phase === 'countdown') {
        const litCount = countdownStep === 3 ? 2 : countdownStep === 2 ? 4 : 5;
        const active = i < litCount;
        mat.color.setHex(active ? 0xff1744 : 0x2a0a12);
        mat.emissive.setHex(0xff1744);
        mat.emissiveIntensity = active ? 6.0 : 0.1;
      } else {
        // Red lights turn completely OFF when the race starts ("lights out and away we go!")
        mat.color.setHex(0x18181b);
        mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0.0;
      }
    });
  }

  function computeAsphalt9CinematicCamera(progress: number): void {
    // Sweeps through all 4 grid cars along the Shibuya start line and settles behind player
    const p = carStates[0];
    const lead = carStates[1];
    const fwdX = Math.sin(p.heading);
    const fwdZ = Math.cos(p.heading);
    const rightX = -Math.cos(p.heading);
    const rightZ = Math.sin(p.heading);

    if (progress < 0.42) {
      // Shot 1: Low-angle front-three-quarter glide passing past the front row toward player
      const u = progress / 0.42;
      const startPos = new THREE.Vector3(
        lead.position.x + fwdX * 9.5 - rightX * 3.8,
        1.15,
        lead.position.z + fwdZ * 9.5 - rightZ * 3.8,
      );
      const endPos = new THREE.Vector3(
        p.position.x + fwdX * 5.2 + rightX * 4.4,
        1.45,
        p.position.z + fwdZ * 5.2 + rightZ * 4.4,
      );
      camPos.lerpVectors(startPos, endPos, u);
      camLook.set(
        THREE.MathUtils.lerp(lead.position.x, p.position.x, u),
        0.75,
        THREE.MathUtils.lerp(lead.position.z, p.position.z, u),
      );
      camera.fov = THREE.MathUtils.lerp(48, 54, u);
    } else if (progress < 0.76) {
      // Shot 2: Sweeping side-track crane panning up across the pack & gantry
      const u = (progress - 0.42) / 0.34;
      const arcAngle = THREE.MathUtils.lerp(0.65, -0.45, u);
      const radius = THREE.MathUtils.lerp(9.2, 7.2, u);
      camPos.set(
        p.position.x + Math.sin(p.heading + arcAngle) * radius,
        THREE.MathUtils.lerp(2.4, 3.6, u),
        p.position.z + Math.cos(p.heading + arcAngle) * radius,
      );
      camLook.set(
        p.position.x + fwdX * THREE.MathUtils.lerp(2.5, 8.5, u),
        1.05,
        p.position.z + fwdZ * THREE.MathUtils.lerp(2.5, 8.5, u),
      );
      camera.fov = THREE.MathUtils.lerp(54, 58, u);
    } else {
      // Shot 3: Smooth lock-in right behind the player car before GO!
      const u = THREE.MathUtils.smoothstep(progress, 0.76, 1.0);
      const startPos = new THREE.Vector3(
        p.position.x - fwdX * 5.8 - rightX * 3.2,
        3.5,
        p.position.z - fwdZ * 5.8 - rightZ * 3.2,
      );
      const chasePos = new THREE.Vector3(
        p.position.x - fwdX * 7.6,
        2.95,
        p.position.z - fwdZ * 7.6,
      );
      camPos.lerpVectors(startPos, chasePos, u);
      camLook.set(p.position.x + fwdX * 9.5, 1.1, p.position.z + fwdZ * 9.5);
      camera.fov = THREE.MathUtils.lerp(58, 60, u);
    }
    camera.updateProjectionMatrix();
  }

  function animate(now: number): void {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (raceManager.phase !== 'paused') {
      elapsedSec += dt;
    }
    planarRefl.updateTime(elapsedSec);

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      hud.setFpsText(Math.round(fpsFrames / fpsAccum), currentQuality);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    const playerState = carStates[0];

    raceManager.update(dt, carStates, {
      onCountdownBeep: (isGo) => soundEngine.playCountdownBeep(isGo),
      onLapComplete: (isFinish) => soundEngine.playLapChime(isFinish),
    });

    const snap = raceManager.getSnapshot();
    updateStartGantryLights(snap.phase, snap.countdownStep);

    let playerThrottle = 0;
    if (snap.phase === 'racing') {
      const throttle = keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0;
      const brake = keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0;
      let steer = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) steer += 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) steer -= 1;
      const drift = keys.has('Space');
      playerThrottle = throttle;

      const playerInput: CarInput = { throttle, brake, steer, drift };
      const { wallImpactSpeed, impactPoint } = stepCarPhysics(playerState, playerInput, spline, dt);
      if (wallImpactSpeed > 1.8) {
        soundEngine.playCrash(wallImpactSpeed);
        shakeTrauma = Math.min(1, shakeTrauma + wallImpactSpeed * 0.045);
        if (impactPoint) {
          sparks.emitBurst(impactPoint, playerState.velocity, 22);
        }
      }

      const playerTotalProg = raceManager.racers[0].totalProgress;
      for (let i = 0; i < AI_OPPONENTS.length; i++) {
        const aiState = carStates[i + 1];
        const aiInput = computeAIInput(
          aiState,
          AI_OPPONENTS[i],
          carStates,
          spline,
          playerTotalProg,
          raceManager.racers[i + 1].totalProgress,
        );
        const aiHit = stepCarPhysics(aiState, aiInput, spline, dt);
        if (aiHit.wallImpactSpeed > 3.5 && aiHit.impactPoint) {
          sparks.emitBurst(aiHit.impactPoint, aiState.velocity, 12);
        }
      }

      const carCol = resolveCarCollisions(carStates);
      if (carCol.playerImpactSpeed > 1.8) {
        soundEngine.playCrash(carCol.playerImpactSpeed);
        shakeTrauma = Math.min(1, shakeTrauma + carCol.playerImpactSpeed * 0.05);
      }
      for (const pt of carCol.impactPoints) {
        sparks.emitBurst(pt, playerState.velocity, 18);
      }

      // Emit continuous smooth rear tire skid ribbons + drift smoke while sliding/drifting/braking
      for (let i = 0; i < carStates.length; i++) {
        const cs = carStates[i];
        const sliding =
          cs.isDrifting ||
          (Math.abs(cs.slipAngle) > 0.12 && Math.abs(cs.speed) > 9) ||
          (cs.isBraking && Math.abs(cs.speed) > 15);
        if (sliding) {
          tireMarks.emitCarSkid(i, cs.position, cs.heading, 0.84, 1.3, cs.isDrifting);
        } else {
          tireMarks.endCarSkid(i);
        }
      }
    } else if (snap.phase === 'finished') {
      for (let i = 0; i < carStates.length; i++) {
        stepCarPhysics(carStates[i], { throttle: 0, brake: 0.2, steer: 0, drift: false }, spline, dt);
      }
    }

    for (let i = 0; i < carStates.length; i++) {
      updateCarVisuals(allRigs[i], carStates[i]);
      minimapEntries[i].state = carStates[i];
    }

    if (snap.phase !== 'paused') {
      scenery.update(dt, playerState.position, playerState.lapProgress);
      envSystem.update(dt, playerState.lapProgress);
      sparks.update(dt);
      tireMarks.updateSmoke(dt, camera.position);
    }
    shadowCtrl.update(playerState.position);

    // Update 2 nearest warm streetlamp point lights
    const lampPositions = scenery.lampLightPositions;
    if (lampPositions.length >= 2) {
      let idx1 = -1;
      let idx2 = -1;
      let d1 = Infinity;
      let d2 = Infinity;
      for (let i = 0; i < lampPositions.length; i++) {
        const d = lampPositions[i].distanceToSquared(playerState.position);
        if (d < d1) {
          d2 = d1;
          idx2 = idx1;
          d1 = d;
          idx1 = i;
        } else if (d < d2) {
          d2 = d;
          idx2 = i;
        }
      }
      lampPointLights[0].intensity = idx1 >= 0 && d1 < 55 * 55 ? 22 : 0;
      if (idx1 >= 0) lampPointLights[0].position.copy(lampPositions[idx1]);
      lampPointLights[1].intensity = idx2 >= 0 && d2 < 55 * 55 ? 22 : 0;
      if (idx2 >= 0) lampPointLights[1].position.copy(lampPositions[idx2]);
    }

    // Audio
    soundEngine.updateDriving(
      playerState.speed,
      playerThrottle,
      playerState.isDrifting,
      playerState.slipAngle,
      snap.phase === 'racing',
    );

    // Camera + Screen Shake
    const speedRatio = Math.min(1, Math.abs(playerState.speed) / 60);
    shakeTrauma = Math.max(0, shakeTrauma - dt * 2.4);

    if (snap.phase === 'menu') {
      menuOrbitAngle += dt * 0.22;
      const focus = carStates[1].position;
      camPos.set(
        focus.x + Math.cos(menuOrbitAngle) * 14,
        4.2,
        focus.z + Math.sin(menuOrbitAngle) * 14,
      );
      camLook.set(focus.x, 1.2, focus.z + 10);
      camera.fov = 58;
      camera.updateProjectionMatrix();
      camera.position.copy(camPos);
      camera.lookAt(camLook);
    } else if (snap.phase === 'countdown') {
      computeAsphalt9CinematicCamera(snap.countdownProgress);
      camera.position.copy(camPos);
      camera.lookAt(camLook);
    } else {
      const mode = CAMERA_MODES[cameraModeIdx];
      const fwdX = Math.sin(playerState.heading);
      const fwdZ = Math.cos(playerState.heading);
      const desiredPos = new THREE.Vector3();
      const desiredLook = new THREE.Vector3();

      if (mode === 'chase-far') {
        desiredPos.set(playerState.position.x - fwdX * 7.6, 2.95, playerState.position.z - fwdZ * 7.6);
        desiredLook.set(playerState.position.x + fwdX * 9.5, 1.1, playerState.position.z + fwdZ * 9.5);
        camera.fov = THREE.MathUtils.lerp(camera.fov, 60 + speedRatio * 14, dt * 6);
      } else if (mode === 'chase-close') {
        desiredPos.set(playerState.position.x - fwdX * 5.2, 2.1, playerState.position.z - fwdZ * 5.2);
        desiredLook.set(playerState.position.x + fwdX * 11, 1.0, playerState.position.z + fwdZ * 11);
        camera.fov = THREE.MathUtils.lerp(camera.fov, 64 + speedRatio * 14, dt * 6);
      } else if (mode === 'hood') {
        desiredPos.set(playerState.position.x + fwdX * 0.85, 1.28, playerState.position.z + fwdZ * 0.85);
        desiredLook.set(playerState.position.x + fwdX * 22, 1.05, playerState.position.z + fwdZ * 22);
        camera.fov = THREE.MathUtils.lerp(camera.fov, 68 + speedRatio * 12, dt * 8);
      } else {
        const rightX = -Math.cos(playerState.heading);
        const rightZ = Math.sin(playerState.heading);
        desiredPos.set(
          playerState.position.x - fwdX * 6.4 + rightX * 1.9,
          1.55,
          playerState.position.z - fwdZ * 6.4 + rightZ * 1.9,
        );
        desiredLook.set(playerState.position.x + fwdX * 8, 0.9, playerState.position.z + fwdZ * 8);
        camera.fov = THREE.MathUtils.lerp(camera.fov, 56 + speedRatio * 12, dt * 6);
      }
      camera.updateProjectionMatrix();

      if (mode === 'hood') {
        camPos.copy(desiredPos);
        camLook.copy(desiredLook);
      } else {
        camPos.lerp(desiredPos, 1 - Math.exp(-10 * dt));
        camLook.lerp(desiredLook, 1 - Math.exp(-14 * dt));
      }

      const shakeMag = shakeTrauma * shakeTrauma * 0.36;
      camera.position.set(
        camPos.x + (Math.random() - 0.5) * shakeMag,
        camPos.y + (Math.random() - 0.5) * shakeMag * 0.7,
        camPos.z + (Math.random() - 0.5) * shakeMag,
      );
      camera.lookAt(camLook);
    }
    camera.updateMatrixWorld();

    carProbe.update(renderer, scene, playerCarRig, playerState.position, !firstCubeCaptured);
    firstCubeCaptured = true;
    planarRefl.render(renderer, scene, camera, hiddenInReflection);

    postProcess.render(dt, snap.phase === 'racing' ? speedRatio : 0);

    hud.setVisible(snap.phase === 'countdown' || snap.phase === 'racing' || snap.phase === 'paused');
    if (snap.phase === 'countdown' || snap.phase === 'racing' || snap.phase === 'paused') {
      hud.update(snap, playerState, minimapEntries);
    }
    menus.updateFromSnapshot(snap);
  }

  requestAnimationFrame(animate);
}

void main();
