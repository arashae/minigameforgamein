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

  /** Raw tone, exactly as in the v0.5.1 player build. */
  private tone(freq: number, dur = 0.12, type: OscillatorType = 'sine', vol = 0.09, delay = 0): void {
    if (this.muted) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.master) return;
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = ctx.currentTime + delay;
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(vol, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {
      // Ignore audio errors
    }
  }

  private chord(freqs: readonly number[], gapMs: number, dur: number): void {
    freqs.forEach((f, k) => this.tone(f, dur, 'triangle', 0.12, (k * gapMs) / 1000));
  }

  private ding(): void {
    this.tone(660, 0.1, 'sine', 0.1);
    this.tone(880, 0.14, 'sine', 0.09);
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
    this.ding();
  }

  playOverclockPlaced(): void {
    this.tone(510, 0.1, 'square', 0.07);
  }

  playOverclockRemoved(): void {
    this.tone(390, 0.08, 'square', 0.06);
  }

  playRejected(): void {
    this.tone(180, 0.14, 'triangle', 0.11);
  }

  playQuotaMet(): void {
    this.chord([523, 659, 784, 1047], 110, 0.28);
  }

  playRunFailed(): void {
    this.chord([392, 330, 262, 196], 160, 0.3);
  }

  playShopOpened(): void {
    this.ding();
  }

  playClockTick(isTick: boolean, volume: number): void {
    if (this.muted) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.master) return;
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
      const t = ctx.currentTime;
      const vol = Math.max(0.05, Math.min(0.85, volume));
      const jitter = 0.97 + Math.random() * 0.06;
      // Filtered noise burst: the sharp mechanical click.
      const len = Math.floor(ctx.sampleRate * 0.06);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = (isTick ? 1.3 : 0.85) * jitter;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = (isTick ? 2600 : 1700) * jitter;
      bp.Q.value = 7;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + (isTick ? 0.045 : 0.055));
      src.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      src.start(t);
      src.stop(t + 0.07);
      // Low sine thock underneath: the body of the clock case.
      const osc = ctx.createOscillator();
      const g2 = ctx.createGain();
      const f0 = isTick ? 240 : 180;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0 * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.6 * jitter, t + 0.04);
      g2.gain.setValueAtTime(vol * 0.35, t);
      g2.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      osc.connect(g2);
      g2.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.06);
    } catch {
      // Ignore audio errors
    }
  }

  playRepairTap(pct: number): void {
    this.tone(300 + Math.round(3 * Math.min(100, Math.max(0, pct))), 0.08, 'square', 0.07);
  }

  playRepairDone(): void {
    this.ding();
  }

  playFanfare(): void {
    this.chord([523, 659, 784, 1047], 110, 0.28);
  }

  playCoinClink(): void {
    this.tone(1568, 0.07, 'sine', 0.09);
    this.tone(2093, 0.16, 'sine', 0.07, 0.055);
  }

  startAlarm(): void {
    if (this.muted || this.alarmTimer !== null) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || !this.master) return;
      if (ctx.state !== 'running') void ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      this.alarmHigh = true;
      osc.frequency.value = 880;
      gain.gain.value = 0.05;
      osc.connect(gain);
      gain.connect(this.master);
      osc.start();
      this.alarmOsc = osc;
      this.alarmGain = gain;
      this.alarmTimer = setInterval(() => {
        if (!this.alarmOsc || this.muted) {
          this.stopAlarm();
          return;
        }
        this.alarmHigh = !this.alarmHigh;
        this.alarmOsc.frequency.setValueAtTime(
          this.alarmHigh ? 880 : 220,
          this.ctx?.currentTime ?? 0,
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
