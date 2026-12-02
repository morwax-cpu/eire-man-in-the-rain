/**
 * Pure Web Audio API procedural soundscape for the rain & rusting wire short film.
 * Generates layered rain downpour, wet puddle footstep splashes, and subtle metallic
 * wire creaks whose raspiness deepens with corrosion. Zero external audio files.
 */
export class RainSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  private enabled = false;
  private noiseBuffer: AudioBuffer | null = null;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public getAudioStream(): MediaStream | null {
    return this.streamDest ? this.streamDest.stream : null;
  }

  private ensureContext() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // Also route into MediaStreamAudioDestinationNode so exported WebM videos include audio
    const streamDest = ctx.createMediaStreamDestination();
    master.connect(streamDest);
    this.streamDest = streamDest;

    // Generate 3 seconds of pink-ish noise buffer
    const length = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
        b6 = white * 0.115926;
      }
    }
    this.noiseBuffer = buffer;

    // Layer 1: Steady rain hiss/patter
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = buffer;
    rainSrc.loop = true;

    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1450;
    rainFilter.Q.value = 0.55;
    this.rainFilter = rainFilter;

    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.55;
    this.rainGain = rainGain;

    rainSrc.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(master);
    rainSrc.start();

    // Layer 2: Soft low atmospheric storm bed
    const lowSrc = ctx.createBufferSource();
    lowSrc.buffer = buffer;
    lowSrc.loop = true;
    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = 'lowpass';
    lowFilter.frequency.value = 260;
    const lowGain = ctx.createGain();
    lowGain.gain.value = 0.42;
    lowSrc.connect(lowFilter);
    lowFilter.connect(lowGain);
    lowGain.connect(master);
    lowSrc.start();
  }

  public setEnabled(next: boolean) {
    this.enabled = next;
    if (next) {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0.65, this.ctx.currentTime, 0.25);
      }
    } else if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
    }
  }

  public setRainIntensity(intensity: number) {
    if (!this.ctx || !this.rainGain || !this.rainFilter) return;
    const t = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(0.28 + intensity * 0.52, t, 0.3);
    this.rainFilter.frequency.setTargetAtTime(1050 + intensity * 950, t, 0.3);
  }

  public triggerFootstep(rustProgress: number) {
    if (!this.enabled || !this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;

    // 1. Wet puddle splash burst
    const splash = this.ctx.createBufferSource();
    splash.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800 + Math.random() * 600, now);
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    splash.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    splash.start(now, Math.random() * 1.5, 0.18);

    // 2. Subtle metallic wire joint creak (grows more audible & gritty as rust deepens)
    if (rustProgress > 0.15) {
      const osc = this.ctx.createOscillator();
      osc.type = rustProgress > 0.55 ? 'sawtooth' : 'triangle';
      const baseFreq = 420 - rustProgress * 150 + Math.random() * 55;
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.78, now + 0.14);

      const cFilter = this.ctx.createBiquadFilter();
      cFilter.type = 'bandpass';
      cFilter.frequency.value = 720;
      cFilter.Q.value = 4.5;

      const cGain = this.ctx.createGain();
      const vol = 0.015 + rustProgress * 0.038;
      cGain.gain.setValueAtTime(0.0005, now);
      cGain.gain.linearRampToValueAtTime(vol, now + 0.03);
      cGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.16);

      osc.connect(cFilter);
      cFilter.connect(cGain);
      cGain.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.17);
    }
  }

  public dispose() {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
