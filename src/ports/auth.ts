const SESSION_KEY = 'gamein8_otp_session_v1';

export interface OtpSession {
  phone: string;
  token: string;
}

export function loadOtpSession(): OtpSession | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<OtpSession>;
    if (typeof parsed.phone === 'string' && typeof parsed.token === 'string' && parsed.phone && parsed.token) {
      return { phone: parsed.phone, token: parsed.token };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveOtpSession(session: OtpSession): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // storage unavailable
  }
}

export function clearOtpSession(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // storage unavailable
  }
}

export async function fetchAuthConfig(): Promise<{ otpEnabled: boolean }> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}api/auth/config`, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return { otpEnabled: false };
    const data = (await res.json()) as { otpEnabled?: unknown };
    return { otpEnabled: Boolean(data.otpEnabled) };
  } catch {
    return { otpEnabled: false };
  }
}

export async function requestOtp(
  phone: string,
): Promise<{ ok: boolean; resendInSec?: number; expiresInSec?: number; error?: string }> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}api/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ phone }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      resendInSec?: number;
      expiresInSec?: number;
      error?: string;
    };
    if (!res.ok) return { ok: false, error: data.error || 'ارسال کد ناموفق بود.' };
    return { ok: true, resendInSec: data.resendInSec ?? 60, expiresInSec: data.expiresInSec ?? 180 };
  } catch {
    return { ok: false, error: 'ارتباط با سرور برقرار نشد.' };
  }
}

export async function verifyOtp(
  phone: string,
  code: string,
): Promise<{ ok: boolean; sessionToken?: string; phone?: string; error?: string }> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}api/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ phone, code }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      sessionToken?: string;
      phone?: string;
      error?: string;
    };
    if (!res.ok || !data.sessionToken || !data.phone) {
      return { ok: false, error: data.error || 'کد تایید نامعتبر است.' };
    }
    saveOtpSession({ phone: data.phone, token: data.sessionToken });
    return { ok: true, sessionToken: data.sessionToken, phone: data.phone };
  } catch {
    return { ok: false, error: 'ارتباط با سرور برقرار نشد.' };
  }
}
