/**
 * Procedural Web Audio synthesizer for engine RPM, drift tire screech,
 * barrier/car crash impacts, countdown tones, and lap/finish chimes.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private oscSub: OscillatorNode | null = null;
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private oscBark: OscillatorNode | null = null;
  private oscHigh: OscillatorNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private intakeGain: GainNode | null = null;
  private intakeFilter: BiquadFilterNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private throatFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private lfoGain: GainNode | null = null;
  private lfoOsc: OscillatorNode | null = null;

  private driftGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private initialized = false;
  private muted = false;
  private lastCrashTime = 0;
  private smoothRpm = 0.08;
  private lastGear = 1;
  private lastThrottle = 0;
  private shiftCutTimer = 0;
  private lastUpdateTime = 0;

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
      master.gain.value = this.muted ? 0 : 0.48;
      master.connect(ctx.destination);
      this.masterGain = master;

      // Mild exhaust soft-clipping saturation curve for realistic supercar growl & rasp
      const shaper = ctx.createWaveShaper();
      const curveSamples = 1024;
      const curve = new Float32Array(curveSamples);
      for (let i = 0; i < curveSamples; i++) {
        const x = (i * 2) / curveSamples - 1;
        curve[i] = Math.tanh(x * 2.6);
      }
      shaper.curve = curve;

      // Dual formant filtering: warm exhaust lowpass + mid-range intake/exhaust bark bandpass
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 220;
      filter.Q.value = 2.0;

      const throat = ctx.createBiquadFilter();
      throat.type = 'bandpass';
      throat.frequency.value = 420;
      throat.Q.value = 1.4;

      const throatGain = ctx.createGain();
      throatGain.gain.value = 0.45;

      const engGain = ctx.createGain();
      engGain.gain.value = 0.0;

      // V8 cross-plane harmonic stack (sub rumble + detuned dual banks + 1.5x bark + 2x upper edge)
      const oscSub = ctx.createOscillator();
      oscSub.type = 'triangle';
      oscSub.frequency.value = 26;
      const subGain = ctx.createGain();
      subGain.gain.value = 0.65;

      const osc1 = ctx.createOscillator();
      osc1.type = 'sawtooth';
      osc1.frequency.value = 52;

      const osc2 = ctx.createOscillator();
      osc2.type = 'sawtooth';
      osc2.frequency.value = 52.4;

      const oscBark = ctx.createOscillator();
      oscBark.type = 'sawtooth';
      oscBark.frequency.value = 78;
      const barkGain = ctx.createGain();
      barkGain.gain.value = 0.55;

      const oscHigh = ctx.createOscillator();
      oscHigh.type = 'triangle';
      oscHigh.frequency.value = 104;
      const highGain = ctx.createGain();
      highGain.gain.value = 0.42;

      oscSub.connect(subGain);
      subGain.connect(shaper);
      osc1.connect(shaper);
      osc2.connect(shaper);
      oscBark.connect(barkGain);
      barkGain.connect(shaper);
      oscHigh.connect(highGain);
      highGain.connect(shaper);

      shaper.connect(filter);
      shaper.connect(throat);
      throat.connect(throatGain);
      filter.connect(engGain);
      throatGain.connect(engGain);
      engGain.connect(master);

      // Idle cam-chop / exhaust burble LFO (~16-22 Hz subtle rumble modulation)
      const lfoOsc = ctx.createOscillator();
      lfoOsc.type = 'sine';
      lfoOsc.frequency.value = 15;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.04;
      lfoOsc.connect(lfoGain);
      lfoGain.connect(engGain.gain);

      oscSub.start();
      osc1.start();
      osc2.start();
      oscBark.start();
      oscHigh.start();
      lfoOsc.start();

      this.oscSub = oscSub;
      this.osc1 = osc1;
      this.osc2 = osc2;
      this.oscBark = oscBark;
      this.oscHigh = oscHigh;
      this.engineFilter = filter;
      this.throatFilter = throat;
      this.engineGain = engGain;
      this.lfoOsc = lfoOsc;
      this.lfoGain = lfoGain;

      // Twin-turbo / supercharger spool whine + filtered air intake noise
      const turboOsc = ctx.createOscillator();
      turboOsc.type = 'sine';
      turboOsc.frequency.value = 1150;
      const turboGain = ctx.createGain();
      turboGain.gain.value = 0;
      turboOsc.connect(turboGain);
      turboGain.connect(master);
      turboOsc.start();
      this.turboOsc = turboOsc;
      this.turboGain = turboGain;

      // Shared white noise buffer for drift screech, intake rush, exhaust pops & crash impacts
      const sampleRate = ctx.sampleRate;
      const len = sampleRate * 2;
      const buffer = ctx.createBuffer(1, len, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;

      const intakeSource = ctx.createBufferSource();
      intakeSource.buffer = buffer;
      intakeSource.loop = true;
      const intakeFilter = ctx.createBiquadFilter();
      intakeFilter.type = 'bandpass';
      intakeFilter.frequency.value = 1400;
      intakeFilter.Q.value = 1.6;
      const intakeGain = ctx.createGain();
      intakeGain.gain.value = 0;
      intakeSource.connect(intakeFilter);
      intakeFilter.connect(intakeGain);
      intakeGain.connect(master);
      intakeSource.start();
      this.intakeFilter = intakeFilter;
      this.intakeGain = intakeGain;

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
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.48, this.ctx.currentTime, 0.05);
    }
  }

  private triggerExhaustPop(strength: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    const popOsc = this.ctx.createOscillator();
    const popGain = this.ctx.createGain();
    popOsc.type = 'triangle';
    popOsc.frequency.setValueAtTime(145, now);
    popOsc.frequency.exponentialRampToValueAtTime(48, now + 0.085);
    popGain.gain.setValueAtTime(0.24 * strength, now);
    popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    popOsc.connect(popGain);
    popGain.connect(this.masterGain);
    popOsc.start(now);
    popOsc.stop(now + 0.1);

    const crackle = this.ctx.createBufferSource();
    crackle.buffer = this.noiseBuffer;
    const cFilter = this.ctx.createBiquadFilter();
    cFilter.type = 'bandpass';
    cFilter.frequency.value = 920;
    cFilter.Q.value = 1.8;
    const cGain = this.ctx.createGain();
    cGain.gain.setValueAtTime(0.18 * strength, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    crackle.connect(cFilter);
    cFilter.connect(cGain);
    cGain.connect(this.masterGain);
    crackle.start(now);
    crackle.stop(now + 0.08);
  }

  updateDriving(speedMs: number, throttle: number, isDrifting: boolean, slipAngle: number, active: boolean): void {
    if (
      !this.ctx ||
      !this.oscSub ||
      !this.osc1 ||
      !this.osc2 ||
      !this.oscBark ||
      !this.oscHigh ||
      !this.engineFilter ||
      !this.throatFilter ||
      !this.engineGain ||
      !this.lfoOsc ||
      !this.lfoGain ||
      !this.turboOsc ||
      !this.turboGain ||
      !this.intakeFilter ||
      !this.intakeGain ||
      !this.driftGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const dt = this.lastUpdateTime > 0 ? Math.min(0.05, Math.max(0.001, now - this.lastUpdateTime)) : 0.016;
    this.lastUpdateTime = now;

    if (!active) {
      this.engineGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.turboGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.intakeGain.gain.setTargetAtTime(0.0, now, 0.08);
      this.driftGain.gain.setTargetAtTime(0.0, now, 0.06);
      return;
    }

    const absSpeed = Math.abs(speedMs);
    const speedNorm = Math.min(1, absSpeed / 60);

    // 5-speed gearbox with shift thresholds & audible shift bark / overrun burble
    const shiftPoints = [0.0, 0.16, 0.34, 0.55, 0.77, 1.01];
    let gear = 1;
    for (let g = 1; g <= 5; g++) {
      if (speedNorm >= shiftPoints[g - 1]) gear = g;
    }
    const gStart = shiftPoints[gear - 1];
    const gEnd = shiftPoints[gear];
    const gearRatio = Math.max(0, Math.min(1, (speedNorm - gStart) / (gEnd - gStart)));

    if (gear > this.lastGear && throttle > 0.2 && absSpeed > 8) {
      this.shiftCutTimer = 0.075;
      this.triggerExhaustPop(0.85);
    } else if (this.lastThrottle > 0.45 && throttle < 0.1 && this.smoothRpm > 0.42) {
      this.triggerExhaustPop(0.65);
    }
    this.lastGear = gear;
    this.lastThrottle = throttle;

    if (this.shiftCutTimer > 0) {
      this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    }

    const idleRev = absSpeed < 1.5 ? 0.08 + throttle * 0.46 : 0.24 + gearRatio * 0.66 + speedNorm * 0.12;
    const targetRpm = Math.min(1, Math.max(0.08, idleRev));
    this.smoothRpm += (targetRpm - this.smoothRpm) * Math.min(1, dt * (throttle > 0.1 ? 9.5 : 4.2));

    // V8 firing frequencies (deep 36 Hz idle -> 148 Hz redline)
    const baseFreq = 36 + this.smoothRpm * 112;
    this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.025);
    this.osc1.frequency.setTargetAtTime(baseFreq, now, 0.025);
    this.osc2.frequency.setTargetAtTime(baseFreq * 1.008, now, 0.025);
    this.oscBark.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.025);
    this.oscHigh.frequency.setTargetAtTime(baseFreq * 2.0, now, 0.025);

    this.lfoOsc.frequency.setTargetAtTime(14 + this.smoothRpm * 18, now, 0.04);
    this.lfoGain.gain.setTargetAtTime(0.038 * (1 - this.smoothRpm * 0.55), now, 0.05);

    const cutScale = this.shiftCutTimer > 0 ? 0.42 : 1.0;
    this.engineFilter.frequency.setTargetAtTime(175 + this.smoothRpm * 1120 + throttle * 460, now, 0.035);
    this.throatFilter.frequency.setTargetAtTime(340 + this.smoothRpm * 860, now, 0.035);
    this.engineGain.gain.setTargetAtTime(
      (0.15 + throttle * 0.11 + this.smoothRpm * 0.08) * cutScale,
      now,
      0.03,
    );

    // Turbocharger spool & air intake rush under load
    const turboLoad = Math.max(0, (this.smoothRpm - 0.25) * (0.25 + throttle * 0.75));
    this.turboOsc.frequency.setTargetAtTime(1050 + this.smoothRpm * 2450, now, 0.05);
    this.turboGain.gain.setTargetAtTime(turboLoad * 0.038, now, 0.06);
    this.intakeFilter.frequency.setTargetAtTime(950 + this.smoothRpm * 2200, now, 0.05);
    this.intakeGain.gain.setTargetAtTime(turboLoad * 0.045, now, 0.05);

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
