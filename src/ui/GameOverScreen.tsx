import { useEffect, useRef, useState } from 'react';
import { formatMoney, type GameStrings } from '../ports/locale';
import { FactoryBackdrop } from './FactoryBackdrop';
import { CanIcon, CoinIcon, HomeIcon, PlayIcon, SunIcon, TrophyIcon, WrenchIcon } from './icons';

interface GameOverScreenProps {
  strings: GameStrings;
  finalScore: number;
  finalMoney: number;
  totalInvested: number;
  wavesPassed: number;
  totalOrders: number;
  rank: number;
  lossReason?: string;
  saveStatus?: 'saving' | 'saved' | 'failed' | 'blocked_bot' | 'pending_review' | 'needs_profile';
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
  saveStatus,
  onRetrySubmit,
  onPlayAgain,
  onLeaderboard,
  onHome,
}: GameOverScreenProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [shownScore, setShownScore] = useState(0);

  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  // Score counts up like the win animation.
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || finalScore <= 0) {
      setShownScore(finalScore);
      return;
    }
    const start = performance.now();
    const duration = 1100;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      setShownScore(Math.round(finalScore * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [finalScore]);

  const stats = [
    { icon: <SunIcon className="h-5 w-5 text-[#E8A90C]" />, value: String(wavesPassed), label: strings.gameOver.waves },
    { icon: <CanIcon className="h-5 w-5" />, value: String(totalOrders), label: strings.gameOver.orders },
    { icon: <TrophyIcon className="h-5 w-5 text-[#72001D]" />, value: rank > 0 ? `#${rank}` : '—', label: strings.gameOver.rank },
  ];

  return (
    <section
      dir="rtl"
      className="tpf-screen relative overflow-hidden bg-[#292929] pt-[calc(env(safe-area-inset-top,0px)+28px)] text-[#FDFDFD]"
      aria-labelledby="gameover-title"
    >
      <FactoryBackdrop variant="dark" />
      <header className="tpf-rise-in relative z-[1]">
        <h1
          id="gameover-title"
          ref={headingRef}
          tabIndex={-1}
          className="tpf-display text-[clamp(30px,9.5vw,40px)] text-[#FDFDFD]"
        >
          {strings.gameOver.title}
        </h1>
      </header>

      <div className="tpf-rise-in relative z-[1] mt-4 rounded-[20px] bg-[#FDFDFD] p-4.5 text-[#292929] shadow-[0_12px_32px_rgba(0,0,0,0.28)]" style={{ animationDelay: '0.08s' }}>
        <b
          dir="ltr"
          translate="no"
          className="tpf-display tpf-num my-1 block break-words text-center text-[clamp(38px,12vw,52px)] leading-tight text-[#72001D]"
        >
          {strings.leaderboard.formatPts(shownScore)}
        </b>
        <div className="mb-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[12px] font-semibold text-[#5C5C5C]">
          <span className="inline-flex items-center gap-1.5">
            <CoinIcon className="h-4.5 w-4.5" />
            {strings.gameOver.cashLabel}: <b dir="ltr" translate="no" className="tpf-num text-[#292929]">{formatMoney(finalMoney)}</b>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <WrenchIcon className="h-4 w-4 text-[#72001D]" />
            {strings.gameOver.investedLabel}: <b dir="ltr" translate="no" className="tpf-num text-[#292929]">{formatMoney(totalInvested)}</b>
          </span>
        </div>
        {saveStatus === 'blocked_bot' && (
          <div role="alert" dir="rtl" className="mb-2.5 rounded-xl border border-[#C50032]/50 bg-[#FFF1F3] px-3 py-2.5 text-start text-[11.5px] font-bold leading-relaxed text-[#72001D]">
            استفاده از هوش مصنوعی، بات یا ابزارهای خودکار در این مسابقه مجاز نیست. این امتیاز ثبت نشد — رفتار بازی ذخیره و بررسی می‌شود؛ لطفاً یک دست جدید بدون ابزار کمکی بازی کنید.
          </div>
        )}
        {saveStatus === 'pending_review' && (
          <div role="status" dir="rtl" className="mb-2.5 rounded-xl border border-amber-400/60 bg-amber-50 px-3 py-2.5 text-start text-[11.5px] font-bold leading-relaxed text-amber-900">
            امتیاز شما ذخیره شد و برای بررسی فنی در صف تایید قرار گرفت؛ پس از تایید در جدول نمایش داده می‌شود.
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

        <div className="mt-2.5 grid grid-cols-3 gap-2 border-t border-[#EFE5E7] pt-3.5">
          {stats.map((stat, i) => (
            <div
              key={stat.label}
              className="tpf-shop-card-in flex flex-col items-center gap-1 rounded-[14px] bg-[#FBF4F6] px-2 py-2.5"
              style={{ animationDelay: `${0.15 + i * 0.09}s` }}
            >
              {stat.icon}
              <b dir="ltr" translate="no" className="tpf-num text-[20px] leading-none text-[#292929]">
                {stat.value}
              </b>
              <small className="block text-[10px] font-semibold uppercase text-[#5C5C5C]">
                {stat.label}
              </small>
            </div>
          ))}
        </div>
      </div>

      <div className="relative z-[1] mt-auto grid gap-2.5 pt-4">
        <button
          type="button"
          onClick={onPlayAgain}
          className="tpf-rise-in flex w-full min-h-[52px] items-center justify-center gap-2 rounded-full bg-[#C50032] text-[#FFFFFF] text-[15px] font-extrabold uppercase shadow-[0_6px_18px_rgba(197,0,50,0.3)] transition-transform active:scale-[0.98]"
          style={{ animationDelay: '0.35s' }}
        >
          <PlayIcon className="h-5 w-5" />
          {strings.gameOver.playAgain}
        </button>

        <button
          type="button"
          onClick={onLeaderboard}
          className="tpf-rise-in flex w-full min-h-[46px] items-center justify-center gap-2 rounded-full border-[1.5px] border-white/80 bg-white/[0.04] text-[#FFFFFF] text-[14px] font-extrabold uppercase transition-colors hover:bg-white/10 active:scale-[0.98]"
          style={{ animationDelay: '0.43s' }}
        >
          <TrophyIcon className="h-5 w-5" />
          {strings.gameOver.viewLeaderboard}
        </button>

        <button
          type="button"
          onClick={onHome}
          className="tpf-rise-in flex w-full min-h-[46px] items-center justify-center gap-2 rounded-full border-[1.5px] border-white/80 bg-white/[0.04] text-[#FFFFFF] text-[14px] font-extrabold uppercase transition-colors hover:bg-white/10 active:scale-[0.98]"
          style={{ animationDelay: '0.51s' }}
        >
          <HomeIcon className="h-5 w-5" />
          {strings.gameOver.home}
        </button>
      </div>
    </section>
  );
}
