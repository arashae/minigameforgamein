import { DEFAULT_CONFIG, type GameConfig } from '../config/gameConfig';
import { cycleTime, extraSecondPrice, overclockSlots, roundTo5 } from './economy';
import type { DemandModelSnapshot } from './types';

/**
 * Continuous optimal throughput lambda*(levels, wave) via 48-iteration bisection (§11.1).
 */
export function modelRate(
  levels: readonly [number, number, number, number],
  wave: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  const c = [
    cycleTime(0, levels[0], config),
    cycleTime(1, levels[1], config),
    cycleTime(2, levels[2], config),
    cycleTime(3, levels[3], config),
  ];
  const k = overclockSlots(wave);
  let lo = 0;
  let hi = config.ocMultiplier / Math.max(c[0], c[1], c[2], c[3]);

  for (let iter = 0; iter < 48; iter++) {
    const mid = (lo + hi) / 2;
    let budget = 0;
    for (let i = 0; i < 4; i++) {
      const req = mid * c[i] - 1;
      if (req > 0) budget += req;
    }
    if (budget <= k) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}

export function modelCansContinuous(
  levels: readonly [number, number, number, number],
  bonusTime: number,
  wave: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  return modelRate(levels, wave, config) * (config.baseWaveTime + bonusTime);
}

/**
 * Discrete modelled maximum per wave (§11.2):
 * Runs fixed-step simulation where each tick the k busy stations with the most
 * remaining work (cycle - progress) receive overclock.
 */
export function simulateModelWave(
  levels: readonly [number, number, number, number],
  bonusTime: number,
  wave: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  const cyc = [
    cycleTime(0, levels[0], config),
    cycleTime(1, levels[1], config),
    cycleTime(2, levels[2], config),
    cycleTime(3, levels[3], config),
  ];
  const k = overclockSlots(wave);
  const buffers = [0, 0, 0];
  const busy = [false, false, false, false];
  const prog = [0, 0, 0, 0];
  const step = config.fixedStep;
  const ocMult = config.ocMultiplier;
  const cap = config.bufferCap;

  let left = config.baseWaveTime + bonusTime;
  let delivered = 0;

  while (left > 1e-9) {
    // Pass 1: start any idle station that has input and output room (downstream-first)
    for (let i = 3; i >= 0; i--) {
      const isLast = i === 3;
      if (!busy[i] && (i === 0 || buffers[i - 1] > 0) && (isLast || buffers[i] < cap)) {
        if (i > 0) buffers[i - 1] -= 1;
        busy[i] = true;
        prog[i] = 0;
      }
    }

    // Policy: select up to k busy stations with the most remaining work
    const busyIndices: number[] = [];
    for (let i = 0; i < 4; i++) {
      if (busy[i]) busyIndices.push(i);
    }
    busyIndices.sort((a, b) => cyc[b] - prog[b] - (cyc[a] - prog[a]));
    const ocMask = [false, false, false, false];
    const limit = Math.min(k, busyIndices.length);
    for (let j = 0; j < limit; j++) {
      ocMask[busyIndices[j]] = true;
    }

    // Pass 2: advance busy stations (downstream-first)
    for (let i = 3; i >= 0; i--) {
      if (!busy[i]) continue;
      prog[i] += step * (ocMask[i] ? ocMult : 1);
      if (prog[i] + 1e-9 >= cyc[i]) {
        busy[i] = false;
        if (i < 3) {
          buffers[i] += 1;
        } else {
          delivered += 1;
        }
      }
    }

    left = Math.max(0, left - step);
  }

  return delivered;
}

export function expectedModelLevelPrice(
  level: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  const totalWeight = config.rarities.reduce((sum, r) => sum + r.weight, 0);
  const expected = config.rarities.reduce((sum, r) => {
    return (
      sum +
      (r.weight / totalWeight) *
        config.baseCost *
        Math.pow(config.costGrowth, level - 1) *
        (r.priceMultiplier / r.levels)
    );
  }, 0);
  return roundTo5(expected);
}

export function demandFraction(wave: number, config: GameConfig = DEFAULT_CONFIG): number {
  const { skillMean, skillSd, waveMean, waveSd } = config.demand;
  return Math.min(1, skillMean + (skillSd * (wave - waveMean)) / waveSd);
}

export function demandFor(
  wave: number,
  maxCans: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  const f = demandFraction(wave, config);
  return Math.max(1, Math.min(maxCans, Math.round(f * maxCans)));
}

/**
 * Lazily-extended, config-bound deterministic demand model (§11.3–11.4).
 * Independent of player run state.
 */
export class DemandModel {
  private readonly config: GameConfig;
  private computedUpToWave = 0;
  private readonly maxCansCache: number[] = [0];
  private readonly quotaCache: number[] = [0];
  private modelLevels: [number, number, number, number] = [1, 1, 1, 1];
  private modelBonusTime = 0;
  private modelMoney: number;

  constructor(config: GameConfig = DEFAULT_CONFIG) {
    this.config = config;
    this.modelMoney = config.startMoney;
  }

  private runModelShop(nextWave: number): void {
    const cfg = this.config;
    let levelPurchases = 0;

    while (true) {
      const currentCans = modelCansContinuous(
        this.modelLevels,
        this.modelBonusTime,
        nextWave,
        cfg,
      );

      let bestKind: 'level' | 'time' | null = null;
      let bestStation = 0;
      let bestPrice = 0;
      let bestRatio = 0;

      if (levelPurchases < cfg.maxOffersPerShop) {
        for (let i = 0; i < 4; i++) {
          if (this.modelLevels[i] >= cfg.maxLevel) continue;
          const price = expectedModelLevelPrice(this.modelLevels[i], cfg);
          if (price > this.modelMoney) continue;
          const trial: [number, number, number, number] = [
            this.modelLevels[0],
            this.modelLevels[1],
            this.modelLevels[2],
            this.modelLevels[3],
          ];
          trial[i] += 1;
          const gain = modelCansContinuous(trial, this.modelBonusTime, nextWave, cfg) - currentCans;
          const ratio = gain / price;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestKind = 'level';
            bestStation = i;
            bestPrice = price;
          }
        }
      }

      if (this.modelBonusTime < cfg.timeMax) {
        const price = extraSecondPrice(this.modelBonusTime, 0, cfg);
        if (price <= this.modelMoney) {
          const gain =
            modelCansContinuous(this.modelLevels, this.modelBonusTime + 1, nextWave, cfg) -
            currentCans;
          const ratio = gain / price;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestKind = 'time';
            bestStation = 0;
            bestPrice = price;
          }
        }
      }

      if (!bestKind) return;

      this.modelMoney -= bestPrice;
      if (bestKind === 'level') {
        this.modelLevels[bestStation] += 1;
        levelPurchases += 1;
      } else {
        this.modelBonusTime += 1;
      }
    }
  }

  extendUpTo(targetWave: number): void {
    const cfg = this.config;
    while (this.computedUpToWave < targetWave) {
      const w = this.computedUpToWave + 1;
      const pmax = simulateModelWave(this.modelLevels, this.modelBonusTime, w, cfg);
      const q = demandFor(w, pmax, cfg);
      this.maxCansCache[w] = pmax;
      this.quotaCache[w] = q;
      this.computedUpToWave = w;

      const earned =
        cfg.reward * Math.min(pmax, q) + cfg.extraReward * Math.max(0, pmax - q);
      this.modelMoney += earned;
      this.runModelShop(w + 1);
    }
  }

  getMaxCans(wave: number): number {
    this.extendUpTo(wave);
    return this.maxCansCache[wave];
  }

  getQuota(wave: number): number {
    this.extendUpTo(wave);
    return this.quotaCache[wave];
  }

  getSnapshot(): DemandModelSnapshot {
    return {
      computedUpToWave: this.computedUpToWave,
      maxCans: [...this.maxCansCache],
      quota: [...this.quotaCache],
      modelLevels: [
        this.modelLevels[0],
        this.modelLevels[1],
        this.modelLevels[2],
        this.modelLevels[3],
      ],
      modelBonusTime: this.modelBonusTime,
      modelMoney: this.modelMoney,
    };
  }
}

export function createDemandModel(config: GameConfig = DEFAULT_CONFIG): DemandModel {
  return new DemandModel(config);
}
