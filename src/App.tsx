import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_CONFIG, type ScoreRecord } from './config/gameConfig';
import { createDemandModel } from './core/demandModel';
import {
  adjustShopSeconds,
  applyOutputUpgrade,
  confirmShopPurchase,
  computeCompositeScore,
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
  BreakdownState,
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
import { getStrings } from './ports/locale';
import { createSessionRng, createSessionSeed } from './ports/rng';
import { QUICK_WAVES, quickShop } from './core/quick';
import { saveQuick, type Target } from './ports/challenges';
import { QuickResult, shortfall } from './ui/Friends';
import { ArtDefs, RobiDialog } from './ui/RobiArt';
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
  normalizeDigits,
  mergeAndRankScores,
  savePlayerProfile,
  startServerRun,
  validatePlayerProfile,
  type InputTelemetry,
  type PlayerProfile,
} from './ports/scoreStore';
import { AdminScreen } from './ui/AdminScreen';
import { GameOverScreen } from './ui/GameOverScreen';
import { GameScreen, type FloatingFeedback, type GameScreenHandle } from './ui/GameScreen';
import { LeaderboardScreen } from './ui/LeaderboardScreen';
import { ShopScreen } from './ui/ShopScreen';
import { StartScreen } from './ui/StartScreen';
const strings = getStrings('fa');
const fa = (value: number) => value.toLocaleString('fa-IR');

interface GameHudSnapshot {
  waveNumber: number;
  money: number;
  delivered: number;
  quota: number;
  initialTimeSec: number;
  levels: [number, number, number, number];
  outputBonus: [number, number, number, number];
  overclockedStations: Set<StationIndex>;
  breakdowns: BreakdownState[];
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

  const [challenge, setChallenge] = useState<{ seed: number; target?: Target } | null>(null);
  const [quickResult, setQuickResult] = useState<ReturnType<typeof saveQuick> | null>(null);
  const [waiting, setWaiting] = useState(true);
  const [paused, setPaused] = useState(false);

  // Player registration profile ({ name, phone }) persisted in localStorage
  const [playerProfile, setPlayerProfile] = useState<PlayerProfile>(() => loadSavedPlayerProfile());
  const playerProfileRef = useRef<PlayerProfile>(playerProfile);
  playerProfileRef.current = playerProfile;

  const [showRegistration, setShowRegistration] = useState(false);
  const [botResetWarning, setBotResetWarning] = useState(false);
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(
    () => typeof window !== 'undefined' && window.location.hash === '#admin',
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

  const recordHumanInput = useCallback(
    (isTrusted: boolean, kind: 'oc' | 'shop'): boolean => {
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

      // Never interrupt or reset a human player's run mid-game;
      // 120ms debounce + server-side validation handle rate limits cleanly.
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
    },
    [triggerBotReset],
  );

  // React presentation state
  const [screen, setScreen] = useState<ScreenId>('start');
  const [origin, setOrigin] = useState<ScreenId>('start');
  const [hud, setHud] = useState<GameHudSnapshot>({
    waveNumber: 1,
    money: config.startMoney,
    delivered: 0,
    quota: 6,
    initialTimeSec: config.baseWaveTime,
    levels: [1, 1, 1, 1],
    outputBonus: [0, 0, 0, 0],
    overclockedStations: new Set<StationIndex>(),
    breakdowns: [],
  });
  const [onboardingStep, setOnboardingStep] = useState<number>(0);
  const [alertModal, setAlertModal] = useState<{ kind: 'breakdown' | 'overclock'; title: string; body: string } | null>(null);
  const [waveEndModal, setWaveEndModal] = useState<{
    passed: boolean;
    wave: number;
    delivered: number;
    quota: number;
    earned: number;
    bottleneck?: string;
    onProceed: () => void;
  } | null>(null);
  const [outputChoiceOpen, setOutputChoiceOpen] = useState(false);
  const [shop, setShop] = useState<ShopState | null>(null);
  const [shopLocked, setShopLocked] = useState(false);
  const [shopWaveDelivered, setShopWaveDelivered] = useState({ delivered: 0, quota: 0 });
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

  const spawnFx = useCallback((stationIndex: StationIndex, text: string, variant: 'pay' | 'reject') => {
    const id = fxIdRef.current++;
    setFloatingFx((prev) => [...prev, { id, stationIndex, text, variant }]);
    const timer = setTimeout(() => {
      fxTimersRef.current.delete(timer);
      setFloatingFx((prev) => prev.filter((item) => item.id !== id));
    }, 900);
    fxTimersRef.current.add(timer);
  }, []);

  const syncHudSnapshot = useCallback((run: RunState, wave: WaveState) => {
    setHud({
      waveNumber: run.wave,
      money: run.money,
      delivered: wave.delivered,
      quota: wave.quota,
      initialTimeSec: Math.max(0, Math.ceil(wave.timeLeft - 1e-9)),
      levels: [run.levels[0], run.levels[1], run.levels[2], run.levels[3]],
      outputBonus: [...run.outputBonus],
      overclockedStations: new Set(run.overclocks),
      breakdowns: wave.breakdowns.map((b) => ({ ...b })),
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
      audioRef.current?.stopAlarm();
      clearAllFx();
      run.lastProduced = wave.delivered;
      const waveEarned =
        config.reward * Math.min(wave.delivered, wave.quota) +
        config.extraReward * Math.max(0, wave.delivered - wave.quota);

      const passed = didWavePass(wave);
      if (challenge && (!passed || run.wave >= QUICK_WAVES)) {
        setQuickResult(
          saveQuick({
            mode: 'quick',
            seed: challenge.seed,
            waves: passed ? run.wave : run.wave - 1,
            orders: run.totalOrders,
            money: run.money,
            date: Date.now(),
          }),
        );
        if (passed) audioRef.current?.playQuotaMet();
        else audioRef.current?.playRunFailed();
        navigateTo('gameover');
        return;
      }

      if (!passed) {
        let bottleneckIdx = 0;
        let slowestEff = -1;
        for (let i = 0; i < 4; i++) {
          const c = cycleTime(i, run.levels[i], config) / (run.overclocks.has(i as StationIndex) ? config.ocMultiplier : 1);
          if (c > slowestEff) {
            slowestEff = c;
            bottleneckIdx = i;
          }
        }
        const bottleneckLine = `${strings.stations[bottleneckIdx]} (سطح ${fa(run.levels[bottleneckIdx])} · ${slowestEff.toFixed(1)}s)`;

        const finalizeGameOver = () => {
          setWaveEndModal(null);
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
            name: validated.sanitized.name || strings.leaderboard.playerDefaultName,
            ...(validated.phoneValid ? { phone: validated.sanitized.phone } : {}),
            ...(validated.sanitized.university ? { university: validated.sanitized.university } : {}),
            ...(validated.sanitized.major ? { major: validated.sanitized.major } : {}),
            referralCode: myRefCode,
            ...(refInfo.referredBy ? { referredBy: refInfo.referredBy } : {}),
            invested: run.totalInvested,
            score: computeCompositeScore(
              Math.max(0, run.wave - 1),
              run.totalOrders,
              run.money,
              run.totalInvested,
              0,
            ),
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

          const lossReason = shortfall(wave.quota - wave.delivered);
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
            webdriver:
              typeof navigator !== 'undefined' &&
              Boolean((navigator as Navigator & { webdriver?: boolean }).webdriver),
          };
          void scoreStore
            .submitScore(record, editSecret, undefined, runTokenRef.current, telemetry)
            .then((res) => {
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
        };

        audioRef.current?.playRunFailed();
        setWaveEndModal({
          passed: false,
          wave: run.wave,
          delivered: wave.delivered,
          quota: wave.quota,
          earned: waveEarned,
          bottleneck: bottleneckLine,
          onProceed: finalizeGameOver,
        });
        return;
      }

      const proceedToShop = () => {
        setWaveEndModal(null);
        const nextShop = challenge
          ? quickShop(run, challenge.seed, config)
          : prepareRunShopOffers(run, rngRef.current, config);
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
      };

      audioRef.current?.playCoinClink();
      setWaveEndModal({
        passed: true,
        wave: run.wave,
        delivered: wave.delivered,
        quota: wave.quota,
        earned: waveEarned,
        onProceed: proceedToShop,
      });
    },
    [challenge, clearAllFx, computeRankForScore, config, navigateTo, scoreStore, scores],
  );

  // No time pressure before the first tap. Pause if the player backgrounds the page.
  useEffect(() => {
    const background = () => {
      if (document.hidden && screen === 'game' && !waiting) setPaused(true);
    };
    document.addEventListener('visibilitychange', background);
    return () => document.removeEventListener('visibilitychange', background);
  }, [screen, waiting]);
  useEffect(() => {
    const clock = clockRef.current;
    if (!clock) return;

    if (screen !== 'game' || paused || waiting || isAdminRoute || alertModal !== null || waveEndModal !== null) {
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
          spawnFx(3, `+${fa(d.pay)}`, 'pay');
          audioRef.current?.playDelivery();
        }
        syncHudSnapshot(activeRun, activeWave);
      }

      if (result.quotaJustMet) {
        audioRef.current?.playQuotaMet();
        setLiveStatus(strings.game.statusQuotaMet(fa(config.extraReward)));
      }

      if (result.activatedBreakdowns.length > 0) {
        const names = result.activatedBreakdowns.map((idx) => strings.stations[idx]).join(' و ');
        const seen = typeof localStorage !== 'undefined' && localStorage.getItem('tpf-breakdown-seen-v1') === '1';
        if (!seen && typeof localStorage !== 'undefined') {
          try {
            localStorage.setItem('tpf-breakdown-seen-v1', '1');
          } catch {
            // ignore
          }
        }
        audioRef.current?.startAlarm();
        syncHudSnapshot(activeRun, activeWave);
        setAlertModal({
          kind: 'breakdown',
          title: `خرابی در ${names}!`,
          body: seen
            ? `ایستگاه ${names} متوقف شده. چند بار روش بزن تا تعمیر بشه.`
            : `ایستگاه ${names} از کار افتاده و تولیدش متوقف شده! ۷ بار روش ضربه بزن (هر ضربه ~۱۵٪) تا تعمیر بشه و دوباره به خط برگرده.`,
        });
        return;
      }

      gameScreenRef.current?.syncFrame(activeRun, activeWave);

      if (result.waveEnded) {
        handleWaveEnd(activeRun, activeWave);
      }
    });

    return () => {
      clock.stop();
    };
  }, [config, handleWaveEnd, screen, spawnFx, syncHudSnapshot, paused, waiting, isAdminRoute, alertModal, waveEndModal]);

  useEffect(() => {
    if (screen === 'game' && runRef.current && waveRef.current) {
      gameScreenRef.current?.syncFrame(runRef.current, waveRef.current);
    }
  }, [screen, isAdminRoute]);

  const startWaveForRun = useCallback(
    (run: RunState) => {
      audioRef.current?.stopAlarm();
      const waveQuota = challenge
        ? demandModel.getQuota(run.wave)
        : getAdaptiveDemandInfo(
            run.wave,
            run.levels,
            run.bonusTime,
            run.outputBonus,
            run.lastProduced,
            run.seed,
            config,
          ).quota;
      const wave = createWaveState(run, waveQuota, config, rngRef.current, !challenge);
      runRef.current = run;
      waveRef.current = wave;
      accumulatorRef.current = 0;
      clearAllFx();
      setLiveStatus('');
      setOnboardingStep(run.wave === 1 ? 1 : 0);
      syncHudSnapshot(run, wave);
      navigateTo('game');
      setWaiting(true);
      setPaused(false);

      if (run.wave > 1 && overclockSlots(run.wave) > overclockSlots(run.wave - 1)) {
        const slots = overclockSlots(run.wave);
        audioRef.current?.playQuotaMet();
        setAlertModal({
          kind: 'overclock',
          title: `ظرفیت اورکلاک به ${fa(slots)} رسید!`,
          body: `از دور ${fa(run.wave)} می‌تونی هم‌زمان روی ${fa(slots)} ایستگاه اورکلاک بذاری.`,
        });
      }
    },
    [challenge, clearAllFx, config, demandModel, navigateTo, syncHudSnapshot],
  );

  const handlePlay = useCallback(() => {
    setBotResetWarning(false);
    resetInputTelemetry();
    const check = validatePlayerProfile(
      playerProfileRef.current.name,
      playerProfileRef.current.phone,
      playerProfileRef.current.university ?? '',
      playerProfileRef.current.major ?? '',
    );
    if (!check.valid) {
      setShowRegistration(true);
      navigateTo('start');
      return;
    }
    setShowRegistration(false);
    const saved = savePlayerProfile(check.sanitized);
    setPlayerProfile(saved);
    setOrigin('start');
    setChallenge(null);
    setQuickResult(null);
    rngRef.current = createSessionRng();
    const myRefCode = getOrCreateReferralCode(saved.phone);
    const { startBonus } = getActiveReferralStartBonus(myRefCode);
    const run = createRunState(config, startBonus);
    runTokenRef.current = null;
    void startServerRun().then((tok) => {
      if (runRef.current === run) runTokenRef.current = tok;
    });
    startWaveForRun(run);
  }, [config, navigateTo, resetInputTelemetry, startWaveForRun]);

  const startQuick = useCallback(
    (target?: Target, seed = target?.seed ?? createSessionSeed()) => {
      setBotResetWarning(false);
      setShowRegistration(false);
      setChallenge({ seed, target });
      setQuickResult(null);
      runTokenRef.current = null;
      startWaveForRun(createRunState(config));
    },
    [config, startWaveForRun],
  );

  const handleUpdateLastScoreProfile = useCallback(
    (profile: PlayerProfile) => {
      const saved = savePlayerProfile({ ...playerProfileRef.current, ...profile });
      setPlayerProfile(saved);
      const last = lastRunRef.current;
      if (!last) return;

      // Optimistic local state update
      setScores((prev) =>
        prev.map((s) => (s.id === last.id ? { ...s, name: saved.name, phone: saved.phone } : s)),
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

  const handleToggleStation = useCallback(
    (index: StationIndex, isTrusted: boolean) => {
      if (screen !== 'game' || paused || alertModal || waveEndModal) return;
      if (!challenge && !recordHumanInput(isTrusted, 'oc')) return;
      const run = runRef.current;
      const wave = waveRef.current;
      if (!run || !wave) return;

      const s = strings;
      const stationName = s.stations[index];

      // Tap-to-repair if this station has an active breakdown
      const activeBd = wave.breakdowns.find((b) => b.active && b.stationIndex === index);
      if (activeBd) {
        const rep = tapRepairBreakdown(wave, index);
        browserHaptics.tap();
        if (rep.repaired) {
          if (!wave.breakdowns.some((b) => b.active)) {
            audioRef.current?.stopAlarm();
          }
          audioRef.current?.playDelivery();
          spawnFx(index, 'تعمیر شد!', 'pay');
          setLiveStatus(`${stationName} تعمیر شد و به خط برگشت!`);
        } else {
          audioRef.current?.playRepairTap(rep.repairPct);
          setLiveStatus(`${stationName} خراب است — ${fa(rep.repairPct)}٪ تعمیر شده.`);
        }
        syncHudSnapshot(run, wave);
        return;
      }

      setWaiting(false);
      setOnboardingStep((prev) => (prev === 1 ? 2 : prev));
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
    [alertModal, challenge, paused, recordHumanInput, screen, spawnFx, syncHudSnapshot, waveEndModal],
  );

  const handleToggleMute = useCallback(() => {
    if (!audioRef.current) return;
    const nextMuted = audioRef.current.toggleMute();
    setMuted(nextMuted);
    if (nextMuted) {
      audioRef.current.stopAlarm();
    } else if (waveRef.current?.breakdowns.some((b) => b.active)) {
      audioRef.current.startAlarm();
    }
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

  const handleToggleShopLock = useCallback(
    (slotIdx: number) => {
      if (shopLocked || !runRef.current || !shop) return;
      const run = runRef.current;
      if (slotIdx < 0 || slotIdx > 2) return;
      run.offerLocks[slotIdx] = !run.offerLocks[slotIdx];
      setShop({ ...shop });
    },
    [shop, shopLocked],
  );

  const handleConfirmShop = useCallback(() => {
    if (shopLocked || !shop || !runRef.current) return;
    const nextRun = confirmShopPurchase(runRef.current, shop, config);
    if (!nextRun) return;
    runRef.current = nextRun;
    setShop(null);
    if (nextRun.outputTokens >= 3) {
      setOutputChoiceOpen(true);
      return;
    }
    startWaveForRun(nextRun);
  }, [config, shop, shopLocked, startWaveForRun]);

  const handleChooseOutputStation = useCallback(
    (stationIndex: StationIndex) => {
      if (!runRef.current) return;
      const updated = applyOutputUpgrade(runRef.current, stationIndex);
      runRef.current = updated;
      audioRef.current?.playQuotaMet();
      if (updated.outputTokens < 3) {
        setOutputChoiceOpen(false);
        startWaveForRun(updated);
      }
    },
    [startWaveForRun],
  );

  const handleSkipShop = useCallback(() => {
    if (shopLocked || !runRef.current) return;
    const nextRun = skipShop(runRef.current);
    setShop(null);
    startWaveForRun(nextRun);
  }, [shopLocked, startWaveForRun]);

  useEffect(() => {
    if (screen !== 'game' || paused || isAdminRoute) return;
    const hotkey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setPaused(true);
        return;
      }
      const digit = normalizeDigits(event.key);
      if (/^[1-4]$/.test(digit)) {
        event.preventDefault();
        handleToggleStation((Number(digit) - 1) as StationIndex, event.isTrusted);
      }
    };
    document.addEventListener('keydown', hotkey);
    return () => document.removeEventListener('keydown', hotkey);
  }, [handleToggleStation, isAdminRoute, paused, screen]);

  const activeRun = runRef.current;

  if (isAdminRoute) {
    return (
      <main className="tpf-app-shell" dir="ltr" lang="en">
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
    <main id="app" dir="rtl" lang="fa">
      <ArtDefs />
      {screen === 'start' && (
        <StartScreen
          muted={muted}
          onToggleMute={handleToggleMute}
          onQuick={startQuick}
          showRegistration={showRegistration}
          onDismissRegistration={() => setShowRegistration(false)}
          playerName={playerProfile.name}
          playerPhone={playerProfile.phone}
          playerUniversity={playerProfile.university ?? ''}
          playerMajor={playerProfile.major ?? ''}
          onPlayerNameChange={handlePlayerNameChange}
          onPlayerPhoneChange={handlePlayerPhoneChange}
          onPlayerUniversityChange={handlePlayerUniversityChange}
          onPlayerMajorChange={handlePlayerMajorChange}
          onPlay={handlePlay}
          onLeaderboard={() => handleOpenLeaderboard('start')}
          botResetWarning={botResetWarning}
        />
      )}

      {screen === 'game' && (
        <>
          <GameScreen
            ref={gameScreenRef}
            config={config}
            mode={challenge ? 'quick' : 'survival'}
            waiting={waiting}
            onboardingStep={onboardingStep}
            targetOrders={challenge?.target?.orders}
            totalOrders={activeRun?.totalOrders ?? 0}
            paused={paused}
            onPause={() => setPaused(true)}
            waveNumber={hud.waveNumber}
            money={hud.money}
            delivered={hud.delivered}
            quota={hud.quota}
            initialTimeSec={hud.initialTimeSec}
            levels={hud.levels}
            outputBonus={hud.outputBonus}
            overclockedStations={hud.overclockedStations}
            breakdowns={hud.breakdowns}
            muted={muted}
            liveStatus={liveStatus}
            floatingFx={floatingFx}
            onToggleStation={handleToggleStation}
            onToggleMute={handleToggleMute}
            onPlayTickToc={(sec) => audioRef.current?.playTickToc(sec)}
          />
          {paused && (
            <RobiDialog title="توقف بازی" onClose={() => setPaused(false)}>
              <p>
                {hud.delivered >= hud.quota
                  ? 'حدنصاب پر شده؛ هر قوطی اضافه ۹ سکه پاداش داره!'
                  : `هنوز ${fa(hud.quota - hud.delivered)} قوطی تا حدنصاب باقی مانده.`}
              </p>
              <button className="plate hot" data-do="resume" onClick={() => setPaused(false)}>
                ادامهٔ بازی
              </button>
              <button className="plain" type="button" onClick={handleToggleMute}>
                {muted ? 'وصل صدا' : 'قطع صدا'}
              </button>
              <button
                className="plain"
                type="button"
                onClick={() => {
                  setPaused(false);
                  audioRef.current?.stopAlarm();
                  if (challenge) startQuick(challenge.target, challenge.seed);
                  else handlePlay();
                }}
              >
                شروع مجدد از دور ۱
              </button>
              <button
                className="plain"
                data-do="leave"
                onClick={() => {
                  audioRef.current?.stopAlarm();
                  runRef.current = null;
                  waveRef.current = null;
                  clearAllFx();
                  navigateTo('start');
                }}
              >
                بازگشت به صفحهٔ اول
              </button>
            </RobiDialog>
          )}
          {alertModal && (
            <div className="hybrid-overlay" role="dialog" aria-modal="true">
              <div className="hybrid-modal" dir="rtl" lang="fa">
                <h3>{alertModal.kind === 'overclock' ? '⚡ ' : '⚠️ '}{alertModal.title}</h3>
                <p>{alertModal.body}</p>
                <button
                  type="button"
                  className="plate hot"
                  autoFocus
                  onClick={() => setAlertModal(null)}
                >
                  متوجه شدم
                </button>
              </div>
            </div>
          )}
          {waveEndModal && (
            <div className="hybrid-overlay" role="dialog" aria-modal="true">
              <div className="hybrid-modal" dir="rtl" lang="fa">
                <h3>
                  {waveEndModal.passed
                    ? `دور ${fa(waveEndModal.wave)} با موفقیت تمام شد!`
                    : `دور ${fa(waveEndModal.wave)} به حدنصاب نرسید`}
                </h3>
                <div className="stat-row">
                  <span>ارسال‌شده: {fa(waveEndModal.delivered)} / {fa(waveEndModal.quota)}</span>
                  <span>درآمد دور: {fa(waveEndModal.earned)} سکه</span>
                </div>
                {!waveEndModal.passed && waveEndModal.bottleneck && (
                  <p>گلوگاه خط: <b>{waveEndModal.bottleneck}</b></p>
                )}
                <button
                  type="button"
                  className="plate hot"
                  autoFocus
                  onClick={waveEndModal.onProceed}
                >
                  {waveEndModal.passed ? 'ادامه به فروشگاه' : 'مشاهده نتیجه'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {outputChoiceOpen && activeRun && (
        <div className="hybrid-overlay" role="dialog" aria-modal="true">
          <div className="hybrid-modal" dir="rtl" lang="fa">
            <h3>⚡ ارتقای ظرفیت دسته‌ای</h3>
            <p>۳ ژتون خروجی جمع کردی! انتخاب کن کدام ایستگاه در هر سیکل ۱ قوطی بیشتر تولید کند:</p>
            <div className="output-choice-grid">
              {([0, 1, 2, 3] as StationIndex[]).map((idx) => (
                <button
                  key={idx}
                  type="button"
                  className="output-choice-btn"
                  onClick={() => handleChooseOutputStation(idx)}
                >
                  {strings.stations[idx]}
                  <small>فعلی: ×{fa(batchOf(activeRun, idx, config))} در سیکل</small>
                </button>
              ))}
            </div>
          </div>
        </div>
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
          onToggleLock={handleToggleShopLock}
          onAdjustSeconds={handleAdjustShopSeconds}
          onConfirm={handleConfirmShop}
          onSkip={handleSkipShop}
          onShopInput={(isTrusted) => !!challenge || recordHumanInput(isTrusted, 'shop')}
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

      {screen === 'gameover' && challenge && quickResult && (
        <QuickResult
          result={quickResult}
          target={challenge.target}
          shortBy={hud.quota - (waveRef.current?.delivered ?? hud.delivered)}
          onReplay={() => startQuick(challenge.target, challenge.seed)}
          onNew={() => startQuick()}
          onHome={() => navigateTo('start')}
        />
      )}
      {screen === 'gameover' && !challenge && (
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
