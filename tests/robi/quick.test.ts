import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as social from '../../src/ports/challenges';
import { DEFAULT_CONFIG } from '../../src/config/gameConfig';
import { createDemandModel } from '../../src/core/demandModel';
import { confirmShopPurchase } from '../../src/core/economy';
import {
  createRunState,
  createWaveState,
  didWavePass,
  stepSimulation,
  toggleOverclock,
} from '../../src/core/simulation';
import { quickShop, QUICK_WAVES } from '../../src/core/quick';
import { gameHint } from '../../src/ui/gameHints';

const target = { seed: 1, waves: 3, orders: 22 };
const quick: social.QuickScore = { mode: 'quick', ...target, money: 84, date: Date.now() };

test('challenge v1 round trips every wave count and all 32 seed bits', () => {
  assert.equal(social.code(quick), 'G0000-01RPJ');
  for (const seed of [0, 1, 0x7fffffff, 0x80000000, 0xffffffff, 12]) {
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

test('seed 12 reproduces a 24-can win in the event simulation', () => {
  let run = createRunState();
  const demand = createDemandModel(DEFAULT_CONFIG);
  for (let i = 0; i < QUICK_WAVES; i++) {
    const wave = createWaveState(run, demand.getQuota(run.wave));
    toggleOverclock(run, 0);
    for (let tick = 0; tick < 2000; tick++) {
      if (tick === 120) toggleOverclock(run, 3);
      if (stepSimulation(run, wave).waveEnded) break;
    }
    assert.ok(didWavePass(wave));
    assert.deepEqual(
      [wave.quota, wave.delivered, run.money],
      [
        [5, 7, 68],
        [6, 8, 67],
        [7, 9, 67],
      ][i],
    );
    if (i + 1 < QUICK_WAVES) {
      const next = confirmShopPurchase(run, { ...quickShop(run, 12), seconds: i === 0 ? 3 : 2 });
      assert.ok(next);
      run = next;
    }
  }
  assert.equal(run.totalOrders, 24);
  assert.equal(social.code({ seed: 12, waves: run.wave, orders: run.totalOrders }), 'G0000-0CRR9');
});

test('quick draws depend on seed and wave, with one common option even on an expensive roll', () => {
  for (let seed = 0; seed < 256; seed++) {
    const run = createRunState();
    run.wave = 2;
    const draw = () => quickShop(run, seed).offers.filter((o) => o.type !== 'output').map((o) => [o.stationIndex, o.rarity.id]);
    const first = draw();
    assert.ok(first.some(([, id]) => id === 'common'));
    run.levels[1] = 4;
    assert.deepEqual(draw(), first);
  }
});

test('Robi responds to the queue, the deadline and a completed order', () => {
  const c = {
    waiting: false,
    intro: false,
    wave: 2,
    age: 8,
    seconds: 12,
    queue: 2,
    delivered: 3,
    quota: 6,
    bonus: 9,
    slots: 1,
    powered: new Set([0 as const]),
  };
  assert.equal(gameHint(c).station, 3);
  assert.equal(gameHint({ ...c, seconds: 3 }).mood, 'panic');
  assert.equal(gameHint({ ...c, delivered: 6 }).mood, 'joy');
});

test('a cleared wave outranks a partial wave and money never breaks a tie', () => {
  assert.ok(social.compare(quick, { ...target, waves: 2, orders: 23 }) < 0);
  assert.ok(social.compare(quick, { ...target, orders: 23 }) > 0);
  assert.equal(social.compare(quick, target), 0);
});

test('quick history ignores malformed entries, caps at 50, and falls back to memory', (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  let raw = JSON.stringify([null, { ...quick, mode: 'survival' }, { ...quick, orders: -5 }]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => raw,
      setItem: (_: string, value: string) => {
        raw = value;
      },
    },
  });
  assert.equal(social.scores().length, 0);
  for (let date = 1; date <= 55; date++) social.saveQuick({ ...quick, date });
  assert.equal(social.scores().length, 50);
  assert.equal(social.scores()[0].date, 6);
  Object.defineProperty(globalThis, 'localStorage', {
    get() {
      throw new Error('storage unavailable');
    },
  });
  const result = social.saveQuick({ ...quick, orders: 24 });
  assert.equal(result.stored, false);
  assert.equal(result.personal, true);
  assert.equal(social.scores()[0].orders, 24);
});
