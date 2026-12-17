import { DEFAULT_CONFIG, type GameConfig } from '../config/gameConfig';
import { cycleTime, overclockSlots } from './economy';
import type {
  DeliveryEvent,
  OverclockToggleResult,
  RunState,
  SimulationStepResult,
  StationIndex,
  WaveState,
} from './types';

export function createRunState(
  config: GameConfig = DEFAULT_CONFIG,
  extraStartMoney = 0,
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
  };
}

export function createWaveState(
  run: RunState,
  quota: number,
  config: GameConfig = DEFAULT_CONFIG,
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

  if (wave.timeLeft <= 0) {
    return { deliveries, quotaJustMet, waveEnded: true };
  }

  for (let i = 3; i >= 0; i--) {
    const station = wave.stations[i];
    const isLast = i === 3;

    if (!station.busy) {
      const hasInput = i === 0 || wave.buffers[i - 1] > 0;
      const hasRoom = isLast || wave.buffers[i] < config.bufferCap;
      if (hasInput && hasRoom) {
        if (i > 0) {
          wave.buffers[i - 1] -= 1;
        }
        station.busy = true;
        station.progress = 0;
      }
    }

    if (!station.busy) {
      continue;
    }

    const speedMult = run.overclocks.has(i as StationIndex) ? config.ocMultiplier : 1;
    station.progress += dt * speedMult;

    const cycle = cycleTime(i, run.levels[i], config);
    if (station.progress + 1e-9 < cycle) {
      continue;
    }

    station.busy = false;
    if (!isLast) {
      wave.buffers[i] += 1;
    } else {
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

  wave.timeLeft = Math.max(0, wave.timeLeft - dt);

  return {
    deliveries,
    quotaJustMet,
    waveEnded: wave.timeLeft <= 0,
  };
}

export interface AccumulatorAdvanceResult {
  readonly accumulator: number;
  readonly stepsExecuted: number;
  readonly deliveries: DeliveryEvent[];
  readonly quotaJustMet: boolean;
  readonly waveEnded: boolean;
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
  }

  return {
    accumulator: Math.max(0, carry),
    stepsExecuted,
    deliveries,
    quotaJustMet,
    waveEnded: wave.timeLeft <= 0,
  };
}

export function didWavePass(wave: WaveState): boolean {
  return wave.delivered >= wave.quota;
}
