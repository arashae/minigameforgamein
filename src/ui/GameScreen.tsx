import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { GameConfig } from '../config/gameConfig';
import { cycleTime, overclockSlots } from '../core/economy';
import type { BreakdownState, RunState, StationIndex, WaveState } from '../core/types';
import { Icon, Piece } from './RobiArt';
import { fa, stationNames } from './gameHints';

export interface FloatingFeedback {
  readonly id: number;
  readonly stationIndex: StationIndex;
  readonly text: string;
  readonly variant: 'pay' | 'reject';
}

export interface GameScreenHandle {
  syncFrame(run: RunState, wave: WaveState): void;
}

interface GameScreenProps {
  config: GameConfig;
  waveNumber: number;
  money: number;
  delivered: number;
  quota: number;
  initialTimeSec: number;
  levels: readonly [number, number, number, number];
  outputBonus: readonly [number, number, number, number];
  overclockedStations: ReadonlySet<StationIndex>;
  breakdowns: readonly BreakdownState[];
  muted: boolean;
  liveStatus: string;
  floatingFx: readonly FloatingFeedback[];
  paused: boolean;
  onToggleStation: (index: StationIndex, isTrusted: boolean) => void;
  onToggleMute: () => void;
  mode: 'quick' | 'survival';
  targetOrders?: number;
  totalOrders: number;
  waiting: boolean;
  onboardingStep: number;
  onPause: () => void;
  onPlayTickToc?: (secondsLeft: number) => void;
}

interface Readout {
  seconds: number;
  tenths: number;
  queue: number;
}

function translateMachine(index: number, phase: number): string {
  const angle = phase * Math.PI;
  if (index === 3) return `${Math.sin(angle) * 8}px ${-Math.abs(Math.sin(5 * angle)) * 2}px`;
  if (index === 2) return `0 ${7 * phase ** 4}px`;
  return `${Math.sin(4 * angle) * 1.4}px 0`;
}

// Cache the four stations and their conveyor parts once per wave. The app owns
// the only simulation clock. React only needs a snapshot for whole seconds and jams.
function bindLine(
  plant: HTMLDivElement,
  config: GameConfig,
  update: (readout: Readout) => void,
  onWholeSecond?: (sec: number) => void,
): GameScreenHandle {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const stations = Array.from(plant.querySelectorAll<HTMLButtonElement>('.station'), (button) => ({
    button,
    piece: button.querySelector<HTMLElement>('.piece')!,
    gauge: button.querySelector<HTMLElement>('.active-gauge i')!,
    phase: -1,
  }));
  const belts = Array.from(plant.querySelectorAll<HTMLElement>('.conveyor'), (belt) => ({
    belt,
    moving: belt.querySelector<HTMLElement>('.moving')!,
    icons: Array.from(belt.querySelectorAll<SVGElement>('.queue svg')),
  }));
  const queues = [
    belts[0].icons,
    Array.from(plant.querySelectorAll('#pipe i')).reverse(),
    belts[1].icons,
  ];
  const counts = [-1, -1, -1];
  let lastSecond = -1;
  let lastTenths = -1;
  let lastQueue = -1;
  let motionOff = reduced.matches;

  return {
    syncFrame(run, wave) {
      const changedMotion = reduced.matches !== motionOff;
      motionOff = reduced.matches;
      const seconds = Math.max(0, Math.ceil(wave.timeLeft - 1e-9));
      const tenths = Math.max(0, Math.ceil(wave.timeLeft * 10 - 1e-9) / 10);
      if (seconds !== lastSecond && seconds <= 5 && seconds >= 1 && lastSecond !== -1) {
        onWholeSecond?.(seconds);
      }
      let queue = -1;
      for (const { index } of config.stations) {
        if (index !== 3) {
          const filled = wave.buffers[index];
          if (filled !== counts[index]) {
            counts[index] = filled;
            queues[index].forEach((icon, slot) => icon.classList.toggle('filled', slot < filled));
          }
          if (filled >= config.bufferCap - 1 && !run.overclocks.has((index + 1) as StationIndex)) {
            queue = index;
          }
        }

        const job = wave.stations[index];
        const node = stations[index];
        const phase = job.busy
          ? Math.min(1, job.progress / cycleTime(index, run.levels[index], config))
          : 0;
        if (phase === node.phase && !changedMotion) continue;
        if (job.busy !== node.phase > 0) node.button.classList.toggle('busy', job.busy);
        node.gauge.style.transform = `scaleX(${phase})`;
        node.piece.style.translate = motionOff ? '' : translateMachine(index, phase);
        if (index === 0 || index === 2) {
          const { belt, moving } = belts[index / 2];
          const shift = (index === 0 ? -1 : 1) * phase * 1.35;
          belt.style.backgroundPosition = motionOff ? '' : `${shift}em 0`;
          if (motionOff) moving.hidden = true;
          else if (phase < node.phase && wave.buffers[index] <= 1) moving.hidden = false;
        }
        node.phase = phase;
      }
      const timeChanged = seconds <= 5 ? tenths !== lastTenths : seconds !== lastSecond;
      if (timeChanged || queue !== lastQueue) {
        lastSecond = seconds;
        lastTenths = tenths;
        lastQueue = queue;
        update({ seconds, tenths, queue });
      }
    },
  };
}

function Conveyor({ fruit, capacity }: { fruit: boolean; capacity: number }) {
  const name = fruit ? 'fruit' : 'tin';
  return (
    <div className="conveyor" aria-hidden="true">
      <div className="queue">
        {Array.from({ length: capacity }, (_, i) => (
          <Icon key={i} name={name} />
        ))}
      </div>
      <span
        className="moving"
        hidden
        onAnimationEnd={(e) => {
          e.currentTarget.hidden = true;
        }}
      >
        <Icon name={name} />
      </span>
    </div>
  );
}

function Feedback({ fx }: { fx: FloatingFeedback }) {
  const paid = fx.variant === 'pay';
  const value = paid
    ? fx.text.replace(/\$/g, '').replace(/[0-9]/g, (digit) => fa(Number(digit)))
    : fx.text;
  return (
    <span className="puff" dir={paid ? 'ltr' : 'rtl'} aria-hidden="true">
      {value}
    </span>
  );
}

export const GameScreen = forwardRef<GameScreenHandle, GameScreenProps>(function GameScreen(
  {
    config,
    waveNumber,
    money,
    delivered,
    quota,
    initialTimeSec,
    levels,
    outputBonus,
    overclockedStations,
    breakdowns,
    muted,
    liveStatus,
    floatingFx,
    paused,
    onToggleStation,
    onToggleMute,
    mode,
    targetOrders,
    totalOrders,
    waiting,
    onboardingStep,
    onPause,
    onPlayTickToc,
  },
  ref,
) {
  const plant = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLSpanElement>(null);
  const goal = useRef<HTMLDivElement>(null);
  const line = useRef<GameScreenHandle | null>(null);
  const [readout, setReadout] = useState<Readout>({
    seconds: initialTimeSec,
    tenths: initialTimeSec,
    queue: -1,
  });
  const slots = overclockSlots(waveNumber);
  const free = slots - overclockedStations.size;
  const quick = mode === 'quick';
  const duel = quick && targetOrders !== undefined;

  useLayoutEffect(() => {
    if (!plant.current) return;
    line.current = bindLine(plant.current, config, setReadout, onPlayTickToc);
    heading.current?.focus({ preventScroll: true });
    return () => {
      line.current = null;
    };
  }, [config, waveNumber, onPlayTickToc]);

  useImperativeHandle(
    ref,
    () => ({
      syncFrame(run: RunState, wave: WaveState) {
        line.current?.syncFrame(run, wave);
      },
    }),
    [],
  );

  useLayoutEffect(() => {
    plant.current?.querySelectorAll('.station').forEach((station, i) => {
      const needsHint = (waiting && onboardingStep === 1 && i === 0) || readout.queue + 1 === i;
      station.classList.toggle('hint', needsHint);
    });
  }, [waiting, onboardingStep, readout.queue]);

  useEffect(() => {
    if (delivered > 0 && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      goal.current?.animate?.([{ scale: '1' }, { scale: '1.12' }, { scale: '1' }], { duration: 270 });
    }
  }, [delivered]);

  function press(e: PointerEvent<HTMLButtonElement>, index: StationIndex) {
    if (paused || e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    onToggleStation(index, e.nativeEvent.isTrusted);
  }

  function keyboard(e: KeyboardEvent<HTMLButtonElement>, index: StationIndex) {
    if (paused || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    if (!e.repeat) onToggleStation(index, e.nativeEvent.isTrusted);
  }

  function station(i: StationIndex) {
    const powered = overclockedStations.has(i);
    const broken = breakdowns.find((b) => b.active && b.stationIndex === i);
    const level = fa(levels[i]);
    const batch = Math.min(config.bufferCap, 1 + (outputBonus[i] ?? 0));
    const effects = floatingFx.filter((fx) => fx.stationIndex === i);
    const latest = effects[effects.length - 1];
    return (
      <button
        type="button"
        className={`station s${i}${broken ? ' broken' : ''}`}
        data-station={i}
        id={`station-${i}`}
        aria-label={
          broken
            ? `${stationNames[i]} خراب شده، ${fa(broken.repair)}٪ تعمیر شده — برای تعمیر ضربه بزنید`
            : `${stationNames[i]}، سطح ${level}`
        }
        aria-pressed={powered}
        onPointerDown={(e) => press(e, i)}
        onKeyDown={(e) => keyboard(e, i)}
        onClick={(e) => {
          if (!paused && e.detail === 0) onToggleStation(i, e.nativeEvent.isTrusted);
        }}
      >
        {broken ? (
          <i className="broken-badge" aria-hidden="true">
            ! {fa(broken.repair)}٪
          </i>
        ) : (
          <i className="boost" aria-hidden="true">
            <Icon name="bolt" />
            <bdi dir="ltr">×۲</bdi>
          </i>
        )}
        <Piece index={i} />
        <span className="s-label">
          <i className="active-gauge">
            <i />
          </i>
          {stationNames[i]} <b>{level}</b>
          {batch > 1 && <em className="batch-tag">×{fa(batch)}</em>}
        </span>
        {latest && <Feedback key={latest.id} fx={latest} />}
      </button>
    );
  }

  return (
    <section
      className={paused ? 'screen stopped' : 'screen'}
      id="play"
      lang="fa"
      dir="rtl"
      aria-label="خط تولید رب"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="rig">
        <div className="play-head">
          <div className="controls">
            <button
              type="button"
              className="circle"
              aria-label="توقف بازی"
              onClick={onPause}
              data-do="pause"
            >
              <Icon name="pause" />
            </button>
            <span id="game-mode" tabIndex={-1} ref={heading}>
              {duel ? 'رقابت' : quick ? 'چالش سریع' : 'بقا'} · {fa(totalOrders)}
              {duel && ` از ${fa(targetOrders)}`} قوطی
            </span>
            <button
              type="button"
              className="circle"
              data-do="sound"
              onClick={onToggleMute}
              aria-label={muted ? 'وصل صدا' : 'قطع صدا'}
            >
              <Icon name={muted ? 'muted' : 'sound'} />
            </button>
          </div>
          <div className="hud">
            <div id="wave">
              دور {fa(waveNumber)}
              {quick && ' از ۳'}
            </div>
            <div id="goal" className={delivered >= quota ? 'met' : ''} ref={goal}>
              <Icon name="tin" />
              <span id="orders" aria-live="polite">
                {fa(delivered)} از {fa(quota)}
              </span>
            </div>
            <div>
              <Icon name="coin" />
              <span id="money" aria-label={`${fa(money)} سکه`}>
                {fa(money)}
              </span>
            </div>
            <div className="watch" role="timer">
              <b
                id="time"
                dir="ltr"
                className={readout.seconds <= 5 ? 'urgent' : ''}
                aria-label={`${fa(readout.seconds)} ثانیه مونده`}
              >
                {readout.seconds <= 5 && readout.tenths > 0
                  ? readout.tenths.toFixed(1)
                  : fa(readout.seconds)}
              </b>
            </div>
          </div>
        </div>
        <div id="plant" ref={plant}>
          <div className="wall" aria-hidden="true" />
          <div id="pipe" aria-hidden="true">
            {Array.from({ length: config.bufferCap }, (_, i) => (
              <i key={i} />
            ))}
          </div>
          <div className="deck" id="farm">
            {station(0)}
            {station(1)}
            <Conveyor fruit capacity={config.bufferCap} />
          </div>
          <div className="deck" id="dock">
            {station(2)}
            {station(3)}
            <Conveyor fruit={false} capacity={config.bufferCap} />
          </div>
        </div>
        <div className="coach clean-coach">
          <div className="bubble" role="status" id="line">
            {breakdowns.some((b) => b.active)
              ? 'دستگاه خراب شده! چند بار روش بزن تا تعمیر بشه.'
              : waiting && onboardingStep === 1
                ? 'شروع: روی «گوجه» (یا هر دستگاه کندتر) بزن تا سرعتش ۲ برابر بشه!'
                : onboardingStep === 2 && delivered < quota
                  ? 'عالی! هر جا صفِ بین دستگاه‌ها پر شد، اورکلاک رو بفرست روی دستگاه بعدی.'
                  : delivered >= quota
                    ? `آفرین! حدنصاب پر شد · هر قوطی اضافه ${fa(config.extraReward)} سکه می‌ده.`
                    : readout.queue >= 0
                      ? `صف ${stationNames[readout.queue]} پر شده — ${stationNames[readout.queue + 1]} رو اورکلاک کن.`
                      : 'روی دستگاه‌های گلوگاه بزن تا سرعتشون ۲ برابر بشه.'}
          </div>
          <div className="power">
            <Icon name="bolt" />
            <span id="slots" aria-label={`${fa(free)} شارژ آزاد از ${fa(slots)}`}>
              {fa(free)} / {fa(slots)} آزاد
            </span>
          </div>
        </div>
      </div>
      <p role="status" className="sr-only">
        {liveStatus}
      </p>
    </section>
  );
});
