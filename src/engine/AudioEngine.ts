import { WeatherType } from '../data/types';

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterSfxGain: GainNode | null = null;
  private masterMusicGain: GainNode | null = null;

  // Engine synth nodes — low diesel rumble, not a high-revving petrol car
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;
  private knockGain: GainNode | null = null;
  private knockLfo: OscillatorNode | null = null;
  private knockDepth: GainNode | null = null;
  private exhaustSource: AudioBufferSourceNode | null = null;
  private exhaustFilter: BiquadFilterNode | null = null;
  private exhaustGain: GainNode | null = null;
  private engineRunning = false;

  // Tyre slip / brake noise
  private noiseBuffer: AudioBuffer | null = null;
  private slipGain: GainNode | null = null;
  private slipFilter: BiquadFilterNode | null = null;
  private slipSource: AudioBufferSourceNode | null = null;

  // Weather ambience
  private weatherGain: GainNode | null = null;
  private weatherFilter: BiquadFilterNode | null = null;
  private weatherSource: AudioBufferSourceNode | null = null;

  // Reverse beep timer
  private reverseBeepTimer = 0;

  // Menu music loop
  private musicTimer: number | null = null;
  private musicNoteIdx = 0;

  private sfxVolume = 0.75;
  private musicVolume = 0.35;

  public init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterSfxGain = this.ctx.createGain();
    this.masterSfxGain.gain.value = this.sfxVolume;
    this.masterSfxGain.connect(this.ctx.destination);

    this.masterMusicGain = this.ctx.createGain();
    this.masterMusicGain.gain.value = this.musicVolume * 0.25;
    this.masterMusicGain.connect(this.ctx.destination);

    // Pre-generate 2-second white noise buffer
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  /** Silence everything (app backgrounded, full-screen ad showing). */
  public suspend(): void {
    this.ctx?.suspend().catch(() => {});
  }

  public resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  public setVolumes(sfx: number, music: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, sfx));
    this.musicVolume = Math.max(0, Math.min(1, music));
    if (this.masterSfxGain && this.ctx) {
      this.masterSfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.04);
    }
    if (this.masterMusicGain && this.ctx) {
      this.masterMusicGain.gain.setTargetAtTime(this.musicVolume * 0.24, this.ctx.currentTime, 0.08);
    }
  }

  public startDrivingLoop(weather: WeatherType): void {
    this.init();
    if (!this.ctx || !this.masterSfxGain) return;
    if (this.engineRunning) return;
    this.engineRunning = true;

    // Large diesel: low fundamental, half-speed sub boom, slow knock. Pitch stays in the
    // idle-to-lug range instead of climbing into a petrol-engine scream.
    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 36;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 18;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 110;
    this.engineFilter.Q.value = 0.7;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.2;

    // Cylinder knock: amplitude pulse at about half the fundamental (a lazy four-stroke lump).
    this.knockGain = this.ctx.createGain();
    this.knockGain.gain.value = 1;
    this.knockLfo = this.ctx.createOscillator();
    this.knockLfo.type = 'sine';
    this.knockLfo.frequency.value = 17;
    this.knockDepth = this.ctx.createGain();
    this.knockDepth.gain.value = 0.28;
    this.knockLfo.connect(this.knockDepth);
    this.knockDepth.connect(this.knockGain.gain);

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.knockGain);
    this.knockGain.connect(this.masterSfxGain);

    this.engineOsc1.start();
    this.engineOsc2.start();
    this.knockLfo.start();

    if (this.noiseBuffer) {
      this.exhaustSource = this.ctx.createBufferSource();
      this.exhaustSource.buffer = this.noiseBuffer;
      this.exhaustSource.loop = true;
      this.exhaustFilter = this.ctx.createBiquadFilter();
      this.exhaustFilter.type = 'lowpass';
      this.exhaustFilter.frequency.value = 140;
      this.exhaustFilter.Q.value = 0.6;
      this.exhaustGain = this.ctx.createGain();
      this.exhaustGain.gain.value = 0.03;
      this.exhaustSource.connect(this.exhaustFilter);
      this.exhaustFilter.connect(this.exhaustGain);
      this.exhaustGain.connect(this.masterSfxGain);
      this.exhaustSource.start();
    }

    // Tyre friction / brake air loop
    if (this.noiseBuffer) {
      this.slipSource = this.ctx.createBufferSource();
      this.slipSource.buffer = this.noiseBuffer;
      this.slipSource.loop = true;

      this.slipFilter = this.ctx.createBiquadFilter();
      this.slipFilter.type = 'bandpass';
      this.slipFilter.frequency.value = 850;
      this.slipFilter.Q.value = 1.8;

      this.slipGain = this.ctx.createGain();
      this.slipGain.gain.value = 0;

      this.slipSource.connect(this.slipFilter);
      this.slipFilter.connect(this.slipGain);
      this.slipGain.connect(this.masterSfxGain);
      this.slipSource.start();

      // Weather ambience (rain/snow/wind)
      this.weatherSource = this.ctx.createBufferSource();
      this.weatherSource.buffer = this.noiseBuffer;
      this.weatherSource.loop = true;

      this.weatherFilter = this.ctx.createBiquadFilter();
      this.weatherFilter.type = weather === 'rain' ? 'bandpass' : 'lowpass';
      this.weatherFilter.frequency.value =
        weather === 'rain' ? 1400 : weather === 'snow' ? 420 : 280;

      this.weatherGain = this.ctx.createGain();
      this.weatherGain.gain.value =
        weather === 'rain' ? 0.095 : weather === 'snow' ? 0.055 : weather === 'fog' ? 0.035 : 0.015;

      this.weatherSource.connect(this.weatherFilter);
      this.weatherFilter.connect(this.weatherGain);
      this.weatherGain.connect(this.masterSfxGain);
      this.weatherSource.start();
    }
  }

  public updateDriving(params: {
    rpmRatio: number;
    throttle: number;
    brake: number;
    speedKmh: number;
    isSlipping: boolean;
    isReversing: boolean;
    dt: number;
  }): void {
    if (!this.ctx || !this.engineRunning) return;
    const now = this.ctx.currentTime;

    // Diesel lug: ~34 Hz idle, ~68 Hz at full noise. A car synth was climbing past 120 Hz.
    const baseFreq = 34 + params.rpmRatio * 24 + params.throttle * 8;
    if (this.engineOsc1 && this.engineOsc2 && this.engineFilter && this.engineGain) {
      this.engineOsc1.frequency.setTargetAtTime(baseFreq, now, 0.18);
      this.engineOsc2.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.18);
      this.engineFilter.frequency.setTargetAtTime(95 + params.rpmRatio * 70 + params.throttle * 55, now, 0.15);
      this.engineGain.gain.setTargetAtTime(0.16 + params.throttle * 0.1 + params.rpmRatio * 0.04, now, 0.1);
    }
    if (this.knockLfo && this.knockDepth) {
      this.knockLfo.frequency.setTargetAtTime(Math.max(12, baseFreq * 0.5), now, 0.12);
      this.knockDepth.gain.setTargetAtTime(0.2 + params.throttle * 0.12, now, 0.1);
    }
    if (this.exhaustGain && this.exhaustFilter) {
      this.exhaustGain.gain.setTargetAtTime(0.02 + params.throttle * 0.07 + params.rpmRatio * 0.025, now, 0.12);
      this.exhaustFilter.frequency.setTargetAtTime(120 + params.throttle * 70, now, 0.15);
    }

    if (this.slipGain && this.slipFilter) {
      const brakingIntensity = params.brake > 0.2 && params.speedKmh > 6 ? 0.075 : 0;
      const slipIntensity = params.isSlipping && params.speedKmh > 8 ? 0.095 : 0;
      const targetGain = Math.max(brakingIntensity, slipIntensity);
      this.slipGain.gain.setTargetAtTime(targetGain, now, 0.06);
      this.slipFilter.frequency.setTargetAtTime(params.isSlipping ? 1200 : 520, now, 0.08);
    }

    // Reverse safety beeper
    if (params.isReversing && params.speedKmh > 0.8) {
      this.reverseBeepTimer -= params.dt;
      if (this.reverseBeepTimer <= 0) {
        this.reverseBeepTimer = 0.65;
        this.playTone(1120, 0.11, 'sine', 0.075);
      }
    } else {
      this.reverseBeepTimer = 0.1;
    }
  }

  public stopDrivingLoop(): void {
    this.engineRunning = false;
    const stopNode = (n: AudioScheduledSourceNode | null) => {
      if (n) {
        try {
          n.stop();
          n.disconnect();
        } catch {
          // ignore
        }
      }
    };
    stopNode(this.engineOsc1);
    stopNode(this.engineOsc2);
    stopNode(this.knockLfo);
    stopNode(this.exhaustSource);
    stopNode(this.slipSource);
    stopNode(this.weatherSource);
    this.engineOsc1 = null;
    this.engineOsc2 = null;
    this.knockLfo = null;
    this.knockGain = null;
    this.knockDepth = null;
    this.exhaustSource = null;
    this.exhaustFilter = null;
    this.exhaustGain = null;
    this.slipSource = null;
    this.weatherSource = null;
  }

  public playGearShift(): void {
    this.init();
    if (!this.ctx || !this.masterSfxGain) return;
    this.playTone(165, 0.07, 'triangle', 0.18, 95);
    setTimeout(() => this.playTone(230, 0.05, 'sine', 0.12, 180), 55);
  }

  public playHorn(): void {
    this.init();
    if (!this.ctx || !this.masterSfxGain) return;
    // Dual-tone truck air horn
    this.playTone(185, 0.42, 'sawtooth', 0.16, 182);
    this.playTone(233, 0.42, 'sawtooth', 0.14, 230);
  }

  public playCollision(intensity = 0.7): void {
    this.init();
    if (!this.ctx || !this.masterSfxGain) return;
    const vol = Math.min(0.35, 0.1 + intensity * 0.25);
    this.playTone(95, 0.22, 'sawtooth', vol, 32);
    if (this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 600;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(vol * 0.9, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.24);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.masterSfxGain);
      src.start();
      src.stop(this.ctx.currentTime + 0.25);
    }
  }

  public playCheckpoint(): void {
    this.init();
    this.playTone(587.33, 0.12, 'sine', 0.14);
    setTimeout(() => this.playTone(880, 0.18, 'sine', 0.15), 90);
  }

  public playMissionComplete(): void {
    this.init();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playTone(f, 0.28, 'triangle', 0.16), idx * 110);
    });
  }

  public playUiClick(): void {
    this.init();
    this.playTone(480, 0.04, 'sine', 0.07, 360);
  }

  public startMenuMusic(): void {
    if (this.musicTimer !== null) return;
    const chords = [
      [130.81, 196.0, 261.63],
      [146.83, 220.0, 293.66],
      [110.0, 164.81, 220.0],
      [123.47, 185.0, 246.94],
    ];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || !this.masterMusicGain || this.musicVolume <= 0.01) {
        return;
      }
      const chord = chords[this.musicNoteIdx % chords.length];
      this.musicNoteIdx++;
      chord.forEach((freq) => {
        if (!this.ctx || !this.masterMusicGain) return;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const g = this.ctx.createGain();
        const now = this.ctx.currentTime;
        g.gain.setValueAtTime(0.0001, now);
        g.gain.linearRampToValueAtTime(0.11, now + 0.6);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 3.1);
        osc.connect(g);
        g.connect(this.masterMusicGain);
        osc.start(now);
        osc.stop(now + 3.2);
      });
    }, 3200);
  }

  public stopMenuMusic(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    endFreq?: number
  ): void {
    if (!this.ctx || !this.masterSfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(this.masterSfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }
}

export const audioEngine = new AudioEngine();
