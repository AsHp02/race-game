import { TOTAL_LAPS, RaceSnapshot, formatTimeMs } from '../game/raceManager';
import { TrackSpline, getZoneAtProgress } from '../track/spline';
import { CarState, QualityLevel } from '../types';

export interface MinimapEntry {
  state: CarState;
  color: string;
  isPlayer: boolean;
}

function ordinal(n: number): string {
  if (n === 1) return '1ST';
  if (n === 2) return '2ND';
  if (n === 3) return '3RD';
  return `${n}TH`;
}

export class RaceHUD {
  private readonly container: HTMLElement;
  private readonly speedEl: HTMLElement;
  private readonly rpmFillEl: HTMLElement;
  private readonly driftEl: HTMLElement;
  private readonly zoneEl: HTMLElement;
  private readonly posEl: HTMLElement;
  private readonly lapEl: HTMLElement;
  private readonly curTimeEl: HTMLElement;
  private readonly bestTimeEl: HTMLElement;
  private readonly fpsEl: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly minimapCanvas: HTMLCanvasElement;
  private readonly minimapCtx: CanvasRenderingContext2D;

  private readonly mapPoints: { x: number; y: number }[] = [];
  private mapMinX = 0;
  private mapMinZ = 0;
  private mapScale = 1;
  private mapPadX = 0;
  private mapPadY = 0;

  private showFps = true;

  constructor(root: HTMLElement, spline: TrackSpline) {
    this.container = document.createElement('div');
    this.container.id = 'race-hud';
    this.container.innerHTML = `
      <div class="hud-panel hud-top-left">
        <div id="hud-zone" class="hud-zone">SHIBUYA NEON EXPRESS</div>
        <div class="hud-race-stats">
          <div class="stat-block">
            <span class="stat-label">POS</span>
            <span id="hud-pos" class="stat-val">1ST<small>/4</small></span>
          </div>
          <div class="stat-block">
            <span class="stat-label">LAP</span>
            <span id="hud-lap" class="stat-val">1<small>/${TOTAL_LAPS}</small></span>
          </div>
        </div>
      </div>

      <div class="hud-panel hud-top-center">
        <div class="time-row">
          <span class="stat-label">LAP TIME</span>
          <span id="hud-cur-time" class="time-val">00:00.00</span>
        </div>
        <div class="time-row">
          <span class="stat-label">BEST LAP</span>
          <span id="hud-best-time" class="time-val best">--:--.--</span>
        </div>
      </div>

      <div id="hud-fps" class="hud-panel hud-top-right">FPS: 60 | Medium</div>

      <div id="hud-toast" class="hud-toast"></div>

      <div class="hud-panel hud-bottom-left">
        <canvas id="minimap-canvas" width="144" height="144"></canvas>
      </div>

      <div class="hud-panel hud-bottom-right">
        <div id="hud-speed" class="speed-value">0</div>
        <div class="speed-unit">KM/H</div>
        <div class="rpm-bar"><div id="hud-rpm-fill" class="rpm-fill"></div></div>
        <div id="hud-drift" class="drift-badge">DRIFT</div>
      </div>
    `;
    root.appendChild(this.container);

    this.speedEl = this.container.querySelector('#hud-speed')!;
    this.rpmFillEl = this.container.querySelector('#hud-rpm-fill')!;
    this.driftEl = this.container.querySelector('#hud-drift')!;
    this.zoneEl = this.container.querySelector('#hud-zone')!;
    this.posEl = this.container.querySelector('#hud-pos')!;
    this.lapEl = this.container.querySelector('#hud-lap')!;
    this.curTimeEl = this.container.querySelector('#hud-cur-time')!;
    this.bestTimeEl = this.container.querySelector('#hud-best-time')!;
    this.fpsEl = this.container.querySelector('#hud-fps')!;
    this.toastEl = this.container.querySelector('#hud-toast')!;
    this.minimapCanvas = this.container.querySelector('#minimap-canvas')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    this.buildMinimapTransform(spline);
  }

  private buildMinimapTransform(spline: TrackSpline): void {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i < spline.samples.length; i += 8) {
      const p = spline.samples[i].point;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const size = 144;
    const margin = 16;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    this.mapScale = (size - margin * 2) / Math.max(spanX, spanZ);
    this.mapMinX = minX;
    this.mapMinZ = minZ;
    this.mapPadX = (size - spanX * this.mapScale) * 0.5;
    this.mapPadY = (size - spanZ * this.mapScale) * 0.5;

    for (let i = 0; i < spline.samples.length; i += 8) {
      const p = spline.samples[i].point;
      this.mapPoints.push(this.worldToMap(p.x, p.z));
    }
  }

  private worldToMap(wx: number, wz: number): { x: number; y: number } {
    return {
      x: this.mapPadX + (wx - this.mapMinX) * this.mapScale,
      y: this.mapPadY + (wz - this.mapMinZ) * this.mapScale,
    };
  }

  setVisible(visible: boolean): void {
    this.container.style.display = visible ? 'block' : 'none';
  }

  toggleFps(): boolean {
    this.showFps = !this.showFps;
    this.fpsEl.style.display = this.showFps ? 'block' : 'none';
    return this.showFps;
  }

  setFpsText(fps: number, quality: QualityLevel): void {
    const label = quality.charAt(0).toUpperCase() + quality.slice(1);
    this.fpsEl.textContent = `FPS: ${fps} | ${label}`;
  }

  update(snapshot: RaceSnapshot, playerState: CarState, minimapCars: MinimapEntry[]): void {
    const kmh = Math.round(Math.abs(playerState.speed) * 3.6);
    this.speedEl.textContent = String(kmh);
    const speedPct = Math.min(100, Math.round((Math.abs(playerState.speed) / 58) * 100));
    this.rpmFillEl.style.width = `${speedPct}%`;
    this.driftEl.classList.toggle('active', playerState.isDrifting);

    this.zoneEl.textContent = getZoneAtProgress(playerState.lapProgress).label;
    this.posEl.innerHTML = `${ordinal(snapshot.playerPosition)}<small>/${snapshot.totalRacers}</small>`;
    this.lapEl.innerHTML = `${snapshot.playerLap}<small>/${TOTAL_LAPS}</small>`;
    this.curTimeEl.textContent = formatTimeMs(snapshot.currentLapMs);
    this.bestTimeEl.textContent = formatTimeMs(snapshot.bestLapMs);

    if (snapshot.toastText) {
      this.toastEl.textContent = snapshot.toastText;
      this.toastEl.classList.add('visible');
    } else {
      this.toastEl.classList.remove('visible');
    }

    this.drawMinimap(minimapCars);
  }

  private drawMinimap(cars: MinimapEntry[]): void {
    const ctx = this.minimapCtx;
    ctx.clearRect(0, 0, 144, 144);

    // Track outline
    ctx.beginPath();
    this.mapPoints.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    });
    ctx.closePath();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(248,250,252,0.75)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Start line dot
    if (this.mapPoints.length > 0) {
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(this.mapPoints[0].x - 3, this.mapPoints[0].y - 3, 6, 6);
    }

    // AI dots first, then player arrow on top
    for (const c of cars) {
      if (c.isPlayer) continue;
      const p = this.worldToMap(c.state.position.x, c.state.position.z);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = c.color;
      ctx.fill();
      ctx.strokeStyle = '#090b14';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    const player = cars.find((c) => c.isPlayer);
    if (player) {
      const p = this.worldToMap(player.state.position.x, player.state.position.z);
      const fwdX = Math.sin(player.state.heading);
      const fwdY = Math.cos(player.state.heading);
      const angle = Math.atan2(fwdY, fwdX);

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(7, 0);
      ctx.lineTo(-5, -4.5);
      ctx.lineTo(-2.5, 0);
      ctx.lineTo(-5, 4.5);
      ctx.closePath();
      ctx.fillStyle = '#fb7185';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.restore();
    }
  }
}
