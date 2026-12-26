import { useEffect, useRef, useState } from 'react';
import type { GameStrings } from '../ports/locale';
import {
  captureReferredByFromUrl,
  fetchReferralStatus,
  getOrCreateReferralCode,
  registerReferralIdentity,
  validatePlayerProfile,
  type PlayerProfile,
  type ReferralStatus,
} from '../ports/scoreStore';
import { MAJOR_OPTIONS, UNIVERSITY_OPTIONS } from '../config/gameConfig';
import { FactoryBackdrop } from './FactoryBackdrop';
import { BrandMark } from './icons';

interface StartScreenProps {
  strings: GameStrings;
  // Sign-up credentials, collected here before play (prefilled for
  // returning players). Play is gated on a valid profile.
  playerName: string;
  playerPhone: string;
  playerUniversity?: string;
  playerMajor?: string;
  onSubmitProfile: (profile: PlayerProfile) => void;
  onPlay: () => void;
  onLeaderboard: () => void;
  botResetWarning?: boolean;
}

export function StartScreen({
  strings,
  playerName,
  playerPhone,
  playerUniversity = '',
  playerMajor = '',
  onSubmitProfile,
  onPlay,
  onLeaderboard,
  botResetWarning,
}: StartScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [refPopupOpen, setRefPopupOpen] = useState(false);
  const [referredByCode] = useState<string | null>(() => captureReferredByFromUrl());
  const [referredInfo, setReferredInfo] = useState<ReferralStatus | null>(null);
  const [ownReferralInfo, setOwnReferralInfo] = useState<ReferralStatus | null>(null);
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
  const [attemptedPlay, setAttemptedPlay] = useState(false);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (!refPopupOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRefPopupOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [refPopupOpen]);

  const validation = validatePlayerProfile(draftName, draftPhone, draftUniversity, draftMajor);
  const showNameError = attemptedPlay && !validation.nameValid;
  const showPhoneError = attemptedPlay && !validation.phoneValid;
  const handlePlayClick = () => {
    setAttemptedPlay(true);
    if (!validation.valid) return;
    onSubmitProfile(validation.sanitized);
    onPlay();
  };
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

  // How many times my own invite link has been used. Only known once a
  // profile is saved, since the code is derived from the phone; uses are
  // counted by the server after a referred friend submits a score.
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
    if (!validation.valid) return;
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

  return (
    <section
      dir="rtl"
      className="tpf-screen tpf-start-screen bg-[#72001D] text-[#FDFDFD]"
      aria-labelledby="start-title"
    >
      {/* Moving factory backdrop, same as the gameplay screen */}
      <FactoryBackdrop variant="dark" />

      {/* Top Bar: Gamein 8 · 2027 Badge */}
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
      </div>

      {/* Title, centered on both axes */}
      <div className="relative z-10 grid flex-1 place-content-center py-3 text-center">
        <h1
          id="start-title"
          ref={headingRef}
          tabIndex={-1}
          className="tpf-display text-[clamp(30px,9vw,40px)] leading-[1.3] text-[#FDFDFD]"
        >
          {strings.start.titleLines.map((line, idx) => (
            <span key={idx} className="block">
              {line}
            </span>
          ))}
        </h1>

        <p className="mt-3 text-[13px] font-bold tracking-normal text-[#F4DFE4]">
          {strings.start.tagline}
        </p>
      </div>

      {/* Controls */}
      <div className="relative z-10">

        {botResetWarning && (
          <div
            role="alert"
            dir="rtl"
            className="mt-3 rounded-2xl border border-[#FFD75E] bg-[#3A0010]/95 px-3.5 py-2.5 text-[12px] font-bold leading-relaxed text-[#FFD75E] shadow-md"
          >
            {strings.start.botResetWarning}
          </div>
        )}

        {/* Sign-up form, collected before play. Returning players
            get it prefilled from their saved profile. */}
        <div className="mt-4 space-y-2.5 rounded-[20px] bg-[#FDFDFD] p-4 text-start shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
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
              value={draftPhone}
              onChange={(e) => {
                setDraftPhone(e.target.value);
                
              }}
              placeholder={strings.gameOver.phonePlaceholder}
              dir="ltr"
              className={`tpf-num min-h-[40px] w-full rounded-xl border bg-[#F5F3F7] px-3 text-left text-[13px] font-semibold text-[#292929] placeholder:text-[#5C5C5C]/50 focus:bg-white focus:outline-none ${
                showPhoneError ? 'border-[#C50032]' : 'border-[#E3C7CE] focus:border-[#72001D]'
              }`}
            />
            {showPhoneError && (
              <p role="alert" className="mt-1 text-[11px] font-semibold text-[#C50032]">
                {strings.gameOver.phoneError}
              </p>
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

        <div
          role="note"
          dir="rtl"
          className="mt-3 rounded-xl border border-[#FFD75E]/60 bg-[#FFD75E]/15 px-3 py-2 text-center text-[11.5px] font-bold leading-snug text-[#FFF4CC]"
        >
          {strings.start.antiAiNotice}
        </div>

        <button
          type="button"
          onClick={handlePlayClick}
          className={`mt-3 w-full min-h-[52px] rounded-full text-[15.5px] font-extrabold uppercase shadow-[0_6px_20px_rgba(0,0,0,0.22)] transition-all active:scale-[0.98] ${
            validation.valid
              ? 'bg-[#FDFDFD] text-[#72001D] hover:bg-white'
              : 'bg-white/25 text-white/70 shadow-none'
          }`}
        >
          {strings.start.play}
        </button>

        <button
          type="button"
          onClick={onLeaderboard}
          className="mt-2.5 w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] px-3 text-[#FFFFFF] text-[12.5px] font-extrabold uppercase transition-colors hover:bg-white/12 active:scale-[0.98]"
        >
          {strings.start.leaderboard}
        </button>

        {showReferredNotice && referredByCode && (
          <div
            role="note"
            dir="rtl"
            className="mt-2.5 rounded-2xl border border-[#FFD75E]/60 bg-[#FFD75E]/15 px-3 py-2 text-[11.5px] font-bold leading-snug text-[#FFF4CC]"
          >
            {referredInfo?.referrerName
              ? strings.start.referredByNotice(referredInfo.referrerName)
              : strings.start.referredByUnknownNotice(referredByCode)}
          </div>
        )}

        <button
          type="button"
          onClick={() => setRefPopupOpen(true)}
          className="mt-2.5 w-full min-h-[46px] rounded-full border-[1.5px] border-[#FFD75E]/80 bg-[#FFD75E]/10 px-3 text-[#FFD75E] text-[12.5px] font-extrabold uppercase transition-colors hover:bg-[#FFD75E]/20 active:scale-[0.98]"
        >
          {strings.start.referralTitle}
        </button>
      </div>

      {refPopupOpen && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4"
          dir="rtl"
          onClick={() => setRefPopupOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="referral-popup-title"
            className="relative w-full max-w-[360px] rounded-[20px] bg-[#FDFDFD] p-5 pt-6 text-[#292929] shadow-[0_12px_32px_rgba(0,0,0,0.35)]"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              autoFocus
              onClick={() => setRefPopupOpen(false)}
              aria-label={strings.start.referralCloseAria}
              className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-[#F5F3F7] text-[15px] font-black leading-none text-[#72001D] transition-transform active:scale-95"
            >
              ×
            </button>

            <h2 id="referral-popup-title" className="tpf-display pr-10 text-[19px] text-[#72001D]">
              {strings.start.referralTitle}
            </h2>

            <p className="mt-2.5 text-[13px] font-semibold leading-relaxed text-[#292929]">
              {strings.start.referralBadge}
            </p>

            <p className="mt-3 rounded-xl bg-[#FFF8E1] px-3 py-2 text-[12px] font-bold leading-snug text-[#72001D]">
              {strings.start.referralReceived(
                validation.valid && ownReferralInfo ? ownReferralInfo.referrerBonusPoints : 0,
              )}
            </p>
            {!validation.valid && (
              <p className="mt-2 text-[11.5px] font-bold leading-snug text-[#5C5C5C]">
                {strings.start.referralLockedHint}
              </p>
            )}

            <button
              type="button"
              onClick={handleCopyReferral}
              disabled={!validation.valid}
              className="mt-4 w-full min-h-[48px] rounded-full bg-[#72001D] text-[14px] font-extrabold text-[#FFFFFF] shadow-[0_6px_18px_rgba(114,0,29,0.3)] transition-transform hover:bg-[#8E0024] active:scale-[0.98] disabled:bg-[#EFE5E7] disabled:text-[#5C5C5C] disabled:shadow-none"
            >
              {copiedRef ? strings.start.referralCopied : strings.start.copyReferral}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
