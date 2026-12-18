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
  playTickToc(secondsLeft: number): void;
  playRepairTap(repairPct: number): void;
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
  private alarmTimer: ReturnType<typeof setInterval> | null = null;
  private alarmOsc: OscillatorNode | null = null;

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

  playTickToc(secondsLeft: number): void {
    if (this.muted) return;
    const isTick = secondsLeft % 2 === 1;
    const vol = Math.min(0.8, 0.35 + (5 - Math.max(1, Math.min(5, secondsLeft))) * 0.11);
    const freq = isTick ? 240 : 180;
    this.tone(freq, 0.05, 'sine', vol * 0.18);
  }

  playRepairTap(repairPct: number): void {
    this.tone(300 + Math.round(3 * repairPct), 0.08, 'square', 0.07);
  }

  playCoinClink(): void {
    this.tone(1568, 0.08, 'sine', 0.08);
    const timer = setTimeout(() => {
      this.activeTimeouts.delete(timer);
      this.tone(2093, 0.12, 'sine', 0.06);
    }, 40);
    this.activeTimeouts.add(timer);
  }

  startAlarm(): void {
    if (this.muted || this.alarmTimer !== null) return;
    try {
      const ctx = this.ensureContext();
      if (!ctx || ctx.state !== 'running') return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      gain.gain.value = 0.04;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      this.alarmOsc = osc;
      let high = true;
      this.alarmTimer = setInterval(() => {
        high = !high;
        if (this.alarmOsc) {
          this.alarmOsc.frequency.value = high ? 880 : 220;
        }
      }, 450);
    } catch {
      // ignore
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
        // ignore
      }
      this.alarmOsc = null;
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
