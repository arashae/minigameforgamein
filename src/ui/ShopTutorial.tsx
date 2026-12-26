import { useCallback, useEffect, useState } from 'react';

export interface ShopTutorialStep {
  targetId: string;
  text: string;
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Spotlight tutorial for the shop, same language as the game tutorial. */
export function ShopTutorial({
  steps,
  stepIndex,
  onNext,
  onSkip,
}: {
  steps: ShopTutorialStep[];
  stepIndex: number;
  onNext: () => void;
  onSkip: () => void;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const step = steps[stepIndex];
  const isLast = stepIndex >= steps.length - 1;

  const measure = useCallback(() => {
    if (!step) return;
    const el = document.getElementById(step.targetId);
    if (!el) {
      setBox(null);
      return;
    }
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const r = el.getBoundingClientRect();
    setBox({ left: r.left - 6, top: r.top - 6, width: r.width + 12, height: r.height + 12 });
  }, [step]);

  useEffect(() => {
    const t = setTimeout(measure, 60);
    window.addEventListener('resize', measure);
    return () => {
      clearTimeout(t);
      window.removeEventListener('resize', measure);
    };
  }, [measure]);

  if (!step) return null;

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-black/55" role="dialog" aria-modal="true">
      {box && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-[20px] border-[2.5px] border-[#FFD75E] shadow-[0_0_0_9999px_rgba(0,0,0,0.35),0_0_24px_rgba(255,215,94,0.65)] transition-all duration-300"
          style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
        />
      )}
      <div
        className={`absolute inset-x-4 mx-auto max-w-[420px] rounded-[20px] bg-[#FDFDFD] p-4.5 text-[#292929] shadow-[0_16px_40px_rgba(0,0,0,0.4)] ${
          box && box.top > window.innerHeight * 0.45
            ? 'top-[calc(env(safe-area-inset-top,0px)+18px)]'
            : 'bottom-[calc(env(safe-area-inset-bottom,0px)+18px)]'
        }`}
      >
        <div className="mb-2 flex items-center justify-between">
          <span className="flex gap-1.5" aria-hidden="true">
            {steps.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${i === stepIndex ? 'w-5 bg-[#C50032]' : 'w-1.5 bg-[#E3C7CE]'}`}
              />
            ))}
          </span>
          {!isLast && (
            <button type="button" onClick={onSkip} className="text-[11.5px] font-bold text-[#5C5C5C]">
              رد کردن آموزش
            </button>
          )}
        </div>
        <p className="text-[13.5px] font-semibold leading-relaxed">{step.text}</p>
        <button
          type="button"
          onClick={onNext}
          className="mt-3.5 w-full min-h-[46px] rounded-full bg-[#C50032] text-[14px] font-extrabold text-white shadow-[0_6px_18px_rgba(197,0,50,0.35)] transition-transform active:scale-[0.98]"
        >
          {isLast ? 'بزن بریم خرید!' : 'بعدی'}
        </button>
      </div>
    </div>
  );
}
