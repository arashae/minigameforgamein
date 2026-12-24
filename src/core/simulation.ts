import { DEFAULT_CONFIG, type GameConfig } from '../config/gameConfig';
import { cycleTime, overclockSlots } from './economy';
import type {
  BreakdownState,
  DeliveryEvent,
  OverclockToggleResult,
  RngPort,
  RunState,
  SimulationStepResult,
  StationIndex,
  WaveState,
} from './types';

export const BREAKDOWN_CHANCE = 0.3;
export const DOUBLE_BREAK_CHANCE = 0.2;
export const REPAIR_PER_TAP = 15; // 7 taps (15*7 >= 100) for full repair

export function isJumpWave(wave: number): boolean {
  return wave > 1 && (wave - 1) % 5 === 0;
}

export function batchOf(
  run: RunState,
  stationIndex: StationIndex,
  config: GameConfig = DEFAULT_CONFIG,
): number {
  return Math.min(config.bufferCap, 1 + (run.outputBonus?.[stationIndex] ?? 0));
}

export function scheduleBreakdowns(
  wave: number,
  duration: number,
  rng?: RngPort,
): BreakdownState[] {
  if (wave < 7) return [];
  const next = () => (rng ? rng.next() : Math.random());
  if (wave > 7 && (isJumpWave(wave) || next() >= BREAKDOWN_CHANCE)) return [];
  const count = wave > 20 && next() < DOUBLE_BREAK_CHANCE ? 2 : 1;
  const pool: StationIndex[] = [0, 1, 2, 3];
  const chosen: StationIndex[] = [];
  for (let n = 0; n < count; n++) {
    const idx = Math.floor(next() * pool.length);
    chosen.push(pool.splice(idx, 1)[0]);
  }
  return chosen.map((stationIndex) => ({
    stationIndex,
    triggerIn: duration * (0.25 + 0.5 * next()),
    active: false,
    repair: 0,
  }));
}

export function tapRepairBreakdown(
  wave: WaveState,
  stationIndex: StationIndex,
  repairPerTap: number = REPAIR_PER_TAP,
): { repaired: boolean; repairPct: number } {
  const bd = wave.breakdowns.find((b) => b.active && b.stationIndex === stationIndex);
  if (!bd) return { repaired: false, repairPct: 100 };
  bd.repair = Math.min(100, bd.repair + repairPerTap);
  if (bd.repair >= 100) {
    wave.breakdowns = wave.breakdowns.filter((b) => b !== bd);
    return { repaired: true, repairPct: 100 };
  }
  return { repaired: false, repairPct: bd.repair };
}

export function createRunState(
  config: GameConfig = DEFAULT_CONFIG,
  extraStartMoney = 0,
  seed: number = Math.floor(Math.random() * 0xffffffff),
): RunState {
  return {
    wave: 1,
    money: config.startMoney + Math.max(0, Math.trunc(extraStartMoney)),
    levels: [1, 1, 1, 1],
    bonusTime: 0,
    totalOrders: 0,
    totalEarned: 0,
    totalInvested: 0,
    overclocks: new Set<StationIndex>(),
    seed,
    lastProduced: null,
    outputTokens: 0,
    tokensBought: 0,
    outputBonus: [0, 0, 0, 0],
    outputMiss: 0,
    commonMiss: 0,
    offerSlots: [null, null, null],
    offerLocks: [false, false, false],
  };
}

export function createWaveState(
  run: RunState,
  quota: number,
  config: GameConfig = DEFAULT_CONFIG,
  rng?: RngPort,
  enableBreakdowns = false,
): WaveState {
  run.overclocks.clear();
  const duration = config.baseWaveTime + run.bonusTime;
  return {
    quota,
    delivered: 0,
    timeLeft: duration,
    duration,
    buffers: [0, 0, 0],
    stations: [
      { busy: false, progress: 0 },
      { busy: false, progress: 0 },
      { busy: false, progress: 0 },
      { busy: false, progress: 0 },
    ],
    breakdowns: enableBreakdowns ? scheduleBreakdowns(run.wave, duration, rng) : [],
  };
}

export function toggleOverclock(
  run: RunState,
  stationIndex: StationIndex,
): OverclockToggleResult {
  if (run.overclocks.has(stationIndex)) {
    run.overclocks.delete(stationIndex);
    return { status: 'removed', stationIndex };
  }
  if (run.overclocks.size >= overclockSlots(run.wave)) {
    const oldest = run.overclocks.values().next().value as StationIndex | undefined;
    if (oldest !== undefined) {
      run.overclocks.delete(oldest);
      run.overclocks.add(stationIndex);
      return { status: 'swapped', stationIndex, swappedFrom: oldest };
    }
    return { status: 'rejected', stationIndex };
  }
  run.overclocks.add(stationIndex);
  return { status: 'added', stationIndex };
}

export function stepSimulation(
  run: RunState,
  wave: WaveState,
  dt: number = DEFAULT_CONFIG.fixedStep,
  config: GameConfig = DEFAULT_CONFIG,
): SimulationStepResult {
  const deliveries: DeliveryEvent[] = [];
  let quotaJustMet = false;
  const activatedBreakdowns: StationIndex[] = [];

  if (wave.timeLeft <= 0) {
    return { deliveries, quotaJustMet, waveEnded: true, activatedBreakdowns };
  }

  for (const bd of wave.breakdowns) {
    if (!bd.active) {
      bd.triggerIn -= dt;
      if (bd.triggerIn <= 0) {
        bd.active = true;
        activatedBreakdowns.push(bd.stationIndex);
      }
    }
  }
  if (activatedBreakdowns.length > 0) {
    return { deliveries, quotaJustMet, waveEnded: false, activatedBreakdowns };
  }

  for (let i = 3; i >= 0; i--) {
    const idx = i as StationIndex;
    if (wave.breakdowns.some((b) => b.active && b.stationIndex === idx)) {
      continue;
    }

    const station = wave.stations[i];
    const isLast = i === 3;
    const batch = batchOf(run, idx, config);

    if (!station.busy) {
      const hasInput = i === 0 || wave.buffers[i - 1] >= batch;
      const hasRoom = isLast || wave.buffers[i] + batch <= config.bufferCap;
      if (hasInput && hasRoom) {
        if (i > 0) {
          wave.buffers[i - 1] -= batch;
        }
        station.busy = true;
        station.progress = 0;
      }
    }

    if (!station.busy) {
      continue;
    }

    const speedMult = run.overclocks.has(idx) ? config.ocMultiplier : 1;
    station.progress += dt * speedMult;

    const cycle = cycleTime(i, run.levels[i], config);
    if (station.progress + 1e-9 < cycle) {
      continue;
    }

    station.busy = false;
    if (!isLast) {
      wave.buffers[i] += batch;
    } else {
      for (let n = 0; n < batch; n++) {
        wave.delivered += 1;
        run.totalOrders += 1;
        const isExtra = wave.delivered > wave.quota;
        const pay = isExtra ? config.extraReward : config.reward;
        run.money += pay;
        run.totalEarned += pay;
        deliveries.push({ pay, isExtra, deliveredCount: wave.delivered });
        if (wave.delivered === wave.quota) {
          quotaJustMet = true;
        }
      }
    }
  }

  wave.timeLeft = Math.max(0, wave.timeLeft - dt);

  return {
    deliveries,
    quotaJustMet,
    waveEnded: wave.timeLeft <= 0,
    activatedBreakdowns,
  };
}

export interface AccumulatorAdvanceResult {
  readonly accumulator: number;
  readonly stepsExecuted: number;
  readonly deliveries: DeliveryEvent[];
  readonly quotaJustMet: boolean;
  readonly waveEnded: boolean;
  readonly activatedBreakdowns: StationIndex[];
}

export function advanceWithAccumulator(
  run: RunState,
  wave: WaveState,
  accumulator: number,
  frameDeltaSeconds: number,
  config: GameConfig = DEFAULT_CONFIG,
): AccumulatorAdvanceResult {
  const clampedDelta = Math.max(0, Math.min(config.maxFrameDelta, frameDeltaSeconds));
  let carry = accumulator + clampedDelta;
  let stepsExecuted = 0;
  const deliveries: DeliveryEvent[] = [];
  let quotaJustMet = false;
  const activatedBreakdowns: StationIndex[] = [];

  while (carry + 1e-9 >= config.fixedStep && wave.timeLeft > 0) {
    const res = stepSimulation(run, wave, config.fixedStep, config);
    carry -= config.fixedStep;
    stepsExecuted += 1;
    if (res.deliveries.length > 0) {
      deliveries.push(...res.deliveries);
    }
    if (res.quotaJustMet) {
      quotaJustMet = true;
    }
    if (res.activatedBreakdowns.length > 0) {
      activatedBreakdowns.push(...res.activatedBreakdowns);
      break;
    }
  }

  return {
    accumulator: Math.max(0, carry),
    stepsExecuted,
    deliveries,
    quotaJustMet,
    waveEnded: wave.timeLeft <= 0,
    activatedBreakdowns,
  };
}

export function didWavePass(wave: WaveState): boolean {
  return wave.delivered >= wave.quota;
}
