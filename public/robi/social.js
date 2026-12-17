// Quick challenges travel in the invitation itself. No accounts or server required.
(function (root) {
  'use strict';

  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const version = 2 ** 44;
  const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
  const isSeed = (n) => isCount(n) && n < 2 ** 32;
  const isMode = (mode) => mode === 'quick' || mode === 'survival';
  const isTarget = (r) =>
    r && isSeed(r.seed) && isCount(r.waves) && r.waves <= 3 && isCount(r.orders) && r.orders <= 255;

  function seed() {
    if (root.crypto?.getRandomValues) return root.crypto.getRandomValues(new Uint32Array(1))[0];
    return Math.floor(Math.random() * 2 ** 32);
  }

  // Multiplication by x modulo x⁵ + x² + 1 detects single-character errors
  // and transposed characters. Friend scores are still self-reported.
  function checksum(text) {
    let check = 0;
    for (const ch of text) {
      check ^= alphabet.indexOf(ch);
      check = (check << 1) ^ (check & 16 ? 0x25 : 0);
    }
    return alphabet[check];
  }

  function code(r) {
    if (!isTarget(r) || (r.mode !== undefined && r.mode !== 'quick')) return '';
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

  function parse(raw) {
    if (typeof raw !== 'string') return null;
    // Accept pasted Persian or Arabic-Indic digits even on a Latin keyboard.
    const text = raw
      .toUpperCase()
      .replace(/[\u06f0-\u06f9\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) & 15))
      .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
    // Only G, H, J or K can start a v1 code. Accept a link or a pasted message.
    const pattern =
      /(?:^|[^A-Z0-9])([GHJK][0-9A-HJKMNP-TV-Z]{4})[-\s‐‑–—]?([0-9A-HJKMNP-TV-Z]{5})(?![A-Z0-9])/g;
    let target = null;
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

  function playLink(urlString, token) {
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

  function invite(record, urlString) {
    const token = code(record);
    if (!token) return '';
    const fa = (n) => n.toLocaleString('fa-IR');
    const result = record.waves ? `و ${fa(record.waves)} دور رو بردم` : 'ولی همون دور اول کم آوردم';
    const message = `تو کارخونهٔ رُبی ${fa(record.orders)} قوطی رب فرستادم ${result}! 🍅\nبا همین سفارش‌ها رکوردم رو می‌زنی؟\nکد چالش\n${token}`;
    const link = playLink(urlString, token);
    return link ? message + '\n' + link : message;
  }

  function compare(a, b) {
    return a.mode === 'survival' || b.mode === 'survival'
      ? b.money - a.money || b.waves - a.waves
      : b.waves - a.waves || b.orders - a.orders;
  }

  const key = (mode) => 'robi-scores-v1-' + mode;
  const memory = new Map();
  const unsaved = new Set();
  function valid(r, mode) {
    return (
      r &&
      r.mode === mode &&
      isMode(mode) &&
      isSeed(r.seed) &&
      isCount(r.money) &&
      isCount(r.waves) &&
      isCount(r.orders) &&
      isCount(r.date) &&
      r.date <= 8.64e15 &&
      (mode !== 'quick' || isTarget(r))
    );
  }
  function clean({ mode, seed, waves, orders, money, date }) {
    return { mode, seed, waves, orders, money, date };
  }
  const newest = (rows) => rows.sort((a, b) => b.date - a.date).slice(0, 50);

  function read(mode) {
    if (!unsaved.has(mode)) {
      try {
        const rows = JSON.parse(root.localStorage.getItem(key(mode)));
        if (Array.isArray(rows)) memory.set(mode, newest(rows.filter((r) => valid(r, mode)).map(clean)));
        else memory.delete(mode);
      } catch {
        /* Use the last known good scores if storage is blocked or corrupt. */
      }
    }
    return memory.get(mode) || [];
  }

  function save(record) {
    if (!valid(record, record?.mode)) return false;
    const { mode } = record;
    const rows = newest([clean(record), ...read(mode)]);
    memory.set(mode, rows);
    try {
      root.localStorage.setItem(key(mode), JSON.stringify(rows));
      unsaved.delete(mode);
      return true;
    } catch {
      unsaved.add(mode);
      return false;
    }
  }

  function scores(mode, period = 'all') {
    if (!isMode(mode)) return [];
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    if (period === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return read(mode)
      .filter((r) => period === 'all' || (r.date >= start && r.date < end))
      .map(clean)
      .sort((a, b) => compare(a, b) || a.date - b.date);
  }

  root.RobiSocial = Object.freeze({ seed, code, parse, invite, compare, save, scores });
  if (typeof module !== 'undefined' && module.exports) module.exports = root.RobiSocial;
})(globalThis);
