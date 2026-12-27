import * as THREE from 'three';
import './style.css';
import { QUALITY_PRESETS } from './config/quality';
import { setupGoldenHourEnvironment } from './graphics/environment';
import { SunShadowController } from './graphics/shadows';
import { PlanarReflectionSystem } from './graphics/planarReflection';
import { CarReflectionProbe } from './graphics/carReflections';
import { PostProcessPipeline } from './graphics/postprocess';
import { createCircuitSpline } from './track/spline';
import { buildRoadMesh } from './track/roadMesh';
import { buildJapaneseScenery } from './track/zones';
import { CarVisualRig, createSportsCoupe, updateCarVisuals } from './vehicles/carModel';
import { createInitialCarState, resetCarToTrack, stepCarPhysics } from './vehicles/physics';
import { AI_OPPONENTS, computeAIInput, resolveCarCollisions } from './vehicles/aiDriver';
import { RaceManager } from './game/raceManager';
import { SoundEngine } from './audio/soundEngine';
import { MinimapEntry, RaceHUD } from './ui/hud';
import { RaceMenus } from './ui/menus';
import { CameraMode, CarInput, CarState, QualityLevel } from './types';

const CAMERA_MODES: CameraMode[] = ['chase-far', 'chase-close', 'hood', 'cinematic'];

function main(): void {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root')!;

  let currentQuality: QualityLevel = 'medium';
  const initialPreset = QUALITY_PRESETS[currentQuality];

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, initialPreset.dprCap));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.72;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.2, 2400);

  // Track & Japanese Scenery
  const spline = createCircuitSpline();
  const road = buildRoadMesh(spline);
  scene.add(road.group);

  const scenery = buildJapaneseScenery(spline);
  scene.add(scenery.group);

  // Vehicles: Player (index 0) + 3 AI Opponents (indices 1..3)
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
    carStates = gridSlots.map((slot) =>
      createInitialCarState(spline, slot.lateral, spline.totalLength - slot.distBack),
    );
    carStates.forEach((st, i) => updateCarVisuals(allRigs[i], st));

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

  // Phase C Graphics Systems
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

  const startNewRace = () => {
    soundEngine.unlock();
    soundEngine.setMuted(false);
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
  let fpsAccum = 0;
  let fpsFrames = 0;
  let firstCubeCaptured = false;
  let menuOrbitAngle = 0;

  function updateStartGantryLights(phase: string, countdownStep: number): void {
    scenery.startLightMaterials.forEach((mat, i) => {
      if (phase === 'countdown') {
        const litCount = 4 - countdownStep; // 3 -> 1 light, 2 -> 3 lights, 1 -> 5 lights
        const active = i < (litCount === 1 ? 2 : litCount === 2 ? 4 : 5);
        mat.emissive.setHex(0xff1744);
        mat.emissiveIntensity = active ? 4.8 : 0.15;
      } else if (phase === 'racing') {
        mat.emissive.setHex(0x22c55e);
        mat.emissiveIntensity = 1.6;
      } else {
        mat.emissive.setHex(0xff1744);
        mat.emissiveIntensity = 0.25;
      }
    });
  }

  function animate(now: number): void {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    // FPS tracking
    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      hud.setFpsText(Math.round(fpsFrames / fpsAccum), currentQuality);
      fpsAccum = 0;
      fpsFrames = 0;
    }

    const playerState = carStates[0];

    // Step race manager
    raceManager.update(dt, carStates, {
      onCountdownBeep: (isGo) => soundEngine.playCountdownBeep(isGo),
      onLapComplete: (isFinish) => soundEngine.playLapChime(isFinish),
    });

    const snap = raceManager.getSnapshot();
    updateStartGantryLights(snap.phase, snap.countdownStep);

    // Step Physics & AI when racing (or gentle coast on finish)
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
      const { wallImpactSpeed } = stepCarPhysics(playerState, playerInput, spline, dt);
      if (wallImpactSpeed > 3.5) {
        soundEngine.playCrash(wallImpactSpeed);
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
        stepCarPhysics(aiState, aiInput, spline, dt);
      }

      const carImpact = resolveCarCollisions(carStates);
      if (carImpact > 3.5) {
        soundEngine.playCrash(carImpact);
      }
    } else if (snap.phase === 'finished') {
      // Gentle AI coast on finish
      for (let i = 0; i < carStates.length; i++) {
        stepCarPhysics(carStates[i], { throttle: 0, brake: 0.2, steer: 0, drift: false }, spline, dt);
      }
    }

    // Update car visuals & minimap refs
    for (let i = 0; i < carStates.length; i++) {
      updateCarVisuals(allRigs[i], carStates[i]);
      minimapEntries[i].state = carStates[i];
    }

    // Update falling petals & shadows
    if (snap.phase !== 'paused') {
      scenery.update(dt, playerState.position, playerState.lapProgress);
    }
    shadowCtrl.update(playerState.position);

    // Update Audio
    soundEngine.updateDriving(
      playerState.speed,
      playerThrottle,
      playerState.isDrifting,
      playerState.slipAngle,
      snap.phase === 'racing',
    );

    // Update Camera
    const speedRatio = Math.min(1, Math.abs(playerState.speed) / 58);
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
      camera.position.copy(camPos);
      camera.lookAt(camLook);
    }
    camera.updateMatrixWorld();

    // Update live CubeCamera reflections & planar road reflections
    carProbe.update(renderer, scene, playerCarRig, playerState.position, !firstCubeCaptured);
    firstCubeCaptured = true;
    planarRefl.render(renderer, scene, camera, hiddenInReflection);

    // Render scene + Bloom + ACES + Speed lines
    postProcess.render(dt, snap.phase === 'racing' ? speedRatio : 0);

    // Update HUD & Overlays
    hud.setVisible(snap.phase === 'countdown' || snap.phase === 'racing' || snap.phase === 'paused');
    if (snap.phase === 'countdown' || snap.phase === 'racing' || snap.phase === 'paused') {
      hud.update(snap, playerState, minimapEntries);
    }
    menus.updateFromSnapshot(snap);
  }

  requestAnimationFrame(animate);
}

main();
