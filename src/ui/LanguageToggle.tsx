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

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      dir="ltr"
      translate="no"
      className={`inline-flex shrink-0 items-center rounded-full p-0.5 ${
        isWine
          ? 'border border-white/25 bg-black/20'
          : 'border border-[#E3C7CE] bg-[#EFE5E7]'
      }`}
    >
      <button
        type="button"
        aria-pressed={locale === 'en'}
        onClick={() => onChange('en')}
        className={`min-h-[32px] min-w-[32px] rounded-full px-2 text-[11px] font-extrabold tracking-[0.04em] transition-colors ${
          locale === 'en'
            ? isWine
              ? 'bg-[#FDFDFD] text-[#72001D] shadow-sm'
              : 'bg-[#72001D] text-[#FFFFFF] shadow-sm'
            : isWine
              ? 'bg-transparent text-[#F5E8EC] hover:text-[#FFFFFF]'
              : 'bg-transparent text-[#5C5C5C] hover:text-[#292929]'
        }`}
      >
        EN
      </button>

      <button
        type="button"
        aria-pressed={locale === 'fa'}
        onClick={() => onChange('fa')}
        className={`tpf-fa min-h-[32px] min-w-[32px] rounded-full px-2 text-[11.5px] font-bold transition-colors ${
          locale === 'fa'
            ? isWine
              ? 'bg-[#FDFDFD] text-[#72001D] shadow-sm'
              : 'bg-[#72001D] text-[#FFFFFF] shadow-sm'
            : isWine
              ? 'bg-transparent text-[#F5E8EC] hover:text-[#FFFFFF]'
              : 'bg-transparent text-[#5C5C5C] hover:text-[#292929]'
        }`}
      >
        فا
      </button>
    </div>
  );
}
