import type { RarityId } from '../config/gameConfig';
import type { StationIndex } from '../core/types';

export interface TutorialStepCopy {
  readonly targetId: string;
  /** next: paused popup · watch: game runs, auto-advance · action: player must tap the target · finish: last popup */
  readonly kind: 'next' | 'watch' | 'action' | 'finish';
  readonly text: string;
}

export interface GameStrings {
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
    readonly referralTitle: string;
    readonly referralBadge: string;
    readonly referralCloseAria: string;
    readonly referralCopied: string;
    readonly copyReferral: string;
    readonly referredByNotice: (name: string) => string;
    readonly referredByUnknownNotice: (code: string) => string;
    readonly referralReceived: (bonusPoints: number) => string;
    readonly referralLockedHint: string;
    readonly antiAiNotice: string;
    readonly botResetWarning: string;
    readonly play: string;
    readonly leaderboard: string;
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
    readonly skip: string;
    readonly startPlaying: string;
    readonly steps: readonly TutorialStepCopy[];
  };
  readonly shop: {
    readonly waveComplete: (wave: number) => string;
    readonly summary: (delivered: number, quota: number, earned: string) => string;
    readonly subtitle: string;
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
    readonly finalScore: string;
    readonly cashLabel: string;
    readonly investedLabel: string;
    readonly lossReasonTitle: string;
    readonly waves: string;
    readonly orders: string;
    readonly rank: string;
    readonly credsTitle: string;
    readonly credsNote: string;
    readonly teamNameLabel: string;
    readonly teamNamePlaceholder: string;
    readonly teamNameError: string;
    readonly phoneLabel: string;
    readonly phonePlaceholder: string;
    readonly phoneError: string;
    readonly universityLabel: string;
    readonly majorLabel: string;
    readonly selectOptional: string;
    readonly otherOption: string;
    readonly universityOtherPlaceholder: string;
    readonly majorOtherPlaceholder: string;
    readonly saveScore: string;
    readonly saveName: string;
    readonly savedName: string;
    readonly playAgain: string;
    readonly viewLeaderboard: string;
    readonly home: string;
  };
}

export const STRINGS: GameStrings = {
  brand: {
    name: 'گیمین ۸',
    year: '2027',
    gameHeaderTitle: 'شبیه‌سازی کارخانه',
    gameHeaderSub: 'رب گوجه‌فرنگی',
  },
  stations: ['گلخانه', 'هم‌زن', 'بسته‌بندی', 'ارسال'],
  rarities: {
    common: 'معمولی',
    rare: 'کمیاب',
    epic: 'حماسی',
  },
  start: {
    titleLines: ['کارخانه', 'رب گوجه‌فرنگی'],
    tagline: 'بازی · رقابت · ارتباط',
    referralTitle: 'دعوت از دوستان',
    referralBadge: 'به‌ازای هر دوستی که امتیاز ثبت کند 2000+ امتیاز (۲ روز) برای شما و 1000+ امتیاز (۱ روز) برای او در آخر اضافه خواهد شد',
    referralCloseAria: 'بستن',
    referralCopied: 'لینک دعوت کپی شد!',
    copyReferral: 'کپی لینک دعوت',
    referredByNotice: (name) =>
      `شما توسط ${name} دعوت شده‌اید — +1000 امتیاز (۱ روز) به ثبت امتیازهای شما اضافه می‌شود.`,
    referredByUnknownNotice: (code) =>
      `شما با کد دعوت ${code} آمده‌اید — پاداش +1000 امتیاز (۱ روز) پس از ثبت‌نام دعوت‌کننده به ثبت امتیازهای شما اضافه می‌شود.`,
    referralReceived: (bonusPoints) => `امتیاز گرفته شده: ${bonusPoints.toLocaleString('fa-IR')}`,
    referralLockedHint: 'لینک دعوت شما بعد از اولین ثبت امتیاز فعال می‌شود.',
    antiAiNotice: '⚠ استفاده از هوش مصنوعی، بات و ابزارهای خودکار مجاز نیست.',
    botResetWarning: 'بازی به دلیل تشخیص قطعی فعالیت ربات / هوش مصنوعی متوقف و ریست شد. لطفاً بدون اسکریپت یا ابزار خودکار بازی کنید.',
    play: 'شروع بازی',
    leaderboard: 'جدول امتیازات',
  },
  game: {
    regionLabel: 'شبیه‌سازی کارخانهٔ رب گوجه‌فرنگی',
    mute: 'قطع صدا',
    unmute: 'وصل صدا',
    leaderboard: 'جدول امتیازات',
    tutorial: 'راهنمای بازی',
    wave: 'روز',
    money: 'سرمایه',
    orders: 'سفارش‌ها',
    goalMet: 'هدف محقق شد',
    time: 'زمان',
    timeUnit: '',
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
    skip: 'رد کردن آموزش',
    startPlaying: 'شروع بازی واقعی',
    steps: [
      {
        targetId: 'hud-orders-card',
        kind: 'next',
        text: 'سلام مدیر! کارخانهٔ رب دست توست. هر روز باید به اندازهٔ سفارش قوطی تحویل بدهی؛ قبل از اینکه وقت تمام شود.',
      },
      {
        targetId: 'factory-board',
        kind: 'next',
        text: 'خط تولید خودش کار می‌کند: گوجه از گلخانه می‌آید، در هم‌زن پخته می‌شود، در بسته‌بندی قوطی می‌شود و با ارسال می‌رود.',
      },
      {
        targetId: 'factory-board',
        kind: 'watch',
        text: 'ببین چطور کار می‌کند؛ اولین قوطی که تحویل شد ادامه می‌دهیم…',
      },
      {
        targetId: 'hud-money-card',
        kind: 'next',
        text: 'هر قوطی که تحویل بدهی پولش را می‌گیری. اگر بیشتر از سفارش تحویل بدهی، پول اضافه هم دارد.',
      },
      {
        targetId: 'buffer-row-0',
        kind: 'next',
        text: 'این نقطه‌ها صف‌اند. هر ایستگاه که چیزی تولید کند، می‌رود توی صف تا ایستگاه بعدی آزاد شود و آن را بردارد. صف تا ۵ تا جا دارد.',
      },
      {
        targetId: 'station-0',
        kind: 'action',
        text: 'حالا نوبت توست، مدیر! روی «گلخانه» بزن تا اورکلاک ⚡ شود و دوبرابر سریع‌تر گوجه بدهد.',
      },
      {
        targetId: 'station-0',
        kind: 'watch',
        text: 'ببین چقدر تندتر گوجه می‌دهد! بگذار دو بار تولید کند…',
      },
      {
        targetId: 'station-0',
        kind: 'action',
        text: 'دیدی؟ حالا دوباره روی «گلخانه» بزن تا اورکلاک برداشته شود و شارژت برگردد.',
      },
      {
        targetId: 'oc-hub',
        kind: 'watch',
        text: 'حالا خودت کارخانه را بچرخان: اورکلاک را بگذار روی کندترین ایستگاه و سفارش امروز را کامل کن.',
      },
      {
        targetId: 'station-2',
        kind: 'action',
        text: 'ای وای، «بسته‌بندی» خراب شد! چند بار رویش بزن تا تعمیرش کنی.',
      },
      {
        targetId: 'hud-money-card',
        kind: 'next',
        text: 'آخر هر روز با پولی که درآوردی می‌توانی کارخانه را ارتقا بدهی؛ اول از همه کندترین ایستگاه را قوی کن.',
      },
      {
        targetId: 'hud-orders-card',
        kind: 'finish',
        text: 'همین بود، مدیر! از امروز کارخانه واقعاً دست توست. موفق باشی!',
      },
    ],
  },
  shop: {
    waveComplete: (wave: number) => `روز ${wave} تکمیل شد`,
    summary: (delivered: number, quota: number, earned: string) =>
      `سفارش تحویلی ${delivered}/${quota} · کل درآمد ${earned}`,
    subtitle: 'ارتقاهای روز بعدی را انتخاب کنید',
    yourMoney: 'سرمایه شما',
    leftAfterBuying: 'باقیمانده پس از خرید',
    pickUpgrades: 'ارتقاهای روزود',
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
      `روز بعدی (روز ${nextWave}): ${quota} سفارش در ${durationSec} ثانیه. هر سفارش اضافه ${extraPay} درآمد دارد.`,
    buyFor: (total: string) => `خرید با ${total}`,
    skip: 'رد کردن',
  },
  leaderboard: {
    title: 'جدول امتیازات',
    backAria: 'بازگشت',
    filterAria: 'بازه زمانی امتیازات',
    allTime: 'همه زمان‌ها',
    thisWeek: 'این هفته',
    today: 'امروز',
    waveTag: (waves: number) => `روز ${waves}`,
    ordersTag: (orders: number) => `${orders} سفارش`,
    youTag: 'شما',
    rivalTag: 'رقیب',
    yourBestLabel: 'بهترین امتیاز شما',
    yourCurrentRank: (rank) => (rank ? `رتبه فعلی شما: #${rank}` : 'رتبه فعلی شما: هنوز ثبت نشده'),
    formatPts: (pts) => `${pts.toLocaleString()} امتیاز`,
    filterAllGroups: 'همه شرکت‌کنندگان',
    filterByUni: 'دانشگاه‌ها',
    filterByMajor: 'رشته‌ها',
    groupRank: (group, rank, total) => `رتبه ${group}: #${rank} از ${total}`,
    sharedNote: 'جدول امتیازات اشتراکی · کارخانه‌های رقیب برای مقایسه نمایش داده می‌شوند.',
    rivalsNote: 'کارخانه‌های رقیب برای مقایسه نمایش داده می‌شوند. امتیازات شما روی این دستگاه ذخیره می‌شود.',
    emptyNote: 'هنوز امتیازی در این بازه ثبت نشده است.',
    playAgain: 'بازی دوباره',
    playerDefaultName: 'تیم گیمین',
  },
  gameOver: {
    title: 'پایان بازی',
    finalScore: 'امتیاز نهایی',
    cashLabel: 'پول باقی‌مانده',
    investedLabel: 'هزینه ارتقاها',
    lossReasonTitle: 'علت توقف خط تولید',
    waves: 'روزها',
    orders: 'سفارش‌ها',
    rank: 'رتبه',
    teamNameLabel: 'نام و نام خانوادگی / نام تیم',
    phoneLabel: 'شماره تماس',
    credsTitle: 'ثبت امتیاز در جدول',
    credsNote: 'برای ذخیرهٔ امتیاز در جدول، نام و شماره تماس را وارد کنید.',
    teamNamePlaceholder: 'مثلاً علی رضایی / تیم گیمین',
    teamNameError: 'لطفاً نام خود یا نام تیم را وارد کنید.',
    phonePlaceholder: '09123456789',
    phoneError: 'شماره موبایل ۱۱ رقمی با 09 وارد کنید (مثلاً 09123456789).',
    universityLabel: 'دانشگاه (اختیاری)',
    majorLabel: 'رشته (اختیاری)',
    selectOptional: 'انتخاب کنید (اختیاری)',
    otherOption: 'سایر...',
    universityOtherPlaceholder: 'نام دانشگاه را وارد کنید...',
    majorOtherPlaceholder: 'نام رشته را وارد کنید...',
    saveScore: 'ثبت امتیاز',
    saveName: 'ذخیره',
    savedName: 'ذخیره شد',
    playAgain: 'بازی دوباره',
    viewLeaderboard: 'مشاهده جدول',
    home: 'خانه',
  },
};

export function getStationName(index: StationIndex): string {
  return STRINGS.stations[index];
}

const decimalFormatter = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 1,
});

export function formatMoney(amount: number): string {
  return '$' + Math.max(0, Math.round(amount)).toLocaleString('en-US');
}

export function formatDecimal(value: number): string {
  return decimalFormatter.format(value);
}
