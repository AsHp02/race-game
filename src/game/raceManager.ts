import { CarState } from '../types';

export type GamePhase = 'menu' | 'countdown' | 'racing' | 'paused' | 'finished';

export const TOTAL_LAPS = 3;
const BEST_LAP_STORAGE_KEY = 'kaze_circuit_best_lap_ms';

export interface RacerProgress {
  id: string;
  name: string;
  isPlayer: boolean;
  lap: number; // 1-based current lap
  sectorMask: number; // bitmask of sectors 0..3 visited in current lap
  lastT: number;
  totalProgress: number; // continuous lap + t for ranking
  finished: boolean;
  finishTimeMs: number;
}

export interface RaceSnapshot {
  phase: GamePhase;
  countdownStep: number; // 3, 2, 1, 0 (GO)
  countdownProgress: number; // 0..1 across pre-race cinematic
  playerLap: number;
  playerPosition: number; // 1..4
  totalRacers: number;
  currentLapMs: number;
  bestLapMs: number | null;
  totalRaceMs: number;
  lapSplitsMs: number[];
  isNewBestLap: boolean;
  endedEarlyByOpponents: boolean;
  toastText: string;
}

export function loadBestLapMs(): number | null {
  try {
    const raw = localStorage.getItem(BEST_LAP_STORAGE_KEY);
    if (!raw) return null;
    const val = Number(raw);
    return Number.isFinite(val) && val > 1000 ? val : null;
  } catch {
    return null;
  }
}

function saveBestLapMs(ms: number): void {
  try {
    localStorage.setItem(BEST_LAP_STORAGE_KEY, String(Math.round(ms)));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function formatTimeMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '--:--.--';
  const totalCentis = Math.max(0, Math.floor(ms / 10));
  const centis = totalCentis % 100;
  const totalSecs = Math.floor(totalCentis / 100);
  const secs = totalSecs % 60;
  const mins = Math.floor(totalSecs / 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

export class RaceManager {
  phase: GamePhase = 'menu';
  countdownTimer = 0;
  lastCountdownBeep = -1;

  racers: RacerProgress[] = [];
  bestLapMs: number | null = loadBestLapMs();
  isNewBestLap = false;

  raceElapsedMs = 0;
  currentLapStartMs = 0;
  lapSplitsMs: number[] = [];
  endedEarlyByOpponents = false;

  private toastText = '';
  private toastTimer = 0;

  initGrid(racerDefs: { id: string; name: string; isPlayer: boolean; initialT: number }[]): void {
    this.racers = racerDefs.map((d) => ({
      id: d.id,
      name: d.name,
      isPlayer: d.isPlayer,
      lap: 1,
      sectorMask: 0,
      lastT: d.initialT,
      // Negative initial offset behind start line (e.g. t = 0.99 -> -0.01)
      totalProgress: d.initialT > 0.8 ? d.initialT - 1 : d.initialT,
      finished: false,
      finishTimeMs: 0,
    }));
    this.raceElapsedMs = 0;
    this.currentLapStartMs = 0;
    this.lapSplitsMs = [];
    this.isNewBestLap = false;
    this.endedEarlyByOpponents = false;
    this.toastText = '';
    this.toastTimer = 0;
  }

  static readonly COUNTDOWN_DURATION = 4.2;

  startCountdown(): void {
    this.phase = 'countdown';
    this.countdownTimer = RaceManager.COUNTDOWN_DURATION;
    this.lastCountdownBeep = -1;
  }

  update(
    dt: number,
    carStates: CarState[],
    callbacks: {
      onCountdownBeep?: (isGo: boolean) => void;
      onLapComplete?: (isFinish: boolean) => void;
    },
  ): void {
    if (this.toastTimer > 0) {
      this.toastTimer = Math.max(0, this.toastTimer - dt);
      if (this.toastTimer === 0) this.toastText = '';
    }

    if (this.phase === 'countdown') {
      this.countdownTimer -= dt;
      const step = Math.ceil((this.countdownTimer / RaceManager.COUNTDOWN_DURATION) * 3);
      if (step !== this.lastCountdownBeep && step >= 1 && step <= 3) {
        this.lastCountdownBeep = step;
        callbacks.onCountdownBeep?.(false);
      }
      if (this.countdownTimer <= 0) {
        this.phase = 'racing';
        this.lastCountdownBeep = 0;
        this.toastText = 'GO!';
        this.toastTimer = 1.25;
        callbacks.onCountdownBeep?.(true);
      }
      return;
    }

    if (this.phase !== 'racing') return;

    this.raceElapsedMs += dt * 1000;

    for (let i = 0; i < this.racers.length; i++) {
      const r = this.racers[i];
      if (r.finished) continue;

      const t = carStates[i].lapProgress;
      const sector = Math.min(3, Math.floor(t * 4));
      if (sector === 0 || (r.sectorMask & (1 << (sector - 1))) !== 0) {
        r.sectorMask |= 1 << sector;
      }

      // Detect crossing start/finish line forward (from high t > 0.82 to low t < 0.18)
      const crossedForward = r.lastT > 0.82 && t < 0.18;
      if (crossedForward) {
        // First crossing right after grid launch behind start gantry (sectorMask < 0b1110) just enters Lap 1 cleanly
        const completedFullLap = (r.sectorMask & 0b1110) === 0b1110;
        if (completedFullLap) {
          if (r.isPlayer) {
            const lapMs = this.raceElapsedMs - this.currentLapStartMs;
            this.lapSplitsMs.push(lapMs);
            this.currentLapStartMs = this.raceElapsedMs;

            if (this.bestLapMs === null || lapMs < this.bestLapMs) {
              this.bestLapMs = lapMs;
              this.isNewBestLap = true;
              saveBestLapMs(lapMs);
              this.toastText = `NEW BEST LAP! ${formatTimeMs(lapMs)}`;
            } else {
              this.toastText = `LAP ${r.lap} — ${formatTimeMs(lapMs)}`;
            }
            this.toastTimer = 2.6;
          }

          if (r.lap >= TOTAL_LAPS) {
            r.finished = true;
            r.finishTimeMs = this.raceElapsedMs;
            r.totalProgress = TOTAL_LAPS + 1;
            if (r.isPlayer) {
              this.phase = 'finished';
              callbacks.onLapComplete?.(true);
              break;
            } else {
              const allOthersFinished =
                this.racers.some((rc) => !rc.isPlayer) &&
                this.racers.every((rc) => rc.isPlayer || rc.finished);
              if (allOthersFinished) {
                this.endedEarlyByOpponents = true;
                this.phase = 'finished';
                callbacks.onLapComplete?.(true);
                break;
              }
            }
          } else {
            r.lap++;
            r.sectorMask = 1;
            if (r.isPlayer) {
              callbacks.onLapComplete?.(false);
            }
          }
        } else {
          // Crossed start line from grid spawn behind gantry
          r.sectorMask = 1;
        }
      }

      r.lastT = t;
      if (!r.finished) {
        // Before crossing start line on launch (t > 0.82 and sectorMask === 0) keep negative offset
        const isBehindStartAtLaunch = r.lap === 1 && r.sectorMask === 0 && t > 0.8;
        r.totalProgress = isBehindStartAtLaunch ? t - 1 : (r.lap - 1) + t;
      }
    }
  }

  getSnapshot(): RaceSnapshot {
    const sorted = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTimeMs - b.finishTimeMs;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.totalProgress - a.totalProgress;
    });

    const playerIdx = sorted.findIndex((r) => r.isPlayer);
    const player = this.racers.find((r) => r.isPlayer);

    return {
      phase: this.phase,
      countdownStep:
        this.phase === 'countdown'
          ? Math.max(1, Math.min(3, Math.ceil((this.countdownTimer / RaceManager.COUNTDOWN_DURATION) * 3)))
          : 0,
      countdownProgress:
        this.phase === 'countdown'
          ? Math.max(0, Math.min(1, 1 - this.countdownTimer / RaceManager.COUNTDOWN_DURATION))
          : 1,
      playerLap: player ? Math.min(TOTAL_LAPS, player.lap) : 1,
      playerPosition: playerIdx >= 0 ? playerIdx + 1 : 1,
      totalRacers: this.racers.length || 4,
      currentLapMs: this.phase === 'racing' ? this.raceElapsedMs - this.currentLapStartMs : 0,
      bestLapMs: this.bestLapMs,
      totalRaceMs: this.raceElapsedMs,
      lapSplitsMs: [...this.lapSplitsMs],
      isNewBestLap: this.isNewBestLap,
      endedEarlyByOpponents: this.endedEarlyByOpponents,
      toastText: this.toastText,
    };
  }
}
