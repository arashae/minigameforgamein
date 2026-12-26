export function FactoryBackdrop({ variant = 'light' }: { variant?: 'light' | 'dark' }) {
  const ink = variant === 'dark' ? '#FFFFFF' : '#72001D';
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 800 1000"
      preserveAspectRatio="xMidYMax slice"
      className={`pointer-events-none fixed inset-0 z-0 h-full w-full ${variant === 'dark' ? 'opacity-[0.14]' : 'opacity-[0.075]'}`}
    >
      <defs>
        <symbol id="tpf-hg" viewBox="0 0 24 36">
          <ellipse cx="12" cy="2" rx="11" ry="1.6" />
          <path d="M1.5 3.5Q12 8.5 22.5 3.5Q16.5 12 13 17.5Q12 19 11 17.5Q7.5 12 1.5 3.5Z" />
          <path d="M11 20Q12 18.5 13 20Q16.5 25 22.5 32.5Q12 29.5 1.5 32.5Q7.5 25 11 20Z" />
          <ellipse cx="12" cy="34.4" rx="11" ry="1.6" />
        </symbol>
        <pattern id="tpf-hg-pat" width="120" height="110" patternUnits="userSpaceOnUse">
          <use href="#tpf-hg" x="8" y="6" width="26" height="39" />
          <use href="#tpf-hg" x="68" y="61" width="26" height="39" transform="rotate(180 81 80.5)" />
        </pattern>
      </defs>
      <g fill={ink}>
        <rect width="800" height="1000" fill="url(#tpf-hg-pat)" opacity="0.32" />
        <path d="M0 1000V800l100-55v55l100-55v55l100-55v55l100-55v255z" />
        <rect x="330" y="640" width="38" height="270" />
        <rect x="392" y="700" width="30" height="210" />
        <circle cx="349" cy="612" r="24" opacity="0.5" />
        <circle cx="372" cy="566" r="32" opacity="0.4" />
        <circle cx="406" cy="508" r="40" opacity="0.3" />
        <path d="M520 1000V850h130v-45h90v196z" />
        <rect y="940" width="800" height="12" opacity="0.6" />
        <rect x="60" y="905" width="46" height="35" />
        <rect x="250" y="905" width="46" height="35" />
        <rect x="480" y="905" width="46" height="35" />
        <g fill="none" stroke={ink}>
          <circle
            className="tpf-gear-spin"
            cx="650"
            cy="700"
            r="46"
            strokeWidth="16"
            strokeDasharray="14 8.1"
          />
          <circle cx="650" cy="700" r="20" strokeWidth="8" />
          <circle
            className="tpf-gear-spin tpf-gear-rev"
            cx="560"
            cy="770"
            r="30"
            strokeWidth="12"
            strokeDasharray="9 5.7"
          />
          <path d="M130 600h200M130 600v-120h-90M440 760h80" strokeWidth="10" />
        </g>
      </g>
    </svg>
  );
}
