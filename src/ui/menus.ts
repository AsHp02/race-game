import { RaceSnapshot, TOTAL_LAPS, formatTimeMs } from '../game/raceManager';
import { QualityLevel } from '../types';

export interface MenuCallbacks {
  onStartRace(): void;
  onResumeRace(): void;
  onRestartRace(): void;
  onSelectQuality(level: QualityLevel): void;
}

export class RaceMenus {
  private readonly root: HTMLElement;
  private readonly startOverlay: HTMLElement;
  private readonly countdownOverlay: HTMLElement;
  private readonly pauseOverlay: HTMLElement;
  private readonly finishOverlay: HTMLElement;

  constructor(hudRoot: HTMLElement, callbacks: MenuCallbacks) {
    this.root = document.createElement('div');
    this.root.id = 'menu-overlays';
    this.root.innerHTML = `
      <!-- Start Menu -->
      <div id="start-overlay" class="overlay-backdrop">
        <div class="menu-card">
          <div class="menu-eyebrow">GOLDEN HOUR GP // JAPAN</div>
          <h1 class="menu-title">KAZE CIRCUIT</h1>
          <p class="menu-sub">3-lap arcade street & mountain circuit through neon Shibuya, sakura avenues, vermilion torii gates, and Lake Fuji.</p>

          <div class="menu-best-box">
            <span>BEST LAP RECORD</span>
            <strong id="menu-best-lap">--:--.--</strong>
          </div>

          <div class="quality-row">
            <span>GRAPHICS QUALITY</span>
            <div class="quality-pills" data-group="start">
              <button class="q-pill" data-q="low">Low</button>
              <button class="q-pill active" data-q="medium">Medium</button>
              <button class="q-pill" data-q="high">High</button>
            </div>
          </div>

          <div class="menu-controls-grid">
            <div><span class="kbd">W</span>/<span class="kbd">↑</span> Accelerate</div>
            <div><span class="kbd">S</span>/<span class="kbd">↓</span> Brake / Reverse</div>
            <div><span class="kbd">A</span><span class="kbd">D</span>/<span class="kbd">←</span><span class="kbd">→</span> Steer</div>
            <div><span class="kbd">Space</span> Drift</div>
            <div><span class="kbd">C</span> Camera &nbsp; <span class="kbd">R</span> Reset</div>
            <div><span class="kbd">Esc</span> Pause &nbsp; <span class="kbd">F</span> FPS</div>
          </div>

          <button id="btn-start-race" class="primary-btn">START RACE</button>
        </div>
      </div>

      <!-- Countdown Overlay -->
      <div id="countdown-overlay" class="countdown-banner" style="display:none;">
        <div class="start-lights-bar">
          <span class="signal-light" data-idx="0"></span>
          <span class="signal-light" data-idx="1"></span>
          <span class="signal-light" data-idx="2"></span>
          <span class="signal-light" data-idx="3"></span>
          <span class="signal-light" data-idx="4"></span>
        </div>
        <span id="countdown-text">3</span>
      </div>

      <!-- Pause Menu -->
      <div id="pause-overlay" class="overlay-backdrop" style="display:none;">
        <div class="menu-card compact">
          <div class="menu-eyebrow">RACE PAUSED</div>
          <h2 class="menu-title small">PAUSED</h2>
          <div class="quality-row">
            <span>GRAPHICS QUALITY</span>
            <div class="quality-pills" data-group="pause">
              <button class="q-pill" data-q="low">Low</button>
              <button class="q-pill active" data-q="medium">Medium</button>
              <button class="q-pill" data-q="high">High</button>
            </div>
          </div>
          <div class="btn-stack">
            <button id="btn-resume-race" class="primary-btn">RESUME RACE</button>
            <button id="btn-pause-restart" class="secondary-btn">RESTART RACE</button>
          </div>
        </div>
      </div>

      <!-- Finish Screen -->
      <div id="finish-overlay" class="overlay-backdrop" style="display:none;">
        <div class="menu-card">
          <div id="finish-eyebrow" class="menu-eyebrow">CHECKERED FLAG</div>
          <h2 id="finish-place" class="menu-title">1ST PLACE!</h2>
          <div id="finish-record-badge" class="record-badge" style="display:none;">NEW BEST LAP SAVED!</div>
          <div class="finish-stats">
            <div class="finish-stat"><span>TOTAL TIME</span><strong id="finish-total">--:--.--</strong></div>
            <div class="finish-stat"><span>BEST LAP</span><strong id="finish-best">--:--.--</strong></div>
          </div>
          <div id="finish-splits" class="finish-splits"></div>
          <button id="btn-finish-restart" class="primary-btn">RACE AGAIN</button>
        </div>
      </div>
    `;
    hudRoot.appendChild(this.root);

    this.startOverlay = this.root.querySelector('#start-overlay')!;
    this.countdownOverlay = this.root.querySelector('#countdown-overlay')!;
    this.pauseOverlay = this.root.querySelector('#pause-overlay')!;
    this.finishOverlay = this.root.querySelector('#finish-overlay')!;

    this.root.querySelector('#btn-start-race')!.addEventListener('click', () => callbacks.onStartRace());
    this.root.querySelector('#btn-resume-race')!.addEventListener('click', () => callbacks.onResumeRace());
    this.root.querySelector('#btn-pause-restart')!.addEventListener('click', () => callbacks.onRestartRace());
    this.root.querySelector('#btn-finish-restart')!.addEventListener('click', () => callbacks.onRestartRace());

    this.root.querySelectorAll<HTMLButtonElement>('.q-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.q as QualityLevel;
        this.syncQualityPills(q);
        callbacks.onSelectQuality(q);
      });
    });
  }

  syncQualityPills(level: QualityLevel): void {
    this.root.querySelectorAll<HTMLButtonElement>('.q-pill').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.q === level);
    });
  }

  updateFromSnapshot(snap: RaceSnapshot): void {
    this.startOverlay.style.display = snap.phase === 'menu' ? 'flex' : 'none';
    this.pauseOverlay.style.display = snap.phase === 'paused' ? 'flex' : 'none';
    this.finishOverlay.style.display = snap.phase === 'finished' ? 'flex' : 'none';

    if (snap.phase === 'menu') {
      this.root.querySelector('#menu-best-lap')!.textContent = formatTimeMs(snap.bestLapMs);
    }

    if (snap.phase === 'countdown') {
      this.countdownOverlay.style.display = 'flex';
      const cdText = this.root.querySelector<HTMLElement>('#countdown-text')!;
      cdText.textContent = String(snap.countdownStep);
      const subStep = (snap.countdownProgress * 3) % 1;
      const scale = 1.35 - subStep * 0.35;
      cdText.style.transform = `scale(${scale.toFixed(3)})`;

      // F1-style 5 red lights lighting sequentially (3->2 lights, 2->4 lights, 1->5 lights)
      const litCount = snap.countdownStep === 3 ? 2 : snap.countdownStep === 2 ? 4 : 5;
      this.countdownOverlay.querySelectorAll<HTMLElement>('.signal-light').forEach((el, idx) => {
        el.classList.toggle('lit', idx < litCount);
      });
    } else {
      this.countdownOverlay.style.display = 'none';
      this.countdownOverlay.querySelectorAll<HTMLElement>('.signal-light').forEach((el) => {
        el.classList.remove('lit');
      });
    }

    if (snap.phase === 'finished') {
      const eyebrow = this.root.querySelector('#finish-eyebrow')!;
      eyebrow.textContent = snap.endedEarlyByOpponents
        ? 'RACE OVER — ALL RIVALS FINISHED'
        : 'CHECKERED FLAG';

      const ord =
        snap.playerPosition === 1
          ? '1ST PLACE!'
          : snap.playerPosition === 2
            ? '2ND PLACE!'
            : snap.playerPosition === 3
              ? '3RD PLACE!'
              : `${snap.playerPosition}TH PLACE`;
      this.root.querySelector('#finish-place')!.textContent = ord;
      this.root.querySelector('#finish-total')!.textContent = formatTimeMs(snap.totalRaceMs);
      this.root.querySelector('#finish-best')!.textContent = formatTimeMs(snap.bestLapMs);

      const recBadge = this.root.querySelector<HTMLElement>('#finish-record-badge')!;
      recBadge.style.display = snap.isNewBestLap ? 'inline-block' : 'none';

      const splitsEl = this.root.querySelector('#finish-splits')!;
      const rows: string[] = [];
      for (let i = 0; i < TOTAL_LAPS; i++) {
        const ms = i < snap.lapSplitsMs.length ? snap.lapSplitsMs[i] : null;
        const label = ms !== null ? formatTimeMs(ms) : 'DNF';
        rows.push(`<div><span>LAP ${i + 1}</span><strong>${label}</strong></div>`);
      }
      splitsEl.innerHTML = rows.join('');
    }
  }
}
