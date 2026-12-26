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
import {
  formatMoney,
  getStrings,
  loadSavedLocale,
  saveLocale,
  type Locale,
} from './ports/locale';
import { createSessionRng } from './ports/rng';
import {
  captureReferredByFromUrl,
  createEditSecret,
  createLocalStorageScoreStore,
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

interface GameOverSummary {
  finalScore: number;
  finalMoney: number;
  totalInvested: number;
  wavesPassed: number;
  totalOrders: number;
  rank: number;
  lossReason?: string;
}

interface LastRunSubmission {
  id: string;
  editSecret: string;
  money: number;
  waves: number;
  orders: number;
  dateEpochMs: number;
}

export default function App() {
  const config = DEFAULT_CONFIG;

  // Bilingual locale persisted in localStorage
  const [locale, setLocale] = useState<Locale>(() => loadSavedLocale());
  const strings = useMemo(() => getStrings(locale), [locale]);
  const stringsRef = useRef(strings);
  stringsRef.current = strings;

  // Player registration profile ({ name, phone }) persisted in localStorage
  const [playerProfile, setPlayerProfile] = useState<PlayerProfile>(() =>
    loadSavedPlayerProfile(),
  );
  const playerProfileRef = useRef<PlayerProfile>(playerProfile);
  playerProfileRef.current = playerProfile;

  // Sync <html lang="en|fa" dir="ltr|rtl"> whenever locale changes
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = locale;
      document.documentElement.dir = 'ltr';
    }
    saveLocale(locale);
  }, [locale]);

  const handleLocaleChange = useCallback((nextLocale: Locale) => {
    setLocale(nextLocale);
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

  const handlePlayerNameChange = useCallback((nextName: string) => {
    setPlayerProfile((prev) => {
      const next = { ...prev, name: nextName };
      savePlayerProfile(next);
      return next;
    });
  }, []);

  const handlePlayerUniversityChange = useCallback((nextUni: string) => {
    setPlayerProfile((prev) => {
      const next = { ...prev, university: nextUni };
      savePlayerProfile(next);
      return next;
    });
  }, []);

  const handlePlayerMajorChange = useCallback((nextMajor: string) => {
    setPlayerProfile((prev) => {
      const next = { ...prev, major: nextMajor };
      savePlayerProfile(next);
      return next;
    });
  }, []);

  const handlePlayerPhoneChange = useCallback((nextPhone: string) => {
    setPlayerProfile((prev) => {
      const next = { ...prev, phone: nextPhone };
      savePlayerProfile(next);
      return next;
    });
  }, []);

  // Stable platform ports & deterministic demand model
  const demandModel = useMemo(() => createDemandModel(config), [config]);
  const scoreStore = useMemo(() => createLocalStorageScoreStore(config), [config]);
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
  const [saveStatus, setSaveStatus] = useState<'saving' | 'saved' | 'failed' | 'blocked_bot'>('saved');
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
  const lastClockTickSecRef = useRef<number>(6);
  const pendingWaveEndRef = useRef<{ run: RunState; wave: WaveState } | null>(null);
  const [shop, setShop] = useState<ShopState | null>(null);
  const [shopLocked, setShopLocked] = useState(false);
  const [shopWaveDelivered, setShopWaveDelivered] = useState({ delivered: 0, quota: 0 });
  const [tutorialActive, setTutorialActive] = useState(false);
  const [tutorialStep, setTutorialStep] = useState(0);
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
      const idx = merged.findIndex(
        (entry) =>
          (entry.id && entry.id === scoreId) ||
          (entry.isPlayer && entry.dateEpochMs === dateEpochMs && entry.money === money),
      );
      return idx >= 0 ? idx + 1 : merged.length;
    },
    [config.rivals],
  );

  const finalizeWaveEnd = useCallback(
    (run: RunState, wave: WaveState) => {
      clockRef.current?.stop();
      audioRef.current?.stopAlarm();
      clearAllFx();

      if (!didWavePass(wave)) {
        const scoreId = createScoreId();
        const editSecret = createEditSecret();
        const validated = validatePlayerProfile(
          playerProfileRef.current.name,
          playerProfileRef.current.phone,
          playerProfileRef.current.university ?? '',
          playerProfileRef.current.major ?? '',
        );
        const myRefCode = getOrCreateReferralCode(validated.sanitized.phone);
        const referredBy = getReferredBy(myRefCode);
        const nowMs = Date.now();
        const record: ScoreRecord = {
          id: scoreId,
          name: validated.sanitized.name || stringsRef.current.leaderboard.playerDefaultName,
          ...(validated.phoneValid ? { phone: validated.sanitized.phone } : {}),
          ...(validated.sanitized.university ? { university: validated.sanitized.university } : {}),
          ...(validated.sanitized.major ? { major: validated.sanitized.major } : {}),
          referralCode: myRefCode,
          ...(referredBy ? { referredBy } : {}),
          invested: run.totalInvested,
          score: computeCompositeScore(Math.max(0, run.wave - 1), run.totalOrders, run.money, run.totalInvested, 0),
          money: run.money,
          waves: Math.max(0, run.wave - 1),
          orders: run.totalOrders,
          dateEpochMs: nowMs,
          isPlayer: true,
        };

        lastRunRef.current = {
          id: scoreId,
          editSecret,
          money: record.money,
          waves: record.waves,
          orders: record.orders,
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
        const lossReason = stringsRef.current.isRtl
          ? `${shortBy} قوطی کم آوردید (${wave.delivered} از ${wave.quota}) · گلوگاه: ${stName} (سطح ${stLvl})`
          : `Short by ${shortBy} cans (${wave.delivered}/${wave.quota}) · Bottleneck: ${stName} (Lv.${stLvl})`;
        const optimisticRank = computeRankForScore([...scores, record], scoreId, record.money, nowMs);
        setGameOverSummary({
          finalScore: record.score ?? 0,
          finalMoney: record.money,
          totalInvested: run.totalInvested,
          wavesPassed: record.waves,
          totalOrders: record.orders,
          rank: optimisticRank,
          lossReason,
        });
        setScores((prev) => [...prev, record]);

        // Submit to shared backend (and persist in localStorage) then refine exact rank.
        // The referral is only locked in once the server accepts the score,
        // so a failed submission can still credit the referrer on retry.
        const tSnap = inputTelemetryRef.current;
        const telemetry: InputTelemetry = {
          totalClicks: tSnap.totalClicks,
          untrustedClicks: tSnap.untrustedClicks,
          minDeltaMs: tSnap.minDeltaMs,
          maxClicksIn1s: tSnap.maxClicksIn1s,
          ocSwaps: tSnap.ocSwaps,
          sub45msClicks: tSnap.sub45msClicks,
          ocBurstMax: tSnap.ocBurstMax,
          webdriver: typeof navigator !== 'undefined' && Boolean((navigator as Navigator & { webdriver?: boolean }).webdriver),
        };
        setSaveStatus('saving');
        const submitNow = async () => {
          const tok = runTokenRef.current ?? (runTokenPromiseRef.current ? await runTokenPromiseRef.current : null);
          runTokenRef.current = tok;
          lastSubmitRef.current = { record, editSecret, telemetry, runToken: tok, nowMs };
          const res = await scoreStore.submitScore(record, editSecret, undefined, tok, telemetry);
          if (res.isShared && referredBy) markReferralUsed();
          setScores(res.scores);
          setIsSharedBoard(res.isShared);
          setSaveStatus(res.rejectedReason === 'bot' ? 'blocked_bot' : res.isShared ? 'saved' : 'failed');
          if (lastRunRef.current?.id === scoreId) {
            // The server adds any referral bonus to the submission, so the
            // saved record's score is the final one to show.
            const saved = res.scores.find((s) => s.id === scoreId);
            setGameOverSummary((prev) => ({
              ...prev,
              ...(typeof saved?.score === 'number' ? { finalScore: saved.score } : {}),
              rank: computeRankForScore(res.scores, scoreId, record.money, nowMs),
            }));
          }
        };
        void submitNow();

        audioRef.current?.playRunFailed();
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
    [clearAllFx, computeRankForScore, config, navigateTo, scoreStore, scores],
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
        bottleneckText = stringsRef.current.isRtl
          ? `گلوگاه: ${stName} — ${slowestEff.toFixed(1)}s برای هر واحد`
          : `Bottleneck: ${stName} — ${slowestEff.toFixed(1)}s per unit`;
      } else {
        audioRef.current?.playCoinClink();
      }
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

  // Manage simulation clock strictly based on screen, tutorial, pause, alert, and wave-end overlays
  useEffect(() => {
    const clock = clockRef.current;
    if (!clock) return;

    if (screen !== 'game' || tutorialActive || paused || alertPopup !== null || waveEndPopup !== null) {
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

      // Final 5s mechanical clock tick-toc (5, 4, 3, 2, 1)
      if (activeWave.timeLeft > 0 && activeWave.timeLeft <= 5) {
        const sec = Math.ceil(activeWave.timeLeft - 1e-9);
        if (sec >= 1 && sec <= 5 && sec < lastClockTickSecRef.current) {
          lastClockTickSecRef.current = sec;
          const vol = 0.35 + ((5 - sec) / 4) * 0.45;
          audioRef.current?.playClockTick(sec % 2 === 1, vol);
        }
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

      if (result.waveEnded) {
        handleWaveEnd(activeRun, activeWave);
      }
    });

    return () => {
      clock.stop();
    };
  }, [alertPopup, config, handleWaveEnd, paused, screen, spawnFx, syncHudSnapshot, tutorialActive, waveEndPopup]);

  // Repaint game screen frame immediately when locale changes during active wave
  useEffect(() => {
    if (screen === 'game' && runRef.current && waveRef.current) {
      gameScreenRef.current?.syncFrame(runRef.current, waveRef.current);
    }
  }, [locale, screen]);

  const startWaveForRun = useCallback(
    (run: RunState, openTutorial: boolean) => {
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
      lastClockTickSecRef.current = 6;
      audioRef.current?.stopAlarm();
      setPaused(false);
      setWaveEndPopup(null);
      pendingWaveEndRef.current = null;
      clearAllFx();
      setLiveStatus('');
      syncHudSnapshot(run, wave);
      navigateTo('game');
      if (openTutorial) {
        setTutorialStep(0);
        setTutorialActive(true);
        setAlertPopup(null);
      } else {
        setTutorialActive(false);
        const curSlots = overclockSlots(run.wave);
        const prevSlots = run.wave > 1 ? overclockSlots(run.wave - 1) : curSlots;
        if (curSlots > prevSlots) {
          audioRef.current?.playFanfare();
          setAlertPopup({ kind: 'unlock', wave: run.wave, slots: curSlots });
        } else {
          setAlertPopup(null);
        }
      }
      requestAnimationFrame(() => {
        if (runRef.current && waveRef.current) {
          gameScreenRef.current?.syncFrame(runRef.current, waveRef.current);
        }
      });
    },
    [clearAllFx, config, demandModel, navigateTo, syncHudSnapshot],
  );

  const handlePlay = useCallback(() => {
    setBotResetWarning(false);
    resetInputTelemetry();
    const check = validatePlayerProfile(
      playerProfileRef.current.name,
      playerProfileRef.current.phone,
      playerProfileRef.current.university ?? '',
    );
    if (!check.valid) {
      navigateTo('start');
      return;
    }
    const saved = savePlayerProfile(check.sanitized);
    setPlayerProfile(saved);
    setOrigin('start');
    rngRef.current = createSessionRng();
    // Referral bonuses are score-only; a referred player starts with the
    // same money as everyone else.
    getOrCreateReferralCode(saved.phone);
    const run = createRunState(config);
    runTokenRef.current = null;
    const tokP = startServerRun();
    runTokenPromiseRef.current = tokP;
    void tokP.then((tok) => { if (runTokenPromiseRef.current === tokP) runTokenRef.current = tok; });
    startWaveForRun(run, true);
  }, [config, navigateTo, startWaveForRun]);

  const handleHowToPlayFromStart = useCallback(() => {
    const check = validatePlayerProfile(
      playerProfileRef.current.name,
      playerProfileRef.current.phone,
      playerProfileRef.current.university ?? '',
    );
    if (!check.valid) {
      navigateTo('start');
      return;
    }
    const saved = savePlayerProfile(check.sanitized);
    setPlayerProfile(saved);
    setOrigin('start');
    rngRef.current = createSessionRng();
    getOrCreateReferralCode(saved.phone);
    const run = createRunState(config);
    runTokenRef.current = null;
    const tokP = startServerRun();
    runTokenPromiseRef.current = tokP;
    void tokP.then((tok) => { if (runTokenPromiseRef.current === tokP) runTokenRef.current = tok; });
    startWaveForRun(run, true);
  }, [config, navigateTo, startWaveForRun]);

  const handleRetrySubmit = useCallback(() => {
    const last = lastSubmitRef.current;
    if (!last) return;
    setSaveStatus('saving');
    void scoreStore.submitScore(last.record, last.editSecret, undefined, last.runToken, last.telemetry).then((res) => {
      if (res.isShared && last.record.referredBy) markReferralUsed();
      setScores(res.scores);
      setIsSharedBoard(res.isShared);
      setSaveStatus(res.rejectedReason === 'bot' ? 'blocked_bot' : res.isShared ? 'saved' : 'failed');
      if (lastRunRef.current?.id === last.record.id) {
        const saved = res.scores.find((s) => s.id === last.record.id);
        setGameOverSummary((prev) => ({
          ...prev,
          ...(typeof saved?.score === 'number' ? { finalScore: saved.score } : {}),
          rank: computeRankForScore(res.scores, last.record.id ?? '', last.record.money, last.nowMs),
        }));
      }
    });
  }, [scoreStore]);

  const handleUpdateLastScoreProfile = useCallback(
    (profile: PlayerProfile) => {
      const saved = savePlayerProfile(profile);
      setPlayerProfile(saved);
      const last = lastRunRef.current;
      if (!last) return;

      // Optimistic local state update
      setScores((prev) =>
        prev.map((s) =>
          s.id === last.id ? { ...s, name: saved.name, phone: saved.phone } : s,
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
    [computeRankForScore, scoreStore],
  );

  const handleOpenTutorialInGame = useCallback(() => {
    setTutorialStep(0);
    setTutorialActive(true);
  }, []);

  const handleTutorialNext = useCallback(() => {
    setTutorialStep((prev) => {
      if (prev + 1 >= stringsRef.current.tutorial.steps.length) {
        setTutorialActive(false);
        return 0;
      }
      return prev + 1;
    });
  }, []);

  const handleToggleStation = useCallback(
    (index: StationIndex, isTrusted: boolean) => {
      if (screen !== 'game' || tutorialActive || paused || alertPopup !== null || waveEndPopup !== null) return;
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
          spawnFx(index, stringsRef.current.isRtl ? 'تعمیر شد!' : 'Repaired!', 'pay');
          setLiveStatus(
            stringsRef.current.isRtl
              ? `${stringsRef.current.stations[index]} تعمیر شد و دوباره فعال است.`
              : `${stringsRef.current.stations[index]} repaired and back online.`,
          );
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
        audioRef.current?.playOverclockPlaced();
        browserHaptics.tap();
        setLiveStatus(
          res.status === 'swapped'
            ? s.game.statusOverclockSwapped(stationName)
            : s.game.statusOverclockAdded(stationName),
        );
      } else if (res.status === 'removed') {
        audioRef.current?.playOverclockRemoved();
        setLiveStatus(s.game.statusOverclockRemoved(stationName));
      } else {
        audioRef.current?.playRejected();
        spawnFx(index, s.game.noFreeCharge, 'reject');
        setLiveStatus(s.game.statusNoCharge);
        return;
      }

      syncHudSnapshot(run, wave);
    },
    [alertPopup, paused, recordHumanInput, screen, spawnFx, syncHudSnapshot, tutorialActive, waveEndPopup],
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
    if (screen !== 'game' || tutorialActive || alertPopup !== null || waveEndPopup !== null) return;
    setPaused((p) => !p);
  }, [alertPopup, screen, tutorialActive, waveEndPopup]);

  const handleLeaveToHome = useCallback(() => {
    clockRef.current?.stop();
    audioRef.current?.stopAlarm();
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
    startWaveForRun(nextRun, false);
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
      startWaveForRun(updated, false);
    },
    [startWaveForRun],
  );

  const handleSkipShop = useCallback(() => {
    if (shopLocked || !runRef.current) return;
    const nextRun = skipShop(runRef.current);
    setShop(null);
    startWaveForRun(nextRun, false);
  }, [shopLocked, startWaveForRun]);

  const activeRun = runRef.current;

  if (isAdminRoute) {
    return (
      <main className="tpf-app-shell" dir="ltr" lang={locale}>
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
    <main className="tpf-app-shell" dir="ltr" lang={locale}>
      {screen === 'start' && (
        <StartScreen
          strings={strings}
          locale={locale}
          playerName={playerProfile.name}
          playerPhone={playerProfile.phone}
          playerUniversity={playerProfile.university ?? ''}
          playerMajor={playerProfile.major ?? ''}
          onPlayerNameChange={handlePlayerNameChange}
          onPlayerPhoneChange={handlePlayerPhoneChange}
          onPlayerUniversityChange={handlePlayerUniversityChange}
          onPlayerMajorChange={handlePlayerMajorChange}
          onLocaleChange={handleLocaleChange}
          onPlay={handlePlay}
          onLeaderboard={() => handleOpenLeaderboard('start')}
          onHowToPlay={handleHowToPlayFromStart}
          botResetWarning={botResetWarning}
        />
      )}

      {screen === 'game' && (
        <>
          <GameScreen
            ref={gameScreenRef}
            config={config}
            strings={strings}
            locale={locale}
            waveNumber={hud.waveNumber}
            money={hud.money}
            delivered={hud.delivered}
            quota={hud.quota}
            initialTimeSec={hud.initialTimeSec}
            levels={hud.levels}
            outputBonus={hud.outputBonus}
            overclockedStations={hud.overclockedStations}
            brokenStations={hud.brokenStations}
            muted={muted}
            liveStatus={liveStatus}
            floatingFx={floatingFx}
            tutorialActive={tutorialActive || paused || alertPopup !== null || waveEndPopup !== null}
            onLocaleChange={handleLocaleChange}
            onToggleStation={handleToggleStation}
            onToggleMute={handleToggleMute}
            onTogglePause={handleTogglePause}
            onOpenLeaderboard={() => handleOpenLeaderboard('game')}
            onOpenTutorial={handleOpenTutorialInGame}
          />
          <TutorialOverlay
            strings={strings}
            active={tutorialActive}
            stepIndex={tutorialStep}
            onNext={handleTutorialNext}
          />

          {/* Pause Menu (Classic Maroon Theme) */}
          {paused && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" dir={strings.isRtl ? 'rtl' : 'ltr'}>
              <div className="w-full max-w-[320px] rounded-[20px] bg-[#FDFDFD] p-5 text-[#292929] shadow-2xl">
                <h2 className="tpf-display text-center text-[22px] text-[#72001D]">
                  {strings.isRtl ? 'توقف بازی' : 'Paused'}
                </h2>
                <div className="mt-4 grid gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPaused(false)}
                    className="w-full min-h-[44px] rounded-full bg-[#C50032] font-extrabold text-white"
                  >
                    {strings.isRtl ? 'ادامه بازی' : 'Continue'}
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className="w-full min-h-[42px] rounded-full border border-[#E3C7CE] bg-[#FBF4F6] font-bold text-[#72001D]"
                  >
                    {muted
                      ? strings.isRtl ? 'وصل صدا' : 'Unmute sound'
                      : strings.isRtl ? 'قطع صدا' : 'Mute sound'}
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
                    {strings.isRtl ? 'شروع مجدد' : 'Reset run'}
                  </button>
                  <button
                    type="button"
                    onClick={handleLeaveToHome}
                    className="w-full min-h-[42px] rounded-full border border-[#E3C7CE] bg-white font-bold text-[#5C5C5C]"
                  >
                    {strings.isRtl ? 'بازگشت به خانه' : 'Leave to home'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Breakdown / Overclock Unlock Alert Popup */}
          {alertPopup && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4" dir={strings.isRtl ? 'rtl' : 'ltr'}>
              <div className="w-full max-w-[340px] rounded-[20px] bg-[#FDFDFD] p-5 text-center text-[#292929] shadow-2xl">
                <div className="mx-auto mb-2.5 grid h-12 w-12 place-items-center rounded-full bg-[#FFD75E] text-[24px] font-black text-[#72001D]">
                  {alertPopup.kind === 'unlock' ? '⚡' : '!'}
                </div>
                {alertPopup.kind === 'unlock' ? (
                  <>
                    <h2 className="tpf-display text-[20px] text-[#72001D]">
                      {strings.isRtl
                        ? `شارژ اورکلاک جدید باز شد! (${alertPopup.slots})`
                        : `New overclock charge unlocked! (${alertPopup.slots})`}
                    </h2>
                    <p className="mt-2 text-[13px] leading-relaxed text-[#5C5C5C]">
                      {strings.isRtl
                        ? `در موج ${alertPopup.wave} اکنون می‌توانید همزمان ${alertPopup.slots} دستگاه را اورکلاک کنید.`
                        : `At wave ${alertPopup.wave}, you can now overclock ${alertPopup.slots} stations at once.`}
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="tpf-display text-[20px] text-[#B91C1C]">
                      {strings.isRtl ? 'خرابی دستگاه!' : 'Station breakdown!'}
                    </h2>
                    <p className="mt-2 text-[13px] font-bold text-[#292929]">
                      {alertPopup.stations.map((i) => strings.stations[i]).join('، ')}
                    </p>
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#5C5C5C]">
                      {alertPopup.firstTime
                        ? strings.isRtl
                          ? 'دستگاه متوقف شده! ۷ بار روی آن بزنید تا تعمیر شود (هر ضربه ~۱۵٪). تا تعمیر نشود کار نمی‌کند.'
                          : 'Station frozen! Tap it 7 times to repair (~15% per tap). It stays offline until fully repaired.'
                        : strings.isRtl
                          ? 'برای تعمیر و راه‌اندازی مجدد، ۷ بار روی دستگاه ضربه بزنید.'
                          : 'Tap the broken station 7 times to repair and resume.'}
                    </p>
                  </>
                )}
                <button
                  type="button"
                  autoFocus
                  onClick={() => setAlertPopup(null)}
                  className="mt-4 w-full min-h-[44px] rounded-full bg-[#C50032] font-extrabold text-white"
                >
                  {strings.isRtl ? 'متوجه شدم' : 'Got it'}
                </button>
              </div>
            </div>
          )}

          {/* Wave End Popup */}
          {waveEndPopup && (
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/65 p-4" dir={strings.isRtl ? 'rtl' : 'ltr'}>
              <div className="w-full max-w-[340px] rounded-[20px] bg-[#FDFDFD] p-5 text-center text-[#292929] shadow-2xl">
                <h2 className={`tpf-display text-[22px] ${waveEndPopup.passed ? 'text-[#166534]' : 'text-[#C50032]'}`}>
                  {waveEndPopup.passed
                    ? strings.isRtl ? `دور ${waveEndPopup.wave} کامل شد!` : `Wave ${waveEndPopup.wave} complete!`
                    : strings.isRtl ? `دور ${waveEndPopup.wave} متوقف شد!` : `Wave ${waveEndPopup.wave} failed!`}
                </h2>
                <p className="mt-2 text-[14px] font-bold text-[#292929] tabular-nums">
                  {strings.isRtl
                    ? `${waveEndPopup.delivered} از ${waveEndPopup.quota} سفارش تحویل شد`
                    : `${waveEndPopup.delivered} / ${waveEndPopup.quota} orders delivered`}
                </p>
                {waveEndPopup.passed ? (
                  <p dir="ltr" className="tpf-num mt-1.5 text-[20px] font-extrabold text-[#72001D]">
                    +{formatMoney(waveEndPopup.earned)}
                  </p>
                ) : (
                  waveEndPopup.bottleneckText && (
                    <p className="mt-2 rounded-xl bg-[#FBEBEF] px-3 py-2 text-[12.5px] font-semibold text-[#72001D]">
                      {waveEndPopup.bottleneckText}
                    </p>
                  )
                )}
                <button
                  type="button"
                  autoFocus
                  onClick={handleWaveEndContinue}
                  className="mt-4 w-full min-h-[44px] rounded-full bg-[#C50032] font-extrabold text-white"
                >
                  {waveEndPopup.passed
                    ? strings.isRtl ? 'بعدی (فروشگاه)' : 'Next'
                    : strings.isRtl ? 'مشاهده نتیجه' : 'See results'}
                </button>
              </div>
            </div>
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
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4" dir={strings.isRtl ? 'rtl' : 'ltr'}>
              <div className="w-full max-w-[360px] rounded-[20px] bg-[#FDFDFD] p-5 text-[#292929] shadow-2xl">
                <h2 className="tpf-display text-center text-[20px] text-[#72001D]">
                  {strings.isRtl ? 'ارتقای خروجی (+۱ تولید/چرخه)' : 'Choose Output Upgrade'}
                </h2>
                <p className="mt-1 text-center text-[12.5px] text-[#5C5C5C]">
                  {strings.isRtl
                    ? '۳ توکن مصرف می‌شود. یکی از دستگاه‌ها را انتخاب کنید:'
                    : 'Spend 3 tokens to boost one station by +1 item per cycle:'}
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
          onPlayAgain={handlePlay}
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
          playerName={playerProfile.name}
          playerPhone={playerProfile.phone}
          saveStatus={saveStatus}
          onRetrySubmit={handleRetrySubmit}
          onUpdateProfile={handleUpdateLastScoreProfile}
          onPlayAgain={handlePlay}
          onLeaderboard={() => handleOpenLeaderboard('gameover')}
          onHome={() => navigateTo('start')}
        />
      )}
    </main>
  );
}
