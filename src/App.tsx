import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_CONFIG, type ScoreRecord } from './config/gameConfig';
import { createDemandModel } from './core/demandModel';
import {
  adjustShopSeconds,
  confirmShopPurchase,
  createShopState,
  computeCompositeScore,
  cycleTime,
  skipShop,
  toggleShopOfferSelection,
} from './core/economy';
import {
  advanceWithAccumulator,
  createRunState,
  createWaveState,
  didWavePass,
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
  getActiveReferralStartBonus,
  getOrCreateReferralCode,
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
  overclockedStations: Set<StationIndex>;
}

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

    // High-confidence bot/AI detection: abort & reset only when certain
    if (
      t.untrustedClicks >= 3 ||
      (isWebdriver && t.totalClicks >= 5) ||
      t.sub45msClicks >= 6 ||
      t.ocBurstMax >= 20
    ) {
      triggerBotReset();
      return false;
    }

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
    overclockedStations: new Set<StationIndex>(),
  });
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
    setHud({
      waveNumber: run.wave,
      money: run.money,
      delivered: wave.delivered,
      quota: wave.quota,
      initialTimeSec: Math.max(0, Math.ceil(wave.timeLeft - 1e-9)),
      levels: [run.levels[0], run.levels[1], run.levels[2], run.levels[3]],
      overclockedStations: new Set(run.overclocks),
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

  const handleWaveEnd = useCallback(
    (run: RunState, wave: WaveState) => {
      clockRef.current?.stop();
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
        const refInfo = getActiveReferralStartBonus(myRefCode);
        const nowMs = Date.now();
        const record: ScoreRecord = {
          id: scoreId,
          name: validated.sanitized.name || stringsRef.current.leaderboard.playerDefaultName,
          ...(validated.phoneValid ? { phone: validated.sanitized.phone } : {}),
          ...(validated.sanitized.university ? { university: validated.sanitized.university } : {}),
          ...(validated.sanitized.major ? { major: validated.sanitized.major } : {}),
          referralCode: myRefCode,
          ...(refInfo.referredBy ? { referredBy: refInfo.referredBy } : {}),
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
          ? `${shortBy} قوطی تا حدنصاب کم آوردید (${wave.delivered} از ${wave.quota}). گلوگاه خط: ${stName} (سطح ${stLvl}، ${slowestCycle.toFixed(2)}s) — در دور بعد زودتر ارتقا یا اورکلاک کنید.`
          : `Short by ${shortBy} cans (${wave.delivered}/${wave.quota}). Bottleneck: ${stName} (Lv.${stLvl}, ${slowestCycle.toFixed(2)}s/can) — upgrade or overclock it earlier next run.`;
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

        // Submit to shared backend (and persist in localStorage) then refine exact rank
        if (refInfo.referredBy) markReferralUsed();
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
        void scoreStore.submitScore(record, editSecret, undefined, runTokenRef.current, telemetry).then((res) => {
          setScores(res.scores);
          setIsSharedBoard(res.isShared);
          if (lastRunRef.current?.id === scoreId) {
            setGameOverSummary((prev) => ({
              ...prev,
              rank: computeRankForScore(res.scores, scoreId, record.money, nowMs),
            }));
          }
        });

        audioRef.current?.playRunFailed();
        navigateTo('gameover');
        return;
      }

      // Passed wave -> open Shop with 1.5s anti-mistap lock
      const nextShop = createShopState(run.levels, rngRef.current, config);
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

  // Manage simulation clock strictly based on screen & tutorial overlay state
  useEffect(() => {
    const clock = clockRef.current;
    if (!clock) return;

    if (screen !== 'game' || tutorialActive) {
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

      if (result.deliveries.length > 0) {
        for (const d of result.deliveries) {
          spawnFx(3, `+${formatMoney(d.pay)}`, 'pay');
          audioRef.current?.playDelivery();
        }
        syncHudSnapshot(activeRun, activeWave);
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
  }, [config, handleWaveEnd, screen, spawnFx, syncHudSnapshot, tutorialActive]);

  // Repaint game screen frame immediately when locale changes during active wave
  useEffect(() => {
    if (screen === 'game' && runRef.current && waveRef.current) {
      gameScreenRef.current?.syncFrame(runRef.current, waveRef.current);
    }
  }, [locale, screen]);

  const startWaveForRun = useCallback(
    (run: RunState, openTutorial: boolean) => {
      const waveQuota = demandModel.getQuota(run.wave);
      const wave = createWaveState(run, waveQuota, config);
      runRef.current = run;
      waveRef.current = wave;
      accumulatorRef.current = 0;
      clearAllFx();
      setLiveStatus('');
      syncHudSnapshot(run, wave);
      navigateTo('game');
      if (openTutorial) {
        setTutorialStep(0);
        setTutorialActive(true);
      } else {
        setTutorialActive(false);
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
    const myRefCode = getOrCreateReferralCode(saved.phone);
    const { startBonus } = getActiveReferralStartBonus(myRefCode);
    const run = createRunState(config, startBonus);
    runTokenRef.current = null;
    void startServerRun().then((tok) => { runTokenRef.current = tok; });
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
    const myRefCode = getOrCreateReferralCode(saved.phone);
    const { startBonus } = getActiveReferralStartBonus(myRefCode);
    const run = createRunState(config, startBonus);
    runTokenRef.current = null;
    void startServerRun().then((tok) => { runTokenRef.current = tok; });
    startWaveForRun(run, true);
  }, [config, navigateTo, startWaveForRun]);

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
      if (screen !== 'game' || tutorialActive) return;
      if (!recordHumanInput(isTrusted, 'oc')) return;
      const run = runRef.current;
      const wave = waveRef.current;
      if (!run || !wave) return;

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
    [screen, spawnFx, syncHudSnapshot, tutorialActive],
  );

  const handleToggleMute = useCallback(() => {
    if (!audioRef.current) return;
    const nextMuted = audioRef.current.toggleMute();
    setMuted(nextMuted);
  }, []);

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

  const handleConfirmShop = useCallback(() => {
    if (shopLocked || !shop || !runRef.current) return;
    const nextRun = confirmShopPurchase(runRef.current, shop, config);
    if (!nextRun) return;
    setShop(null);
    startWaveForRun(nextRun, false);
  }, [config, shop, shopLocked, startWaveForRun]);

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
            overclockedStations={hud.overclockedStations}
            muted={muted}
            liveStatus={liveStatus}
            floatingFx={floatingFx}
            tutorialActive={tutorialActive}
            onLocaleChange={handleLocaleChange}
            onToggleStation={handleToggleStation}
            onToggleMute={handleToggleMute}
            onOpenLeaderboard={() => handleOpenLeaderboard('game')}
            onOpenTutorial={handleOpenTutorialInGame}
          />
          <TutorialOverlay
            strings={strings}
            active={tutorialActive}
            stepIndex={tutorialStep}
            onNext={handleTutorialNext}
          />
        </>
      )}

      {screen === 'shop' && activeRun && shop && (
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
          onAdjustSeconds={handleAdjustShopSeconds}
          onConfirm={handleConfirmShop}
          onSkip={handleSkipShop}
          onShopInput={(isTrusted) => recordHumanInput(isTrusted, 'shop')}
        />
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
          onUpdateProfile={handleUpdateLastScoreProfile}
          onPlayAgain={handlePlay}
          onLeaderboard={() => handleOpenLeaderboard('gameover')}
          onHome={() => navigateTo('start')}
        />
      )}
    </main>
  );
}
