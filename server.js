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
    Math.round(1e3 * waves + 10 * orders + 0.5 * (money + invested - startMoney))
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
var ADMIN_KEY = process.env.ADMIN_KEY || "gamein8-admin-2027";
var RUN_HMAC_SECRET = process.env.RUN_HMAC_SECRET || crypto.randomBytes(32).toString("hex");
var demandModel = createDemandModel(DEFAULT_CONFIG);
var usedRunIds = /* @__PURE__ */ new Set();
var REFERRAL_BONUS_POINTS = 100;
var IS_PROD = process.env.NODE_ENV === "production";
var DATA_DIR = path.resolve(process.cwd(), "data");
var SCORES_FILE = path.resolve(DATA_DIR, "scores.json");
var MAX_TOP_SCORES = 150;
var MAX_RECENT_SCORES = 50;
var MAX_TOTAL_SCORES = 200;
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
function isScorePlausible(waves, orders, money) {
  if (waves < 0 || waves > 50) return false;
  let maxOrders = 0;
  let maxMoney = DEFAULT_CONFIG.startMoney + 20;
  const playedWaves = waves + 1;
  for (let w = 1; w <= playedWaves; w++) {
    const mc = demandModel.getMaxCans(w);
    const q = demandModel.getQuota(w);
    maxOrders += mc;
    maxMoney += DEFAULT_CONFIG.reward * Math.min(mc, q) + DEFAULT_CONFIG.extraReward * Math.max(0, mc - q);
  }
  if (orders > Math.ceil(maxOrders * 1.15) + 5) return false;
  if (money > Math.ceil(maxMoney * 1.15) + 50) return false;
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
var flushQueue = Promise.resolve();
function scheduleFlush() {
  flushQueue = flushQueue.then(async () => {
    if (!SCORES_FILE.startsWith(DATA_DIR + path.sep)) {
      throw new Error("Invalid scores file path");
    }
    await fs.mkdir(DATA_DIR, { recursive: true });
    const tmpPath = `${SCORES_FILE}.${process.pid}.${Date.now()}.tmp`;
    const payload = JSON.stringify(scores);
    await fs.writeFile(tmpPath, payload, "utf8");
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
      if (!name || !isValidId(r.id) || typeof r.money !== "number" || !Number.isInteger(r.money) || r.money < 0 || r.money > 1e6 || typeof r.waves !== "number" || !Number.isInteger(r.waves) || r.waves < 0 || r.waves > 100 || typeof r.orders !== "number" || !Number.isInteger(r.orders) || r.orders < 0 || r.orders > 1e5 || typeof r.dateEpochMs !== "number" || !Number.isFinite(r.dateEpochMs) || r.dateEpochMs <= 0) {
        continue;
      }
      const university = sanitizeUniversity(r.university);
      const major = sanitizeUniversity(r.major);
      const referralCode = sanitizeRefCode(r.referralCode);
      const referredBy = sanitizeRefCode(r.referredBy);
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
        ...referralBonus !== void 0 ? { referralBonus } : {},
        ...referralCount !== void 0 ? { referralCount } : {},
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
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "4kb" }));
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
    if (isRateLimited(writeBuckets, getClientIp(req), 30, 6e4)) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }
    const runId = crypto.randomUUID();
    const issuedAt = Date.now();
    res.json({ runToken: signRunToken(runId, issuedAt) });
  });
  app.get("/api/leaderboard", (req, res) => {
    if (isRateLimited(readBuckets, getClientIp(req), 120, 6e4)) {
      res.status(429).json({ error: "Too many requests" });
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.json({ scores });
  });
  app.post("/api/scores", (req, res) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 20, 6e4)) {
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
    if (!name || !phone || !Number.isFinite(money) || money < 0 || money > 1e6 || !Number.isFinite(waves) || waves < 0 || waves > 100 || !Number.isFinite(orders) || orders < 0 || orders > 1e5 || !isScorePlausible(waves, orders, money)) {
      res.status(400).json({ error: "Score validation failed" });
      return;
    }
    if (IS_PROD && body.runToken === void 0) {
      res.status(403).json({ error: "Missing run token" });
      return;
    }
    if (body.runToken !== void 0 || body.telemetry !== void 0) {
      const tel = body.telemetry;
      if (!tel || typeof tel !== "object") {
        if (IS_PROD && waves >= 4) {
          res.status(403).json({ error: "Missing input telemetry" });
          return;
        }
      } else {
        const untrustedClicks = Number(tel.untrustedClicks ?? 0);
        const minDeltaMs = tel.minDeltaMs === null || tel.minDeltaMs === void 0 ? null : Number(tel.minDeltaMs);
        const maxClicksIn1s = Number(tel.maxClicksIn1s ?? 0);
        const ocSwaps = Number(tel.ocSwaps ?? 0);
        const sub45msClicks = Number(tel.sub45msClicks ?? 0);
        const ocBurstMax = Number(tel.ocBurstMax ?? 0);
        const webdriver = Boolean(tel.webdriver);
        if (webdriver || !Number.isFinite(untrustedClicks) || untrustedClicks > 0 || sub45msClicks >= 6 || ocBurstMax >= 20 || !Number.isFinite(maxClicksIn1s) || maxClicksIn1s > 12 || !Number.isFinite(ocSwaps) || waves >= 3 && ocSwaps > waves * 28) {
          res.status(403).json({ error: "Automated input detected" });
          return;
        }
      }
    }
    if (body.runToken !== void 0) {
      const vt = verifyRunToken(body.runToken);
      if (!vt.ok || !vt.runId || !vt.issuedAt) {
        res.status(403).json({ error: "Invalid run token" });
        return;
      }
      if (usedRunIds.has(vt.runId)) {
        res.status(409).json({ error: "Run token already used" });
        return;
      }
      const elapsedMs = Date.now() - vt.issuedAt;
      if (elapsedMs < Math.max(12e3, waves * 15e3)) {
        res.status(400).json({ error: "Run duration implausible" });
        return;
      }
      usedRunIds.add(vt.runId);
      if (usedRunIds.size > 5e3) {
        const first = usedRunIds.values().next().value;
        if (first) usedRunIds.delete(first);
      }
    }
    const id = isValidId(body.id) ? body.id : crypto.randomUUID();
    if (scores.some((s) => s.id === id)) {
      res.status(409).json({ error: "Score already submitted" });
      return;
    }
    const editSecret = typeof body.editSecret === "string" && body.editSecret.length >= 8 && body.editSecret.length <= 128 ? body.editSecret : null;
    const university = sanitizeUniversity(body.university);
    const major = sanitizeUniversity(body.major);
    const invested = typeof body.invested === "number" && Number.isFinite(body.invested) && body.invested >= 0 && body.invested <= 1e6 ? Math.trunc(body.invested) : 0;
    if (waves >= 4 && invested < 30) {
      res.status(403).json({ error: "Implausible upgrade investment" });
      return;
    }
    const referralCode = sanitizeRefCode(body.referralCode);
    const referredBy = sanitizeRefCode(body.referredBy);
    if (referredBy && referredBy !== referralCode) {
      const alreadyCredited = scores.some(
        (s) => s.phone === phone && s.referredBy === referredBy
      );
      if (!alreadyCredited) {
        const referrerIdx = scores.findIndex((s) => s.referralCode === referredBy && s.phone !== phone);
        if (referrerIdx !== -1) {
          const refScore = scores[referrerIdx];
          const nextBonus = (refScore.referralBonus ?? 0) + REFERRAL_BONUS_POINTS;
          scores[referrerIdx] = {
            ...refScore,
            referralBonus: nextBonus,
            referralCount: (refScore.referralCount ?? 0) + 1,
            score: computeCompositeScore(
              refScore.waves,
              refScore.orders,
              refScore.money,
              refScore.invested ?? 0,
              nextBonus
            )
          };
        }
      }
    }
    const record = {
      id,
      name,
      phone,
      ...university ? { university } : {},
      ...major ? { major } : {},
      ...referralCode ? { referralCode } : {},
      ...referredBy && referredBy !== referralCode ? { referredBy } : {},
      invested,
      score: computeCompositeScore(waves, orders, money, invested, 0),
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
    scores = pruneScores([...scores, record]);
    void scheduleFlush();
    res.status(201).json({ score: record, scores });
  });
  function checkAdminAuth(req, res) {
    const key = String(req.headers["x-admin-key"] || req.query.key || "");
    if (key !== ADMIN_KEY) {
      res.status(401).json({ error: "Unauthorized" });
      return false;
    }
    return true;
  }
  app.get("/api/admin/scores", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const allSorted = sortScores(scores);
    const bestPlayers = deduplicateBestPlayers(allSorted);
    const uniquePhones = new Set(scores.map((s) => s.phone).filter(Boolean));
    const totalReferrals = scores.reduce((acc, s) => acc + (s.referralCount ?? 0), 0);
    res.json({
      scores: bestPlayers,
      allScores: allSorted,
      stats: {
        totalRuns: scores.length,
        uniquePlayers: uniquePhones.size,
        totalReferrals,
        topScore: bestPlayers[0] ? getEntryScore(bestPlayers[0]) : 0
      }
    });
  });
  app.get("/api/admin/export.csv", (req, res) => {
    if (!checkAdminAuth(req, res)) return;
    const includeAll = req.query.all === "1";
    const list = includeAll ? sortScores(scores) : deduplicateBestPlayers(scores);
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["Rank", "Name", "Phone", "University", "Major", "Score", "Money", "Invested", "Waves", "Orders", "Attempts", "ReferralCode", "ReferredBy", "ReferralBonus", "ReferralCount", "DateISO"].join(",");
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
    res.json({ score: target, scores });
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
