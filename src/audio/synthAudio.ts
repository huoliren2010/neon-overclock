// 64-Step Procedural Dark Synthwave & Polyphonic Combat SFX Engine (Zero external MP3s)

const MAX_CONCURRENT_VOICES = 22;

// MIDI-to-Hz helper
function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// 64-step D-Minor Dark Synthwave Progression (4 bars x 16 steps):
// Bar 1: Dm (D2=38) | Bar 2: F (F2=41) | Bar 3: Gm (G2=43) | Bar 4: A7/Bb -> A (Bb2=46, A2=45)
const BASS_64: readonly number[] = [
  // Bar 1 (D2 octave pulse)
  38, 38, 50, 38, 38, 38, 50, 38, 38, 38, 50, 38, 41, 38, 45, 38,
  // Bar 2 (F2 drive)
  41, 41, 53, 41, 41, 41, 53, 41, 41, 41, 53, 41, 43, 41, 48, 41,
  // Bar 3 (G2 tension)
  43, 43, 55, 43, 43, 43, 55, 43, 43, 43, 55, 43, 46, 45, 43, 41,
  // Bar 4 (Bb2 -> A2 turnaround)
  46, 46, 58, 46, 46, 46, 58, 46, 45, 45, 57, 45, 49, 45, 52, 45,
];

// 64-step Cyber Arpeggio Lead (0 = rest)
const ARP_64: readonly number[] = [
  // Bar 1 (Dm9)
  62, 0, 65, 69, 74, 69, 65, 69, 76, 0, 74, 69, 65, 69, 72, 69,
  // Bar 2 (Fmaj7)
  65, 0, 69, 72, 76, 72, 69, 72, 77, 0, 76, 72, 69, 72, 74, 72,
  // Bar 3 (Gm7)
  67, 0, 70, 74, 79, 74, 70, 74, 77, 0, 74, 70, 67, 70, 74, 77,
  // Bar 4 (Bb -> A7#9 cyber climax)
  70, 0, 74, 77, 82, 77, 74, 70, 69, 73, 76, 81, 79, 76, 73, 69,
];

// D-minor pentatonic scale for ascending pickup combo chimes
const PICKUP_SCALE_MIDI = [62, 65, 67, 69, 72, 74, 77, 79, 81, 84, 86];

export class SynthAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private muted = false;
  private bgmRunning = false;
  private bgmPaused = false;
  private stepIndex = 0;
  private stepTimerId: ReturnType<typeof setInterval> | null = null;
  private activeVoices = 0;

  private pickupCombo = 0;
  private lastPickupAt = 0;
  private lastSfxTimestamp: Record<string, number> = {};

  constructor(initialMuted = false) {
    this.muted = initialMuted;
  }

  isMuted(): boolean {
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = this.muted ? 0 : 0.65;

        // Gentle master limiter/compressor prevents clipping in 500-mob combat
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        comp.attack.value = 0.004;
        comp.release.value = 0.16;

        this.bgmGain = this.ctx.createGain();
        this.bgmGain.gain.value = 0.34;

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = 0.52;

        this.bgmGain.connect(comp);
        this.sfxGain.connect(comp);
        comp.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.noiseBuffer = this.buildNoiseBuffer(this.ctx);
      }

      if (this.ctx.state === 'suspended' && !this.muted && !this.bgmPaused) {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Safe no-op in restricted headless browsers
    }
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let seed = 0x12345678;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 2147483648 - 1) * 0.8;
    }
    return buf;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, now, 0.03);
      if (!muted && !this.bgmPaused && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    }
  }

  startBgm(): void {
    this.bgmRunning = true;
    this.bgmPaused = false;
    this.unlock();
    if (this.stepTimerId !== null) return;

    // 126 BPM -> 16th note = ~119ms
    this.stepTimerId = setInterval(() => {
      this.tickSequencerStep();
    }, 119);
  }

  setPaused(paused: boolean): void {
    this.bgmPaused = paused;
    if (!this.ctx) return;
    try {
      if (paused && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      } else if (!paused && !this.muted && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  stopBgm(): void {
    this.bgmRunning = false;
    this.stepIndex = 0;
    if (this.stepTimerId !== null) {
      clearInterval(this.stepTimerId);
      this.stepTimerId = null;
    }
  }

  private tryAcquireVoice(durationSec: number, tag?: string, minIntervalMs = 35): boolean {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    if (this.activeVoices >= MAX_CONCURRENT_VOICES) return false;

    if (tag) {
      const nowMs = performance.now();
      const prev = this.lastSfxTimestamp[tag] ?? 0;
      if (nowMs - prev < minIntervalMs) return false;
      this.lastSfxTimestamp[tag] = nowMs;
    }

    this.activeVoices += 1;
    setTimeout(() => {
      this.activeVoices = Math.max(0, this.activeVoices - 1);
    }, Math.max(40, Math.ceil(durationSec * 1000)));
    return true;
  }

  private tickSequencerStep(): void {
    if (!this.bgmRunning || this.bgmPaused || this.muted) return;
    if (!this.ctx || !this.bgmGain || this.ctx.state !== 'running') return;

    const step = this.stepIndex % 64;
    this.stepIndex = (this.stepIndex + 1) % 64;
    const now = this.ctx.currentTime;

    // 1. Filtered Sawtooth Synthwave Bassline
    const bassMidi = BASS_64[step];
    if (bassMidi > 0 && this.activeVoices < MAX_CONCURRENT_VOICES) {
      this.scheduleFilteredTone(
        midiToHz(bassMidi),
        'sawtooth',
        now,
        0.105,
        0.24,
        step % 4 === 2 ? 980 : 620,
        this.bgmGain
      );
    }

    // 2. Dynamic Filter-Swept Triangle/Saw Arpeggio (64-step 4-bar contour)
    const arpMidi = ARP_64[step];
    if (arpMidi > 0 && this.activeVoices < MAX_CONCURRENT_VOICES) {
      const filterSweep = 950 + Math.sin((step / 64) * Math.PI * 2) * 580 + (step >= 48 ? 350 : 0);
      this.scheduleFilteredTone(
        midiToHz(arpMidi),
        step >= 32 ? 'sawtooth' : 'triangle',
        now,
        0.095,
        0.12,
        filterSweep,
        this.bgmGain
      );
    }

    // 3. Soft punchy electronic kick on quarter beats & brushed hi-hat on off-beats
    if (step % 4 === 0) {
      this.scheduleKick(now, 0.24, this.bgmGain);
    } else if (step % 2 === 1 && this.noiseBuffer) {
      this.scheduleHat(now, step % 4 === 2 ? 0.055 : 0.032, this.bgmGain);
    }
  }

  private scheduleFilteredTone(
    freq: number,
    type: OscillatorType,
    startTime: number,
    dur: number,
    peakGain: number,
    cutoffHz: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(180, cutoffHz * 0.42), startTime + dur);
    filter.Q.value = 1.8;

    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc.start(startTime);
    osc.stop(startTime + dur + 0.01);
  }

  private scheduleKick(startTime: number, peakGain: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, startTime);
    osc.frequency.exponentialRampToValueAtTime(38, startTime + 0.11);

    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.12);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + 0.13);
  }

  private scheduleHat(startTime: number, peakGain: number, dest: AudioNode): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 6800;
    filter.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.045);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(startTime);
    src.stop(startTime + 0.05);
  }

  playGlaiveSlash(): void {
    if (!this.tryAcquireVoice(0.16, 'glaive', 55) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Plasma blade frequency glide + bandpass wind whoosh
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.14);

    filter.type = 'lowpass';
    filter.frequency.value = 1850;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  playRailgun(): void {
    if (!this.tryAcquireVoice(0.18, 'rail', 60) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1480, now);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.16);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2900, now);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.16);

    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  playMissileLaunch(): void {
    if (!this.tryAcquireVoice(0.15, 'missile', 70) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(790, now + 0.13);

    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  playExplosion(heavy = false): void {
    if (!this.tryAcquireVoice(0.28, 'boom', 50) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;

    // Sub-bass impact drop
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(heavy ? 115 : 145, now);
    sub.frequency.exponentialRampToValueAtTime(32, now + (heavy ? 0.28 : 0.19));
    subGain.gain.setValueAtTime(heavy ? 0.32 : 0.2, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.29 : 0.2));
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 0.3);

    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(heavy ? 1100 : 880, now);
      lp.frequency.exponentialRampToValueAtTime(160, now + 0.22);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(heavy ? 0.22 : 0.13, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + 0.24);
    }
  }

  playPickup(): void {
    if (!this.tryAcquireVoice(0.11, 'pickup', 32) || !this.ctx || !this.sfxGain) return;
    const nowMs = performance.now();
    if (nowMs - this.lastPickupAt < 420) {
      this.pickupCombo = Math.min(PICKUP_SCALE_MIDI.length - 1, this.pickupCombo + 1);
    } else {
      this.pickupCombo = 0;
    }
    this.lastPickupAt = nowMs;

    const midi = PICKUP_SCALE_MIDI[this.pickupCombo];
    const now = this.ctx.currentTime;
    this.scheduleFilteredTone(midiToHz(midi), 'triangle', now, 0.095, 0.14, 2400, this.sfxGain);
  }

  playPerfectDodge(): void {
    if (!this.tryAcquireVoice(0.36, 'dodge', 120) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Time-dilation filter down-sweep + crystalline harmonic chime
    this.scheduleFilteredTone(880, 'sine', now, 0.32, 0.22, 2200, this.sfxGain);
    this.scheduleFilteredTone(1320, 'triangle', now + 0.04, 0.28, 0.16, 2600, this.sfxGain);
  }

  playUltimate(): void {
    if (!this.tryAcquireVoice(0.45, 'ult', 200) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.scheduleFilteredTone(220, 'sawtooth', now, 0.42, 0.26, 2200, this.sfxGain);
    this.scheduleFilteredTone(440, 'triangle', now + 0.05, 0.38, 0.2, 2800, this.sfxGain);
    this.playExplosion(true);
  }

  playBossAlert(): void {
    if (!this.tryAcquireVoice(0.5, 'boss_alert', 400) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    for (let i = 0; i < 2; i++) {
      const t = now + i * 0.22;
      this.scheduleFilteredTone(185, 'sawtooth', t, 0.18, 0.24, 1100, this.sfxGain);
    }
  }

  playUiClick(gold = false): void {
    this.unlock();
    if (!this.tryAcquireVoice(0.08, 'ui', 20) || !this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.scheduleFilteredTone(gold ? 784 : 587, 'triangle', now, 0.07, 0.13, 2200, this.sfxGain);
  }
}
