import type { Locale } from '../ports/locale';

interface LanguageToggleProps {
  locale: Locale;
  ariaLabel: string;
  variant: 'wine' | 'light';
  onChange: (locale: Locale) => void;
}

export function LanguageToggle({
  locale,
  ariaLabel,
  variant,
  onChange,
}: LanguageToggleProps) {
  const isWine = variant === 'wine';
  const isFa = locale === 'fa';

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      dir="ltr"
      translate="no"
      className={`relative inline-grid shrink-0 grid-cols-2 items-center rounded-full p-0.5 ${
        isWine
          ? 'border border-white/25 bg-black/25'
          : 'border border-[#E3C7CE] bg-[#EFE5E7]'
      }`}
    >
      {/* Animated sliding thumb */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-0.5 bottom-0.5 left-0.5 w-[calc(50%-2px)] rounded-full shadow-sm transition-transform duration-200 ease-out ${
          isWine ? 'bg-[#FDFDFD]' : 'bg-[#72001D]'
        } ${isFa ? 'translate-x-full' : 'translate-x-0'}`}
      />

      <button
        type="button"
        aria-pressed={!isFa}
        onClick={() => onChange('en')}
        className={`relative z-10 min-h-[32px] min-w-[36px] rounded-full px-2 text-[11px] font-extrabold tracking-[0.04em] transition-colors ${
          !isFa
            ? isWine
              ? 'text-[#72001D]'
              : 'text-[#FFFFFF]'
            : isWine
              ? 'text-[#F5E8EC] hover:text-[#FFFFFF]'
              : 'text-[#5C5C5C] hover:text-[#292929]'
        }`}
      >
        EN
      </button>

      <button
        type="button"
        aria-pressed={isFa}
        onClick={() => onChange('fa')}
        className={`tpf-fa relative z-10 min-h-[32px] min-w-[36px] rounded-full px-2 text-[11.5px] font-bold transition-colors ${
          isFa
            ? isWine
              ? 'text-[#72001D]'
              : 'text-[#FFFFFF]'
            : isWine
              ? 'text-[#F5E8EC] hover:text-[#FFFFFF]'
              : 'text-[#5C5C5C] hover:text-[#292929]'
        }`}
      >
        فا
      </button>
    </div>
  );
}
