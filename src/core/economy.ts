import { DEFAULT_CONFIG, type GameConfig, type RarityConfig } from '../config/gameConfig';
import type { LevelShopOffer, RngPort, RunState, ShopOffer, ShopState, StationIndex } from './types';

// Composite score awards 1000 points per wave cleared; referral bonuses are
// denominated in waves: the referrer earns 2 waves per friend who submits a
// score, the referred player earns 1 wave. Both are added to score
// submissions only, never to in-game money or a run in progress.
export const WAVE_SCORE_POINTS = 1000;
export const REFERRER_BONUS_POINTS = 2 * WAVE_SCORE_POINTS;
export const REFERRED_BONUS_POINTS = WAVE_SCORE_POINTS;

export const OUTPUT_TOKEN_BASE_COST = 25;
export const OUTPUT_TOKEN_GROWTH = 1.35;
export const OUTPUT_CHANCE = 0.25;
export const OUTPUT_PITY = 3;
export const COMMON_PITY = 3;

export function tokenPrice(tokensBought: number): number {
  return roundTo5(OUTPUT_TOKEN_BASE_COST * Math.pow(OUTPUT_TOKEN_GROWTH, Math.max(0, tokensBought)));
}

export function roundHalfUp(x: number): number {
  return Math.round(x);
}

export function roundTo5(x: number): number {
  return Math.round(x / 5) * 5;
}

export function cycleTime(
  stationIndex: StationIndex | number,
  level: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  const base = config.stations[stationIndex].baseCycle;
  return base * Math.pow(config.speedFactor, level - 1);
}

export function overclockSlots(wave: number): number {
  return Math.min(4, 1 + Math.floor(wave / 10));
}

export function calculateOfferPrice(
  currentLevel: number,
  rarity: RarityConfig,
  levelsGained: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  const raw =
    config.baseCost *
    Math.pow(config.costGrowth, currentLevel - 1) *
    rarity.priceMultiplier *
    (levelsGained / rarity.levels);
  return roundTo5(raw);
}

export function extraSecondPrice(
  ownedBonusTime: number,
  offset: number = 0,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  return roundHalfUp(config.timeCost * Math.pow(config.timeStep, ownedBonusTime + offset));
}

export function cumulativeExtraSecondsPrice(
  ownedBonusTime: number,
  count: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  let total = 0;
  for (let k = 0; k < count; k++) {
    total += extraSecondPrice(ownedBonusTime, k, config);
  }
  return total;
}

export function rollRarity(
  rng: RngPort,
  config: GameConfig = DEFAULT_CONFIG,
): RarityConfig {
  const totalWeight = config.rarities.reduce((sum, r) => sum + r.weight, 0);
  const roll = rng.next() * totalWeight;
  let cumulative = 0;
  for (const tier of config.rarities) {
    cumulative += tier.weight;
    if (roll < cumulative) {
      return tier;
    }
  }
  return config.rarities[config.rarities.length - 1];
}

export function generateShopOffers(
  levels: readonly [number, number, number, number],
  rng: RngPort,
  config: GameConfig = DEFAULT_CONFIG,
): ShopOffer[] {
  const eligible: StationIndex[] = [];
  for (let i = 0; i < 4; i++) {
    if (levels[i] < config.maxLevel) {
      eligible.push(i as StationIndex);
    }
  }

  // Fisher-Yates uniform shuffle with injected RNG
  for (let i = eligible.length - 1; i > 0; i--) {
    const swap = Math.floor(rng.next() * (i + 1));
    const tmp = eligible[i];
    eligible[i] = eligible[swap];
    eligible[swap] = tmp;
  }

  return eligible.slice(0, config.maxOffersPerShop).map((stationIndex) => {
    const rarity = rollRarity(rng, config);
    const level = levels[stationIndex];
    const levelsGained = Math.min(rarity.levels, config.maxLevel - level);
    const price = calculateOfferPrice(level, rarity, levelsGained, config);
    return { stationIndex, rarity, levelsGained, price };
  });
}

export function createShopState(
  levels: readonly [number, number, number, number],
  rng: RngPort,
  config: GameConfig = DEFAULT_CONFIG,
): ShopState {
  return {
    offers: generateShopOffers(levels, rng, config),
    selected: new Set<number>(),
    seconds: 0,
  };
}

export function computeShopTotal(
  shop: ShopState,
  ownedBonusTime: number,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  let total = 0;
  for (const idx of shop.selected) {
    const offer = shop.offers[idx];
    if (offer) total += offer.price;
  }
  total += cumulativeExtraSecondsPrice(ownedBonusTime, shop.seconds, config);
  return total;
}

export function toggleShopOfferSelection(
  shop: ShopState,
  offerIndex: number,
  availableMoney: number,
  ownedBonusTime: number,
  config: GameConfig = DEFAULT_CONFIG,
): { shop: ShopState; changed: boolean; rejected: boolean } {
  const offer = shop.offers[offerIndex];
  if (!offer) return { shop, changed: false, rejected: true };

  const nextSelected = new Set(shop.selected);
  if (nextSelected.has(offerIndex)) {
    nextSelected.delete(offerIndex);
    return {
      shop: { ...shop, selected: nextSelected },
      changed: true,
      rejected: false,
    };
  }

  const remaining = availableMoney - computeShopTotal(shop, ownedBonusTime, config);
  if (offer.price > remaining) {
    return { shop, changed: false, rejected: true };
  }

  nextSelected.add(offerIndex);
  return {
    shop: { ...shop, selected: nextSelected },
    changed: true,
    rejected: false,
  };
}

export function adjustShopSeconds(
  shop: ShopState,
  delta: -1 | 1,
  availableMoney: number,
  ownedBonusTime: number,
  config: GameConfig = DEFAULT_CONFIG,
): { shop: ShopState; changed: boolean } {
  if (delta === -1) {
    if (shop.seconds <= 0) return { shop, changed: false };
    return {
      shop: { ...shop, seconds: shop.seconds - 1 },
      changed: true,
    };
  }

  if (ownedBonusTime + shop.seconds >= config.timeMax) {
    return { shop, changed: false };
  }

  const remaining = availableMoney - computeShopTotal(shop, ownedBonusTime, config);
  const nextPrice = extraSecondPrice(ownedBonusTime, shop.seconds, config);
  if (nextPrice > remaining) {
    return { shop, changed: false };
  }

  return {
    shop: { ...shop, seconds: shop.seconds + 1 },
    changed: true,
  };
}

export function isValidOfferForRun(offer: ShopOffer | null | undefined, run: RunState, config: GameConfig): offer is ShopOffer {
  if (!offer) return false;
  if (offer.type === 'output') return true;
  return run.levels[offer.stationIndex] < config.maxLevel;
}

function rollSingleLevelOffer(
  run: RunState,
  exclude: Set<StationIndex>,
  rng: RngPort,
  config: GameConfig,
  forceCommon: boolean,
): LevelShopOffer | null {
  const eligible: StationIndex[] = [];
  for (let i = 0; i < 4; i++) {
    const idx = i as StationIndex;
    if (run.levels[idx] < config.maxLevel && !exclude.has(idx)) {
      eligible.push(idx);
    }
  }
  if (eligible.length === 0) return null;
  const stationIndex = eligible[Math.floor(rng.next() * eligible.length)];
  const rarity = forceCommon ? config.rarities[0] : rollRarity(rng, config);
  const currentLevel = run.levels[stationIndex];
  const levelsGained = Math.min(rarity.levels, config.maxLevel - currentLevel);
  const price = calculateOfferPrice(currentLevel, rarity, levelsGained, config);
  return { type: 'level', stationIndex, rarity, levelsGained, price };
}

export function prepareRunShopOffers(
  run: RunState,
  rng: RngPort,
  config: GameConfig = DEFAULT_CONFIG,
): ShopState {
  const kept: [ShopOffer | null, ShopOffer | null, ShopOffer | null] = [
    run.offerLocks[0] && isValidOfferForRun(run.offerSlots[0], run, config) ? run.offerSlots[0] : null,
    run.offerLocks[1] && isValidOfferForRun(run.offerSlots[1], run, config) ? run.offerSlots[1] : null,
    run.offerLocks[2] && isValidOfferForRun(run.offerSlots[2], run, config) ? run.offerSlots[2] : null,
  ];
  const usedStations = new Set<StationIndex>();
  for (const o of kept) {
    if (o && o.type !== 'output') usedStations.add(o.stationIndex);
  }
  const emptyIndices = [0, 1, 2].filter((i) => kept[i] === null);
  const hasOutputKept = kept.some((o) => o?.type === 'output');
  const miss = run.outputMiss ?? 0;
  const wantOutput = !hasOutputKept && emptyIndices.length > 0 && (miss >= OUTPUT_PITY || rng.next() < OUTPUT_CHANCE);
  const outputSlot = wantOutput ? emptyIndices[Math.floor(rng.next() * emptyIndices.length)] : -1;

  const nextSlots: [ShopOffer | null, ShopOffer | null, ShopOffer | null] = [...kept];
  let forceCommon = (run.commonMiss ?? 0) >= COMMON_PITY;

  for (const idx of emptyIndices) {
    if (idx === outputSlot) {
      nextSlots[idx] = { type: 'output', price: tokenPrice(run.tokensBought) };
    } else {
      const offer = rollSingleLevelOffer(run, usedStations, rng, config, forceCommon);
      nextSlots[idx] = offer;
      if (offer) {
        usedStations.add(offer.stationIndex);
        if (offer.rarity.id === 'common') forceCommon = false;
      }
    }
  }

  run.offerSlots = nextSlots;
  run.outputMiss = nextSlots.some((o) => o?.type === 'output') ? 0 : miss + 1;
  run.commonMiss = nextSlots.some((o) => o && o.type !== 'output' && o.rarity.id === 'common')
    ? 0
    : (run.commonMiss ?? 0) + 1;

  const offers = nextSlots.filter((o): o is ShopOffer => o !== null);
  return {
    offers,
    selected: new Set<number>(),
    seconds: 0,
  };
}

export function confirmShopPurchase(
  run: RunState,
  shop: ShopState,
  config: GameConfig = DEFAULT_CONFIG,
): RunState | null {
  const total = computeShopTotal(shop, run.bonusTime, config);
  if (total <= 0 || total > run.money) {
    return null;
  }
  if (run.bonusTime + shop.seconds > config.timeMax) {
    return null;
  }

  const nextLevels: [number, number, number, number] = [
    run.levels[0],
    run.levels[1],
    run.levels[2],
    run.levels[3],
  ];
  const nextSlots: [ShopOffer | null, ShopOffer | null, ShopOffer | null] = [...run.offerSlots];
  const nextLocks: [boolean, boolean, boolean] = [...run.offerLocks];
  let outBought = 0;

  for (const idx of shop.selected) {
    const offer = shop.offers[idx];
    if (!offer) return null;
    if (offer.type === 'output') {
      outBought += 1;
    } else {
      nextLevels[offer.stationIndex] = Math.min(
        config.maxLevel,
        nextLevels[offer.stationIndex] + offer.levelsGained,
      );
    }
    const slotIdx = nextSlots.indexOf(offer);
    if (slotIdx >= 0) {
      nextSlots[slotIdx] = null;
      nextLocks[slotIdx] = false;
    }
  }

  return {
    ...run,
    money: run.money - total,
    levels: nextLevels,
    bonusTime: run.bonusTime + shop.seconds,
    totalInvested: run.totalInvested + total,
    outputTokens: run.outputTokens + outBought,
    tokensBought: run.tokensBought + outBought,
    offerSlots: nextSlots,
    offerLocks: nextLocks,
    wave: run.wave + 1,
    overclocks: new Set<StationIndex>(),
  };
}

export function applyOutputUpgrade(run: RunState, stationIndex: StationIndex): RunState {
  if (run.outputTokens < 3) return run;
  const nextBonus: [number, number, number, number] = [...run.outputBonus];
  nextBonus[stationIndex] += 1;
  return {
    ...run,
    outputTokens: run.outputTokens - 3,
    outputBonus: nextBonus,
  };
}

export function skipShop(run: RunState): RunState {
  return {
    ...run,
    wave: run.wave + 1,
    overclocks: new Set<StationIndex>(),
  };
}

// ---------- Adaptive Production-Following Quota (v0.5.1) ----------
const QUOTA_RULES = {
  initialCapacityShare: 0.62,
  capacityCeiling: 0.97,
  firstIncrementMean: 1.25,
  wave30IncrementMean: 4.10,
  firstIncrementSd: 0.40,
  wave30IncrementSd: 1.15,
  normalRampEndWave: 30,
};
const MODEL_SEED = 0x51f15e;

function hash32(value: number): number {
  let x = value >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

function uniform01(seed: number, wave: number, lane: number): number {
  const mixed = hash32((seed >>> 0) ^ Math.imul(wave, 0x9e3779b1) ^ Math.imul(lane + 1, 0x85ebca6b));
  return (mixed + 1) / 4294967297;
}

function normalForWave(seed: number, wave: number): number {
  const u1 = Math.max(1e-12, uniform01(seed, wave, 0));
  const u2 = uniform01(seed, wave, 1);
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function quotaIncrement(wave: number, seed: number = MODEL_SEED): number {
  const w = Math.max(2, Math.floor(wave));
  const t = Math.min(1, (w - 2) / (QUOTA_RULES.normalRampEndWave - 2));
  const mean = QUOTA_RULES.firstIncrementMean + (QUOTA_RULES.wave30IncrementMean - QUOTA_RULES.firstIncrementMean) * t;
  const sd = QUOTA_RULES.firstIncrementSd + (QUOTA_RULES.wave30IncrementSd - QUOTA_RULES.firstIncrementSd) * t;
  return Math.max(1, Math.round(mean + sd * normalForWave(seed, wave)));
}

export function simulateModelWaveWithBatch(
  levels: readonly [number, number, number, number],
  bonusTime: number,
  wave: number,
  outputBonus: readonly [number, number, number, number] = [0, 0, 0, 0],
  config: GameConfig = DEFAULT_CONFIG,
): number {
  const cyc = levels.map((lv, i) => cycleTime(i, lv, config));
  const k = overclockSlots(wave);
  const batchAt = (i: number) => Math.min(config.bufferCap, 1 + (outputBonus[i] ?? 0));
  const buffers = [0, 0, 0];
  const busy = [false, false, false, false];
  const prog = [0, 0, 0, 0];
  let left = config.baseWaveTime + bonusTime;
  let delivered = 0;
  const step = config.fixedStep;
  while (left > 1e-9) {
    for (let i = 3; i >= 0; i--) {
      const isLast = i === 3;
      const batch = batchAt(i);
      if (!busy[i] && (i === 0 || buffers[i - 1] >= batch) && (isLast || buffers[i] + batch <= config.bufferCap)) {
        if (i > 0) buffers[i - 1] -= batch;
        busy[i] = true;
        prog[i] = 0;
      }
    }
    const oc = new Set(
      [0, 1, 2, 3].filter((i) => busy[i]).sort((a, b) => (cyc[b] - prog[b]) - (cyc[a] - prog[a])).slice(0, k),
    );
    for (let i = 3; i >= 0; i--) {
      if (!busy[i]) continue;
      prog[i] += step * (oc.has(i) ? config.ocMultiplier : 1);
      if (prog[i] + 1e-9 >= cyc[i]) {
        busy[i] = false;
        if (i < 3) buffers[i] += batchAt(i);
        else delivered += batchAt(i);
      }
    }
    left = Math.max(0, left - step);
  }
  return delivered;
}

export function getAdaptiveDemandInfo(
  wave: number,
  levels: readonly [number, number, number, number],
  bonusTime: number,
  outputBonus: readonly [number, number, number, number],
  lastProduced: number | null,
  seed: number = MODEL_SEED,
  config: GameConfig = DEFAULT_CONFIG,
): { quota: number; capacity: number } {
  const safeCap = Math.max(1, simulateModelWaveWithBatch(levels, bonusTime, wave, outputBonus, config));
  if (wave <= 1 || lastProduced === null || !Number.isFinite(lastProduced)) {
    const q = Math.max(1, Math.min(safeCap, Math.round(safeCap * QUOTA_RULES.initialCapacityShare)));
    return { quota: q, capacity: safeCap };
  }
  const inc = quotaIncrement(wave, seed);
  const req = Math.max(1, Math.floor(lastProduced) + inc);
  const capLimit = Math.min(safeCap, Math.max(Math.floor(safeCap * QUOTA_RULES.capacityCeiling), Math.floor(lastProduced)));
  return { quota: Math.min(req, capLimit), capacity: safeCap };
}

export function computeCompositeScore(
  waves: number,
  orders: number,
  money: number,
  invested = 0,
  referralBonus = 0,
  startMoney: number = DEFAULT_CONFIG.startMoney,
): number {
  const base = Math.max(
    0,
    Math.round(WAVE_SCORE_POINTS * waves + 10 * orders + 0.5 * (money + invested - startMoney)),
  );
  return base + Math.max(0, Math.trunc(referralBonus));
}

export function getEntryScore(entry: {
  waves: number;
  orders: number;
  money: number;
  invested?: number;
  referralBonus?: number;
  score?: number;
}): number {
  if (typeof entry.score === "number" && Number.isFinite(entry.score)) {
    return entry.score;
  }
  return computeCompositeScore(
    entry.waves,
    entry.orders,
    entry.money,
    entry.invested ?? 0,
    entry.referralBonus ?? 0,
  );
}
