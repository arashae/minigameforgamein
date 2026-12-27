import crypto from 'node:crypto';

export const OTP_TTL_MS = 3 * 60 * 1000;
export const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
export const OTP_MAX_ATTEMPTS = 5;
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(secret: string, phone: string, code: string): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`otp:${phone}:${code}`)
    .digest('hex');
}

export function verifyOtpCodeHash(
  secret: string,
  phone: string,
  code: string,
  expectedHash: string,
): boolean {
  const actual = Buffer.from(hashOtpCode(secret, phone, code), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function signSessionToken(
  secret: string,
  phone: string,
  nowMs = Date.now(),
  ttlMs = SESSION_TTL_MS,
): string {
  const exp = nowMs + ttlMs;
  const payload = `${phone}.${exp}`;
  const sig = crypto
    .createHmac('sha256', secret)
    .update(`sess:${payload}`)
    .digest('hex');
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  secret: string,
  rawToken: unknown,
  nowMs = Date.now(),
): { ok: true; phone: string } | { ok: false } {
  if (typeof rawToken !== 'string') return { ok: false };
  const parts = rawToken.trim().split('.');
  if (parts.length !== 3) return { ok: false };
  const [phone, expRaw, sigHex] = parts;
  if (!/^09\d{9}$/.test(phone)) return { ok: false };
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp < nowMs) return { ok: false };
  if (!/^[0-9a-f]{64}$/i.test(sigHex)) return { ok: false };
  const expectedHex = crypto
    .createHmac('sha256', secret)
    .update(`sess:${phone}.${expRaw}`)
    .digest('hex');
  const actual = Buffer.from(sigHex, 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return { ok: false };
  if (!crypto.timingSafeEqual(actual, expected)) return { ok: false };
  return { ok: true, phone };
}
