import { useCallback, useEffect, useState } from 'react';
import type { LocaleStrings } from '../ports/locale';

interface TutorialOverlayProps {
  strings: LocaleStrings;
  active: boolean;
  stepIndex: number;
  onNext: () => void;
}

interface HighlightBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function TutorialOverlay({
  strings,
  active,
  stepIndex,
  onNext,
}: TutorialOverlayProps) {
  const [box, setBox] = useState<HighlightBox | null>(null);
  const steps = strings.tutorial.steps;
  const step = steps[stepIndex];

  const measureTarget = useCallback(() => {
    if (!active || !step) {
      setBox(null);
      return;
    }
    const target = document.getElementById(step.targetId);
    if (!target) {
      setBox(null);
      return;
    }
    const rect = target.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      setBox(null);
      return;
    }
    setBox({
      left: rect.left - 6,
      top: rect.top - 6,
      width: rect.width + 12,
      height: rect.height + 12,
    });
  }, [active, step]);

  useEffect(() => {
    if (!active) return;
    const rafId = requestAnimationFrame(measureTarget);
    window.addEventListener('resize', measureTarget);
    window.addEventListener('scroll', measureTarget, true);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measureTarget);
      window.removeEventListener('scroll', measureTarget, true);
    };
  }, [active, measureTarget]);

  if (!active || !step) {
    return null;
  }

  const isLast = stepIndex === steps.length - 1;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={strings.tutorial.stepCounter(stepIndex + 1, steps.length)}
      className="fixed inset-0 z-50 flex flex-col items-center justify-end bg-[rgba(10,6,10,0.72)] px-4 pt-4 pb-[max(16px,env(safe-area-inset-bottom))] transition-opacity duration-200"
    >
      {box && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed z-[51] rounded-[12px] border-[3px] border-[#FFD75E] bg-white/[0.06]"
          style={{
            left: `${box.left}px`,
            top: `${box.top}px`,
            width: `${box.width}px`,
            height: `${box.height}px`,
            boxShadow: '0 0 0 4px rgba(255, 215, 94, 0.9), 0 0 22px rgba(255, 215, 94, 0.75)',
          }}
        />
      )}

      <div className="relative z-[52] w-full max-w-[330px] rounded-2xl border-[1.5px] border-[#72001D] bg-[#FDFDFD] px-5 py-4 text-center text-[#292929] shadow-[0_12px_36px_rgba(0,0,0,0.42)]">
        {/* Visual step indicator dots (1-5) */}
        <div className="mb-2.5 flex items-center justify-center gap-1.5" aria-hidden="true">
          {steps.map((_, idx) => {
            const isCurrent = idx === stepIndex;
            const isDone = idx < stepIndex;
            return (
              <span
                key={idx}
                className={`block h-1.5 rounded-full transition-all ${
                  isCurrent
                    ? 'w-5 bg-[#C50032]'
                    : isDone
                      ? 'w-1.5 bg-[#72001D]'
                      : 'w-1.5 bg-[#E3C7CE]'
                }`}
              />
            );
          })}
        </div>

        <h3 className="mb-1.5 text-[13.5px] font-extrabold tracking-[0.02em] text-[#72001D]">
          {strings.tutorial.stepCounter(stepIndex + 1, steps.length)}
        </h3>
        <p className="mb-4 text-[13px] leading-relaxed text-[#292929]">{step.text}</p>
        <button
          type="button"
          onClick={onNext}
          className="w-full min-h-[46px] rounded-full bg-[#C50032] text-[#FFFFFF] text-[14px] font-extrabold tracking-[0.05em] uppercase shadow-[0_4px_12px_rgba(197,0,50,0.28)] transition-transform active:scale-[0.98]"
        >
          {isLast ? strings.tutorial.startPlaying : strings.tutorial.next}
        </button>
      </div>
    </div>
  );
}
