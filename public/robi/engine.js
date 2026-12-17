/* Robi's factory simulation. The caller supplies ticks, input and the run seed. */
(() => {
  'use strict';

  const config = Object.freeze({
    ticksPerSecond: 60,
    baseWaveTime: 20,
    quickWaves: 3,
    baseCycles: Object.freeze([2, 2.2, 2, 2.4]),
    bufferCap: 5,
    maxLevel: 8,
    speedFactor: 0.78,
    ocMultiplier: 2,
    startMoney: 20,
    reward: 6,
    extraReward: 9,
    baseCost: 30,
    costGrowth: 1.6,
    timeCost: 15,
    timeStep: 1.22,
    timeMax: 999,
    rarities: Object.freeze([
      Object.freeze({ name: 'common', weight: 60, levels: 1, multiplier: 1 }),
      Object.freeze({ name: 'rare', weight: 30, levels: 2, multiplier: 2.5 }),
      Object.freeze({ name: 'epic', weight: 10, levels: 3, multiplier: 5 }),
    ]),
    skillMean: 0.8,
    skillSd: 0.075,
    waveMean: 20,
    waveSd: 5,
  });
  const step = 1 / config.ticksPerSecond;
  const last = config.baseCycles.length - 1;
  const cycles = config.baseCycles.map((base) =>
    Array.from({ length: config.maxLevel }, (_, l) => base * config.speedFactor ** l),
  );
  const cycle = (index, level = 1) => cycles[index][level - 1];
  const slots = (wave) => Math.min(last + 1, 1 + Math.floor(wave / 10));
  const timePrice = (owned) => Math.round(config.timeCost * config.timeStep ** owned);
  const basePrice = (level) => config.baseCost * config.costGrowth ** (level - 1);
  const roundToFive = (price) => Math.round(price / 5) * 5;

  function resetLine(s) {
    s.delivered = 0;
    s.buffers = Array(last).fill(0);
    s.stations = config.baseCycles.map(() => ({ busy: false, progress: 0 }));
    s.overclocks = new Set();
  }

  // Downstream machines take their inputs first. A full queue may free a slot
  // now, but an item finished this tick can only be taken on the next tick.
  function startJobs(s) {
    for (let i = last; i >= 0; i--) {
      const machine = s.stations[i];
      if (machine.busy || (i > 0 && !s.buffers[i - 1])) continue;
      if (i < last && s.buffers[i] >= config.bufferCap) continue;
      if (i > 0) s.buffers[i - 1]--;
      machine.busy = true;
      machine.progress = 0;
    }
  }

  function advanceJobs(s) {
    for (let i = last; i >= 0; i--) {
      const machine = s.stations[i];
      if (!machine.busy) continue;
      machine.progress += step * (s.overclocks.has(i) ? config.ocMultiplier : 1);
      if (machine.progress + 1e-9 < cycle(i, s.levels[i])) continue;
      machine.busy = false;
      machine.progress = 0;
      if (i === last) s.delivered++;
      else s.buffers[i]++;
    }
  }

  // The reference progression has its own budget and boost policy. Real shop
  // rolls, purchases and player scores never affect another run's quotas.
  const model = {
    levels: config.baseCycles.map(() => 1),
    bonusTime: 0,
    money: config.startMoney,
    quotas: [0],
    maxima: [0],
  };

  function simulateModelWave(levels, bonus, wave) {
    const s = { levels };
    resetLine(s);
    const count = slots(wave);
    const ticks = (config.baseWaveTime + bonus) * config.ticksPerSecond;
    for (let t = 0; t < ticks; t++) {
      startJobs(s);
      s.overclocks.clear();
      // Give each available charge to the busy machine with most work left.
      for (let n = 0; n < count; n++) {
        let best = -1,
          most = -Infinity;
        for (let i = 0; i <= last; i++) {
          if (!s.stations[i].busy || s.overclocks.has(i)) continue;
          const left = cycle(i, levels[i]) - s.stations[i].progress;
          if (left > most) {
            most = left;
            best = i;
          }
        }
        if (best === -1) break;
        s.overclocks.add(best);
      }
      advanceJobs(s);
    }
    return s.delivered;
  }

  function modelRate(levels, wave) {
    const times = levels.map((level, i) => cycle(i, level));
    const capacity = slots(wave);
    let lo = 0,
      hi = config.ocMultiplier / Math.max(...times);
    for (let n = 0; n < 48; n++) {
      const mid = (lo + hi) / 2;
      const needed = times.reduce((sum, time) => sum + Math.max(0, mid * time - 1), 0);
      if (needed <= capacity) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  function modelShop(nextWave) {
    let bought = 0;
    while (true) {
      const duration = config.baseWaveTime + model.bonusTime;
      const rate = modelRate(model.levels, nextWave);
      const current = duration * rate;
      let best = -1,
        bestRatio = 0,
        cost = 0;
      if (bought < 3) {
        for (let i = 0; i <= last; i++) {
          const level = model.levels[i];
          if (level >= config.maxLevel) continue;
          const price = roundToFive(
            config.rarities.reduce(
              (sum, r) => sum + ((r.weight / 100) * basePrice(level) * r.multiplier) / r.levels,
              0,
            ),
          );
          if (price > model.money) continue;
          const trial = model.levels.slice();
          trial[i]++;
          const ratio = (modelRate(trial, nextWave) * duration - current) / price;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            best = i;
            cost = price;
          }
        }
      }
      const second = timePrice(model.bonusTime);
      if (
        model.bonusTime < config.timeMax &&
        second <= model.money &&
        (rate * (duration + 1) - current) / second > bestRatio
      ) {
        model.money -= second;
        model.bonusTime++;
      } else if (best >= 0) {
        model.money -= cost;
        model.levels[best]++;
        bought++;
      } else return;
    }
  }

  function demand(wave) {
    if (!Number.isSafeInteger(wave) || wave < 1) throw new RangeError('Invalid wave');
    while (model.quotas.length <= wave) {
      const w = model.quotas.length;
      const maximum = simulateModelWave(model.levels, model.bonusTime, w);
      const ratio = config.skillMean + (config.skillSd * (w - config.waveMean)) / config.waveSd;
      const quota = Math.max(1, Math.min(maximum, Math.round(ratio * maximum)));
      model.maxima.push(maximum);
      model.quotas.push(quota);
      model.money += quota * config.reward + (maximum - quota) * config.extraReward;
      modelShop(w + 1);
    }
    return model.quotas[wave];
  }

  function maxCans(wave) {
    demand(wave);
    return model.maxima[wave];
  }

  // A fresh Mulberry32 stream per wave makes a challenge reproducible even if
  // the players buy different upgrades. Prices depend on their own machines.
  function shopRandom(seed, wave) {
    let state = (seed ^ Math.imul(wave, 0x9e3779b9)) >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let x = Math.imul(state ^ (state >>> 15), state | 1);
      x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }

  function chooseOffers(s) {
    const random = shopRandom(s.seed, s.wave);
    const indices = s.levels.map((_, i) => i).filter((i) => s.levels[i] < config.maxLevel);
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const rolls = indices.slice(0, 3).map(() => {
      let roll = random() * 100;
      return config.rarities.find((r) => (roll -= r.weight) < 0);
    });
    if (s.mode === 'quick' && rolls.length && !rolls.includes(config.rarities[0])) {
      rolls[Math.floor(random() * rolls.length)] = config.rarities[0];
    }
    return rolls.map((r, i) => {
      const stationIndex = indices[i];
      const level = s.levels[stationIndex];
      const levelsGained = Math.min(config.maxLevel - level, r.levels);
      const price = roundToFive(basePrice(level) * r.multiplier * (levelsGained / r.levels));
      return { stationIndex, rarity: r.name, levelsGained, price };
    });
  }

  function startWave(s) {
    resetLine(s);
    s.phase = 'playing';
    s.offers = [];
    s.quota = demand(s.wave);
    s.duration = s.timeLeft = config.baseWaveTime + s.bonusTime;
  }

  function create(mode = 'quick', seed = 0) {
    if (mode !== 'quick' && mode !== 'survival') throw new RangeError('Invalid mode');
    const s = {
      mode,
      seed: seed >>> 0,
      wave: 1,
      money: config.startMoney,
      levels: config.baseCycles.map(() => 1),
      bonusTime: 0,
      totalOrders: 0,
      totalEarned: 0,
    };
    startWave(s);
    return s;
  }

  function tick(s) {
    if (s.phase !== 'playing') return;
    const before = s.delivered;
    startJobs(s);
    advanceJobs(s);
    if (s.delivered > before) {
      const pay = s.delivered > s.quota ? config.extraReward : config.reward;
      s.money += pay;
      s.totalEarned += pay;
      s.totalOrders++;
    }
    // Count integral steps so a floating-point remainder cannot grant a late can.
    const ticks = Math.round(s.timeLeft * config.ticksPerSecond) - 1;
    s.timeLeft = Math.max(0, ticks) / config.ticksPerSecond;
    if (ticks > 0) return;
    if (s.delivered < s.quota) s.phase = 'lost';
    else if (s.mode === 'quick' && s.wave >= config.quickWaves) s.phase = 'won';
    else {
      s.phase = 'shop';
      s.offers = chooseOffers(s);
    }
  }

  function toggle(s, i) {
    if (s.phase !== 'playing' || !Number.isInteger(i) || i < 0 || i > last) return false;
    if (s.overclocks.delete(i)) return true;
    const capacity = slots(s.wave);
    if (capacity === 1) s.overclocks.clear();
    else if (s.overclocks.size >= capacity) return false;
    s.overclocks.add(i);
    return true;
  }

  function purchaseCost(s, indices, seconds) {
    if (
      s.phase !== 'shop' ||
      !Array.isArray(indices) ||
      indices.length > s.offers.length ||
      new Set(indices).size !== indices.length ||
      !Number.isInteger(seconds) ||
      seconds < 0 ||
      s.bonusTime + seconds > config.timeMax
    )
      return null;
    let cost = 0;
    for (const i of indices) {
      if (!Number.isInteger(i) || i < 0 || i >= s.offers.length) return null;
      cost += s.offers[i].price;
    }
    for (let n = 0; n < seconds; n++) cost += timePrice(s.bonusTime + n);
    return cost;
  }

  function buy(s, indices, seconds) {
    const cost = purchaseCost(s, indices, seconds);
    if (cost === null || cost > s.money) return false;
    s.money -= cost;
    for (const i of indices) {
      const { stationIndex, levelsGained } = s.offers[i];
      s.levels[stationIndex] += levelsGained;
    }
    s.bonusTime += seconds;
    s.wave++;
    startWave(s);
    return true;
  }

  const api = Object.freeze({
    config,
    step,
    create,
    tick,
    toggle,
    buy,
    purchaseCost,
    cycle,
    slots,
    timePrice,
    demand,
    maxCans,
    modelRate,
    simulateModelWave,
  });
  globalThis.Factory = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
