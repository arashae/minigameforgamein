// server.ts
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import express from "express";

// src/config/gameConfig.ts
var DEFAULT_CONFIG = {
  bufferCap: 5,
  maxLevel: 8,
  speedFactor: 0.78,
  reward: 6,
  extraReward: 9,
  ocMultiplier: 2,
  startMoney: 20,
  baseCost: 30,
  costGrowth: 1.6,
  timeCost: 15,
  timeStep: 1.22,
  timeMax: 999,
  baseWaveTime: 20,
  fixedStep: 1 / 60,
  maxFrameDelta: 0.1,
  shopLockMs: 1500,
  maxOffersPerShop: 3,
  maxSavedScores: 50,
  scoreStorageKey: "tomato-paste-factory-scores-v2",
  stations: [
    {
      index: 0,
      name: "Source",
      baseCycle: 2,
      color: "#A66275",
      art: "source",
      role: "Grows tomatoes and feeds the line."
    },
    {
      index: 1,
      name: "Processing",
      baseCycle: 2.2,
      color: "#72001D",
      art: "mixer",
      role: "Cooks tomatoes into paste."
    },
    {
      index: 2,
      name: "Packaging",
      baseCycle: 2,
      color: "#292929",
      art: "packaging",
      role: "Fills and seals the cans."
    },
    {
      index: 3,
      name: "Delivery",
      baseCycle: 2.4,
      color: "#872E47",
      art: "delivery",
      role: "Ships cans and fills customer orders."
    }
  ],
  rarities: [
    { id: "common", name: "Common", weight: 60, levels: 1, priceMultiplier: 1, color: "#475569" },
    { id: "rare", name: "Rare", weight: 30, levels: 2, priceMultiplier: 2.5, color: "#2F63AF" },
    { id: "epic", name: "Epic", weight: 10, levels: 3, priceMultiplier: 5, color: "#B45309" }
  ],
  demand: {
    skillMean: 0.8,
    skillSd: 0.075,
    waveMean: 20,
    waveSd: 5
  },
  rivals: []
};

// src/core/economy.ts
var WAVE_SCORE_POINTS = 1e3;
var REFERRER_BONUS_POINTS = 2 * WAVE_SCORE_POINTS;
var REFERRED_BONUS_POINTS = WAVE_SCORE_POINTS;
function roundHalfUp(x) {
  return Math.round(x);
}
function roundTo5(x) {
  return Math.round(x / 5) * 5;
}
function cycleTime(stationIndex, level, config = DEFAULT_CONFIG) {
  const base = config.stations[stationIndex].baseCycle;
  return base * Math.pow(config.speedFactor, level - 1);
}
function overclockSlots(wave) {
  return Math.min(4, 1 + Math.floor(wave / 10));
}
function extraSecondPrice(ownedBonusTime, offset = 0, config = DEFAULT_CONFIG) {
  return roundHalfUp(config.timeCost * Math.pow(config.timeStep, ownedBonusTime + offset));
}
function computeCompositeScore(waves, orders, money, invested = 0, referralBonus = 0, startMoney = DEFAULT_CONFIG.startMoney) {
  const base = Math.max(
    0,
    Math.round(WAVE_SCORE_POINTS * waves + 10 * orders + 0.5 * (money + invested - startMoney))
  );
  return base + Math.max(0, Math.trunc(referralBonus));
}
function getEntryScore(entry) {
  if (typeof entry.score === "number" && Number.isFinite(entry.score)) {
    return entry.score;
  }
  return computeCompositeScore(
    entry.waves,
    entry.orders,
    entry.money,
    entry.invested ?? 0,
    entry.referralBonus ?? 0
  );
}

// src/core/demandModel.ts
function modelRate(levels, wave, config = DEFAULT_CONFIG) {
  const c = [
    cycleTime(0, levels[0], config),
    cycleTime(1, levels[1], config),
    cycleTime(2, levels[2], config),
    cycleTime(3, levels[3], config)
  ];
  const k = overclockSlots(wave);
  let lo = 0;
  let hi = config.ocMultiplier / Math.max(c[0], c[1], c[2], c[3]);
  for (let iter = 0; iter < 48; iter++) {
    const mid = (lo + hi) / 2;
    let budget = 0;
    for (let i = 0; i < 4; i++) {
      const req = mid * c[i] - 1;
      if (req > 0) budget += req;
    }
    if (budget <= k) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return lo;
}
function modelCansContinuous(levels, bonusTime, wave, config = DEFAULT_CONFIG) {
  return modelRate(levels, wave, config) * (config.baseWaveTime + bonusTime);
}
function simulateModelWave(levels, bonusTime, wave, config = DEFAULT_CONFIG) {
  const cyc = [
    cycleTime(0, levels[0], config),
    cycleTime(1, levels[1], config),
    cycleTime(2, levels[2], config),
    cycleTime(3, levels[3], config)
  ];
  const k = overclockSlots(wave);
  const buffers = [0, 0, 0];
  const busy = [false, false, false, false];
  const prog = [0, 0, 0, 0];
  const step = config.fixedStep;
  const ocMult = config.ocMultiplier;
  const cap = config.bufferCap;
  let left = config.baseWaveTime + bonusTime;
  let delivered = 0;
  while (left > 1e-9) {
    for (let i = 3; i >= 0; i--) {
      const isLast = i === 3;
      if (!busy[i] && (i === 0 || buffers[i - 1] > 0) && (isLast || buffers[i] < cap)) {
        if (i > 0) buffers[i - 1] -= 1;
        busy[i] = true;
        prog[i] = 0;
      }
    }
    const busyIndices = [];
    for (let i = 0; i < 4; i++) {
      if (busy[i]) busyIndices.push(i);
    }
    busyIndices.sort((a, b) => cyc[b] - prog[b] - (cyc[a] - prog[a]));
    const ocMask = [false, false, false, false];
    const limit = Math.min(k, busyIndices.length);
    for (let j = 0; j < limit; j++) {
      ocMask[busyIndices[j]] = true;
    }
    for (let i = 3; i >= 0; i--) {
      if (!busy[i]) continue;
      prog[i] += step * (ocMask[i] ? ocMult : 1);
      if (prog[i] + 1e-9 >= cyc[i]) {
        busy[i] = false;
        if (i < 3) {
          buffers[i] += 1;
        } else {
          delivered += 1;
        }
      }
    }
    left = Math.max(0, left - step);
  }
  return delivered;
}
function expectedModelLevelPrice(level, config = DEFAULT_CONFIG) {
  const totalWeight = config.rarities.reduce((sum, r) => sum + r.weight, 0);
  const expected = config.rarities.reduce((sum, r) => {
    return sum + r.weight / totalWeight * config.baseCost * Math.pow(config.costGrowth, level - 1) * (r.priceMultiplier / r.levels);
  }, 0);
  return roundTo5(expected);
}
function demandFraction(wave, config = DEFAULT_CONFIG) {
  const { skillMean, skillSd, waveMean, waveSd } = config.demand;
  return Math.min(1, skillMean + skillSd * (wave - waveMean) / waveSd);
}
function demandFor(wave, maxCans, config = DEFAULT_CONFIG) {
  const f = demandFraction(wave, config);
  return Math.max(1, Math.min(maxCans, Math.round(f * maxCans)));
}
var DemandModel = class {
  constructor(config = DEFAULT_CONFIG) {
    this.computedUpToWave = 0;
    this.maxCansCache = [0];
    this.quotaCache = [0];
    this.modelLevels = [1, 1, 1, 1];
    this.modelBonusTime = 0;
    this.config = config;
    this.modelMoney = config.startMoney;
  }
  runModelShop(nextWave) {
    const cfg = this.config;
    let levelPurchases = 0;
    while (true) {
      const currentCans = modelCansContinuous(
        this.modelLevels,
        this.modelBonusTime,
        nextWave,
        cfg
      );
      let bestKind = null;
      let bestStation = 0;
      let bestPrice = 0;
      let bestRatio = 0;
      if (levelPurchases < cfg.maxOffersPerShop) {
        for (let i = 0; i < 4; i++) {
          if (this.modelLevels[i] >= cfg.maxLevel) continue;
          const price = expectedModelLevelPrice(this.modelLevels[i], cfg);
          if (price > this.modelMoney) continue;
          const trial = [
            this.modelLevels[0],
            this.modelLevels[1],
            this.modelLevels[2],
            this.modelLevels[3]
          ];
          trial[i] += 1;
          const gain = modelCansContinuous(trial, this.modelBonusTime, nextWave, cfg) - currentCans;
          const ratio = gain / price;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestKind = "level";
            bestStation = i;
            bestPrice = price;
          }
        }
      }
      if (this.modelBonusTime < cfg.timeMax) {
        const price = extraSecondPrice(this.modelBonusTime, 0, cfg);
        if (price <= this.modelMoney) {
          const gain = modelCansContinuous(this.modelLevels, this.modelBonusTime + 1, nextWave, cfg) - currentCans;
          const ratio = gain / price;
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestKind = "time";
            bestStation = 0;
            bestPrice = price;
          }
        }
      }
      if (!bestKind) return;
      this.modelMoney -= bestPrice;
      if (bestKind === "level") {
        this.modelLevels[bestStation] += 1;
        levelPurchases += 1;
      } else {
        this.modelBonusTime += 1;
      }
    }
  }
  extendUpTo(targetWave) {
    const cfg = this.config;
    while (this.computedUpToWave < targetWave) {
      const w = this.computedUpToWave + 1;
      const pmax = simulateModelWave(this.modelLevels, this.modelBonusTime, w, cfg);
      const q = demandFor(w, pmax, cfg);
      this.maxCansCache[w] = pmax;
      this.quotaCache[w] = q;
      this.computedUpToWave = w;
      const earned = cfg.reward * Math.min(pmax, q) + cfg.extraReward * Math.max(0, pmax - q);
      this.modelMoney += earned;
      this.runModelShop(w + 1);
    }
  }
  getMaxCans(wave) {
    this.extendUpTo(wave);
    return this.maxCansCache[wave];
  }
  getQuota(wave) {
    this.extendUpTo(wave);
    return this.quotaCache[wave];
  }
  getSnapshot() {
    return {
      computedUpToWave: this.computedUpToWave,
      maxCans: [...this.maxCansCache],
      quota: [...this.quotaCache],
      modelLevels: [
        this.modelLevels[0],
        this.modelLevels[1],
        this.modelLevels[2],
        this.modelLevels[3]
      ],
      modelBonusTime: this.modelBonusTime,
      modelMoney: this.modelMoney
    };
  }
};
function createDemandModel(config = DEFAULT_CONFIG) {
  return new DemandModel(config);
}

// server.ts
var PORT = Number(process.env.PORT) || 3e3;
var ADMIN_KEY = process.env.ADMIN_KEY || (process.env.NODE_ENV === "production" ? "" : "dev-local-admin-key");
if (!ADMIN_KEY || ADMIN_KEY.length < 16) {
  console.error("[security] ADMIN_KEY env var missing or too short (min 16 chars)");
  process.exit(1);
}
var RUN_HMAC_SECRET = process.env.RUN_HMAC_SECRET || crypto.randomBytes(32).toString("hex");
var demandModel = createDemandModel(DEFAULT_CONFIG);
var MAX_WAVES = 300;
var MAX_ORDERS = 5e5;
var MAX_MONEY = 5e6;
var MAX_PENDING_RUNS = 500;
var USED_RUNS_TTL_MS = 24 * 60 * 60 * 1e3;
var usedRunIds = /* @__PURE__ */ new Map();
var adminAuthBuckets = /* @__PURE__ */ new Map();
var IS_PROD = process.env.NODE_ENV === "production";
var DATA_DIR = path.resolve(process.cwd(), "data");
var SCORES_FILE = path.resolve(DATA_DIR, "scores.json");
var REFERRAL_IDENTITIES_FILE = path.resolve(DATA_DIR, "referral-identities.json");
var PREREG_FILE = path.resolve(DATA_DIR, "preregisters.json");
var USED_RUNS_FILE = path.resolve(DATA_DIR, "used-runs.json");
var UTM_FILE = path.resolve(DATA_DIR, "utm-sources.json");
var BOARD_META_FILE = path.resolve(DATA_DIR, "board-meta.json");
var PENDING_RUNS_FILE = path.resolve(DATA_DIR, "pending-runs.json");
var pendingRuns = [];
var pendingFlushQueue = Promise.resolve();
function schedulePendingFlush() {
  pendingFlushQueue = pendingFlushQueue.then(async () => {
    if (!PENDING_RUNS_FILE.startsWith(DATA_DIR + path.sep)) throw new Error("Invalid pending file path");
    await fs.mkdir(DATA_DIR, { recursive: true, mode: 448 });
    const tmp = `${PENDING_RUNS_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(pendingRuns, null, 2), { encoding: "utf8", mode: 384 });
    await fs.rename(tmp, PENDING_RUNS_FILE);
  }).catch((err) => console.error("[pending] flush failed:", err instanceof Error ? err.message : err));
  return pendingFlushQueue;
}
async function loadPendingRunsFromDisk() {
  try {
    const raw = await fs.readFile(PENDING_RUNS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) pendingRuns = parsed.slice(0, MAX_PENDING_RUNS);
  } catch {
  }
}
function recordPendingRun(entry) {
  const existingIdx = pendingRuns.findIndex((p) => p.id === entry.id);
  if (existingIdx !== -1) {
    pendingRuns[existingIdx] = entry;
  } else {
    pendingRuns.unshift(entry);
    if (pendingRuns.length > MAX_PENDING_RUNS) pendingRuns.length = MAX_PENDING_RUNS;
  }
  void schedulePendingFlush();
}
var boardResetAt = 0;
async function loadBoardMetaFromDisk() {
  try {
    const raw = await fs.readFile(BOARD_META_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (typeof parsed.boardResetAt === "number" && Number.isFinite(parsed.boardResetAt)) {
      boardResetAt = parsed.boardResetAt;
    }
  } catch {
    boardResetAt = 0;
  }
}
var DEFAULT_UTM_SOURCE = "career_fair";
var SEEDED_UTM_SOURCES = [
  { slug: "sms_1", label: "\u067E\u06CC\u0627\u0645\u06A9 \u06F1", createdAt: Date.now() },
  { slug: "sms_2", label: "\u067E\u06CC\u0627\u0645\u06A9 \u06F2", createdAt: Date.now() },
  { slug: "telegram", label: "\u062A\u0644\u06AF\u0631\u0627\u0645", createdAt: Date.now() },
  { slug: "career_fair", label: "\u0646\u0645\u0627\u06CC\u0634\u06AF\u0627\u0647 \u06A9\u0627\u0631", createdAt: Date.now() }
];
var utmSources = [];
var utmFlushQueue = Promise.resolve();
function sanitizeUtmSource(raw) {
  if (typeof raw !== "string") return void 0;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  return cleaned.length >= 1 ? cleaned : void 0;
}
function scheduleUtmFlush() {
  utmFlushQueue = utmFlushQueue.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true, mode: 448 });
    const tmpPath = `${UTM_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(utmSources), { encoding: "utf8", mode: 384 });
    await fs.rename(tmpPath, UTM_FILE);
  }).catch((err) => {
    console.error("[utm] failed to flush:", err instanceof Error ? err.message : err);
  });
  return utmFlushQueue;
}
async function loadUtmSourcesFromDisk() {
  try {
    const raw = await fs.readFile(UTM_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      utmSources = parsed.filter(
        (u) => !!u && typeof u === "object" && typeof u.slug === "string" && typeof u.label === "string" && typeof u.createdAt === "number"
      );
    }
  } catch {
    utmSources = [];
  }
  if (utmSources.length === 0) {
    utmSources = [...SEEDED_UTM_SOURCES];
    void scheduleUtmFlush();
  }
}
var preregisters = [];
var preregFlushQueue = Promise.resolve();
function schedulePreregFlush() {
  preregFlushQueue = preregFlushQueue.then(async () => {
    if (!PREREG_FILE.startsWith(DATA_DIR + path.sep)) throw new Error("Invalid preregister file path");
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = `${PREREG_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(preregisters), { encoding: "utf8", mode: 384 });
    await fs.rename(tmpPath, PREREG_FILE);
  }).catch((err) => {
    console.error("[preregister] failed to flush:", err instanceof Error ? err.message : err);
  });
  return preregFlushQueue;
}
async function loadPreregistersFromDisk() {
  try {
    const raw = await fs.readFile(PREREG_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    preregisters = parsed.filter(
      (r) => !!r && typeof r === "object" && typeof r.name === "string" && typeof r.phone === "string" && typeof r.university === "string" && typeof r.major === "string" && typeof r.dateEpochMs === "number"
    );
  } catch {
    preregisters = [];
  }
}
var MAX_REFERRAL_IDENTITIES = 5e3;
var referralIdentities = [];
var referralIdentityFlushQueue = Promise.resolve();
function deriveReferralCode(phone) {
  if (!/^09[0-9]{9}$/.test(phone)) return null;
  let hash = 2166136261;
  for (let i = 0; i < phone.length; i++) {
    hash ^= phone.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 3266489909);
  hash ^= hash >>> 16;
  return "G8" + ((hash >>> 0) % 36 ** 6).toString(36).toUpperCase().padStart(6, "0");
}
function deriveLegacyReferralCode(phone) {
  if (!/^09[0-9]{9}$/.test(phone)) return null;
  let hash = 0;
  for (let i = 0; i < phone.length; i++) {
    hash = hash * 31 + phone.charCodeAt(i) >>> 0;
  }
  return "G8" + hash.toString(36).toUpperCase().padStart(5, "0").slice(0, 5);
}
function isOwnReferralCode(code, phone) {
  return code === deriveReferralCode(phone) || code === deriveLegacyReferralCode(phone);
}
function scheduleReferralIdentityFlush() {
  referralIdentityFlushQueue = referralIdentityFlushQueue.then(async () => {
    if (!REFERRAL_IDENTITIES_FILE.startsWith(DATA_DIR + path.sep)) {
      throw new Error("Invalid referral identities file path");
    }
    await fs.mkdir(DATA_DIR, { recursive: true, mode: 448 });
    const tmpPath = `${REFERRAL_IDENTITIES_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(referralIdentities), { encoding: "utf8", mode: 384 });
    await fs.rename(tmpPath, REFERRAL_IDENTITIES_FILE);
  }).catch((err) => {
    console.error("[referral] failed to flush identities:", err instanceof Error ? err.message : err);
  });
  return referralIdentityFlushQueue;
}
async function loadReferralIdentitiesFromDisk() {
  try {
    const raw = await fs.readFile(REFERRAL_IDENTITIES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    referralIdentities = parsed.filter(
      (r) => !!r && typeof r === "object" && typeof r.code === "string" && typeof r.name === "string" && typeof r.phone === "string" && typeof r.dateEpochMs === "number"
    ).slice(-MAX_REFERRAL_IDENTITIES);
  } catch {
    referralIdentities = [];
  }
}
function upsertReferralIdentity(code, name, phone) {
  const byPhone = referralIdentities.find((r) => r.phone === phone);
  if (byPhone) {
    if (byPhone.code === code && byPhone.name === name) return;
    byPhone.code = code;
    byPhone.name = name;
    byPhone.dateEpochMs = Date.now();
    void scheduleReferralIdentityFlush();
    return;
  }
  const existing = referralIdentities.find((r) => r.code === code);
  if (existing) {
    return;
  } else {
    referralIdentities.push({ code, name, phone, dateEpochMs: Date.now() });
    if (referralIdentities.length > MAX_REFERRAL_IDENTITIES) {
      referralIdentities = referralIdentities.slice(-MAX_REFERRAL_IDENTITIES);
    }
  }
  void scheduleReferralIdentityFlush();
}
var usedRunsFlushQueue = Promise.resolve();
function pruneUsedRuns(now = Date.now()) {
  for (const [id, exp] of usedRunIds) {
    if (exp <= now) usedRunIds.delete(id);
  }
  if (usedRunIds.size > 5e3) {
    const keys = [...usedRunIds.keys()].slice(0, usedRunIds.size - 5e3);
    for (const k of keys) usedRunIds.delete(k);
  }
}
function scheduleUsedRunsFlush() {
  usedRunsFlushQueue = usedRunsFlushQueue.then(async () => {
    pruneUsedRuns();
    await fs.mkdir(DATA_DIR, { recursive: true, mode: 448 });
    const tmpPath = `${USED_RUNS_FILE}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify([...usedRunIds.entries()]), { encoding: "utf8", mode: 384 });
    await fs.rename(tmpPath, USED_RUNS_FILE);
  }).catch((err) => {
    console.error("[security] failed to flush used-runs.json:", err instanceof Error ? err.message : err);
  });
  return usedRunsFlushQueue;
}
async function loadUsedRunsFromDisk() {
  try {
    const raw = await fs.readFile(USED_RUNS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const entry of parsed) {
      if (Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "number" && entry[1] > now) {
        usedRunIds.set(entry[0], entry[1]);
      }
    }
  } catch {
  }
}
var MAX_TOP_SCORES = 1e4;
var MAX_RECENT_SCORES = 5e3;
var MAX_TOTAL_SCORES = 15e3;
var scores = [];
var editHashes = /* @__PURE__ */ new Map();
var writeBuckets = /* @__PURE__ */ new Map();
var readBuckets = /* @__PURE__ */ new Map();
function isRateLimited(buckets, ip, limit, windowMs) {
  const now = Date.now();
  if (buckets.size > 2e3) {
    for (const [key, b] of buckets) {
      if (b.resetAt <= now) buckets.delete(key);
    }
  }
  const existing = buckets.get(ip);
  if (!existing || existing.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: now + windowMs });
    return false;
  }
  existing.count += 1;
  return existing.count > limit;
}
function getClientIp(req) {
  return req.ip || req.socket.remoteAddress || "unknown";
}
function sanitizeName(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
  if (cleaned.length < 1 || cleaned.length > 32) return null;
  return cleaned;
}
function normalizeDigits(raw) {
  return raw.replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 1776)).replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 1632));
}
function sanitizeUniversity(raw) {
  if (typeof raw !== "string") return void 0;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim().slice(0, 48);
  return cleaned.length > 0 ? cleaned : void 0;
}
function sanitizeRefCode(raw) {
  if (typeof raw !== "string") return void 0;
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z0-9]{4,16}$/.test(cleaned) ? cleaned : void 0;
}
function sanitizePhone(raw) {
  if (typeof raw !== "string") return null;
  let compact = normalizeDigits(raw).trim().replace(/[\s\-().]/g, "");
  if (compact.startsWith("+98")) compact = "0" + compact.slice(3);
  else if (compact.startsWith("0098")) compact = "0" + compact.slice(4);
  else if (compact.startsWith("98") && compact.length === 12) compact = "0" + compact.slice(2);
  else if (compact.startsWith("9") && compact.length === 10) compact = "0" + compact;
  if (!/^09[0-9]{9}$/.test(compact)) return null;
  return compact;
}
function isValidId(raw) {
  return typeof raw === "string" && /^[a-zA-Z0-9_-]{6,64}$/.test(raw);
}
function hashSecret(secret) {
  return crypto.createHash("sha256").update(secret).digest("hex");
}
function signRunToken(runId, issuedAt) {
  const payload = `${runId}.${issuedAt}`;
  const sig = crypto.createHmac("sha256", RUN_HMAC_SECRET).update(payload).digest("hex");
  return `${payload}.${sig}`;
}
function verifyRunToken(token) {
  if (typeof token !== "string") return { ok: false };
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false };
  const [runId, issuedStr, sig] = parts;
  const issuedAt = Number(issuedStr);
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(runId) || !Number.isFinite(issuedAt)) return { ok: false };
  const expected = crypto.createHmac("sha256", RUN_HMAC_SECRET).update(`${runId}.${issuedAt}`).digest("hex");
  const a = Buffer.from(sig, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false };
  return { ok: true, runId, issuedAt };
}
function getRunCeilings(waves) {
  let maxOrders = 0;
  let maxMoney = DEFAULT_CONFIG.startMoney + 20;
  const playedWaves = waves + 1;
  for (let w = 1; w <= playedWaves; w++) {
    const batchMult = w < 12 ? 1 : Math.min(DEFAULT_CONFIG.bufferCap, 1 + (w - 12) / 20);
    const mc = Math.ceil(demandModel.getMaxCans(w) * batchMult);
    const q = demandModel.getQuota(w);
    maxOrders += mc;
    maxMoney += DEFAULT_CONFIG.reward * Math.min(mc, q) + DEFAULT_CONFIG.extraReward * Math.max(0, mc - q);
  }
  return {
    maxOrders: Math.ceil(maxOrders * 1.25) + 5,
    maxMoney: Math.ceil(maxMoney * 1.25) + 50
  };
}
function isScorePlausible(waves, orders, money, invested = 0) {
  if (waves < 0 || waves > MAX_WAVES) return false;
  const { maxOrders, maxMoney } = getRunCeilings(waves);
  if (orders > maxOrders) return false;
  if (money > maxMoney) return false;
  if (invested < 0 || invested > maxMoney || money + invested > maxMoney) return false;
  return true;
}
function sortScores(list) {
  return [...list].sort(
    (a, b) => getEntryScore(b) - getEntryScore(a) || b.waves - a.waves || b.money - a.money || a.dateEpochMs - b.dateEpochMs
  );
}
function deduplicateBestPlayers(list) {
  const sorted = sortScores(list);
  const counts = /* @__PURE__ */ new Map();
  for (const s of sorted) {
    if (s.phone) counts.set(s.phone, (counts.get(s.phone) ?? 0) + 1);
  }
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const s of sorted) {
    if (!s.phone) {
      out.push(s);
      continue;
    }
    if (seen.has(s.phone)) continue;
    seen.add(s.phone);
    out.push({ ...s, attempts: counts.get(s.phone) ?? 1 });
  }
  return out;
}
function pruneScores(list) {
  if (list.length <= MAX_TOTAL_SCORES) return sortScores(list);
  const byRank = sortScores(list).slice(0, MAX_TOP_SCORES);
  const kept = /* @__PURE__ */ new Map();
  for (const s of byRank) kept.set(s.id, s);
  const byDate = [...list].sort((a, b) => b.dateEpochMs - a.dateEpochMs).slice(0, MAX_RECENT_SCORES);
  for (const s of byDate) {
    if (kept.size >= MAX_TOTAL_SCORES) break;
    kept.set(s.id, s);
  }
  return sortScores([...kept.values()]);
}
var MAX_COUNTED_REFERRALS = 3;
var MIN_REFERRED_WAVES = 2;
function firstReferredByByPhone() {
  const first = /* @__PURE__ */ new Map();
  for (const s of scores) {
    if (!s.phone || !s.referredBy) continue;
    const cur = first.get(s.phone);
    if (!cur || s.dateEpochMs < cur.dateEpochMs) {
      first.set(s.phone, { code: s.referredBy, dateEpochMs: s.dateEpochMs });
    }
  }
  return new Map([...first.entries()].map(([phone, v]) => [phone, v.code]));
}
function phonesMeetingReferralMinWave() {
  const qualified = /* @__PURE__ */ new Set();
  for (const s of scores) {
    if (s.phone && s.waves >= MIN_REFERRED_WAVES) qualified.add(s.phone);
  }
  return qualified;
}
function referralUseCount(code) {
  const qualified = phonesMeetingReferralMinWave();
  let uses = 0;
  for (const [phone, referredBy] of firstReferredByByPhone()) {
    if (referredBy === code && !isOwnReferralCode(code, phone) && qualified.has(phone)) uses += 1;
  }
  return uses;
}
function referralUseCountForPhone(phone) {
  const current = deriveReferralCode(phone);
  const legacy = deriveLegacyReferralCode(phone);
  return (current ? referralUseCount(current) : 0) + (legacy && legacy !== current ? referralUseCount(legacy) : 0);
}
function identityForCode(code) {
  return referralIdentities.find((r) => r.code === code || isOwnReferralCode(code, r.phone));
}
function referrerNameForCode(code) {
  const identity = identityForCode(code);
  if (identity) return identity.name;
  let latest = null;
  for (const s of scores) {
    if (s.referralCode !== code && !(s.phone && isOwnReferralCode(code, s.phone))) continue;
    if (!latest || s.dateEpochMs > latest.dateEpochMs) latest = s;
  }
  return latest?.name ?? null;
}
function isKnownReferrer(code, excludePhone) {
  if (referralIdentities.some((r) => r.phone !== excludePhone && (r.code === code || isOwnReferralCode(code, r.phone)))) return true;
  return scores.some(
    (s) => s.phone !== excludePhone && (s.referralCode === code || (s.phone ? isOwnReferralCode(code, s.phone) : false))
  );
}
function referralStatus(code) {
  const identity = identityForCode(code);
  const uses = identity ? referralUseCountForPhone(identity.phone) : referralUseCount(code);
  const referrerName = referrerNameForCode(code);
  return {
    code,
    known: referrerName !== null,
    referrerName,
    uses,
    referrerBonusPoints: uses * REFERRER_BONUS_POINTS,
    referredBonusPoints: REFERRED_BONUS_POINTS
  };
}
var flushQueue = Promise.resolve();
function scheduleFlush() {
  flushQueue = flushQueue.then(async () => {
    if (!SCORES_FILE.startsWith(DATA_DIR + path.sep)) {
      throw new Error("Invalid scores file path");
    }
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = `${SCORES_FILE}.${process.pid}.${Date.now()}.tmp`;
    const payload = JSON.stringify(scores);
    await fs.writeFile(tmpPath, payload, { encoding: "utf8", mode: 384 });
    await fs.rename(tmpPath, SCORES_FILE);
  }).catch((err) => {
    console.error("[leaderboard] failed to flush scores.json:", err instanceof Error ? err.message : err);
  });
  return flushQueue;
}
async function loadScoresFromDisk() {
  try {
    const raw = await fs.readFile(SCORES_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const valid = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const r = item;
      const name = sanitizeName(r.name);
      const phone = r.phone !== void 0 ? sanitizePhone(r.phone) : null;
      if (r.phone !== void 0 && !phone) continue;
      if (!name || !isValidId(r.id) || typeof r.money !== "number" || !Number.isInteger(r.money) || r.money < 0 || r.money > MAX_MONEY || typeof r.waves !== "number" || !Number.isInteger(r.waves) || r.waves < 0 || r.waves > MAX_WAVES || typeof r.orders !== "number" || !Number.isInteger(r.orders) || r.orders < 0 || r.orders > MAX_ORDERS || typeof r.dateEpochMs !== "number" || !Number.isFinite(r.dateEpochMs) || r.dateEpochMs <= 0) {
        continue;
      }
      const university = sanitizeUniversity(r.university);
      const major = sanitizeUniversity(r.major);
      const referralCode = sanitizeRefCode(r.referralCode);
      const referredBy = sanitizeRefCode(r.referredBy);
      const utmSource = sanitizeUtmSource(r.utmSource);
      const referralBonus = typeof r.referralBonus === "number" && Number.isFinite(r.referralBonus) && r.referralBonus > 0 ? Math.trunc(r.referralBonus) : void 0;
      const referralCount = typeof r.referralCount === "number" && Number.isFinite(r.referralCount) && r.referralCount > 0 ? Math.trunc(r.referralCount) : void 0;
      const invested = typeof r.invested === "number" && Number.isFinite(r.invested) && r.invested >= 0 ? Math.trunc(r.invested) : void 0;
      const score = typeof r.score === "number" && Number.isFinite(r.score) && r.score >= 0 ? Math.trunc(r.score) : computeCompositeScore(r.waves, r.orders, r.money, invested ?? 0, referralBonus ?? 0);
      valid.push({
        id: r.id,
        name,
        ...phone ? { phone } : {},
        ...university ? { university } : {},
        ...major ? { major } : {},
        ...referralCode ? { referralCode } : {},
        ...referredBy ? { referredBy } : {},
        ...utmSource ? { utmSource } : {},
        ...referralBonus !== void 0 ? { referralBonus } : {},
        ...referralCount !== void 0 ? { referralCount } : {},
        ...typeof r.runDurationMs === "number" && Number.isFinite(r.runDurationMs) && r.runDurationMs >= 0 ? { runDurationMs: Math.trunc(r.runDurationMs) } : {},
        ...r.botTelemetry && typeof r.botTelemetry === "object" && !Array.isArray(r.botTelemetry) ? { botTelemetry: r.botTelemetry } : {},
        ...typeof r.flagReason === "string" && r.flagReason.length > 0 ? { flagReason: r.flagReason.slice(0, 120) } : {},
        ...invested !== void 0 ? { invested } : {},
        score,
        money: r.money,
        waves: r.waves,
        orders: r.orders,
        dateEpochMs: r.dateEpochMs
      });
    }
    scores = pruneScores(valid);
  } catch {
    scores = [];
  }
}
async function startServer() {
  await loadScoresFromDisk();
  await loadReferralIdentitiesFromDisk();
  await loadPreregistersFromDisk();
  await loadUsedRunsFromDisk();
  await loadUtmSourcesFromDisk();
  await loadBoardMetaFromDisk();
  await loadPendingRunsFromDisk();
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "4kb" }));
  app.use((err, _req, res, next) => {
    if (err && typeof err === "object" && "type" in err && err.type === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid JSON" });
      return;
    }
    next(err);
  });
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, count: scores.length });
  });
  const abuseStrikes = /* @__PURE__ */ new Map();
  const abuseBans = /* @__PURE__ */ new Map();
  const ALLOWED_ORIGIN_RE = /^https:\/\/(?:www\.)?gamein8\.(?:com|ir)(?:\/|$)/i;
  const CLI_UA_RE = /(curl|wget|python-requests|python-urllib|httpx|aiohttp|node-fetch|undici|postmanruntime|go-http-client|httpie|libwww-perl|sqlmap|nikto)/i;
  function isIpBanned(ip) {
    const until = abuseBans.get(ip);
    if (!until) return false;
    if (Date.now() > until) {
      abuseBans.delete(ip);
      return false;
    }
    return true;
  }
  function recordAbuseStrike(ip, reason) {
    const now = Date.now();
    const cur = abuseStrikes.get(ip);
    if (!cur || now > cur.resetAt) {
      abuseStrikes.set(ip, { count: 1, resetAt: now + 10 * 6e4 });
      return;
    }
    cur.count += 1;
    if (cur.count >= 6) {
      abuseBans.set(ip, now + 30 * 6e4);
      abuseStrikes.delete(ip);
      console.warn(`[SECURITY] Temp-banned IP ${ip} for 30m (reason: ${reason})`);
    }
  }
  function requireBrowserRequest(req, res) {
    const ip = getClientIp(req);
    if (isIpBanned(ip)) {
      res.status(429).json({ error: "Temporarily banned due to abusive requests" });
      return false;
    }
    if (!IS_PROD) return true;
    const ua = String(req.headers["user-agent"] || "");
    const origin = String(req.headers["origin"] || "");
    const referer = String(req.headers["referer"] || "");
    const secFetchSite = String(req.headers["sec-fetch-site"] || "");
    const originOk = ALLOWED_ORIGIN_RE.test(origin) || ALLOWED_ORIGIN_RE.test(referer);
    const fetchSiteOk = !secFetchSite || secFetchSite === "same-origin";
    if (!ua || CLI_UA_RE.test(ua) || !originOk || !fetchSiteOk) {
      recordAbuseStrike(ip, "non-browser-request");
      res.status(403).json({ error: "Browser origin required" });
      return false;
    }
    return true;
  }
  app.post("/api/run/start", (req, res) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 90, 6e4)) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }
    const runId = crypto.randomUUID();
    const issuedAt = Date.now();
    res.json({ runToken: signRunToken(runId, issuedAt) });
  });
  function toPublicScore(item) {
    const phoneKey = item.phone ? hashSecret(item.phone).slice(0, 12) : void 0;
    const { phone: _ph, botTelemetry: _bt, flagReason: _fr, runDurationMs: _rd, ...rest } = item;
    return { ...rest, ...phoneKey ? { phoneHash: phoneKey } : {} };
  }
  function toPublicScores(list) {
    const sorted = [...list].sort(
      (a, b) => getEntryScore(b) - getEntryScore(a) || b.waves - a.waves || b.money - a.money || a.dateEpochMs - b.dateEpochMs
    );
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const item of sorted) {
      const phoneKey = item.phone ? hashSecret(item.phone).slice(0, 12) : void 0;
      if (phoneKey) {
        if (seen.has(phoneKey)) continue;
        seen.add(phoneKey);
      }
      out.push(toPublicScore(item));
    }
    return out;
  }
  app.get("/api/leaderboard", (req, res) => {
    if (isRateLimited(readBuckets, getClientIp(req), 120, 6e4)) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ scores: toPublicScores(scores), ...boardResetAt > 0 ? { boardResetAt } : {} });
  });
  app.get("/api/referral/:code", (req, res) => {
    if (isRateLimited(readBuckets, getClientIp(req), 120, 6e4)) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }
    const code = sanitizeRefCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: "Invalid referral code" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json(referralStatus(code));
  });
  app.post("/api/referral/register", (req, res) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 20, 6e4)) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }
    const body = req.body;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }
    const name = sanitizeName(body.name);
    const phone = sanitizePhone(body.phone);
    const code = sanitizeRefCode(body.code);
    if (!name || !phone || !code || !isOwnReferralCode(code, phone)) {
      res.status(400).json({ error: "Invalid referral identity" });
      return;
    }
    upsertReferralIdentity(code, name, phone);
    res.json(referralStatus(code));
  });
  app.post("/api/scores", (req, res) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 45, 6e4)) {
      res.status(429).json({ error: "Too many submissions" });
      return;
    }
    const body = req.body;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }
    const name = sanitizeName(body.name);
    const phone = sanitizePhone(body.phone);
    const money = typeof body.money === "number" ? Math.trunc(body.money) : NaN;
    const waves = typeof body.waves === "number" ? Math.trunc(body.waves) : NaN;
    const orders = typeof body.orders === "number" ? Math.trunc(body.orders) : NaN;
    if (!name || !phone || !Number.isFinite(money) || money < 0 || !Number.isFinite(waves) || waves < 0 || !Number.isFinite(orders) || orders < 0) {
      res.status(400).json({ error: "Score validation failed", code: "VALIDATION_FAILED" });
      return;
    }
    const id = isValidId(body.id) ? body.id : crypto.randomUUID();
    const existingScore = scores.find((s) => s.id === id);
    if (existingScore) {
      res.status(200).json({ score: toPublicScore(existingScore), scores: toPublicScores(scores), alreadySaved: true });
      return;
    }
    const university = sanitizeUniversity(body.university);
    const major = sanitizeUniversity(body.major);
    const rawInvested = body.invested === void 0 ? 0 : body.invested;
    const invested = typeof rawInvested === "number" && Number.isFinite(rawInvested) && rawInvested >= 0 ? Math.trunc(rawInvested) : 0;
    const safeTel = body.telemetry && typeof body.telemetry === "object" ? body.telemetry : void 0;
    const referralCodePreview = sanitizeRefCode(body.referralCode);
    const submittedReferredByPreview = sanitizeRefCode(body.referredBy);
    const utmSourcePreview = sanitizeUtmSource(body.utmSource) || DEFAULT_UTM_SOURCE;
    const queuePending = (rejectCode, rejectReason, runDurationMs) => {
      recordPendingRun({
        id,
        name,
        phone,
        ...university ? { university } : {},
        ...major ? { major } : {},
        ...referralCodePreview ? { referralCode: referralCodePreview } : {},
        ...submittedReferredByPreview ? { referredBy: submittedReferredByPreview } : {},
        utmSource: utmSourcePreview,
        waves,
        orders,
        money,
        invested,
        score: computeCompositeScore(waves, orders, money, invested, 0),
        hasRunToken: body.runToken !== void 0,
        ...runDurationMs !== void 0 ? { runDurationMs } : {},
        ...safeTel ? { telemetry: safeTel } : {},
        rejectCode,
        rejectReason,
        ip: getClientIp(req),
        dateEpochMs: Date.now()
      });
    };
    if (money > MAX_MONEY || waves > MAX_WAVES || orders > MAX_ORDERS || !isScorePlausible(waves, orders, money)) {
      const c = waves <= MAX_WAVES ? getRunCeilings(waves) : null;
      console.warn("[scores] rejected(base):", { waves, orders, money, maxOrders: c?.maxOrders, maxMoney: c?.maxMoney });
      queuePending("VALIDATION_FAILED", `ceiling waves=${waves} orders=${orders}/${c?.maxOrders ?? "cap"} money=${money}/${c?.maxMoney ?? "cap"}`);
      res.status(400).json({ error: "Score validation failed", code: "VALIDATION_FAILED", savedForReview: true });
      return;
    }
    if (IS_PROD && body.runToken === void 0) {
      queuePending("RUN_TOKEN_MISSING", "Missing run token (likely offline at run start)");
      res.status(403).json({ error: "Missing run token", code: "RUN_TOKEN_MISSING", savedForReview: true });
      return;
    }
    if (body.runToken !== void 0 || body.telemetry !== void 0) {
      if (!safeTel) {
        if (IS_PROD && waves >= 4) {
          queuePending("MISSING_TELEMETRY", "Missing input telemetry");
          res.status(403).json({ error: "Missing input telemetry", code: "MISSING_TELEMETRY", savedForReview: true });
          return;
        }
      } else {
        const untrustedClicks = Number(safeTel.untrustedClicks ?? 0);
        const minDeltaMs = safeTel.minDeltaMs === null || safeTel.minDeltaMs === void 0 ? null : Number(safeTel.minDeltaMs);
        const maxClicksIn1s = Number(safeTel.maxClicksIn1s ?? 0);
        const ocSwaps = Number(safeTel.ocSwaps ?? 0);
        const sub45msClicks = Number(safeTel.sub45msClicks ?? 0);
        const ocBurstMax = Number(safeTel.ocBurstMax ?? 0);
        const webdriver = Boolean(safeTel.webdriver);
        const totalClicks = Number(safeTel.totalClicks ?? 0);
        const hardBot = webdriver || !Number.isFinite(untrustedClicks) || untrustedClicks >= 8 || !Number.isFinite(ocSwaps) || Number.isFinite(sub45msClicks) && (sub45msClicks >= 100 || sub45msClicks >= 25 && untrustedClicks >= 2) || Number.isFinite(maxClicksIn1s) && maxClicksIn1s >= 22 || Number.isFinite(ocBurstMax) && ocBurstMax >= 35 || waves >= 8 && Number.isFinite(totalClicks) && totalClicks < waves || waves >= 6 && ocSwaps > waves * 65;
        if (hardBot) {
          queuePending("BOT_DETECTED", `wd=${webdriver} untrusted=${untrustedClicks} sub45=${sub45msClicks} c1s=${maxClicksIn1s} burst=${ocBurstMax} swaps=${ocSwaps}`);
          res.status(403).json({
            error: "Automated input or AI tool detected. Please play manually without automation.",
            code: "BOT_DETECTED",
            savedForReview: true
          });
          return;
        }
        const flags = [];
        if (waves >= 30) flags.push("high_wave");
        if (Number.isFinite(sub45msClicks) && sub45msClicks >= 8) flags.push("fast_clicks");
        if (Number.isFinite(maxClicksIn1s) && maxClicksIn1s >= 15) flags.push("burst_clicks");
        if (waves >= 6 && ocSwaps > waves * 45) flags.push("high_oc_swaps");
        req._botMeta = {
          tel: {
            totalClicks: Number.isFinite(totalClicks) ? Math.trunc(totalClicks) : 0,
            untrustedClicks: Math.trunc(untrustedClicks),
            sub45msClicks: Number.isFinite(sub45msClicks) ? Math.trunc(sub45msClicks) : 0,
            maxClicksIn1s: Number.isFinite(maxClicksIn1s) ? Math.trunc(maxClicksIn1s) : 0,
            ocBurstMax: Number.isFinite(ocBurstMax) ? Math.trunc(ocBurstMax) : 0,
            ocSwaps: Math.trunc(ocSwaps),
            minDeltaMs: minDeltaMs !== null && Number.isFinite(minDeltaMs) ? Math.trunc(minDeltaMs) : null
          },
          ...flags.length > 0 ? { flagReason: flags.join(",") } : {}
        };
      }
    }
    let pendingRunTokenToConsume = null;
    if (body.runToken !== void 0) {
      const vt = verifyRunToken(body.runToken);
      if (!vt.ok || !vt.runId || !vt.issuedAt) {
        queuePending("RUN_TOKEN_INVALID", "Invalid or rotated run token signature");
        res.status(403).json({ error: "Invalid run token", code: "RUN_TOKEN_INVALID", savedForReview: true });
        return;
      }
      pruneUsedRuns();
      if (usedRunIds.has(vt.runId)) {
        res.status(409).json({ error: "Run token already used", code: "RUN_TOKEN_REUSED" });
        return;
      }
      const nowMs = Date.now();
      const elapsedMs = nowMs - vt.issuedAt;
      if (elapsedMs > USED_RUNS_TTL_MS || elapsedMs < Math.max(1e4, waves * 12e3)) {
        queuePending("RUN_DURATION_IMPLAUSIBLE", `elapsedMs=${elapsedMs} waves=${waves}`, elapsedMs);
        res.status(400).json({ error: "Run duration implausible", code: "RUN_DURATION_IMPLAUSIBLE", savedForReview: true });
        return;
      }
      req._runDurationMs = elapsedMs;
      pendingRunTokenToConsume = { runId: vt.runId, expiresAt: vt.issuedAt + USED_RUNS_TTL_MS };
    }
    const editSecret = typeof body.editSecret === "string" && body.editSecret.length >= 8 && body.editSecret.length <= 128 ? body.editSecret : null;
    if (!Number.isFinite(invested) || !isScorePlausible(waves, orders, money, invested)) {
      const c = getRunCeilings(waves);
      console.warn("[scores] rejected(invested):", { waves, orders, money, invested, maxOrders: c.maxOrders, maxMoney: c.maxMoney });
      queuePending("VALIDATION_FAILED", `invested=${invested} money=${money} maxMoney=${c.maxMoney}`);
      res.status(400).json({ error: "Score validation failed", code: "VALIDATION_FAILED", savedForReview: true });
      return;
    }
    if (waves >= 8 && invested < 30) {
      queuePending("IMPLAUSIBLE_INVESTMENT", `waves=${waves} invested=${invested}`);
      res.status(403).json({ error: "Implausible upgrade investment", code: "IMPLAUSIBLE_INVESTMENT", savedForReview: true });
      return;
    }
    const referralCode = sanitizeRefCode(body.referralCode);
    const submittedReferredBy = sanitizeRefCode(body.referredBy);
    const utmSource = sanitizeUtmSource(body.utmSource) || DEFAULT_UTM_SOURCE;
    const priorReferredBy = firstReferredByByPhone().get(phone);
    const referredBy = priorReferredBy ?? (submittedReferredBy && submittedReferredBy !== referralCode && !isOwnReferralCode(submittedReferredBy, phone) ? submittedReferredBy : void 0);
    const referredBonus = referredBy && isKnownReferrer(referredBy, phone) ? REFERRED_BONUS_POINTS : 0;
    const referralCount = referralCode ? referralUseCountForPhone(phone) : 0;
    const referralBonus = Math.min(referralCount, MAX_COUNTED_REFERRALS) * REFERRER_BONUS_POINTS + referredBonus;
    const record = {
      id,
      name,
      phone,
      ...university ? { university } : {},
      ...major ? { major } : {},
      ...referralCode ? { referralCode } : {},
      ...referredBy ? { referredBy } : {},
      ...referralBonus > 0 ? { referralBonus } : {},
      ...referralCount > 0 ? { referralCount } : {},
      utmSource,
      ...req._runDurationMs !== void 0 ? { runDurationMs: req._runDurationMs } : {},
      ...req._botMeta ? {
        botTelemetry: req._botMeta.tel,
        ...req._botMeta.flagReason ? { flagReason: req._botMeta.flagReason } : {}
      } : waves >= 30 ? { flagReason: "high_wave" } : {},
      invested,
      score: computeCompositeScore(waves, orders, money, invested, referralBonus),
      money,
      waves,
      orders,
      dateEpochMs: Date.now()
    };
    if (editSecret) {
      editHashes.set(id, hashSecret(editSecret));
      if (editHashes.size > MAX_TOTAL_SCORES * 2) {
        const firstKey = editHashes.keys().next().value;
        if (firstKey) editHashes.delete(firstKey);
      }
    }
    if (referralCode && isOwnReferralCode(referralCode, phone)) {
      upsertReferralIdentity(referralCode, name, phone);
    }
    if (pendingRunTokenToConsume) {
      usedRunIds.set(pendingRunTokenToConsume.runId, pendingRunTokenToConsume.expiresAt);
      void scheduleUsedRunsFlush();
    }
    if (pendingRuns.some((p) => p.id === id)) {
      pendingRuns = pendingRuns.filter((p) => p.id !== id);
      void schedulePendingFlush();
    }
    scores = pruneScores([...scores, record]);
    void scheduleFlush();
    res.status(201).json({ score: toPublicScore(record), scores: toPublicScores(scores) });
  });
  function checkAdminAuth(req, res) {
    const ip = getClientIp(req);
    const authHeader = String(req.headers.authorization || "");
    const bearer = authHeader.toLowerCase().startsWith("bearer ") ? authHeader.slice(7).trim() : "";
    const key = String(req.headers["x-admin-key"] || bearer || "");
    const a = Buffer.from(key);
    const b = Buffer.from(ADMIN_KEY);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      if (isRateLimited(adminAuthBuckets, ip, 12, 6e4)) {
        res.status(429).json({ error: "Too many auth attempts" });
        return false;
      }
      res.status(401).json({ error: "Unauthorized" });
      return false;
    }
    return true;
  }
  app.post("/api/preregister", (req, res) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 20, 6e4)) {
      res.status(429).json({ error: "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0632\u06CC\u0627\u062F \u0627\u0633\u062A\u060C \u06A9\u0645\u06CC \u0635\u0628\u0631 \u06A9\u0646\u06CC\u062F." });
      return;
    }
    const body = req.body;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A." });
      return;
    }
    const name = sanitizeName(body.name);
    const phone = sanitizePhone(body.phone);
    const university = sanitizeUniversity(body.university);
    const major = sanitizeUniversity(body.major);
    const utmSource = sanitizeUtmSource(body.utmSource) || DEFAULT_UTM_SOURCE;
    if (!name) {
      res.status(400).json({ error: "\u0644\u0637\u0641\u0627\u064B \u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." });
      return;
    }
    if (!phone) {
      res.status(400).json({ error: "\u0644\u0637\u0641\u0627\u064B \u0634\u0645\u0627\u0631\u0647 \u0645\u0648\u0628\u0627\u06CC\u0644 \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F (\u0645\u062B\u0644\u0627\u064B 09123456789)." });
      return;
    }
    if (!university || !major) {
      res.status(400).json({ error: "\u0644\u0637\u0641\u0627\u064B \u062F\u0627\u0646\u0634\u06AF\u0627\u0647 \u0648 \u0631\u0634\u062A\u0647 \u062E\u0648\u062F \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F." });
      return;
    }
    const existing = preregisters.find((r) => r.phone === phone);
    if (existing) {
      existing.name = name;
      existing.university = university;
      existing.major = major;
      if (!existing.utmSource) existing.utmSource = utmSource;
      existing.dateEpochMs = Date.now();
      void schedulePreregFlush();
      res.json({ ok: true, updated: true });
      return;
    }
    preregisters.push({
      id: crypto.randomUUID(),
      name,
      phone,
      university,
      major,
      utmSource,
      dateEpochMs: Date.now()
    });
    void schedulePreregFlush();
    res.status(201).json({ ok: true, updated: false });
  });
  function buildUtmStats() {
    const map = /* @__PURE__ */ new Map();
    for (const cfg of utmSources) {
      map.set(cfg.slug, { slug: cfg.slug, label: cfg.label, createdAt: cfg.createdAt, configured: true, runs: 0, phones: /* @__PURE__ */ new Set(), preregisters: 0 });
    }
    for (const s of scores) {
      const key = s.utmSource || DEFAULT_UTM_SOURCE;
      let entry = map.get(key);
      if (!entry) {
        entry = { slug: key, label: key === DEFAULT_UTM_SOURCE ? "\u0646\u0645\u0627\u06CC\u0634\u06AF\u0627\u0647 \u06A9\u0627\u0631" : key, configured: false, runs: 0, phones: /* @__PURE__ */ new Set(), preregisters: 0 };
        map.set(key, entry);
      }
      entry.runs += 1;
      if (s.phone) entry.phones.add(s.phone);
    }
    for (const p of preregisters) {
      const key = p.utmSource || DEFAULT_UTM_SOURCE;
      let entry = map.get(key);
      if (!entry) {
        entry = { slug: key, label: key === DEFAULT_UTM_SOURCE ? "\u0646\u0645\u0627\u06CC\u0634\u06AF\u0627\u0647 \u06A9\u0627\u0631" : key, configured: false, runs: 0, phones: /* @__PURE__ */ new Set(), preregisters: 0 };
        map.set(key, entry);
      }
      entry.preregisters += 1;
    }
    return [...map.values()].map((e) => ({
      slug: e.slug,
      label: e.label,
      ...e.createdAt ? { createdAt: e.createdAt } : {},
      configured: e.configured,
      runs: e.runs,
      uniquePlayers: e.phones.size,
      preregisters: e.preregisters
    })).sort((a, b) => Number(b.configured) - Number(a.configured) || b.preregisters + b.runs - (a.preregisters + a.runs) || a.slug.localeCompare(b.slug));
  }
  app.get("/api/admin/utm", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    res.json({ sources: buildUtmStats() });
  });
  app.post("/api/admin/utm", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const body = req.body;
    const slug = sanitizeUtmSource(body?.slug);
    if (!slug || slug.length < 2) {
      res.status(400).json({ error: "Invalid UTM slug (use 2-40 chars: a-z, 0-9, -, _)" });
      return;
    }
    const label = sanitizeName(body?.label) || slug;
    const existing = utmSources.find((u) => u.slug === slug);
    if (existing) {
      existing.label = label;
    } else {
      if (utmSources.length >= 200) {
        res.status(400).json({ error: "Max 200 UTM sources reached" });
        return;
      }
      utmSources.push({ slug, label, createdAt: Date.now() });
    }
    void scheduleUtmFlush();
    res.status(existing ? 200 : 201).json({ sources: buildUtmStats() });
  });
  app.delete("/api/admin/utm/:slug", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const slug = sanitizeUtmSource(req.params.slug);
    if (!slug) {
      res.status(400).json({ error: "Invalid UTM slug" });
      return;
    }
    utmSources = utmSources.filter((u) => u.slug !== slug);
    void scheduleUtmFlush();
    res.json({ sources: buildUtmStats() });
  });
  app.get("/api/admin/preregisters", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    res.json({ count: preregisters.length, items: [...preregisters].sort((a, b) => b.dateEpochMs - a.dateEpochMs) });
  });
  app.get("/api/admin/preregisters.csv", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Name", "Phone", "University", "Major", "UTMSource", "DateISO"].join(",");
    const rows = [...preregisters].sort((a, b) => b.dateEpochMs - a.dateEpochMs).map((r) => [esc(r.name), esc(r.phone), esc(r.university), esc(r.major), esc(r.utmSource || DEFAULT_UTM_SOURCE), new Date(r.dateEpochMs).toISOString()].join(","));
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="gamein8-preregisters.csv"');
    res.send("\uFEFF" + [header, ...rows].join("\n"));
  });
  app.get("/api/admin/scores", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    res.json(buildAdminScoresPayload());
  });
  function buildAdminScoresPayload() {
    const allSorted = sortScores(scores);
    const bestPlayers = deduplicateBestPlayers(allSorted);
    const uniquePhones = new Set(scores.map((s) => s.phone).filter(Boolean));
    const totalReferrals = firstReferredByByPhone().size;
    return {
      scores: bestPlayers,
      allScores: allSorted,
      stats: {
        totalRuns: scores.length,
        uniquePlayers: uniquePhones.size,
        totalReferrals,
        topScore: bestPlayers[0] ? getEntryScore(bestPlayers[0]) : 0
      }
    };
  }
  app.post("/api/admin/scores", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const name = typeof b.name === "string" ? b.name.trim().slice(0, 60) : "";
    if (!name) {
      res.status(400).json({ error: "Name is required" });
      return;
    }
    const phone = sanitizePhone(b.phone);
    const university = typeof b.university === "string" ? b.university.trim().slice(0, 80) : void 0;
    const major = typeof b.major === "string" ? b.major.trim().slice(0, 80) : void 0;
    const waves = Math.trunc(Number(b.waves));
    const orders = Math.trunc(Number(b.orders));
    const money = Math.trunc(Number(b.money));
    const invested = b.invested !== void 0 && b.invested !== "" ? Math.trunc(Number(b.invested)) : 0;
    if (!Number.isFinite(waves) || waves < 0 || waves > MAX_WAVES || !Number.isFinite(orders) || orders < 0 || orders > MAX_ORDERS || !Number.isFinite(money) || money < 0 || money > MAX_MONEY || !Number.isFinite(invested) || invested < 0 || invested > MAX_MONEY) {
      res.status(400).json({ error: "Invalid numeric score fields" });
      return;
    }
    const rawScore = b.score !== void 0 && b.score !== "" && b.score !== null ? Math.trunc(Number(b.score)) : NaN;
    const score = Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 5e6 ? rawScore : computeCompositeScore(waves, orders, money, invested, 0);
    const utmSource = typeof b.utmSource === "string" && b.utmSource.trim() ? b.utmSource.trim().slice(0, 40) : DEFAULT_UTM_SOURCE;
    const flagReason = typeof b.flagReason === "string" && b.flagReason.trim() ? b.flagReason.trim().slice(0, 120) : "manual_admin";
    const referralCode = sanitizeRefCode(b.referralCode);
    const record = {
      id: crypto.randomUUID(),
      name,
      ...phone ? { phone } : {},
      ...university ? { university } : {},
      ...major ? { major } : {},
      ...referralCode ? { referralCode } : {},
      utmSource,
      flagReason,
      money,
      waves,
      orders,
      invested,
      score,
      dateEpochMs: Date.now()
    };
    scores = pruneScores([...scores, record]);
    void scheduleFlush();
    res.status(201).json({ score: record, ...buildAdminScoresPayload() });
  });
  app.patch("/api/admin/scores/:id", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const id = String(req.params.id || "");
    const idx = scores.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: "Score not found" });
      return;
    }
    const existing = scores[idx];
    const b = req.body && typeof req.body === "object" ? req.body : {};
    const name = typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 60) : existing.name;
    const phone = b.phone !== void 0 ? sanitizePhone(b.phone) : existing.phone;
    const university = b.university !== void 0 ? typeof b.university === "string" && b.university.trim() ? b.university.trim().slice(0, 80) : void 0 : existing.university;
    const major = b.major !== void 0 ? typeof b.major === "string" && b.major.trim() ? b.major.trim().slice(0, 80) : void 0 : existing.major;
    const waves = b.waves !== void 0 && b.waves !== "" ? Math.trunc(Number(b.waves)) : existing.waves;
    const orders = b.orders !== void 0 && b.orders !== "" ? Math.trunc(Number(b.orders)) : existing.orders;
    const money = b.money !== void 0 && b.money !== "" ? Math.trunc(Number(b.money)) : existing.money;
    const invested = b.invested !== void 0 && b.invested !== "" ? Math.trunc(Number(b.invested)) : existing.invested ?? 0;
    if (!Number.isFinite(waves) || waves < 0 || waves > MAX_WAVES || !Number.isFinite(orders) || orders < 0 || orders > MAX_ORDERS || !Number.isFinite(money) || money < 0 || money > MAX_MONEY || !Number.isFinite(invested) || invested < 0 || invested > MAX_MONEY) {
      res.status(400).json({ error: "Invalid numeric score fields" });
      return;
    }
    const rawScore = b.score !== void 0 && b.score !== "" && b.score !== null ? Math.trunc(Number(b.score)) : NaN;
    const score = Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 5e6 ? rawScore : computeCompositeScore(waves, orders, money, invested, existing.referralBonus ?? 0);
    const utmSource = b.utmSource !== void 0 ? typeof b.utmSource === "string" && b.utmSource.trim() ? b.utmSource.trim().slice(0, 40) : existing.utmSource : existing.utmSource;
    const flagReason = b.flagReason !== void 0 ? typeof b.flagReason === "string" && b.flagReason.trim() ? b.flagReason.trim().slice(0, 120) : void 0 : existing.flagReason || "manual_admin_edit";
    const updated = {
      ...existing,
      name,
      ...phone ? { phone } : {},
      university,
      major,
      waves,
      orders,
      money,
      invested,
      score,
      ...utmSource ? { utmSource } : {},
      ...flagReason ? { flagReason } : {}
    };
    if (b.phone !== void 0 && !phone) delete updated.phone;
    if (!university) delete updated.university;
    if (!major) delete updated.major;
    if (!flagReason) delete updated.flagReason;
    scores = [...scores.slice(0, idx), updated, ...scores.slice(idx + 1)];
    void scheduleFlush();
    res.json({ score: updated, ...buildAdminScoresPayload() });
  });
  app.delete("/api/admin/scores/:id", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const id = String(req.params.id || "");
    const idx = scores.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: "Score not found" });
      return;
    }
    scores = [...scores.slice(0, idx), ...scores.slice(idx + 1)];
    void scheduleFlush();
    res.json(buildAdminScoresPayload());
  });
  app.get("/api/admin/pending", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    res.setHeader("Cache-Control", "no-store");
    res.json({ pending: pendingRuns });
  });
  app.post("/api/admin/pending/:id/approve", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const id = String(req.params.id || "");
    const idx = pendingRuns.findIndex((p2) => p2.id === id);
    if (idx === -1) {
      res.status(404).json({ error: "Pending run not found" });
      return;
    }
    const p = pendingRuns[idx];
    if (scores.some((s) => s.id === p.id)) {
      pendingRuns.splice(idx, 1);
      void schedulePendingFlush();
      res.json({ pending: pendingRuns, ...buildAdminScoresPayload() });
      return;
    }
    const priorReferredBy = firstReferredByByPhone().get(p.phone);
    const referredBy = priorReferredBy ?? (p.referredBy && p.referredBy !== p.referralCode && !isOwnReferralCode(p.referredBy, p.phone) ? p.referredBy : void 0);
    const referredBonus = referredBy && isKnownReferrer(referredBy, p.phone) ? REFERRED_BONUS_POINTS : 0;
    const referralCount = p.referralCode ? referralUseCountForPhone(p.phone) : 0;
    const referralBonus = Math.min(referralCount, MAX_COUNTED_REFERRALS) * REFERRER_BONUS_POINTS + referredBonus;
    const record = {
      id: p.id,
      name: p.name,
      phone: p.phone,
      ...p.university ? { university: p.university } : {},
      ...p.major ? { major: p.major } : {},
      ...p.referralCode ? { referralCode: p.referralCode } : {},
      ...referredBy ? { referredBy } : {},
      ...referralBonus > 0 ? { referralBonus } : {},
      ...referralCount > 0 ? { referralCount } : {},
      utmSource: p.utmSource || DEFAULT_UTM_SOURCE,
      ...p.runDurationMs !== void 0 ? { runDurationMs: p.runDurationMs } : {},
      ...p.telemetry ? { botTelemetry: p.telemetry } : {},
      flagReason: `approved:${p.rejectCode}`,
      invested: p.invested,
      score: computeCompositeScore(p.waves, p.orders, p.money, p.invested, referralBonus),
      money: p.money,
      waves: p.waves,
      orders: p.orders,
      dateEpochMs: p.dateEpochMs
    };
    scores = pruneScores([...scores, record]);
    pendingRuns.splice(idx, 1);
    void scheduleFlush();
    void schedulePendingFlush();
    res.json({ score: record, pending: pendingRuns, ...buildAdminScoresPayload() });
  });
  app.delete("/api/admin/pending/:id", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const id = String(req.params.id || "");
    const idx = pendingRuns.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: "Pending run not found" });
      return;
    }
    pendingRuns.splice(idx, 1);
    void schedulePendingFlush();
    res.json({ pending: pendingRuns });
  });
  app.get("/api/admin/export.csv", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const includeAll = req.query.all === "1";
    const list = includeAll ? sortScores(scores) : deduplicateBestPlayers(scores);
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Rank", "Name", "Phone", "University", "Major", "Score", "Money", "Invested", "Waves", "Orders", "Attempts", "ReferralCode", "ReferredBy", "ReferralBonus", "ReferralCount", "UTMSource", "DateISO"].join(",");
    const rows = list.map(
      (s, idx) => [
        idx + 1,
        esc(s.name),
        esc(s.phone || ""),
        esc(s.university || ""),
        esc(s.major || ""),
        getEntryScore(s),
        s.money,
        s.invested ?? 0,
        s.waves,
        s.orders,
        s.attempts ?? 1,
        esc(s.referralCode || ""),
        esc(s.referredBy || ""),
        s.referralBonus ?? 0,
        s.referralCount ?? 0,
        esc(s.utmSource || DEFAULT_UTM_SOURCE),
        new Date(s.dateEpochMs).toISOString()
      ].join(",")
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="gamein8-minigame-scores.csv"');
    res.send("\uFEFF" + [header, ...rows].join("\n"));
  });
  app.patch("/api/scores/:id", (req, res) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 20, 6e4)) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }
    const id = req.params.id;
    if (!isValidId(id)) {
      res.status(400).json({ error: "Invalid score ID" });
      return;
    }
    const body = req.body;
    if (!body || typeof body !== "object") {
      res.status(400).json({ error: "Invalid payload" });
      return;
    }
    const name = sanitizeName(body.name);
    const hasPhone = body.phone !== void 0;
    const phone = hasPhone ? sanitizePhone(body.phone) : null;
    const editSecret = typeof body.editSecret === "string" ? body.editSecret : "";
    const expectedHash = editHashes.get(id);
    if (!name || hasPhone && !phone) {
      res.status(400).json({ error: "Invalid player profile" });
      return;
    }
    if (!expectedHash || !editSecret) {
      res.status(403).json({ error: "Not authorized to edit this score" });
      return;
    }
    const actualBuf = Buffer.from(hashSecret(editSecret), "hex");
    const expectedBuf = Buffer.from(expectedHash, "hex");
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      res.status(403).json({ error: "Not authorized to edit this score" });
      return;
    }
    const target = scores.find((s) => s.id === id);
    if (!target) {
      res.status(404).json({ error: "Score not found" });
      return;
    }
    target.name = name;
    if (phone) {
      target.phone = phone;
    }
    void scheduleFlush();
    res.json({ score: toPublicScore(target), scores: toPublicScores(scores) });
  });
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(
      "/assets",
      express.static(path.join(distDir, "assets"), {
        immutable: true,
        maxAge: "1y"
      })
    );
    app.use(express.static(distDir, { index: false }));
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "127.0.0.1", () => {
    console.log(`[tomato-paste-factory] listening on http://127.0.0.1:${PORT} (${IS_PROD ? "prod" : "dev"})`);
  });
}
void startServer();
