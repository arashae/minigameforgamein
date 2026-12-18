import { DEFAULT_CONFIG } from '../config/gameConfig';
import { createMulberry32 } from '../ports/rng';
import { calculateOfferPrice, createShopState } from './economy';
import type { RunState, ShopState } from './types';

export const QUICK_WAVES = 3;

// Start a fresh stream per wave so purchases don't change the next draw.
// Guarantee one common option in quick games, using the same prices as survival.
export function quickShop(run: RunState, seed: number, config = DEFAULT_CONFIG): ShopState {
  const rng = createMulberry32(seed ^ Math.imul(run.wave, 0x9e3779b9));
  const shop = createShopState(run.levels, rng, config);
  const rarity = config.rarities[0];
  if (!shop.offers.length || shop.offers.some((offer) => offer.type !== 'output' && offer.rarity === rarity)) return shop;
  const offers = [...shop.offers];
  const slot = Math.floor(rng.next() * offers.length);
  const picked = offers[slot];
  if (picked.type === 'output') return shop;
  const { stationIndex } = picked;
  const level = run.levels[stationIndex];
  const levelsGained = Math.min(config.maxLevel - level, rarity.levels);
  const price = calculateOfferPrice(level, rarity, levelsGained, config);
  offers[slot] = { stationIndex, rarity, levelsGained, price };
  return { ...shop, offers };
}
