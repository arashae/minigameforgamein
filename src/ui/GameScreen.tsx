import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import type { GameConfig } from '../config/gameConfig';
import { cycleTime, overclockSlots } from '../core/economy';
import type { RunState, StationIndex, WaveState } from '../core/types';
import { formatDecimal, formatMoney, type GameStrings } from '../ports/locale';
import {
  BoltIcon,
  BrandMark,
  CheckIcon,
  MachineGlyph,
  NextIcon,
  PauseIcon,
  SunIcon,
  CoinIcon,
  CanIcon,
} from './icons';
import { Factory3DLayer, type Factory3DHandle } from './Factory3DLayer';
import { FactoryBackdrop } from './FactoryBackdrop';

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
  strings: GameStrings;
  waveNumber: number;
  money: number;
  delivered: number;
  quota: number;
  initialTimeSec: number;
  levels: readonly [number, number, number, number];
  outputBonus: readonly [number, number, number, number];
  overclockedStations: ReadonlySet<StationIndex>;
  brokenStations: ReadonlyMap<StationIndex, number>;
  liveStatus: string;
  floatingFx: readonly FloatingFeedback[];
  tutorialActive: boolean;
  onToggleStation: (index: StationIndex, isTrusted: boolean) => void;
  onTogglePause: () => void;
}

const REF_BOARD_WIDTH = 398;
const REF_BOARD_HEIGHT = 266;
const REF_STATION_SIZE = 80;
const REF_ARC_RADIUS = 198.5;
const REF_ARC_CENTER_Y = 289;
const REF_RIBBON_STROKE = 62;
const ARC_STEP_RAD = 0.525;
const RIBBON_EXTENT_STEPS = 1.6;
const RING_PAD = 4;

interface StationArcPoint {
  x: number;
  y: number;
}

interface ArcGeometry {
  boardWidth: number;
  scale: number;
  boardHeight: number;
  stationSize: number;
  ringOuterRadius: number;
  iconSize: number;
  ribbonPath: string;
  ribbonStroke: number;
  points: readonly [StationArcPoint, StationArcPoint, StationArcPoint, StationArcPoint];
  chevrons: readonly { x: number; y: number; angleDeg: number }[];
  bufferRows: readonly { x: number; y: number }[];
}

function computeArcGeometry(boardWidth: number): ArcGeometry {
  const safeWidth = Math.max(260, boardWidth);
  const scale = Math.min(1, safeWidth / REF_BOARD_WIDTH);
  const boardHeight = Math.round(REF_BOARD_HEIGHT * scale);
  const stationSize = Math.round(REF_STATION_SIZE * scale);
  const ringOuterRadius = stationSize / 2 + RING_PAD;
  const iconSize = Math.round(stationSize * 0.55);

  const cx = safeWidth / 2;
  const radius = REF_ARC_RADIUS * scale;
  const cy = REF_ARC_CENTER_Y * scale;

  const ribbonStroke = REF_RIBBON_STROKE * scale;
  const startTheta = -RIBBON_EXTENT_STEPS * ARC_STEP_RAD;
  const endTheta = RIBBON_EXTENT_STEPS * ARC_STEP_RAD;
  const startX = cx + radius * Math.sin(startTheta);
  const startY = cy - radius * Math.cos(startTheta);
  const endX = cx + radius * Math.sin(endTheta);
  const endY = cy - radius * Math.cos(endTheta);
  const ribbonPath = `M ${startX.toFixed(1)} ${startY.toFixed(1)} A ${radius.toFixed(1)} ${radius.toFixed(1)} 0 0 1 ${endX.toFixed(1)} ${endY.toFixed(1)}`;

  const points: StationArcPoint[] = [0, 1, 2, 3].map((i) => {
    const theta = (i - 1.5) * ARC_STEP_RAD;
    return {
      x: cx + radius * Math.sin(theta),
      y: cy - radius * Math.cos(theta),
    };
  });

  const chevrons = [0, 1, 2].map((i) => {
    const a = points[i];
    const b = points[i + 1];
    return {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      angleDeg: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
    };
  });

  const bufferOffset = Math.round(16 * scale);
  const bufferRows = [0, 1, 2].map((i) => {
    const targetStation = points[i + 1];
    return {
      x: targetStation.x,
      y: targetStation.y - ringOuterRadius - bufferOffset,
    };
  });

  return {
    boardWidth: safeWidth,
    scale,
    boardHeight,
    stationSize,
    ringOuterRadius,
    iconSize,
    ribbonPath,
    ribbonStroke,
    points: points as [StationArcPoint, StationArcPoint, StationArcPoint, StationArcPoint],
    chevrons,
    bufferRows,
  };
}

export const GameScreen = forwardRef<GameScreenHandle, GameScreenProps>(function GameScreen(
  {
    config,
    strings,
    waveNumber,
    money,
    delivered,
    quota,
    initialTimeSec,
    levels,
    outputBonus,
    overclockedStations,
    brokenStations,
    liveStatus,
    floatingFx,
    tutorialActive,
    onToggleStation,
    onTogglePause,
  },
  ref,
) {
  const brandHeadingRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const timeElRef = useRef<HTMLElement>(null);
  const timeCardRef = useRef<HTMLDivElement>(null);
  const sandTopRef = useRef<SVGRectElement>(null);
  const sandBottomRef = useRef<SVGRectElement>(null);
  const stationRefs = useRef<(HTMLButtonElement | null)[]>([null, null, null, null]);
  const ringRefs = useRef<(HTMLSpanElement | null)[]>([null, null, null, null]);
  const dotRefs = useRef<(HTMLSpanElement | null)[][]>([[], [], []]);
  const factory3dRef = useRef<Factory3DHandle | null>(null);
  const [threeReady, setThreeReady] = useState(false);
  const timeUnitRef = useRef<string>(strings.game.timeUnit);
  timeUnitRef.current = strings.game.timeUnit;

  // Dirty-check cache so 60fps updates only touch changed DOM properties
  const cacheRef = useRef({
    timeText: '',
    urgent: false,
    phase: ['', '', '', ''],
    busy: [false, false, false, false],
    buffers: [-1, -1, -1],
  });

  const [boardWidth, setBoardWidth] = useState<number>(REF_BOARD_WIDTH);

  useEffect(() => {
    brandHeadingRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const el = boardRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setBoardWidth(w);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Reset cached values on wave change so next frame repaints cleanly
  useEffect(() => {
    cacheRef.current = {
      timeText: '',
      urgent: false,
      phase: ['', '', '', ''],
      busy: [false, false, false, false],
      buffers: [-1, -1, -1],
    };
    if (timeCardRef.current) {
      timeCardRef.current.classList.remove('tpf-time-urgent');
    }
  }, [waveNumber]);

  useImperativeHandle(
    ref,
    () => ({
      syncFrame(run: RunState, wave: WaveState) {
        const cache = cacheRef.current;

        // 1. Time readout (tenths in final 5 seconds) + urgency state (dirty-checked)
        const isUrgent = wave.timeLeft > 0 && wave.timeLeft <= 5;
        const secDisplay = isUrgent
          ? `${(Math.max(0.1, Math.ceil(wave.timeLeft * 10 - 1e-9) / 10)).toFixed(1)}${timeUnitRef.current}`
          : `${Math.max(0, Math.ceil(wave.timeLeft - 1e-9))}${timeUnitRef.current}`;
        if (secDisplay !== cache.timeText && timeElRef.current) {
          timeElRef.current.textContent = secDisplay;
          cache.timeText = secDisplay;
        }
        if (isUrgent !== cache.urgent && timeCardRef.current) {
          timeCardRef.current.classList.toggle('tpf-time-urgent', isUrgent);
          cache.urgent = isUrgent;
        }
        // Hourglass sand: top chamber drains, bottom fills.
        const frac = wave.duration > 0 ? Math.max(0, Math.min(1, wave.timeLeft / wave.duration)) : 0;
        if (sandTopRef.current) {
          const h = 15 * frac;
          sandTopRef.current.setAttribute('y', String(18 - h));
          sandTopRef.current.setAttribute('height', String(h));
        }
        if (sandBottomRef.current) {
          const h = 15 * (1 - frac);
          sandBottomRef.current.setAttribute('y', String(33 - h));
          sandBottomRef.current.setAttribute('height', String(h));
        }

        // 2. O(stations) ring sweep (or repair % when broken) + working animation phase vars
        const phases3d: [number, number, number, number] = [0, 0, 0, 0];
        const oc3d: [boolean, boolean, boolean, boolean] = [false, false, false, false];
        const broken3d: [boolean, boolean, boolean, boolean] = [false, false, false, false];
        for (let i = 0; i < 4; i++) {
          const st = wave.stations[i];
          const bd = wave.breakdowns.find((b) => b.active && b.stationIndex === i);
          const cyc = cycleTime(i, run.levels[i], config);
          const phase = bd ? Math.min(1, bd.repair / 100) : st.busy ? Math.min(1, st.progress / cyc) : 0;
          const phaseFixed = phase.toFixed(3);
          phases3d[i] = bd ? 0 : phase;
          oc3d[i] = run.overclocks.has(i as StationIndex);
          broken3d[i] = Boolean(bd);

          const stnEl = stationRefs.current[i];
          const ringEl = ringRefs.current[i];

          const isWorking = !bd && st.busy;
          if (isWorking !== cache.busy[i] && stnEl) {
            stnEl.classList.toggle('is-working', isWorking);
            cache.busy[i] = isWorking;
          }

          if (phaseFixed !== cache.phase[i]) {
            cache.phase[i] = phaseFixed;
            if (ringEl) {
              ringEl.style.setProperty('--p', (phase * 100).toFixed(2));
            }
            if (stnEl) {
              stnEl.style.setProperty('--job-phase', phaseFixed);
              const sway = isWorking && phase > 0 ? Math.sin(phase * Math.PI * 4).toFixed(3) : '0';
              const stroke = isWorking && phase > 0 ? Math.sin(phase * Math.PI).toFixed(3) : '0';
              stnEl.style.setProperty('--job-sway', sway);
              stnEl.style.setProperty('--job-stroke', stroke);
            }
          }

          // 3. Buffer dots above stations 1, 2, 3 (filled from right)
          if (i < 3) {
            const filled = wave.buffers[i];
            if (filled !== cache.buffers[i]) {
              cache.buffers[i] = filled;
              const dots = dotRefs.current[i];
              for (let k = 0; k < config.bufferCap; k++) {
                const dot = dots[k];
                if (!dot) continue;
                const on = k >= config.bufferCap - filled;
                dot.style.backgroundColor = on ? 'var(--wine)' : 'var(--paper)';
                dot.style.borderColor = on ? 'var(--wine)' : 'var(--muted)';
              }
            }
          }
        }
        factory3dRef.current?.updatePhases(
          phases3d,
          oc3d,
          broken3d,
          Math.max(0, overclockSlots(run.wave) - run.overclocks.size),
        );
      },
    }),
    [config],
  );

  const geo = useMemo(() => computeArcGeometry(boardWidth), [boardWidth]);
  const totalSlots = overclockSlots(waveNumber);
  const freeSlots = Math.max(0, totalSlots - overclockedStations.size);
  const goalMet = delivered >= quota;

  const handleStationPointerDown = (
    event: PointerEvent<HTMLButtonElement>,
    index: StationIndex,
  ) => {
    if (tutorialActive) return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    event.preventDefault();
    onToggleStation(index, event.nativeEvent.isTrusted);
  };

  const handleStationKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: StationIndex,
  ) => {
    if (tutorialActive) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onToggleStation(index, event.nativeEvent.isTrusted);
    }
  };

  return (
    <section
      className="tpf-screen-compact tpf-play-surface relative bg-[#F5F3F7] text-[#292929]"
      aria-label={strings.game.regionLabel}
      onContextMenu={(e) => e.preventDefault()}
    >
      <FactoryBackdrop />
      {/* Header: pause on the left, logo on the right */}
      <header dir="ltr" className="relative z-[1] flex min-h-[42px] items-center gap-1.5">
        <button
          type="button"
          onClick={onTogglePause}
          aria-label="توقف بازی"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#EFE5E7] text-[#72001D] text-[13px] font-black transition-transform active:scale-95 max-[360px]:h-9 max-[360px]:w-9"
        >
          <PauseIcon className="h-[17px] w-[17px]" />
        </button>

        <div
          ref={brandHeadingRef}
          tabIndex={-1}
          className="ms-auto flex min-w-0 items-center gap-2 text-[#72001D]"
        >
          <div className="min-w-0 text-right">
            <b className="tpf-display block truncate text-[11px] leading-tight">
              {strings.brand.gameHeaderTitle}
            </b>
            <small className="block truncate text-[9px] text-[#5C5C5C]">
              {strings.brand.gameHeaderSub}
            </small>
          </div>
          <BrandMark className="h-[26px] w-[18px]" />
        </div>
      </header>

      {/* HUD — two columns: day+money on the right, time+orders on the left */}
      <div
        dir="rtl"
        className="tpf-rise-in relative z-[1] mt-3 grid grid-cols-2 gap-2.5 text-right"
      >
        {/* Right column: day, money */}
        <div className="grid min-w-0 content-start gap-2.5">
          <div className="flex items-center gap-2.5 rounded-[16px] border border-[#E8D5DB] bg-white/85 shadow-[0_8px_24px_rgba(114,0,29,0.10)] backdrop-blur-md px-3.5 py-2 max-[360px]:px-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-[#FBEBEF] text-[#E8A90C]">
              <SunIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[9.5px] font-bold text-[#8A6D74]">{strings.game.wave}</span>
              <b dir="ltr" translate="no" className="tpf-num block whitespace-nowrap text-left text-[19px] font-extrabold leading-[1.2] text-[#292929]">
                {waveNumber}
              </b>
            </span>
          </div>
          <div id="hud-money-card" className="flex items-center gap-2.5 rounded-[16px] border border-[#E8D5DB] bg-white/85 shadow-[0_8px_24px_rgba(114,0,29,0.10)] backdrop-blur-md px-3.5 py-2 max-[360px]:px-2.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-[#FFF6D6]">
              <CoinIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[9.5px] font-bold text-[#8A6D74]">{strings.game.money}</span>
              <b key={money} dir="ltr" translate="no" className="tpf-num tpf-hud-bump block whitespace-nowrap text-left text-[19px] font-extrabold leading-[1.2] text-[#292929]">
                {formatMoney(money)}
              </b>
            </span>
          </div>
        </div>

        {/* Left column: time, orders */}
        <div className="grid min-w-0 content-start gap-2.5">
          <div ref={timeCardRef} className="flex items-center gap-2.5 rounded-[16px] border border-[#E8D5DB] bg-white/85 shadow-[0_8px_24px_rgba(114,0,29,0.10)] backdrop-blur-md px-3.5 py-2 max-[360px]:px-2.5">
            <span dir="ltr" className="flex shrink-0 items-center">
              <svg aria-hidden="true" viewBox="0 0 24 36" className="h-[30px] w-[20px]">
                <defs>
                  <clipPath id="tpf-hourglass-clip">
                    <path d="M2 3h20l-8 15 8 15H2l8-15Z" />
                  </clipPath>
                </defs>
                <g clipPath="url(#tpf-hourglass-clip)">
                  <rect x="0" y="0" width="24" height="36" fill="rgba(114,0,29,0.08)" />
                  <rect ref={sandTopRef} x="0" y="3" width="24" height="15" fill="#E8A90C" />
                  <rect ref={sandBottomRef} x="0" y="33" width="24" height="0" fill="#E8A90C" />
                </g>
                <path d="M2 3h20l-8 15 8 15H2l8-15Z" fill="none" stroke="#72001D" strokeWidth="1.7" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[9.5px] font-bold text-[#8A6D74]">{strings.game.time}</span>
              <b ref={timeElRef} dir="ltr" translate="no" className="tpf-num block whitespace-nowrap text-left text-[19px] font-extrabold leading-[1.2] text-[#72001D]">
                {initialTimeSec}
                {strings.game.timeUnit}
              </b>
            </span>
          </div>
          <div
            id="hud-orders-card"
            className={`flex items-center gap-2.5 rounded-[16px] border border-[#E8D5DB] bg-white/85 shadow-[0_8px_24px_rgba(114,0,29,0.10)] backdrop-blur-md px-3.5 py-2 transition-colors duration-300 max-[360px]:px-2.5 ${
              goalMet ? 'tpf-goal-pop bg-[#E7F6E9] text-[#14532D]' : 'text-[#292929]'
            }`}
          >
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-[#FBEBEF]">
              <CanIcon className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className={`flex items-center gap-1 truncate text-[9.5px] font-bold ${goalMet ? 'text-[#166534]' : 'text-[#8A6D74]'}`}>
                {goalMet && <CheckIcon className="h-2.5 w-2.5 shrink-0" />}
                <span className="truncate">{goalMet ? strings.game.goalMet : strings.game.orders}</span>
              </span>
              <b key={delivered} dir="ltr" translate="no" className="tpf-num tpf-hud-bump block whitespace-nowrap text-left text-[19px] font-extrabold leading-[1.2]">
                {delivered}/{quota}
              </b>
            </span>
          </div>
        </div>
      </div>

      {/* Factory Board — STRICTLY dir="ltr" so circular arc, chevrons, buffer dots, and progress rings never flip in RTL */}
      <div
        id="factory-board"
        ref={boardRef}
        dir="ltr"
        className="tpf-rise-in relative mt-4 w-full overflow-visible"
        style={{ height: `${geo.boardHeight}px` }}
      >
        {/* Smooth rounded-endcap crescent ribbon SVG centered on exact station arc */}
        <svg
          aria-hidden="true"
          width={geo.boardWidth}
          height={geo.boardHeight}
          viewBox={`0 0 ${geo.boardWidth} ${geo.boardHeight}`}
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          <path
            d={geo.ribbonPath}
            fill="none"
            stroke="#EFE5E7"
            strokeWidth={geo.ribbonStroke}
            strokeLinecap="round"
          />
        </svg>

        {/* Procedural Three.js 3D Station Animations (falls back to 2D SVG icons if unavailable) */}
        <Factory3DLayer
          ref={factory3dRef}
          width={geo.boardWidth}
          height={geo.boardHeight}
          scale={geo.scale}
          points={geo.points}
          overclockedStations={overclockedStations}
          brokenStations={brokenStations}
          onReadyChange={setThreeReady}
        />

        {/* Flow chevrons at exact chord midpoints */}
        {geo.chevrons.map((ch, idx) => (
          <span
            key={`flow-${idx}`}
            aria-hidden="true"
            className="tpf-chevron-flow pointer-events-none absolute z-[1] text-[#72001D]"
            style={{
              left: `${ch.x}px`,
              top: `${ch.y}px`,
              transform: `translate(-50%, -50%) rotate(${ch.angleDeg.toFixed(1)}deg)`,
              animationDelay: `${idx * 0.28}s`,
            }}
          >
            <NextIcon className="h-[15px] w-[15px]" />
          </span>
        ))}

        {/* Buffer dot rows drawn above Processing (0), Packaging (1), Delivery (2) */}
        {geo.bufferRows.map((pos, bufIdx) => (
          <span
            key={`buf-${bufIdx}`}
            id={`buffer-row-${bufIdx}`}
            aria-hidden="true"
            className="pointer-events-none absolute z-[1] grid -translate-x-1/2 justify-items-center"
            style={{
              left: `${pos.x}px`,
              top: `${pos.y}px`,
            }}
          >
            <span className="flex gap-1" dir="ltr">
              {Array.from({ length: config.bufferCap }, (_, dotIdx) => (
                <span
                  key={dotIdx}
                  ref={(el) => {
                    dotRefs.current[bufIdx][dotIdx] = el;
                  }}
                  className="tpf-buffer-dot block h-2.5 w-2.5 rounded-full border-2 border-[#5C5C5C] bg-[#F5F3F7]"
                />
              ))}
            </span>
          </span>
        ))}

        {/* Four Circular Stations */}
        {config.stations.map((station, idx) => {
          const stIdx = idx as StationIndex;
          const stationName = strings.stations[stIdx];
          const pt = geo.points[idx];
          const isOverclocked = overclockedStations.has(stIdx);
          const repairPct = brokenStations.get(stIdx);
          const isBroken = repairPct !== undefined;
          const batch = Math.min(config.bufferCap, 1 + (outputBonus[stIdx] ?? 0));
          const effectiveCycle =
            cycleTime(stIdx, levels[stIdx], config) / (isOverclocked ? config.ocMultiplier : 1);
          const stationFx = floatingFx.filter((f) => f.stationIndex === stIdx);

          return (
            <button
              key={station.name}
              id={`station-${idx}`}
              ref={(el) => {
                stationRefs.current[idx] = el;
              }}
              type="button"
              aria-label={
                isBroken
                  ? `${stationName} خراب شده، ${repairPct}% تعمیر شده، برای تعمیر بزنید`
                  : strings.game.overclockAria(stationName)
              }
              aria-pressed={isOverclocked}
              onPointerDown={(e) => handleStationPointerDown(e, stIdx)}
              onKeyDown={(e) => handleStationKeyDown(e, stIdx)}
              className={`tpf-stn absolute z-[2] grid -translate-x-1/2 justify-items-center gap-1 border-0 bg-transparent p-0 transition-transform active:scale-95 ${
                isOverclocked ? 'is-overclocked' : ''
              }`}
              style={{
                left: `${pt.x}px`,
                top: `${pt.y - geo.ringOuterRadius}px`,
              }}
            >
              {/* Conic-sweep progress ring (always visible even when overclocked) */}
              <span
                ref={(el) => {
                  ringRefs.current[idx] = el;
                }}
                className="tpf-ring block rounded-full p-1"
              >
                <span
                  key={`${isOverclocked ? 'oc' : 'base'}-${isBroken ? 'broken' : 'ok'}`}
                  className={`tpf-disk tpf-disk-depth tpf-station-pop relative grid place-items-center rounded-full text-white transition-all ${
                    isBroken ? 'tpf-broken-wiggle grayscale opacity-55' : ''
                  } ${threeReady && isOverclocked ? 'tpf-oc-pulse' : ''}`}
                  style={{
                    width: `${geo.stationSize}px`,
                    height: `${geo.stationSize}px`,
                    background: threeReady
                      ? isOverclocked
                        ? 'radial-gradient(circle at 35% 28%, #fff6b0, #ffd75e 55%, #f5a300)'
                        : 'radial-gradient(circle at 35% 28%, #ffffff, #f2e8eb 68%, #e3c7ce)'
                      : undefined,
                    backgroundColor: !threeReady ? (isOverclocked ? '#FFD75E' : station.color) : undefined,
                  }}
                >
                  <span
                    className={`grid place-items-center transition-opacity ${threeReady ? 'opacity-0' : 'opacity-100'}`}
                    style={{ width: `${geo.iconSize}px`, height: `${geo.iconSize}px` }}
                  >
                    <MachineGlyph art={station.art} className="h-full w-full" />
                  </span>

                  {/* Top-left breakdown alert badge */}
                  {isBroken && (
                    <span
                      aria-hidden="true"
                      className="tpf-badge-pulse absolute -top-[5px] -left-[7px] grid h-[22px] w-[22px] place-items-center rounded-full border-2 border-[#FDFDFD] bg-[#B91C1C] text-[12px] font-black text-white shadow-sm"
                    >
                      !
                    </span>
                  )}

                  {/* Top-right overclock bolt badge (hidden when 3D bolt badge renders) */}
                  {!threeReady && (
                    <span
                      aria-hidden="true"
                      className="tpf-oc-badge absolute -top-[5px] -right-[7px] hidden h-[22px] w-[22px] place-items-center rounded-full border-2 border-[#FDFDFD] bg-[#C50032] text-[#FFFFFF] shadow-sm"
                    >
                      <BoltIcon className="h-3 w-3" />
                    </span>
                  )}

                  {/* Batch output badge when > 1 */}
                  {batch > 1 && (
                    <span
                      aria-hidden="true"
                      dir="ltr"
                      className="absolute -bottom-[6px] left-1/2 -translate-x-1/2 rounded-full border border-[#FDFDFD] bg-[#72001D] px-1.5 py-0.5 text-[9px] font-extrabold text-[#FFD75E] shadow-sm"
                    >
                      ×{batch}
                    </span>
                  )}
                </span>
              </span>

              {/* Station Caption (auto/rtl safe for Persian text) */}
              <span
                dir="rtl"
                className="text-center text-[12px] font-bold leading-[1.3] text-[#292929]"
              >
                {stationName}
                <small
                  dir="rtl"
                  translate="no"
                  className="block whitespace-nowrap text-[10.5px] font-semibold text-[#5C5C5C] tabular-nums"
                >
                  {isBroken ? (
                    <span key={repairPct} className="tpf-hud-bump inline-block">
                      {`تعمیر ${repairPct}%`}
                    </span>
                  ) : (
                    strings.game.formatRate(formatDecimal(effectiveCycle))
                  )}
                </small>
              </span>

              {/* Floating feedback (+$pay or No free charge) */}
              {stationFx.map((fx) => (
                <span
                  key={fx.id}
                  dir={fx.variant === 'pay' ? 'ltr' : 'rtl'}
                  translate={fx.variant === 'pay' ? 'no' : undefined}
                  aria-hidden="true"
                  className={`tpf-fx-float pointer-events-none absolute -top-1 left-1/2 z-[3] whitespace-nowrap rounded-full border-[1.5px] px-2.5 py-0.5 text-[12px] font-extrabold shadow-sm ${
                    fx.variant === 'reject'
                      ? 'border-[#292929] bg-[#292929] text-[#FFFFFF]'
                      : 'tpf-num border-[#E3C7CE] bg-[#FDFDFD] text-[#72001D]'
                  }`}
                >
                  {fx.text}
                </span>
              ))}
            </button>
          );
        })}
      </div>

      {/* Display-Only Charge Hub */}
      <div id="oc-hub" className="relative z-[1] mt-3 grid justify-items-center">
        <div
          aria-hidden="true"
          className="grid h-[124px] w-[124px] place-items-center rounded-full border-2 border-dashed border-[#E3C7CE] bg-white/40"
        >
          <div className="flex flex-wrap items-center justify-center gap-2 px-3">
            {Array.from({ length: totalSlots }, (_, idx) => {
              const isFree = idx < freeSlots;
              return (
                <span
                  key={`${idx}-${isFree ? 'free' : 'used'}`}
                  className={`tpf-bolt-pop grid h-9 w-9 place-items-center rounded-full transition-all ${
                    isFree
                      ? 'border-2 border-[#B88B1A] bg-[#FFD75E] text-[#573B00] shadow-sm'
                      : 'border-2 border-dashed border-[#E3C7CE] bg-transparent text-transparent'
                  }`}
                >
                  {isFree ? <BoltIcon className="h-4 w-4" /> : null}
                </span>
              );
            })}
          </div>
        </div>

        <p className="mt-2 text-[11px] font-bold uppercase text-[#72001D] tabular-nums">
          {strings.game.overclockLabel(freeSlots, totalSlots)}
        </p>
      </div>

      {/* Screen-reader live region */}
      <p role="status" aria-live="polite" className="sr-only">
        {liveStatus}
      </p>
    </section>
  );
});
