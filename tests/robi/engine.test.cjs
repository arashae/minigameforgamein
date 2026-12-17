'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../../public/robi/engine.js');

function advance(s, ticks) {
  const deliveries = [];
  for (let i = 1; i <= ticks; i++) {
    const before = s.delivered;
    F.tick(s);
    if (before !== s.delivered) deliveries.push(i / 60);
  }
  return deliveries;
}

function finish(s) {
  return advance(s, Math.round(s.timeLeft * 60));
}

// Shop fixtures isolate rolls and spending from play style.
function openShop(s) {
  s.timeLeft = F.step;
  s.delivered = s.quota;
  F.tick(s);
  assert.equal(s.phase, 'shop');
}

test('cycle, time, slot and throughput formulas', () => {
  assert.equal(globalThis.Factory, F);
  assert.equal(F.step, 1 / 60);
  assert.deepEqual(
    [F.cycle(0, 1), F.cycle(0, 3), F.cycle(1, 5), F.cycle(3, 8)].map((n) => +n.toFixed(4)),
    [2, 1.2168, 0.8143, 0.4216],
  );
  assert.deepEqual([0, 1, 2, 3, 4].map(F.timePrice), [15, 18, 22, 27, 33]);
  assert.deepEqual([1, 9, 10, 19, 20, 29, 30].map(F.slots), [1, 1, 2, 2, 3, 3, 4]);
  assert.ok(Math.abs(F.modelRate([1, 1, 1, 1], 1) - 0.5814) < 0.0001);
  // At four charges the slowest machine's doubled rate is the binding limit.
  assert.ok(Math.abs(F.modelRate([8, 8, 8, 8], 30) - 2 / F.cycle(3, 8)) < 1e-9);
});

test('all reference quotas and model deliveries, including repeated lookups', () => {
  const vectors = [
    [1, 5, 9],
    [2, 6, 11],
    [3, 7, 13],
    [5, 10, 18],
    [10, 27, 42],
    [15, 54, 75],
    [20, 109, 136],
    [25, 151, 173],
    [30, 195, 205],
    [31, 202, 209],
    [32, 205, 209],
    [33, 213, 214],
    [34, 214, 214],
    [40, 223, 223],
  ];
  for (const [wave, quota, max] of vectors.reverse()) {
    assert.equal(F.demand(wave), quota);
    assert.equal(F.maxCans(wave), max);
  }
  for (let wave = 2; wave <= 40; wave++) {
    assert.ok(F.demand(wave - 1) <= F.demand(wave));
    assert.ok(F.demand(wave) <= F.maxCans(wave));
  }
});

test('the design document’s synthetic skill distribution stays within tolerance', () => {
  const thresholds = Array.from({ length: 40 }, (_, i) => F.demand(i + 1) / F.maxCans(i + 1));
  const count = 200000;
  let seed = 13,
    total = 0,
    squares = 0;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < count; ) {
    const z = Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
    const skill = F.config.skillMean + z * F.config.skillSd;
    if (skill < 0 || skill > 1) continue;
    let passed = 0;
    while (passed < thresholds.length && skill >= thresholds[passed]) passed++;
    total += passed;
    squares += passed * passed;
    i++;
  }
  const mean = total / count;
  const sd = Math.sqrt(squares / count - mean * mean);
  assert.ok(Math.abs(mean - 20) <= 1);
  assert.ok(Math.abs(sd - 5) <= 0.7);
});

test('initial 20 seconds with and without a truck boost', () => {
  const idle = F.create('quick', 0);
  assert.deepEqual(finish(idle), [8.6, 11, 13.4, 15.8, 18.2]);
  assert.deepEqual([idle.phase, idle.money, idle.totalEarned], ['shop', 50, 30]);
  const fast = F.create('quick', 0xffffffff);
  assert.equal(F.toggle(fast, 3), true);
  assert.deepEqual(finish(fast), [7.4, 9.6, 11.8, 14, 16.2, 18.4]);
  assert.deepEqual([fast.phase, fast.money, fast.totalOrders], ['shop', 59, 6]);
  assert.equal(fast.seed, 0xffffffff);
});

test('one tap moves the boost without resetting jobs, even at a full queue', () => {
  for (const switchTime of [2, 5.2, 9, 18]) {
    const s = F.create('quick', 123);
    F.toggle(s, 0);
    advance(s, switchTime * 60);
    if (switchTime === 9) assert.equal(s.buffers[0], 5);
    const before = structuredClone(s.stations);
    assert.equal(F.toggle(s, 3), true);
    assert.deepEqual([...s.overclocks], [3]);
    assert.deepEqual(s.stations, before);
    finish(s);
    assert.deepEqual([s.money, s.delivered, s.totalEarned], [68, 7, 48]);
  }
});

test('late first taps and the last tick of the shift', () => {
  for (const [delayTicks, expected] of [
    [0, 7],
    [48, 7],
    [49, 6],
    [60, 6],
  ]) {
    const s = F.create('quick', 1);
    advance(s, delayTicks);
    F.toggle(s, 0);
    advance(s, 120 - delayTicks);
    F.toggle(s, 3);
    finish(s);
    assert.equal(s.delivered, expected);
  }
  for (const [delayTicks, expected] of [
    [1164, 6],
    [1165, 5],
  ]) {
    const s = F.create('quick', 1);
    advance(s, delayTicks);
    F.toggle(s, 3);
    finish(s);
    assert.equal(s.delivered, expected);
    const end = structuredClone(s);
    assert.equal(F.toggle(s, 3), false);
    advance(s, 60);
    assert.deepEqual(s, end);
  }
});

test('multiple slots never evict a boost without an explicit release', () => {
  const s = F.create('survival', 3);
  s.wave = 10;
  for (const i of [-1, 4, 2.5, '1', null]) assert.equal(F.toggle(s, i), false);
  assert.ok(F.toggle(s, 0) && F.toggle(s, 1));
  assert.equal(F.toggle(s, 2), false);
  assert.deepEqual([...s.overclocks], [0, 1]);
  assert.ok(F.toggle(s, 0) && F.toggle(s, 2));
  assert.deepEqual([...s.overclocks], [1, 2]);
});

test('a blocked line stops starting upstream jobs', () => {
  const s = F.create('survival', 5);
  s.levels = [8, 8, 8, 1];
  advance(s, 600);
  assert.deepEqual(s.buffers, [5, 5, 5]);
  assert.deepEqual(
    s.stations.map((st) => st.busy),
    [false, false, false, true],
  );
  advance(s, 50);
  assert.deepEqual(s.buffers, [4, 4, 4]);
  assert.ok(s.stations.every((st) => st.busy));
});

test('items are conserved under changing levels, slot counts and inputs', () => {
  for (let k = 0; k < 16; k++) {
    const s = F.create('survival', k);
    s.wave = 1 + 10 * (k % 4);
    s.levels = s.levels.map((_, i) => 1 + ((k * (i + 1) + i * 3) % 8));
    let started = 0;
    for (let t = 0; t < 1200; t++) {
      if (t % 37 === 0) F.toggle(s, (k + t) % 4);
      const active = s.stations[0].busy;
      F.tick(s);
      if (!active && s.stations[0].busy) started++;
      const inFlight = s.stations.filter((st) => st.busy).length;
      const queued = s.buffers.reduce((sum, n) => sum + n, 0);
      assert.equal(started, inFlight + queued + s.delivered);
      assert.ok(s.buffers.every((n) => n >= 0 && n <= 5));
      assert.ok(s.overclocks.size <= F.slots(s.wave));
    }
  }
});

test('shop rejects invalid purchases atomically and resets all work on success', () => {
  const s = F.create('quick', 12345);
  F.toggle(s, 0);
  finish(s);
  const common = s.offers.findIndex((x) => x.rarity === 'common');
  const index = s.offers[common].stationIndex;
  assert.equal(F.purchaseCost(s, [common], 1), 45);
  assert.equal(F.purchaseCost(s, [], 5), 115);
  s.money = 44;
  const snapshot = structuredClone(s);
  for (const [indices, seconds] of [
    [[common], 1],
    [[common, common], 0],
    [[3], 0],
    [[-1], 0],
    [[0.5], 0],
    [null, 0],
    [[], -1],
    [[], 0.2],
    [[], 1000],
  ]) {
    assert.equal(F.buy(s, indices, seconds), false);
    assert.deepEqual(s, snapshot);
  }
  s.money = 45;
  assert.ok(F.buy(s, [common], 1));
  assert.deepEqual([s.phase, s.wave, s.quota, s.money, s.duration], ['playing', 2, 6, 0, 21]);
  assert.equal(s.levels[index], 2);
  assert.deepEqual(s.buffers, [0, 0, 0]);
  assert.equal(s.overclocks.size, 0);
  assert.ok(s.stations.every((st) => !st.busy && st.progress === 0));
  assert.equal(F.buy(s, [], 0), false);
});

test('quick challenges keep the same shop rolls across different purchases', () => {
  const signature = (s) => s.offers.map((o) => [o.stationIndex, o.rarity]);
  const seen = new Set();
  for (let seed = 0; seed < 256; seed++) {
    const a = F.create('quick', seed),
      b = F.create('quick', seed);
    openShop(a);
    openShop(b);
    assert.deepEqual(a.offers, b.offers);
    seen.add(JSON.stringify(signature(a)));
    const common = a.offers.findIndex((o) => o.rarity === 'common');
    assert.ok(common >= 0);
    a.money = 30;
    assert.ok(F.buy(a, [common], 0));
    assert.ok(F.buy(b, [], 0));
    openShop(a);
    openShop(b);
    assert.deepEqual(signature(a), signature(b));
    assert.equal(new Set(a.offers.map((o) => o.stationIndex)).size, 3);
    assert.ok(a.offers.some((o) => o.rarity === 'common'));
  }
  assert.ok(seen.size > 64);
});

test('seed, price and clamp regression examples', () => {
  const s = F.create('quick', 12345);
  openShop(s);
  assert.deepEqual(
    s.offers.map((o) => [o.stationIndex, o.rarity, o.price]),
    [
      [0, 'common', 30],
      [3, 'rare', 75],
      [1, 'common', 30],
    ],
  );
  s.money = 60;
  assert.ok(F.buy(s, [0, 2], 0));
  openShop(s);
  assert.deepEqual(
    s.offers.map((o) => [o.stationIndex, o.rarity, o.price]),
    [
      [1, 'rare', 120],
      [3, 'common', 30],
      [0, 'common', 50],
    ],
  );
  const high = F.create('survival', 3);
  high.levels = [7, 8, 8, 8];
  openShop(high);
  assert.deepEqual(high.offers, [{ stationIndex: 0, rarity: 'rare', levelsGained: 1, price: 630 }]);
  high.money = 630;
  assert.ok(F.buy(high, [0], 0));
  openShop(high);
  assert.deepEqual(high.offers, []);
});

test('three genuine waves finish quick play and leave survival open', () => {
  for (const mode of ['quick', 'survival']) {
    const s = F.create(mode, 12);
    for (const [count, seconds] of [
      [7, 3],
      [8, 2],
      [9, 0],
    ]) {
      F.toggle(s, 0);
      advance(s, 120);
      F.toggle(s, 3);
      finish(s);
      assert.equal(s.delivered, count);
      if (seconds) assert.ok(F.buy(s, [], seconds));
    }
    assert.deepEqual([s.totalOrders, s.totalEarned, s.money], [24, 162, 67]);
    if (mode === 'quick') {
      assert.equal(s.phase, 'won');
      assert.equal(F.buy(s, [], 0), false);
      assert.deepEqual(s.offers, []);
    } else {
      assert.ok(F.buy(s, [], 0));
      assert.deepEqual([s.wave, s.phase, s.duration], [4, 'playing', 25]);
    }
  }
});

test('missing a quota ends either mode immediately at expiry', () => {
  for (const mode of ['quick', 'survival']) {
    const s = F.create(mode, 4);
    finish(s);
    assert.ok(F.buy(s, [], 0));
    finish(s);
    assert.deepEqual([s.phase, s.wave, s.delivered, s.quota, s.totalOrders], ['lost', 2, 5, 6, 10]);
    const end = structuredClone(s);
    advance(s, 120);
    assert.equal(F.toggle(s, 1), false);
    assert.equal(F.buy(s, [], 0), false);
    assert.deepEqual(s, end);
  }
});
