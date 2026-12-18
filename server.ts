import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { DEFAULT_CONFIG } from './src/config/gameConfig';
import { createDemandModel } from './src/core/demandModel';
import { computeCompositeScore, getEntryScore } from './src/core/economy';

interface StoredScore {
  id: string;
  name: string;
  phone?: string;
  university?: string;
  major?: string;
  referralCode?: string;
  referredBy?: string;
  referralBonus?: number;
  referralCount?: number;
  money: number;
  waves: number;
  orders: number;
  invested?: number;
  score?: number;
  attempts?: number;
  dateEpochMs: number;
}

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || 'gamein8-admin-2027';
const RUN_HMAC_SECRET = process.env.RUN_HMAC_SECRET || crypto.randomBytes(32).toString('hex');
const demandModel = createDemandModel(DEFAULT_CONFIG);
const usedRunIds = new Set<string>();
const REFERRAL_BONUS_POINTS = 100;
const IS_PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const SCORES_FILE = path.resolve(DATA_DIR, 'scores.json');
const MAX_TOP_SCORES = 150;
const MAX_RECENT_SCORES = 50;
const MAX_TOTAL_SCORES = 200;

// In-memory store + ephemeral edit-secret hashes (never persisted or returned)
let scores: StoredScore[] = [];
const editHashes = new Map<string, string>();

// Simple bounded in-memory rate limiter (no external dependency)
interface RateBucket {
  count: number;
  resetAt: number;
}
const writeBuckets = new Map<string, RateBucket>();
const readBuckets = new Map<string, RateBucket>();

function isRateLimited(
  buckets: Map<string, RateBucket>,
  ip: string,
  limit: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  // Keep map bounded in memory
  if (buckets.size > 2000) {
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

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function sanitizeName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  // Remove control characters & collapse excess whitespace
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 1 || cleaned.length > 32) return null;
  return cleaned;
}

function normalizeDigits(raw: string): string {
  return raw
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

function sanitizeUniversity(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
  return cleaned.length > 0 ? cleaned : undefined;
}

function sanitizeRefCode(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z0-9]{4,16}$/.test(cleaned) ? cleaned : undefined;
}

function sanitizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let compact = normalizeDigits(raw).trim().replace(/[\s\-().]/g, '');
  if (compact.startsWith('+98')) compact = '0' + compact.slice(3);
  else if (compact.startsWith('0098')) compact = '0' + compact.slice(4);
  else if (compact.startsWith('98') && compact.length === 12) compact = '0' + compact.slice(2);
  else if (compact.startsWith('9') && compact.length === 10) compact = '0' + compact;
  if (!/^09[0-9]{9}$/.test(compact)) return null;
  return compact;
}

function isValidId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(raw);
}

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}


function signRunToken(runId: string, issuedAt: number): string {
  const payload = `${runId}.${issuedAt}`;
  const sig = crypto.createHmac('sha256', RUN_HMAC_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyRunToken(token: unknown): { ok: boolean; runId?: string; issuedAt?: number } {
  if (typeof token !== 'string') return { ok: false };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false };
  const [runId, issuedStr, sig] = parts;
  const issuedAt = Number(issuedStr);
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(runId) || !Number.isFinite(issuedAt)) return { ok: false };
  const expected = crypto.createHmac('sha256', RUN_HMAC_SECRET).update(`${runId}.${issuedAt}`).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false };
  return { ok: true, runId, issuedAt };
}

function isScorePlausible(waves: number, orders: number, money: number): boolean {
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
  // Allow 15% tolerance for edge ticks/bonus seconds
  if (orders > Math.ceil(maxOrders * 1.15) + 5) return false;
  if (money > Math.ceil(maxMoney * 1.15) + 50) return false;
  return true;
}

function sortScores(list: StoredScore[]): StoredScore[] {
  return [...list].sort(
    (a, b) =>
      getEntryScore(b) - getEntryScore(a) ||
      b.waves - a.waves ||
      b.money - a.money ||
      a.dateEpochMs - b.dateEpochMs,
  );
}

function deduplicateBestPlayers(list: StoredScore[]): StoredScore[] {
  const sorted = sortScores(list);
  const counts = new Map<string, number>();
  for (const s of sorted) {
    if (s.phone) counts.set(s.phone, (counts.get(s.phone) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const out: StoredScore[] = [];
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

function pruneScores(list: StoredScore[]): StoredScore[] {
  if (list.length <= MAX_TOTAL_SCORES) return sortScores(list);
  const byRank = sortScores(list).slice(0, MAX_TOP_SCORES);
  const kept = new Map<string, StoredScore>();
  for (const s of byRank) kept.set(s.id, s);

  const byDate = [...list].sort((a, b) => b.dateEpochMs - a.dateEpochMs).slice(0, MAX_RECENT_SCORES);
  for (const s of byDate) {
    if (kept.size >= MAX_TOTAL_SCORES) break;
    kept.set(s.id, s);
  }
  return sortScores([...kept.values()]);
}

// Serialized atomic file flush to prevent concurrent write races
let flushQueue: Promise<void> = Promise.resolve();

function scheduleFlush(): Promise<void> {
  flushQueue = flushQueue
    .then(async () => {
      // Confinement check: SCORES_FILE must always remain inside DATA_DIR
      if (!SCORES_FILE.startsWith(DATA_DIR + path.sep)) {
        throw new Error('Invalid scores file path');
      }
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${SCORES_FILE}.${process.pid}.${Date.now()}.tmp`;
      const payload = JSON.stringify(scores);
      await fs.writeFile(tmpPath, payload, 'utf8');
      await fs.rename(tmpPath, SCORES_FILE);
    })
    .catch((err) => {
      console.error('[leaderboard] failed to flush scores.json:', err instanceof Error ? err.message : err);
    });
  return flushQueue;
}

async function loadScoresFromDisk(): Promise<void> {
  try {
    const raw = await fs.readFile(SCORES_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const valid: StoredScore[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const r = item as Record<string, unknown>;
      const name = sanitizeName(r.name);
      const phone = r.phone !== undefined ? sanitizePhone(r.phone) : null;
      if (r.phone !== undefined && !phone) continue;
      if (
        !name ||
        !isValidId(r.id) ||
        typeof r.money !== 'number' ||
        !Number.isInteger(r.money) ||
        r.money < 0 ||
        r.money > 1_000_000 ||
        typeof r.waves !== 'number' ||
        !Number.isInteger(r.waves) ||
        r.waves < 0 ||
        r.waves > 100 ||
        typeof r.orders !== 'number' ||
        !Number.isInteger(r.orders) ||
        r.orders < 0 ||
        r.orders > 100_000 ||
        typeof r.dateEpochMs !== 'number' ||
        !Number.isFinite(r.dateEpochMs) ||
        r.dateEpochMs <= 0
      ) {
        continue;
      }
      const university = sanitizeUniversity(r.university);
      const major = sanitizeUniversity(r.major);
      const referralCode = sanitizeRefCode(r.referralCode);
      const referredBy = sanitizeRefCode(r.referredBy);
      const referralBonus = typeof r.referralBonus === 'number' && Number.isFinite(r.referralBonus) && r.referralBonus > 0 ? Math.trunc(r.referralBonus) : undefined;
      const referralCount = typeof r.referralCount === 'number' && Number.isFinite(r.referralCount) && r.referralCount > 0 ? Math.trunc(r.referralCount) : undefined;
      const invested = typeof r.invested === 'number' && Number.isFinite(r.invested) && r.invested >= 0 ? Math.trunc(r.invested) : undefined;
      const score = typeof r.score === 'number' && Number.isFinite(r.score) && r.score >= 0
        ? Math.trunc(r.score)
        : computeCompositeScore(r.waves, r.orders, r.money, invested ?? 0, referralBonus ?? 0);
      valid.push({
        id: r.id,
        name,
        ...(phone ? { phone } : {}),
        ...(university ? { university } : {}),
        ...(major ? { major } : {}),
        ...(referralCode ? { referralCode } : {}),
        ...(referredBy ? { referredBy } : {}),
        ...(referralBonus !== undefined ? { referralBonus } : {}),
        ...(referralCount !== undefined ? { referralCount } : {}),
        ...(invested !== undefined ? { invested } : {}),
        score,
        money: r.money,
        waves: r.waves,
        orders: r.orders,
        dateEpochMs: r.dateEpochMs,
      });
    }
    scores = pruneScores(valid);
  } catch {
    // Missing or unreadable file on first run starts clean with empty array
    scores = [];
  }
}

async function startServer(): Promise<void> {
  await loadScoresFromDisk();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4kb' }));

  // Health check for Ubuntu systemd / Nginx probes
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, count: scores.length });
  });


  const abuseStrikes = new Map<string, { count: number; resetAt: number }>();
  const abuseBans = new Map<string, number>();
  const ALLOWED_ORIGIN_RE = /^https:\/\/(?:www\.)?gamein8\.(?:com|ir)(?:\/|$)/i;
  const CLI_UA_RE = /(curl|wget|python-requests|python-urllib|httpx|aiohttp|node-fetch|undici|postmanruntime|go-http-client|httpie|libwww-perl|sqlmap|nikto)/i;

  function isIpBanned(ip: string): boolean {
    const until = abuseBans.get(ip);
    if (!until) return false;
    if (Date.now() > until) {
      abuseBans.delete(ip);
      return false;
    }
    return true;
  }

  function recordAbuseStrike(ip: string, reason: string): void {
    const now = Date.now();
    const cur = abuseStrikes.get(ip);
    if (!cur || now > cur.resetAt) {
      abuseStrikes.set(ip, { count: 1, resetAt: now + 10 * 60_000 });
      return;
    }
    cur.count += 1;
    if (cur.count >= 6) {
      abuseBans.set(ip, now + 30 * 60_000);
      abuseStrikes.delete(ip);
      console.warn(`[SECURITY] Temp-banned IP ${ip} for 30m (reason: ${reason})`);
    }
  }

  function requireBrowserRequest(req: Request, res: Response): boolean {
    const ip = getClientIp(req);
    if (isIpBanned(ip)) {
      res.status(429).json({ error: 'Temporarily banned due to abusive requests' });
      return false;
    }
    if (!IS_PROD) return true;
    const ua = String(req.headers['user-agent'] || '');
    const origin = String(req.headers['origin'] || '');
    const referer = String(req.headers['referer'] || '');
    const secFetchSite = String(req.headers['sec-fetch-site'] || '');
    const originOk = ALLOWED_ORIGIN_RE.test(origin) || ALLOWED_ORIGIN_RE.test(referer);
    const fetchSiteOk = !secFetchSite || secFetchSite === 'same-origin';
    if (!ua || CLI_UA_RE.test(ua) || !originOk || !fetchSiteOk) {
      recordAbuseStrike(ip, 'non-browser-request');
      res.status(403).json({ error: 'Browser origin required' });
      return false;
    }
    return true;
  }

  app.post('/api/run/start', (req: Request, res: Response) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 30, 60_000)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    const runId = crypto.randomUUID();
    const issuedAt = Date.now();
    res.json({ runToken: signRunToken(runId, issuedAt) });
  });

  function toPublicScores(list: readonly StoredScore[]): Array<Record<string, unknown>> {
    const sorted = [...list].sort(
      (a, b) =>
        getEntryScore(b) - getEntryScore(a) ||
        b.waves - a.waves ||
        b.money - a.money ||
        a.dateEpochMs - b.dateEpochMs,
    );
    const seen = new Set<string>();
    const out: Array<Record<string, unknown>> = [];
    for (const item of sorted) {
      const phoneKey = item.phone ? hashSecret(item.phone).slice(0, 12) : undefined;
      if (phoneKey) {
        if (seen.has(phoneKey)) continue;
        seen.add(phoneKey);
      }
      const { editSecretHash: _eh, phone: _ph, ...rest } = item;
      out.push({ ...rest, ...(phoneKey ? { phoneHash: phoneKey } : {}) });
    }
    return out;
  }

  // Shared leaderboard read
  app.get('/api/leaderboard', (req: Request, res: Response) => {
    if (isRateLimited(readBuckets, getClientIp(req), 120, 60_000)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ scores: toPublicScores(scores) });
  });

  // Submit a completed run score
  app.post('/api/scores', (req: Request, res: Response) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 20, 60_000)) {
      res.status(429).json({ error: 'Too many submissions' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid payload' });
      return;
    }

    const name = sanitizeName(body.name);
    const phone = sanitizePhone(body.phone);
    const money = typeof body.money === 'number' ? Math.trunc(body.money) : NaN;
    const waves = typeof body.waves === 'number' ? Math.trunc(body.waves) : NaN;
    const orders = typeof body.orders === 'number' ? Math.trunc(body.orders) : NaN;

    if (
      !name ||
      !phone ||
      !Number.isFinite(money) ||
      money < 0 ||
      money > 1_000_000 ||
      !Number.isFinite(waves) ||
      waves < 0 ||
      waves > 100 ||
      !Number.isFinite(orders) ||
      orders < 0 ||
      orders > 100_000 ||
      !isScorePlausible(waves, orders, money)
    ) {
      res.status(400).json({ error: 'Score validation failed' });
      return;
    }

    if (IS_PROD && body.runToken === undefined) {
      res.status(403).json({ error: 'Missing run token' });
      return;
    }

    if (body.runToken !== undefined || body.telemetry !== undefined) {
      const tel = body.telemetry as Record<string, unknown> | undefined;
      if (!tel || typeof tel !== 'object') {
        if (IS_PROD && waves >= 4) {
          res.status(403).json({ error: 'Missing input telemetry' });
          return;
        }
      } else {
        const untrustedClicks = Number(tel.untrustedClicks ?? 0);
        const minDeltaMs = tel.minDeltaMs === null || tel.minDeltaMs === undefined ? null : Number(tel.minDeltaMs);
        const maxClicksIn1s = Number(tel.maxClicksIn1s ?? 0);
        const ocSwaps = Number(tel.ocSwaps ?? 0);
        const sub45msClicks = Number(tel.sub45msClicks ?? 0);
        const ocBurstMax = Number(tel.ocBurstMax ?? 0);
        const webdriver = Boolean(tel.webdriver);
        if (
          webdriver ||
          !Number.isFinite(untrustedClicks) ||
          untrustedClicks >= 8 ||
          !Number.isFinite(ocSwaps) ||
          (waves >= 6 && ocSwaps > waves * 65)
        ) {
          res.status(403).json({ error: 'Automated input detected' });
          return;
        }
      }
    }

    if (body.runToken !== undefined) {
      const vt = verifyRunToken(body.runToken);
      if (!vt.ok || !vt.runId || !vt.issuedAt) {
        res.status(403).json({ error: 'Invalid run token' });
        return;
      }
      if (usedRunIds.has(vt.runId)) {
        res.status(409).json({ error: 'Run token already used' });
        return;
      }
      const elapsedMs = Date.now() - vt.issuedAt;
      // Each wave is at least 15s (baseWaveTime=20s)
      if (elapsedMs < Math.max(10_000, waves * 12_000)) {
        res.status(400).json({ error: 'Run duration implausible' });
        return;
      }
      usedRunIds.add(vt.runId);
      if (usedRunIds.size > 5000) {
        const first = usedRunIds.values().next().value;
        if (first) usedRunIds.delete(first);
      }
    }

    const id = isValidId(body.id) ? body.id : crypto.randomUUID();
    // Avoid duplicate insertion for the same id
    if (scores.some((s) => s.id === id)) {
      res.status(409).json({ error: 'Score already submitted' });
      return;
    }

    const editSecret =
      typeof body.editSecret === 'string' && body.editSecret.length >= 8 && body.editSecret.length <= 128
        ? body.editSecret
        : null;

    const university = sanitizeUniversity(body.university);
    const major = sanitizeUniversity(body.major);
    const invested =
      typeof body.invested === 'number' && Number.isFinite(body.invested) && body.invested >= 0 && body.invested <= 1_000_000
        ? Math.trunc(body.invested)
        : 0;
    if (waves >= 4 && invested < 30) {
      res.status(403).json({ error: 'Implausible upgrade investment' });
      return;
    }
    const referralCode = sanitizeRefCode(body.referralCode);
    const referredBy = sanitizeRefCode(body.referredBy);

    // Credit referrer (+100 pts) once per unique referred phone number
    if (referredBy && referredBy !== referralCode) {
      const alreadyCredited = scores.some(
        (s) => s.phone === phone && s.referredBy === referredBy,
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
              nextBonus,
            ),
          };
        }
      }
    }

    const record: StoredScore = {
      id,
      name,
      phone,
      ...(university ? { university } : {}),
      ...(major ? { major } : {}),
      ...(referralCode ? { referralCode } : {}),
      ...(referredBy && referredBy !== referralCode ? { referredBy } : {}),
      invested,
      score: computeCompositeScore(waves, orders, money, invested, 0),
      money,
      waves,
      orders,
      dateEpochMs: Date.now(),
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


  function checkAdminAuth(req: Request, res: Response): boolean {
    const key = String(req.headers['x-admin-key'] || req.query.key || '');
    if (key !== ADMIN_KEY) {
      res.status(401).json({ error: 'Unauthorized' });
      return false;
    }
    return true;
  }

  app.get('/api/admin/scores', (req: Request, res: Response) => {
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
        topScore: bestPlayers[0] ? getEntryScore(bestPlayers[0]) : 0,
      },
    });
  });

  app.get('/api/admin/export.csv', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const includeAll = req.query.all === '1';
    const list = includeAll ? sortScores(scores) : deduplicateBestPlayers(scores);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Rank', 'Name', 'Phone', 'University', 'Major', 'Score', 'Money', 'Invested', 'Waves', 'Orders', 'Attempts', 'ReferralCode', 'ReferredBy', 'ReferralBonus', 'ReferralCount', 'DateISO'].join(',');
    const rows = list.map((s, idx) =>
      [
        idx + 1,
        esc(s.name),
        esc(s.phone || ''),
        esc(s.university || ''),
        esc(s.major || ''),
        getEntryScore(s),
        s.money,
        s.invested ?? 0,
        s.waves,
        s.orders,
        s.attempts ?? 1,
        esc(s.referralCode || ''),
        esc(s.referredBy || ''),
        s.referralBonus ?? 0,
        s.referralCount ?? 0,
        new Date(s.dateEpochMs).toISOString(),
      ].join(','),
    );
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="gamein8-minigame-scores.csv"');
    res.send('\uFEFF' + [header, ...rows].join('\n'));
  });

  // Allow the submitting player to update their team name on Game Over using their editSecret
  app.patch('/api/scores/:id', (req: Request, res: Response) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 20, 60_000)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }

    const id = req.params.id;
    if (!isValidId(id)) {
      res.status(400).json({ error: 'Invalid score ID' });
      return;
    }

    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid payload' });
      return;
    }

    const name = sanitizeName(body.name);
    const hasPhone = body.phone !== undefined;
    const phone = hasPhone ? sanitizePhone(body.phone) : null;
    const editSecret = typeof body.editSecret === 'string' ? body.editSecret : '';
    const expectedHash = editHashes.get(id);

    if (!name || (hasPhone && !phone)) {
      res.status(400).json({ error: 'Invalid player profile' });
      return;
    }
    if (!expectedHash || !editSecret) {
      res.status(403).json({ error: 'Not authorized to edit this score' });
      return;
    }

    const actualBuf = Buffer.from(hashSecret(editSecret), 'hex');
    const expectedBuf = Buffer.from(expectedHash, 'hex');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      res.status(403).json({ error: 'Not authorized to edit this score' });
      return;
    }

    const target = scores.find((s) => s.id === id);
    if (!target) {
      res.status(404).json({ error: 'Score not found' });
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
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        immutable: true,
        maxAge: '1y',
      }),
    );
    app.use(express.static(distDir, { index: false }));
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`[tomato-paste-factory] listening on http://127.0.0.1:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

void startServer();
