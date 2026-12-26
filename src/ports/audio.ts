export interface AudioSinkPort {
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  toggleMute(): boolean;
  playDelivery(): void;
  playOverclockPlaced(): void;
  playOverclockRemoved(): void;
  playRejected(): void;
  playQuotaMet(): void;
  playRunFailed(): void;
  playShopOpened(): void;
  playClockTick(isTick: boolean, volume: number): void;
  playRepairTap(pct: number): void;
  playRepairDone(): void;
  playFanfare(): void;
  playCoinClink(): void;
  startAlarm(): void;
  stopAlarm(): void;
  dispose(): void;
}

const MUTE_STORAGE_KEY = 'tomato-paste-factory-muted-v1';

interface VoiceOptions {
  freq: number;
  /** Pitch glide target (exponential), defaults to freq. */
  freqEnd?: number;
  type?: OscillatorType;
  duration?: number;
  volume?: number;
  /** Seconds from now to start. */
  delay?: number;
  /** Lowpass cutoff in Hz; omit for no filter. */
  cutoff?: number;
  /** Extra harmonic partials as [ratio, relativeGain] pairs. */
  partials?: readonly (readonly [number, number])[];
  /** Amount of reverb send, 0..1. */
  reverb?: number;
}

interface NoiseOptions {
  duration?: number;
  volume?: number;
  delay?: number;
  filterType?: BiquadFilterType;
  freq?: number;
  freqEnd?: number;
  q?: number;
  reverb?: number;
}

/**
 * Procedural SFX synth. Everything runs through a master gain into a
 * gentle compressor, with a generated-impulse convolver reverb send so
 * effects sit in a small room instead of sounding like raw beeps.
 * Each effect layers pitch-swept oscillators, harmonic partials, and
 * filtered noise — no audio assets needed.
 */
export class WebAudioSink implements AudioSinkPort {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverbSend: GainNode | null = null;
  private muted: boolean;
  private activeTimeouts = new Set<ReturnType<typeof setTimeout>>();
  private alarmOsc: OscillatorNode | null = null;
  private alarmGain: GainNode | null = null;
  private alarmTimer: ReturnType<typeof setInterval> | null = null;
  private alarmHigh = true;

  constructor() {
    let initialMuted = false;
    try {
      if (typeof localStorage !== 'undefined') {
        initialMuted = localStorage.getItem(MUTE_STORAGE_KEY) === '1';
      }
    } catch {
      initialMuted = false;
    }
    this.muted = initialMuted;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      if (!this.ctx || this.ctx.state === 'closed') {
        this.ctx = new Ctor();
        this.buildMasterChain(this.ctx);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private buildMasterChain(ctx: AudioContext): void {
    const master = ctx.createGain();
    master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.003;
    comp.release.value = 0.18;
    master.connect(comp);
    comp.connect(ctx.destination);
    this.master = master;

    // Short generated room impulse for the reverb send.
    const convolver = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 0.55);
    const impulse = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
      }
    }
    convolver.buffer = impulse;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    convolver.connect(wet);
    wet.connect(master);
    const send = ctx.createGain();
    send.gain.value = 1;
    send.connect(convolver);
    this.reverbSend = send;
  }

  private voice(opts: VoiceOptions): void {
    if (this.muted) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running' || !this.master) return;
      const {
        freq,
        freqEnd = freq,
        type = 'sine',
        duration = 0.15,
        volume = 0.1,
        delay = 0,
        cutoff,
        partials = [],
        reverb = 0.25,
      } = opts;
      const t0 = ctx.currentTime + delay;

      const out = ctx.createGain();
      out.gain.setValueAtTime(0, t0);
      out.gain.linearRampToValueAtTime(volume, t0 + 0.006);
      out.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);

      let head: AudioNode = out;
      if (cutoff) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = cutoff;
        filter.Q.value = 0.7;
        filter.connect(out);
        head = filter;
      }
      out.connect(this.master);
      if (reverb > 0 && this.reverbSend) {
        const sendGain = ctx.createGain();
        sendGain.gain.value = reverb;
        out.connect(sendGain);
        sendGain.connect(this.reverbSend);
      }

      const layers: (readonly [number, number])[] = [[1, 1], ...partials];
      for (const [ratio, rel] of layers) {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(freq * ratio, t0);
        if (freqEnd !== freq) {
          osc.frequency.exponentialRampToValueAtTime(
            Math.max(20, freqEnd * ratio),
            t0 + duration,
          );
        }
        if (rel === 1) {
          osc.connect(head);
        } else {
          const g = ctx.createGain();
          g.gain.value = rel;
          osc.connect(g);
          g.connect(head);
        }
        osc.start(t0);
        osc.stop(t0 + duration + 0.05);
      }
    } catch {
      // Swallow audio errors
    }
  }

  private noise(opts: NoiseOptions): void {
    if (this.muted) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running' || !this.master) return;
      const {
        duration = 0.08,
        volume = 0.08,
        delay = 0,
        filterType = 'bandpass',
        freq = 2000,
        freqEnd,
        q = 1,
        reverb = 0.15,
      } = opts;
      const t0 = ctx.currentTime + delay;
      const len = Math.max(1, Math.floor(ctx.sampleRate * duration));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.35));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType;
      filter.frequency.setValueAtTime(freq, t0);
      if (freqEnd) {
        filter.frequency.exponentialRampToValueAtTime(freqEnd, t0 + duration);
      }
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      if (reverb > 0 && this.reverbSend) {
        const sendGain = ctx.createGain();
        sendGain.gain.value = reverb;
        gain.connect(sendGain);
        sendGain.connect(this.reverbSend);
      }
      src.start(t0);
    } catch {
      // Ignore audio errors
    }
  }

  private arpeggio(
    freqs: readonly number[],
    gapSec: number,
    duration: number,
    type: OscillatorType = 'triangle',
    volume = 0.11,
  ): void {
    freqs.forEach((f, idx) => {
      this.voice({
        freq: f,
        type,
        duration,
        volume,
        delay: idx * gapSec,
        partials: [
          [2, 0.35],
          [3, 0.12],
        ],
        reverb: 0.4,
      });
    });
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopAlarm();
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
      }
    } catch {
      // Ignore storage errors
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      this.ensureContext();
      this.voice({ freq: 660, freqEnd: 880, duration: 0.12, volume: 0.07 });
    }
    return this.muted;
  }

  playDelivery(): void {
    // Can clink + cash pop, pitch nudged so repeats don't sound robotic.
    const base = 1180 * (0.97 + Math.random() * 0.06);
    this.voice({
      freq: base,
      duration: 0.14,
      volume: 0.075,
      partials: [
        [1.5, 0.5],
        [2.76, 0.22],
      ],
      reverb: 0.3,
    });
    this.voice({
      freq: base * 1.335,
      duration: 0.2,
      volume: 0.06,
      delay: 0.05,
      partials: [[2, 0.3]],
      reverb: 0.35,
    });
    this.noise({ duration: 0.04, volume: 0.025, freq: 5200, q: 0.8 });
  }

  playOverclockPlaced(): void {
    // Electric zap up + sparkle.
    this.voice({
      freq: 320,
      freqEnd: 1420,
      type: 'sawtooth',
      duration: 0.16,
      volume: 0.055,
      cutoff: 3800,
      reverb: 0.2,
    });
    this.noise({
      duration: 0.12,
      volume: 0.04,
      filterType: 'highpass',
      freq: 2600,
      freqEnd: 6400,
      q: 0.7,
    });
    this.voice({
      freq: 1760,
      duration: 0.22,
      volume: 0.05,
      delay: 0.07,
      partials: [[2, 0.35]],
      reverb: 0.45,
    });
  }

  playOverclockRemoved(): void {
    this.voice({
      freq: 980,
      freqEnd: 340,
      type: 'sawtooth',
      duration: 0.14,
      volume: 0.04,
      cutoff: 2600,
      reverb: 0.15,
    });
    this.noise({
      duration: 0.08,
      volume: 0.025,
      filterType: 'highpass',
      freq: 4200,
      freqEnd: 1800,
      q: 0.7,
    });
  }

  playRejected(): void {
    this.voice({
      freq: 165,
      freqEnd: 110,
      type: 'square',
      duration: 0.18,
      volume: 0.06,
      cutoff: 900,
      reverb: 0.1,
    });
    this.voice({
      freq: 165,
      freqEnd: 110,
      type: 'square',
      duration: 0.16,
      volume: 0.05,
      delay: 0.09,
      cutoff: 900,
      reverb: 0.1,
    });
  }

  playQuotaMet(): void {
    this.arpeggio([523.25, 659.25, 783.99, 1046.5], 0.1, 0.34);
    this.noise({ duration: 0.25, volume: 0.02, freq: 6800, q: 0.6, delay: 0.28, reverb: 0.5 });
  }

  playRunFailed(): void {
    [392, 329.63, 261.63, 196].forEach((f, idx) => {
      this.voice({
        freq: f,
        freqEnd: f * 0.94,
        type: 'triangle',
        duration: 0.42,
        volume: 0.1,
        delay: idx * 0.17,
        cutoff: 1400,
        partials: [[2, 0.2]],
        reverb: 0.45,
      });
    });
    this.voice({ freq: 98, duration: 0.7, volume: 0.09, delay: 0.5, reverb: 0.4 });
  }

  playShopOpened(): void {
    // Soft pop + register chime.
    this.voice({ freq: 520, freqEnd: 780, duration: 0.1, volume: 0.06, reverb: 0.25 });
    this.voice({
      freq: 1318.5,
      duration: 0.26,
      volume: 0.055,
      delay: 0.06,
      partials: [
        [2, 0.3],
        [3.01, 0.12],
      ],
      reverb: 0.45,
    });
  }

  playClockTick(isTick: boolean, volume: number): void {
    const vol = Math.max(0.05, Math.min(0.85, volume));
    this.noise({
      duration: 0.045,
      volume: vol * 0.4,
      freq: (isTick ? 2600 : 1700) * (0.97 + Math.random() * 0.06),
      q: 7,
      reverb: 0.05,
    });
    this.voice({
      freq: isTick ? 240 : 180,
      freqEnd: isTick ? 144 : 108,
      duration: 0.055,
      volume: vol * 0.13,
      reverb: 0.05,
    });
  }

  playRepairTap(pct: number): void {
    // Metallic wrench clank, rising in pitch as repair progresses.
    const base = 420 + Math.min(100, Math.max(0, pct)) * 5.2;
    this.voice({
      freq: base,
      duration: 0.1,
      volume: 0.07,
      partials: [
        [2.76, 0.45],
        [5.4, 0.18],
        [8.9, 0.07],
      ],
      reverb: 0.3,
    });
    this.noise({ duration: 0.035, volume: 0.035, freq: 3400, q: 1.2 });
  }

  playRepairDone(): void {
    this.arpeggio([587.33, 783.99, 1046.5], 0.07, 0.3);
    this.noise({ duration: 0.18, volume: 0.018, freq: 7200, q: 0.6, delay: 0.16, reverb: 0.5 });
  }

  playFanfare(): void {
    // Brass-ish saw arpeggio into a held major chord.
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      this.voice({
        freq: f,
        type: 'sawtooth',
        duration: 0.3,
        volume: 0.045,
        delay: idx * 0.085,
        cutoff: 2400,
        partials: [[2, 0.25]],
        reverb: 0.45,
      });
    });
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => {
      this.voice({
        freq: f,
        type: 'triangle',
        duration: 0.65,
        volume: 0.055,
        delay: 0.36,
        partials: [[2, 0.3]],
        reverb: 0.55,
      });
    });
  }

  playCoinClink(): void {
    const base = 1568 * (0.98 + Math.random() * 0.04);
    this.voice({
      freq: base,
      duration: 0.22,
      volume: 0.06,
      partials: [
        [1.5, 0.45],
        [2.09, 0.3],
        [2.94, 0.14],
      ],
      reverb: 0.4,
    });
    this.voice({
      freq: base * 1.335,
      duration: 0.3,
      volume: 0.045,
      delay: 0.04,
      partials: [[2, 0.25]],
      reverb: 0.45,
    });
  }

  startAlarm(): void {
    if (this.muted || this.alarmTimer !== null) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running' || !this.master) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      this.alarmHigh = true;
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.05, ctx.currentTime + 0.04);
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 2400;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      if (this.reverbSend) {
        const sendGain = ctx.createGain();
        sendGain.gain.value = 0.3;
        gain.connect(sendGain);
        sendGain.connect(this.reverbSend);
      }
      osc.start();
      this.alarmOsc = osc;
      this.alarmGain = gain;
      this.alarmTimer = setInterval(() => {
        if (!this.alarmOsc || this.muted) {
          this.stopAlarm();
          return;
        }
        this.alarmHigh = !this.alarmHigh;
        const t = this.ctx?.currentTime ?? 0;
        this.alarmOsc.frequency.cancelScheduledValues(t);
        this.alarmOsc.frequency.setValueAtTime(this.alarmHigh ? 660 : 880, t);
        this.alarmOsc.frequency.exponentialRampToValueAtTime(
          this.alarmHigh ? 880 : 660,
          t + 0.09,
        );
      }, 450);
    } catch {
      this.stopAlarm();
    }
  }

  stopAlarm(): void {
    if (this.alarmTimer !== null) {
      clearInterval(this.alarmTimer);
      this.alarmTimer = null;
    }
    if (this.alarmOsc) {
      try {
        this.alarmOsc.stop();
        this.alarmOsc.disconnect();
      } catch {
        // Ignore already-stopped oscillator
      }
      this.alarmOsc = null;
    }
    if (this.alarmGain) {
      try {
        this.alarmGain.disconnect();
      } catch {
        // Ignore
      }
      this.alarmGain = null;
    }
  }

  dispose(): void {
    this.stopAlarm();
    for (const t of this.activeTimeouts) {
      clearTimeout(t);
    }
    this.activeTimeouts.clear();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.master = null;
    this.reverbSend = null;
  }
}
