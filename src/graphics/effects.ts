import * as THREE from 'three';

function createTireTreadTexture(): THREE.CanvasTexture {
  const w = 64;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft feathered rubber edges across width (X) with dual tread grooves
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(10, 11, 15, 0)');
  grad.addColorStop(0.18, 'rgba(12, 13, 18, 0.78)');
  grad.addColorStop(0.36, 'rgba(12, 13, 18, 0.92)');
  grad.addColorStop(0.45, 'rgba(18, 20, 26, 0.35)'); // center tread groove
  grad.addColorStop(0.55, 'rgba(18, 20, 26, 0.35)');
  grad.addColorStop(0.64, 'rgba(12, 13, 18, 0.92)');
  grad.addColorStop(0.82, 'rgba(12, 13, 18, 0.78)');
  grad.addColorStop(1.0, 'rgba(10, 11, 15, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle longitudinal rubber grain
  ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  for (let y = 0; y < h; y += 8) {
    ctx.fillRect(14, y, 8, 4);
    ctx.fillRect(42, y + 4, 8, 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createSmokeTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(235, 238, 245, 0.55)');
  g.addColorStop(0.45, 'rgba(220, 224, 232, 0.28)');
  g.addColorStop(1, 'rgba(210, 214, 222, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface WheelRibbonTrack {
  active: boolean;
  prevX: number;
  prevZ: number;
  prevLx: number;
  prevLz: number;
  prevRx: number;
  prevRz: number;
  uvDist: number;
}

/**
 * Smooth continuous ribbon skid marks connected along each rear tire's actual
 * world trajectory (zero pixelated block stepping) plus soft tire smoke puffs.
 */
export class TireMarksSystem {
  private readonly maxSegments = 2400;
  private readonly positions: Float32Array;
  private readonly uvs: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private readonly mesh: THREE.Mesh;
  private segCursor = 0;

  private readonly tracks = new Map<number, [WheelRibbonTrack, WheelRibbonTrack]>();

  // Soft billowing drift tire smoke
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly smokeParticles: {
    active: boolean;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    maxLife: number;
    scale: number;
  }[] = [];
  private smokeCursor = 0;
  private readonly dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    // 6 vertices (2 triangles) per quad segment
    this.positions = new Float32Array(this.maxSegments * 6 * 3);
    this.uvs = new Float32Array(this.maxSegments * 6 * 2);

    this.geometry = new THREE.BufferGeometry();
    const posAttr = new THREE.BufferAttribute(this.positions, 3);
    posAttr.setUsage(THREE.DynamicDrawUsage);
    const uvAttr = new THREE.BufferAttribute(this.uvs, 2);
    uvAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', posAttr);
    this.geometry.setAttribute('uv', uvAttr);
    this.geometry.setDrawRange(0, 0);

    const mat = new THREE.MeshBasicMaterial({
      map: createTireTreadTexture(),
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      side: THREE.DoubleSide,
    });

    this.mesh = new THREE.Mesh(this.geometry, mat);
    this.mesh.frustumCulled = false;
    this.mesh.userData.noAO = true;
    scene.add(this.mesh);

    // Drift smoke InstancedMesh
    const maxSmoke = 140;
    const smokeGeo = new THREE.PlaneGeometry(1.1, 1.1);
    const smokeMat = new THREE.MeshBasicMaterial({
      map: createSmokeTexture(),
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, maxSmoke);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.userData.noAO = true;
    this.smokeMesh.count = 0;
    for (let i = 0; i < maxSmoke; i++) {
      this.smokeParticles.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.7,
        scale: 1,
      });
    }
    scene.add(this.smokeMesh);
  }

  private getTracks(carId: number): [WheelRibbonTrack, WheelRibbonTrack] {
    let pair = this.tracks.get(carId);
    if (!pair) {
      const empty = (): WheelRibbonTrack => ({
        active: false,
        prevX: 0,
        prevZ: 0,
        prevLx: 0,
        prevLz: 0,
        prevRx: 0,
        prevRz: 0,
        uvDist: 0,
      });
      pair = [empty(), empty()];
      this.tracks.set(carId, pair);
    }
    return pair;
  }

  endCarSkid(carId: number): void {
    const pair = this.tracks.get(carId);
    if (pair) {
      pair[0].active = false;
      pair[1].active = false;
    }
  }

  emitCarSkid(
    carId: number,
    pos: THREE.Vector3,
    heading: number,
    rearHalfTrack: number,
    rearAxleBack: number,
    emitSmoke: boolean,
  ): void {
    const fwdX = Math.sin(heading);
    const fwdZ = Math.cos(heading);
    const rightX = -Math.cos(heading);
    const rightZ = Math.sin(heading);
    const halfTireW = 0.165;

    const tracks = this.getTracks(carId);
    let wroteAny = false;

    for (let w = 0; w < 2; w++) {
      const side = w === 0 ? -1 : 1;
      const wx = pos.x - fwdX * rearAxleBack + rightX * side * rearHalfTrack;
      const wz = pos.z - fwdZ * rearAxleBack + rightZ * side * rearHalfTrack;
      const tr = tracks[w];

      if (!tr.active) {
        tr.active = true;
        tr.prevX = wx;
        tr.prevZ = wz;
        tr.prevLx = wx - rightX * halfTireW;
        tr.prevLz = wz - rightZ * halfTireW;
        tr.prevRx = wx + rightX * halfTireW;
        tr.prevRz = wz + rightZ * halfTireW;
        continue;
      }

      const dx = wx - tr.prevX;
      const dz = wz - tr.prevZ;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.22) continue;

      if (dist > 6.0) {
        // Car teleported/reset: break ribbon cleanly
        tr.prevX = wx;
        tr.prevZ = wz;
        tr.prevLx = wx - rightX * halfTireW;
        tr.prevLz = wz - rightZ * halfTireW;
        tr.prevRx = wx + rightX * halfTireW;
        tr.prevRz = wz + rightZ * halfTireW;
        continue;
      }

      // Perpendicular to actual tire travel vector for seamless curve tangency
      const nx = -dz / dist;
      const nz = dx / dist;
      const currLx = wx - nx * halfTireW;
      const currLz = wz - nz * halfTireW;
      const currRx = wx + nx * halfTireW;
      const currRz = wz + nz * halfTireW;

      const u0 = tr.uvDist;
      const u1 = tr.uvDist + dist * 0.5;
      tr.uvDist = u1;

      const baseV = this.segCursor * 18;
      const baseUv = this.segCursor * 12;
      const y = 0.014;

      // Tri 1: prevL, prevR, currL
      this.positions[baseV + 0] = tr.prevLx;
      this.positions[baseV + 1] = y;
      this.positions[baseV + 2] = tr.prevLz;
      this.positions[baseV + 3] = tr.prevRx;
      this.positions[baseV + 4] = y;
      this.positions[baseV + 5] = tr.prevRz;
      this.positions[baseV + 6] = currLx;
      this.positions[baseV + 7] = y;
      this.positions[baseV + 8] = currLz;

      // Tri 2: prevR, currR, currL
      this.positions[baseV + 9] = tr.prevRx;
      this.positions[baseV + 10] = y;
      this.positions[baseV + 11] = tr.prevRz;
      this.positions[baseV + 12] = currRx;
      this.positions[baseV + 13] = y;
      this.positions[baseV + 14] = currRz;
      this.positions[baseV + 15] = currLx;
      this.positions[baseV + 16] = y;
      this.positions[baseV + 17] = currLz;

      this.uvs[baseUv + 0] = 0;
      this.uvs[baseUv + 1] = u0;
      this.uvs[baseUv + 2] = 1;
      this.uvs[baseUv + 3] = u0;
      this.uvs[baseUv + 4] = 0;
      this.uvs[baseUv + 5] = u1;
      this.uvs[baseUv + 6] = 1;
      this.uvs[baseUv + 7] = u0;
      this.uvs[baseUv + 8] = 1;
      this.uvs[baseUv + 9] = u1;
      this.uvs[baseUv + 10] = 0;
      this.uvs[baseUv + 11] = u1;

      this.segCursor = (this.segCursor + 1) % this.maxSegments;
      wroteAny = true;

      tr.prevX = wx;
      tr.prevZ = wz;
      tr.prevLx = currLx;
      tr.prevLz = currLz;
      tr.prevRx = currRx;
      tr.prevRz = currRz;

      if (emitSmoke && Math.random() < 0.45) {
        const sp = this.smokeParticles[this.smokeCursor];
        this.smokeCursor = (this.smokeCursor + 1) % this.smokeParticles.length;
        sp.active = true;
        sp.x = wx + (Math.random() - 0.5) * 0.25;
        sp.y = 0.24;
        sp.z = wz + (Math.random() - 0.5) * 0.25;
        sp.vx = (Math.random() - 0.5) * 1.4;
        sp.vy = 0.9 + Math.random() * 1.1;
        sp.vz = (Math.random() - 0.5) * 1.4;
        sp.life = 0;
        sp.maxLife = 0.55 + Math.random() * 0.35;
        sp.scale = 0.55 + Math.random() * 0.45;
      }
    }

    if (wroteAny) {
      const currentDraw = this.geometry.drawRange.count;
      const needed = Math.min(this.maxSegments * 6, Math.max(currentDraw, this.segCursor * 6));
      this.geometry.setDrawRange(0, needed);
      (this.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      (this.geometry.attributes.uv as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  updateSmoke(dt: number, cameraPos: THREE.Vector3): void {
    let visibleCount = 0;
    for (let i = 0; i < this.smokeParticles.length; i++) {
      const p = this.smokeParticles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.life / p.maxLife;
      const s = p.scale * (0.7 + t * 1.8) * (1 - t * 0.4);
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.lookAt(cameraPos);
      this.dummy.scale.setScalar(Math.max(0.05, s));
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(visibleCount++, this.dummy.matrix);
    }
    this.smokeMesh.count = visibleCount;
    if (visibleCount > 0) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
    }
  }

  clear(): void {
    this.segCursor = 0;
    this.geometry.setDrawRange(0, 0);
    this.tracks.clear();
    this.smokeParticles.forEach((p) => (p.active = false));
    this.smokeMesh.count = 0;
  }
}

interface SparkParticle {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

/**
 * Instanced HDR metallic sparks bursting from wall and car-to-car impacts.
 */
export class SparksSystem {
  private readonly mesh: THREE.InstancedMesh;
  private readonly particles: SparkParticle[] = [];
  private readonly dummy = new THREE.Object3D();
  private cursor = 0;

  constructor(scene: THREE.Scene, maxParticles = 240) {
    const geo = new THREE.BoxGeometry(0.05, 0.05, 0.34);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffa62b,
      emissiveIntensity: 6.5,
      roughness: 0.2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, maxParticles);
    this.mesh.frustumCulled = false;
    this.mesh.userData.noAO = true;
    this.mesh.count = 0;

    for (let i = 0; i < maxParticles; i++) {
      this.particles.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.4,
      });
    }
    scene.add(this.mesh);
  }

  emitBurst(origin: THREE.Vector3, baseVel: THREE.Vector3, count = 22): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.cursor];
      this.cursor = (this.cursor + 1) % this.particles.length;

      p.active = true;
      p.pos.copy(origin);
      p.pos.x += (Math.random() - 0.5) * 0.4;
      p.pos.y += Math.random() * 0.3;
      p.pos.z += (Math.random() - 0.5) * 0.4;

      p.vel.set(
        baseVel.x * 0.35 + (Math.random() - 0.5) * 14,
        2.5 + Math.random() * 7.5,
        baseVel.z * 0.35 + (Math.random() - 0.5) * 14,
      );
      p.life = 0;
      p.maxLife = 0.28 + Math.random() * 0.32;
    }
  }

  update(dt: number): void {
    let visibleCount = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i];
      if (!p.active) continue;

      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }

      p.vel.y -= 18 * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.04) {
        p.pos.y = 0.04;
        p.vel.y = Math.abs(p.vel.y) * 0.45;
        p.vel.x *= 0.8;
        p.vel.z *= 0.8;
      }

      const scale = 1 - p.life / p.maxLife;
      this.dummy.position.copy(p.pos);
      this.dummy.lookAt(
        p.pos.x + p.vel.x,
        p.pos.y + p.vel.y,
        p.pos.z + p.vel.z,
      );
      this.dummy.scale.set(scale, scale, 0.7 + scale * 0.8);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(visibleCount++, this.dummy.matrix);
    }

    this.mesh.count = visibleCount;
    if (visibleCount > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
