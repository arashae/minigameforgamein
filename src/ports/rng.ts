import type { RngPort } from '../core/types';

/**
 * Deterministic 32-bit Mulberry32 PRNG suitable for replays, tests, and shop rolls.
 */
export function createMulberry32(seed: number): RngPort {
  let state = seed >>> 0;
  return {
    next(): number {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

export function createSessionSeed(): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0];
  }
  return (Date.now() ^ 0x9e3779b9) >>> 0;
}

export function createSessionRng(seed: number = createSessionSeed()): RngPort {
  return createMulberry32(seed);
}
