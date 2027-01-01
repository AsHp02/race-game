/**
 * Procedural Web Audio synthesizer for engine RPM, drift tire screech,
 * barrier/car crash impacts, countdown tones, and lap/finish chimes.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  private driftGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private initialized = false;
  private muted = false;
  private lastCrashTime = 0;

  unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.initialized = true;

      const master = ctx.createGain();
      master.gain.value = this.muted ? 0 : 0.42;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Engine oscillators + low-pass filter
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 320;
      filter.Q.value = 2.4;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 58;

      const osc2 = ctx.createOscillator();
      osc2.type = 'triangle';
      osc2.frequency.value = 116;

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(engGain);
      engGain.connect(master);

      osc1.start();
      osc2.start();

      this.osc1 = osc1;
      this.osc2 = osc2;
      this.engineFilter = filter;
      this.engineGain = engGain;

      // Shared white noise buffer for drift screech & crash impacts
      const sampleRate = ctx.sampleRate;
      const len = sampleRate * 2;
      const buffer = ctx.createBuffer(1, len, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;

      const driftSource = ctx.createBufferSource();
      driftSource.buffer = buffer;
      driftSource.loop = true;

      const driftFilter = ctx.createBiquadFilter();
      driftFilter.type = 'bandpass';
      driftFilter.frequency.value = 1180;
      driftFilter.Q.value = 3.2;

      const driftGain = ctx.createGain();
      driftGain.gain.value = 0;

      driftSource.connect(driftFilter);
      driftFilter.connect(driftGain);
      driftGain.connect(master);
      driftSource.start();
      this.driftGain = driftGain;
    } catch {
      // Ignore Web Audio errors if blocked
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.42, this.ctx.currentTime, 0.05);
    }
  }

  updateDriving(speedMs: number, throttle: number, isDrifting: boolean, slipAngle: number, active: boolean): void {
    if (!this.ctx || !this.osc1 || !this.osc2 || !this.engineFilter || !this.engineGain || !this.driftGain) {
      return;
    }

    const now = this.ctx.currentTime;
    if (!active) {
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.driftGain.gain.setTargetAtTime(0.0, now, 0.06);
      return;
    }

    const absSpeed = Math.abs(speedMs);
    const speedNorm = Math.min(1, absSpeed / 58);

    // Virtual 5-speed gearbox RPM curve
    const gearWidth = 1 / 5;
    const gearPos = (speedNorm % gearWidth) / gearWidth;
    const rpmNorm = speedNorm < 0.05 ? speedNorm * 4 : 0.35 + gearPos * 0.62 + speedNorm * 0.25;

    const baseFreq = 48 + rpmNorm * 135;
    this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.osc2.frequency.setTargetAtTime(baseFreq * 1.99, now, 0.04);
    this.engineFilter.frequency.setTargetAtTime(240 + rpmNorm * 950 + throttle * 260, now, 0.05);
    this.engineGain.gain.setTargetAtTime(0.11 + throttle * 0.08 + speedNorm * 0.05, now, 0.05);

    const slipMag = Math.min(1, Math.abs(slipAngle) * 2.2);
    const targetDriftVol =
      absSpeed > 9 && (isDrifting || slipMag > 0.25)
        ? Math.min(0.22, (isDrifting ? 0.14 : 0.04) + slipMag * 0.1)
        : 0;
    this.driftGain.gain.setTargetAtTime(targetDriftVol, now, 0.04);
  }

  playCrash(impactSpeed: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    if (impactSpeed < 1.8) return;

    const now = this.ctx.currentTime;
    if (now - this.lastCrashTime < 0.16) return;
    this.lastCrashTime = now;

    const strength = Math.min(1, Math.max(0.28, impactSpeed / 22));

    // Low bass impact thud
    const thudOsc = this.ctx.createOscillator();
    const thudGain = this.ctx.createGain();
    thudOsc.type = 'sine';
    thudOsc.frequency.setValueAtTime(125, now);
    thudOsc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    thudGain.gain.setValueAtTime(0.45 * strength, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    thudOsc.connect(thudGain);
    thudGain.connect(this.masterGain);
    thudOsc.start(now);
    thudOsc.stop(now + 0.25);

    // Metallic scrape / crunch noise burst
    const crunch = this.ctx.createBufferSource();
    crunch.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1350;
    filter.Q.value = 0.9;
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.36 * strength, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    crunch.connect(filter);
    filter.connect(cGain);
    cGain.connect(this.masterGain);
    crunch.start(now);
    crunch.stop(now + 0.21);
  }

  playCountdownBeep(isGo: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (!isGo) {
      // Pre-race red-light warning pulse
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(392, now);
      gain.gain.setValueAtTime(0.24, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.24);
      return;
    }

    // Race-start starting hooter / air-horn blast on lights-out!
    const hooterFilter = this.ctx.createBiquadFilter();
    hooterFilter.type = 'lowpass';
    hooterFilter.frequency.setValueAtTime(1700, now);

    const hooterGain = this.ctx.createGain();
    hooterGain.gain.setValueAtTime(0.001, now);
    hooterGain.gain.linearRampToValueAtTime(0.42, now + 0.03);
    hooterGain.gain.setValueAtTime(0.38, now + 0.38);
    hooterGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

    hooterFilter.connect(hooterGain);
    hooterGain.connect(this.masterGain);

    for (const freq of [311.13, 392.0, 466.16]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.connect(hooterFilter);
      osc.start(now);
      osc.stop(now + 0.64);
    }
  }

  playLapChime(isFinish: boolean): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const notes = isFinish ? [523.25, 659.25, 783.99, 1046.5] : [587.33, 880];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.masterGain) return;
      const start = this.ctx.currentTime + idx * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.22, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }
}
