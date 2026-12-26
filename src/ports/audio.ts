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
  private tapBuffer: AudioBuffer | null = null;
  private tapLoading = false;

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
    // Browsers only start audio inside a user gesture. Unlock (and preload
    // the tap sample) on the first tap/keypress so later sounds can play.
    if (typeof window !== 'undefined') {
      const unlock = () => {
        const ctx = this.ensureContext();
        if (ctx) {
          void ctx.resume().catch(() => {});
          this.ensureTapSample(ctx);
        }
        if (ctx && ctx.state === 'running') {
          window.removeEventListener('pointerdown', unlock);
          window.removeEventListener('keydown', unlock);
          window.removeEventListener('touchend', unlock);
        }
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('keydown', unlock);
      window.addEventListener('touchend', unlock);
    }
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
        this.ensureTapSample(this.ctx);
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
    master.gain.value = 1;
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
      if (!ctx || !this.master) return;
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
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
      if (!ctx || !this.master) return;
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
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

  /** Load the ball-tap sample once; effects pitch-shift it into variations. */
  private ensureTapSample(ctx: AudioContext): void {
    if (this.tapBuffer || this.tapLoading) return;
    this.tapLoading = true;
    const url = `${import.meta.env.BASE_URL}assets/sfx/ball-tap.mp3`;
    fetch(url)
      .then((res) => res.arrayBuffer())
      .then(
        (data) =>
          new Promise<AudioBuffer>((resolve, reject) => {
            // Callback form: Safari does not reliably return a promise here.
            const maybePromise = ctx.decodeAudioData(data, resolve, reject) as
              | Promise<AudioBuffer>
              | undefined;
            if (maybePromise && typeof maybePromise.then === 'function') {
              maybePromise.then(resolve, reject);
            }
          }),
      )
      .then((buffer) => {
        this.tapBuffer = buffer;
      })
      .catch(() => {
        // Sample unavailable: synth fallbacks cover every effect.
      })
      .finally(() => {
        this.tapLoading = false;
      });
  }

  /**
   * One version of the ball-tap sound: playbackRate shifts pitch/speed,
   * cutoff darkens it. Returns false when the sample is not loaded yet.
   */
  private tap(rate = 1, volume = 0.5, delay = 0, cutoff?: number): boolean {
    if (this.muted) return true;
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.master) return false;
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
      this.ensureTapSample(ctx);
      if (!this.tapBuffer) return false;
      const t0 = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.tapBuffer;
      src.playbackRate.value = rate;
      const gain = ctx.createGain();
      gain.gain.value = volume;
      let headNode: AudioNode = gain;
      if (cutoff) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = cutoff;
        filter.connect(gain);
        headNode = filter;
      }
      src.connect(headNode);
      gain.connect(this.master);
      if (this.reverbSend) {
        const sendGain = ctx.createGain();
        sendGain.gain.value = 0.25;
        gain.connect(sendGain);
        sendGain.connect(this.reverbSend);
      }
      src.start(t0);
      return true;
    } catch {
      return false;
    }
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
      const ctx = this.ensureContext();
      if (ctx) void ctx.resume().catch(() => {});
      if (!this.tap(1.25, 0.9)) {
        this.voice({ freq: 660, freqEnd: 880, duration: 0.12, volume: 0.1 });
      }
    }
    // eslint-disable-next-line no-console
    console.info('[audio] muted=%s state=%s sample=%s', this.muted, this.ctx?.state, !!this.tapBuffer);
    return this.muted;
  }

  playDelivery(): void {
    if (!this.tap(1 + Math.random() * 0.15, 0.9)) this.droplet(660, 0, 0.1);
  }

  playOverclockPlaced(): void {
    if (!this.tap(1.35, 0.95)) this.droplet(1046.5, 0, 0.09);
  }

  playOverclockRemoved(): void {
    if (!this.tap(0.8, 0.9)) this.droplet(587.33, 0, 0.09);
  }

  playRejected(): void {
    // Deep, dark, slowed tap.
    if (!this.tap(0.55, 1, 0, 900)) {
      this.voice({ freq: 190, freqEnd: 120, duration: 0.3, volume: 0.085, cutoff: 700 });
    }
  }

  playQuotaMet(): void {
    if (!this.tap(1.5, 0.95)) this.droplet(1174.66, 0, 0.1);
  }

  playRunFailed(): void {
    if (!this.tap(0.6, 1, 0, 1100)) this.droplet(392, 0, 0.1);
  }

  playShopOpened(): void {
    if (!this.tap(1.25, 0.85)) this.droplet(1046.5, 0, 0.08);
  }

  playClockTick(isTick: boolean, volume: number): void {
    const vol = Math.max(0.05, Math.min(0.85, volume));
    if (!this.tap(isTick ? 1.4 : 1.15, vol * 0.35, 0, 3800)) {
      this.droplet(isTick ? 980 : 740, 0, vol * 0.16);
    }
  }

  playRepairTap(pct: number): void {
    const t = Math.min(100, Math.max(0, pct)) / 100;
    if (!this.tap(0.75 + t * 0.65, 0.9)) this.droplet(520 + t * 520, 0, 0.08);
  }

  playRepairDone(): void {
    if (!this.tap(1.6, 0.95)) this.droplet(1318.5, 0, 0.1);
  }

  playFanfare(): void {
    if (!this.tap(1.85, 1)) this.droplet(1568, 0, 0.11);
  }

  playCoinClink(): void {
    if (!this.tap(1.9, 0.8)) this.droplet(1396.9, 0, 0.09);
  }

  startAlarm(): void {
    if (this.muted || this.alarmTimer !== null) return;
    this.alarmHigh = true;
    const ring = () => {
      if (this.muted) {
        this.stopAlarm();
        return;
      }
      this.alarmHigh = !this.alarmHigh;
      if (!this.tap(this.alarmHigh ? 1.3 : 1.05, 0.7)) {
        this.droplet(this.alarmHigh ? 880 : 740, 0, 0.07);
      }
    };
    ring();
    this.alarmTimer = setInterval(ring, 450);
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
