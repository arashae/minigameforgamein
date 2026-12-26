import { useEffect, useRef } from 'react';
import { formatMoney, type GameStrings } from '../ports/locale';

interface GameOverScreenProps {
  strings: GameStrings;
  finalScore: number;
  finalMoney: number;
  totalInvested: number;
  wavesPassed: number;
  totalOrders: number;
  rank: number;
  lossReason?: string;
  saveStatus?: 'saving' | 'saved' | 'failed' | 'blocked_bot' | 'needs_profile';
  onRetrySubmit?: () => void;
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
  saveStatus,
  onRetrySubmit,
  onPlayAgain,
  onLeaderboard,
  onHome,
}: GameOverScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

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
        <p className="text-[10.5px] font-bold uppercase text-[#5C5C5C]">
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
            <span className="block text-[10px] font-extrabold uppercase text-[#A66275]">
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
            <small className="block text-[10px] font-semibold uppercase text-[#5C5C5C]">
              {strings.gameOver.waves}
            </small>
          </div>
          <div>
            <b dir="ltr" translate="no" className="tpf-num block text-[20px] text-[#292929]">
              {totalOrders}
            </b>
            <small className="block text-[10px] font-semibold uppercase text-[#5C5C5C]">
              {strings.gameOver.orders}
            </small>
          </div>
          <div>
            <b dir="ltr" translate="no" className="tpf-num block text-[20px] text-[#72001D]">
              #{rank}
            </b>
            <small className="block text-[10px] font-semibold uppercase text-[#5C5C5C]">
              {strings.gameOver.rank}
            </small>
          </div>
        </div>

      </div>

      <div className="mt-auto grid gap-2.5 pt-4">
        <button
          type="button"
          onClick={onPlayAgain}
          className="w-full min-h-[48px] rounded-full bg-[#C50032] text-[#FFFFFF] text-[14px] font-extrabold uppercase shadow-[0_6px_18px_rgba(197,0,50,0.3)] transition-transform active:scale-[0.98]"
        >
          {strings.gameOver.playAgain}
        </button>

        <button
          type="button"
          onClick={onLeaderboard}
          className="w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] text-[#FFFFFF] text-[14px] font-extrabold uppercase transition-colors hover:bg-white/10 active:scale-[0.98]"
        >
          {strings.gameOver.viewLeaderboard}
        </button>

        <button
          type="button"
          onClick={onHome}
          className="w-full min-h-[46px] rounded-full border-[1.5px] border-white/80 bg-white/[0.04] text-[#FFFFFF] text-[14px] font-extrabold uppercase transition-colors hover:bg-white/10 active:scale-[0.98]"
        >
          {strings.gameOver.home}
        </button>
      </div>
    </section>
  );
}
