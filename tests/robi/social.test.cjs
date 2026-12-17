'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const social = require('../../public/robi/social.js');
const target = { seed: 1, waves: 3, orders: 22 };
const quick = { mode: 'quick', ...target, money: 84, date: Date.now() };
const survival = { ...quick, mode: 'survival', waves: 12 };

// Isolate the in-memory fallback as well as the browser storage for each test.
function withStorage(t, storage) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  });
  delete require.cache[require.resolve('../../public/robi/social.js')];
  return require('../../public/robi/social.js');
}

function memoryStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.get(key) ?? null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
  };
}

test('challenge v1 round trips every wave count and all 32 seed bits', () => {
  assert.equal(social.code(quick), 'G0000-01RPJ');
  for (const seed of [0, 1, 0x7fffffff, 0x80000000, 0xffffffff, social.seed()]) {
    for (let waves = 0; waves <= 3; ++waves) {
      for (const orders of [0, 7, 24, 255]) {
        const input = { seed, waves, orders };
        assert.deepEqual(social.parse(social.code(input)), input);
      }
    }
  }
});

test('accept a whole Persian invitation, URL, hash, phone punctuation and digit sets', () => {
  const message = social.invite(quick, 'https://game.example.org/factory/?a=1#old');
  const link = 'https://game.example.org/factory/#c=G0000-01RPJ';
  assert.match(message, /۲۲ قوطی/);
  assert.match(message, /۳ دور/);
  assert.ok(message.endsWith(link));
  const arabic = 'کد من «\u2066g\u0660\u0660\u0660\u0660 \u0660\u0661rpj\u2069»';
  for (const input of [message, link, '#c=g000001rpj', ' G۰۰۰۰–۰۱RPJ ', arabic]) {
    assert.deepEqual(social.parse(input), target);
  }
});

test('only include a playable public web link when a host is available', () => {
  for (const url of [
    undefined,
    'not a URL',
    'file:///F:/Notes/Robi/index.html',
    'http://localhost:4000/',
    'https://my.localhost/',
    'http://127.0.0.1/',
    'http://[::1]/',
    'http://192.168.1.1/',
    'http://10.0.0.1/',
    'http://172.30.1.10/',
    'https://user:pass@game.example.org/',
  ]) {
    const message = social.invite(quick, url);
    assert.ok(message.endsWith(social.code(quick)));
    assert.deepEqual(social.parse(message), target);
  }
  assert.equal(social.invite(survival), '');
});

test('reject invalid, ambiguous or corrupted codes, including swapped symbols', () => {
  const token = social.code({ ...target, seed: 0x12345678 }).replace('-', '');
  for (let i = 0; i < token.length; ++i) {
    for (const ch of '0123456789ABCDEFGHJKMNPQRSTVWXYZ') {
      if (token[i] !== ch) assert.equal(social.parse(token.slice(0, i) + ch + token.slice(i + 1)), null);
    }
    for (let j = i + 1; j < token.length; ++j) {
      if (token[i] === token[j]) continue;
      const other = [...token];
      [other[i], other[j]] = [other[j], other[i]];
      assert.equal(social.parse(other.join('')), null);
    }
  }
  for (const raw of [
    null,
    {},
    '',
    token + '0',
    token.slice(1),
    'g!000-01rpj',
    token + ' ' + social.code(target),
  ]) {
    assert.equal(social.parse(raw), null);
  }
  for (const error of [
    { seed: -1 },
    { seed: 2 ** 32 },
    { waves: 4 },
    { orders: 3.4 },
    { orders: 256 },
  ]) {
    assert.equal(social.code({ ...target, ...error }), '');
  }
});

test('rank quick runs by waves then orders, survival by money then waves, with true ties', () => {
  assert.ok(social.compare(quick, { ...quick, orders: 27, waves: 2 }) < 0);
  assert.ok(social.compare(target, { ...target, orders: 23 }) > 0);
  assert.equal(social.compare(quick, { ...quick, money: 9999, date: 2 }), 0);
  assert.ok(social.compare(survival, { ...survival, money: 100, waves: 1 }) > 0);
  assert.ok(social.compare(survival, { ...survival, waves: 11 }) < 0);
  assert.equal(social.compare(survival, { ...survival, orders: 9999 }), 0);
});

test('retain the newest 50 results per mode, rank the survivors and persist independent snapshots', (t) => {
  const storage = memoryStorage();
  const s = withStorage(t, storage);
  for (let i = 0; i < 55; ++i) {
    assert.ok(s.save({ ...quick, orders: 80 - i, date: i }));
    assert.ok(s.save({ ...survival, money: i, date: i }));
  }
  delete require.cache[require.resolve('../../public/robi/social.js')];
  const loaded = require('../../public/robi/social.js');
  assert.equal(loaded.scores('quick').length, 50);
  assert.equal(loaded.scores('quick')[0].orders, 75);
  assert.equal(loaded.scores('survival').length, 50);
  assert.equal(loaded.scores('survival')[0].money, 54);
});

test('local midnight, Monday and the previous week fall into the right periods', (t) => {
  const s = withStorage(t, memoryStorage());
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  const today = day.getTime();
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  const monday = day.getTime();
  const days = [...new Set([today, monday, monday - 1])];
  for (const date of days) s.save({ ...quick, date });
  assert.deepEqual(
    s.scores('quick', 'today').map((r) => r.date),
    [today],
  );
  assert.deepEqual(
    s.scores('quick', 'week').map((r) => r.date),
    [...new Set([monday, today])],
  );
  assert.equal(s.scores('quick').length, days.length);
});

test('discard malformed records, recover from corrupt data and keep playing if writes are blocked', (t) => {
  const storage = memoryStorage();
  const s = withStorage(t, storage);
  storage.setItem('robi-scores-v1-quick', '[invalid');
  assert.deepEqual(s.scores('quick'), []);
  storage.setItem(
    'robi-scores-v1-quick',
    JSON.stringify([null, survival, { ...quick, date: -1 }, quick]),
  );
  assert.deepEqual(s.scores('quick'), [quick]);
  const write = storage.setItem;
  storage.setItem = () => {
    throw new Error('storage quota');
  };
  assert.equal(s.save({ ...quick, orders: 23 }), false);
  s.scores('quick')[0].orders = 88;
  assert.equal(s.scores('quick')[0].orders, 23);
  storage.setItem = write;
  assert.equal(s.save({ ...quick, orders: 24 }), true);
  assert.equal(s.scores('quick').length, 3);
  assert.equal(s.save(null), false);
});

test('allow repeated runs when localStorage is unavailable', (t) => {
  const s = withStorage(t, undefined);
  assert.equal(s.save(quick), false);
  assert.equal(s.save(quick), false);
  assert.deepEqual(s.scores('quick'), [quick, quick]);
  assert.deepEqual(s.scores('survival'), []);
});

test('replay an invitation with matching offers and decisions in the game engine', () => {
  const factory = require('../../public/robi/engine.js');
  function play(seed) {
    const s = factory.create('quick', seed);
    const shops = [];
    for (let i = 0; i < 3; ++i) {
      factory.toggle(s, 0);
      while (s.phase === 'playing') {
        if (s.timeLeft === s.duration - 2) factory.toggle(s, 3);
        factory.tick(s);
      }
      if (s.phase === 'shop') {
        shops.push(s.offers);
        assert.ok(factory.buy(s, [], 2));
      }
    }
    assert.equal(s.phase, 'won');
    return { score: { seed, waves: s.wave, orders: s.totalOrders }, shops };
  }
  const first = play(0x9e3779b9);
  const challenge = social.parse(social.invite(first.score));
  assert.deepEqual(challenge, first.score);
  assert.deepEqual(play(challenge.seed), first);
});
