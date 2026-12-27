import * as Tone from 'tone';
import type * as ToneTypes from 'tone';

export interface AudioSinkPort {
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  toggleMute(): boolean;
  playDelivery(): void;
  setFactoryAmbience(on: boolean): void;
  playStationProduce(stationIndex: number): void;
  setFactoryActivity(busyCount: number): void;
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

type ToneModule = typeof ToneTypes;

interface Rig {
  pluck: ToneTypes.PolySynth;
  pad: ToneTypes.PolySynth;
  membrane: ToneTypes.MembraneSynth;
  metal: ToneTypes.MetalSynth;
  noise: ToneTypes.NoiseSynth;
  noiseFilter: ToneTypes.Filter;
  steam: ToneTypes.NoiseSynth;
  steamFilter: ToneTypes.Filter;
  ambienceGain: ToneTypes.Gain;
  ambienceFilter: ToneTypes.Filter;
  actionGain: ToneTypes.Gain;
  actionMembrane: ToneTypes.MembraneSynth;
  alarmSynth: ToneTypes.Synth;
  beepSynth: ToneTypes.Synth;
  master: ToneTypes.Gain;
}

/**
 * Professional soft SFX built on Tone.js (statically bundled so iOS
 * never has to fetch a lazy chunk inside the unlock gesture).
 *
 * Signal chain: instruments -> gentle lowpass -> chorus -> Freeverb,
 * mastered through a compressor + limiter so nothing ever spikes.
 * Palette: marimba-like FM plucks, soft membrane thumps, quiet metal
 * sparkle, and brushed noise — warm and rounded, never harsh.
 */
export class WebAudioSink implements AudioSinkPort {
  private muted: boolean;
  private tone: ToneModule | null = null;
  private rig: Rig | null = null;
  private loading = false;
  private alarmTimer: ReturnType<typeof setInterval> | null = null;
  private alarmHigh = true;
  private deliveryStep = 0;
  private rawContext: AudioContext | null = null;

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
    if (typeof window !== 'undefined') {
      // iOS (Safari + Chrome) only unlocks audio when a context is
      // created/resumed synchronously inside the gesture handler, and
      // it re-suspends on interruptions — so keep listening and resume
      // on every gesture, not just the first.
      const unlock = () => {
        this.unlockRawContext();
        void this.ensureRig();
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('keydown', unlock);
      window.addEventListener('touchend', unlock);
    }
  }

  private unlockRawContext(): void {
    try {
      if (!this.rawContext) {
        const Ctor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return;
        this.rawContext = new Ctor();
      }
      if (this.rawContext.state === 'running') return;
      void this.rawContext.resume().catch(() => undefined);
      // Silent buffer blip: the classic iOS unlock (only while suspended).
      const buffer = this.rawContext.createBuffer(1, 1, 22050);
      const source = this.rawContext.createBufferSource();
      source.buffer = buffer;
      source.connect(this.rawContext.destination);
      source.start(0);
    } catch {
      // Audio must never crash the game.
    }
  }

  private async ensureRig(): Promise<Rig | null> {
    if (this.rig) {
      if (this.tone && this.tone.getContext().state !== 'running') {
        await this.tone.start().catch(() => undefined);
      }
      return this.rig;
    }
    if (this.loading) return null;
    this.loading = true;
    try {
      this.tone = Tone;
      // Reuse the context unlocked inside the user gesture (iOS).
      if (this.rawContext && Tone.getContext().rawContext !== this.rawContext) {
        Tone.setContext(new Tone.Context({ context: this.rawContext }));
      }
      await Tone.start();
      if (this.rawContext && this.rawContext.state !== 'running') {
        await this.rawContext.resume().catch(() => undefined);
      }
      Tone.getDestination().mute = this.muted;

      // Mastering: compressor -> limiter -> out. Soft ceiling, no spikes.
      const limiter = new Tone.Limiter(-3).toDestination();
      const compressor = new Tone.Compressor(-20, 3).connect(limiter);
      const master = new Tone.Gain(0.9).connect(compressor);

      // Space: warm Freeverb + a whisper of chorus, lowpassed for softness.
      const reverb = new Tone.Freeverb({ roomSize: 0.72, dampening: 3200, wet: 0.32 }).connect(master);
      const chorus = new Tone.Chorus(1.6, 3.5, 0.18).connect(reverb).start();
      const warmth = new Tone.Filter(3400, 'lowpass').connect(chorus);

      const pluck = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3.01,
        modulationIndex: 9,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.004, decay: 0.38, sustain: 0, release: 1.1 },
        modulation: { type: 'triangle' },
        modulationEnvelope: { attack: 0.002, decay: 0.16, sustain: 0, release: 0.5 },
      });
      pluck.maxPolyphony = 16;
      pluck.volume.value = -13;
      pluck.connect(warmth);

      const pad = new Tone.PolySynth(Tone.AMSynth, {
        harmonicity: 2,
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.09, decay: 0.5, sustain: 0.45, release: 1.6 },
        modulation: { type: 'sine' },
        modulationEnvelope: { attack: 0.12, decay: 0.4, sustain: 0.4, release: 1.2 },
      });
      pad.maxPolyphony = 8;
      pad.volume.value = -19;
      pad.connect(warmth);

      const membrane = new Tone.MembraneSynth({
        pitchDecay: 0.018,
        octaves: 3.2,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.002, decay: 0.34, sustain: 0, release: 0.6 },
      });
      membrane.volume.value = -17;
      membrane.connect(master);
      membrane.connect(reverb);

      const metal = new Tone.MetalSynth({
        envelope: { attack: 0.001, decay: 0.55, release: 0.9 },
        harmonicity: 5.1,
        modulationIndex: 18,
        resonance: 2400,
        octaves: 1.2,
      });
      metal.volume.value = -34;
      metal.connect(warmth);

      const noiseFilter = new Tone.Filter(1600, 'bandpass');
      noiseFilter.Q.value = 0.9;
      noiseFilter.connect(warmth);
      const noise = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.003, decay: 0.12, sustain: 0, release: 0.08 },
      });
      noise.volume.value = -26;
      noise.connect(noiseFilter);

      // Steam: pink noise through a sweeping bandpass (hiss / pneumatic).
      const steamFilter = new Tone.Filter(900, 'bandpass');
      steamFilter.Q.value = 0.7;
      steamFilter.connect(warmth);
      const steam = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.04, decay: 0.3, sustain: 0.2, release: 0.25 },
      });
      steam.volume.value = -24;
      steam.connect(steamFilter);

      // Factory ambience: constant soft background — low machinery
      // rumble (pink noise through a lowpass), a faint 50Hz mains hum,
      // and slow swells, like standing inside a working factory.
      const ambienceGain = new Tone.Gain(0).connect(master);
      const ambienceFilter = new Tone.Filter(340, 'lowpass').connect(ambienceGain);
      const ambienceNoise = new Tone.Noise('pink').connect(ambienceFilter);
      ambienceNoise.volume.value = -13;
      const ambienceHum = new Tone.Oscillator(50, 'sine').connect(ambienceGain);
      ambienceHum.volume.value = -26;
      const ambienceHum2 = new Tone.Oscillator(100, 'sine').connect(ambienceGain);
      ambienceHum2.volume.value = -34;
      const ambienceLfoGain = new Tone.Gain(0).connect(master);
      const ambienceLfo = new Tone.LFO(0.07, 0.75, 1).connect(ambienceLfoGain.gain);
      ambienceGain.disconnect();
      ambienceGain.connect(ambienceLfoGain);
      // Station actions live in the background: muffled through a
      // lowpass and quiet, as if heard across the factory floor.
      const actionFilter = new Tone.Filter(950, 'lowpass').connect(ambienceLfoGain);
      const actionGain = new Tone.Gain(0.5).connect(actionFilter);
      const actionMembrane = new Tone.MembraneSynth({
        pitchDecay: 0.02,
        octaves: 2.6,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.002, decay: 0.3, sustain: 0, release: 0.5 },
      });
      actionMembrane.volume.value = -14;
      actionMembrane.connect(actionGain);

      ambienceNoise.start();
      ambienceHum.start();
      ambienceHum2.start();
      ambienceLfo.start();

      const alarmFilter = new Tone.Filter(1100, 'lowpass').connect(reverb);
      const alarmSynth = new Tone.Synth({
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.03, decay: 0.22, sustain: 0.25, release: 0.3 },
      });
      alarmSynth.volume.value = -24;
      alarmSynth.connect(alarmFilter);

      // Brotato-style countdown beep: clean short electronic blip,
      // dry and upfront (no reverb wash).
      const beepSynth = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.002, decay: 0.09, sustain: 0, release: 0.05 },
      });
      beepSynth.volume.value = -10;
      beepSynth.connect(master);

      this.rig = { pluck, pad, membrane, metal, noise, noiseFilter, steam, steamFilter, ambienceGain, ambienceFilter, actionGain, actionMembrane, alarmSynth, beepSynth, master };
      return this.rig;
    } catch {
      return null;
    } finally {
      this.loading = false;
    }
  }

  /** Fire-and-forget: load the rig on first use, play when ready. */
  private play(fn: (rig: Rig, now: number) => void): void {
    if (this.muted) return;
    const run = (rig: Rig) => {
      try {
        if (this.tone) fn(rig, this.tone.now());
      } catch {
        // Audio must never crash the game; drop the effect.
      }
    };
    if (this.rig && this.tone) {
      if (this.tone.getContext().state !== 'running') void this.tone.start().catch(() => undefined);
      run(this.rig);
      return;
    }
    void this.ensureRig().then((rig) => {
      if (rig && !this.muted) run(rig);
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
      // storage unavailable
    }
    if (this.tone) this.tone.getDestination().mute = muted;
    if (muted) this.stopAlarm();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    if (!this.muted) {
      // Soft confirmation pluck so the player hears sound is back.
      this.play((rig, now) => rig.pluck.triggerAttackRelease('E5', '8n', now, 0.5));
    }
    return this.muted;
  }

  playDelivery(): void {
    // A finished can drops into the crate: soft tin clink + crate thump,
    // pitch stepping up a ladder as deliveries chain.
    const ladder = ['E6', 'G6', 'A6', 'C7', 'A6', 'G6'];
    const note = ladder[this.deliveryStep % ladder.length];
    this.deliveryStep += 1;
    this.play((rig, now) => {
      rig.membrane.triggerAttackRelease('C3', '8n', now, 0.4);
      rig.metal.triggerAttackRelease(note, '16n', now + 0.01, 0.4);
      rig.pluck.triggerAttackRelease('E5', '16n', now + 0.01, 0.25);
    });
  }

  private ambienceClankTimer: ReturnType<typeof setTimeout> | null = null;

  setFactoryAmbience(on: boolean): void {
    if (!on) {
      if (this.ambienceClankTimer) {
        clearTimeout(this.ambienceClankTimer);
        this.ambienceClankTimer = null;
      }
      if (this.rig && this.tone) {
        try {
          this.rig.ambienceGain.gain.rampTo(0, 0.6, this.tone.now());
        } catch {
          // ignore
        }
      }
      return;
    }
    this.play((rig, now) => {
      rig.ambienceGain.gain.rampTo(0.14, 1.2, now);
    });
    // Occasional distant factory clanks, far away and quiet.
    if (!this.ambienceClankTimer) {
      const schedule = () => {
        this.ambienceClankTimer = setTimeout(() => {
          this.play((rig, now) => {
            const notes = ['C6', 'E6', 'G5', 'A5'];
            rig.metal.triggerAttackRelease(
              notes[Math.floor(Math.random() * notes.length)],
              '8n',
              now,
              0.1,
            );
          });
          schedule();
        }, 4000 + Math.random() * 6000);
      };
      schedule();
    }
  }

  playStationProduce(stationIndex: number): void {
    // Background factory actions synced to each station finishing a job,
    // muffled and distant — part of the ambience, not foreground SFX.
    if (!this.rig || !this.tone || this.muted) return;
    const rig = this.rig;
    const now = this.tone.now();
    try {
      if (stationIndex === 0) {
        // گلخانه: soft distant thud as tomatoes land in the crate.
        rig.actionMembrane.triggerAttackRelease('E3', '16n', now, 0.55);
      } else if (stationIndex === 1) {
        // هم‌زن: bubbling paste — rising gurgle + two bubble pops.
        rig.noiseFilter.frequency.setValueAtTime(420, now);
        rig.noiseFilter.frequency.exponentialRampToValueAtTime(980, now + 0.18);
        rig.noise.triggerAttackRelease('8n', now, 0.42);
        rig.actionMembrane.triggerAttackRelease('G3', '16n', now + 0.04, 0.5);
        rig.pluck.triggerAttackRelease('C5', '32n', now + 0.1, 0.28);
        rig.pluck.triggerAttackRelease('E5', '32n', now + 0.17, 0.24);
      } else if (stationIndex === 2) {
        // بسته‌بندی: distant can-sealer clank.
        rig.metal.triggerAttackRelease('G5', '16n', now, 0.16);
      }
    } catch {
      // audio must never crash the game
    }
  }

  setFactoryActivity(busyCount: number): void {
    if (!this.rig || !this.tone || this.muted) return;
    try {
      const now = this.tone.now();
      this.rig.ambienceFilter.frequency.rampTo(300 + busyCount * 70, 0.8, now);
      this.rig.ambienceGain.gain.rampTo(0.1 + busyCount * 0.022, 0.8, now);
    } catch {
      // ignore
    }
  }

  playRejected(): void {
    // Machine refuses: low hydraulic thud + muted warning buzz.
    this.play((rig, now) => {
      rig.membrane.triggerAttackRelease('A1', '8n', now, 0.6);
      rig.pad.triggerAttackRelease(['A2', 'Eb3'], '8n', now, 0.4);
      rig.noiseFilter.frequency.setValueAtTime(420, now);
      rig.noise.triggerAttackRelease('16n', now, 0.4);
    });
  }

  playQuotaMet(): void {
    this.playFanfare();
  }

  playFanfare(): void {
    // Quota met: steam release + factory bell + rising plucks + warm chord.
    this.play((rig, now) => {
      rig.membrane.triggerAttackRelease('C2', '4n', now, 0.6);
      rig.steamFilter.frequency.setValueAtTime(1400, now);
      rig.steamFilter.frequency.exponentialRampToValueAtTime(3200, now + 0.18);
      rig.steam.triggerAttackRelease('4n', now, 0.45);
      ['C5', 'E5', 'G5', 'C6'].forEach((n, i) =>
        rig.pluck.triggerAttackRelease(n, '8n', now + 0.05 + i * 0.09, 0.5),
      );
      rig.pad.triggerAttackRelease(['C4', 'E4', 'G4'], '2n', now, 0.45);
      rig.metal.triggerAttackRelease('C6', '4n', now + 0.1, 0.4);
      rig.metal.triggerAttackRelease('G6', '4n', now + 0.34, 0.35);
    });
  }

  playRunFailed(): void {
    // Line powers down: descending plucks, steam sigh, final thud.
    this.play((rig, now) => {
      ['E5', 'C5', 'A4', 'E4'].forEach((n, i) =>
        rig.pluck.triggerAttackRelease(n, '4n', now + i * 0.24, 0.4),
      );
      rig.steamFilter.frequency.setValueAtTime(2000, now + 0.15);
      rig.steamFilter.frequency.exponentialRampToValueAtTime(500, now + 1.0);
      rig.steam.triggerAttackRelease('2n', now + 0.15, 0.4);
      rig.pad.triggerAttackRelease(['A2', 'C3', 'E3'], '1n', now + 0.4, 0.4);
      rig.membrane.triggerAttackRelease('A1', '2n', now + 1.0, 0.5);
    });
  }

  playShopOpened(): void {
    // Conveyor rolls in: low belt rumble + register chime.
    this.play((rig, now) => {
      rig.noiseFilter.frequency.setValueAtTime(240, now);
      rig.noiseFilter.frequency.exponentialRampToValueAtTime(520, now + 0.3);
      rig.noise.triggerAttackRelease('4n', now, 0.5);
      rig.metal.triggerAttackRelease('E7', '16n', now + 0.22, 0.35);
      rig.pluck.triggerAttackRelease('B5', '8n', now + 0.22, 0.4);
    });
  }

  playClockTick(isFinal: boolean, volume: number): void {
    // Brotato countdown: short clean electronic beep each of the last
    // 5 seconds, higher and longer on the final second. Dominant.
    const v = Math.max(0.3, Math.min(1, volume));
    this.play((rig, now) => {
      rig.beepSynth.triggerAttackRelease(isFinal ? 'E6' : 'B5', isFinal ? '8n' : '16n', now, v);
      rig.pluck.triggerAttackRelease(isFinal ? 'E7' : 'B6', '32n', now, v * 0.22);
    });
  }

  playRepairTap(pct: number): void {
    // Wrench ratchet: metallic clicks tightening as repair progresses.
    const ladder = ['C6', 'D6', 'E6', 'G6', 'A6', 'C7', 'D7', 'E7'];
    const idx = Math.min(ladder.length - 1, Math.floor((pct / 100) * ladder.length));
    this.play((rig, now) => {
      rig.metal.triggerAttackRelease(ladder[idx], '32n', now, 0.42);
      rig.noiseFilter.frequency.setValueAtTime(1100 + pct * 11, now);
      rig.noise.triggerAttackRelease('32n', now, 0.35);
      rig.membrane.triggerAttackRelease('E3', '32n', now, 0.3);
    });
  }

  playRepairDone(): void {
    // Machine restarts: latch clank + rising plucks + bell ding.
    this.play((rig, now) => {
      rig.metal.triggerAttackRelease('A6', '16n', now, 0.4);
      ['C5', 'E5', 'G5'].forEach((n, i) =>
        rig.pluck.triggerAttackRelease(n, '8n', now + 0.04 + i * 0.06, 0.45),
      );
      rig.metal.triggerAttackRelease('E7', '8n', now + 0.3, 0.35);
    });
  }

  playCoinClink(): void {
    // Cash register: coin drop + drawer bell (no kick/thump).
    this.play((rig, now) => {
      rig.metal.triggerAttackRelease('B6', '32n', now, 0.4);
      rig.metal.triggerAttackRelease('E7', '16n', now + 0.05, 0.38);
    });
  }

  startAlarm(): void {
    if (this.muted || this.alarmTimer) return;
    const beep = () => {
      this.play((rig, now) => {
        // Factory bell, two alternating strikes.
        rig.metal.triggerAttackRelease(this.alarmHigh ? 'A5' : 'E5', '4n', now, 0.45);
        rig.alarmSynth.triggerAttackRelease(this.alarmHigh ? 'A4' : 'E4', '8n', now, 0.32);
      });
      this.alarmHigh = !this.alarmHigh;
    };
    beep();
    this.alarmTimer = setInterval(beep, 620);
  }

  stopAlarm(): void {
    if (this.alarmTimer) {
      clearInterval(this.alarmTimer);
      this.alarmTimer = null;
    }
  }

  dispose(): void {
    this.stopAlarm();
    if (this.ambienceClankTimer) clearTimeout(this.ambienceClankTimer);
    if (this.rig) {
      Object.values(this.rig).forEach((node) => {
        try {
          node.dispose();
        } catch {
          // already disposed
        }
      });
      this.rig = null;
    }
  }
}
