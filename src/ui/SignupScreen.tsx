import { useEffect, useRef, useState } from 'react';
import type { GameStrings } from '../ports/locale';
import { normalizeDigits, validatePlayerProfile, type PlayerProfile } from '../ports/scoreStore';
import { clearOtpSession, loadOtpSession, requestOtp, verifyOtp } from '../ports/auth';
import { MAJOR_OPTIONS, UNIVERSITY_OPTIONS } from '../config/gameConfig';
import { FactoryBackdrop } from './FactoryBackdrop';
import { BackIcon, BrandMark } from './icons';

interface SignupScreenProps {
  strings: GameStrings;
  playerName: string;
  playerPhone: string;
  playerUniversity?: string;
  playerMajor?: string;
  otpEnabled?: boolean;
  onSubmit: (profile: PlayerProfile) => void;
  onBack: () => void;
}

// Sign-up page shown after pressing Play, before the game starts.
export function SignupScreen({
  strings,
  playerName,
  playerPhone,
  playerUniversity = '',
  playerMajor = '',
  otpEnabled = false,
  onSubmit,
  onBack,
}: SignupScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const otpInputRef = useRef<HTMLInputElement>(null);
  const [draftName, setDraftName] = useState(playerName);
  const [draftPhone, setDraftPhone] = useState(playerPhone);
  const [draftUniversity, setDraftUniversity] = useState(playerUniversity);
  const [draftMajor, setDraftMajor] = useState(playerMajor);
  const [uniOtherMode, setUniOtherMode] = useState(
    Boolean(playerUniversity) && !UNIVERSITY_OPTIONS.some((o) => o.value === playerUniversity),
  );
  const [majorOtherMode, setMajorOtherMode] = useState(
    Boolean(playerMajor) && !MAJOR_OPTIONS.some((o) => o.value === playerMajor),
  );
  const [attempted, setAttempted] = useState(false);
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(() => loadOtpSession()?.phone ?? null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpMsg, setOtpMsg] = useState('');
  const [otpError, setOtpError] = useState('');
  const [resendLeft, setResendLeft] = useState(0);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (resendLeft <= 0) return;
    const t = window.setTimeout(() => setResendLeft((v) => Math.max(0, v - 1)), 1000);
    return () => window.clearTimeout(t);
  }, [resendLeft]);

  useEffect(() => {
    if (otpSent) {
      otpInputRef.current?.focus({ preventScroll: true });
    }
  }, [otpSent]);

  const formatCountdown = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  const validation = validatePlayerProfile(draftName, draftPhone, draftUniversity, draftMajor);
  const showNameError = attempted && !validation.nameValid;
  const showPhoneError = attempted && !validation.phoneValid;
  const isPhoneVerified = !otpEnabled || (validation.phoneValid && verifiedPhone === validation.sanitized.phone);

  const handleRequestOtp = async () => {
    setAttempted(true);
    setOtpError('');
    setOtpMsg('');
    if (!validation.phoneValid || otpBusy || resendLeft > 0) return;
    setOtpBusy(true);
    const res = await requestOtp(validation.sanitized.phone);
    setOtpBusy(false);
    if (!res.ok) {
      setOtpError(res.error || 'ارسال کد ناموفق بود.');
      return;
    }
    setOtpSent(true);
    setResendLeft(res.resendInSec ?? 60);
    setOtpMsg('کد تایید به شماره شما ارسال شد.');
  };

  const handleVerifyOtp = async () => {
    setOtpError('');
    setOtpMsg('');
    if (!validation.phoneValid || otpBusy) return;
    const cleanCode = normalizeDigits(otpCode).replace(/\D/g, '').slice(0, 6);
    if (cleanCode.length !== 6) {
      setOtpError('کد تایید باید ۶ رقم باشد.');
      return;
    }
    setOtpBusy(true);
    const res = await verifyOtp(validation.sanitized.phone, cleanCode);
    setOtpBusy(false);
    if (!res.ok || !res.phone) {
      setOtpError(res.error || 'کد تایید نامعتبر است.');
      otpInputRef.current?.focus();
      return;
    }
    setVerifiedPhone(res.phone);
    setOtpSent(false);
    setOtpCode('');
    setOtpMsg('شماره موبایل با موفقیت تایید شد.');
  };

  const handleChangePhone = () => {
    clearOtpSession();
    setVerifiedPhone(null);
    setOtpSent(false);
    setOtpCode('');
    setOtpMsg('');
    setOtpError('');
  };

  const handleStart = () => {
    setAttempted(true);
    if (!validation.valid) return;
    if (!isPhoneVerified) {
      setOtpError('لطفاً ابتدا شماره موبایل خود را با کد تایید احراز کنید.');
      return;
    }
    onSubmit(validation.sanitized);
  };

  return (
    <section
      dir="rtl"
      className="tpf-screen tpf-start-screen bg-[#72001D] text-[#FDFDFD]"
      aria-labelledby="signup-title"
    >
      <FactoryBackdrop variant="dark" />
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 rounded-2xl border border-white/15 bg-white/[0.06] px-3 py-2 shadow-[0_2px_10px_rgba(0,0,0,0.14)]">
          <BrandMark className="h-[27px] w-[18px] text-[#FDFDFD]" />
          <div>
            <strong className="block text-[14px] font-extrabold leading-tight text-[#FDFDFD]">
              {strings.brand.name}
            </strong>
            <small dir="ltr" translate="no" className="tpf-num block text-[10.5px] font-semibold tracking-[0.14em] text-[#E4CBD2]">
              {strings.brand.year}
            </small>
          </div>
        </div>
        <button
          type="button"
          onClick={onBack}
          aria-label="بازگشت"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-white/25 bg-white/[0.06] text-white transition-transform active:scale-95"
        >
          <BackIcon className="h-5 w-5 -scale-x-100" />
        </button>
      </div>

      <div className="relative z-10 mt-8 text-center">
        <h1
          id="signup-title"
          ref={headingRef}
          tabIndex={-1}
          className="tpf-display text-[clamp(26px,8vw,34px)] leading-[1.3] text-[#FDFDFD]"
        >
          ثبت‌نام مدیر کارخانه
        </h1>
        <p className="mt-2 text-[12.5px] font-bold text-[#F4DFE4]">
          اطلاعاتت را وارد کن تا امتیازت در جدول ثبت شود.
        </p>
      </div>

      <div className="relative z-10">
        {/* Sign-up form, collected before play. Returning players
            get it prefilled from their saved profile. */}
        <div className="mt-5 space-y-3 rounded-[20px] bg-[#FDFDFD] p-4.5 text-start shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
          <div>
            <label
              htmlFor="start-player-name"
              className="mb-1 block text-[10px] font-bold uppercase text-[#5C5C5C]"
            >
              {strings.gameOver.teamNameLabel}
            </label>
            <input
              id="start-player-name"
              type="text"
              autoComplete="name"
              maxLength={32}
              value={draftName}
              onChange={(e) => {
                setDraftName(e.target.value);
                
              }}
              placeholder={strings.gameOver.teamNamePlaceholder}
              dir="auto"
              className={`min-h-[40px] w-full rounded-xl border bg-[#F5F3F7] px-3 text-[13px] font-semibold text-[#292929] placeholder:text-[#5C5C5C]/50 focus:bg-white focus:outline-none ${
                showNameError ? 'border-[#C50032]' : 'border-[#E3C7CE] focus:border-[#72001D]'
              }`}
            />
            {showNameError && (
              <p role="alert" className="mt-1 text-[11px] font-semibold text-[#C50032]">
                {strings.gameOver.teamNameError}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="start-player-phone"
              className="mb-1 block text-[10px] font-bold uppercase text-[#5C5C5C]"
            >
              {strings.gameOver.phoneLabel}
            </label>
            <input
              id="start-player-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              disabled={otpEnabled && isPhoneVerified}
              value={draftPhone}
              onChange={(e) => {
                const next = e.target.value;
                setDraftPhone(next);
                if (otpSent || otpError || otpMsg) {
                  setOtpSent(false);
                  setOtpCode('');
                  setOtpError('');
                  setOtpMsg('');
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && otpEnabled && !isPhoneVerified && !otpSent && validation.phoneValid) {
                  e.preventDefault();
                  void handleRequestOtp();
                }
              }}
              placeholder={strings.gameOver.phonePlaceholder}
              dir="ltr"
              className={`tpf-num min-h-[42px] w-full rounded-xl border bg-[#F5F3F7] px-3 text-left text-[13px] font-semibold text-[#292929] placeholder:text-[#5C5C5C]/50 focus:bg-white focus:outline-none disabled:opacity-75 ${
                showPhoneError ? 'border-[#C50032]' : isPhoneVerified && otpEnabled ? 'border-[#2E7D32]/50 bg-[#F3FAF3]' : 'border-[#E3C7CE] focus:border-[#72001D]'
              }`}
            />
            {showPhoneError && (
              <p role="alert" className="mt-1 text-[11px] font-semibold text-[#C50032]">
                {strings.gameOver.phoneError}
              </p>
            )}
            {otpEnabled && (
              <div className="mt-2.5">
                {isPhoneVerified ? (
                  <div
                    role="status"
                    className="flex min-h-[40px] items-center justify-between gap-2 rounded-xl border border-[#2E7D32]/30 bg-[#E8F5E9] px-3 py-1.5 text-[11.5px] font-bold text-[#1B5E20]"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span aria-hidden="true" className="grid h-5 w-5 place-items-center rounded-full bg-[#2E7D32] text-[11px] text-white">✓</span>
                      شماره موبایل تایید شد
                    </span>
                    <button
                      type="button"
                      onClick={handleChangePhone}
                      className="min-h-[30px] rounded-lg border border-[#72001D]/40 bg-white px-2.5 text-[10.5px] font-bold text-[#72001D] transition-colors hover:bg-[#FBF4F6] active:scale-95"
                    >
                      تغییر شماره
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5 rounded-xl border border-[#E3C7CE] bg-[#FBF4F6] p-3">
                    {!otpSent ? (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#5C5C5C]">
                          برای ورود، کد تایید پیامک می‌شود.
                        </span>
                        <button
                          type="button"
                          disabled={otpBusy || resendLeft > 0 || !validation.phoneValid}
                          onClick={() => void handleRequestOtp()}
                          className="min-h-[40px] shrink-0 rounded-xl bg-[#72001D] px-3.5 text-[11.5px] font-extrabold text-white shadow-sm transition-transform active:scale-95 disabled:opacity-45"
                        >
                          {otpBusy ? 'در حال ارسال...' : resendLeft > 0 ? formatCountdown(resendLeft) : 'ارسال کد تایید'}
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-[#5C5C5C]">
                          <span>
                            کد ۶ رقمی به <b dir="ltr" className="tpf-num text-[#292929]">{validation.sanitized.phone}</b> ارسال شد
                          </span>
                          <button
                            type="button"
                            disabled={otpBusy || resendLeft > 0}
                            onClick={() => void handleRequestOtp()}
                            className="shrink-0 text-[10.5px] font-bold text-[#72001D] disabled:text-[#5C5C5C]/70"
                          >
                            {resendLeft > 0 ? `ارسال مجدد (${formatCountdown(resendLeft)})` : 'ارسال مجدد کد'}
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            ref={otpInputRef}
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            aria-label="کد تایید ۶ رقمی"
                            maxLength={6}
                            value={otpCode}
                            onChange={(e) => {
                              const cleaned = normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, 6);
                              setOtpCode(cleaned);
                              if (otpError) setOtpError('');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && otpCode.length === 6 && !otpBusy) {
                                e.preventDefault();
                                void handleVerifyOtp();
                              }
                            }}
                            placeholder="••••••"
                            dir="ltr"
                            className="tpf-num min-h-[44px] flex-1 rounded-xl border border-[#E3C7CE] bg-white px-3 text-center text-[18px] font-extrabold tracking-[0.35em] text-[#292929] placeholder:tracking-[0.25em] placeholder:text-[#5C5C5C]/40 focus:border-[#72001D] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={otpBusy || otpCode.length !== 6}
                            onClick={() => void handleVerifyOtp()}
                            className="min-h-[44px] shrink-0 rounded-xl bg-[#2E7D32] px-4 text-[12px] font-extrabold text-white shadow-sm transition-transform active:scale-95 disabled:opacity-45"
                          >
                            {otpBusy ? 'بررسی...' : 'تایید کد'}
                          </button>
                        </div>
                      </>
                    )}
                    {otpMsg && <p role="status" className="text-[11px] font-semibold text-[#2E7D32]">{otpMsg}</p>}
                    {otpError && <p role="alert" className="text-[11px] font-semibold text-[#C50032]">{otpError}</p>}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="start-player-university"
                className="mb-1 block text-[10px] font-bold uppercase text-[#5C5C5C]"
              >
                {strings.gameOver.universityLabel}
              </label>
              <select
                id="start-player-university"
                value={uniOtherMode ? '__other__' : draftUniversity}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__other__') {
                    setUniOtherMode(true);
                    if (UNIVERSITY_OPTIONS.some((o) => o.value === draftUniversity)) {
                      setDraftUniversity('');
                    }
                  } else {
                    setUniOtherMode(false);
                    setDraftUniversity(v);
                  }
                  
                }}
                dir="rtl"
                className="min-h-[40px] w-full rounded-xl border border-[#E3C7CE] bg-[#F5F3F7] px-2.5 text-[12.5px] font-medium text-[#292929] focus:border-[#72001D] focus:outline-none"
              >
                <option value="">{strings.gameOver.selectOptional}</option>
                {UNIVERSITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="__other__">{strings.gameOver.otherOption}</option>
              </select>
              {uniOtherMode && (
                <input
                  type="text"
                  maxLength={48}
                  value={draftUniversity}
                  onChange={(e) => setDraftUniversity(e.target.value)}
                  placeholder={strings.gameOver.universityOtherPlaceholder}
                  dir="auto"
                  className="mt-1.5 min-h-[38px] w-full rounded-xl border border-[#E3C7CE] bg-[#F5F3F7] px-3 text-[12.5px] font-medium text-[#292929] placeholder:text-[#5C5C5C]/50 focus:border-[#72001D] focus:outline-none"
                />
              )}
            </div>

            <div>
              <label
                htmlFor="start-player-major"
                className="mb-1 block text-[10px] font-bold uppercase text-[#5C5C5C]"
              >
                {strings.gameOver.majorLabel}
              </label>
              <select
                id="start-player-major"
                value={majorOtherMode ? '__other__' : draftMajor}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__other__') {
                    setMajorOtherMode(true);
                    if (MAJOR_OPTIONS.some((o) => o.value === draftMajor)) {
                      setDraftMajor('');
                    }
                  } else {
                    setMajorOtherMode(false);
                    setDraftMajor(v);
                  }
                  
                }}
                dir="rtl"
                className="min-h-[40px] w-full rounded-xl border border-[#E3C7CE] bg-[#F5F3F7] px-2.5 text-[12.5px] font-medium text-[#292929] focus:border-[#72001D] focus:outline-none"
              >
                <option value="">{strings.gameOver.selectOptional}</option>
                {MAJOR_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
                <option value="__other__">{strings.gameOver.otherOption}</option>
              </select>
              {majorOtherMode && (
                <input
                  type="text"
                  maxLength={48}
                  value={draftMajor}
                  onChange={(e) => setDraftMajor(e.target.value)}
                  placeholder={strings.gameOver.majorOtherPlaceholder}
                  dir="auto"
                  className="mt-1.5 min-h-[38px] w-full rounded-xl border border-[#E3C7CE] bg-[#F5F3F7] px-3 text-[12.5px] font-medium text-[#292929] placeholder:text-[#5C5C5C]/50 focus:border-[#72001D] focus:outline-none"
                />
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleStart}
          className={`mt-4 w-full min-h-[52px] rounded-full text-[15.5px] font-extrabold uppercase shadow-[0_6px_20px_rgba(0,0,0,0.22)] transition-all active:scale-[0.98] ${
            validation.valid && isPhoneVerified
              ? 'bg-[#FDFDFD] text-[#72001D] hover:bg-white'
              : 'bg-white/25 text-white/70 shadow-none'
          }`}
        >
          شروع بازی
        </button>
      </div>
    </section>
  );
}
