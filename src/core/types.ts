import type { RarityConfig } from '../config/gameConfig';

export type StationIndex = 0 | 1 | 2 | 3;

export type ScreenId = 'start' | 'signup' | 'game' | 'shop' | 'leaderboard' | 'gameover';
export type LeaderboardPeriod = 'all' | 'week' | 'today';

export interface RngPort {
  /** Returns a float uniformly distributed in [0, 1). */
  next(): number;
}

export interface RunState {
  wave: number;
  money: number;
  levels: [number, number, number, number];
  bonusTime: number;
  totalOrders: number;
  totalEarned: number;
  totalInvested: number;
  overclocks: Set<StationIndex>;
  seed: number;
  lastProduced: number | null;
  outputTokens: number;
  tokensBought: number;
  outputBonus: [number, number, number, number];
  outputMiss: number;
  commonMiss: number;
  offerSlots: [ShopOffer | null, ShopOffer | null, ShopOffer | null];
  offerLocks: [boolean, boolean, boolean];
}

export interface BreakdownState {
  stationIndex: StationIndex;
  triggerIn: number;
  active: boolean;
  repair: number;
}

export interface StationWorkState {
  busy: boolean;
  progress: number;
}

export interface WaveState {
  quota: number;
  delivered: number;
  timeLeft: number;
  duration: number;
  buffers: [number, number, number];
  stations: [StationWorkState, StationWorkState, StationWorkState, StationWorkState];
  breakdowns: BreakdownState[];
}

export interface LevelShopOffer {
  readonly type?: 'level';
  readonly stationIndex: StationIndex;
  readonly rarity: RarityConfig;
  readonly levelsGained: number;
  readonly price: number;
}

export interface OutputShopOffer {
  readonly type: 'output';
  readonly price: number;
}

export type ShopOffer = LevelShopOffer | OutputShopOffer;

export interface ShopState {
  readonly offers: readonly ShopOffer[];
  selected: Set<number>;
  seconds: number;
}

export interface DeliveryEvent {
  readonly pay: number;
  readonly isExtra: boolean;
  readonly deliveredCount: number;
}

export interface SimulationStepResult {
  readonly deliveries: DeliveryEvent[];
  readonly quotaJustMet: boolean;
  readonly waveEnded: boolean;
  readonly activatedBreakdowns: StationIndex[];
}

export interface OverclockToggleResult {
  readonly status: 'added' | 'removed' | 'rejected' | 'swapped';
  readonly stationIndex: StationIndex;
  readonly swappedFrom?: StationIndex;
}

export interface DemandModelSnapshot {
  readonly computedUpToWave: number;
  readonly maxCans: readonly number[];
  readonly quota: readonly number[];
  readonly modelLevels: readonly [number, number, number, number];
  readonly modelBonusTime: number;
  readonly modelMoney: number;
}
