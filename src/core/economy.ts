import { DEFAULT_CONFIG, type GameConfig, type RarityConfig } from '../config/gameConfig';
import type { RngPort, RunState, ShopOffer, ShopState, StationIndex } from './types';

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

  for (const idx of shop.selected) {
    const offer = shop.offers[idx];
    if (!offer) return null;
    nextLevels[offer.stationIndex] = Math.min(
      config.maxLevel,
      nextLevels[offer.stationIndex] + offer.levelsGained,
    );
  }

  return {
    ...run,
    money: run.money - total,
    levels: nextLevels,
    bonusTime: run.bonusTime + shop.seconds,
    totalInvested: run.totalInvested + total,
    wave: run.wave + 1,
    overclocks: new Set<StationIndex>(),
  };
}

export function skipShop(run: RunState): RunState {
  return {
    ...run,
    wave: run.wave + 1,
    overclocks: new Set<StationIndex>(),
  };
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
    Math.round(1000 * waves + 10 * orders + 0.5 * (money + invested - startMoney)),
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
