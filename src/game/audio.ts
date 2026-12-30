const AUDIO_URLS = {
  bikeBell: './audio/bike_bell.mp3',
  blast: './audio/blast.mp3',
  blastFar: './audio/blast_far.mp3',
  chime: './audio/chime.mp3',
  hit: './audio/hit.mp3',
  metalCrash: './audio/metal_crash.mp3',
  woodStep: './audio/wood_step.mp3',
} as const;

const BGM_PLAYLIST = ['./audio/bgm_main.mp3'] as const;

type SfxKey = keyof typeof AUDIO_URLS;

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private ambientBusGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private enginePanner: StereoPannerNode | null = null;
  private crowdGain: GainNode | null = null;
  private gasGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private buffers = new Map<SfxKey, AudioBuffer>();
  private loadingStarted = false;

  // Streaming HTML5 Audio BGM (saves ~100MB decoded PCM RAM on mobile vs AudioBuffer)
  private bgmEl: HTMLAudioElement | null = null;
  private bgmIndex = 0;
  private bgmErrorStreak = 0;

  private muted = false;
  private sfxVolume = 0.85;
  private ambienceVolume = 0.65;
  private unlocked = false;
  private lastStepTime = 0;
  private lastTickTime = 0;

  constructor(initialMuted = false, initialSfxVol = 0.85, initialAmbienceVol = 0.65) {
    this.muted = initialMuted;
    this.sfxVolume = initialSfxVol;
    this.ambienceVolume = initialAmbienceVol;
  }

  private getBgmTargetVolume(): number {
    return this.muted ? 0 : Math.max(0, Math.min(1, this.ambienceVolume * 0.48));
  }

  private ensureBgmStarted(): void {
    if (typeof Audio === 'undefined') return;
    if (!this.bgmEl) {
      const el = new Audio(BGM_PLAYLIST[this.bgmIndex]);
      el.preload = 'none';
      el.loop = BGM_PLAYLIST.length === 1;
      el.volume = this.getBgmTargetVolume();
      el.addEventListener('ended', () => {
        if (el.loop) return;
        this.bgmErrorStreak = 0;
        this.bgmIndex = (this.bgmIndex + 1) % BGM_PLAYLIST.length;
        if (!this.bgmEl) return;
        this.bgmEl.src = BGM_PLAYLIST[this.bgmIndex];
        this.bgmEl.volume = this.getBgmTargetVolume();
        if (!this.muted) {
          void this.bgmEl.play().catch(() => {});
        }
      });
      el.addEventListener('error', () => {
        this.bgmErrorStreak += 1;
        if (this.bgmErrorStreak >= BGM_PLAYLIST.length || !this.bgmEl) return;
        this.bgmIndex = (this.bgmIndex + 1) % BGM_PLAYLIST.length;
        this.bgmEl.src = BGM_PLAYLIST[this.bgmIndex];
        if (!this.muted) {
          void this.bgmEl.play().catch(() => {});
        }
      });
      this.bgmEl = el;
    }
    this.bgmEl.volume = this.getBgmTargetVolume();
    if (!this.muted && this.bgmEl.paused) {
      void this.bgmEl.play().catch(() => {});
    }
  }

  public unlock(): void {
    this.ensureBgmStarted();
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      this.ctx = new AudioCtor();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.82;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = this.sfxVolume;
      this.sfxGain.connect(this.masterGain);

      this.ambientBusGain = this.ctx.createGain();
      this.ambientBusGain.gain.value = this.ambienceVolume;
      this.ambientBusGain.connect(this.masterGain);

      // Continuous low-frequency spatialized tank diesel rumble loop
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      const engineFilter = this.ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 120;
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 38;
      this.engineSubOsc = this.ctx.createOscillator();
      this.engineSubOsc.type = 'triangle';
      this.engineSubOsc.frequency.value = 26;
      this.engineOsc.connect(engineFilter);
      this.engineSubOsc.connect(engineFilter);
      engineFilter.connect(this.engineGain);
      if (typeof this.ctx.createStereoPanner === 'function') {
        this.enginePanner = this.ctx.createStereoPanner();
        this.engineGain.connect(this.enginePanner);
        this.enginePanner.connect(this.ambientBusGain);
      } else {
        this.engineGain.connect(this.ambientBusGain);
      }
      this.engineOsc.start();
      this.engineSubOsc.start();

      // Shared filtered pink-ish noise buffer for footsteps, close crowd murmur & tear-gas hiss
      const bufSize = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const out = this.noiseBuf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        last = (last + 0.024 * white) / 1.024;
        out[i] = last * 1.65;
      }

      // Layer 1: close crowd murmur only (zero constant white-noise wind hiss)
      const crowdSrc = this.ctx.createBufferSource();
      crowdSrc.buffer = this.noiseBuf;
      crowdSrc.loop = true;
      const crowdBand = this.ctx.createBiquadFilter();
      crowdBand.type = 'bandpass';
      crowdBand.frequency.value = 620;
      crowdBand.Q.value = 1.1;
      this.crowdGain = this.ctx.createGain();
      this.crowdGain.gain.value = 0;
      crowdSrc.connect(crowdBand);
      crowdBand.connect(this.crowdGain);
      this.crowdGain.connect(this.ambientBusGain);
      crowdSrc.start();

      // Layer 2: tear-gas hiss (modulates with gasIntensity)
      const gasSrc = this.ctx.createBufferSource();
      gasSrc.buffer = this.noiseBuf;
      gasSrc.loop = true;
      const gasHigh = this.ctx.createBiquadFilter();
      gasHigh.type = 'highpass';
      gasHigh.frequency.value = 1850;
      this.gasGain = this.ctx.createGain();
      this.gasGain.gain.value = 0;
      gasSrc.connect(gasHigh);
      gasHigh.connect(this.gasGain);
      this.gasGain.connect(this.ambientBusGain);
      gasSrc.start();

      this.unlocked = true;
      this.preloadSamples();
    } catch {
      // Ignore Web Audio errors on restricted devices
    }
  }

  private preloadSamples(): void {
    if (this.loadingStarted || !this.ctx) return;
    this.loadingStarted = true;
    const ctx = this.ctx;
    (Object.keys(AUDIO_URLS) as SfxKey[]).forEach((key) => {
      void fetch(AUDIO_URLS[key])
        .then((res) => (res.ok ? res.arrayBuffer() : null))
        .then((ab) => (ab ? ctx.decodeAudioData(ab) : null))
        .then((buf) => {
          if (buf) this.buffers.set(key, buf);
        })
        .catch(() => {
          // Graceful fallback to procedural Web Audio synthesis
        });
    });
  }

  private playSample(key: SfxKey, volume: number, playbackRate = 1.0): boolean {
    if (!this.ctx || !this.sfxGain || this.muted) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = playbackRate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.sfxGain);
    src.start();
    return true;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.82, this.ctx.currentTime, 0.04);
    }
    if (this.bgmEl) {
      this.bgmEl.volume = this.getBgmTargetVolume();
      if (muted) {
        this.bgmEl.pause();
      } else if (this.bgmEl.paused) {
        void this.bgmEl.play().catch(() => {});
      }
    }
  }

  public setVolumes(sfxVolume: number, ambienceVolume: number): void {
    this.sfxVolume = Math.max(0, Math.min(1, sfxVolume));
    this.ambienceVolume = Math.max(0, Math.min(1, ambienceVolume));
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.04);
    }
    if (this.ambientBusGain && this.ctx) {
      this.ambientBusGain.gain.setTargetAtTime(this.ambienceVolume, this.ctx.currentTime, 0.04);
    }
    if (this.bgmEl) {
      this.bgmEl.volume = this.getBgmTargetVolume();
    }
  }

  public updateTankRumble(nearestTankDistance: number | null, active: boolean, pan = 0): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc) return;
    if (!active || nearestTankDistance === null) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.15);
      return;
    }
    const proximity = Math.max(0, 1 - nearestTankDistance / 64);
    const targetGain = proximity * proximity * 0.34;
    this.engineGain.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.1);
    this.engineOsc.frequency.setTargetAtTime(36 + proximity * 18, this.ctx.currentTime, 0.12);
    if (this.enginePanner) {
      const clampedPan = Math.max(-1, Math.min(1, Number.isFinite(pan) ? pan : 0));
      this.enginePanner.pan.setTargetAtTime(clampedPan, this.ctx.currentTime, 0.08);
    }
  }

  public updateAmbience(crowdIntensity: number, gasIntensity: number): void {
    if (!this.ctx) return;
    if (this.crowdGain) {
      this.crowdGain.gain.setTargetAtTime(crowdIntensity * 0.055, this.ctx.currentTime, 0.25);
    }
    if (this.gasGain) {
      this.gasGain.gain.setTargetAtTime(gasIntensity * 0.12, this.ctx.currentTime, 0.18);
    }
  }

  public playBikeTick(speed: number): void {
    if (!this.ctx || !this.sfxGain || this.muted || speed < 1.2) return;
    const now = this.ctx.currentTime;
    const interval = Math.max(0.055, 0.22 - speed * 0.011);
    if (now - this.lastTickTime < interval) return;
    this.lastTickTime = now;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180 + Math.random() * 140, now);
    gain.gain.setValueAtTime(0.012, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.026);
  }

  public playFootstep(sprinting: boolean, crouching: boolean): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const interval = sprinting ? 0.24 : crouching ? 0.56 : 0.38;
    if (now - this.lastStepTime < interval) return;
    this.lastStepTime = now;

    // Layer gritty noise-burst concrete crunch + low heel thump
    const vol = crouching ? 0.04 : sprinting ? 0.13 : 0.08;
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = sprinting ? 980 : 720;
      filter.Q.value = 1.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol * 0.65, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      src.start(now, Math.random() * 1.2, 0.065);
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(84 + Math.random() * 24, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.065);
    gain.gain.setValueAtTime(vol * 0.75, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playVault(): void {
    this.playSample('woodStep', 0.28, 0.92 + Math.random() * 0.14);
    this.playFootstep(true, false);
  }

  public playWantedUp(level: number): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Two-tone siren sweep (realistic distant alert)
    const freqs = level >= 4 ? [560, 740, 560, 740] : [520, 680];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      filter.type = 'lowpass';
      filter.frequency.value = level >= 4 ? 1400 : 1080;
      const t = now + idx * 0.22;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.linearRampToValueAtTime(f * 1.04, t + 0.19);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(level >= 4 ? 0.075 : 0.055, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.23);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  public playChime(positive = true): void {
    if (positive && this.playSample('chime', 0.34, 1.04)) return;
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = positive ? [523, 659, 784] : [330, 262];
    notes.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + idx * 0.075;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.26);
    });
  }

  public playImpact(heavy = false, metal = false): void {
    if (heavy) {
      const ok1 = this.playSample('blast', 0.52, 0.92 + Math.random() * 0.14);
      this.playSample('blastFar', 0.28, 0.85);
      if (metal) this.playSample('metalCrash', 0.42, 0.95);
      if (ok1) return;
    } else {
      const ok = this.playSample('hit', 0.46, 0.9 + Math.random() * 0.2);
      if (ok) return;
    }

    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = heavy ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(heavy ? 110 : 150, now);
    osc.frequency.exponentialRampToValueAtTime(heavy ? 24 : 42, now + (heavy ? 0.42 : 0.18));
    gain.gain.setValueAtTime(heavy ? 0.3 : 0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.46 : 0.2));
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = heavy ? 320 : 500;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + (heavy ? 0.48 : 0.22));
  }

  public playBlackout(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    this.playSample('blastFar', 0.35, 0.65);
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.95);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(120, now + 0.95);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 1.05);
  }

  public playBikeBell(): void {
    if (this.playSample('bikeBell', 0.45, 0.98 + Math.random() * 0.06)) return;
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [0, 0.14].forEach((offset) => {
      if (!this.ctx || !this.sfxGain) return;
      [1860, 2790].forEach((freq, idx) => {
        if (!this.ctx || !this.sfxGain) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        const t = now + offset;
        osc.frequency.setValueAtTime(freq, t);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(idx === 0 ? 0.08 : 0.035, t + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(gain);
        gain.connect(this.sfxGain);
        osc.start(t);
        osc.stop(t + 0.36);
      });
    });
  }

  public dispose(): void {
    try {
      if (this.bgmEl) {
        this.bgmEl.pause();
        this.bgmEl.removeAttribute('src');
        this.bgmEl = null;
      }
      this.engineOsc?.stop();
      this.engineSubOsc?.stop();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup issues
    }
    this.ctx = null;
  }
}
