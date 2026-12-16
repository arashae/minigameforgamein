import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type Request, type Response } from 'express';

interface StoredScore {
  id: string;
  name: string;
  phone?: string;
  money: number;
  waves: number;
  orders: number;
  dateEpochMs: number;
}

const PORT = Number(process.env.PORT) || 3000;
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

function sanitizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const ascii = normalizeDigits(raw).trim();
  if (!ascii) return null;
  const compact = ascii.replace(/[\s\-().]/g, '');
  if (!/^\+?[0-9]{10,15}$/.test(compact)) return null;
  return compact;
}

function isValidId(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[a-zA-Z0-9_-]{6,64}$/.test(raw);
}

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function sortScores(list: StoredScore[]): StoredScore[] {
  return [...list].sort(
    (a, b) => b.money - a.money || b.waves - a.waves || a.dateEpochMs - b.dateEpochMs,
  );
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
      valid.push({
        id: r.id,
        name,
        ...(phone ? { phone } : {}),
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

  // Shared leaderboard read
  app.get('/api/leaderboard', (req: Request, res: Response) => {
    if (isRateLimited(readBuckets, getClientIp(req), 120, 60_000)) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({ scores });
  });

  // Submit a completed run score
  app.post('/api/scores', (req: Request, res: Response) => {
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
      orders > 100_000
    ) {
      res.status(400).json({ error: 'Score validation failed' });
      return;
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

    const record: StoredScore = {
      id,
      name,
      phone,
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

  // Allow the submitting player to update their team name on Game Over using their editSecret
  app.patch('/api/scores/:id', (req: Request, res: Response) => {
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[tomato-paste-factory] listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'prod' : 'dev'})`);
  });
}

void startServer();
