import type { StationIndex } from '../core/types';

const formatter = new Intl.NumberFormat('fa-IR');
export const fa = (n: number) => formatter.format(n);
export const stationNames = ['گوجه', 'دیگ پخت', 'قوطی‌زن', 'وانت'] as const;

const introKey = 'robi-first-shift';
let seenThisSession = false;

export function firstShift(): boolean {
  if (seenThisSession) return false;
  try {
    return localStorage.getItem(introKey) !== 'yes';
  } catch {
    return true;
  }
}

export function rememberShift() {
  seenThisSession = true;
  try {
    localStorage.setItem(introKey, 'yes');
  } catch {
    // The session flag still skips the introduction on replay.
  }
}

interface Hint {
  line: string;
  mood: 'point' | 'happy' | 'panic' | 'joy';
  station?: StationIndex;
}

interface Context {
  waiting: boolean;
  intro: boolean;
  wave: number;
  age: number;
  seconds: number;
  queue: number;
  delivered: number;
  quota: number;
  bonus: number;
  slots: number;
  powered: ReadonlySet<StationIndex>;
}

const backups: readonly Hint[] = [
  { line: 'گوجه‌ها صف کشیدن. دیگ رو تندتر کن!', mood: 'point', station: 1 },
  { line: 'دیگ پُره! بزن روی قوطی‌زن.', mood: 'point', station: 2 },
  { line: 'قوطی‌ها رو دستمون مونده! بزن روی وانت.', mood: 'point', station: 3 },
];

const poweredLines = [
  'گوجه‌ها سرازیر شدن!',
  'دیگ داره تندتر می‌جوشه!',
  'قوطی‌زن دور گرفت!',
  'وانت گاز داد!',
];

export function gameHint(c: Context): Hint {
  if (c.waiting) {
    if (c.intro) {
      return { line: 'من رُبی‌ام! بزن روی گوجه‌ها تا راه بیفتیم.', mood: 'point', station: 0 };
    }
    if (c.slots > 1) {
      return { line: `این دور می‌تونی ${fa(c.slots)} دستگاه رو با هم تندتر کنی!`, mood: 'point' };
    }
    return { line: 'برای شروع بزن روی دستگاهی که می‌خوای تندتر کار کنه.', mood: 'point' };
  }

  const left = c.quota - c.delivered;
  if (left <= 0) {
    if (c.wave === 1 && c.delivered >= 7) {
      return { line: `${fa(c.delivered)} تا! یکی دیگه هم جا شد!`, mood: 'joy' };
    }
    return { line: `سفارش جور شد! از اینجا به بعد، قوطی‌ای ${fa(c.bonus)} سکه.`, mood: 'joy' };
  }
  if (c.seconds <= 4) {
    return {
      line: left === 1 ? 'فقط یه قوطی مونده! می‌رسونیمش؟' : `${fa(left)} قوطی مونده، وقت کمه!`,
      mood: 'panic',
    };
  }
  if (c.powered.size === 0) {
    return { line: 'خب، حالا کدوم رو تندتر کنیم؟', mood: 'point' };
  }
  if (c.intro) {
    if (c.age < 3) {
      return { line: `${fa(c.quota)} قوطی سفارش داریم. می‌رسیم ۷ تا بفرستیم؟`, mood: 'happy' };
    }
    if (c.age < 9) {
      return { line: 'روی هر دستگاه بزنی، سرعتش دو برابر می‌شه.', mood: 'point' };
    }
    if (!c.powered.has(3)) {
      return {
        line: c.queue === 0 ? 'گوجه بسه! حالا بزن روی وانت.' : 'بزن روی وانت تا سفارش زودتر برسه!',
        mood: 'point',
        station: 3,
      };
    }
    return { line: 'وانت گاز داد! به ۷ تا می‌رسیم؟', mood: 'happy' };
  }
  if (c.queue >= 0 && c.age >= 4) return backups[c.queue];
  if (left === 1) return { line: 'یه قوطی دیگه و سفارش تکمیله!', mood: 'happy' };
  if (c.slots > c.powered.size)
    return { line: 'هنوز برق داریم! یه دستگاه دیگه رو هم تندتر کن.', mood: 'point' };
  const latest = Array.from(c.powered).at(-1)!;
  return { line: `${poweredLines[latest]} ${fa(left)} قوطی دیگه مونده.`, mood: 'happy' };
}
