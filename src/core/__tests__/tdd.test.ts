import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_CONFIG, type ScoreRecord } from '../../config/gameConfig';
import { createMulberry32 } from '../../ports/rng';
import {
  buildLeaderboardView,
  filterScoresByPeriod,
  isValidPhoneNumber,
  computeCompositeScore,
  mergeAndRankScores,
  normalizePhoneNumber,
  sanitizeTeamName,
  validatePlayerProfile,
} from '../../ports/scoreStore';
import {
  createDemandModel,
  demandFraction,
  modelRate,
  simulateModelWave,
} from '../demandModel';
import {
  adjustShopSeconds,
  applyOutputUpgrade,
  calculateOfferPrice,
  confirmShopPurchase,
  createShopState,
  cumulativeExtraSecondsPrice,
  cycleTime,
  extraSecondPrice,
  getAdaptiveDemandInfo,
  overclockSlots,
  prepareRunShopOffers,
  rollRarity,
  toggleShopOfferSelection,
} from '../economy';
import {
  advanceWithAccumulator,
  batchOf,
  createRunState,
  createWaveState,
  didWavePass,
  scheduleBreakdowns,
  stepSimulation,
  tapRepairBreakdown,
  toggleOverclock,
} from '../simulation';
import type { ShopState, StationIndex } from '../types';

function assertClose(actual: number, expected: number, tolerance: number, label: string): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected} ± ${tolerance}, got ${actual}`,
  );
}

describe('TDD §16.1 Formula vectors (default config)', () => {
  it('cycleTime matches Appendix A reference vectors', () => {
    assertClose(cycleTime(0, 1), 2.0, 0.0005, 'Source L1');
    assertClose(cycleTime(0, 3), 1.2168, 0.0005, 'Source L3');
    assertClose(cycleTime(1, 5), 0.8143, 0.0005, 'Processing L5');
    assertClose(cycleTime(3, 8), 0.4216, 0.0005, 'Delivery L8');
  });

  it('overclockSlots scales +1 per 10 waves up to 4', () => {
    const cases: [number, number][] = [
      [1, 1],
      [9, 1],
      [10, 2],
      [19, 2],
      [20, 3],
      [29, 3],
      [30, 4],
      [50, 4],
    ];
    for (const [wave, expected] of cases) {
      assert.equal(overclockSlots(wave), expected, `slots(${wave})`);
    }
  });

  it('offer pricing matches roundTo5 vectors including level clamping', () => {
    const [common, rare, epic] = DEFAULT_CONFIG.rarities;
    assert.equal(calculateOfferPrice(1, common, 1), 30);
    assert.equal(calculateOfferPrice(2, common, 1), 50);
    assert.equal(calculateOfferPrice(3, common, 1), 75);
    assert.equal(calculateOfferPrice(4, common, 1), 125);
    assert.equal(calculateOfferPrice(1, rare, 2), 75);
    assert.equal(calculateOfferPrice(1, epic, 3), 150);
    // Rare at L7 clamped to +1 level (maxLevel=8)
    assert.equal(calculateOfferPrice(7, rare, 1), 630);
  });

  it('rollRarity obeys exact 60/30/10 cumulative thresholds and empirical weights', () => {
    const fixedRng = (v: number) => ({ next: () => v });
    assert.equal(rollRarity(fixedRng(0.0)).id, 'common');
    assert.equal(rollRarity(fixedRng(0.5999)).id, 'common');
    assert.equal(rollRarity(fixedRng(0.6)).id, 'rare');
    assert.equal(rollRarity(fixedRng(0.8999)).id, 'rare');
    assert.equal(rollRarity(fixedRng(0.9)).id, 'epic');
    assert.equal(rollRarity(fixedRng(0.9999)).id, 'epic');

    const rng = createMulberry32(991122);
    const counts = { common: 0, rare: 0, epic: 0 };
    const trials = 100000;
    for (let i = 0; i < trials; i++) {
      counts[rollRarity(rng).id] += 1;
    }
    assertClose(counts.common / trials, 0.6, 0.01, 'Common frequency');
    assertClose(counts.rare / trials, 0.3, 0.01, 'Rare frequency');
    assertClose(counts.epic / trials, 0.1, 0.01, 'Epic frequency');
  });

  it('extra-second pricing matches cumulative and next vectors', () => {
    assert.equal(cumulativeExtraSecondsPrice(0, 1), 15);
    assert.equal(cumulativeExtraSecondsPrice(0, 2), 33);
    assert.equal(cumulativeExtraSecondsPrice(0, 3), 55);
    assert.equal(cumulativeExtraSecondsPrice(0, 5), 115);
    assert.equal(extraSecondPrice(2, 0), 22);
  });

  it('modelRate, simulateModelWave, and demandFraction match §16.1', () => {
    assertClose(modelRate([1, 1, 1, 1], 1), 0.5814, 0.001, 'modelRate L1 w1');
    // At all L8, w30 (k=4 slots), exact continuous ceiling is ocMult / cycle(3, 8) = 2 / (2.4 * 0.78^7) = 4.744129
    assertClose(
      modelRate([8, 8, 8, 8], 30),
      DEFAULT_CONFIG.ocMultiplier / cycleTime(3, 8),
      0.0005,
      'modelRate L8 w30 exact bound (4.7441)',
    );
    assert.equal(simulateModelWave([1, 1, 1, 1], 0, 1), 9);

    assertClose(demandFraction(1), 0.515, 1e-9, 'demandFraction w1');
    assertClose(demandFraction(20), 0.8, 1e-9, 'demandFraction w20');
    assertClose(demandFraction(30), 0.95, 1e-9, 'demandFraction w30');
    assertClose(demandFraction(33), 0.995, 1e-9, 'demandFraction w33');
    assertClose(demandFraction(40), 1.0, 1e-9, 'demandFraction w40');
  });
});

describe('TDD §16.2 Simulation scenarios S1–S6', () => {
  it('S1 Baseline: all L1, no overclock, 20s -> 5 deliveries at ~8.6, 11.0, 13.4, 15.8, 18.2s', () => {
    const model = createDemandModel();
    const run = createRunState();
    const quota1 = model.getQuota(1);
    assert.equal(quota1, 5);
    const wave = createWaveState(run, quota1);

    const deliveryTimes: number[] = [];
    let elapsed = 0;
    while (wave.timeLeft > 0) {
      const res = stepSimulation(run, wave);
      elapsed += DEFAULT_CONFIG.fixedStep;
      for (let i = 0; i < res.deliveries.length; i++) {
        deliveryTimes.push(elapsed);
      }
    }

    assert.equal(wave.delivered, 5);
    assert.equal(didWavePass(wave), true);
    const expectedTimes = [8.6, 11.0, 13.4, 15.8, 18.2];
    assert.equal(deliveryTimes.length, expectedTimes.length);
    for (let i = 0; i < expectedTimes.length; i++) {
      assertClose(deliveryTimes[i], expectedTimes[i], 0.2, `S1 delivery ${i + 1}`);
    }
  });

  it('S2 Overclock Delivery from t=0 -> 6 deliveries at ~7.4, 9.6, ..., 18.4s', () => {
    const run = createRunState();
    const wave = createWaveState(run, 5);
    assert.equal(toggleOverclock(run, 3).status, 'added');

    const deliveryTimes: number[] = [];
    let elapsed = 0;
    while (wave.timeLeft > 0) {
      const res = stepSimulation(run, wave);
      elapsed += DEFAULT_CONFIG.fixedStep;
      for (let i = 0; i < res.deliveries.length; i++) {
        deliveryTimes.push(elapsed);
      }
    }

    assert.equal(wave.delivered, 6);
    const expectedTimes = [7.4, 9.6, 11.8, 14.0, 16.2, 18.4];
    for (let i = 0; i < expectedTimes.length; i++) {
      assertClose(deliveryTimes[i], expectedTimes[i], 0.2, `S2 delivery ${i + 1}`);
    }
  });

  it('S3 Blocking: Delivery L1, others L8 -> buffers saturate at 5, deliveries every 2.4s', () => {
    const run = createRunState();
    run.levels = [8, 8, 8, 1];
    const wave = createWaveState(run, 5);

    const deliveryTimes: number[] = [];
    let elapsed = 0;
    let checkedAt10s = false;
    while (wave.timeLeft > 0) {
      const res = stepSimulation(run, wave);
      elapsed += DEFAULT_CONFIG.fixedStep;
      for (let i = 0; i < res.deliveries.length; i++) {
        deliveryTimes.push(elapsed);
      }
      if (!checkedAt10s && elapsed >= 10) {
        checkedAt10s = true;
        assert.deepEqual(wave.buffers, [5, 5, 5]);
      }
    }

    assert.ok(checkedAt10s);
    assert.ok(deliveryTimes.length >= 6);
    for (let i = 1; i < deliveryTimes.length; i++) {
      assertClose(deliveryTimes[i] - deliveryTimes[i - 1], 2.4, 0.2, `S3 interval ${i}`);
    }
  });

  it('S4 Wave end: jobs finishing after timeLeft=0 are never counted; in-flight items vanish next wave', () => {
    const run = createRunState();
    const wave = createWaveState(run, 5);
    wave.timeLeft = 0;
    wave.stations[3].busy = true;
    wave.stations[3].progress = 2.39;

    const afterExpiry = stepSimulation(run, wave);
    assert.equal(afterExpiry.deliveries.length, 0);
    assert.equal(wave.delivered, 0);

    const nextWave = createWaveState(run, 6);
    assert.deepEqual(nextWave.buffers, [0, 0, 0]);
    assert.equal(nextWave.stations.every((s) => !s.busy && s.progress === 0), true);
  });

  it('S5 Economy: 5 deliveries vs quota 5 -> money 50; 7 deliveries vs quota 5 -> earned 48', () => {
    const run1 = createRunState();
    const wave1 = createWaveState(run1, 5);
    while (wave1.timeLeft > 0) {
      stepSimulation(run1, wave1);
    }
    assert.equal(wave1.delivered, 5);
    assert.equal(run1.money, 50);
    assert.equal(run1.totalEarned, 30);

    const run2 = createRunState();
    run2.levels = [3, 3, 3, 3];
    const wave2 = createWaveState(run2, 5);
    while (wave2.delivered < 7 && wave2.timeLeft > 0) {
      stepSimulation(run2, wave2);
    }
    assert.equal(wave2.delivered, 7);
    assert.equal(run2.totalEarned, 5 * 6 + 2 * 9);
    assert.equal(run2.totalEarned, 48);
  });

  it('S6 Atomic shop: $30 offer + 1s ($15) rejected at $44, succeeds atomically at $45 leaving $0', () => {
    const common = DEFAULT_CONFIG.rarities[0];
    const baseShop: ShopState = {
      offers: [{ stationIndex: 0, rarity: common, levelsGained: 1, price: 30 }],
      selected: new Set<number>(),
      seconds: 0,
    };

    // With $44
    const run44 = createRunState();
    run44.money = 44;
    const sel44 = toggleShopOfferSelection(baseShop, 0, run44.money, run44.bonusTime);
    assert.equal(sel44.changed, true);
    const sec44 = adjustShopSeconds(sel44.shop, 1, run44.money, run44.bonusTime);
    assert.equal(sec44.changed, false);

    // Force invalid shop total ($45) against $44 -> confirm MUST reject atomically
    const invalidCombined: ShopState = {
      offers: baseShop.offers,
      selected: new Set([0]),
      seconds: 1,
    };
    assert.equal(confirmShopPurchase(run44, invalidCombined), null);

    // With $45 -> both selectable and atomic confirm leaves $0 and applies both
    const run45 = createRunState();
    run45.money = 45;
    const sel45 = toggleShopOfferSelection(baseShop, 0, run45.money, run45.bonusTime);
    const sec45 = adjustShopSeconds(sel45.shop, 1, run45.money, run45.bonusTime);
    assert.equal(sec45.changed, true);

    const confirmed = confirmShopPurchase(run45, sec45.shop);
    assert.ok(confirmed);
    assert.equal(confirmed.money, 0);
    assert.equal(confirmed.levels[0], 2);
    assert.equal(confirmed.bonusTime, 1);
    assert.equal(confirmed.wave, 2);
    assert.equal(confirmed.overclocks.size, 0);
  });
});

describe('TDD §16.3 Property tests & invariants', () => {
  it('enforces buffer bounds, overclock slot limits, non-negative money, monotonic deliveries, and deterministic replays', () => {
    const runDeterministicTrial = (seed: number) => {
      const rng = createMulberry32(seed);
      const model = createDemandModel();
      let run = createRunState();
      const wave = createWaveState(run, model.getQuota(1));
      let carry = 0;
      let prevDelivered = 0;

      for (let frame = 0; frame < 1400 && wave.timeLeft > 0; frame++) {
        if (frame % 45 === 0) {
          const st = Math.floor(rng.next() * 4) as StationIndex;
          toggleOverclock(run, st);
        }
        const delta = 0.01 + rng.next() * 0.08;
        const res = advanceWithAccumulator(run, wave, carry, delta);
        carry = res.accumulator;

        assert.ok(run.money >= 0);
        assert.ok(run.overclocks.size <= overclockSlots(run.wave));
        assert.ok(wave.delivered >= prevDelivered);
        prevDelivered = wave.delivered;
        for (const buf of wave.buffers) {
          assert.ok(buf >= 0 && buf <= DEFAULT_CONFIG.bufferCap);
        }
      }

      const shop = createShopState(run.levels, rng);
      return { delivered: wave.delivered, money: run.money, offers: shop.offers };
    };

    const a = runDeterministicTrial(424242);
    const b = runDeterministicTrial(424242);
    assert.deepEqual(a, b);
  });

  it('quotas satisfy 1 <= quota(w) <= maxCans(w) and are non-decreasing for default config', () => {
    const model = createDemandModel();
    let prevQuota = 0;
    for (let w = 1; w <= 40; w++) {
      const max = model.getMaxCans(w);
      const q = model.getQuota(w);
      assert.ok(q >= 1 && q <= max, `wave ${w}: quota ${q} out of [1, ${max}]`);
      assert.ok(q >= prevQuota, `wave ${w}: quota ${q} decreased from ${prevQuota}`);
      prevQuota = q;
    }
  });
});

describe('TDD §16.4 Demand-model regression (Appendix B & population distribution)', () => {
  it('matches Appendix B maxCans and quota exactly for all reference waves', () => {
    const model = createDemandModel();
    const expected: [number, number, number][] = [
      [1, 9, 5],
      [5, 18, 10],
      [10, 42, 27],
      [15, 75, 54],
      [20, 136, 109],
      [25, 173, 151],
      [30, 205, 195],
      [31, 209, 202],
      [32, 209, 205],
      [33, 214, 213],
      [40, 223, 223],
    ];

    for (const [wave, expectedMax, expectedQuota] of expected) {
      assert.equal(model.getMaxCans(wave), expectedMax, `Appendix B maxCans(w=${wave})`);
      assert.equal(model.getQuota(wave), expectedQuota, `Appendix B quota(w=${wave})`);
    }
  });

  it('population simulation yields wave-reached mean 20 ± 1 and SD 5 ± 0.7', () => {
    const model = createDemandModel();
    const maxWave = 40;
    const reqFrac: number[] = [0];
    for (let w = 1; w <= maxWave; w++) {
      reqFrac[w] = model.getQuota(w) / model.getMaxCans(w);
    }

    const rng = createMulberry32(202708);
    const n = 20000;
    const { skillMean, skillSd } = DEFAULT_CONFIG.demand;
    let sum = 0;
    let sumSq = 0;

    for (let i = 0; i < n; i++) {
      // Box-Muller normal sample truncated to (0, 1]
      let u1 = rng.next();
      if (u1 < 1e-12) u1 = 1e-12;
      const u2 = rng.next();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const skill = Math.min(1, Math.max(0.01, skillMean + skillSd * z));

      let reached = 0;
      for (let w = 1; w <= maxWave; w++) {
        if (skill + 1e-12 >= reqFrac[w]) {
          reached = w;
        } else {
          break;
        }
      }
      sum += reached;
      sumSq += reached * reached;
    }

    const mean = sum / n;
    const sd = Math.sqrt(sumSq / n - mean * mean);
    assertClose(mean, 20, 1.0, 'Population reached-wave mean');
    assertClose(sd, 5, 0.7, 'Population reached-wave SD');
  });
});

const SAMPLE_RIVALS: ScoreRecord[] = [
  { name: 'Nova Retail', money: 3420, waves: 9, orders: 0, dateEpochMs: 0 },
  { name: 'Orbit Labs', money: 3110, waves: 8, orders: 0, dateEpochMs: 0 },
  { name: 'Apex FMCG', money: 2870, waves: 7, orders: 0, dateEpochMs: 0 },
  { name: 'Delta Chain', money: 2340, waves: 7, orders: 0, dateEpochMs: 0 },
  { name: 'Kappa Supply', money: 1980, waves: 6, orders: 0, dateEpochMs: 0 },
  { name: 'Lumen Mart', money: 1120, waves: 4, orders: 0, dateEpochMs: 0 },
  { name: 'Pixel Trade', money: 980, waves: 3, orders: 0, dateEpochMs: 0 },
];

describe('Player registration & Leaderboard mechanics', () => {
  it('validates names and normalizes Latin, Persian, Arabic-Indic, and international phone numbers', () => {
    assert.equal(sanitizeTeamName('  Team \u0007  Gamein  '), 'Team Gamein');
    assert.equal(sanitizeTeamName('a'.repeat(50)).length, 32);

    assert.equal(normalizePhoneNumber('0912 345-6789'), '09123456789');
    assert.equal(normalizePhoneNumber('۰۹۱۲ ۳۴۵ ۶۷۸۹'), '09123456789');
    assert.equal(normalizePhoneNumber('+۹۸ (۹۱۲) ۳۴۵-۶۷۸۹'), '09123456789');
    assert.equal(normalizePhoneNumber('٠٩١٢٣٤٥٦٧٨٩'), '09123456789');

    assert.equal(isValidPhoneNumber('09123456789'), true);
    assert.equal(isValidPhoneNumber('09123456789'), true);
    assert.equal(isValidPhoneNumber('۰۹۱۲۳۴۵۶۷۸۹'), true);
    assert.equal(isValidPhoneNumber('12345'), false);
    assert.equal(isValidPhoneNumber('0912abc6789'), false);
    assert.equal(isValidPhoneNumber(''), false);

    const ok = validatePlayerProfile('  علی رضایی  ', '۰۹۱۲-۳۴۵-۶۷۸۹');
    assert.equal(ok.valid, true);
    assert.deepEqual(ok.sanitized, { name: 'علی رضایی', phone: '09123456789' });

    const missingName = validatePlayerProfile('   ', '09123456789');
    assert.equal(missingName.valid, false);
    assert.equal(missingName.nameValid, false);
    assert.equal(missingName.phoneValid, true);
  });

  it('sorts scores by money desc, waves desc, dateEpochMs asc and filters periods accurately', () => {
    // Wednesday 2027-04-14 15:00 local time
    const now = new Date(2027, 3, 14, 15, 0, 0, 0);
    const todayEarlier = new Date(2027, 3, 14, 9, 0, 0, 0).getTime();
    const mondayStart = new Date(2027, 3, 12, 10, 0, 0, 0).getTime();
    const lastWeek = new Date(2027, 3, 10, 12, 0, 0, 0).getTime();

    const playerScores: ScoreRecord[] = [
      { id: 'p1', name: 'Today Tie Later', phone: '09120000001', money: 1500, waves: 5, orders: 40, dateEpochMs: todayEarlier + 1000, isPlayer: true },
      { id: 'p2', name: 'Today Tie Earlier', phone: '09120000002', money: 1500, waves: 5, orders: 40, dateEpochMs: todayEarlier, isPlayer: true },
      { id: 'p3', name: 'Monday High Waves', phone: '09120000003', money: 1500, waves: 6, orders: 45, dateEpochMs: mondayStart, isPlayer: true },
      { id: 'p4', name: 'Last Week Champion', phone: '09120000004', money: 4000, waves: 12, orders: 120, dateEpochMs: lastWeek, isPlayer: true },
    ];

    const ranked = mergeAndRankScores(playerScores, SAMPLE_RIVALS);
    assert.equal(ranked[0].id, 'p4');
    // Among $1500 ties: p3 (6 waves) -> p2 (5 waves, earlier) -> p1 (5 waves, later)
    const tiedIds = ranked.filter((s) => s.money === 1500).map((s) => s.id);
    assert.deepEqual(tiedIds, ['p3', 'p2', 'p1']);

    const weekEntries = filterScoresByPeriod(ranked, 'week', now.getTime());
    assert.equal(weekEntries.some((s) => s.id === 'p4'), false);
    assert.equal(weekEntries.some((s) => s.id === 'p3'), true);
    assert.equal(weekEntries.some((s) => s.dateEpochMs === 0), true); // rivals kept

    const todayEntries = filterScoresByPeriod(ranked, 'today', now.getTime());
    assert.equal(todayEntries.some((s) => s.id === 'p3'), false);
    assert.equal(todayEntries.some((s) => s.id === 'p1'), true);
    assert.equal(todayEntries.some((s) => s.id === 'p2'), true);
    assert.equal(todayEntries.some((s) => s.dateEpochMs === 0), true);
  });

  it('pins player best score below rank 8 when outside top 8 and preserves phone field', () => {
    const lowPlayer: ScoreRecord = {
      id: 'low-1',
      name: 'New Factory',
      phone: '09129998877',
      money: 120,
      waves: 1,
      orders: 6,
      dateEpochMs: 1_700_000_000_000,
      isPlayer: true,
    };
    const extraRival: ScoreRecord = {
      name: 'Extra Rival',
      money: 500,
      waves: 2,
      orders: 0,
      dateEpochMs: 0,
    };

    // 7 default rivals + 1 extra rival = 8 entries above lowPlayer -> lowPlayer is rank #9
    const ranked = mergeAndRankScores([lowPlayer], [...SAMPLE_RIVALS, extraRival]);
    const view = buildLeaderboardView(ranked);
    assert.equal(view.topThree.length, 3);
    assert.equal(view.rows.length, 5);
    assert.ok(view.pinnedPlayerBest);
    assert.equal(view.pinnedPlayerBest.rank, 9);
    assert.equal(view.pinnedPlayerBest.entry.phone, '09129998877');
    assert.equal(view.topThree[0]?.phone, undefined);

    // When player ranks inside top 8, no duplicate pinned entry is shown
    const topPlayer: ScoreRecord = {
      ...lowPlayer,
      id: 'top-1',
      money: 5000,
      waves: 14,
    };
    const topView = buildLeaderboardView(mergeAndRankScores([topPlayer], SAMPLE_RIVALS));
    assert.equal(topView.topThree[0]?.id, 'top-1');
    assert.equal(topView.topThree[0]?.phone, '09129998877');
    assert.equal(topView.pinnedPlayerBest, null);
  });

  it('computes composite score 1000*w + 10*o + 0.5*(m + I - 20) and preserves university/major', () => {
    // w=10, o=200, m=120, I=300 => 10000 + 2000 + 0.5*(120 + 300 - 20) = 12200
    assert.equal(computeCompositeScore(10, 200, 120, 300, 0), 12200);
    // With +100 referral bonus => 12300
    assert.equal(computeCompositeScore(10, 200, 120, 300, 100), 12300);

    const prof = validatePlayerProfile('Ali', '09123456789', 'دانشگاه صنعتی شریف', 'مهندسی صنایع');
    assert.equal(prof.valid, true);
    assert.equal(prof.sanitized.university, 'دانشگاه صنعتی شریف');
    assert.equal(prof.sanitized.major, 'مهندسی صنایع');
  });
});

describe('v0.5.1 Hybrid Mechanics (Adaptive Quotas, Breakdowns, Shop Locks & Batch Output)', () => {
  it('computes adaptive quotas from previous production and batch capacity', () => {
    const w1 = getAdaptiveDemandInfo(1, [1, 1, 1, 1], 0, [0, 0, 0, 0], null, 0x51f15e);
    assert.equal(w1.capacity, 9);
    assert.equal(w1.quota, 6);

    const low = getAdaptiveDemandInfo(5, [5, 5, 5, 5], 10, [0, 0, 0, 0], 8, 0x51f15e);
    const high = getAdaptiveDemandInfo(5, [5, 5, 5, 5], 10, [0, 0, 0, 0], 80, 0x51f15e);
    assert.ok(high.quota > low.quota);
  });

  it('guarantees a breakdown on wave 7 and repairs in 7 taps', () => {
    const rng = createMulberry32(42);
    const bds = scheduleBreakdowns(7, 20, rng);
    assert.equal(bds.length, 1);
    const run = createRunState();
    run.wave = 7;
    const wave = createWaveState(run, 10, DEFAULT_CONFIG, rng, true);
    assert.equal(wave.breakdowns.length, 1);
    wave.breakdowns[0].active = true;
    const target = wave.breakdowns[0].stationIndex;

    for (let t = 1; t <= 6; t++) {
      const r = tapRepairBreakdown(wave, target);
      assert.equal(r.repaired, false);
    }
    const finalTap = tapRepairBreakdown(wave, target);
    assert.equal(finalTap.repaired, true);
    assert.equal(wave.breakdowns.length, 0);
  });

  it('preserves locked shop slots, applies output pity, and enables batch processing', () => {
    const rng = createMulberry32(99);
    let run = createRunState();
    run.money = 500;
    const shop1 = prepareRunShopOffers(run, rng, DEFAULT_CONFIG);
    assert.equal(shop1.offers.length, 3);
    const lockedOffer = run.offerSlots[0];
    run.offerLocks[0] = true;

    const shop2 = prepareRunShopOffers(run, rng, DEFAULT_CONFIG);
    assert.equal(run.offerSlots[0], lockedOffer);
    assert.ok(shop2.offers.includes(lockedOffer!));

    // Batch processing with 3 output tokens
    run.outputTokens = 3;
    run = applyOutputUpgrade(run, 0);
    assert.equal(run.outputTokens, 0);
    assert.equal(batchOf(run, 0), 2);
  });
});
