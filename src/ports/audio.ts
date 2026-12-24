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

export class WebAudioSink implements AudioSinkPort {
  private ctx: AudioContext | null = null;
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
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private tone(
    freq: number,
    durationSec: number = 0.12,
    type: OscillatorType = 'sine',
    volume: number = 0.09,
  ): void {
    if (this.muted) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running') return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const now = ctx.currentTime;
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + durationSec);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + durationSec + 0.02);
    } catch {
      // Swallow audio errors per TDD §4.2 & §13
    }
  }

  private chord(freqs: readonly number[], gapMs: number, durationSec: number): void {
    if (this.muted) return;
    freqs.forEach((f, idx) => {
      const timer = setTimeout(() => {
        this.activeTimeouts.delete(timer);
        this.tone(f, durationSec, 'triangle', 0.12);
      }, idx * gapMs);
      this.activeTimeouts.add(timer);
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
      this.tone(660, 0.1, 'sine', 0.08);
    }
    return this.muted;
  }

  playDelivery(): void {
    this.tone(660, 0.1, 'sine', 0.1);
    const timer = setTimeout(() => {
      this.activeTimeouts.delete(timer);
      this.tone(880, 0.14, 'sine', 0.09);
    }, 55);
    this.activeTimeouts.add(timer);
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
    this.tone(980, 0.12, 'sine', 0.09);
  }

  playClockTick(isTick: boolean, volume: number): void {
    if (this.muted) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running') return;
      const now = ctx.currentTime;
      const vol = Math.max(0.05, Math.min(0.85, volume));
      // Short filtered noise click
      const len = Math.floor(ctx.sampleRate * 0.045);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.25));
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = (isTick ? 2600 : 1700) * (0.97 + Math.random() * 0.06);
      filter.Q.value = 7;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.45, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);
      // Quiet low thock
      const osc = ctx.createOscillator();
      const oGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(isTick ? 240 : 180, now);
      osc.frequency.exponentialRampToValueAtTime(isTick ? 144 : 108, now + 0.05);
      oGain.gain.setValueAtTime(vol * 0.14, now);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
      osc.connect(oGain);
      oGain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.06);
    } catch {
      // Ignore audio errors
    }
  }

  playRepairTap(pct: number): void {
    const freq = 340 + Math.min(100, Math.max(0, pct)) * 3.8;
    this.tone(freq, 0.09, 'triangle', 0.1);
  }

  playRepairDone(): void {
    this.chord([587, 784, 1047], 75, 0.22);
  }

  playFanfare(): void {
    this.chord([523, 659, 784, 1047, 1319], 85, 0.28);
  }

  playCoinClink(): void {
    this.tone(1568, 0.11, 'sine', 0.07);
    const t = setTimeout(() => {
      this.activeTimeouts.delete(t);
      this.tone(2093, 0.16, 'sine', 0.055);
    }, 35);
    this.activeTimeouts.add(t);
  }

  startAlarm(): void {
    if (this.muted || this.alarmTimer !== null) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running') return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      this.alarmHigh = true;
      osc.frequency.value = 880;
      gain.gain.value = 0.045;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this.alarmOsc = osc;
      this.alarmGain = gain;
      this.alarmTimer = setInterval(() => {
        if (!this.alarmOsc || this.muted) {
          this.stopAlarm();
          return;
        }
        this.alarmHigh = !this.alarmHigh;
        this.alarmOsc.frequency.value = this.alarmHigh ? 880 : 220;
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
  }
}
