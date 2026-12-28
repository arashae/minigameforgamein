import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { DEFAULT_CONFIG } from './src/config/gameConfig';
import { createDemandModel } from './src/core/demandModel';
import {
  computeCompositeScore,
  getEntryScore,
  REFERRED_BONUS_POINTS,
  REFERRER_BONUS_POINTS,
} from './src/core/economy';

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
  utmSource?: string;
  runDurationMs?: number;
  botTelemetry?: Record<string, unknown>;
  flagReason?: string;
  money: number;
  waves: number;
  orders: number;
  invested?: number;
  score?: number;
  attempts?: number;
  dateEpochMs: number;
}

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || (process.env.NODE_ENV === 'production' ? '' : 'dev-local-admin-key');
if (!ADMIN_KEY || ADMIN_KEY.length < 16) {
  console.error('[security] ADMIN_KEY env var missing or too short (min 16 chars)');
  process.exit(1);
}
const RUN_HMAC_SECRET = process.env.RUN_HMAC_SECRET || crypto.randomBytes(32).toString('hex');
const demandModel = createDemandModel(DEFAULT_CONFIG);
const MAX_WAVES = 300;
const MAX_ORDERS = 500_000;
const MAX_MONEY = 5_000_000;
const MAX_PENDING_RUNS = 500;
const USED_RUNS_TTL_MS = 24 * 60 * 60 * 1000;
const usedRunIds = new Map<string, number>();
const adminAuthBuckets = new Map<string, RateBucket>();
const IS_PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const SCORES_FILE = path.resolve(DATA_DIR, 'scores.json');
const REFERRAL_IDENTITIES_FILE = path.resolve(DATA_DIR, 'referral-identities.json');
const PREREG_FILE = path.resolve(DATA_DIR, 'preregisters.json');
const USED_RUNS_FILE = path.resolve(DATA_DIR, 'used-runs.json');
const UTM_FILE = path.resolve(DATA_DIR, 'utm-sources.json');
const BOARD_META_FILE = path.resolve(DATA_DIR, 'board-meta.json');
const PENDING_RUNS_FILE = path.resolve(DATA_DIR, 'pending-runs.json');

interface PendingRun {
  id: string;
  name: string;
  phone: string;
  university?: string;
  major?: string;
  referralCode?: string;
  referredBy?: string;
  utmSource?: string;
  waves: number;
  orders: number;
  money: number;
  invested: number;
  score: number;
  hasRunToken: boolean;
  runDurationMs?: number;
  telemetry?: Record<string, unknown>;
  rejectCode: string;
  rejectReason: string;
  ip: string;
  dateEpochMs: number;
}
let pendingRuns: PendingRun[] = [];
let pendingFlushQueue: Promise<void> = Promise.resolve();
function schedulePendingFlush(): Promise<void> {
  pendingFlushQueue = pendingFlushQueue
    .then(async () => {
      if (!PENDING_RUNS_FILE.startsWith(DATA_DIR + path.sep)) throw new Error('Invalid pending file path');
      await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
      const tmp = `${PENDING_RUNS_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(pendingRuns, null, 2), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmp, PENDING_RUNS_FILE);
    })
    .catch((err) => console.error('[pending] flush failed:', err instanceof Error ? err.message : err));
  return pendingFlushQueue;
}
async function loadPendingRunsFromDisk(): Promise<void> {
  try {
    const raw = await fs.readFile(PENDING_RUNS_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) pendingRuns = parsed.slice(0, MAX_PENDING_RUNS) as PendingRun[];
  } catch {
    // First run
  }
}
function recordPendingRun(entry: PendingRun): void {
  const existingIdx = pendingRuns.findIndex((p) => p.id === entry.id);
  if (existingIdx !== -1) {
    pendingRuns[existingIdx] = entry;
  } else {
    pendingRuns.unshift(entry);
    if (pendingRuns.length > MAX_PENDING_RUNS) pendingRuns.length = MAX_PENDING_RUNS;
  }
  void schedulePendingFlush();
}
let boardResetAt = 0;
async function loadBoardMetaFromDisk(): Promise<void> {
  try {
    const raw = await fs.readFile(BOARD_META_FILE, 'utf8');
    const parsed = JSON.parse(raw) as { boardResetAt?: unknown };
    if (typeof parsed.boardResetAt === 'number' && Number.isFinite(parsed.boardResetAt)) {
      boardResetAt = parsed.boardResetAt;
    }
  } catch {
    boardResetAt = 0;
  }
}
const DEFAULT_UTM_SOURCE = 'career_fair';
interface UtmSourceConfig {
  slug: string;
  label: string;
  createdAt: number;
}
const SEEDED_UTM_SOURCES: UtmSourceConfig[] = [
  { slug: 'sms_1', label: 'پیامک ۱', createdAt: Date.now() },
  { slug: 'sms_2', label: 'پیامک ۲', createdAt: Date.now() },
  { slug: 'telegram', label: 'تلگرام', createdAt: Date.now() },
  { slug: 'career_fair', label: 'نمایشگاه کار', createdAt: Date.now() },
];
let utmSources: UtmSourceConfig[] = [];
let utmFlushQueue: Promise<void> = Promise.resolve();
function sanitizeUtmSource(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  return cleaned.length >= 1 ? cleaned : undefined;
}
function scheduleUtmFlush(): Promise<void> {
  utmFlushQueue = utmFlushQueue
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
      const tmpPath = `${UTM_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(utmSources), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmpPath, UTM_FILE);
    })
    .catch((err) => {
      console.error('[utm] failed to flush:', err instanceof Error ? err.message : err);
    });
  return utmFlushQueue;
}
async function loadUtmSourcesFromDisk(): Promise<void> {
  try {
    const raw = await fs.readFile(UTM_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      utmSources = parsed.filter(
        (u): u is UtmSourceConfig =>
          !!u && typeof u === 'object' &&
          typeof (u as UtmSourceConfig).slug === 'string' &&
          typeof (u as UtmSourceConfig).label === 'string' &&
          typeof (u as UtmSourceConfig).createdAt === 'number',
      );
    }
  } catch {
    utmSources = [];
  }
  // Ensure the 4 default sources exist on first boot
  if (utmSources.length === 0) {
    utmSources = [...SEEDED_UTM_SOURCES];
    void scheduleUtmFlush();
  }
}

interface PreregisterRecord {
  id: string;
  name: string;
  phone: string;
  university: string;
  major: string;
  utmSource?: string;
  dateEpochMs: number;
}
let preregisters: PreregisterRecord[] = [];
let preregFlushQueue: Promise<void> = Promise.resolve();

function schedulePreregFlush(): Promise<void> {
  preregFlushQueue = preregFlushQueue
    .then(async () => {
      if (!PREREG_FILE.startsWith(DATA_DIR + path.sep)) throw new Error('Invalid preregister file path');
      await fs.mkdir(DATA_DIR, { recursive: true });
      const tmpPath = `${PREREG_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(preregisters), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmpPath, PREREG_FILE);
    })
    .catch((err) => {
      console.error('[preregister] failed to flush:', err instanceof Error ? err.message : err);
    });
  return preregFlushQueue;
}

async function loadPreregistersFromDisk(): Promise<void> {
  try {
    const raw = await fs.readFile(PREREG_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    preregisters = parsed.filter(
      (r): r is PreregisterRecord =>
        !!r && typeof r === 'object' &&
        typeof (r as PreregisterRecord).name === 'string' &&
        typeof (r as PreregisterRecord).phone === 'string' &&
        typeof (r as PreregisterRecord).university === 'string' &&
        typeof (r as PreregisterRecord).major === 'string' &&
        typeof (r as PreregisterRecord).dateEpochMs === 'number',
    );
  } catch {
    preregisters = [];
  }
}
// Referral identities: who a referral code belongs to, registered when a
// player copies their invite link (or submits a score), so a referred player
// can be shown who referred them before the referrer has any score on file.
interface ReferralIdentity {
  code: string;
  name: string;
  phone: string;
  dateEpochMs: number;
}
const MAX_REFERRAL_IDENTITIES = 5000;
let referralIdentities: ReferralIdentity[] = [];
let referralIdentityFlushQueue: Promise<void> = Promise.resolve();

// Must match deriveReferralCode in src/ports/scoreStore.ts.
function deriveReferralCode(phone: string): string | null {
  if (!/^09[0-9]{9}$/.test(phone)) return null;
  let hash = 0x811c9dc5;
  for (let i = 0; i < phone.length; i++) {
    hash ^= phone.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return 'G8' + ((hash >>> 0) % 36 ** 6).toString(36).toUpperCase().padStart(6, '0');
}

// Pre-2026 derivation, kept so invite links and score records created with
// the old codes still resolve and credit the same player.
function deriveLegacyReferralCode(phone: string): string | null {
  if (!/^09[0-9]{9}$/.test(phone)) return null;
  let hash = 0;
  for (let i = 0; i < phone.length; i++) {
    hash = (hash * 31 + phone.charCodeAt(i)) >>> 0;
  }
  return 'G8' + hash.toString(36).toUpperCase().padStart(5, '0').slice(0, 5);
}

function isOwnReferralCode(code: string, phone: string): boolean {
  return code === deriveReferralCode(phone) || code === deriveLegacyReferralCode(phone);
}

function scheduleReferralIdentityFlush(): Promise<void> {
  referralIdentityFlushQueue = referralIdentityFlushQueue
    .then(async () => {
      if (!REFERRAL_IDENTITIES_FILE.startsWith(DATA_DIR + path.sep)) {
        throw new Error('Invalid referral identities file path');
      }
      await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
      const tmpPath = `${REFERRAL_IDENTITIES_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify(referralIdentities), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmpPath, REFERRAL_IDENTITIES_FILE);
    })
    .catch((err) => {
      console.error('[referral] failed to flush identities:', err instanceof Error ? err.message : err);
    });
  return referralIdentityFlushQueue;
}

async function loadReferralIdentitiesFromDisk(): Promise<void> {
  try {
    const raw = await fs.readFile(REFERRAL_IDENTITIES_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    referralIdentities = parsed
      .filter(
        (r): r is ReferralIdentity =>
          !!r && typeof r === 'object' &&
          typeof (r as ReferralIdentity).code === 'string' &&
          typeof (r as ReferralIdentity).name === 'string' &&
          typeof (r as ReferralIdentity).phone === 'string' &&
          typeof (r as ReferralIdentity).dateEpochMs === 'number',
      )
      .slice(-MAX_REFERRAL_IDENTITIES);
  } catch {
    referralIdentities = [];
  }
}

function upsertReferralIdentity(code: string, name: string, phone: string): void {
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
    // A code collision between two phones keeps the first identity.
    return;
  } else {
    referralIdentities.push({ code, name, phone, dateEpochMs: Date.now() });
    if (referralIdentities.length > MAX_REFERRAL_IDENTITIES) {
      referralIdentities = referralIdentities.slice(-MAX_REFERRAL_IDENTITIES);
    }
  }
  void scheduleReferralIdentityFlush();
}

let usedRunsFlushQueue: Promise<void> = Promise.resolve();
function pruneUsedRuns(now = Date.now()): void {
  for (const [id, exp] of usedRunIds) {
    if (exp <= now) usedRunIds.delete(id);
  }
  if (usedRunIds.size > 5000) {
    const keys = [...usedRunIds.keys()].slice(0, usedRunIds.size - 5000);
    for (const k of keys) usedRunIds.delete(k);
  }
}
function scheduleUsedRunsFlush(): Promise<void> {
  usedRunsFlushQueue = usedRunsFlushQueue
    .then(async () => {
      pruneUsedRuns();
      await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
      const tmpPath = `${USED_RUNS_FILE}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmpPath, JSON.stringify([...usedRunIds.entries()]), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(tmpPath, USED_RUNS_FILE);
    })
    .catch((err) => {
      console.error('[security] failed to flush used-runs.json:', err instanceof Error ? err.message : err);
    });
  return usedRunsFlushQueue;
}
async function loadUsedRunsFromDisk(): Promise<void> {
  try {
    const raw = await fs.readFile(USED_RUNS_FILE, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    for (const entry of parsed) {
      if (Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number' && entry[1] > now) {
        usedRunIds.set(entry[0], entry[1]);
      }
    }
  } catch {
    // First run
  }
}

const MAX_TOP_SCORES = 10000;
const MAX_RECENT_SCORES = 5000;
const MAX_TOTAL_SCORES = 15000;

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

function getRunCeilings(waves: number): { maxOrders: number; maxMoney: number } {
  let maxOrders = 0;
  let maxMoney = DEFAULT_CONFIG.startMoney + 20;
  const playedWaves = waves + 1;
  for (let w = 1; w <= playedWaves; w++) {
    // DemandModel assumes batch=1; real runs can boost output up to bufferCap via Output Tokens.
    const batchMult = w < 12 ? 1 : Math.min(DEFAULT_CONFIG.bufferCap, 1 + (w - 12) / 20);
    const mc = Math.ceil(demandModel.getMaxCans(w) * batchMult);
    const q = demandModel.getQuota(w);
    maxOrders += mc;
    maxMoney += DEFAULT_CONFIG.reward * Math.min(mc, q) + DEFAULT_CONFIG.extraReward * Math.max(0, mc - q);
  }
  return {
    maxOrders: Math.ceil(maxOrders * 1.25) + 5,
    maxMoney: Math.ceil(maxMoney * 1.25) + 50,
  };
}

function isScorePlausible(waves: number, orders: number, money: number, invested = 0): boolean {
  if (waves < 0 || waves > MAX_WAVES) return false;
  const { maxOrders, maxMoney } = getRunCeilings(waves);
  if (orders > maxOrders) return false;
  if (money > maxMoney) return false;
  if (invested < 0 || invested > maxMoney || money + invested > maxMoney) return false;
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

// --- Referral accounting -------------------------------------------------
// A referral "use" is counted once per referred phone number, credited to
// the first referrer code that phone ever submitted with, and only once that
// referred player has submitted a score. Bonuses are never added to a run in
// progress or to existing records: the referrer earns REFERRER_BONUS_POINTS
// (2 waves) per use and the referred player earns REFERRED_BONUS_POINTS
// (1 wave), both added to every new score submission they make.
const MAX_COUNTED_REFERRALS = 3;
const MIN_REFERRED_WAVES = 2;

function firstReferredByByPhone(): Map<string, string> {
  const first = new Map<string, { code: string; dateEpochMs: number }>();
  for (const s of scores) {
    if (!s.phone || !s.referredBy) continue;
    const cur = first.get(s.phone);
    if (!cur || s.dateEpochMs < cur.dateEpochMs) {
      first.set(s.phone, { code: s.referredBy, dateEpochMs: s.dateEpochMs });
    }
  }
  return new Map([...first.entries()].map(([phone, v]) => [phone, v.code]));
}

function phonesMeetingReferralMinWave(): Set<string> {
  const qualified = new Set<string>();
  for (const s of scores) {
    if (s.phone && s.waves >= MIN_REFERRED_WAVES) qualified.add(s.phone);
  }
  return qualified;
}

function referralUseCount(code: string): number {
  const qualified = phonesMeetingReferralMinWave();
  let uses = 0;
  for (const [phone, referredBy] of firstReferredByByPhone()) {
    if (referredBy === code && !isOwnReferralCode(code, phone) && qualified.has(phone)) uses += 1;
  }
  return uses;
}

// Uses credited to a player across both their current and legacy codes.
function referralUseCountForPhone(phone: string): number {
  const current = deriveReferralCode(phone);
  const legacy = deriveLegacyReferralCode(phone);
  return (current ? referralUseCount(current) : 0) + (legacy && legacy !== current ? referralUseCount(legacy) : 0);
}

function identityForCode(code: string): ReferralIdentity | undefined {
  return referralIdentities.find((r) => r.code === code || isOwnReferralCode(code, r.phone));
}

function referrerNameForCode(code: string): string | null {
  const identity = identityForCode(code);
  if (identity) return identity.name;
  let latest: StoredScore | null = null;
  for (const s of scores) {
    if (s.referralCode !== code && !(s.phone && isOwnReferralCode(code, s.phone))) continue;
    if (!latest || s.dateEpochMs > latest.dateEpochMs) latest = s;
  }
  return latest?.name ?? null;
}

// A referred player's bonus only applies when the code belongs to a real,
// different player: a registered identity or an existing score record.
function isKnownReferrer(code: string, excludePhone: string): boolean {
  if (referralIdentities.some((r) => r.phone !== excludePhone && (r.code === code || isOwnReferralCode(code, r.phone)))) return true;
  return scores.some(
    (s) => s.phone !== excludePhone && (s.referralCode === code || (s.phone ? isOwnReferralCode(code, s.phone) : false)),
  );
}

function referralStatus(code: string) {
  const identity = identityForCode(code);
  const uses = identity ? referralUseCountForPhone(identity.phone) : referralUseCount(code);
  const referrerName = referrerNameForCode(code);
  return {
    code,
    known: referrerName !== null,
    referrerName,
    uses,
    referrerBonusPoints: uses * REFERRER_BONUS_POINTS,
    referredBonusPoints: REFERRED_BONUS_POINTS,
  };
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
      await fs.writeFile(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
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
        r.money > MAX_MONEY ||
        typeof r.waves !== 'number' ||
        !Number.isInteger(r.waves) ||
        r.waves < 0 ||
        r.waves > MAX_WAVES ||
        typeof r.orders !== 'number' ||
        !Number.isInteger(r.orders) ||
        r.orders < 0 ||
        r.orders > MAX_ORDERS ||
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
      const utmSource = sanitizeUtmSource(r.utmSource);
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
        ...(utmSource ? { utmSource } : {}),
        ...(referralBonus !== undefined ? { referralBonus } : {}),
        ...(referralCount !== undefined ? { referralCount } : {}),
        ...(typeof r.runDurationMs === 'number' && Number.isFinite(r.runDurationMs) && r.runDurationMs >= 0 ? { runDurationMs: Math.trunc(r.runDurationMs) } : {}),
        ...(r.botTelemetry && typeof r.botTelemetry === 'object' && !Array.isArray(r.botTelemetry) ? { botTelemetry: r.botTelemetry as Record<string, unknown> } : {}),
        ...(typeof r.flagReason === 'string' && r.flagReason.length > 0 ? { flagReason: r.flagReason.slice(0, 120) } : {}),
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
  await loadReferralIdentitiesFromDisk();
  await loadPreregistersFromDisk();
  await loadUsedRunsFromDisk();
  await loadUtmSourcesFromDisk();
  await loadBoardMetaFromDisk();
  await loadPendingRunsFromDisk();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4kb' }));
  app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Invalid JSON' });
      return;
    }
    next(err);
  });

  // Health check for Ubuntu systemd / Nginx probes
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, count: scores.length });
  });


  const abuseStrikes = new Map<string, { count: number; resetAt: number }>();
  const abuseBans = new Map<string, number>();
  const ALLOWED_ORIGIN_RE = /^https:\/\/(?:www\.)?gamein8\.(?:com|ir)(?:\/|$)/i;
  const ALLOWED_REFERER_RE = /^https:\/\/(?:www\.)?gamein8\.(?:com|ir)\/minigame(?:\/|\?|$)/i;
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
    const originOk = ALLOWED_ORIGIN_RE.test(origin) || ALLOWED_REFERER_RE.test(referer);
    const fetchSiteOk = !secFetchSite || secFetchSite === 'same-origin';
    if (CLI_UA_RE.test(ua)) {
      abuseBans.set(ip, Date.now() + 30 * 60_000);
      console.warn(`[SECURITY] Immediately banned CLI UA IP ${ip} for 30m: ${ua.slice(0, 60)}`);
      res.status(403).json({ error: 'Browser origin required' });
      return false;
    }
    if (!ua || !originOk || !fetchSiteOk) {
      recordAbuseStrike(ip, 'non-browser-request');
      res.status(403).json({ error: 'Browser origin required' });
      return false;
    }
    return true;
  }

  app.post('/api/run/start', (req: Request, res: Response) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 90, 60_000)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    const runId = crypto.randomUUID();
    const issuedAt = Date.now();
    res.json({ runToken: signRunToken(runId, issuedAt) });
  });

  function toPublicScore(item: StoredScore): Record<string, unknown> {
    const phoneKey = item.phone ? hashSecret(item.phone).slice(0, 12) : undefined;
    const { phone: _ph, botTelemetry: _bt, flagReason: _fr, runDurationMs: _rd, ...rest } = item;
    return { ...rest, ...(phoneKey ? { phoneHash: phoneKey } : {}) };
  }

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
      out.push(toPublicScore(item));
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
    res.json({ scores: toPublicScores(scores), ...(boardResetAt > 0 ? { boardResetAt } : {}) });
  });

  // Referral status for the start page: who a code belongs to, how many
  // referred players have submitted a score with it, and the bonus points
  // that will be added to new score submissions.
  app.get('/api/referral/:code', (req: Request, res: Response) => {
    if (isRateLimited(readBuckets, getClientIp(req), 120, 60_000)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    const code = sanitizeRefCode(req.params.code);
    if (!code) {
      res.status(400).json({ error: 'Invalid referral code' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(referralStatus(code));
  });

  // Register who an invite code belongs to when a player copies their link,
  // so referred players can see the referrer's name right away. The code
  // must be the one derived from the phone number.
  app.post('/api/referral/register', (req: Request, res: Response) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 20, 60_000)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid payload' });
      return;
    }
    const name = sanitizeName(body.name);
    const phone = sanitizePhone(body.phone);
    const code = sanitizeRefCode(body.code);
    if (!name || !phone || !code || !isOwnReferralCode(code, phone)) {
      res.status(400).json({ error: 'Invalid referral identity' });
      return;
    }
    upsertReferralIdentity(code, name, phone);
    res.json(referralStatus(code));
  });

  // Submit a completed run score
  app.post('/api/scores', (req: Request, res: Response) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 45, 60_000)) {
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

    if (!name || !phone || !Number.isFinite(money) || money < 0 || !Number.isFinite(waves) || waves < 0 || !Number.isFinite(orders) || orders < 0) {
      res.status(400).json({ error: 'Score validation failed', code: 'VALIDATION_FAILED' });
      return;
    }

    const id = isValidId(body.id) ? body.id : crypto.randomUUID();
    // Idempotent retry: return 200 OK with the already-saved score instead of 409
    const existingScore = scores.find((s) => s.id === id);
    if (existingScore) {
      res.status(200).json({ score: toPublicScore(existingScore), scores: toPublicScores(scores), alreadySaved: true });
      return;
    }

    const university = sanitizeUniversity(body.university);
    const major = sanitizeUniversity(body.major);
    const rawInvested = body.invested === undefined ? 0 : body.invested;
    const invested =
      typeof rawInvested === 'number' && Number.isFinite(rawInvested) && rawInvested >= 0
        ? Math.trunc(rawInvested)
        : 0;
    const safeTel = body.telemetry && typeof body.telemetry === 'object'
      ? (body.telemetry as Record<string, unknown>)
      : undefined;
    const referralCodePreview = sanitizeRefCode(body.referralCode);
    const submittedReferredByPreview = sanitizeRefCode(body.referredBy);
    const utmSourcePreview = sanitizeUtmSource(body.utmSource) || DEFAULT_UTM_SOURCE;
    const queuePending = (rejectCode: string, rejectReason: string, runDurationMs?: number) => {
      recordPendingRun({
        id,
        name,
        phone,
        ...(university ? { university } : {}),
        ...(major ? { major } : {}),
        ...(referralCodePreview ? { referralCode: referralCodePreview } : {}),
        ...(submittedReferredByPreview ? { referredBy: submittedReferredByPreview } : {}),
        utmSource: utmSourcePreview,
        waves,
        orders,
        money,
        invested,
        score: computeCompositeScore(waves, orders, money, invested, 0),
        hasRunToken: body.runToken !== undefined,
        ...(runDurationMs !== undefined ? { runDurationMs } : {}),
        ...(safeTel ? { telemetry: safeTel } : {}),
        rejectCode,
        rejectReason,
        ip: getClientIp(req),
        dateEpochMs: Date.now(),
      });
    };

    if (
      money > MAX_MONEY ||
      waves > MAX_WAVES ||
      orders > MAX_ORDERS ||
      !isScorePlausible(waves, orders, money)
    ) {
      const c = waves <= MAX_WAVES ? getRunCeilings(waves) : null;
      console.warn('[scores] rejected(base):', { waves, orders, money, maxOrders: c?.maxOrders, maxMoney: c?.maxMoney });
      queuePending('VALIDATION_FAILED', `ceiling waves=${waves} orders=${orders}/${c?.maxOrders ?? 'cap'} money=${money}/${c?.maxMoney ?? 'cap'}`);
      res.status(400).json({ error: 'Score validation failed', code: 'VALIDATION_FAILED', savedForReview: true });
      return;
    }

    if (IS_PROD && body.runToken === undefined) {
      queuePending('RUN_TOKEN_MISSING', 'Missing run token (likely offline at run start)');
      res.status(403).json({ error: 'Missing run token', code: 'RUN_TOKEN_MISSING', savedForReview: true });
      return;
    }

    if (body.runToken !== undefined || body.telemetry !== undefined) {
      if (!safeTel) {
        if (IS_PROD && waves >= 4) {
          queuePending('MISSING_TELEMETRY', 'Missing input telemetry');
          res.status(403).json({ error: 'Missing input telemetry', code: 'MISSING_TELEMETRY', savedForReview: true });
          return;
        }
      } else {
        const untrustedClicks = Number(safeTel.untrustedClicks ?? 0);
        const minDeltaMs = safeTel.minDeltaMs === null || safeTel.minDeltaMs === undefined ? null : Number(safeTel.minDeltaMs);
        const maxClicksIn1s = Number(safeTel.maxClicksIn1s ?? 0);
        const ocSwaps = Number(safeTel.ocSwaps ?? 0);
        const sub45msClicks = Number(safeTel.sub45msClicks ?? 0);
        const ocBurstMax = Number(safeTel.ocBurstMax ?? 0);
        const webdriver = Boolean(safeTel.webdriver);
        const totalClicks = Number(safeTel.totalClicks ?? 0);
        const hardBot =
          webdriver ||
          !Number.isFinite(untrustedClicks) ||
          untrustedClicks >= 8 ||
          (waves >= 8 && untrustedClicks >= 3) ||
          !Number.isFinite(ocSwaps) ||
          (Number.isFinite(sub45msClicks) && (sub45msClicks >= 100 || (sub45msClicks >= 25 && untrustedClicks >= 2))) ||
          (Number.isFinite(maxClicksIn1s) && maxClicksIn1s >= 22) ||
          (Number.isFinite(ocBurstMax) && ocBurstMax >= 35) ||
          (waves >= 8 && Number.isFinite(totalClicks) && totalClicks < waves) ||
          (waves >= 15 && (!Number.isFinite(totalClicks) || totalClicks < waves * 3)) ||
          (waves >= 15 && ocSwaps < waves * 1.5) ||
          (waves >= 20 && orders > waves * 320) ||
          (waves >= 6 && ocSwaps > waves * 65);
        if (hardBot) {
          queuePending('BOT_DETECTED', `wd=${webdriver} untrusted=${untrustedClicks} sub45=${sub45msClicks} c1s=${maxClicksIn1s} burst=${ocBurstMax} swaps=${ocSwaps}`);
          res.status(403).json({
            error: 'Automated input or AI tool detected. Please play manually without automation.',
            code: 'BOT_DETECTED',
            savedForReview: true,
          });
          return;
        }
        const flags: string[] = [];
        if (waves >= 30) flags.push('high_wave');
        if (Number.isFinite(sub45msClicks) && sub45msClicks >= 8) flags.push('fast_clicks');
        if (Number.isFinite(maxClicksIn1s) && maxClicksIn1s >= 15) flags.push('burst_clicks');
        if (waves >= 6 && ocSwaps > waves * 45) flags.push('high_oc_swaps');
        (req as Request & { _botMeta?: { tel: Record<string, unknown>; flagReason?: string } })._botMeta = {
          tel: {
            totalClicks: Number.isFinite(totalClicks) ? Math.trunc(totalClicks) : 0,
            untrustedClicks: Math.trunc(untrustedClicks),
            sub45msClicks: Number.isFinite(sub45msClicks) ? Math.trunc(sub45msClicks) : 0,
            maxClicksIn1s: Number.isFinite(maxClicksIn1s) ? Math.trunc(maxClicksIn1s) : 0,
            ocBurstMax: Number.isFinite(ocBurstMax) ? Math.trunc(ocBurstMax) : 0,
            ocSwaps: Math.trunc(ocSwaps),
            minDeltaMs: minDeltaMs !== null && Number.isFinite(minDeltaMs) ? Math.trunc(minDeltaMs) : null,
          },
          ...(flags.length > 0 ? { flagReason: flags.join(',') } : {}),
        };
      }
    }

    let pendingRunTokenToConsume: { runId: string; expiresAt: number } | null = null;
    if (body.runToken !== undefined) {
      const vt = verifyRunToken(body.runToken);
      if (!vt.ok || !vt.runId || !vt.issuedAt) {
        queuePending('RUN_TOKEN_INVALID', 'Invalid or rotated run token signature');
        res.status(403).json({ error: 'Invalid run token', code: 'RUN_TOKEN_INVALID', savedForReview: true });
        return;
      }
      pruneUsedRuns();
      if (usedRunIds.has(vt.runId)) {
        res.status(409).json({ error: 'Run token already used', code: 'RUN_TOKEN_REUSED' });
        return;
      }
      const nowMs = Date.now();
      const elapsedMs = nowMs - vt.issuedAt;
      if (elapsedMs > USED_RUNS_TTL_MS || elapsedMs < Math.max(10_000, waves * (waves >= 10 ? 22_000 : 12_000))) {
        queuePending('RUN_DURATION_IMPLAUSIBLE', `elapsedMs=${elapsedMs} waves=${waves}`, elapsedMs);
        res.status(400).json({ error: 'Run duration implausible', code: 'RUN_DURATION_IMPLAUSIBLE', savedForReview: true });
        return;
      }
      (req as Request & { _runDurationMs?: number })._runDurationMs = elapsedMs;
      pendingRunTokenToConsume = { runId: vt.runId, expiresAt: vt.issuedAt + USED_RUNS_TTL_MS };
    }

    const editSecret =
      typeof body.editSecret === 'string' && body.editSecret.length >= 8 && body.editSecret.length <= 128
        ? body.editSecret
        : null;

    if (!Number.isFinite(invested) || !isScorePlausible(waves, orders, money, invested)) {
      const c = getRunCeilings(waves);
      console.warn('[scores] rejected(invested):', { waves, orders, money, invested, maxOrders: c.maxOrders, maxMoney: c.maxMoney });
      queuePending('VALIDATION_FAILED', `invested=${invested} money=${money} maxMoney=${c.maxMoney}`);
      res.status(400).json({ error: 'Score validation failed', code: 'VALIDATION_FAILED', savedForReview: true });
      return;
    }
    if (waves >= 8 && invested < 30) {
      queuePending('IMPLAUSIBLE_INVESTMENT', `waves=${waves} invested=${invested}`);
      res.status(403).json({ error: 'Implausible upgrade investment', code: 'IMPLAUSIBLE_INVESTMENT', savedForReview: true });
      return;
    }
    const referralCode = sanitizeRefCode(body.referralCode);
    const submittedReferredBy = sanitizeRefCode(body.referredBy);
    const utmSource = sanitizeUtmSource(body.utmSource) || DEFAULT_UTM_SOURCE;

    // Referral bonuses apply to new submissions only, never to a run in
    // progress or to existing records. A phone is credited to the first
    // referrer code it ever submitted with; switching links later does not
    // move or duplicate the credit.
    const priorReferredBy = firstReferredByByPhone().get(phone);
    const referredBy =
      priorReferredBy ??
      (submittedReferredBy && submittedReferredBy !== referralCode && !isOwnReferralCode(submittedReferredBy, phone)
        ? submittedReferredBy
        : undefined);
    // Referred player: +1 wave, once their referrer is a known player.
    const referredBonus =
      referredBy && isKnownReferrer(referredBy, phone) ? REFERRED_BONUS_POINTS : 0;
    // Referrer: +2 waves per referred player who has submitted a score,
    // counting uses of both their current and legacy invite codes.
    const referralCount = referralCode ? referralUseCountForPhone(phone) : 0;
    const referralBonus = Math.min(referralCount, MAX_COUNTED_REFERRALS) * REFERRER_BONUS_POINTS + referredBonus;

    const record: StoredScore = {
      id,
      name,
      phone,
      ...(university ? { university } : {}),
      ...(major ? { major } : {}),
      ...(referralCode ? { referralCode } : {}),
      ...(referredBy ? { referredBy } : {}),
      ...(referralBonus > 0 ? { referralBonus } : {}),
      ...(referralCount > 0 ? { referralCount } : {}),
      utmSource,
      ...((req as Request & { _runDurationMs?: number })._runDurationMs !== undefined
        ? { runDurationMs: (req as Request & { _runDurationMs?: number })._runDurationMs }
        : {}),
      ...((req as Request & { _botMeta?: { tel: Record<string, unknown>; flagReason?: string } })._botMeta
        ? {
            botTelemetry: (req as Request & { _botMeta?: { tel: Record<string, unknown>; flagReason?: string } })._botMeta!.tel,
            ...((req as Request & { _botMeta?: { tel: Record<string, unknown>; flagReason?: string } })._botMeta!.flagReason
              ? { flagReason: (req as Request & { _botMeta?: { tel: Record<string, unknown>; flagReason?: string } })._botMeta!.flagReason }
              : {}),
          }
        : waves >= 30
          ? { flagReason: 'high_wave' }
          : {}),
      invested,
      score: computeCompositeScore(waves, orders, money, invested, referralBonus),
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


  function checkAdminAuth(req: Request, res: Response): boolean {
    const ip = getClientIp(req);
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const key = String(req.headers['x-admin-key'] || bearer || '');
    const a = Buffer.from(key);
    const b = Buffer.from(ADMIN_KEY);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      if (isRateLimited(adminAuthBuckets, ip, 12, 60_000)) {
        res.status(429).json({ error: 'Too many auth attempts' });
        return false;
      }
      res.status(401).json({ error: 'Unauthorized' });
      return false;
    }
    return true;
  }

  // Public exhibition pre-registration
  app.post('/api/preregister', (req: Request, res: Response) => {
    if (!requireBrowserRequest(req, res)) return;
    if (isRateLimited(writeBuckets, getClientIp(req), 20, 60_000)) {
      res.status(429).json({ error: 'تعداد درخواست‌ها زیاد است، کمی صبر کنید.' });
      return;
    }
    const body = req.body as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'اطلاعات نامعتبر است.' });
      return;
    }
    const name = sanitizeName(body.name);
    const phone = sanitizePhone(body.phone);
    const university = sanitizeUniversity(body.university);
    const major = sanitizeUniversity(body.major);
    const utmSource = sanitizeUtmSource(body.utmSource) || DEFAULT_UTM_SOURCE;
    if (!name) {
      res.status(400).json({ error: 'لطفاً نام و نام خانوادگی معتبر وارد کنید.' });
      return;
    }
    if (!phone) {
      res.status(400).json({ error: 'لطفاً شماره موبایل معتبر وارد کنید (مثلاً 09123456789).' });
      return;
    }
    if (!university || !major) {
      res.status(400).json({ error: 'لطفاً دانشگاه و رشته خود را وارد کنید.' });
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
      dateEpochMs: Date.now(),
    });
    void schedulePreregFlush();
    res.status(201).json({ ok: true, updated: false });
  });

  function buildUtmStats() {
    const map = new Map<string, { slug: string; label: string; createdAt?: number; configured: boolean; runs: number; phones: Set<string>; preregisters: number }>();
    for (const cfg of utmSources) {
      map.set(cfg.slug, { slug: cfg.slug, label: cfg.label, createdAt: cfg.createdAt, configured: true, runs: 0, phones: new Set(), preregisters: 0 });
    }
    for (const s of scores) {
      const key = s.utmSource || DEFAULT_UTM_SOURCE;
      let entry = map.get(key);
      if (!entry) {
        entry = { slug: key, label: key === DEFAULT_UTM_SOURCE ? 'نمایشگاه کار' : key, configured: false, runs: 0, phones: new Set(), preregisters: 0 };
        map.set(key, entry);
      }
      entry.runs += 1;
      if (s.phone) entry.phones.add(s.phone);
    }
    for (const p of preregisters) {
      const key = p.utmSource || DEFAULT_UTM_SOURCE;
      let entry = map.get(key);
      if (!entry) {
        entry = { slug: key, label: key === DEFAULT_UTM_SOURCE ? 'نمایشگاه کار' : key, configured: false, runs: 0, phones: new Set(), preregisters: 0 };
        map.set(key, entry);
      }
      entry.preregisters += 1;
    }
    return [...map.values()]
      .map((e) => ({
        slug: e.slug,
        label: e.label,
        ...(e.createdAt ? { createdAt: e.createdAt } : {}),
        configured: e.configured,
        runs: e.runs,
        uniquePlayers: e.phones.size,
        preregisters: e.preregisters,
      }))
      .sort((a, b) => Number(b.configured) - Number(a.configured) || (b.preregisters + b.runs) - (a.preregisters + a.runs) || a.slug.localeCompare(b.slug));
  }

  app.get('/api/admin/utm', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    res.json({ sources: buildUtmStats() });
  });

  app.post('/api/admin/utm', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const body = req.body as Record<string, unknown> | null;
    const slug = sanitizeUtmSource(body?.slug);
    if (!slug || slug.length < 2) {
      res.status(400).json({ error: 'Invalid UTM slug (use 2-40 chars: a-z, 0-9, -, _)' });
      return;
    }
    const label = sanitizeName(body?.label) || slug;
    const existing = utmSources.find((u) => u.slug === slug);
    if (existing) {
      existing.label = label;
    } else {
      if (utmSources.length >= 200) {
        res.status(400).json({ error: 'Max 200 UTM sources reached' });
        return;
      }
      utmSources.push({ slug, label, createdAt: Date.now() });
    }
    void scheduleUtmFlush();
    res.status(existing ? 200 : 201).json({ sources: buildUtmStats() });
  });

  app.delete('/api/admin/utm/:slug', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const slug = sanitizeUtmSource(req.params.slug);
    if (!slug) {
      res.status(400).json({ error: 'Invalid UTM slug' });
      return;
    }
    utmSources = utmSources.filter((u) => u.slug !== slug);
    void scheduleUtmFlush();
    res.json({ sources: buildUtmStats() });
  });

  app.get('/api/admin/preregisters', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    res.json({ count: preregisters.length, items: [...preregisters].sort((a, b) => b.dateEpochMs - a.dateEpochMs) });
  });

  app.get('/api/admin/preregisters.csv', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Name', 'Phone', 'University', 'Major', 'UTMSource', 'DateISO'].join(',');
    const rows = [...preregisters]
      .sort((a, b) => b.dateEpochMs - a.dateEpochMs)
      .map((r) => [esc(r.name), esc(r.phone), esc(r.university), esc(r.major), esc(r.utmSource || DEFAULT_UTM_SOURCE), new Date(r.dateEpochMs).toISOString()].join(','));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="gamein8-preregisters.csv"');
    res.send('\uFEFF' + [header, ...rows].join('\n'));
  });

  app.get('/api/admin/scores', (req: Request, res: Response) => {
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
        topScore: bestPlayers[0] ? getEntryScore(bestPlayers[0]) : 0,
      },
    };
  }

  app.post('/api/admin/scores', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const name = typeof b.name === 'string' ? b.name.trim().slice(0, 60) : '';
    if (!name) {
      res.status(400).json({ error: 'Name is required' });
      return;
    }
    const phone = sanitizePhone(b.phone);
    const university = typeof b.university === 'string' ? b.university.trim().slice(0, 80) : undefined;
    const major = typeof b.major === 'string' ? b.major.trim().slice(0, 80) : undefined;
    const waves = Math.trunc(Number(b.waves));
    const orders = Math.trunc(Number(b.orders));
    const money = Math.trunc(Number(b.money));
    const invested = b.invested !== undefined && b.invested !== '' ? Math.trunc(Number(b.invested)) : 0;
    if (
      !Number.isFinite(waves) || waves < 0 || waves > MAX_WAVES ||
      !Number.isFinite(orders) || orders < 0 || orders > MAX_ORDERS ||
      !Number.isFinite(money) || money < 0 || money > MAX_MONEY ||
      !Number.isFinite(invested) || invested < 0 || invested > MAX_MONEY
    ) {
      res.status(400).json({ error: 'Invalid numeric score fields' });
      return;
    }
    const rawScore = b.score !== undefined && b.score !== '' && b.score !== null ? Math.trunc(Number(b.score)) : NaN;
    const score = Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 5_000_000
      ? rawScore
      : computeCompositeScore(waves, orders, money, invested, 0);
    const utmSource = typeof b.utmSource === 'string' && b.utmSource.trim() ? b.utmSource.trim().slice(0, 40) : DEFAULT_UTM_SOURCE;
    const flagReason = typeof b.flagReason === 'string' && b.flagReason.trim()
      ? b.flagReason.trim().slice(0, 120)
      : 'manual_admin';
    const referralCode = sanitizeRefCode(b.referralCode);
    const record: StoredScore = {
      id: crypto.randomUUID(),
      name,
      ...(phone ? { phone } : {}),
      ...(university ? { university } : {}),
      ...(major ? { major } : {}),
      ...(referralCode ? { referralCode } : {}),
      utmSource,
      flagReason,
      money,
      waves,
      orders,
      invested,
      score,
      dateEpochMs: Date.now(),
    };
    scores = pruneScores([...scores, record]);
    void scheduleFlush();
    res.status(201).json({ score: record, ...buildAdminScoresPayload() });
  });

  app.patch('/api/admin/scores/:id', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const id = String(req.params.id || '');
    const idx = scores.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Score not found' });
      return;
    }
    const existing = scores[idx];
    const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : existing.name;
    const phone = b.phone !== undefined ? sanitizePhone(b.phone) : existing.phone;
    const university = b.university !== undefined ? (typeof b.university === 'string' && b.university.trim() ? b.university.trim().slice(0, 80) : undefined) : existing.university;
    const major = b.major !== undefined ? (typeof b.major === 'string' && b.major.trim() ? b.major.trim().slice(0, 80) : undefined) : existing.major;
    const waves = b.waves !== undefined && b.waves !== '' ? Math.trunc(Number(b.waves)) : existing.waves;
    const orders = b.orders !== undefined && b.orders !== '' ? Math.trunc(Number(b.orders)) : existing.orders;
    const money = b.money !== undefined && b.money !== '' ? Math.trunc(Number(b.money)) : existing.money;
    const invested = b.invested !== undefined && b.invested !== '' ? Math.trunc(Number(b.invested)) : (existing.invested ?? 0);
    if (
      !Number.isFinite(waves) || waves < 0 || waves > MAX_WAVES ||
      !Number.isFinite(orders) || orders < 0 || orders > MAX_ORDERS ||
      !Number.isFinite(money) || money < 0 || money > MAX_MONEY ||
      !Number.isFinite(invested) || invested < 0 || invested > MAX_MONEY
    ) {
      res.status(400).json({ error: 'Invalid numeric score fields' });
      return;
    }
    const rawScore = b.score !== undefined && b.score !== '' && b.score !== null ? Math.trunc(Number(b.score)) : NaN;
    const score = Number.isFinite(rawScore) && rawScore >= 0 && rawScore <= 5_000_000
      ? rawScore
      : computeCompositeScore(waves, orders, money, invested, existing.referralBonus ?? 0);
    const utmSource = b.utmSource !== undefined ? (typeof b.utmSource === 'string' && b.utmSource.trim() ? b.utmSource.trim().slice(0, 40) : existing.utmSource) : existing.utmSource;
    const flagReason = b.flagReason !== undefined ? (typeof b.flagReason === 'string' && b.flagReason.trim() ? b.flagReason.trim().slice(0, 120) : undefined) : (existing.flagReason || 'manual_admin_edit');
    const updated: StoredScore = {
      ...existing,
      name,
      ...(phone ? { phone } : {}),
      university,
      major,
      waves,
      orders,
      money,
      invested,
      score,
      ...(utmSource ? { utmSource } : {}),
      ...(flagReason ? { flagReason } : {}),
    };
    if (b.phone !== undefined && !phone) delete updated.phone;
    if (!university) delete updated.university;
    if (!major) delete updated.major;
    if (!flagReason) delete updated.flagReason;
    scores = [...scores.slice(0, idx), updated, ...scores.slice(idx + 1)];
    void scheduleFlush();
    res.json({ score: updated, ...buildAdminScoresPayload() });
  });

  app.delete('/api/admin/scores/:id', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const id = String(req.params.id || '');
    const idx = scores.findIndex((s) => s.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Score not found' });
      return;
    }
    scores = [...scores.slice(0, idx), ...scores.slice(idx + 1)];
    void scheduleFlush();
    res.json(buildAdminScoresPayload());
  });

  app.get('/api/admin/pending', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ pending: pendingRuns });
  });

  app.post('/api/admin/pending/:id/approve', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const id = String(req.params.id || '');
    const idx = pendingRuns.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Pending run not found' });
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
    const referredBy =
      priorReferredBy ??
      (p.referredBy && p.referredBy !== p.referralCode && !isOwnReferralCode(p.referredBy, p.phone)
        ? p.referredBy
        : undefined);
    const referredBonus = referredBy && isKnownReferrer(referredBy, p.phone) ? REFERRED_BONUS_POINTS : 0;
    const referralCount = p.referralCode ? referralUseCountForPhone(p.phone) : 0;
    const referralBonus = Math.min(referralCount, MAX_COUNTED_REFERRALS) * REFERRER_BONUS_POINTS + referredBonus;
    const record: StoredScore = {
      id: p.id,
      name: p.name,
      phone: p.phone,
      ...(p.university ? { university: p.university } : {}),
      ...(p.major ? { major: p.major } : {}),
      ...(p.referralCode ? { referralCode: p.referralCode } : {}),
      ...(referredBy ? { referredBy } : {}),
      ...(referralBonus > 0 ? { referralBonus } : {}),
      ...(referralCount > 0 ? { referralCount } : {}),
      utmSource: p.utmSource || DEFAULT_UTM_SOURCE,
      ...(p.runDurationMs !== undefined ? { runDurationMs: p.runDurationMs } : {}),
      ...(p.telemetry ? { botTelemetry: p.telemetry } : {}),
      flagReason: `approved:${p.rejectCode}`,
      invested: p.invested,
      score: computeCompositeScore(p.waves, p.orders, p.money, p.invested, referralBonus),
      money: p.money,
      waves: p.waves,
      orders: p.orders,
      dateEpochMs: p.dateEpochMs,
    };
    scores = pruneScores([...scores, record]);
    pendingRuns.splice(idx, 1);
    void scheduleFlush();
    void schedulePendingFlush();
    res.json({ score: record, pending: pendingRuns, ...buildAdminScoresPayload() });
  });

  app.delete('/api/admin/pending/:id', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const id = String(req.params.id || '');
    const idx = pendingRuns.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Pending run not found' });
      return;
    }
    pendingRuns.splice(idx, 1);
    void schedulePendingFlush();
    res.json({ pending: pendingRuns });
  });

  app.get('/api/admin/export.csv', (req: Request, res: Response) => {
    if (!checkAdminAuth(req, res)) return;
    const includeAll = req.query.all === '1';
    const list = includeAll ? sortScores(scores) : deduplicateBestPlayers(scores);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Rank', 'Name', 'Phone', 'University', 'Major', 'Score', 'Money', 'Invested', 'Waves', 'Orders', 'Attempts', 'ReferralCode', 'ReferredBy', 'ReferralBonus', 'ReferralCount', 'UTMSource', 'DateISO'].join(',');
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
        esc(s.utmSource || DEFAULT_UTM_SOURCE),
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
    res.json({ score: toPublicScore(target), scores: toPublicScores(scores) });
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
