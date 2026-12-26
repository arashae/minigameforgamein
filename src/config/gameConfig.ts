export type StationArtId = 'source' | 'mixer' | 'packaging' | 'delivery';
export type RarityId = 'common' | 'rare' | 'epic';

export interface StationConfig {
  readonly index: 0 | 1 | 2 | 3;
  readonly name: string;
  readonly baseCycle: number;
  readonly color: string;
  readonly art: StationArtId;
  readonly role: string;
}

export interface RarityConfig {
  readonly id: RarityId;
  readonly name: string;
  readonly weight: number;
  readonly levels: number;
  readonly priceMultiplier: number;
  readonly color: string;
}

export interface DemandModelConfig {
  readonly skillMean: number;
  readonly skillSd: number;
  readonly waveMean: number;
  readonly waveSd: number;
}

export interface ScoreRecord {
  readonly id?: string;
  readonly name: string;
  readonly phone?: string;
  readonly phoneHash?: string;
  readonly university?: string;
  readonly major?: string;
  readonly referralCode?: string;
  readonly referredBy?: string;
  readonly referralBonus?: number;
  readonly referralCount?: number;
  readonly utmSource?: string;
  readonly money: number;
  readonly waves: number;
  readonly orders: number;
  readonly invested?: number;
  readonly score?: number;
  readonly attempts?: number;
  readonly dateEpochMs: number;
  readonly isPlayer?: boolean;
  /** Leaderboard group rows only: player holding the group's best score. */
  readonly holderName?: string;
}

export interface GameConfig {
  readonly bufferCap: number;
  readonly maxLevel: number;
  readonly speedFactor: number;
  readonly reward: number;
  readonly extraReward: number;
  readonly ocMultiplier: number;
  readonly startMoney: number;
  readonly baseCost: number;
  readonly costGrowth: number;
  readonly timeCost: number;
  readonly timeStep: number;
  readonly timeMax: number;
  readonly baseWaveTime: number;
  readonly fixedStep: number;
  readonly maxFrameDelta: number;
  readonly shopLockMs: number;
  readonly maxOffersPerShop: number;
  readonly maxSavedScores: number;
  readonly scoreStorageKey: string;
  readonly stations: readonly [StationConfig, StationConfig, StationConfig, StationConfig];
  readonly rarities: readonly RarityConfig[];
  readonly demand: DemandModelConfig;
  readonly rivals: readonly ScoreRecord[];
}

export const DEFAULT_CONFIG: GameConfig = {
  bufferCap: 5,
  maxLevel: 8,
  speedFactor: 0.78,
  reward: 6,
  extraReward: 9,
  ocMultiplier: 2,
  startMoney: 20,
  baseCost: 30,
  costGrowth: 1.6,
  timeCost: 15,
  timeStep: 1.22,
  timeMax: 999,
  baseWaveTime: 20,
  fixedStep: 1 / 60,
  maxFrameDelta: 0.1,
  shopLockMs: 1500,
  maxOffersPerShop: 3,
  maxSavedScores: 50,
  scoreStorageKey: 'tomato-paste-factory-scores-v2',
  stations: [
    {
      index: 0,
      name: 'Source',
      baseCycle: 2.0,
      color: '#A66275',
      art: 'source',
      role: 'Grows tomatoes and feeds the line.',
    },
    {
      index: 1,
      name: 'Processing',
      baseCycle: 2.2,
      color: '#72001D',
      art: 'mixer',
      role: 'Cooks tomatoes into paste.',
    },
    {
      index: 2,
      name: 'Packaging',
      baseCycle: 2.0,
      color: '#292929',
      art: 'packaging',
      role: 'Fills and seals the cans.',
    },
    {
      index: 3,
      name: 'Delivery',
      baseCycle: 2.4,
      color: '#872E47',
      art: 'delivery',
      role: 'Ships cans and fills customer orders.',
    },
  ],
  rarities: [
    { id: 'common', name: 'Common', weight: 60, levels: 1, priceMultiplier: 1.0, color: '#475569' },
    { id: 'rare', name: 'Rare', weight: 30, levels: 2, priceMultiplier: 2.5, color: '#2F63AF' },
    { id: 'epic', name: 'Epic', weight: 10, levels: 3, priceMultiplier: 5.0, color: '#B45309' },
  ],
  demand: {
    skillMean: 0.8,
    skillSd: 0.075,
    waveMean: 20,
    waveSd: 5,
  },
  rivals: [],
};

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export const UNIVERSITY_OPTIONS: readonly SelectOption[] = [
  { value: 'دانشگاه صنعتی شریف', label: 'دانشگاه صنعتی شریف' },
  { value: 'دانشگاه تهران', label: 'دانشگاه تهران' },
  { value: 'دانشگاه صنعتی امیرکبیر', label: 'دانشگاه صنعتی امیرکبیر' },
  { value: 'دانشگاه علم و صنعت ایران', label: 'دانشگاه علم و صنعت ایران' },
  { value: 'دانشگاه شهید بهشتی', label: 'دانشگاه شهید بهشتی' },
  { value: 'دانشگاه صنعتی خواجه نصیر', label: 'دانشگاه صنعتی خواجه نصیر' },
  { value: 'دانشگاه تربیت مدرس', label: 'دانشگاه تربیت مدرس' },
  { value: 'دانشگاه فردوسی مشهد', label: 'دانشگاه فردوسی مشهد' },
  { value: 'دانشگاه صنعتی اصفهان', label: 'دانشگاه صنعتی اصفهان' },
  { value: 'دانشگاه آزاد اسلامی', label: 'دانشگاه آزاد اسلامی' },
];

export const MAJOR_OPTIONS: readonly SelectOption[] = [
  { value: 'مهندسی صنایع', label: 'مهندسی صنایع' },
  { value: 'مهندسی کامپیوتر', label: 'مهندسی کامپیوتر' },
  { value: 'مهندسی برق', label: 'مهندسی برق' },
  { value: 'مهندسی مکانیک', label: 'مهندسی مکانیک' },
  { value: 'مهندسی عمران', label: 'مهندسی عمران' },
  { value: 'مهندسی شیمی و نفت', label: 'مهندسی شیمی و نفت' },
  { value: 'مهندسی مواد و متالورژی', label: 'مهندسی مواد و متالورژی' },
  { value: 'مهندسی هوافضا', label: 'مهندسی هوافضا' },
  { value: 'مدیریت و اقتصاد', label: 'مدیریت و اقتصاد' },
  { value: 'علوم پایه (ریاضی / فیزیک)', label: 'علوم پایه (ریاضی / فیزیک)' },
];
