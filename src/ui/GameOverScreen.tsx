import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatMoney, type GameStrings } from '../ports/locale';
import {
  normalizePhoneNumber,
  sanitizeTeamName,
  validatePlayerProfile,
  type PlayerProfile,
} from '../ports/scoreStore';
import { MAJOR_OPTIONS, UNIVERSITY_OPTIONS } from '../config/gameConfig';
import { CheckIcon } from './icons';

interface GameOverScreenProps {
  strings: GameStrings;
  finalScore: number;
  finalMoney: number;
  totalInvested: number;
  wavesPassed: number;
  totalOrders: number;
  rank: number;
  lossReason?: string;
  playerName: string;
  playerPhone: string;
  playerUniversity?: string;
  playerMajor?: string;
  // 'needs_profile': the run finished without saved credentials, so the
  // score is only submitted once this form is filled in.
  saveStatus?: 'saving' | 'saved' | 'failed' | 'blocked_bot' | 'needs_profile';
  onRetrySubmit?: () => void;
  onSubmitProfile: (profile: PlayerProfile) => void;
  onPlayAgain: () => void;
  onLeaderboard: () => void;
  onHome: () => void;
}

export function GameOverScreen({
  strings,
  finalScore,
  finalMoney,
  totalInvested,
  wavesPassed,
  totalOrders,
  rank,
  lossReason,
  playerName,
  playerPhone,
  playerUniversity = '',
  playerMajor = '',
  saveStatus,
  onRetrySubmit,
  onSubmitProfile,
  onPlayAgain,
  onLeaderboard,
  onHome,
}: GameOverScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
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
  const [attemptedSave, setAttemptedSave] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const needsProfile = saveStatus === 'needs_profile';

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    setDraftName(playerName);
  }, [playerName]);

  useEffect(() => {
    setDraftPhone(playerPhone);
  }, [playerPhone]);

  useEffect(() => {
    setDraftUniversity(playerUniversity);
  }, [playerUniversity]);

  useEffect(() => {
    setDraftMajor(playerMajor);
  }, [playerMajor]);

  const validation = validatePlayerProfile(draftName, draftPhone, draftUniversity, draftMajor);
  const isDirty =
    sanitizeTeamName(draftName) !== sanitizeTeamName(playerName) ||
    normalizePhoneNumber(draftPhone) !== normalizePhoneNumber(playerPhone) ||
    draftUniversity !== playerUniversity ||
    draftMajor !== playerMajor;

  const showNameError = attemptedSave && !validation.nameValid;
  const showPhoneError = attemptedSave && !validation.phoneValid;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setAttemptedSave(true);
    if (!validation.valid) return;
    onSubmitProfile(validation.sanitized);
    setAttemptedSave(false);
    setJustSaved(true);
    setTimeout(() => setJustSaved(false), 1800);
  };

  return (
    <section
      dir="rtl"
      className="tpf-screen bg-[#292929] pt-[calc(env(safe-area-inset-top,0px)+28px)] text-[#FDFDFD]"
      aria-labelledby="gameover-title"
    >
      <header>
        <h1
          id="gameover-title"
          ref={headingRef}
          tabIndex={-1}
          className="tpf-display text-[clamp(30px,9.5vw,40px)] text-[#FDFDFD]"
        >
          {strings.gameOver.title}
        </h1>
      </header>

      <div className="mt-4 rounded-[20px] bg-[#FDFDFD] p-4.5 text-[#292929] shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
        <p className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-[#5C5C5C]">
          {strings.gameOver.finalScore}
        </p>
        <b
          dir="ltr"
          translate="no"
          className="tpf-display tpf-num my-2 block break-words text-[clamp(30px,9.5vw,42px)] text-[#72001D]"
        >
          {strings.leaderboard.formatPts(finalScore)}
        </b>
        <div className="mb-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] font-semibold text-[#5C5C5C]">
          <span className="inline-flex items-center gap-1">{strings.gameOver.cashLabel}: <b dir="ltr" translate="no" className="tpf-num text-[#292929]">{formatMoney(finalMoney)}</b></span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">{strings.gameOver.investedLabel}: <b dir="ltr" translate="no" className="tpf-num text-[#292929]">{formatMoney(totalInvested)}</b></span>
        </div>
        {saveStatus === 'blocked_bot' && (
          <div role="alert" dir="rtl" className="mb-2.5 rounded-xl border border-[#C50032]/50 bg-[#FFF1F3] px-3 py-2.5 text-start text-[11.5px] font-bold leading-relaxed text-[#72001D]">
            استفاده از هوش مصنوعی، بات یا ابزارهای خودکار در این مسابقه مجاز نیست. این امتیاز ثبت نشد — رفتار بازی ذخیره و بررسی می‌شود؛ لطفاً یک دست جدید بدون ابزار کمکی بازی کنید.
          </div>
        )}
        {saveStatus === 'failed' && (
          <div role="alert" className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-[#C50032]/40 bg-[#FFF1F3] px-3 py-2 text-[11.5px] font-semibold text-[#72001D]">
            <span>ثبت امتیاز در سرور ناموفق بود. لطفاً دوباره تلاش کنید.</span>
            {onRetrySubmit && (
              <button type="button" onClick={onRetrySubmit} className="shrink-0 rounded-lg bg-[#72001D] px-2.5 py-1 text-[11px] font-bold text-white">
                تلاش مجدد
              </button>
            )}
          </div>
        )}
        {lossReason && (
          <div dir="rtl" className="mb-2.5 rounded-xl border border-[#E3C7CE] bg-[#F7E7EB]/70 px-3 py-2 text-start text-[11.5px] font-semibold text-[#72001D]">
            <span className="block text-[10px] font-extrabold uppercase tracking-[0.06em] text-[#A66275]">
              {strings.gameOver.lossReasonTitle}
            </span>
            {lossReason}
          </div>
        )}

        <div className="mt-2.5 flex justify-between gap-2 border-t border-[#EFE5E7] pt-3">
          <div>
            <b dir="ltr" translate="no" className="tpf-num block text-[20px] text-[#292929]">
              {wavesPassed}
            </b>
            <small className="block text-[10px] font-semibold tracking-[0.08em] uppercase text-[#5C5C5C]">
              {strings.gameOver.waves}
            </small>
          </div>
          <div>
            <b dir="ltr" translate="no" className="tpf-num block text-[20px] text-[#292929]">
              {totalOrders}
            </b>
            <small className="block text-[10px] font-semibold tracking-[0.08em] uppercase text-[#5C5C5C]">
              {strings.gameOver.orders}
            </small>
          </div>
          <div>
            <b dir="ltr" translate="no" className="tpf-num block text-[20px] text-[#72001D]">
              #{rank}
            </b>
            <small className="block text-[10px] font-semibold tracking-[0.08em] uppercase text-[#5C5C5C]">
              {strings.gameOver.rank}
            </small>
          </div>
        </div>

        {/* Credentials for saving the score, collected after the run.
            Returning players get them prefilled and can just edit. */}
        <form noValidate onSubmit={handleSubmit} className="mt-3.5 space-y-2.5 border-t border-[#EFE5E7] pt-3">
          {needsProfile && (
            <div>
              <p className="text-[13px] font-extrabold text-[#72001D]">{strings.gameOver.credsTitle}</p>
              <p className="mt-0.5 text-[11.5px] font-semibold leading-snug text-[#5C5C5C]">
                {strings.gameOver.credsNote}
              </p>
            </div>
          )}
          <div>
            <label
              htmlFor="gameover-player-name"
              className="mb-1 block text-[10px] font-bold tracking-[0.06em] uppercase text-[#5C5C5C]"
            >
              {strings.gameOver.teamNameLabel}
            </label>
            <input
              id="gameover-player-name"
              type="text"
              autoComplete="name"
              maxLength={32}
              value={draftName}
              onChange={(e) => {
                setDraftName(e.target.value);
                if (justSaved) setJustSaved(false);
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
              htmlFor="gameover-player-phone"
              className="mb-1 block text-[10px] font-bold tracking-[0.06em] uppercase text-[#5C5C5C]"
            >
              {strings.gameOver.phoneLabel}
            </label>
            <input
              id="gameover-player-phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={20}
              value={draftPhone}
              onChange={(e) => {
                setDraftPhone(e.target.value);
                if (justSaved) setJustSaved(false);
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
                htmlFor="gameover-player-university"
                className="mb-1 block text-[10px] font-bold tracking-[0.06em] uppercase text-[#5C5C5C]"
              >
                {strings.gameOver.universityLabel}
              </label>
              <select
                id="gameover-player-university"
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
                  if (justSaved) setJustSaved(false);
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
                htmlFor="gameover-player-major"
                className="mb-1 block text-[10px] font-bold tracking-[0.06em] uppercase text-[#5C5C5C]"
              >
                {strings.gameOver.majorLabel}
              </label>
              <select
                id="gameover-player-major"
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
                  if (justSaved) setJustSaved(false);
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

          <button
            type="submit"
            disabled={saveStatus === 'saving' || (!needsProfile && !isDirty && !justSaved)}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-1 rounded-full bg-[#72001D] px-3.5 text-[13px] font-extrabold text-[#FFFFFF] transition-colors hover:bg-[#8E0024] disabled:bg-[#EFE5E7] disabled:text-[#5C5C5C]"
          >
            {justSaved && !needsProfile ? (
              <>
                <CheckIcon className="h-3.5 w-3.5" />
                <span>{strings.gameOver.savedName}</span>
              </>
            ) : (
              <span>{needsProfile ? strings.gameOver.saveScore : strings.gameOver.saveName}</span>
            )}
          </button>
        </form>
      </div>

      <div className="mt-auto grid gap-2.5 pt-4">
        <button
          type="button"
          onClick={onPlayAgain}
          className="w-full min-h-[48px] rounded-full bg-[#C50032] text-[#FFFFFF] text-[14px] font-extrabold tracking-[0.05em] uppercase shadow-[0_6px_18px_rgba(197,0,50,0.3)] transition-transform active:scale-[0.98]"
        >
          {strings.gameOver.playAgain}
        </button>

        <button
          type="button"
          onClick={onLeaderboard}
          className="w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] text-[#FFFFFF] text-[14px] font-extrabold tracking-[0.05em] uppercase transition-colors hover:bg-white/10 active:scale-[0.98]"
        >
          {strings.gameOver.viewLeaderboard}
        </button>

        <button
          type="button"
          onClick={onHome}
          className="w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] text-[#FFFFFF] text-[14px] font-extrabold tracking-[0.05em] uppercase transition-colors hover:bg-white/10 active:scale-[0.98]"
        >
          {strings.gameOver.home}
        </button>
      </div>
    </section>
  );
}
