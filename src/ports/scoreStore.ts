import { DEFAULT_CONFIG, type GameConfig, type ScoreRecord } from '../config/gameConfig';
import type { LeaderboardPeriod } from '../core/types';

export interface PlayerProfile {
  readonly name: string;
  readonly phone: string;
}

export interface ScoreSyncResult {
  readonly scores: ScoreRecord[];
  readonly isShared: boolean;
}

export interface ScoreStorePort {
  loadLocal(): ScoreRecord[];
  fetchLeaderboard(timeoutMs?: number): Promise<ScoreSyncResult>;
  submitScore(
    record: ScoreRecord,
    editSecret: string,
    timeoutMs?: number,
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
const DEFAULT_API_TIMEOUT_MS = 1500;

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

export function normalizePhoneNumber(raw: string): string {
  return normalizeDigits(raw).trim().replace(/[\s\-().]/g, '');
}

export function isValidPhoneNumber(raw: string): boolean {
  const normalized = normalizePhoneNumber(raw);
  return /^\+?[0-9]{10,15}$/.test(normalized);
}

export function sanitizePhoneNumber(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const normalized = normalizePhoneNumber(raw);
  return /^\+?[0-9]{10,15}$/.test(normalized) ? normalized : undefined;
}

export function validatePlayerProfile(
  nameRaw: string,
  phoneRaw: string,
): {
  valid: boolean;
  nameValid: boolean;
  phoneValid: boolean;
  sanitized: PlayerProfile;
} {
  const name = sanitizeTeamName(nameRaw);
  const phone = normalizePhoneNumber(phoneRaw);
  const nameValid = name.length >= 1;
  const phoneValid = /^\+?[0-9]{10,15}$/.test(phone);
  return {
    valid: nameValid && phoneValid,
    nameValid,
    phoneValid,
    sanitized: { name, phone },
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
        return { name, phone };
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
  const cleaned: PlayerProfile = {
    name: sanitizeTeamName(profile.name),
    phone: normalizePhoneNumber(profile.phone),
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

    // Keep any local player scores that haven't been synced to the server yet
    for (const loc of localList) {
      if (loc.id && !byId.has(loc.id)) {
        byId.set(loc.id, { ...loc, isPlayer: true });
      } else if (!loc.id) {
        withoutId.push({ ...loc, isPlayer: true });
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
        '/api/leaderboard',
        { method: 'GET', headers: { Accept: 'application/json' } },
        timeoutMs,
      );
      if (!res.ok) return { scores: local, isShared: false };
      const data = (await res.json()) as { scores?: unknown };
      if (!data || !Array.isArray(data.scores)) {
        return { scores: local, isShared: false };
      }
      return {
        scores: mergeSharedWithLocal(data.scores),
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

    try {
      const res = await fetchWithTimeout(
        '/api/scores',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            id: enriched.id,
            name: enriched.name,
            phone: enriched.phone,
            money: enriched.money,
            waves: enriched.waves,
            orders: enriched.orders,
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
        scores: mergeSharedWithLocal(data.scores),
        isShared: true,
      };
    } catch {
      return { scores: updatedLocal, isShared: false };
    }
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
        `/api/scores/${encodeURIComponent(scoreId)}`,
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
        scores: mergeSharedWithLocal(data.scores),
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
    (a, b) => b.money - a.money || b.waves - a.waves || a.dateEpochMs - b.dateEpochMs,
  );
}

export function filterScoresByPeriod(
  rankedScores: readonly ScoreRecord[],
  period: LeaderboardPeriod,
  nowMs: number = Date.now(),
): ScoreRecord[] {
  if (period === 'all') {
    return [...rankedScores];
  }
  const cutoff = new Date(nowMs);
  cutoff.setHours(0, 0, 0, 0);
  if (period === 'week') {
    // Monday 00:00 local time (Mon = 0 ... Sun = 6)
    const daysSinceMonday = (cutoff.getDay() + 6) % 7;
    cutoff.setDate(cutoff.getDate() - daysSinceMonday);
  }
  const cutoffMs = cutoff.getTime();
  return rankedScores.filter((s) => s.dateEpochMs === 0 || s.dateEpochMs >= cutoffMs);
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

  const rows: RankedEntry[] = entries.slice(3, 8).map((entry, idx) => ({
    rank: idx + 4,
    entry,
  }));

  const bestPlayerIndex = entries.findIndex((e) => Boolean(e.isPlayer));
  const pinnedPlayerBest: RankedEntry | null =
    bestPlayerIndex >= 8
      ? { rank: bestPlayerIndex + 1, entry: entries[bestPlayerIndex] }
      : null;

  return { topThree, rows, pinnedPlayerBest };
}
