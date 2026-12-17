// Only the seed and the two self-reported quick results travel in an invitation.
export interface Target {
  seed: number;
  waves: number;
  orders: number;
}
export interface QuickScore extends Target {
  mode: 'quick';
  money: number;
  date: number;
}

const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const version = 2 ** 44;
const isCount = (n: number) => Number.isSafeInteger(n) && n >= 0;
const isSeed = (n: number) => isCount(n) && n < 2 ** 32;

const isTarget = (r: Target) =>
  r && isSeed(r.seed) && isCount(r.waves) && r.waves <= 3 && isCount(r.orders) && r.orders <= 255;

// Multiplication by x modulo x⁵ + x² + 1 detects single-character errors
// and transposed characters. Friend scores are still self-reported.
function checksum(text: string) {
  let check = 0;
  for (const ch of text) {
    check ^= alphabet.indexOf(ch);
    check = (check << 1) ^ (check & 16 ? 0x25 : 0);
  }
  return alphabet[check];
}

export function code(r: Target) {
  if (!isTarget(r)) return '';
  // 45 bits: version marker 100, 32 for the seed, 2 for cleared waves, 8 for cans.
  // Use arithmetic here because JS bitwise operations would truncate the seed.
  let value = version + r.seed * 1024 + r.waves * 256 + r.orders;
  let data = '';
  for (let i = 0; i < 9; ++i) {
    data = alphabet[value % 32] + data;
    value = Math.floor(value / 32);
  }
  return data.slice(0, 5) + '-' + data.slice(5) + checksum(data);
}

export function parse(raw: string): Target | null {
  if (typeof raw !== 'string') return null;
  // Accept pasted Persian or Arabic-Indic digits even on a Latin keyboard.
  const text = raw
    .toUpperCase()
    .replace(/[\u06f0-\u06f9\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) & 15))
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  // Only G, H, J or K can start a v1 code. Accept a link or a pasted message.
  const pattern =
    /(?:^|[^A-Z0-9])([GHJK][0-9A-HJKMNP-TV-Z]{4})[-\s‐‑–—]?([0-9A-HJKMNP-TV-Z]{5})(?![A-Z0-9])/g;
  let target: number | null = null;
  for (const match of text.matchAll(pattern)) {
    const data = match[1] + match[2].slice(0, 4);
    if (checksum(data) !== match[2][4]) continue;
    let value = 0;
    for (const ch of data) value = value * 32 + alphabet.indexOf(ch);
    if (target !== null && target !== value) return null;
    target = value;
  }
  if (target === null) return null;
  const value = target - version;
  return { seed: Math.floor(value / 1024), waves: Math.floor(value / 256) % 4, orders: value % 256 };
}

function playLink(urlString: string, token: string) {
  let url;
  try {
    url = new URL(urlString);
  } catch {
    return '';
  }
  const host = url.hostname.replace(/\.$/, '');
  // Keep local paths, credentials, private hosts and query parameters out of invites.
  if (
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    !host.includes('.') ||
    /\.(localhost|local|lan|home|internal|invalid|test|onion|home\.arpa)$/.test(host) ||
    /^(0|10|127|169\.254|172\.(1[6-9]|2\d|3[01])|192\.168|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(
      host,
    )
  ) {
    return '';
  }
  return url.origin + url.pathname + '#c=' + token;
}

export function invite(record: Target, urlString: string) {
  const token = code(record);
  if (!token) return '';
  const fa = (n: number) => n.toLocaleString('fa-IR');
  const result = record.waves ? `${fa(record.waves)} دور رو رد کردم و` : 'همون دور اول کم آوردم، ولی';
  const message = `تو کارخونهٔ رُبی ${result} ${fa(record.orders)} قوطی رب فرستادم! 🍅\nببینم رکوردم رو می‌زنی؟\nکد چالش\n${token}`;
  const link = playLink(urlString, token);
  return link ? message + '\n' + link : message;
}

export function compare(a: Target, b: Target) {
  return b.waves - a.waves || b.orders - a.orders;
}

const key = 'robi-scores-v1-quick';
let memory: QuickScore[] = [];
let unsaved = false;

function readScores(): QuickScore[] {
  if (!unsaved) {
    try {
      const rows: unknown = JSON.parse(localStorage.getItem(key) || '[]');
      if (Array.isArray(rows))
        memory = rows
          .filter(
            (r) =>
              r?.mode === 'quick' &&
              isTarget(r) &&
              isCount(r.money) &&
              isCount(r.date) &&
              r.date <= 8.64e15,
          )
          .slice(0, 50);
    } catch {
      /* Remain playable even in private browsing. */
    }
  }
  return memory;
}

export function scores(period: 'today' | 'week' | 'all' = 'all') {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  if (period === 'week') start.setDate(start.getDate() - ((start.getDay() + 1) % 7));
  return readScores()
    .filter((r) => period === 'all' || (r.date >= start.getTime() && r.date < end.getTime()))
    .sort((a, b) => compare(a, b) || a.date - b.date);
}

export function saveQuick(record: QuickScore) {
  const previous = scores()[0];
  memory = [record, ...readScores()].slice(0, 50);
  try {
    localStorage.setItem(key, JSON.stringify(memory));
    unsaved = false;
  } catch {
    unsaved = true;
  }
  return {
    record,
    stored: !unsaved,
    personal: !!previous && compare(record, previous) < 0,
    best: scores()[0] ?? record,
  };
}
