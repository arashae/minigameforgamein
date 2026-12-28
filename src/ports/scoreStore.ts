import { DEFAULT_CONFIG, type GameConfig, type ScoreRecord } from '../config/gameConfig';
import { computeCompositeScore, getEntryScore } from '../core/economy';
import type { LeaderboardPeriod } from '../core/types';

export interface PlayerProfile {
  readonly name: string;
  readonly phone: string;
  readonly university?: string;
  readonly major?: string;
}

export interface InputTelemetry {
  readonly totalClicks: number;
  readonly untrustedClicks: number;
  readonly minDeltaMs: number | null;
  readonly maxClicksIn1s: number;
  readonly ocSwaps: number;
  readonly sub45msClicks?: number;
  readonly ocBurstMax?: number;
  readonly webdriver?: boolean;
}

export interface ScoreSyncResult {
  readonly scores: ScoreRecord[];
  readonly isShared: boolean;
  readonly rejectedReason?: 'bot' | 'review';
}

const OUTBOX_STORAGE_KEY = 'gamein_outbox_v1';
const MAX_OUTBOX_ITEMS = 10;

export interface OutboxItem {
  record: ScoreRecord;
  editSecret: string;
  runToken?: string | null;
  telemetry?: InputTelemetry;
  queuedAt: number;
}

function loadOutbox(): OutboxItem[] {
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OutboxItem[]).slice(0, MAX_OUTBOX_ITEMS) : [];
  } catch {
    return [];
  }
}

function saveOutbox(items: OutboxItem[]): void {
  try {
    if (items.length === 0) localStorage.removeItem(OUTBOX_STORAGE_KEY);
    else localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items.slice(0, MAX_OUTBOX_ITEMS)));
  } catch {
    // ignore storage quota errors
  }
}

function enqueueOutbox(item: OutboxItem): void {
  const id = item.record.id;
  const rest = loadOutbox().filter((x) => x.record.id !== id);
  saveOutbox([item, ...rest]);
}

function removeOutbox(id: string | undefined): void {
  if (!id) return;
  const prev = loadOutbox();
  const next = prev.filter((x) => x.record.id !== id);
  if (next.length !== prev.length) saveOutbox(next);
}

let outboxFlushing = false;
export async function flushScoreOutbox(store: ScoreStorePort): Promise<void> {
  if (outboxFlushing || typeof fetch !== 'function') return;
  const items = loadOutbox();
  if (items.length === 0) return;
  outboxFlushing = true;
  try {
    for (const item of items) {
      await store.submitScore(item.record, item.editSecret, undefined, item.runToken ?? null, item.telemetry);
    }
  } finally {
    outboxFlushing = false;
  }
}

export interface ScoreStorePort {
  loadLocal(): ScoreRecord[];
  fetchLeaderboard(timeoutMs?: number): Promise<ScoreSyncResult>;
  submitScore(
    record: ScoreRecord,
    editSecret: string,
    timeoutMs?: number,
    runToken?: string | null,
    telemetry?: InputTelemetry,
  ): Promise<ScoreSyncResult>;
  updateScoreProfile(
    scoreId: string,
    profile: PlayerProfile,
    editSecret: string,
    timeoutMs?: number,
  ): Promise<ScoreSyncResult>;
}

const PLAYER_PROFILE_STORAGE_KEY = 'tomato-paste-factory-player-profile-v1';
const LEGACY_TEAM_NAME_STORAGE_KEY = 'tomato-paste-factory-team-name-v1';
const MY_SCORE_IDS_KEY = 'tomato-paste-factory-my-ids-v1';
const DEFAULT_API_TIMEOUT_MS = 6000;

export function sanitizeTeamName(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32);
}

export function normalizeDigits(raw: string): string {
  return raw
    .replace(/[\u06F0-\u06F9]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[\u0660-\u0669]/g, (ch) => String(ch.charCodeAt(0) - 0x0660));
}

export function sanitizeUniversity(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

export function normalizePhoneNumber(raw: string): string {
  let digits = normalizeDigits(raw).trim().replace(/[\s\-().]/g, '');
  if (digits.startsWith('+98')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('0098')) digits = '0' + digits.slice(4);
  else if (digits.startsWith('98') && digits.length === 12) digits = '0' + digits.slice(2);
  else if (digits.startsWith('9') && digits.length === 10) digits = '0' + digits;
  return digits;
}

export function isValidPhoneNumber(raw: string): boolean {
  const normalized = normalizePhoneNumber(raw);
  return /^09[0-9]{9}$/.test(normalized);
}

export function sanitizePhoneNumber(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = normalizePhoneNumber(raw);
  return /^09[0-9]{9}$/.test(normalized) ? normalized : undefined;
}

export function validatePlayerProfile(
  nameRaw: string,
  phoneRaw: string,
  universityRaw = '',
  majorRaw = '',
): {
  valid: boolean;
  nameValid: boolean;
  phoneValid: boolean;
  sanitized: PlayerProfile;
} {
  const name = sanitizeTeamName(nameRaw);
  const phone = normalizePhoneNumber(phoneRaw);
  const university = sanitizeUniversity(universityRaw);
  const major = sanitizeUniversity(majorRaw);
  const nameValid = name.length >= 1;
  const phoneValid = /^09[0-9]{9}$/.test(phone);
  const sanitized: PlayerProfile = {
    name,
    phone,
    ...(university ? { university } : {}),
    ...(major ? { major } : {}),
  };
  return {
    valid: nameValid && phoneValid,
    nameValid,
    phoneValid,
    sanitized,
  };
}

export function loadSavedPlayerProfile(): PlayerProfile {
  try {
    if (typeof localStorage === 'undefined') return { name: '', phone: '' };
    const raw = localStorage.getItem(PLAYER_PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const name = typeof obj.name === 'string' ? sanitizeTeamName(obj.name) : '';
        const phone = typeof obj.phone === 'string' ? normalizePhoneNumber(obj.phone) : '';
        const university = typeof obj.university === 'string' ? sanitizeUniversity(obj.university) : '';
        const major = typeof obj.major === 'string' ? sanitizeUniversity(obj.major) : '';
        return {
          name,
          phone,
          ...(university ? { university } : {}),
          ...(major ? { major } : {}),
        };
      }
    }
    // Graceful migration from earlier name-only key
    const legacyName = localStorage.getItem(LEGACY_TEAM_NAME_STORAGE_KEY);
    if (legacyName) {
      return { name: sanitizeTeamName(legacyName), phone: '' };
    }
    return { name: '', phone: '' };
  } catch {
    return { name: '', phone: '' };
  }
}

export function savePlayerProfile(profile: PlayerProfile): PlayerProfile {
  const university = sanitizeUniversity(profile.university ?? '');
  const major = sanitizeUniversity(profile.major ?? '');
  const cleaned: PlayerProfile = {
    name: sanitizeTeamName(profile.name),
    phone: normalizePhoneNumber(profile.phone),
    ...(university ? { university } : {}),
    ...(major ? { major } : {}),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PLAYER_PROFILE_STORAGE_KEY, JSON.stringify(cleaned));
    }
  } catch {
    // Ignore storage errors
  }
  return cleaned;
}

export function createScoreId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function createEditSecret(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
}

function isValidScoreRecord(raw: unknown): raw is ScoreRecord {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.name === 'string' &&
    r.name.trim().length > 0 &&
    typeof r.money === 'number' &&
    Number.isFinite(r.money) &&
    r.money >= 0 &&
    typeof r.waves === 'number' &&
    Number.isFinite(r.waves) &&
    r.waves >= 0 &&
    typeof r.orders === 'number' &&
    Number.isFinite(r.orders) &&
    r.orders >= 0 &&
    typeof r.dateEpochMs === 'number' &&
    Number.isFinite(r.dateEpochMs) &&
    r.dateEpochMs >= 0
  );
}

// Preserve ranking and group fields when reading scores from server or storage.
function leaderboardFields(record: ScoreRecord) {
  const university = sanitizeUniversity(record.university);
  const major = sanitizeUniversity(record.major);
  const fields: Partial<Record<'score' | 'invested' | 'attempts' | 'referralBonus' | 'referralCount', number>> = {};
  for (const key of ['score', 'invested', 'attempts', 'referralBonus', 'referralCount'] as const) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) fields[key] = value;
  }
  const phoneHash = typeof record.phoneHash === 'string' && /^[a-f0-9]{8,64}$/i.test(record.phoneHash) ? record.phoneHash : undefined;
  const utmSource = typeof record.utmSource === 'string' && /^[a-z0-9_-]{1,40}$/i.test(record.utmSource) ? record.utmSource.toLowerCase() : undefined;
  const referralCode = typeof record.referralCode === 'string' && /^[A-Z0-9]{4,16}$/.test(record.referralCode) ? record.referralCode : undefined;
  const referredBy = typeof record.referredBy === 'string' && /^[A-Z0-9]{4,16}$/.test(record.referredBy) ? record.referredBy : undefined;
  return {
    ...fields,
    ...(university ? { university } : {}),
    ...(major ? { major } : {}),
    ...(phoneHash ? { phoneHash } : {}),
    ...(utmSource ? { utmSource } : {}),
    ...(referralCode ? { referralCode } : {}),
    ...(referredBy ? { referredBy } : {}),
  };
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export function createLocalStorageScoreStore(
  config: GameConfig = DEFAULT_CONFIG,
): ScoreStorePort {
  const key = config.scoreStorageKey;
  const cap = config.maxSavedScores;

  function loadMyIds(): Set<string> {
    try {
      if (typeof localStorage === 'undefined') return new Set();
      const raw = localStorage.getItem(MY_SCORE_IDS_KEY);
      if (!raw) return new Set();
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return new Set();
      return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    } catch {
      return new Set();
    }
  }

  function rememberMyId(id: string | undefined): Set<string> {
    const ids = loadMyIds();
    if (!id) return ids;
    ids.add(id);
    const trimmed = [...ids].slice(-cap);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MY_SCORE_IDS_KEY, JSON.stringify(trimmed));
      }
    } catch {
      // Ignore storage errors
    }
    return new Set(trimmed);
  }

  function loadLocal(): ScoreRecord[] {
    try {
      if (typeof localStorage === 'undefined') return [];
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter(isValidScoreRecord)
        .map((r) => {
          const phone = sanitizePhoneNumber(r.phone);
          return {
            id: typeof r.id === 'string' ? r.id : undefined,
            ...leaderboardFields(r),
            name: r.name,
            ...(phone ? { phone } : {}),
            money: r.money,
            waves: r.waves,
            orders: r.orders,
            dateEpochMs: r.dateEpochMs,
            isPlayer: Boolean(r.isPlayer ?? true),
          };
        })
        .slice(-cap);
    } catch {
      return [];
    }
  }

  function saveLocal(records: ScoreRecord[]): ScoreRecord[] {
    const capped = records.slice(-cap);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, JSON.stringify(capped));
      }
    } catch {
      // Ignore storage quota or private-mode errors gracefully
    }
    return capped;
  }

  function mergeSharedWithLocal(serverList: unknown[]): ScoreRecord[] {
    const myIds = loadMyIds();
    const localList = loadLocal();
    const byId = new Map<string, ScoreRecord>();
    const withoutId: ScoreRecord[] = [];

    for (const item of serverList) {
      if (!isValidScoreRecord(item)) continue;
      const id = typeof item.id === 'string' ? item.id : undefined;
      const phone = sanitizePhoneNumber(item.phone);
      const normalized: ScoreRecord = {
        id,
        ...leaderboardFields(item),
        name: item.name,
        ...(phone ? { phone } : {}),
        money: item.money,
        waves: item.waves,
        orders: item.orders,
        dateEpochMs: item.dateEpochMs,
        isPlayer: Boolean(id && myIds.has(id)),
      };
      if (id) {
        byId.set(id, normalized);
      } else {
        withoutId.push(normalized);
      }
    }

    // Keep only local player scores that haven't been superseded by a server entry for the same phoneHash
    const serverByPhoneHash = new Map<string, ScoreRecord>();
    for (const entry of byId.values()) {
      if (entry.phoneHash) serverByPhoneHash.set(entry.phoneHash, entry);
    }
    const localPhoneToHash = new Map<string, string>();
    for (const loc of localList) {
      if (loc.phone && loc.phoneHash) {
        localPhoneToHash.set(loc.phone, loc.phoneHash);
      } else if (loc.phone && loc.id) {
        const srv = byId.get(loc.id);
        if (srv?.phoneHash) localPhoneToHash.set(loc.phone, srv.phoneHash);
      }
    }
    for (const loc of localList) {
      const knownHash = loc.phoneHash ?? (loc.phone ? localPhoneToHash.get(loc.phone) : undefined);
      const locWithHash: ScoreRecord = knownHash
        ? { ...loc, phoneHash: knownHash, isPlayer: true }
        : { ...loc, isPlayer: true };
      if (loc.id && !byId.has(loc.id)) {
        if (knownHash) {
          const existing = serverByPhoneHash.get(knownHash);
          if (existing && getEntryScore(locWithHash) <= getEntryScore(existing)) continue;
        }
        byId.set(loc.id, locWithHash);
      } else if (!loc.id) {
        withoutId.push(locWithHash);
      }
    }

    return [...byId.values(), ...withoutId];
  }

  async function fetchLeaderboard(
    timeoutMs: number = DEFAULT_API_TIMEOUT_MS,
  ): Promise<ScoreSyncResult> {
    const local = loadLocal();
    if (typeof fetch !== 'function') {
      return { scores: local, isShared: false };
    }
    try {
      const res = await fetchWithTimeout(
        `${import.meta.env.BASE_URL}api/leaderboard`,
        { method: 'GET', headers: { Accept: 'application/json' } },
        timeoutMs,
      );
      if (!res.ok) return { scores: local, isShared: false };
      const data = (await res.json()) as { scores?: unknown; boardResetAt?: unknown };
      if (!data || !Array.isArray(data.scores)) {
        return { scores: local, isShared: false };
      }
      if (typeof data.boardResetAt === 'number' && Number.isFinite(data.boardResetAt) && data.boardResetAt > 0) {
        const cutoff = data.boardResetAt;
        const fresh = loadLocal().filter((r) => r.dateEpochMs >= cutoff);
        if (fresh.length !== local.length) {
          saveLocal(fresh);
        }
      }
      return {
        scores: data.scores as ScoreRecord[],
        isShared: true,
      };
    } catch {
      return { scores: local, isShared: false };
    }
  }

  async function submitScore(
    record: ScoreRecord,
    editSecret: string,
    timeoutMs: number = DEFAULT_API_TIMEOUT_MS,
    runToken?: string | null,
    telemetry?: InputTelemetry,
  ): Promise<ScoreSyncResult> {
    const id = record.id || createScoreId();
    const phone = sanitizePhoneNumber(record.phone);
    const enriched: ScoreRecord = {
      ...record,
      id,
      ...(phone ? { phone } : {}),
      isPlayer: true,
    };
    rememberMyId(id);
    const updatedLocal = saveLocal([...loadLocal(), enriched]);

    if (typeof fetch !== 'function') {
      return { scores: updatedLocal, isShared: false };
    }
    enqueueOutbox({ record: enriched, editSecret, runToken, telemetry, queuedAt: Date.now() });

    const payload = JSON.stringify({
      id: enriched.id,
      name: enriched.name,
      phone: enriched.phone,
      ...(enriched.university ? { university: enriched.university } : {}),
      ...(enriched.major ? { major: enriched.major } : {}),
      ...(enriched.referralCode ? { referralCode: enriched.referralCode } : {}),
      ...(enriched.referredBy ? { referredBy: enriched.referredBy } : {}),
      ...(getCapturedUtmSource() ? { utmSource: getCapturedUtmSource() } : {}),
      ...(typeof enriched.invested === 'number' ? { invested: enriched.invested } : {}),
      ...(runToken ? { runToken } : {}),
      ...(telemetry ? { telemetry } : {}),
      money: enriched.money,
      waves: enriched.waves,
      orders: enriched.orders,
      editSecret,
    });
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const res = await fetchWithTimeout(
          `${import.meta.env.BASE_URL}api/scores`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: payload,
          },
          timeoutMs,
        );
        if (res.status === 409) {
          removeOutbox(enriched.id);
          return fetchLeaderboard(timeoutMs);
        }
        if (res.status === 400 || res.status === 403) {
          let isBot = false;
          let savedForReview = false;
          try {
            const errBody = (await res.json()) as { code?: unknown; savedForReview?: unknown };
            isBot = errBody?.code === 'BOT_DETECTED';
            savedForReview = errBody?.savedForReview === true;
          } catch {
            isBot = false;
          }
          removeOutbox(enriched.id);
          if (enriched.id) {
            saveLocal(loadLocal().filter((r) => r.id !== enriched.id));
          }
          const board = await fetchLeaderboard(timeoutMs);
          return {
            scores: board.scores,
            isShared: false,
            ...(isBot ? { rejectedReason: 'bot' as const } : savedForReview ? { rejectedReason: 'review' as const } : {}),
          };
        }
        if (!res.ok) {
          if (res.status >= 500 && attempt === 0) {
            await new Promise((r) => setTimeout(r, 800));
            continue;
          }
          return { scores: updatedLocal, isShared: false };
        }
        const data = (await res.json()) as { score?: { phoneHash?: unknown }; scores?: unknown };
        if (typeof data?.score?.phoneHash === 'string' && enriched.phone) {
          const stampedHash = data.score.phoneHash;
          saveLocal(
            loadLocal().map((r) => (r.phone === enriched.phone ? { ...r, phoneHash: stampedHash } : r)),
          );
        }
        if (!data || !Array.isArray(data.scores)) {
          return { scores: updatedLocal, isShared: false };
        }
        removeOutbox(enriched.id);
        return {
          scores: data.scores as ScoreRecord[],
          isShared: true,
        };
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
      }
    }
    return { scores: updatedLocal, isShared: false };
  }

  async function updateScoreProfile(
    scoreId: string,
    profile: PlayerProfile,
    editSecret: string,
    timeoutMs: number = DEFAULT_API_TIMEOUT_MS,
  ): Promise<ScoreSyncResult> {
    const check = validatePlayerProfile(profile.name, profile.phone);
    const currentLocal = loadLocal();
    if (!check.valid) {
      return { scores: currentLocal, isShared: false };
    }

    const updatedLocal = saveLocal(
      currentLocal.map((r) =>
        r.id === scoreId
          ? { ...r, name: check.sanitized.name, phone: check.sanitized.phone }
          : r,
      ),
    );

    if (typeof fetch !== 'function') {
      return { scores: updatedLocal, isShared: false };
    }

    try {
      const res = await fetchWithTimeout(
        `${import.meta.env.BASE_URL}api/scores/${encodeURIComponent(scoreId)}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            name: check.sanitized.name,
            phone: check.sanitized.phone,
            editSecret,
          }),
        },
        timeoutMs,
      );
      if (!res.ok) return { scores: updatedLocal, isShared: false };
      const data = (await res.json()) as { scores?: unknown };
      if (!data || !Array.isArray(data.scores)) {
        return { scores: updatedLocal, isShared: false };
      }
      return {
        scores: data.scores as ScoreRecord[],
        isShared: true,
      };
    } catch {
      return { scores: updatedLocal, isShared: false };
    }
  }

  return { loadLocal, fetchLeaderboard, submitScore, updateScoreProfile };
}

export function mergeAndRankScores(
  playerScores: readonly ScoreRecord[],
  rivals: readonly ScoreRecord[] = DEFAULT_CONFIG.rivals,
): ScoreRecord[] {
  return [...rivals, ...playerScores].sort(
    (a, b) =>
      getEntryScore(b) - getEntryScore(a) ||
      b.waves - a.waves ||
      b.money - a.money ||
      a.dateEpochMs - b.dateEpochMs,
  );
}

export { computeCompositeScore, getEntryScore };

export function deduplicateByPhone(sortedScores: readonly ScoreRecord[]): ScoreRecord[] {
  const seenKeys = new Set<string>();
  const playerKeys = new Set<string>();
  for (const s of sortedScores) {
    const k = s.phoneHash ?? s.phone;
    if (s.isPlayer && k) playerKeys.add(k);
  }
  const result: ScoreRecord[] = [];
  for (const s of sortedScores) {
    const k = s.phoneHash ?? s.phone;
    if (!k) {
      result.push(s);
      continue;
    }
    if (seenKeys.has(k)) continue;
    seenKeys.add(k);
    if (playerKeys.has(k) && !s.isPlayer) {
      result.push({ ...s, isPlayer: true });
    } else {
      result.push(s);
    }
  }
  return result;
}

export function filterScoresByPeriod(
  rankedScores: readonly ScoreRecord[],
  period: LeaderboardPeriod,
  nowMs: number = Date.now(),
): ScoreRecord[] {
  if (period === 'all') {
    return deduplicateByPhone(rankedScores);
  }
  const cutoff = new Date(nowMs);
  cutoff.setHours(0, 0, 0, 0);
  if (period === 'week') {
    // Monday 00:00 local time (Mon = 0 ... Sun = 6)
    const daysSinceMonday = (cutoff.getDay() + 6) % 7;
    cutoff.setDate(cutoff.getDate() - daysSinceMonday);
  }
  const cutoffMs = cutoff.getTime();
  const filtered = rankedScores.filter((s) => s.dateEpochMs === 0 || s.dateEpochMs >= cutoffMs);
  return deduplicateByPhone(filtered);
}

export interface RankedEntry {
  readonly rank: number;
  readonly entry: ScoreRecord;
}

export interface LeaderboardViewModel {
  readonly topThree: readonly [ScoreRecord | undefined, ScoreRecord | undefined, ScoreRecord | undefined];
  readonly rows: readonly RankedEntry[];
  readonly pinnedPlayerBest: RankedEntry | null;
}

export function buildLeaderboardView(entries: readonly ScoreRecord[]): LeaderboardViewModel {
  const topThree: [ScoreRecord | undefined, ScoreRecord | undefined, ScoreRecord | undefined] = [
    entries[0],
    entries[1],
    entries[2],
  ];

  const rows: RankedEntry[] = entries.slice(3, 10).map((entry, idx) => ({
    rank: idx + 4,
    entry,
  }));

  const bestPlayerIndex = entries.findIndex((e) => Boolean(e.isPlayer));
  const pinnedPlayerBest: RankedEntry | null =
    bestPlayerIndex >= 10
      ? { rank: bestPlayerIndex + 1, entry: entries[bestPlayerIndex] }
      : null;

  return { topThree, rows, pinnedPlayerBest };
}


const REFERRAL_CODE_KEY = 'tomato-paste-factory-ref-code-v1';
const REFERRED_BY_KEY = 'tomato-paste-factory-referred-by-v1';
const REFERRAL_USED_KEY = 'tomato-paste-factory-ref-used-v1';

// Must match deriveReferralCode in server.ts. FNV-1a with a murmur-style
// finalizer so numbers differing only in the last digits get unrelated
// codes; the previous derivation truncated the hash's most significant
// characters and collided for ~3% of phone numbers.
export function deriveReferralCode(phone: string): string | null {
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

export function deriveLegacyReferralCode(phone: string): string | null {
  if (!/^09[0-9]{9}$/.test(phone)) return null;
  let hash = 0;
  for (let i = 0; i < phone.length; i++) {
    hash = (hash * 31 + phone.charCodeAt(i)) >>> 0;
  }
  return 'G8' + hash.toString(36).toUpperCase().padStart(5, '0').slice(0, 5);
}

export function getOrCreateReferralCode(phone?: string): string {
  try {
    const derived = phone ? deriveReferralCode(phone) : null;
    if (derived) {
      if (typeof localStorage !== 'undefined') localStorage.setItem(REFERRAL_CODE_KEY, derived);
      return derived;
    }
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(REFERRAL_CODE_KEY);
      if (existing && /^[A-Z0-9]{5,12}$/.test(existing)) return existing;
      const rand = 'G8' + Math.random().toString(36).toUpperCase().slice(2, 7);
      localStorage.setItem(REFERRAL_CODE_KEY, rand);
      return rand;
    }
  } catch {
    // ignore
  }
  return 'G800000';
}

export function captureReferredByFromUrl(): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const ref = params.get('ref')?.trim().toUpperCase();
    // Once a referred score has been submitted, the first referrer is locked
    // in; later invite links must not move the credit or the start-page
    // status to someone else.
    const locked = localStorage.getItem(REFERRAL_USED_KEY) === '1';
    if (ref && /^[A-Z0-9]{4,16}$/.test(ref) && !locked) {
      localStorage.setItem(REFERRED_BY_KEY, ref);
      return ref;
    }
    return localStorage.getItem(REFERRED_BY_KEY);
  } catch {
    return null;
  }
}

export function getStoredReferredBy(): string | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const ref = localStorage.getItem(REFERRED_BY_KEY);
    return ref && /^[A-Z0-9]{4,16}$/.test(ref) ? ref : null;
  } catch {
    return null;
  }
}

// The referrer code to attach to score submissions. Referral bonuses are
// score-only (added by the server to new submissions); they never change
// starting money or a run in progress.
export function getReferredBy(myCode: string): string | null {
  const ref = getStoredReferredBy();
  return ref && ref !== myCode ? ref : null;
}

export function markReferralUsed(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(REFERRAL_USED_KEY, '1');
    }
  } catch {
    // ignore
  }
}

export interface ReferralStatus {
  readonly code: string;
  readonly known: boolean;
  readonly referrerName: string | null;
  readonly uses: number;
  readonly referrerBonusPoints: number;
  readonly referredBonusPoints: number;
}

function parseReferralStatus(data: unknown, code: string): ReferralStatus | null {
  if (!data || typeof data !== 'object') return null;
  const r = data as Record<string, unknown>;
  if (typeof r.uses !== 'number' || !Number.isFinite(r.uses)) return null;
  return {
    code,
    known: r.known === true,
    referrerName: typeof r.referrerName === 'string' && r.referrerName.trim() ? r.referrerName : null,
    uses: Math.max(0, Math.trunc(r.uses)),
    referrerBonusPoints:
      typeof r.referrerBonusPoints === 'number' && Number.isFinite(r.referrerBonusPoints)
        ? Math.max(0, Math.trunc(r.referrerBonusPoints))
        : 0,
    referredBonusPoints:
      typeof r.referredBonusPoints === 'number' && Number.isFinite(r.referredBonusPoints)
        ? Math.max(0, Math.trunc(r.referredBonusPoints))
        : 0,
  };
}

export async function fetchReferralStatus(
  code: string,
  timeoutMs: number = DEFAULT_API_TIMEOUT_MS,
): Promise<ReferralStatus | null> {
  if (typeof fetch !== 'function' || !/^[A-Z0-9]{4,16}$/.test(code)) return null;
  try {
    const res = await fetchWithTimeout(
      `${import.meta.env.BASE_URL}api/referral/${encodeURIComponent(code)}`,
      { method: 'GET', headers: { Accept: 'application/json' } },
      timeoutMs,
    );
    if (!res.ok) return null;
    return parseReferralStatus(await res.json(), code);
  } catch {
    return null;
  }
}

// Tell the server who this invite code belongs to, so referred players see
// the referrer's name on the start page right away. Fire-and-forget.
export function registerReferralIdentity(code: string, name: string, phone: string): void {
  if (typeof fetch !== 'function') return;
  void fetchWithTimeout(
    `${import.meta.env.BASE_URL}api/referral/register`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code, name, phone }),
    },
    DEFAULT_API_TIMEOUT_MS,
  ).catch(() => {});
}

export async function fetchAdminScores(adminKey: string): Promise<{ scores: ScoreRecord[]; allScores?: ScoreRecord[]; stats: Record<string, unknown> }> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/scores`, {
    headers: { 'X-Admin-Key': adminKey },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as { scores: ScoreRecord[]; allScores?: ScoreRecord[]; stats: Record<string, unknown> };
}


export async function startServerRun(timeoutMs = 6000): Promise<string | null> {
  const delays = [600, 1500, 3000];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await fetchWithTimeout(
        `${import.meta.env.BASE_URL}api/run/start`,
        { method: 'POST' },
        timeoutMs,
      );
      if (res.ok) {
        const data = (await res.json()) as { runToken?: string };
        if (typeof data.runToken === 'string') return data.runToken;
      }
    } catch {
      // retry on transient network drop
    }
    if (attempt < delays.length) await new Promise((r) => setTimeout(r, delays[attempt]));
  }
  return null;
}


const UTM_STORAGE_KEY = 'gamein8_utm_source';
export const DEFAULT_UTM_SOURCE = 'career_fair';

export function sanitizeUtmSlug(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  return cleaned.length >= 1 ? cleaned : undefined;
}

export function getCapturedUtmSource(): string {
  try {
    if (typeof window !== 'undefined') {
      const fromUrl = sanitizeUtmSlug(new URLSearchParams(window.location.search).get('utm_source'));
      if (fromUrl) {
        localStorage.setItem(UTM_STORAGE_KEY, fromUrl);
        return fromUrl;
      }
      const stored = sanitizeUtmSlug(localStorage.getItem(UTM_STORAGE_KEY));
      if (stored) return stored;
    }
  } catch {
    // ignore storage/URL errors
  }
  return DEFAULT_UTM_SOURCE;
}

export interface UtmSourceStat {
  slug: string;
  label: string;
  createdAt?: number;
  configured: boolean;
  runs: number;
  uniquePlayers: number;
  preregisters: number;
}

export interface PreregisterEntry {
  id: string;
  name: string;
  phone: string;
  university: string;
  major: string;
  utmSource?: string;
  dateEpochMs: number;
}

export async function fetchAdminUtmSources(adminKey: string): Promise<UtmSourceStat[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/utm`, {
    headers: { 'X-Admin-Key': adminKey },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { sources?: UtmSourceStat[] };
  return Array.isArray(data.sources) ? data.sources : [];
}

export async function createAdminUtmSource(adminKey: string, slug: string, label: string): Promise<UtmSourceStat[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/utm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
    body: JSON.stringify({ slug, label }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  const data = (await res.json()) as { sources?: UtmSourceStat[] };
  return Array.isArray(data.sources) ? data.sources : [];
}

export async function deleteAdminUtmSource(adminKey: string, slug: string): Promise<UtmSourceStat[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/utm/${encodeURIComponent(slug)}`, {
    method: 'DELETE',
    headers: { 'X-Admin-Key': adminKey },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { sources?: UtmSourceStat[] };
  return Array.isArray(data.sources) ? data.sources : [];
}

export async function fetchAdminPreregisters(adminKey: string): Promise<PreregisterEntry[]> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/preregisters`, {
    headers: { 'X-Admin-Key': adminKey },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { items?: PreregisterEntry[] };
  return Array.isArray(data.items) ? data.items : [];
}

export interface AdminScorePayload {
  id?: string;
  name: string;
  phone?: string;
  university?: string;
  major?: string;
  waves: number;
  orders: number;
  money: number;
  invested?: number;
  score?: number;
  utmSource?: string;
  flagReason?: string;
}

export interface AdminScoresResponse {
  scores: ScoreRecord[];
  allScores: ScoreRecord[];
  stats: Record<string, unknown>;
}

export async function createAdminScore(adminKey: string, payload: AdminScorePayload): Promise<AdminScoresResponse> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/scores`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Admin-Key": adminKey },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as AdminScoresResponse;
}

export async function updateAdminScore(adminKey: string, id: string, payload: Partial<AdminScorePayload>): Promise<AdminScoresResponse> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/scores/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "X-Admin-Key": adminKey },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as AdminScoresResponse;
}

export async function deleteAdminScore(adminKey: string, id: string): Promise<AdminScoresResponse> {
  const res = await fetch(`${import.meta.env.BASE_URL}api/admin/scores/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { "X-Admin-Key": adminKey },
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as AdminScoresResponse;
}

export interface PendingRunEntry {
  id: string;
  name: string;
  phone: string;
  university?: string;
  major?: string;
  waves: number;
  orders: number;
  money: number;
  invested: number;
  score: number;
  rejectCode: string;
  rejectReason: string;
  hasRunToken: boolean;
  dateEpochMs: number;
}

export async function fetchAdminPending(adminKey: string): Promise<PendingRunEntry[]> {
  const res = await fetchWithTimeout(
    `${import.meta.env.BASE_URL}api/admin/pending`,
    { headers: { Accept: 'application/json', 'X-Admin-Key': adminKey } },
    8000,
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { pending?: PendingRunEntry[] };
  return Array.isArray(data.pending) ? data.pending : [];
}

export async function approveAdminPending(
  adminKey: string,
  id: string,
): Promise<AdminScoresResponse & { pending: PendingRunEntry[] }> {
  const res = await fetchWithTimeout(
    `${import.meta.env.BASE_URL}api/admin/pending/${encodeURIComponent(id)}/approve`,
    { method: 'POST', headers: { Accept: 'application/json', 'X-Admin-Key': adminKey } },
    8000,
  );
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as AdminScoresResponse & { pending: PendingRunEntry[] };
}

export async function dismissAdminPending(adminKey: string, id: string): Promise<PendingRunEntry[]> {
  const res = await fetchWithTimeout(
    `${import.meta.env.BASE_URL}api/admin/pending/${encodeURIComponent(id)}`,
    { method: 'DELETE', headers: { Accept: 'application/json', 'X-Admin-Key': adminKey } },
    8000,
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { pending?: PendingRunEntry[] };
  return Array.isArray(data.pending) ? data.pending : [];
}
