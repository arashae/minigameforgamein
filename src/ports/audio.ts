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
    master.gain.value = 0.8;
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
    wet.gain.value = 0.5;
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
      out.gain.linearRampToValueAtTime(volume, t0 + 0.014);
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

  /** ASMR water droplet: fast pitch drop with a soft resonant body. */
  private droplet(freq: number, delay = 0, volume = 0.09): void {
    this.voice({
      freq: freq * 1.9,
      freqEnd: freq,
      duration: 0.16,
      volume,
      delay,
      cutoff: 3200,
      partials: [[2, 0.12]],
      reverb: 0.55,
    });
    this.noise({
      duration: 0.03,
      volume: volume * 0.18,
      delay,
      filterType: 'bandpass',
      freq: freq * 2.4,
      q: 2.5,
      reverb: 0.4,
    });
  }

  /** Bubble pop: short upward blip. */
  private bubble(freq: number, delay = 0, volume = 0.07): void {
    this.voice({
      freq,
      freqEnd: freq * 2.6,
      duration: 0.09,
      volume,
      delay,
      cutoff: 2600,
      reverb: 0.5,
    });
  }

  /** Wet splash: lowpassed noise wash with droplets on top. */
  private splash(volume = 0.07, delay = 0): void {
    this.noise({
      duration: 0.32,
      volume,
      delay,
      filterType: 'lowpass',
      freq: 2400,
      freqEnd: 700,
      q: 0.6,
      reverb: 0.6,
    });
    this.droplet(720 + Math.random() * 240, delay + 0.05, volume * 0.8);
    this.droplet(980 + Math.random() * 300, delay + 0.11, volume * 0.6);
    this.droplet(620 + Math.random() * 200, delay + 0.17, volume * 0.5);
  }

  /** Juicy squelch: wobbling bandpassed noise over a bending tone. */
  private squelch(up: boolean, volume = 0.06): void {
    this.noise({
      duration: 0.26,
      volume,
      filterType: 'bandpass',
      freq: up ? 500 : 1100,
      freqEnd: up ? 1300 : 420,
      q: 3.2,
      reverb: 0.45,
    });
    this.voice({
      freq: up ? 300 : 620,
      freqEnd: up ? 640 : 280,
      type: 'triangle',
      duration: 0.26,
      volume: volume * 0.8,
      cutoff: 1600,
      reverb: 0.45,
    });
    this.bubble(up ? 420 : 700, 0.1, volume * 0.7);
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
    // Tomato plop into the can: droplet + little splash.
    const base = 660 * (0.96 + Math.random() * 0.08);
    this.droplet(base, 0, 0.1);
    this.splash(0.045, 0.02);
    this.droplet(base * 1.5, 0.09, 0.06);
  }

  playOverclockPlaced(): void {
    // Juicy squeeze up, finished with droplet sparkle.
    this.squelch(true, 0.065);
    this.droplet(1180, 0.16, 0.07);
    this.droplet(1560, 0.23, 0.05);
  }

  playOverclockRemoved(): void {
    this.squelch(false, 0.055);
    this.droplet(740, 0.15, 0.055);
  }

  playRejected(): void {
    // Wet, squishy thud.
    this.voice({
      freq: 190,
      freqEnd: 120,
      duration: 0.3,
      volume: 0.085,
      cutoff: 700,
      reverb: 0.4,
    });
    this.noise({
      duration: 0.16,
      volume: 0.03,
      filterType: 'lowpass',
      freq: 900,
      freqEnd: 350,
      q: 0.7,
      reverb: 0.4,
    });
  }

  playQuotaMet(): void {
    [587.33, 739.99, 880, 1174.66].forEach((f, idx) => {
      this.droplet(f, idx * 0.09, 0.085);
      this.bubble(f * 0.5, idx * 0.09, 0.04);
    });
    this.splash(0.05, 0.3);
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
    this.bubble(520, 0, 0.075);
    this.droplet(1046.5, 0.07, 0.07);
  }

  playClockTick(isTick: boolean, volume: number): void {
    const vol = Math.max(0.05, Math.min(0.85, volume));
    this.droplet(isTick ? 980 : 740, 0, vol * 0.16);
  }

  playRepairTap(pct: number): void {
    // Squishy squeeze that gets brighter as repair progresses.
    const t = Math.min(100, Math.max(0, pct)) / 100;
    this.noise({
      duration: 0.14,
      volume: 0.04,
      filterType: 'bandpass',
      freq: 600 + t * 700,
      freqEnd: 1100 + t * 900,
      q: 3,
      reverb: 0.4,
    });
    this.droplet(520 + t * 520, 0.02, 0.07);
  }

  playRepairDone(): void {
    [783.99, 1046.5, 1318.5].forEach((f, idx) => this.droplet(f, idx * 0.08, 0.08));
    this.splash(0.045, 0.2);
  }

  playFanfare(): void {
    // Droplet melody over a splash, warm chord underneath.
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
      this.droplet(f, idx * 0.11, 0.09);
    });
    this.splash(0.055, 0.42);
    [523.25, 659.25, 783.99].forEach((f) => {
      this.voice({
        freq: f,
        duration: 0.95,
        volume: 0.04,
        delay: 0.45,
        partials: [[2, 0.18]],
        reverb: 0.65,
      });
    });
  }

  playCoinClink(): void {
    const base = 1046.5 * (0.97 + Math.random() * 0.06);
    this.droplet(base, 0, 0.075);
    this.droplet(base * 1.335, 0.08, 0.06);
    this.bubble(base * 0.5, 0.03, 0.035);
  }

  startAlarm(): void {
    if (this.muted || this.alarmTimer !== null) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running' || !this.master) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      this.alarmHigh = true;
      osc.frequency.value = 740;
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(0.032, ctx.currentTime + 0.06);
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
        this.alarmOsc.frequency.setValueAtTime(this.alarmHigh ? 587 : 740, t);
        this.alarmOsc.frequency.exponentialRampToValueAtTime(
          this.alarmHigh ? 740 : 587,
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
