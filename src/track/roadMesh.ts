import * as THREE from 'three';
import { BARRIER_HALF_WIDTH, ROAD_WIDTH, SHOULDER_WIDTH, TrackSpline } from './spline';

function createRoadMarkingsCanvas(): HTMLCanvasElement {
  const width = 512;
  const height = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = width;
  colorCanvas.height = height;
  const ctx = colorCanvas.getContext('2d')!;

  // Dark damp asphalt base (enhanced once CC0 asphalt_diff loads)
  ctx.fillStyle = '#23262f';
  ctx.fillRect(0, 0, width, height);

  for (let i = 0; i < 14000; i++) {
    const x = Math.random() * width;
    const y = Math.random() * height;
    const v = 26 + Math.floor(Math.random() * 22);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
    ctx.fillRect(x, y, 2, 2);
  }

  paintRoadLines(ctx, width, height);
  return colorCanvas;
}

function paintRoadLines(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const drawTrackStrip = (cx: number) => {
    const grad = ctx.createLinearGradient(cx - 32, 0, cx + 32, 0);
    grad.addColorStop(0, 'rgba(10,12,16,0)');
    grad.addColorStop(0.5, 'rgba(10,12,16,0.34)');
    grad.addColorStop(1, 'rgba(10,12,16,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - 32, 0, 64, height);
  };
  drawTrackStrip(width * 0.25);
  drawTrackStrip(width * 0.37);
  drawTrackStrip(width * 0.63);
  drawTrackStrip(width * 0.75);

  // Solid edge lines
  ctx.fillStyle = 'rgba(244, 244, 248, 0.88)';
  ctx.fillRect(20, 0, 8, height);
  ctx.fillRect(width - 28, 0, 8, height);

  // Dashed center line
  ctx.fillStyle = 'rgba(251, 191, 36, 0.88)';
  for (let y = 18; y < height; y += 64) {
    ctx.fillRect(width * 0.5 - 4, y, 8, 34);
  }
}

function createCurbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e11d48';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 64, 64, 64);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRibbonGeometry(
  spline: TrackSpline,
  innerOffset: number,
  outerOffset: number,
  yInner: number,
  yOuter: number,
  vRepeatPerMeter: number,
): THREE.BufferGeometry {
  const samples = spline.samples;
  const count = samples.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= count; i++) {
    const s = samples[i % count];
    const dist = i === count ? spline.totalLength : s.distance;
    const v = dist * vRepeatPerMeter;

    const p0x = s.point.x + s.right.x * innerOffset;
    const p0z = s.point.z + s.right.z * innerOffset;
    const p1x = s.point.x + s.right.x * outerOffset;
    const p1z = s.point.z + s.right.z * outerOffset;

    positions.push(p0x, yInner, p0z, p1x, yOuter, p1z);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, v, 1, v);
  }

  for (let i = 0; i < count; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface RoadBuildResult {
  group: THREE.Group;
  roadMesh: THREE.Mesh;
  roadMaterial: THREE.MeshStandardMaterial;
}

export function buildRoadMesh(spline: TrackSpline, maxAniso = 4): RoadBuildResult {
  const group = new THREE.Group();

  const roadCanvas = createRoadMarkingsCanvas();
  const map = new THREE.CanvasTexture(roadCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = Math.min(8, maxAniso);

  const roadMaterial = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.9,
    metalness: 0.02,
    envMapIntensity: 0.18,
    normalScale: new THREE.Vector2(0.95, 0.95),
  });

  // Load CC0 Poly Haven asphalt PBR textures asynchronously and composite markings cleanly
  const texLoader = new THREE.TextureLoader();
  const img = new Image();
  img.onload = () => {
    const ctx = roadCanvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, roadCanvas.width, roadCanvas.height);
    // Darken for rich wet after-rain asphalt contrast, then paint crisp road lines on top
    ctx.fillStyle = 'rgba(10, 12, 18, 0.62)';
    ctx.fillRect(0, 0, roadCanvas.width, roadCanvas.height);
    paintRoadLines(ctx, roadCanvas.width, roadCanvas.height);
    map.needsUpdate = true;
  };
  img.src = '/assets/asphalt_diff.jpg';

  texLoader.load('/assets/asphalt_nor.jpg', (nor) => {
    nor.wrapS = THREE.RepeatWrapping;
    nor.wrapT = THREE.RepeatWrapping;
    nor.anisotropy = Math.min(8, maxAniso);
    roadMaterial.normalMap = nor;
    roadMaterial.needsUpdate = true;
  });

  texLoader.load('/assets/asphalt_rough.jpg', (rough) => {
    rough.wrapS = THREE.RepeatWrapping;
    rough.wrapT = THREE.RepeatWrapping;
    rough.anisotropy = Math.min(8, maxAniso);
    roadMaterial.roughnessMap = rough;
    roadMaterial.roughness = 0.88;
    roadMaterial.needsUpdate = true;
  });

  const roadGeo = createRibbonGeometry(
    spline,
    -ROAD_WIDTH * 0.5,
    ROAD_WIDTH * 0.5,
    0,
    0,
    1 / 12,
  );
  const roadMesh = new THREE.Mesh(roadGeo, roadMaterial);
  roadMesh.receiveShadow = true;
  roadMesh.name = 'RoadSurface';
  group.add(roadMesh);

  // Curbs on left (-X) and right (+X) edges
  const curbTex = createCurbTexture();
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbTex,
    roughness: 0.65,
    metalness: 0.05,
  });

  const leftCurbGeo = createRibbonGeometry(
    spline,
    -ROAD_WIDTH * 0.5 - SHOULDER_WIDTH * 0.55,
    -ROAD_WIDTH * 0.5,
    0.04,
    0.01,
    1 / 4,
  );
  const rightCurbGeo = createRibbonGeometry(
    spline,
    ROAD_WIDTH * 0.5,
    ROAD_WIDTH * 0.5 + SHOULDER_WIDTH * 0.55,
    0.01,
    0.04,
    1 / 4,
  );
  const leftCurb = new THREE.Mesh(leftCurbGeo, curbMat);
  const rightCurb = new THREE.Mesh(rightCurbGeo, curbMat);
  leftCurb.receiveShadow = true;
  rightCurb.receiveShadow = true;
  group.add(leftCurb, rightCurb);

  // Start / Finish checkerboard strip across road at s = 0
  const startSample = spline.samples[0];
  const checkerCanvas = document.createElement('canvas');
  checkerCanvas.width = 256;
  checkerCanvas.height = 64;
  const cctx = checkerCanvas.getContext('2d')!;
  const sq = 16;
  for (let y = 0; y < 64; y += sq) {
    for (let x = 0; x < 256; x += sq) {
      cctx.fillStyle = (x / sq + y / sq) % 2 === 0 ? '#ffffff' : '#111827';
      cctx.fillRect(x, y, sq, sq);
    }
  }
  const checkerTex = new THREE.CanvasTexture(checkerCanvas);
  checkerTex.colorSpace = THREE.SRGBColorSpace;
  const startLine = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_WIDTH - 0.6, 3.2),
    new THREE.MeshStandardMaterial({ map: checkerTex, roughness: 0.5 }),
  );
  startLine.rotation.order = 'YXZ';
  startLine.rotation.y = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  startLine.rotation.x = -Math.PI / 2;
  startLine.position.set(startSample.point.x, 0.012, startSample.point.z);
  startLine.receiveShadow = true;
  group.add(startLine);

  // Metallic guardrail barriers along both sides
  const railMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    metalness: 0.52,
    roughness: 0.42,
    side: THREE.DoubleSide,
  });
  const postMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    metalness: 0.6,
    roughness: 0.45,
  });

  const leftRailGeo = createRibbonGeometry(
    spline,
    -BARRIER_HALF_WIDTH - 0.14,
    -BARRIER_HALF_WIDTH + 0.04,
    0.72,
    0.58,
    1 / 5,
  );
  const rightRailGeo = createRibbonGeometry(
    spline,
    BARRIER_HALF_WIDTH - 0.04,
    BARRIER_HALF_WIDTH + 0.14,
    0.58,
    0.72,
    1 / 5,
  );
  const leftRail = new THREE.Mesh(leftRailGeo, railMat);
  const rightRail = new THREE.Mesh(rightRailGeo, railMat);
  leftRail.castShadow = true;
  rightRail.castShadow = true;
  leftRail.receiveShadow = true;
  rightRail.receiveShadow = true;
  group.add(leftRail, rightRail);

  // Instanced guardrail posts every ~8 meters
  const postSpacing = 8;
  const numStations = Math.floor(spline.totalLength / postSpacing);
  const postGeo = new THREE.BoxGeometry(0.14, 0.85, 0.14);
  const posts = new THREE.InstancedMesh(postGeo, postMat, numStations * 2);
  posts.castShadow = true;
  posts.receiveShadow = true;

  const dummy = new THREE.Object3D();
  let instanceIdx = 0;
  for (let i = 0; i < numStations; i++) {
    const sample = spline.getSampleAtProgress(i / numStations);
    const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
    for (const side of [-1, 1]) {
      const offset = side * (BARRIER_HALF_WIDTH + 0.12);
      dummy.position.set(
        sample.point.x + sample.right.x * offset,
        0.425,
        sample.point.z + sample.right.z * offset,
      );
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      posts.setMatrixAt(instanceIdx++, dummy.matrix);
    }
  }
  posts.instanceMatrix.needsUpdate = true;
  group.add(posts);

  return { group, roadMesh, roadMaterial };
}
