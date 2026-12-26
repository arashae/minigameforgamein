import { useEffect, useRef, useState } from 'react';
import type { GameStrings } from '../ports/locale';
import {
  captureReferredByFromUrl,
  fetchReferralStatus,
  deriveLegacyReferralCode,
  getOrCreateReferralCode,
  registerReferralIdentity,
  validatePlayerProfile,
  type ReferralStatus,
} from '../ports/scoreStore';
import { FactoryBackdrop } from './FactoryBackdrop';
import { BrandMark } from './icons';

interface StartScreenProps {
  strings: GameStrings;
  // Saved profile from a previous score submission (empty for new players).
  // Credentials are only collected after a playthrough, on the game-over
  // screen; here the saved profile just powers the referral status.
  playerName: string;
  playerPhone: string;
  onPlay: () => void;
  onLeaderboard: () => void;
  botResetWarning?: boolean;
}

export function StartScreen({
  strings,
  playerName,
  playerPhone,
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

  const validation = validatePlayerProfile(playerName, playerPhone);
  const myRefCode = getOrCreateReferralCode(validation.sanitized.phone);
  const myLegacyRefCode = validation.phoneValid ? deriveLegacyReferralCode(validation.sanitized.phone) : null;
  const isSelfReferral =
    validation.phoneValid && (referredByCode === myRefCode || referredByCode === myLegacyRefCode);
  const showReferredNotice = Boolean(referredByCode) && !isSelfReferral;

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
      <div className="relative z-10 grid flex-1 place-content-center py-6 text-center">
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

        <div
          role="note"
          dir="rtl"
          className="mt-4 rounded-xl border border-[#FFD75E]/60 bg-[#FFD75E]/15 px-3 py-2 text-center text-[11.5px] font-bold leading-snug text-[#FFF4CC]"
        >
          {strings.start.antiAiNotice}
        </div>

        <button
          type="button"
          onClick={onPlay}
          className="mt-3 w-full min-h-[52px] rounded-full bg-[#FDFDFD] text-[#72001D] text-[15.5px] font-extrabold uppercase shadow-[0_6px_20px_rgba(0,0,0,0.22)] transition-transform hover:bg-white active:scale-[0.98]"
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
