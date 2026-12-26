import type { RarityId } from '../config/gameConfig';
import type { StationIndex } from '../core/types';

export type Locale = 'en' | 'fa';

const LOCALE_STORAGE_KEY = 'tomato-paste-factory-locale-v1';

export function loadSavedLocale(): Locale {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved === 'fa' || saved === 'en') return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'en';
}

export function saveLocale(locale: Locale): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    }
  } catch {
    // Ignore storage access errors
  }
}

export interface TutorialStepCopy {
  readonly targetId: 'hud-orders-card' | 'factory-board' | 'buffer-row-0' | 'station-0';
  readonly text: string;
}

export interface LocaleStrings {
  readonly locale: Locale;
  readonly isRtl: boolean;
  readonly languageToggleAria: string;
  readonly brand: {
    readonly name: string;
    readonly year: string;
    readonly gameHeaderTitle: string;
    readonly gameHeaderSub: string;
  };
  readonly stations: readonly [string, string, string, string];
  readonly rarities: Record<RarityId, string>;
  readonly start: {
    readonly titleLines: readonly string[];
    readonly tagline: string;
    readonly secondarySubtitle: string;
    readonly secondaryLang: 'fa' | 'en';
    readonly teamNameLabel: string;
    readonly teamNamePlaceholder: string;
    readonly teamNameError: string;
    readonly phoneLabel: string;
    readonly phonePlaceholder: string;
    readonly phoneError: string;
    readonly universityLabel: string;
    readonly universityPlaceholder: string;
    readonly referralBadge: string;
    readonly referralCopied: string;
    readonly copyReferral: string;
    readonly referredByNotice: (name: string) => string;
    readonly referredByUnknownNotice: (code: string) => string;
    readonly referralUsage: (uses: number, bonusPoints: number) => string;
    readonly majorLabel: string;
    readonly selectOptional: string;
    readonly otherOption: string;
    readonly universityOtherPlaceholder: string;
    readonly majorOtherPlaceholder: string;
    readonly botResetWarning: string;
    readonly play: string;
    readonly leaderboard: string;
    readonly howToPlay: string;
  };
  readonly game: {
    readonly regionLabel: string;
    readonly mute: string;
    readonly unmute: string;
    readonly leaderboard: string;
    readonly tutorial: string;
    readonly wave: string;
    readonly money: string;
    readonly orders: string;
    readonly goalMet: string;
    readonly time: string;
    readonly timeUnit: string;
    readonly formatRate: (sec: string) => string;
    readonly overclockLabel: (free: number, total: number) => string;
    readonly overclockAria: (stationName: string) => string;
    readonly noFreeCharge: string;
    readonly statusOverclockAdded: (stationName: string) => string;
    readonly statusOverclockRemoved: (stationName: string) => string;
    readonly statusOverclockSwapped: (stationName: string) => string;
    readonly statusNoCharge: string;
    readonly statusQuotaMet: (extraPay: string) => string;
  };
  readonly tutorial: {
    readonly stepCounter: (current: number, total: number) => string;
    readonly next: string;
    readonly startPlaying: string;
    readonly steps: readonly TutorialStepCopy[];
  };
  readonly shop: {
    readonly waveComplete: (wave: number) => string;
    readonly summary: (delivered: number, quota: number, earned: string) => string;
    readonly secondarySubtitle: string;
    readonly yourMoney: string;
    readonly leftAfterBuying: string;
    readonly pickUpgrades: string;
    readonly allMaxed: string;
    readonly selected: string;
    readonly levelPrefix: string;
    readonly permanentTime: string;
    readonly nextSecondLabel: string;
    readonly removeSecondAria: string;
    readonly addSecondAria: string;
    readonly timeSelectedFormat: (selected: number, totalBonus: number) => string;
    readonly unlockNotice: string;
    readonly nextWavePreview: (
      nextWave: number,
      quota: number,
      durationSec: number,
      extraPay: string,
    ) => string;
    readonly buyFor: (total: string) => string;
    readonly skip: string;
  };
  readonly leaderboard: {
    readonly title: string;
    readonly secondarySubtitle: string;
    readonly backAria: string;
    readonly filterAria: string;
    readonly allTime: string;
    readonly thisWeek: string;
    readonly today: string;
    readonly waveTag: (waves: number) => string;
    readonly ordersTag: (orders: number) => string;
    readonly youTag: string;
    readonly rivalTag: string;
    readonly yourBestLabel: string;
    readonly yourCurrentRank: (rank: number | null) => string;
    readonly formatPts: (pts: number) => string;
    readonly filterAllGroups: string;
    readonly filterByUni: string;
    readonly filterByMajor: string;
    readonly groupRank: (group: string, rank: number, total: number) => string;
    readonly sharedNote: string;
    readonly rivalsNote: string;
    readonly emptyNote: string;
    readonly playAgain: string;
    readonly playerDefaultName: string;
  };
  readonly gameOver: {
    readonly title: string;
    readonly secondarySubtitle: string;
    readonly finalScore: string;
    readonly cashLabel: string;
    readonly investedLabel: string;
    readonly lossReasonTitle: string;
    readonly waves: string;
    readonly orders: string;
    readonly rank: string;
    readonly teamNameLabel: string;
    readonly phoneLabel: string;
    readonly saveName: string;
    readonly savedName: string;
    readonly playAgain: string;
    readonly viewLeaderboard: string;
    readonly home: string;
  };
}

const EN_STRINGS: LocaleStrings = {
  locale: 'en',
  isRtl: false,
  languageToggleAria: 'Language selector',
  brand: {
    name: 'Gamein 8',
    year: '2027',
    gameHeaderTitle: 'Factory Simulation',
    gameHeaderSub: 'Tomato paste',
  },
  stations: ['Source', 'Processing', 'Packaging', 'Delivery'],
  rarities: {
    common: 'Common',
    rare: 'Rare',
    epic: 'Epic',
  },
  start: {
    titleLines: ['Tomato', 'Paste', 'Factory'],
    tagline: 'Play · Compete · Connect',
    secondarySubtitle: 'شبیه‌سازی کارخانهٔ رب گوجه‌فرنگی',
    secondaryLang: 'fa',
    teamNameLabel: 'Full Name / Team Name',
    teamNamePlaceholder: 'e.g. Ali Rezaei / Team Gamein',
    teamNameError: 'Please enter your name or team name.',
    phoneLabel: 'Phone Number',
    phonePlaceholder: '09123456789',
    phoneError: 'Enter an 11-digit mobile number starting with 09 (e.g. 09123456789).',
    universityLabel: 'University (Optional)',
    universityPlaceholder: 'e.g. Sharif - Industrial Eng.',
    referralBadge: 'Invite friends: +2000 pts (2 waves) for you per friend who submits a score, +1000 pts (1 wave) for them — added to score submissions, not gameplay.',
    referralCopied: 'Invite link copied!',
    copyReferral: 'Copy Invite Link',
    referredByNotice: (name) =>
      `You were referred by ${name} — +1000 pts (1 wave) will be added to your score submissions.`,
    referredByUnknownNotice: (code) =>
      `You were referred via invite code ${code} — your +1000 pts (1 wave) bonus will be added to your score submissions once your referrer is registered.`,
    referralUsage: (uses, bonusPoints) =>
      uses === 0
        ? 'Your invite link has not been used yet — uses count once a friend submits a score.'
        : `Your invite link has been used ${uses} ${uses === 1 ? 'time' : 'times'} — +${bonusPoints} pts will be added to your new score submissions.`,
    majorLabel: 'Major (Optional)',
    selectOptional: 'Select (Optional)',
    otherOption: 'Other...',
    universityOtherPlaceholder: 'Enter your university...',
    majorOtherPlaceholder: 'Enter your major...',
    botResetWarning: 'Run stopped and reset: automated or AI-assisted input was detected. Please play manually without scripts or bots.',
    play: 'Play',
    leaderboard: 'Leaderboard',
    howToPlay: 'How to play',
  },
  game: {
    regionLabel: 'Factory simulation',
    mute: 'Mute',
    unmute: 'Unmute',
    leaderboard: 'Leaderboard',
    tutorial: 'Tutorial',
    wave: 'Wave',
    money: 'Money',
    orders: 'Orders',
    goalMet: 'Goal met',
    time: 'Time',
    timeUnit: 's',
    formatRate: (sec: string) => `${sec}s / unit`,
    overclockLabel: (free: number, total: number) => `Overclock · ${free} / ${total}`,
    overclockAria: (stationName: string) => `Overclock ${stationName}`,
    noFreeCharge: 'No free charge',
    statusOverclockAdded: (stationName: string) => `${stationName} speed doubled.`,
    statusOverclockRemoved: (stationName: string) =>
      `Overclock removed from ${stationName}. The charge is free again.`,
    statusOverclockSwapped: (name) => `Overclock moved to ${name}.`,
    statusNoCharge: 'No free charge. Tap a boosted station to free its charge.',
    statusQuotaMet: (extraPay: string) => `Quota met. Extra orders pay ${extraPay} each.`,
  },
  tutorial: {
    stepCounter: (current: number, total: number) => `Step ${current} / ${total}`,
    next: 'Next',
    startPlaying: 'Start Playing',
    steps: [
      {
        targetId: 'hud-orders-card',
        text: 'This is your orders goal. Deliver this many cans before time runs out.',
      },
      {
        targetId: 'factory-board',
        text: 'Stations process cans in a line: Source → Process → Package → Deliver.',
      },
      {
        targetId: 'buffer-row-0',
        text: 'The dots between stations are buffers. They hold up to 5 items, so a fast station can keep working while a slower one catches up.',
      },
      {
        targetId: 'station-0',
        text: 'Tap a station to double its speed and use one overclock charge ⚡.',
      },
      {
        targetId: 'station-0',
        text: 'Tap the same station again to remove the overclock and free its charge.',
      },
    ],
  },
  shop: {
    waveComplete: (wave: number) => `Wave ${wave} complete`,
    summary: (delivered: number, quota: number, earned: string) =>
      `Orders delivered ${delivered}/${quota} · Earned ${earned}`,
    secondarySubtitle: 'ارتقای خود را انتخاب کنید',
    yourMoney: 'Your money',
    leftAfterBuying: 'Left after buying',
    pickUpgrades: 'Available upgrades',
    allMaxed: 'Every station is already at max level.',
    selected: 'Selected',
    levelPrefix: 'Lv',
    permanentTime: 'Permanent time',
    nextSecondLabel: 'Next second:',
    removeSecondAria: 'Remove one second',
    addSecondAria: 'Add one second',
    timeSelectedFormat: (selected: number, totalBonus: number) =>
      `+${selected}s (total +${totalBonus}s)`,
    unlockNotice: 'Buttons unlock in a moment…',
    nextWavePreview: (nextWave: number, quota: number, durationSec: number, extraPay: string) =>
      `Next up — wave ${nextWave}: ${quota} orders in ${durationSec}s. Extra orders pay ${extraPay} each.`,
    buyFor: (total: string) => `Buy for ${total}`,
    skip: 'Skip',
  },
  leaderboard: {
    title: 'Leaderboard',
    secondarySubtitle: 'جدول امتیازات',
    backAria: 'Back',
    filterAria: 'Score range',
    allTime: 'All time',
    thisWeek: 'This week',
    today: 'Today',
    waveTag: (waves: number) => `W${waves}`,
    ordersTag: (orders: number) => `${orders} orders`,
    youTag: 'You',
    rivalTag: 'Rival',
    yourBestLabel: 'Your best score',
    yourCurrentRank: (rank) => (rank ? `Your current rank: #${rank}` : 'Your current rank: Not ranked yet'),
    formatPts: (pts) => `${pts.toLocaleString()} pts`,
    filterAllGroups: 'All Players',
    filterByUni: 'University',
    filterByMajor: 'Major',
    groupRank: (group, rank, total) => `Rank in ${group}: #${rank} of ${total}`,
    sharedNote: 'Live shared leaderboard · Best score per player.',
    rivalsNote: 'Your best scores are saved on this device.',
    emptyNote: 'No scores in this range yet.',
    playAgain: 'Play again',
    playerDefaultName: 'Team Gamein',
  },
  gameOver: {
    title: 'Game Over',
    secondarySubtitle: 'پایان بازی',
    finalScore: 'Final score',
    cashLabel: 'Cash',
    investedLabel: 'Invested',
    lossReasonTitle: 'Why the line stopped',
    waves: 'Waves',
    orders: 'Orders',
    rank: 'Rank',
    teamNameLabel: 'Full Name / Team Name',
    phoneLabel: 'Phone Number',
    saveName: 'Save',
    savedName: 'Saved',
    playAgain: 'Play again',
    viewLeaderboard: 'View leaderboard',
    home: 'Home',
  },
};

const FA_STRINGS: LocaleStrings = {
  locale: 'fa',
  isRtl: true,
  languageToggleAria: 'انتخاب زبان',
  brand: {
    name: 'گیمین ۸',
    year: '2027',
    gameHeaderTitle: 'شبیه‌سازی کارخانه',
    gameHeaderSub: 'رب گوجه‌فرنگی',
  },
  stations: ['تأمین', 'فرآوری', 'بسته‌بندی', 'ارسال'],
  rarities: {
    common: 'معمولی',
    rare: 'کمیاب',
    epic: 'حماسی',
  },
  start: {
    titleLines: ['کارخانهٔ رب', 'گوجه‌فرنگی'],
    tagline: 'بازی · رقابت · ارتباط',
    secondarySubtitle: 'Tomato Paste Factory',
    secondaryLang: 'en',
    teamNameLabel: 'نام و نام خانوادگی / نام تیم',
    teamNamePlaceholder: 'مثلاً علی رضایی / تیم گیمین',
    teamNameError: 'لطفاً نام خود یا نام تیم را وارد کنید.',
    phoneLabel: 'شماره تماس',
    phonePlaceholder: '09123456789',
    phoneError: 'شماره موبایل ۱۱ رقمی با 09 وارد کنید (مثلاً 09123456789).',
    universityLabel: 'دانشگاه (اختیاری)',
    universityPlaceholder: 'مثلاً شریف - مهندسی صنایع',
    referralBadge: 'دعوت از دوستان: به‌ازای هر دوستی که امتیاز ثبت کند +2000 امتیاز (۲ موج) برای شما و +1000 امتیاز (۱ موج) برای او — در ثبت امتیازها اضافه می‌شود، نه در خود بازی.',
    referralCopied: 'لینک دعوت کپی شد!',
    copyReferral: 'کپی لینک دعوت',
    referredByNotice: (name) =>
      `شما توسط ${name} دعوت شده‌اید — +1000 امتیاز (۱ موج) به ثبت امتیازهای شما اضافه می‌شود.`,
    referredByUnknownNotice: (code) =>
      `شما با کد دعوت ${code} آمده‌اید — پاداش +1000 امتیاز (۱ موج) پس از ثبت‌نام دعوت‌کننده به ثبت امتیازهای شما اضافه می‌شود.`,
    referralUsage: (uses, bonusPoints) =>
      uses === 0
        ? 'لینک دعوت شما هنوز استفاده نشده است — پس از ثبت امتیاز دوستتان شمارش می‌شود.'
        : `لینک دعوت شما ${uses} بار استفاده شده است — +${bonusPoints} امتیاز به ثبت امتیازهای جدید شما اضافه می‌شود.`,
    majorLabel: 'رشته (اختیاری)',
    selectOptional: 'انتخاب کنید (اختیاری)',
    otherOption: 'سایر...',
    universityOtherPlaceholder: 'نام دانشگاه را وارد کنید...',
    majorOtherPlaceholder: 'نام رشته را وارد کنید...',
    botResetWarning: 'بازی به دلیل تشخیص قطعی فعالیت ربات / هوش مصنوعی متوقف و ریست شد. لطفاً بدون اسکریپت یا ابزار خودکار بازی کنید.',
    play: 'شروع بازی',
    leaderboard: 'جدول امتیازات',
    howToPlay: 'راهنمای بازی',
  },
  game: {
    regionLabel: 'شبیه‌سازی کارخانهٔ رب گوجه‌فرنگی',
    mute: 'قطع صدا',
    unmute: 'وصل صدا',
    leaderboard: 'جدول امتیازات',
    tutorial: 'راهنمای بازی',
    wave: 'موج',
    money: 'سرمایه',
    orders: 'سفارش‌ها',
    goalMet: 'هدف محقق شد',
    time: 'زمان',
    timeUnit: 'ث',
    formatRate: (sec: string) => `${sec} ثانیه/واحد`,
    overclockLabel: (free: number, total: number) => `اورکلاک · ${free} / ${total}`,
    overclockAria: (stationName: string) => `اورکلاک ایستگاه ${stationName}`,
    noFreeCharge: 'شارژ آزاد ندارید',
    statusOverclockAdded: (stationName: string) => `سرعت ایستگاه ${stationName} دو برابر شد.`,
    statusOverclockRemoved: (stationName: string) =>
      `اورکلاک ایستگاه ${stationName} برداشته شد و شارژ آزاد گردید.`,
    statusOverclockSwapped: (name) => `اورکلاک به ایستگاه ${name} منتقل شد.`,
    statusNoCharge: 'شارژ آزاد ندارید. روی یک ایستگاه اورکلاک‌شده بزنید تا شارژش آزاد شود.',
    statusQuotaMet: (extraPay: string) =>
      `هدف سفارش‌ها محقق شد. هر سفارش اضافه ${extraPay} درآمد دارد.`,
  },
  tutorial: {
    stepCounter: (current: number, total: number) => `گام ${current} از ${total}`,
    next: 'بعدی',
    startPlaying: 'شروع بازی',
    steps: [
      {
        targetId: 'hud-orders-card',
        text: 'این هدف سفارش‌های شماست. پیش از پایان زمان، حداقل این تعداد قوطی تحویل دهید.',
      },
      {
        targetId: 'factory-board',
        text: 'ایستگاه‌ها قوطی‌ها را به ترتیب پردازش می‌کنند: تأمین ← فرآوری ← بسته‌بندی ← ارسال.',
      },
      {
        targetId: 'buffer-row-0',
        text: 'نقطه‌های بالای ایستگاه‌ها بافر هستند و تا ۵ کالا نگه می‌دارند تا ایستگاه سریع‌تر منتظر ایستگاه کندتر نماند.',
      },
      {
        targetId: 'station-0',
        text: 'روی هر ایستگاه بزنید تا سرعتش دو برابر شود و یک شارژ اورکلاک ⚡ مصرف کند.',
      },
      {
        targetId: 'station-0',
        text: 'دوباره روی همان ایستگاه بزنید تا اورکلاک برداشته شود و شارژ آزاد گردد.',
      },
    ],
  },
  shop: {
    waveComplete: (wave: number) => `موج ${wave} تکمیل شد`,
    summary: (delivered: number, quota: number, earned: string) =>
      `سفارش تحویلی ${delivered}/${quota} · کل درآمد ${earned}`,
    secondarySubtitle: 'ارتقاهای موج بعدی را انتخاب کنید',
    yourMoney: 'سرمایه شما',
    leftAfterBuying: 'باقیمانده پس از خرید',
    pickUpgrades: 'ارتقاهای موجود',
    allMaxed: 'همه ایستگاه‌ها به بالاترین سطح رسیده‌اند.',
    selected: 'انتخاب‌شده',
    levelPrefix: 'سطح',
    permanentTime: 'زمان دائمی',
    nextSecondLabel: 'ثانیه بعدی:',
    removeSecondAria: 'حذف یک ثانیه',
    addSecondAria: 'افزودن یک ثانیه',
    timeSelectedFormat: (selected: number, totalBonus: number) =>
      `+${selected}ث (کل +${totalBonus}ث)`,
    unlockNotice: 'دکمه‌ها تا لحظه‌ای دیگر فعال می‌شوند…',
    nextWavePreview: (nextWave: number, quota: number, durationSec: number, extraPay: string) =>
      `موج بعدی (موج ${nextWave}): ${quota} سفارش در ${durationSec} ثانیه. هر سفارش اضافه ${extraPay} درآمد دارد.`,
    buyFor: (total: string) => `خرید با ${total}`,
    skip: 'رد کردن',
  },
  leaderboard: {
    title: 'جدول امتیازات',
    secondarySubtitle: 'Leaderboard',
    backAria: 'بازگشت',
    filterAria: 'بازه زمانی امتیازات',
    allTime: 'همه زمان‌ها',
    thisWeek: 'این هفته',
    today: 'امروز',
    waveTag: (waves: number) => `موج ${waves}`,
    ordersTag: (orders: number) => `${orders} سفارش`,
    youTag: 'شما',
    rivalTag: 'رقیب',
    yourBestLabel: 'بهترین امتیاز شما',
    yourCurrentRank: (rank) => (rank ? `رتبه فعلی شما: #${rank}` : 'رتبه فعلی شما: هنوز ثبت نشده'),
    formatPts: (pts) => `${pts.toLocaleString()} امتیاز`,
    filterAllGroups: 'همه شرکت‌کنندگان',
    filterByUni: 'بر اساس دانشگاه',
    filterByMajor: 'بر اساس رشته',
    groupRank: (group, rank, total) => `رتبه شما در ${group}: #${rank} از ${total}`,
    sharedNote: 'جدول امتیازات اشتراکی · کارخانه‌های رقیب برای مقایسه نمایش داده می‌شوند.',
    rivalsNote: 'کارخانه‌های رقیب برای مقایسه نمایش داده می‌شوند. امتیازات شما روی این دستگاه ذخیره می‌شود.',
    emptyNote: 'هنوز امتیازی در این بازه ثبت نشده است.',
    playAgain: 'بازی دوباره',
    playerDefaultName: 'تیم گیمین',
  },
  gameOver: {
    title: 'پایان بازی',
    secondarySubtitle: 'Game Over',
    finalScore: 'امتیاز نهایی',
    cashLabel: 'پول باقی‌مانده',
    investedLabel: 'هزینه ارتقاها',
    lossReasonTitle: 'علت توقف خط تولید',
    waves: 'موج‌ها',
    orders: 'سفارش‌ها',
    rank: 'رتبه',
    teamNameLabel: 'نام و نام خانوادگی / نام تیم',
    phoneLabel: 'شماره تماس',
    saveName: 'ذخیره',
    savedName: 'ذخیره شد',
    playAgain: 'بازی دوباره',
    viewLeaderboard: 'مشاهده جدول',
    home: 'خانه',
  },
};

export function getStrings(locale: Locale): LocaleStrings {
  return locale === 'fa' ? FA_STRINGS : EN_STRINGS;
}

export function getStationName(locale: Locale, index: StationIndex): string {
  return getStrings(locale).stations[index];
}

export const STRINGS = EN_STRINGS;

const decimalFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

export function formatMoney(amount: number): string {
  return '$' + Math.max(0, Math.round(amount)).toLocaleString('en-US');
}

export function formatDecimal(value: number): string {
  return decimalFormatter.format(value);
}
