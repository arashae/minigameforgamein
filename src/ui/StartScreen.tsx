import { useEffect, useRef, useState } from 'react';
import type { Locale, LocaleStrings } from '../ports/locale';
import { MAJOR_OPTIONS, UNIVERSITY_OPTIONS } from '../config/gameConfig';
import {
  captureReferredByFromUrl,
  fetchReferralStatus,
  getOrCreateReferralCode,
  registerReferralIdentity,
  validatePlayerProfile,
  type ReferralStatus,
} from '../ports/scoreStore';
import { BrandMark } from './icons';
import { LanguageToggle } from './LanguageToggle';

interface StartScreenProps {
  strings: LocaleStrings;
  locale: Locale;
  playerName: string;
  playerPhone: string;
  playerUniversity: string;
  playerMajor: string;
  onPlayerNameChange: (name: string) => void;
  onPlayerPhoneChange: (phone: string) => void;
  onPlayerUniversityChange: (university: string) => void;
  onPlayerMajorChange: (major: string) => void;
  onLocaleChange: (locale: Locale) => void;
  onPlay: () => void;
  onLeaderboard: () => void;
  onHowToPlay: () => void;
  botResetWarning?: boolean;
}

export function StartScreen({
  strings,
  locale,
  playerName,
  playerPhone,
  playerUniversity,
  playerMajor,
  onPlayerNameChange,
  onPlayerPhoneChange,
  onPlayerUniversityChange,
  onPlayerMajorChange,
  onLocaleChange,
  onPlay,
  onLeaderboard,
  onHowToPlay,
  botResetWarning,
}: StartScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const phoneInputRef = useRef<HTMLInputElement>(null);
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);
  const [referredByCode] = useState<string | null>(() => captureReferredByFromUrl());
  const [referredInfo, setReferredInfo] = useState<ReferralStatus | null>(null);
  const [ownReferralInfo, setOwnReferralInfo] = useState<ReferralStatus | null>(null);
  const isCustomUni = Boolean(playerUniversity) && !UNIVERSITY_OPTIONS.some((o) => o.value === playerUniversity);
  const isCustomMajor = Boolean(playerMajor) && !MAJOR_OPTIONS.some((o) => o.value === playerMajor);
  const [uniOtherMode, setUniOtherMode] = useState(isCustomUni);
  const [majorOtherMode, setMajorOtherMode] = useState(isCustomMajor);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const validation = validatePlayerProfile(playerName, playerPhone, playerUniversity, playerMajor);
  const myRefCode = getOrCreateReferralCode(validation.sanitized.phone);
  const showReferredNotice =
    Boolean(referredByCode) && !(validation.phoneValid && referredByCode === myRefCode);

  // Who referred me (for the referred-by notice).
  useEffect(() => {
    if (!referredByCode) return;
    let cancelled = false;
    void fetchReferralStatus(referredByCode).then((status) => {
      if (!cancelled) setReferredInfo(status);
    });
    return () => {
      cancelled = true;
    };
  }, [referredByCode]);

  // How many times my own invite link has been used. Only meaningful once
  // the phone is valid, since the code is derived from it; uses are counted
  // by the server after a referred friend submits a score.
  useEffect(() => {
    if (!validation.phoneValid) {
      setOwnReferralInfo(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void fetchReferralStatus(myRefCode).then((status) => {
        if (!cancelled) setOwnReferralInfo(status);
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [myRefCode, validation.phoneValid]);

  const handleCopyReferral = () => {
    // The invite code is derived from the phone number and the referred
    // player is shown the referrer's name, so both must be entered first;
    // copying earlier would share a placeholder code that credits nobody.
    if (!validation.valid) {
      setAttemptedSubmit(true);
      if (!validation.nameValid) {
        nameInputRef.current?.focus();
      } else {
        phoneInputRef.current?.focus();
      }
      return;
    }
    registerReferralIdentity(myRefCode, validation.sanitized.name, validation.sanitized.phone);
    const base = typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
    const url = `${base}?ref=${myRefCode}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(url).then(() => {
        setCopiedRef(true);
        setTimeout(() => setCopiedRef(false), 2000);
      }).catch(() => {});
    }
  };
  const showNameError = attemptedSubmit && !validation.nameValid;
  const showPhoneError = attemptedSubmit && !validation.phoneValid;

  const tryStart = (action: () => void) => {
    setAttemptedSubmit(true);
    if (!validation.valid) {
      if (!validation.nameValid) {
        nameInputRef.current?.focus();
      } else if (!validation.phoneValid) {
        phoneInputRef.current?.focus();
      }
      return;
    }
    action();
  };

  return (
    <section
      dir={strings.isRtl ? 'rtl' : 'ltr'}
      className="tpf-screen tpf-start-screen bg-[#72001D] text-[#FDFDFD]"
      aria-labelledby="start-title"
    >
      {/* Top Bar: Gamein 8 · 2027 Badge + EN | فا Toggle */}
      <div className="relative z-10 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 rounded-2xl border border-white/15 bg-white/[0.06] px-3 py-2 shadow-[0_2px_10px_rgba(0,0,0,0.14)]">
          <BrandMark className="h-[27px] w-[18px] text-[#FDFDFD]" />
          <div>
            <strong className="block text-[14px] font-extrabold leading-tight text-[#FDFDFD]">
              {strings.brand.name}
            </strong>
            <small
              dir="ltr"
              translate="no"
              className="tpf-num block text-[10.5px] font-semibold tracking-[0.14em] text-[#E4CBD2]"
            >
              {strings.brand.year}
            </small>
          </div>
        </div>

        <LanguageToggle
          locale={locale}
          ariaLabel={strings.languageToggleAria}
          variant="wine"
          onChange={onLocaleChange}
        />
      </div>

      {/* Main Content */}
      <div className="relative z-10 mt-auto pt-5">
        <h1
          id="start-title"
          ref={headingRef}
          tabIndex={-1}
          className={`tpf-display text-[#FDFDFD] ${
            strings.isRtl
              ? 'text-[clamp(26px,7.6vw,34px)] leading-[1.26]'
              : 'text-[clamp(26px,8.2vw,34px)]'
          }`}
        >
          {strings.start.titleLines.map((line, idx) => (
            <span key={idx} className="block">
              {line}
            </span>
          ))}
        </h1>

        <p
          className={`mt-2.5 mb-1 font-bold text-[#FDFDFD] ${
            strings.isRtl
              ? 'text-[12.5px] tracking-normal'
              : 'text-[10.5px] tracking-[0.22em] uppercase'
          }`}
        >
          {strings.start.tagline}
        </p>

        <p
          dir={strings.start.secondaryLang === 'fa' ? 'rtl' : 'ltr'}
          lang={strings.start.secondaryLang}
          className={`w-fit text-[13px] font-medium text-[#E4CBD2] ${
            strings.start.secondaryLang === 'fa' ? 'tpf-fa' : ''
          }`}
        >
          {strings.start.secondarySubtitle}
        </p>

        {botResetWarning && (
          <div
            role="alert"
            dir={strings.isRtl ? 'rtl' : 'ltr'}
            className="mt-3 rounded-2xl border border-[#FFD75E] bg-[#3A0010]/95 px-3.5 py-2.5 text-[12px] font-bold leading-relaxed text-[#FFD75E] shadow-md"
          >
            {strings.start.botResetWarning}
          </div>
        )}

        {/* Pre-Game Player Registration Form (Required Name + Phone) */}
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            tryStart(onPlay);
          }}
          className="mt-4 space-y-3 rounded-2xl border border-white/15 bg-black/20 p-3.5 shadow-[0_4px_16px_rgba(0,0,0,0.16)]"
        >
          <div>
            <label
              htmlFor="start-player-name"
              className="mb-1 flex items-center justify-between text-[11px] font-bold tracking-[0.04em] text-[#F4DFE4]"
            >
              <span>{strings.start.teamNameLabel}</span>
              <span aria-hidden="true" className="text-[#FFD75E]">
                *
              </span>
            </label>
            <input
              ref={nameInputRef}
              id="start-player-name"
              name="playerName"
              type="text"
              autoComplete="name"
              maxLength={32}
              required
              aria-invalid={showNameError}
              aria-describedby={showNameError ? 'start-name-error' : undefined}
              value={playerName}
              onChange={(e) => onPlayerNameChange(e.target.value)}
              placeholder={strings.start.teamNamePlaceholder}
              dir="auto"
              className={`min-h-[42px] w-full rounded-xl border bg-black/25 px-3 text-[13.5px] font-semibold text-[#FFFFFF] placeholder:text-[#E4CBD2]/60 focus:outline-none ${
                showNameError
                  ? 'border-[#FFD75E] ring-1 ring-[#FFD75E]'
                  : 'border-white/25 focus:border-[#FFD75E]'
              }`}
            />
            {showNameError && (
              <p
                id="start-name-error"
                role="alert"
                className="mt-1 text-[11.5px] font-semibold text-[#FFD75E]"
              >
                {strings.start.teamNameError}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="start-player-phone"
              className="mb-1 flex items-center justify-between text-[11px] font-bold tracking-[0.04em] text-[#F4DFE4]"
            >
              <span>{strings.start.phoneLabel}</span>
              <span aria-hidden="true" className="text-[#FFD75E]">
                *
              </span>
            </label>
            <input
              ref={phoneInputRef}
              id="start-player-phone"
              name="playerPhone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              required
              aria-invalid={showPhoneError}
              aria-describedby={showPhoneError ? 'start-phone-error' : undefined}
              value={playerPhone}
              onChange={(e) => onPlayerPhoneChange(e.target.value)}
              placeholder={strings.start.phonePlaceholder}
              dir="ltr"
              className={`tpf-num min-h-[42px] w-full rounded-xl border bg-black/25 px-3 text-left text-[13.5px] font-semibold text-[#FFFFFF] placeholder:text-[#E4CBD2]/60 focus:outline-none ${
                showPhoneError
                  ? 'border-[#FFD75E] ring-1 ring-[#FFD75E]'
                  : 'border-white/25 focus:border-[#FFD75E]'
              }`}
            />
            {showPhoneError && (
              <p
                id="start-phone-error"
                role="alert"
                className="mt-1 text-[11.5px] font-semibold text-[#FFD75E]"
              >
                {strings.start.phoneError}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="start-player-university"
                dir={strings.isRtl ? 'rtl' : 'ltr'}
                className="mb-1 flex items-center justify-between text-[11px] font-bold tracking-[0.04em] text-[#F4DFE4]"
              >
                <span>{strings.start.universityLabel}</span>
              </label>
              <select
                id="start-player-university"
                value={uniOtherMode ? '__other__' : playerUniversity}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__other__') {
                    setUniOtherMode(true);
                    if (UNIVERSITY_OPTIONS.some((o) => o.value === playerUniversity)) {
                      onPlayerUniversityChange('');
                    }
                  } else {
                    setUniOtherMode(false);
                    onPlayerUniversityChange(v);
                  }
                }}
                dir={strings.isRtl ? 'rtl' : 'ltr'}
                className="min-h-[40px] w-full rounded-xl border border-white/25 bg-[#3A0010] px-2.5 text-[12.5px] font-medium text-[#FFFFFF] focus:border-[#FFD75E] focus:outline-none"
              >
                <option value="">{strings.start.selectOptional}</option>
                {UNIVERSITY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {strings.isRtl ? opt.fa : opt.en}
                  </option>
                ))}
                <option value="__other__">{strings.start.otherOption}</option>
              </select>
              {uniOtherMode && (
                <input
                  type="text"
                  maxLength={48}
                  value={playerUniversity}
                  onChange={(e) => onPlayerUniversityChange(e.target.value)}
                  placeholder={strings.start.universityOtherPlaceholder}
                  dir="auto"
                  className="mt-1.5 min-h-[38px] w-full rounded-xl border border-white/25 bg-black/25 px-3 text-[12.5px] font-medium text-[#FFFFFF] placeholder:text-[#E4CBD2]/60 focus:border-[#FFD75E] focus:outline-none"
                />
              )}
            </div>

            <div>
              <label
                htmlFor="start-player-major"
                dir={strings.isRtl ? 'rtl' : 'ltr'}
                className="mb-1 flex items-center justify-between text-[11px] font-bold tracking-[0.04em] text-[#F4DFE4]"
              >
                <span>{strings.start.majorLabel}</span>
              </label>
              <select
                id="start-player-major"
                value={majorOtherMode ? '__other__' : playerMajor}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === '__other__') {
                    setMajorOtherMode(true);
                    if (MAJOR_OPTIONS.some((o) => o.value === playerMajor)) {
                      onPlayerMajorChange('');
                    }
                  } else {
                    setMajorOtherMode(false);
                    onPlayerMajorChange(v);
                  }
                }}
                dir={strings.isRtl ? 'rtl' : 'ltr'}
                className="min-h-[40px] w-full rounded-xl border border-white/25 bg-[#3A0010] px-2.5 text-[12.5px] font-medium text-[#FFFFFF] focus:border-[#FFD75E] focus:outline-none"
              >
                <option value="">{strings.start.selectOptional}</option>
                {MAJOR_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {strings.isRtl ? opt.fa : opt.en}
                  </option>
                ))}
                <option value="__other__">{strings.start.otherOption}</option>
              </select>
              {majorOtherMode && (
                <input
                  type="text"
                  maxLength={48}
                  value={playerMajor}
                  onChange={(e) => onPlayerMajorChange(e.target.value)}
                  placeholder={strings.start.majorOtherPlaceholder}
                  dir="auto"
                  className="mt-1.5 min-h-[38px] w-full rounded-xl border border-white/25 bg-black/25 px-3 text-[12.5px] font-medium text-[#FFFFFF] placeholder:text-[#E4CBD2]/60 focus:border-[#FFD75E] focus:outline-none"
                />
              )}
            </div>
          </div>

          <div
            role="note"
            dir={strings.isRtl ? 'rtl' : 'ltr'}
            className="rounded-xl border border-[#FFD75E]/60 bg-[#FFD75E]/15 px-3 py-2 text-center text-[11.5px] font-bold leading-snug text-[#FFF4CC]"
          >
            {strings.isRtl
              ? '⚠ استفاده از هوش مصنوعی، بات و ابزارهای خودکار مجاز نیست؛ رفتار بازی شما ذخیره و بررسی می‌شود.'
              : '⚠ Do not use AI, bots, or automation — gameplay behavior is saved and reviewed.'}
          </div>

          <button
            type="submit"
            className="mt-1 w-full min-h-[48px] rounded-full bg-[#FDFDFD] text-[#72001D] text-[14.5px] font-extrabold tracking-[0.06em] uppercase shadow-[0_6px_20px_rgba(0,0,0,0.22)] transition-transform hover:bg-white active:scale-[0.98]"
          >
            {strings.start.play}
          </button>
        </form>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onLeaderboard}
            className="w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] px-3 text-[#FFFFFF] text-[12.5px] font-extrabold tracking-[0.04em] uppercase transition-colors hover:bg-white/12 active:scale-[0.98]"
          >
            {strings.start.leaderboard}
          </button>

          <button
            type="button"
            onClick={() => tryStart(onHowToPlay)}
            className="w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] px-3 text-[#FFFFFF] text-[12.5px] font-extrabold tracking-[0.04em] uppercase transition-colors hover:bg-white/12 active:scale-[0.98]"
          >
            {strings.start.howToPlay}
          </button>
        </div>
        {showReferredNotice && referredByCode && (
          <div
            role="note"
            dir={strings.isRtl ? 'rtl' : 'ltr'}
            className="mt-2.5 rounded-2xl border border-[#FFD75E]/60 bg-[#FFD75E]/15 px-3 py-2 text-[11.5px] font-bold leading-snug text-[#FFF4CC]"
          >
            {referredInfo?.referrerName
              ? strings.start.referredByNotice(referredInfo.referrerName)
              : strings.start.referredByUnknownNotice(referredByCode)}
          </div>
        )}

        <div
          dir={strings.isRtl ? 'rtl' : 'ltr'}
          className="mt-2.5 rounded-2xl border border-white/15 bg-black/20 px-3 py-2 text-[11px] text-[#F4DFE4]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="leading-snug">{strings.start.referralBadge}</span>
            <button
              type="button"
              onClick={handleCopyReferral}
              className="shrink-0 rounded-full bg-[#FFD75E] px-2.5 py-1 text-[10.5px] font-extrabold text-[#292929] transition-transform active:scale-95"
            >
              {copiedRef ? strings.start.referralCopied : strings.start.copyReferral}
            </button>
          </div>
          {validation.phoneValid && ownReferralInfo && (
            <p className="mt-1.5 border-t border-white/10 pt-1.5 font-bold leading-snug text-[#FFD75E]">
              {strings.start.referralUsage(ownReferralInfo.uses, ownReferralInfo.referrerBonusPoints)}
            </p>
          )}
        </div>

      </div>
    </section>
  );
}
