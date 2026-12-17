import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { GameConfig } from '../config/gameConfig';
import { cycleTime, overclockSlots } from '../core/economy';
import type { RunState, StationIndex, WaveState } from '../core/types';
import { Icon, Piece } from './RobiArt';
import { fa, firstShift, gameHint, rememberShift, stationNames } from './gameHints';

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
  overclockedStations: ReadonlySet<StationIndex>;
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
  onPause: () => void;
}

interface Readout {
  seconds: number;
  age: number;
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
  let lastQueue = -1;
  let motionOff = reduced.matches;

  return {
    syncFrame(run, wave) {
      const changedMotion = reduced.matches !== motionOff;
      motionOff = reduced.matches;
      const seconds = Math.max(0, Math.ceil(wave.timeLeft - 1e-9));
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
      if (seconds !== lastSecond || queue !== lastQueue) {
        lastSecond = seconds;
        lastQueue = queue;
        update({ seconds, age: wave.duration - seconds, queue });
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

const sparks = Array.from({ length: 7 }, (_, i) => {
  const angle = (i * 2 * Math.PI) / 7;
  return {
    '--x': `${Math.round(Math.cos(angle) * 65)}px`,
    '--y': `${Math.round(Math.sin(angle) * 52 - 40)}px`,
  } as CSSProperties;
});

function Feedback({ fx }: { fx: FloatingFeedback }) {
  const paid = fx.variant === 'pay';
  const value = paid
    ? fx.text.replace(/\$/g, '').replace(/[0-9]/g, (digit) => fa(Number(digit)))
    : fx.text;
  return (
    <>
      <span className="puff" dir={paid ? 'ltr' : 'rtl'} aria-hidden="true">
        {value}
      </span>
      {paid && <i className="dust" aria-hidden="true" />}
    </>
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
    overclockedStations,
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
    onPause,
  },
  ref,
) {
  const plant = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLSpanElement>(null);
  const goal = useRef<HTMLDivElement>(null);
  const line = useRef<GameScreenHandle | null>(null);
  const [intro] = useState(() => waveNumber === 1 && firstShift());
  const [readout, setReadout] = useState<Readout>({ seconds: initialTimeSec, age: 0, queue: -1 });
  const slots = overclockSlots(waveNumber);
  const free = slots - overclockedStations.size;
  const quick = mode === 'quick';
  const duel = quick && targetOrders !== undefined;
  const tip = gameHint({
    ...readout,
    intro,
    waiting,
    wave: waveNumber,
    delivered,
    quota,
    slots,
    powered: overclockedStations,
    bonus: config.extraReward,
  });

  useLayoutEffect(() => {
    if (!plant.current) return;
    line.current = bindLine(plant.current, config, setReadout);
    heading.current?.focus({ preventScroll: true });
    return () => {
      line.current = null;
    };
  }, [config, waveNumber]);

  useImperativeHandle(
    ref,
    () => ({
      syncFrame(run: RunState, wave: WaveState) {
        line.current?.syncFrame(run, wave);
      },
    }),
    [],
  );

  useEffect(() => {
    if (!waiting && intro) rememberShift();
  }, [waiting, intro]);

  useLayoutEffect(() => {
    plant.current?.querySelectorAll('.station').forEach((station, i) => {
      station.classList.toggle('hint', tip.station === i);
    });
  }, [tip.station]);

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
    const level = fa(levels[i]);
    const effects = floatingFx.filter((fx) => fx.stationIndex === i);
    const latest = effects[effects.length - 1];
    const celebrate = i === 3 && (delivered === quota || (waveNumber === 1 && delivered === 7));
    return (
      <button
        type="button"
        className={`station s${i}`}
        data-station={i}
        id={`station-${i}`}
        aria-label={`${stationNames[i]}، سطح ${level}`}
        aria-pressed={powered}
        onPointerDown={(e) => press(e, i)}
        onKeyDown={(e) => keyboard(e, i)}
        onClick={(e) => {
          // Assistive technology can activate a button without a pointer or key event.
          if (!paused && e.detail === 0) onToggleStation(i, e.nativeEvent.isTrusted);
        }}
      >
        <i className="boost" aria-hidden="true">
          <Icon name="bolt" />
          <bdi dir="ltr">×۲</bdi>
        </i>
        <Piece index={i} />
        {i === 1 && (
          <>
            <i className="steam" />
            <i className="steam alt" />
          </>
        )}
        <span className="s-label">
          <i className="active-gauge">
            <i />
          </i>
          {stationNames[i]} <b>{level}</b>
        </span>
        {(powered || celebrate) &&
          sparks.map((style, k) => (
            <i
              key={`${celebrate ? delivered : 0}-${k}`}
              className="burst motion-reduce:hidden"
              style={style}
              aria-hidden="true"
            />
          ))}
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
                className={readout.seconds <= 5 ? 'urgent' : ''}
                aria-label={`${fa(readout.seconds)} ثانیه مونده`}
              >
                {fa(readout.seconds)}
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
        <div className="coach">
          <div className={`actor ${tip.mood}`} id="foreman" aria-hidden="true" />
          <div className="bubble" role="status" id="line">
            {tip.line}
          </div>
          <div className="power">
            <Icon name="bolt" />
            <span id="slots" aria-label={`${fa(free)} شارژ آزاد از ${fa(slots)}`}>
              {fa(free)} آزاد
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
