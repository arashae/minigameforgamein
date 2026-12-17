// Short, event-driven factory sounds. All voices stop on the audio clock.
(() => {
  'use strict';
  const key = 'robi:muted:v1';
  let ctx,
    master,
    air,
    muted = false;
  try {
    muted = localStorage.getItem(key) === '1';
  } catch {}

  function setVolume() {
    if (!master) return;
    const target = muted || document.hidden ? 0 : 0.38;
    master.gain.setTargetAtTime(target, ctx.currentTime, 0.006);
  }

  function unlock() {
    if (muted) return;
    try {
      if (!ctx || ctx.state === 'closed') {
        const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
        if (!Audio) return;
        ctx = new Audio();
        master = ctx.createGain();
        master.gain.value = 0.38;
        master.connect(ctx.destination);
        air = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.1), ctx.sampleRate);
        const data = air.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        document.addEventListener('visibilitychange', setVolume);
      }
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
    } catch {
      /* Some browsers block audio until a subsequent gesture. */
    }
  }

  function toggle() {
    muted = !muted;
    try {
      localStorage.setItem(key, muted ? '1' : '0');
    } catch {}
    unlock();
    setVolume();
    if (!muted) play('tap');
    return muted;
  }

  function envelope(node, t, length, level, attack = 0.004) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    gain.gain.linearRampToValueAtTime(0, t + length + 0.004);
    node.connect(gain);
    gain.connect(master);
  }

  function tone(t, hz, length, level, endHz = hz, shape = 'sine') {
    const note = ctx.createOscillator();
    note.type = shape;
    note.frequency.setValueAtTime(hz, t);
    if (hz !== endHz) note.frequency.exponentialRampToValueAtTime(endHz, t + length * 0.72);
    envelope(note, t, length, level);
    note.start(t);
    note.stop(t + length + 0.005);
  }

  function puff(t, hz, length, level) {
    const burst = ctx.createBufferSource();
    burst.buffer = air;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = hz;
    filter.Q.value = 0.85;
    burst.connect(filter);
    envelope(filter, t, length, level, 0.008);
    burst.start(t);
    burst.stop(t + length + 0.005);
  }

  // Ringing tin lids. The second, lightly detuned partial gives them a bright edge.
  function chime(t, hz, level, length = 0.22) {
    tone(t, hz, length, level);
    tone(t, hz * 2.008, length * 0.45, level * 0.22);
  }
  function run(t, notes, beat) {
    notes.forEach((hz, i) => chime(t + i * beat, hz, 0.24, i === notes.length - 1 ? 0.47 : 0.21));
  }

  const cues = {
    tap(t) {
      tone(t, 590, 0.058, 0.18, 490, 'triangle');
    },
    start(t) {
      run(t, [440, 554, 880], 0.077);
    },
    boost(t) {
      tone(t, 510, 0.083, 0.16, 850, 'triangle');
      chime(t + 0.048, 1109, 0.14, 0.14);
    },
    off(t) {
      tone(t, 390, 0.1, 0.21, 265, 'triangle');
    },
    reject(t) {
      tone(t, 180, 0.12, 0.22, 154, 'triangle');
      tone(t + 0.068, 162, 0.09, 0.16, 135, 'triangle');
    },
    // A tomato drops, the paste bubbles and the lid snaps into place.
    harvest(t) {
      tone(t, 342, 0.084, 0.108, 118);
    },
    cook(t) {
      tone(t, 260, 0.069, 0.066, 552);
      tone(t + 0.04, 313, 0.059, 0.059, 660);
    },
    seal(t) {
      puff(t, 1500, 0.063, 0.113);
      tone(t + 0.024, 243, 0.09, 0.112, 97, 'triangle');
      tone(t + 0.041, 1319, 0.07, 0.048);
    },
    deliver(t) {
      chime(t, 660, 0.15, 0.13);
      chime(t + 0.069, 880, 0.18, 0.21);
    },
    bonus(t) {
      chime(t, 880, 0.15, 0.15);
      chime(t + 0.051, 1320, 0.135, 0.22);
    },
    quota(t) {
      run(t, [554, 660, 880, 1109], 0.074);
    },
    pass(t) {
      run(t, [440, 660, 880], 0.101);
    },
    win(t) {
      run(t, [440, 554, 659, 880, 1109, 1319], 0.083);
      chime(t + 0.415, 880, 0.13, 0.5);
    },
    lose(t) {
      [494, 415, 330, 220].forEach((hz, i) =>
        tone(t + i * 0.115, hz, 0.34, 0.24, hz * 0.94, 'triangle'),
      );
    },
    buy(t) {
      puff(t, 2200, 0.046, 0.12);
      chime(t, 880, 0.15, 0.16);
      chime(t + 0.06, 1109, 0.17);
    },
    tick(t) {
      tone(t, 715, 0.046, 0.13, 620, 'triangle');
    },
    shop(t) {
      chime(t, 988, 0.16);
    },
    record(t) {
      run(t, [880, 1109, 1319, 1109, 1760], 0.078);
    },
  };

  const spacing = {
    tap: 0.06,
    start: 0.29,
    boost: 0.09,
    off: 0.09,
    reject: 0.23,
    harvest: 0.51,
    cook: 0.63,
    seal: 0.52,
    deliver: 0.39,
    bonus: 0.46,
    quota: 0.55,
    pass: 0.53,
    win: 0.9,
    lose: 0.9,
    buy: 0.18,
    tick: 0.6,
    shop: 0.4,
    record: 0.85,
  };
  const last = Object.create(null);
  let quietUntil = 0,
    machineUntil = 0;
  function play(cue) {
    if (muted || !ctx || !master || document.hidden || !Object.prototype.hasOwnProperty.call(cues, cue))
      return;
    try {
      const t = ctx.currentTime;
      if (t - last[cue] < spacing[cue]) return;
      if (cue === 'harvest' || cue === 'cook' || cue === 'seal') {
        if (t < machineUntil || t < quietUntil) return;
        machineUntil = t + 0.105;
      } else if (cue === 'deliver' || cue === 'bonus' || cue === 'shop' || cue === 'tick') {
        if (t < quietUntil) return;
        machineUntil = t + 0.145;
      } else if (['quota', 'pass', 'win', 'lose', 'record'].includes(cue)) {
        // Leave room for a final result after the last transaction.
        if (cue === 'record' && t < quietUntil) return;
        quietUntil = t + spacing[cue];
      }
      last[cue] = t;
      cues[cue](t);
    } catch {
      /* Sound is optional. A blocked or closed device never stops play. */
    }
  }

  globalThis.RobiSound = Object.freeze({
    unlock,
    toggle,
    play,
    get muted() {
      return muted;
    },
  });
})();
