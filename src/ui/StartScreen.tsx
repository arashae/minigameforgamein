import { useEffect, useRef, useState } from 'react';
import type { GameStrings } from '../ports/locale';
import {
  captureReferredByFromUrl,
  fetchReferralStatus,
  getOrCreateReferralCode,
  registerReferralIdentity,
  validatePlayerProfile,
  type ReferralStatus,
} from '../ports/scoreStore';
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
  onHowToPlay: () => void;
  botResetWarning?: boolean;
}

export function StartScreen({
  strings,
  playerName,
  playerPhone,
  onPlay,
  onLeaderboard,
  onHowToPlay,
  botResetWarning,
}: StartScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const [referredByCode] = useState<string | null>(() => captureReferredByFromUrl());
  const [referredInfo, setReferredInfo] = useState<ReferralStatus | null>(null);
  const [ownReferralInfo, setOwnReferralInfo] = useState<ReferralStatus | null>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  const validation = validatePlayerProfile(playerName, playerPhone);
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

      {/* Main Content */}
      <div className="relative z-10 mt-auto pt-5">
        <h1
          id="start-title"
          ref={headingRef}
          tabIndex={-1}
          className="tpf-display text-[clamp(26px,7.6vw,34px)] leading-[1.26] text-[#FDFDFD]"
        >
          {strings.start.titleLines.map((line, idx) => (
            <span key={idx} className="block">
              {line}
            </span>
          ))}
        </h1>

        <p className="mt-2.5 mb-1 text-[12.5px] font-bold tracking-normal text-[#FDFDFD]">
          {strings.start.tagline}
        </p>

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
          className="mt-3 w-full min-h-[52px] rounded-full bg-[#FDFDFD] text-[#72001D] text-[15.5px] font-extrabold tracking-[0.06em] uppercase shadow-[0_6px_20px_rgba(0,0,0,0.22)] transition-transform hover:bg-white active:scale-[0.98]"
        >
          {strings.start.play}
        </button>

        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onLeaderboard}
            className="w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] px-3 text-[#FFFFFF] text-[12.5px] font-extrabold tracking-[0.04em] uppercase transition-colors hover:bg-white/12 active:scale-[0.98]"
          >
            {strings.start.leaderboard}
          </button>

          <button
            type="button"
            onClick={onHowToPlay}
            className="w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] px-3 text-[#FFFFFF] text-[12.5px] font-extrabold tracking-[0.04em] uppercase transition-colors hover:bg-white/12 active:scale-[0.98]"
          >
            {strings.start.howToPlay}
          </button>
        </div>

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

        {/* Referral status: usage + copy link once a profile is saved,
            otherwise a hint that it unlocks after the first score. */}
        <div
          dir="rtl"
          className="mt-2.5 rounded-2xl border border-white/15 bg-black/20 px-3 py-2 text-[11px] text-[#F4DFE4]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="leading-snug">{strings.start.referralBadge}</span>
            {validation.valid && (
              <button
                type="button"
                onClick={handleCopyReferral}
                className="shrink-0 rounded-full bg-[#FFD75E] px-2.5 py-1 text-[10.5px] font-extrabold text-[#292929] transition-transform active:scale-95"
              >
                {copiedRef ? strings.start.referralCopied : strings.start.copyReferral}
              </button>
            )}
          </div>
          {validation.valid && ownReferralInfo ? (
            <p className="mt-1.5 border-t border-white/10 pt-1.5 font-bold leading-snug text-[#FFD75E]">
              {strings.start.referralUsage(ownReferralInfo.uses, ownReferralInfo.referrerBonusPoints)}
            </p>
          ) : !validation.valid ? (
            <p className="mt-1.5 border-t border-white/10 pt-1.5 font-bold leading-snug text-[#FFD75E]">
              {strings.start.referralLockedHint}
            </p>
          ) : null}
        </div>
      </div>
    </section>
  );
}
