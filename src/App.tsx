import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_CONFIG, type ScoreRecord } from './config/gameConfig';
import { createDemandModel } from './core/demandModel';
import {
  adjustShopSeconds,
  applyOutputUpgrade,
  computeCompositeScore,
  confirmShopPurchase,
  cycleTime,
  getAdaptiveDemandInfo,
  overclockSlots,
  prepareRunShopOffers,
  skipShop,
  toggleShopOfferSelection,
} from './core/economy';
import {
  advanceWithAccumulator,
  batchOf,
  createRunState,
  createWaveState,
  didWavePass,
  tapRepairBreakdown,
  toggleOverclock,
} from './core/simulation';
import type {
  LeaderboardPeriod,
  RunState,
  ScreenId,
  ShopState,
  StationIndex,
  WaveState,
} from './core/types';
import { WebAudioSink } from './ports/audio';
import { BrowserClock } from './ports/clock';
import { browserHaptics } from './ports/haptics';
import { formatMoney, STRINGS } from './ports/locale';
import { BoltIcon } from './ui/icons';
import { createSessionRng } from './ports/rng';
import {
  captureReferredByFromUrl,
  createEditSecret,
  createLocalStorageScoreStore,
  flushScoreOutbox,
  createScoreId,
  deduplicateByPhone,
  getOrCreateReferralCode,
  getReferredBy,
  loadSavedPlayerProfile,
  markReferralUsed,
  mergeAndRankScores,
  savePlayerProfile,
  startServerRun,
  validatePlayerProfile,
  type InputTelemetry,
  type PlayerProfile,
} from './ports/scoreStore';
import { AdminScreen } from './ui/AdminScreen';
import { GameOverScreen } from './ui/GameOverScreen';
import {
  GameScreen,
  type FloatingFeedback,
  type GameScreenHandle,
} from './ui/GameScreen';
import { LeaderboardScreen } from './ui/LeaderboardScreen';
import { ShopScreen } from './ui/ShopScreen';
import { StartScreen } from './ui/StartScreen';
import { SignupScreen } from './ui/SignupScreen';
import { TutorialOverlay } from './ui/TutorialOverlay';

interface GameHudSnapshot {
  waveNumber: number;
  money: number;
  delivered: number;
  quota: number;
  initialTimeSec: number;
  levels: [number, number, number, number];
  outputBonus: [number, number, number, number];
  overclockedStations: Set<StationIndex>;
  brokenStations: Map<StationIndex, number>;
}

type AlertPopupState =
  | { kind: 'breakdown'; stations: StationIndex[]; firstTime: boolean }
  | { kind: 'unlock'; wave: number; slots: number }
  | null;

interface WaveEndPopupState {
  passed: boolean;
  wave: number;
  delivered: number;
  quota: number;
  earned: number;
  bottleneckText?: string;
}

const BREAKDOWN_SEEN_KEY = 'tpf-breakdown-seen-v1';
const TUTORIAL_DONE_KEY = 'tpf-tutorial-done-v3';
// Scripted tutorial-wave steps (see strings.tutorial.steps)
const TUT_STEP = { watchDelivery: 2, placeOc: 5, watchProduce: 6, removeOc: 7, freePlay: 8, repair: 9, finish: 11 } as const;

interface GameOverSummary {
  finalScore: number;
  finalMoney: number;
  totalInvested: number;
  wavesPassed: number;
  totalOrders: number;
  rank: number;
  lossReason?: string;
}

// A finished run whose score has not been submitted yet because the
// player has no saved credentials; submitted once they fill in the
// game-over form.
interface PendingSubmission {
  scoreId: string;
  editSecret: string;
  waves: number;
  orders: number;
  money: number;
  invested: number;
  dateEpochMs: number;
  telemetry: InputTelemetry;
}

interface LastRunSubmission {
  id: string;
  editSecret: string;
  money: number;
  waves: number;
  orders: number;
  dateEpochMs: number;
}

/**
 * Win/lose day-end popup, ported from the v0.5.1 player build: on a win,
 * chips fly from the orders box to the earnings box while the money counts
 * up (coin sound as each chip lands); on a loss the bottleneck is shown.
 */
function WaveEndPopup({
  popup,
  onContinue,
  onCoin,
}: {
  popup: WaveEndPopupState;
  onContinue: () => void;
  onCoin: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const fromRef = useRef<HTMLDivElement>(null);
  const toRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const [counted, setCounted] = useState(!popup.passed);
  const [moneyCount, setMoneyCount] = useState(0);
  const [ordersCount, setOrdersCount] = useState(0);
  const onCoinRef = useRef(onCoin);
  onCoinRef.current = onCoin;

  useEffect(() => {
    if (!popup.passed) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const chipN = reduced ? 0 : Math.min(12, popup.delivered);
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (chipN && cardRef.current && fromRef.current && toRef.current && chipsRef.current) {
      const cardBox = cardRef.current.getBoundingClientRect();
      const fromBox = fromRef.current.getBoundingClientRect();
      const toBox = toRef.current.getBoundingClientRect();
      const sx = fromBox.left + fromBox.width / 2 - cardBox.left;
      const sy = fromBox.top + fromBox.height / 2 - cardBox.top;
      const dx = toBox.left + toBox.width / 2 - (fromBox.left + fromBox.width / 2);
      const dy = toBox.top + toBox.height / 2 - (fromBox.top + fromBox.height / 2);
      for (let i = 0; i < chipN; i++) {
        const chip = document.createElement('span');
        const size = 14 + Math.random() * 8;
        chip.style.cssText =
          'position:absolute;border-radius:50%;border:2px solid #fff;box-shadow:0 3px 8px rgba(120,0,30,.35);pointer-events:none;opacity:0;' +
          'background:radial-gradient(circle at 35% 30%, #FFE9A8, #FFD75E 55%, #E8A90C)';
        chip.style.width = `${size}px`;
        chip.style.height = `${size}px`;
        chip.style.left = `${sx + (Math.random() * 16 - 8)}px`;
        chip.style.top = `${sy + (Math.random() * 10 - 5)}px`;
        chipsRef.current.appendChild(chip);
        const arc = 34 + Math.random() * 30;
        const spin = 140 + Math.random() * 160;
        chip.animate(
          [
            { transform: 'translate(-50%,-50%) scale(.6) rotate(0deg)', opacity: 0 },
            {
              transform: `translate(calc(-50% + ${dx * 0.18}px), calc(-50% + ${dy * 0.18 - arc * 0.7}px)) scale(1.12) rotate(${spin * 0.35}deg)`,
              opacity: 1,
              offset: 0.32,
            },
            {
              transform: `translate(calc(-50% + ${dx * 0.62}px), calc(-50% + ${dy * 0.62 - arc}px)) scale(1) rotate(${spin * 0.7}deg)`,
              opacity: 1,
              offset: 0.68,
            },
            {
              transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.4) rotate(${spin}deg)`,
              opacity: 0,
            },
          ],
          {
            duration: 780,
            delay: 450 + i * 140,
            easing: 'cubic-bezier(.3,.7,.4,1)',
            fill: 'forwards',
          },
        );
        timers.push(setTimeout(() => onCoinRef.current(), 450 + i * 140 + 780));
      }
      // Confetti burst from the top of the card.
      const colors = ['#C50032', '#FFD75E', '#72001D', '#F2A7B8', '#166534'];
      for (let i = 0; i < 30; i++) {
        const piece = document.createElement('span');
        const w = 5 + Math.random() * 5;
        piece.style.cssText =
          'position:absolute;pointer-events:none;opacity:0;border-radius:2px';
        piece.style.width = `${w}px`;
        piece.style.height = `${w * (0.5 + Math.random())}px`;
        piece.style.background = colors[i % colors.length];
        piece.style.left = `${cardBox.width / 2}px`;
        piece.style.top = '54px';
        chipsRef.current.appendChild(piece);
        const angle = Math.random() * Math.PI * 2;
        const dist = 70 + Math.random() * 130;
        const tx = Math.cos(angle) * dist;
        const ty = Math.sin(angle) * dist * 0.55 + 90 + Math.random() * 70;
        piece.animate(
          [
            { transform: 'translate(-50%,-50%) rotate(0deg)', opacity: 1 },
            {
              transform: `translate(calc(-50% + ${tx * 0.7}px), calc(-50% + ${ty * 0.45 - 46}px)) rotate(${180 + Math.random() * 220}deg)`,
              opacity: 1,
              offset: 0.45,
            },
            {
              transform: `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) rotate(${360 + Math.random() * 360}deg)`,
              opacity: 0,
            },
          ],
          {
            duration: 1250 + Math.random() * 450,
            delay: 180 + Math.random() * 160,
            easing: 'cubic-bezier(.2,.8,.4,1)',
            fill: 'forwards',
          },
        );
      }
    }
    const dur = reduced ? 0 : 1500 + chipN * 140;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const progress = dur === 0 ? 1 : Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - progress, 3);
            setMoneyCount(Math.round(popup.earned * eased));
            setOrdersCount(Math.round(popup.delivered * eased));
      if (progress < 1) {
        raf = requestAnimationFrame(step);
      } else {
                setMoneyCount(popup.earned);
                setOrdersCount(popup.delivered);
        setCounted(true);
      }
    };
    raf = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach(clearTimeout);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [popup.passed, popup.delivered, popup.earned]);

  return (
    <div
      className="tpf-win-overlay fixed inset-0 z-50 grid place-items-center bg-black/65 p-4"
      dir="rtl"
    >
      <div
        ref={cardRef}
        className={`${popup.passed ? 'tpf-win-card' : 'tpf-lose-card'} relative w-full max-w-[340px] overflow-hidden rounded-[24px] bg-[#FDFDFD] p-5 text-center text-[#292929]`}
      >
        <div
          aria-hidden="true"
          className={`tpf-win-badge ${popup.passed ? 'tpf-win-badge-ring bg-[#166534]' : 'bg-[#C50032]'} mx-auto mb-2.5 grid h-14 w-14 place-items-center rounded-full text-[26px] font-black text-white shadow-lg`}
        >
          {popup.passed ? '✓' : '!'}
        </div>
        <h2
          className={`tpf-win-title tpf-display text-[22px] ${popup.passed ? 'text-[#72001D]' : 'text-[#C50032]'}`}
        >
          {popup.passed
            ? `روز ${popup.wave.toLocaleString('fa-IR')} تکمیل شد`
            : `روز ${popup.wave.toLocaleString('fa-IR')} تکمیل نشد`}
        </h2>
        {popup.passed ? (
          <div className="tpf-win-flow mt-4 flex items-center justify-center gap-3.5" dir="ltr">
            <div
              ref={fromRef}
              className="min-w-[96px] rounded-[14px] border-[1.5px] border-[#E3C7CE] bg-[#FBF4F6] px-3.5 py-2.5"
            >
              <b className="tpf-num block text-[22px] text-[#72001D]">{ordersCount.toLocaleString('fa-IR')}</b>
              <span className="text-[11px] font-bold text-[#5C5C5C]">سفارش‌ها</span>
            </div>
            <span aria-hidden="true" className="text-[20px] font-black text-[#C50032]">
              →
            </span>
            <div
              ref={toRef}
              className={`${counted ? 'tpf-win-box-glow' : ''} min-w-[96px] rounded-[14px] border-[1.5px] border-[#E3C7CE] bg-[#FBF4F6] px-3.5 py-2.5`}
            >
              <b className="tpf-num block text-[22px] text-[#166534]">
                {formatMoney(moneyCount)}
              </b>
              <span className="text-[11px] font-bold text-[#5C5C5C]">درآمد</span>
            </div>
          </div>
        ) : (
          popup.bottleneckText && (
            <p className="mt-3 rounded-xl bg-[#FBEBEF] px-3 py-2 text-[12.5px] font-semibold text-[#72001D]">
              {popup.bottleneckText}
            </p>
          )
        )}
        <div ref={chipsRef} aria-hidden="true" className="pointer-events-none absolute inset-0" />
        <button
          type="button"
          autoFocus
          disabled={!counted}
          onClick={onContinue}
          className={`${counted && popup.passed ? 'tpf-win-btn-ready' : ''} mt-4 w-full min-h-[44px] rounded-full bg-[#C50032] font-extrabold text-white shadow-[0_8px_20px_rgba(197,0,50,.35)] transition-transform active:scale-[.98] disabled:opacity-60 disabled:shadow-none`}
        >
          {!counted ? 'در حال شمارش…' : popup.passed ? 'ورود به فروشگاه' : 'مشاهده نتیجه'}
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const config = DEFAULT_CONFIG;

  // Persian-only UI
  const strings = STRINGS;
  const stringsRef = useRef(strings);

  // Player registration profile ({ name, phone }) persisted in localStorage
  const [playerProfile, setPlayerProfile] = useState<PlayerProfile>(() =>
    loadSavedPlayerProfile(),
  );
  const playerProfileRef = useRef<PlayerProfile>(playerProfile);
  playerProfileRef.current = playerProfile;

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = 'fa';
      // The shell keeps LTR coordinates; screens set dir="rtl" themselves.
      document.documentElement.dir = 'ltr';
    }
  }, []);

  const [botResetWarning, setBotResetWarning] = useState(false);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.location.hash === '#admin',
  );

  useEffect(() => {
    captureReferredByFromUrl();
    const onHash = () => setIsAdminRoute(window.location.hash === '#admin');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Stable platform ports & deterministic demand model
  const demandModel = useMemo(() => createDemandModel(config), [config]);
  const scoreStore = useMemo(() => createLocalStorageScoreStore(config), [config]);
  useEffect(() => {
    void flushScoreOutbox(scoreStore);
    const onOnline = () => void flushScoreOutbox(scoreStore);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [scoreStore]);
  const rngRef = useRef(createSessionRng());
  const clockRef = useRef<BrowserClock | null>(null);
  const audioRef = useRef<WebAudioSink | null>(null);
  if (!clockRef.current) clockRef.current = new BrowserClock();
  if (!audioRef.current) audioRef.current = new WebAudioSink();

  // Mutable simulation refs (zero React overhead during 60fps loop)
  const runRef = useRef<RunState | null>(null);
  const waveRef = useRef<WaveState | null>(null);
  const accumulatorRef = useRef<number>(0);
  const gameScreenRef = useRef<GameScreenHandle | null>(null);
  const fxIdRef = useRef<number>(1);
  const fxTimersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const shopLockTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRunRef = useRef<LastRunSubmission | null>(null);
  const runTokenRef = useRef<string | null>(null);
  const runTokenPromiseRef = useRef<Promise<string | null> | null>(null);
  const lastSubmitRef = useRef<{ record: ScoreRecord; editSecret: string; telemetry: InputTelemetry; runToken: string | null; nowMs: number } | null>(null);
  const pendingSubmissionRef = useRef<PendingSubmission | null>(null);
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'failed' | 'blocked_bot' | 'pending_review' | 'needs_profile'>('saved');
  const inputTelemetryRef = useRef<{
    totalClicks: number;
    untrustedClicks: number;
    sub45msClicks: number;
    lastClickAtMs: number;
    minDeltaMs: number | null;
    recentTimestamps: number[];
    recentOcAttempts: number[];
    ocBurstMax: number;
    maxClicksIn1s: number;
    ocSwaps: number;
    lastOcSwapAtMs: number;
  }>({
    totalClicks: 0,
    untrustedClicks: 0,
    sub45msClicks: 0,
    lastClickAtMs: 0,
    minDeltaMs: null,
    recentTimestamps: [],
    recentOcAttempts: [],
    ocBurstMax: 0,
    maxClicksIn1s: 0,
    ocSwaps: 0,
    lastOcSwapAtMs: 0,
  });

  const resetInputTelemetry = useCallback(() => {
    inputTelemetryRef.current = {
      totalClicks: 0,
      untrustedClicks: 0,
      sub45msClicks: 0,
      lastClickAtMs: 0,
      minDeltaMs: null,
      recentTimestamps: [],
      recentOcAttempts: [],
      ocBurstMax: 0,
      maxClicksIn1s: 0,
      ocSwaps: 0,
      lastOcSwapAtMs: 0,
    };
  }, []);

  const triggerBotReset = useCallback(() => {
    clockRef.current?.stop();
    if (shopLockTimerRef.current !== null) {
      clearTimeout(shopLockTimerRef.current);
      shopLockTimerRef.current = null;
    }
    runRef.current = null;
    waveRef.current = null;
    runTokenRef.current = null;
    setShop(null);
    setShopLocked(false);
    setBotResetWarning(true);
    audioRef.current?.playRunFailed();
    setScreen('start');
    if (typeof window !== 'undefined') window.scrollTo(0, 0);
  }, []);

  const recordHumanInput = useCallback((isTrusted: boolean, kind: 'oc' | 'shop'): boolean => {
    const t = inputTelemetryRef.current;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    t.totalClicks += 1;
    if (t.lastClickAtMs > 0) {
      const delta = Math.round(now - t.lastClickAtMs);
      if (t.minDeltaMs === null || delta < t.minDeltaMs) t.minDeltaMs = delta;
      if (delta < 45) t.sub45msClicks += 1;
    }
    t.lastClickAtMs = now;
    t.recentTimestamps.push(now);
    while (t.recentTimestamps.length > 0 && now - t.recentTimestamps[0] > 1000) {
      t.recentTimestamps.shift();
    }
    if (t.recentTimestamps.length > t.maxClicksIn1s) {
      t.maxClicksIn1s = t.recentTimestamps.length;
    }
    if (!isTrusted) {
      t.untrustedClicks += 1;
    }

    if (kind === 'oc') {
      t.recentOcAttempts.push(now);
      while (t.recentOcAttempts.length > 0 && now - t.recentOcAttempts[0] > 2000) {
        t.recentOcAttempts.shift();
      }
      if (t.recentOcAttempts.length > t.ocBurstMax) {
        t.ocBurstMax = t.recentOcAttempts.length;
      }
    }

    const isWebdriver =
      typeof navigator !== 'undefined' &&
      Boolean((navigator as Navigator & { webdriver?: boolean }).webdriver);

    // Never interrupt a human run mid-game; 120ms debounce + server checks handle limits.

    if (!isTrusted) {
      return false;
    }
    if (kind === 'oc') {
      // 120ms debounce feels instant for humans while blocking <50ms bot thrashing
      if (t.lastOcSwapAtMs > 0 && now - t.lastOcSwapAtMs < 120) {
        return false;
      }
      t.lastOcSwapAtMs = now;
      t.ocSwaps += 1;
    }
    return true;
  }, [triggerBotReset]);

  // React presentation state
  const [screen, setScreen] = useState<ScreenId>('start');
  const [origin, setOrigin] = useState<ScreenId>('start');
  const [hud, setHud] = useState<GameHudSnapshot>({
    waveNumber: 1,
    money: config.startMoney,
    delivered: 0,
    quota: demandModel.getQuota(1),
    initialTimeSec: config.baseWaveTime,
    levels: [1, 1, 1, 1],
    outputBonus: [0, 0, 0, 0],
    overclockedStations: new Set<StationIndex>(),
    brokenStations: new Map<StationIndex, number>(),
  });
  const [paused, setPaused] = useState(false);
  const [alertPopup, setAlertPopup] = useState<AlertPopupState>(null);
  const [waveEndPopup, setWaveEndPopup] = useState<WaveEndPopupState | null>(null);
  const [outputChoiceOpen, setOutputChoiceOpen] = useState(false);
  const lastClockTickSecRef = useRef<number>(Number.POSITIVE_INFINITY);
  const pendingWaveEndRef = useRef<{ run: RunState; wave: WaveState } | null>(null);
  const [shop, setShop] = useState<ShopState | null>(null);
  const [shopLocked, setShopLocked] = useState(false);
  const [shopWaveDelivered, setShopWaveDelivered] = useState({ delivered: 0, quota: 0 });
  const [tutorialMode, setTutorialMode] = useState(false);
  const [countdown, setCountdown] = useState<number | null>(null);
  const pendingCountdownRef = useRef(false);
  const tutorialProduceCountRef = useRef(0);
  const prevStationProgressRef = useRef<number[]>([0, 0, 0, 0]);
  const prevBusyCountRef = useRef(-1);
  const prevSourceProgressRef = useRef(0);
  const [tutorialStep, setTutorialStep] = useState(0);
  const tutorialStepKind = strings.tutorial.steps[tutorialStep]?.kind;
  const tutorialPaused =
    tutorialMode &&
    (tutorialStepKind === 'next' ||
      tutorialStepKind === 'finish' ||
      tutorialStep === TUT_STEP.placeOc ||
      tutorialStep === TUT_STEP.removeOc);
  // Station input is only blocked behind paused popups; action steps
  // (place/remove overclock, repair) must stay clickable.
  const tutorialInputBlocked =
    tutorialMode && (tutorialStepKind === 'next' || tutorialStepKind === 'finish');
  const [muted, setMuted] = useState<boolean>(() => audioRef.current?.isMuted() ?? false);
  const [liveStatus, setLiveStatus] = useState('');
  const [floatingFx, setFloatingFx] = useState<FloatingFeedback[]>([]);
  const [scores, setScores] = useState<ScoreRecord[]>(() => scoreStore.loadLocal());
  const [isSharedBoard, setIsSharedBoard] = useState(false);
  const [leaderboardPeriod, setLeaderboardPeriod] = useState<LeaderboardPeriod>('all');
  const [gameOverSummary, setGameOverSummary] = useState<GameOverSummary>({
    finalScore: 0,
    finalMoney: 0,
    totalInvested: 0,
    wavesPassed: 0,
    totalOrders: 0,
    rank: 1,
  });

  // Fetch shared leaderboard on initial load (gracefully falls back to localStorage)
  useEffect(() => {
    let active = true;
    void scoreStore.fetchLeaderboard().then((res) => {
      if (!active) return;
      setScores(res.scores);
      setIsSharedBoard(res.isShared);
    });
    return () => {
      active = false;
    };
  }, [scoreStore]);

  // Dispose ports and timers cleanly on unmount
  useEffect(() => {
    return () => {
      clockRef.current?.dispose();
      audioRef.current?.dispose();
      if (shopLockTimerRef.current !== null) {
        clearTimeout(shopLockTimerRef.current);
      }
      for (const timer of fxTimersRef.current) {
        clearTimeout(timer);
      }
      fxTimersRef.current.clear();
    };
  }, []);

  const clearAllFx = useCallback(() => {
    for (const timer of fxTimersRef.current) {
      clearTimeout(timer);
    }
    fxTimersRef.current.clear();
    setFloatingFx([]);
  }, []);

  const spawnFx = useCallback(
    (stationIndex: StationIndex, text: string, variant: 'pay' | 'reject') => {
      const id = fxIdRef.current++;
      setFloatingFx((prev) => [...prev, { id, stationIndex, text, variant }]);
      const timer = setTimeout(() => {
        fxTimersRef.current.delete(timer);
        setFloatingFx((prev) => prev.filter((item) => item.id !== id));
      }, 900);
      fxTimersRef.current.add(timer);
    },
    [],
  );

  const syncHudSnapshot = useCallback((run: RunState, wave: WaveState) => {
    const broken = new Map<StationIndex, number>();
    for (const bd of wave.breakdowns) {
      if (bd.active) broken.set(bd.stationIndex, Math.min(100, bd.repair));
    }
    setHud({
      waveNumber: run.wave,
      money: run.money,
      delivered: wave.delivered,
      quota: wave.quota,
      initialTimeSec: Math.max(0, Math.ceil(wave.timeLeft - 1e-9)),
      levels: [run.levels[0], run.levels[1], run.levels[2], run.levels[3]],
      outputBonus: [run.outputBonus[0], run.outputBonus[1], run.outputBonus[2], run.outputBonus[3]],
      overclockedStations: new Set(run.overclocks),
      brokenStations: broken,
    });
  }, []);

  const navigateTo = useCallback((next: ScreenId) => {
    setScreen(next);
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, []);

  const computeRankForScore = useCallback(
    (list: readonly ScoreRecord[], scoreId: string, money: number, dateEpochMs: number): number => {
      const merged = deduplicateByPhone(mergeAndRankScores(list, config.rivals));
      let idx = merged.findIndex(
        (entry) =>
          (entry.id && entry.id === scoreId) ||
          (entry.isPlayer && entry.dateEpochMs === dateEpochMs && entry.money === money),
      );
      if (idx < 0) {
        const phone = playerProfileRef.current.phone;
        const rawMatch = list.find((entry) => entry.id === scoreId);
        const hash = rawMatch?.phoneHash;
        idx = merged.findIndex(
          (entry) =>
            entry.isPlayer ||
            Boolean(phone && entry.phone === phone) ||
            Boolean(hash && entry.phoneHash === hash),
        );
      }
      return idx >= 0 ? idx + 1 : 0;
    },
    [config.rivals],
  );

  const buildScoreRecord = useCallback(
    (pending: PendingSubmission, profile: PlayerProfile): ScoreRecord => {
      const myRefCode = getOrCreateReferralCode(profile.phone);
      const referredBy = getReferredBy(myRefCode);
      return {
        id: pending.scoreId,
        name: profile.name || stringsRef.current.leaderboard.playerDefaultName,
        phone: profile.phone,
        ...(profile.university ? { university: profile.university } : {}),
        ...(profile.major ? { major: profile.major } : {}),
        referralCode: myRefCode,
        ...(referredBy ? { referredBy } : {}),
        invested: pending.invested,
        score: computeCompositeScore(pending.waves, pending.orders, pending.money, pending.invested, 0),
        money: pending.money,
        waves: pending.waves,
        orders: pending.orders,
        dateEpochMs: pending.dateEpochMs,
        isPlayer: true,
      };
    },
    [],
  );

  // Submit a built record to the shared backend (persisting locally as a
  // fallback) and refine the game-over summary. The referral is only
  // locked in once the server accepts the score, so a failed submission
  // can still credit the referrer on retry.
  const submitScoreRecord = useCallback(
    async (record: ScoreRecord, editSecret: string, telemetry: InputTelemetry, nowMs: number) => {
      setSaveStatus('saving');
      const tok = runTokenRef.current ?? (runTokenPromiseRef.current ? await runTokenPromiseRef.current : null);
      runTokenRef.current = tok;
      lastSubmitRef.current = { record, editSecret, telemetry, runToken: tok, nowMs };
      const res = await scoreStore.submitScore(record, editSecret, undefined, tok, telemetry);
      if (res.isShared && record.referredBy) markReferralUsed();
      setScores(res.scores);
      setIsSharedBoard(res.isShared);
      setSaveStatus(res.rejectedReason === 'bot' ? 'blocked_bot' : res.rejectedReason === 'review' ? 'pending_review' : res.isShared ? 'saved' : 'failed');
      if (lastRunRef.current?.id === record.id) {
        // The server adds any referral bonus to the submission, so the
        // saved record's score is the final one to show.
        const saved = res.scores.find((entry) => entry.id === record.id);
        setGameOverSummary((prev) => ({
          ...prev,
          ...(typeof saved?.score === 'number' ? { finalScore: saved.score } : {}),
          rank: computeRankForScore(res.scores, record.id ?? '', record.money, nowMs),
        }));
      }
    },
    [computeRankForScore, scoreStore],
  );

  const finalizeWaveEnd = useCallback(
    (run: RunState, wave: WaveState) => {
      clockRef.current?.stop();
      audioRef.current?.stopAlarm();
      clearAllFx();

      if (!didWavePass(wave)) {
        const scoreId = createScoreId();
        const editSecret = createEditSecret();
        const nowMs = Date.now();
        const wavesPassed = Math.max(0, run.wave - 1);
        const tSnap = inputTelemetryRef.current;
        const pending: PendingSubmission = {
          scoreId,
          editSecret,
          waves: wavesPassed,
          orders: run.totalOrders,
          money: run.money,
          invested: run.totalInvested,
          dateEpochMs: nowMs,
          telemetry: {
            totalClicks: tSnap.totalClicks,
            untrustedClicks: tSnap.untrustedClicks,
            minDeltaMs: tSnap.minDeltaMs,
            maxClicksIn1s: tSnap.maxClicksIn1s,
            ocSwaps: tSnap.ocSwaps,
            sub45msClicks: tSnap.sub45msClicks,
            ocBurstMax: tSnap.ocBurstMax,
            webdriver: typeof navigator !== 'undefined' && Boolean((navigator as Navigator & { webdriver?: boolean }).webdriver),
          },
        };
        pendingSubmissionRef.current = pending;
        lastRunRef.current = {
          id: scoreId,
          editSecret,
          money: pending.money,
          waves: pending.waves,
          orders: pending.orders,
          dateEpochMs: nowMs,
        };

        // Optimistic immediate Game Over summary using current known scores
        let bottleneckIdx = 0;
        let slowestCycle = -1;
        for (let i = 0; i < 4; i++) {
          const c = cycleTime(i, run.levels[i], config);
          if (c > slowestCycle) {
            slowestCycle = c;
            bottleneckIdx = i;
          }
        }
        const shortBy = Math.max(1, wave.quota - wave.delivered);
        const stName = stringsRef.current.stations[bottleneckIdx];
        const stLvl = run.levels[bottleneckIdx];
        const lossReason = `${shortBy} قوطی کم آوردید (${wave.delivered} از ${wave.quota}) · گلوگاه: ${stName} (سطح ${stLvl})`;
        const baseScore = computeCompositeScore(wavesPassed, run.totalOrders, run.money, run.totalInvested, 0);

        // Credentials are collected after the playthrough: with a saved
        // profile the score submits right away, otherwise it waits for
        // the game-over form.
        const savedProfile = validatePlayerProfile(
          playerProfileRef.current.name,
          playerProfileRef.current.phone,
          playerProfileRef.current.university ?? '',
          playerProfileRef.current.major ?? '',
        );
        if (savedProfile.valid) {
          const record = buildScoreRecord(pending, savedProfile.sanitized);
          pendingSubmissionRef.current = null;
          setGameOverSummary({
            finalScore: baseScore,
            finalMoney: run.money,
            totalInvested: run.totalInvested,
            wavesPassed,
            totalOrders: run.totalOrders,
            rank: computeRankForScore([...scores, record], scoreId, run.money, nowMs),
            lossReason,
          });
          setScores((prev) => [...prev, record]);
          void submitScoreRecord(record, editSecret, pending.telemetry, nowMs);
        } else {
          const provisional: ScoreRecord = {
            id: scoreId,
            name: stringsRef.current.leaderboard.playerDefaultName,
            invested: run.totalInvested,
            score: baseScore,
            money: run.money,
            waves: wavesPassed,
            orders: run.totalOrders,
            dateEpochMs: nowMs,
            isPlayer: true,
          };
          setGameOverSummary({
            finalScore: baseScore,
            finalMoney: run.money,
            totalInvested: run.totalInvested,
            wavesPassed,
            totalOrders: run.totalOrders,
            rank: computeRankForScore([...scores, provisional], scoreId, run.money, nowMs),
            lossReason,
          });
          setSaveStatus('needs_profile');
        }

        navigateTo('gameover');
        return;
      }

      // Passed wave -> update adaptive lastProduced, prepare persistent offers (with locks & pity)
      run.lastProduced = wave.delivered;
      const nextShop = prepareRunShopOffers(run, rngRef.current, config);
      setShop(nextShop);
      setShopWaveDelivered({ delivered: wave.delivered, quota: wave.quota });
      setShopLocked(true);
      navigateTo('shop');
      audioRef.current?.playShopOpened();

      if (shopLockTimerRef.current !== null) {
        clearTimeout(shopLockTimerRef.current);
      }
      shopLockTimerRef.current = setTimeout(() => {
        shopLockTimerRef.current = null;
        setShopLocked(false);
      }, config.shopLockMs);
    },
    [buildScoreRecord, clearAllFx, computeRankForScore, config, navigateTo, scores, submitScoreRecord],
  );

  const handleWaveEnd = useCallback(
    (run: RunState, wave: WaveState) => {
      clockRef.current?.stop();
      audioRef.current?.stopAlarm();
      const passed = didWavePass(wave);
      pendingWaveEndRef.current = { run, wave };
      let bottleneckText: string | undefined;
      if (!passed) {
        let bottleneckIdx = 0;
        let slowestEff = -1;
        for (let i = 0; i < 4; i++) {
          const eff =
            cycleTime(i, run.levels[i], config) /
            (run.overclocks.has(i as StationIndex) ? config.ocMultiplier : 1);
          if (eff > slowestEff) {
            slowestEff = eff;
            bottleneckIdx = i;
          }
        }
        const stName = stringsRef.current.stations[bottleneckIdx];
        bottleneckText = `گلوگاه: ${stName} — ${slowestEff.toFixed(1)}s برای هر واحد`;
      }
      if (passed) audioRef.current?.playFanfare();
      else audioRef.current?.playRunFailed();
      const paidQuota = Math.min(wave.delivered, wave.quota);
      const extra = Math.max(0, wave.delivered - wave.quota);
      const earned = config.reward * paidQuota + config.extraReward * extra;
      setWaveEndPopup({
        passed,
        wave: run.wave,
        delivered: wave.delivered,
        quota: wave.quota,
        earned,
        bottleneckText,
      });
    },
    [config],
  );

  const handleWaveEndContinue = useCallback(() => {
    const pending = pendingWaveEndRef.current;
    pendingWaveEndRef.current = null;
    setWaveEndPopup(null);
    if (pending) finalizeWaveEnd(pending.run, pending.wave);
  }, [finalizeWaveEnd]);

  // Constant factory background noise during play.
  useEffect(() => {
    audioRef.current?.setFactoryAmbience(
      screen === 'game' && !paused && waveEndPopup === null,
    );
  }, [screen, paused, waveEndPopup]);

  // Day-start countdown: 3, 2, 1, برو! — glowing numbers, clock held.
  useEffect(() => {
    if (countdown === null) return;
    if (countdown > 0) audioRef.current?.playClockTick(false, 0.7);
    else audioRef.current?.playQuotaMet();
    const t = setTimeout(
      () => setCountdown(countdown > 0 ? countdown - 1 : null),
      countdown > 0 ? 650 : 550,
    );
    return () => clearTimeout(t);
  }, [countdown]);

  const beginCountdown = useCallback(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) setCountdown(3);
  }, []);

  // Manage simulation clock strictly based on screen, tutorial, pause, alert, and wave-end overlays
  useEffect(() => {
    const clock = clockRef.current;
    if (!clock) return;

    if (screen !== 'game' || tutorialPaused || paused || countdown !== null || alertPopup !== null || waveEndPopup !== null) {
      clock.stop();
      return;
    }

    const run = runRef.current;
    const wave = waveRef.current;
    if (!run || !wave || wave.timeLeft <= 0) {
      clock.stop();
      return;
    }

    // Immediate visual sync before ticking
    gameScreenRef.current?.syncFrame(run, wave);

    clock.start((frameDelta) => {
      const activeRun = runRef.current;
      const activeWave = waveRef.current;
      if (!activeRun || !activeWave) return;

      const result = advanceWithAccumulator(
        activeRun,
        activeWave,
        accumulatorRef.current,
        frameDelta,
        config,
      );
      accumulatorRef.current = result.accumulator;

      // Brotato-style countdown beeps in the final 5 seconds only.
      if (activeWave.timeLeft > 0 && activeWave.timeLeft <= 5) {
        const sec = Math.ceil(activeWave.timeLeft - 1e-9);
        if (sec >= 1 && sec <= 5 && sec < lastClockTickSecRef.current) {
          lastClockTickSecRef.current = sec;
          const vol = 0.82 + ((5 - sec) / 4) * 0.18;
          audioRef.current?.playClockTick(sec === 1, vol);
        }
      }

      // Factory ambience synced to the line: background actions as each
      // station finishes, rumble swelling with busy stations.
      for (let i = 0; i < 3; i++) {
        const progress = activeWave.stations[i].progress;
        const prev = prevStationProgressRef.current[i];
        if (prev > 0.5 && progress < prev) {
          audioRef.current?.playStationProduce(i);
        }
        prevStationProgressRef.current[i] = progress;
      }
      const busyCount = activeWave.stations.filter((st) => st.busy).length;
      if (busyCount !== prevBusyCountRef.current) {
        prevBusyCountRef.current = busyCount;
        audioRef.current?.setFactoryActivity(busyCount);
      }

      if (result.deliveries.length > 0) {
        for (const d of result.deliveries) {
          spawnFx(3, `+${formatMoney(d.pay)}`, 'pay');
          audioRef.current?.playDelivery();
        }
        syncHudSnapshot(activeRun, activeWave);
      }

      if (result.activatedBreakdowns.length > 0) {
        let firstTime = false;
        try {
          if (typeof localStorage !== 'undefined' && !localStorage.getItem(BREAKDOWN_SEEN_KEY)) {
            firstTime = true;
            localStorage.setItem(BREAKDOWN_SEEN_KEY, '1');
          }
        } catch {
          firstTime = false;
        }
        audioRef.current?.startAlarm();
        syncHudSnapshot(activeRun, activeWave);
        setAlertPopup({ kind: 'breakdown', stations: result.activatedBreakdowns, firstTime });
        clock.stop();
        return;
      }

      if (result.quotaJustMet) {
        audioRef.current?.playQuotaMet();
        setLiveStatus(stringsRef.current.game.statusQuotaMet(formatMoney(config.extraReward)));
      }

      gameScreenRef.current?.syncFrame(activeRun, activeWave);

      if (tutorialMode) {
        if (tutorialStep === TUT_STEP.watchProduce) {
          const progress = activeWave.stations[0].progress;
          if (prevSourceProgressRef.current > 0.5 && progress < prevSourceProgressRef.current) {
            tutorialProduceCountRef.current += 1;
          }
          prevSourceProgressRef.current = progress;
          if (tutorialProduceCountRef.current >= 2) {
            setTutorialStep(TUT_STEP.removeOc);
            return;
          }
        }
        if (tutorialStep === TUT_STEP.watchDelivery && activeWave.delivered >= 1) {
          setTutorialStep(TUT_STEP.watchDelivery + 1);
          return;
        }
        if (tutorialStep === TUT_STEP.freePlay && activeWave.delivered >= activeWave.quota) {
          // Scripted breakdown so the player learns tap-to-repair.
          activeWave.breakdowns = [
            { stationIndex: 2, triggerIn: 0, active: true, repair: 0 },
          ];
          audioRef.current?.startAlarm();
          syncHudSnapshot(activeRun, activeWave);
          setTutorialStep(TUT_STEP.repair);
          return;
        }
        if (result.waveEnded) {
          clock.stop();
          audioRef.current?.stopAlarm();
          setTutorialStep(TUT_STEP.finish);
        }
        return;
      }

      if (result.waveEnded) {
        handleWaveEnd(activeRun, activeWave);
      }
    });

    return () => {
      clock.stop();
    };
  }, [alertPopup, config, countdown, handleWaveEnd, paused, screen, spawnFx, syncHudSnapshot, tutorialMode, tutorialPaused, tutorialStep, waveEndPopup]);


  const startWaveForRun = useCallback(
    (run: RunState) => {
      const adaptive = getAdaptiveDemandInfo(
        run.wave,
        run.levels,
        run.bonusTime,
        run.outputBonus,
        run.lastProduced,
        run.seed,
        config,
      );
      const waveQuota = adaptive.quota || demandModel.getQuota(run.wave);
      const wave = createWaveState(run, waveQuota, config, rngRef.current, true);
      runRef.current = run;
      waveRef.current = wave;
      accumulatorRef.current = 0;
      lastClockTickSecRef.current = Number.POSITIVE_INFINITY;
      audioRef.current?.stopAlarm();
      setPaused(false);
      setWaveEndPopup(null);
      pendingWaveEndRef.current = null;
      clearAllFx();
      setLiveStatus('');
      syncHudSnapshot(run, wave);
      navigateTo('game');
      const curSlots = overclockSlots(run.wave);
      const prevSlots = run.wave > 1 ? overclockSlots(run.wave - 1) : curSlots;
      if (curSlots > prevSlots) {
        audioRef.current?.playFanfare();
        pendingCountdownRef.current = true;
        setAlertPopup({ kind: 'unlock', wave: run.wave, slots: curSlots });
      } else {
        setAlertPopup(null);
        beginCountdown();
      }
      requestAnimationFrame(() => {
        if (runRef.current && waveRef.current) {
          gameScreenRef.current?.syncFrame(runRef.current, waveRef.current);
        }
      });
    },
    [beginCountdown, clearAllFx, config, demandModel, navigateTo, syncHudSnapshot],
  );

  // If startup network drop left runTokenRef null, retry quietly while playing
  // so long runs do not end with 403 Missing run token.
  useEffect(() => {
    if (screen !== 'game' || tutorialMode || runTokenRef.current) return;
    let cancelled = false;
    let inFlight = false;
    const tryFetch = () => {
      if (cancelled || inFlight || runTokenRef.current) return;
      inFlight = true;
      const p = startServerRun();
      runTokenPromiseRef.current = p;
      void p.then((tok) => {
        inFlight = false;
        if (!cancelled && tok && runTokenPromiseRef.current === p) {
          runTokenRef.current = tok;
        }
      });
    };
    const timer = window.setInterval(() => {
      if (!runTokenRef.current) tryFetch();
      else window.clearInterval(timer);
    }, 30000);
    window.addEventListener('online', tryFetch);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('online', tryFetch);
    };
  }, [screen, tutorialMode]);

  const startRealRun = useCallback(() => {
    resetInputTelemetry();
    rngRef.current = createSessionRng();
    const run = createRunState(config);
    runTokenRef.current = null;
    const tokP = startServerRun();
    runTokenPromiseRef.current = tokP;
    void tokP.then((tok) => { if (runTokenPromiseRef.current === tokP) runTokenRef.current = tok; });
    startWaveForRun(run);
  }, [config, startWaveForRun]);

  // Interactive tutorial wave: easy quota, generous time, scripted steps.
  // It never touches score submission; finishing hands off to a real run.
  const startTutorialWave = useCallback(() => {
    rngRef.current = createSessionRng();
    const run = createRunState(config);
    const wave = createWaveState(run, 3, config, rngRef.current, false);
    wave.duration = 60;
    wave.timeLeft = 60;
    runRef.current = run;
    waveRef.current = wave;
    accumulatorRef.current = 0;
    lastClockTickSecRef.current = Number.POSITIVE_INFINITY;
    audioRef.current?.stopAlarm();
    setPaused(false);
    setAlertPopup(null);
    setWaveEndPopup(null);
    pendingWaveEndRef.current = null;
    clearAllFx();
    setLiveStatus('');
    syncHudSnapshot(run, wave);
    setTutorialStep(0);
    setTutorialMode(true);
    navigateTo('game');
    requestAnimationFrame(() => {
      if (runRef.current && waveRef.current) {
        gameScreenRef.current?.syncFrame(runRef.current, waveRef.current);
      }
    });
  }, [clearAllFx, config, navigateTo, syncHudSnapshot]);

  const finishTutorial = useCallback(() => {
    try {
      localStorage.setItem(TUTORIAL_DONE_KEY, '1');
    } catch {
      // storage unavailable: tutorial will simply replay next time
    }
    audioRef.current?.stopAlarm();
    setTutorialMode(false);
    setTutorialStep(0);
    startRealRun();
  }, [startRealRun]);

  const handlePlay = useCallback(() => {
    setBotResetWarning(false);
    resetInputTelemetry();
    setOrigin('start');
    rngRef.current = createSessionRng();
    // Credentials were collected on the sign-up page; keep the
    // referral code derived from the saved phone.
    const savedProfile = validatePlayerProfile(
      playerProfileRef.current.name,
      playerProfileRef.current.phone,
    );
    if (savedProfile.valid) getOrCreateReferralCode(savedProfile.sanitized.phone);
    let tutorialDone = false;
    try {
      tutorialDone = Boolean(localStorage.getItem(TUTORIAL_DONE_KEY));
    } catch {
      tutorialDone = false;
    }
    if (!tutorialDone) {
      startTutorialWave();
      return;
    }
    startRealRun();
  }, [navigateTo, startRealRun, startTutorialWave]);

  const handlePlayAgain = useCallback(() => {
    // Clear previous run pointers so editing the pre-filled form for the next
    // booth player never overwrites the previous player's score profile.
    lastRunRef.current = null;
    pendingSubmissionRef.current = null;
    navigateTo('signup');
  }, [navigateTo]);

  const handleRetrySubmit = useCallback(() => {
    const last = lastSubmitRef.current;
    if (!last) return;
    void submitScoreRecord(last.record, last.editSecret, last.telemetry, last.nowMs);
  }, [submitScoreRecord]);

  const handleSubmitProfile = useCallback(
    (profile: PlayerProfile) => {
      const saved = savePlayerProfile(profile);
      playerProfileRef.current = saved;
      setPlayerProfile(saved);

      // First playthrough without saved credentials: submitting the form
      // is what saves the score.
      const pending = pendingSubmissionRef.current;
      if (pending) {
        pendingSubmissionRef.current = null;
        const record = buildScoreRecord(pending, saved);
        setScores((prev) => [...prev, record]);
        void submitScoreRecord(record, pending.editSecret, pending.telemetry, pending.dateEpochMs);
        return;
      }

      const last = lastRunRef.current;
      if (!last) return;

      // Optimistic local state update
      setScores((prev) =>
        prev.map((entry) =>
          entry.id === last.id
            ? { ...entry, name: saved.name, phone: saved.phone, university: saved.university, major: saved.major }
            : entry,
        ),
      );

      void scoreStore.updateScoreProfile(last.id, saved, last.editSecret).then((res) => {
        setScores(res.scores);
        setIsSharedBoard(res.isShared);
        setGameOverSummary((prev) => ({
          ...prev,
          rank: computeRankForScore(res.scores, last.id, last.money, last.dateEpochMs),
        }));
      });
    },
    [buildScoreRecord, computeRankForScore, scoreStore, submitScoreRecord],
  );

  const handleOpenTutorialInGame = useCallback(() => {
    startTutorialWave();
  }, [startTutorialWave]);

  const handleTutorialNext = useCallback(() => {
    if (tutorialStep >= TUT_STEP.finish) {
      finishTutorial();
      return;
    }
    setTutorialStep((prev) => prev + 1);
  }, [finishTutorial, tutorialStep]);

  const handleToggleStation = useCallback(
    (index: StationIndex, isTrusted: boolean) => {
      if (screen !== 'game' || paused || alertPopup !== null || waveEndPopup !== null) return;
      if (tutorialMode) {
        // Only the scripted target station responds during action steps;
        // free play (watch) allows any overclock.
        const allowed =
          (tutorialStep === TUT_STEP.placeOc && index === 0) ||
          (tutorialStep === TUT_STEP.removeOc && index === 0) ||
          (tutorialStep === TUT_STEP.repair && index === 2) ||
          tutorialStep === TUT_STEP.freePlay;
        if (!allowed) return;
      }
      const run = runRef.current;
      const wave = waveRef.current;
      if (!run || !wave) return;

      // Tap-to-repair active breakdown (no OC debounce so rapid repair taps feel crisp)
      const activeBreakdown = wave.breakdowns.find((b) => b.active && b.stationIndex === index);
      if (activeBreakdown) {
        const rep = tapRepairBreakdown(wave, index);
        if (rep.repaired) {
          audioRef.current?.playRepairDone();
          browserHaptics.tap();
          const anyLeft = wave.breakdowns.some((b) => b.active);
          if (!anyLeft) audioRef.current?.stopAlarm();
          spawnFx(index, 'تعمیر شد!', 'pay');
          setLiveStatus(
            `${stringsRef.current.stations[index]} تعمیر شد و دوباره فعال است.`,
          );
          if (tutorialMode && tutorialStep === TUT_STEP.repair) {
            setTutorialStep(TUT_STEP.repair + 1);
          }
        } else {
          audioRef.current?.playRepairTap(rep.repairPct);
          browserHaptics.tap();
        }
        syncHudSnapshot(run, wave);
        gameScreenRef.current?.syncFrame(run, wave);
        return;
      }

      if (!recordHumanInput(isTrusted, 'oc')) return;

      const s = stringsRef.current;
      const stationName = s.stations[index];
      const res = toggleOverclock(run, index);

      if (res.status === 'added' || res.status === 'swapped') {
        browserHaptics.tap();
        setLiveStatus(
          res.status === 'swapped'
            ? s.game.statusOverclockSwapped(stationName)
            : s.game.statusOverclockAdded(stationName),
        );
      } else if (res.status === 'removed') {
        setLiveStatus(s.game.statusOverclockRemoved(stationName));
      } else {
        audioRef.current?.playRejected();
        spawnFx(index, s.game.noFreeCharge, 'reject');
        setLiveStatus(s.game.statusNoCharge);
        return;
      }

      syncHudSnapshot(run, wave);
      if (tutorialMode && index === 0) {
        if (tutorialStep === TUT_STEP.placeOc && run.overclocks.has(0)) {
          tutorialProduceCountRef.current = 0;
          prevSourceProgressRef.current = wave.stations[0].progress;
          setTutorialStep(TUT_STEP.watchProduce);
        } else if (tutorialStep === TUT_STEP.removeOc && !run.overclocks.has(0)) {
          setTutorialStep(TUT_STEP.freePlay);
        }
      }
    },
    [alertPopup, paused, recordHumanInput, screen, spawnFx, syncHudSnapshot, tutorialMode, tutorialStep, waveEndPopup],
  );

  const handleToggleMute = useCallback(() => {
    if (!audioRef.current) return;
    const nextMuted = audioRef.current.toggleMute();
    setMuted(nextMuted);
    if (!nextMuted && waveRef.current?.breakdowns.some((b) => b.active)) {
      audioRef.current.startAlarm();
    }
  }, []);

  const handleTogglePause = useCallback(() => {
    if (screen !== 'game' || tutorialMode || alertPopup !== null || waveEndPopup !== null) return;
    setPaused((p) => !p);
  }, [alertPopup, screen, tutorialMode, waveEndPopup]);

  const handleLeaveToHome = useCallback(() => {
    clockRef.current?.stop();
    audioRef.current?.stopAlarm();
    setTutorialMode(false);
    setPaused(false);
    setAlertPopup(null);
    setWaveEndPopup(null);
    setOutputChoiceOpen(false);
    navigateTo('start');
  }, [navigateTo]);

  const handleOpenLeaderboard = useCallback(
    (from: ScreenId) => {
      setOrigin(from);
      setLeaderboardPeriod('all');
      navigateTo('leaderboard');
      void scoreStore.fetchLeaderboard().then((res) => {
        setScores(res.scores);
        setIsSharedBoard(res.isShared);
      });
    },
    [navigateTo, scoreStore],
  );

  const handleBackFromLeaderboard = useCallback(() => {
    navigateTo(origin);
  }, [navigateTo, origin]);

  const handleToggleShopOffer = useCallback(
    (offerIdx: number) => {
      if (shopLocked || !shop || !runRef.current) return;
      const run = runRef.current;
      const res = toggleShopOfferSelection(shop, offerIdx, run.money, run.bonusTime, config);
      if (res.rejected) {
        audioRef.current?.playRejected();
        return;
      }
      if (res.changed) {
        setShop(res.shop);
      }
    },
    [config, shop, shopLocked],
  );

  const handleAdjustShopSeconds = useCallback(
    (delta: -1 | 1) => {
      if (shopLocked || !shop || !runRef.current) return;
      const run = runRef.current;
      const res = adjustShopSeconds(shop, delta, run.money, run.bonusTime, config);
      if (res.changed) {
        setShop(res.shop);
      }
    },
    [config, shop, shopLocked],
  );

  const handleToggleShopLock = useCallback(
    (slotIndex: number) => {
      if (shopLocked || !runRef.current) return;
      const run = runRef.current;
      const nextLocks: [boolean, boolean, boolean] = [...run.offerLocks];
      nextLocks[slotIndex] = !nextLocks[slotIndex];
      run.offerLocks = nextLocks;
      // Trigger light re-render with updated lock state
      setShop((prev) => (prev ? { ...prev } : prev));
    },
    [shopLocked],
  );

  const handleConfirmShop = useCallback(() => {
    if (shopLocked || !shop || !runRef.current) return;
    const nextRun = confirmShopPurchase(runRef.current, shop, config);
    if (!nextRun) return;
    runRef.current = nextRun;
    if (nextRun.outputTokens >= 3) {
      setOutputChoiceOpen(true);
      return;
    }
    setShop(null);
    startWaveForRun(nextRun);
  }, [config, shop, shopLocked, startWaveForRun]);

  const handleChooseOutputStation = useCallback(
    (stationIndex: StationIndex) => {
      const run = runRef.current;
      if (!run) return;
      const updated = applyOutputUpgrade(run, stationIndex);
      runRef.current = updated;
      audioRef.current?.playFanfare();
      if (updated.outputTokens >= 3) {
        setShop((prev) => (prev ? { ...prev } : prev));
        return;
      }
      setOutputChoiceOpen(false);
      setShop(null);
      startWaveForRun(updated);
    },
    [startWaveForRun],
  );

  const handleSkipShop = useCallback(() => {
    if (shopLocked || !runRef.current) return;
    const nextRun = skipShop(runRef.current);
    setShop(null);
    startWaveForRun(nextRun);
  }, [shopLocked, startWaveForRun]);

  const activeRun = runRef.current;

  if (isAdminRoute) {
    return (
      <main className="tpf-app-shell" dir="ltr" lang="fa">
        <AdminScreen
          onBack={() => {
            if (typeof window !== 'undefined') window.location.hash = '';
            setIsAdminRoute(false);
          }}
        />
      </main>
    );
  }

  return (
    <main className="tpf-app-shell" dir="ltr" lang="fa">
      {screen === 'start' && (
        <StartScreen
          strings={strings}
          playerName={playerProfile.name}
          playerPhone={playerProfile.phone}
          onPlay={handlePlayAgain}
          onLeaderboard={() => handleOpenLeaderboard('start')}
          botResetWarning={botResetWarning}
        />
      )}

      {screen === 'signup' && (
        <SignupScreen
          strings={strings}
          playerName={playerProfile.name}
          playerPhone={playerProfile.phone}
          playerUniversity={playerProfile.university ?? ''}
          playerMajor={playerProfile.major ?? ''}
          onSubmit={(profile) => {
            handleSubmitProfile(profile);
            handlePlay();
          }}
          onBack={() => navigateTo('start')}
        />
      )}

      {screen === 'game' && (
        <>
          <GameScreen
            ref={gameScreenRef}
            config={config}
            strings={strings}
            waveNumber={hud.waveNumber}
            money={hud.money}
            delivered={hud.delivered}
            quota={hud.quota}
            initialTimeSec={hud.initialTimeSec}
            levels={hud.levels}
            outputBonus={hud.outputBonus}
            overclockedStations={hud.overclockedStations}
            brokenStations={hud.brokenStations}
            liveStatus={liveStatus}
            floatingFx={floatingFx}
            tutorialActive={tutorialInputBlocked || paused || countdown !== null || alertPopup !== null || waveEndPopup !== null}
            onToggleStation={handleToggleStation}
            onTogglePause={handleTogglePause}
          />
          <TutorialOverlay
            strings={strings}
            active={tutorialMode}
            stepIndex={tutorialStep}
            onNext={handleTutorialNext}
            onSkip={finishTutorial}
          />

          {countdown !== null && (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed inset-0 z-40 grid place-items-center"
            >
              <span
                key={countdown}
                dir="rtl"
                className={`tpf-display ${
                  countdown > 0
                    ? 'tpf-countdown-num text-[110px] text-[#C50032]'
                    : 'tpf-countdown-go text-[84px] text-[#166534]'
                }`}
              >
                {countdown > 0 ? countdown.toLocaleString('fa-IR') : 'برو!'}
              </span>
            </div>
          )}

          {/* Pause Menu (Classic Maroon Theme) */}
          {paused && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" dir="rtl">
              <div className="w-full max-w-[320px] rounded-[20px] bg-[#FDFDFD] p-5 text-[#292929] shadow-2xl">
                <h2 className="tpf-display text-center text-[22px] text-[#72001D]">
                  توقف بازی
                </h2>
                <div className="mt-4 grid gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaused(false)}
                    className="w-full min-h-[44px] rounded-full bg-[#C50032] font-extrabold text-white"
                  >
                    ادامه بازی
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className="w-full min-h-[42px] rounded-full border border-[#E3C7CE] bg-[#FBF4F6] font-bold text-[#72001D]"
                  >
                    {muted
                      ? 'وصل صدا'
                      : 'قطع صدا'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaused(false);
                      handleOpenTutorialInGame();
                    }}
                    className="w-full min-h-[42px] rounded-full border border-[#E3C7CE] bg-white font-bold text-[#72001D]"
                  >
                    آموزش بازی
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaused(false);
                      handleOpenLeaderboard('game');
                    }}
                    className="w-full min-h-[42px] rounded-full border border-[#E3C7CE] bg-white font-bold text-[#72001D]"
                  >
                    جدول امتیازات
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      audioRef.current?.stopAlarm();
                      setPaused(false);
                      handlePlay();
                    }}
                    className="w-full min-h-[42px] rounded-full border border-[#E3C7CE] bg-white font-bold text-[#72001D]"
                  >
                    شروع مجدد
                  </button>
                  <button
                    type="button"
                    onClick={handleLeaveToHome}
                    className="w-full min-h-[42px] rounded-full border border-[#E3C7CE] bg-white font-bold text-[#5C5C5C]"
                  >
                    بازگشت به خانه
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Breakdown / Overclock Unlock Alert Popup */}
          {alertPopup && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4" dir="rtl">
              <div className="w-full max-w-[340px] rounded-[20px] bg-[#FDFDFD] p-5 text-center text-[#292929] shadow-2xl">
                <div className="mx-auto mb-2.5 grid h-12 w-12 place-items-center rounded-full bg-[#FFD75E] text-[24px] font-black text-[#72001D]">
                  {alertPopup.kind === 'unlock' ? <BoltIcon className="h-6 w-6" /> : '!'}
                </div>
                {alertPopup.kind === 'unlock' ? (
                  <>
                    <h2 className="tpf-display text-[20px] text-[#72001D]">
                      {`بوستر جدید باز شد! (${alertPopup.slots})`}
                    </h2>
                    <p className="mt-2 text-[13px] leading-relaxed text-[#5C5C5C]">
                      {`در روز ${alertPopup.wave} اکنون می‌توانید همزمان روی ${alertPopup.slots} دستگاه بوستر بگذارید.`}
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="tpf-display text-[20px] text-[#B91C1C]">
                      خرابی دستگاه!
                    </h2>
                    <p className="mt-2 text-[13px] font-bold text-[#292929]">
                      {alertPopup.stations.map((i) => strings.stations[i]).join('، ')}
                    </p>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#5C5C5C]">
                      {alertPopup.firstTime
                        ? 'دستگاه متوقف شده! ۷ بار روی آن بزنید تا تعمیر شود (هر ضربه ~۱۵٪). تا تعمیر نشود کار نمی‌کند.'
                        : 'برای تعمیر و راه‌اندازی مجدد، ۷ بار روی دستگاه ضربه بزنید.'}
                    </p>
                  </>
                )}
                <button
                  type="button"
                  autoFocus
                  onClick={() => {
                    setAlertPopup(null);
                    if (pendingCountdownRef.current) {
                      pendingCountdownRef.current = false;
                      beginCountdown();
                    }
                  }}
                  className="mt-4 w-full min-h-[44px] rounded-full bg-[#C50032] font-extrabold text-white"
                >
                  متوجه شدم
                </button>
              </div>
            </div>
          )}

          {/* Wave End Popup */}
          {waveEndPopup && (
            <WaveEndPopup
              popup={waveEndPopup}
              onContinue={handleWaveEndContinue}
              onCoin={() => audioRef.current?.playCoinClink()}
            />
          )}
        </>
      )}

      {screen === 'shop' && activeRun && shop && (
        <>
          <ShopScreen
            config={config}
            strings={strings}
            run={activeRun}
            shop={shop}
            delivered={shopWaveDelivered.delivered}
            quota={shopWaveDelivered.quota}
            nextWaveQuota={demandModel.getQuota(activeRun.wave + 1)}
            locked={shopLocked}
            onToggleOffer={handleToggleShopOffer}
            onToggleLock={handleToggleShopLock}
            onAdjustSeconds={handleAdjustShopSeconds}
            onConfirm={handleConfirmShop}
            onSkip={handleSkipShop}
            onShopInput={(isTrusted) => recordHumanInput(isTrusted, 'shop')}
          />

          {/* Output Token Upgrade Choice Popup */}
          {outputChoiceOpen && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" dir="rtl">
              <div className="w-full max-w-[360px] rounded-[20px] bg-[#FDFDFD] p-5 text-[#292929] shadow-2xl">
                <h2 className="tpf-display text-center text-[20px] text-[#72001D]">
                  ارتقای خروجی (+۱ تولید/چرخه)
                </h2>
                <p className="mt-1 text-center text-[12.5px] text-[#5C5C5C]">
                  ۳ توکن مصرف می‌شود. یکی از دستگاه‌ها را انتخاب کنید:
                </p>
                <div className="mt-3.5 grid gap-2">
                  {([0, 1, 2, 3] as StationIndex[]).map((stIdx) => {
                    const b = batchOf(activeRun, stIdx, config);
                    return (
                      <button
                        key={stIdx}
                        type="button"
                        onClick={() => handleChooseOutputStation(stIdx)}
                        className="flex items-center justify-between rounded-[14px] border border-[#E3C7CE] bg-[#FBF4F6] px-3.5 py-2.5 font-bold text-[#72001D] transition-transform active:scale-[0.98]"
                      >
                        <span>{strings.stations[stIdx]}</span>
                        <span dir="ltr" className="tpf-num text-[12px] text-[#5C5C5C]">
                          ×{b} → ×{Math.min(config.bufferCap, b + 1)}/cycle
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {screen === 'leaderboard' && (
        <LeaderboardScreen
          strings={strings}
          scores={scores}
          rivals={config.rivals}
          playerPhone={playerProfile.phone}
          playerUniversity={playerProfile.university}
          playerMajor={playerProfile.major}
          isShared={isSharedBoard}
          period={leaderboardPeriod}
          onPeriodChange={setLeaderboardPeriod}
          onBack={handleBackFromLeaderboard}
          onPlayAgain={handlePlayAgain}
        />
      )}

      {screen === 'gameover' && (
        <GameOverScreen
          strings={strings}
          finalScore={gameOverSummary.finalScore}
          finalMoney={gameOverSummary.finalMoney}
          totalInvested={gameOverSummary.totalInvested}
          wavesPassed={gameOverSummary.wavesPassed}
          totalOrders={gameOverSummary.totalOrders}
          rank={gameOverSummary.rank}
          lossReason={gameOverSummary.lossReason}
          saveStatus={saveStatus}
          onRetrySubmit={handleRetrySubmit}
          onPlayAgain={handlePlayAgain}
          onLeaderboard={() => handleOpenLeaderboard('gameover')}
          onHome={() => navigateTo('start')}
        />
      )}
    </main>
  );
}
