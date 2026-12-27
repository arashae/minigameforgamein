import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  generateOtpCode,
  hashOtpCode,
  signSessionToken,
  verifyOtpCodeHash,
  verifySessionToken,
} from '../otp';

describe('OTP auth helpers', () => {
  const secret = 'test-secret-key-for-otp-unit-tests';
  const phone = '09123456789';

  it('generates 6-digit numeric codes', () => {
    const code = generateOtpCode();
    assert.match(code, /^\d{6}$/);
  });

  it('verifies matching OTP hash and rejects wrong code or phone', () => {
    const hash = hashOtpCode(secret, phone, '482910');
    assert.equal(verifyOtpCodeHash(secret, phone, '482910', hash), true);
    assert.equal(verifyOtpCodeHash(secret, phone, '482911', hash), false);
    assert.equal(verifyOtpCodeHash(secret, '09120000000', '482910', hash), false);
    assert.equal(verifyOtpCodeHash('other-secret', phone, '482910', hash), false);
  });

  it('signs and verifies stateless session tokens and rejects expired or tampered tokens', () => {
    const now = 1_700_000_000_000;
    const token = signSessionToken(secret, phone, now, 60_000);
    assert.deepEqual(verifySessionToken(secret, token, now + 30_000), { ok: true, phone });
    assert.deepEqual(verifySessionToken(secret, token, now + 60_001), { ok: false });
    assert.deepEqual(verifySessionToken(secret, token.replace(phone, '09120000000'), now), { ok: false });
    assert.deepEqual(verifySessionToken('other-secret', token, now), { ok: false });
    assert.deepEqual(verifySessionToken(secret, 'bad-token', now), { ok: false });
  });
});
