import type { StationArtId } from '../config/gameConfig';

interface IconProps {
  className?: string;
}

export function BrandMark({ className = 'w-5 h-[30px]' }: IconProps) {
  return (
    <svg viewBox="0 0 24 36" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d="M2 3h20l-8 15 8 15H2l8-15Z" />
    </svg>
  );
}

export function BoltIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d="M13 2 3 14h8l-1 8 11-13h-8Z" />
    </svg>
  );
}

export function SoundIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d="M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6" />
    </svg>
  );
}

export function MuteIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d="M4 9h4l5-4v14l-5-4H4zM17 10l4 4m0-4-4 4" />
    </svg>
  );
}

export function TrophyIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d="M7 3h10v5a5 5 0 0 1-10 0zM7 5H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4m-5 2v5m-4 3h8m-10 0h12" />
    </svg>
  );
}

export function BackIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d="m14 6-6 6 6 6" />
    </svg>
  );
}

export function NextIcon({ className = 'w-[15px] h-[15px]' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}

export function PlusIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function MinusIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d="M5 12h14" />
    </svg>
  );
}

export function InfoIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5m0-8v.2" />
    </svg>
  );
}

export function CheckIcon({ className = 'w-3.5 h-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={3}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}

interface MachineGlyphProps {
  art: StationArtId;
  className?: string;
}

export function MachineGlyph({ art, className = 'w-6 h-6' }: MachineGlyphProps) {
  return (
    <svg viewBox="0 0 40 40" className={`shrink-0 ${className}`} aria-hidden="true">
      {art === 'source' && (
        <g className="tpf-tomato">
          <path
            d="M20 12.5c0-3 1-5.5 3.5-7.5m-3.5 7.5c-3.5-1.5-7-1-9.2 1.3m9.2-1.3c3.5-1.5 7-1 9.2 1.3"
            fill="none"
            stroke="#cce5a0"
            strokeWidth="2"
          />
          <circle cx="20" cy="24" r="10.5" fill="#f66772" stroke="#fff1eb" strokeWidth="1.8" />
          <path d="M13.5 20.5c-.8 1.2-1.3 2.6-1.3 4" fill="none" stroke="#ffd3cd" strokeWidth="2" />
        </g>
      )}
      {art === 'mixer' && (
        <>
          <path
            d="M7 19h26l-1.8 9.5A8.5 8.5 0 0 1 23.2 35h-6.4a8.5 8.5 0 0 1-8-6.5Z"
            fill="#f66772"
            stroke="#fff1eb"
            strokeWidth="1.8"
          />
          <path d="M6.5 19h27" stroke="#fff1eb" strokeWidth="1.8" />
          <g className="tpf-stirrer">
            <path d="M20 6.5v10m-4.5 5.5h9" fill="none" stroke="#fff1eb" strokeWidth="2" />
          </g>
          <rect x="13" y="3" width="14" height="4" rx="2" fill="#ffd6a4" />
        </>
      )}
      {art === 'packaging' && (
        <>
          <path d="M9 32.5V10h22v22.5" fill="none" stroke="#fff1eb" strokeWidth="1.8" />
          <g className="tpf-press">
            <path d="M20 5v7" fill="none" stroke="#fff1eb" strokeWidth="2" />
            <rect x="12.5" y="12" width="15" height="4.5" rx="2" fill="#ffd6a4" />
          </g>
          <rect
            x="12.5"
            y="20"
            width="15"
            height="11"
            rx="2"
            fill="#f66772"
            stroke="#fff1eb"
            strokeWidth="1.6"
          />
          <path d="M12.5 24h15" stroke="#fff1eb" strokeWidth="2" />
          <path d="M6 32.5h28" stroke="#fff1eb" strokeWidth="1.8" />
        </>
      )}
      {art === 'delivery' && (
        <g className="tpf-truck">
          <path
            d="M4 12h20v14H4Zm20 4.5h6l6 5.5v4H24Z"
            fill="#f66772"
            stroke="#fff1eb"
            strokeWidth="1.8"
          />
          <path d="M27 19h2.5l2.8 3H27Z" fill="#fff1eb" />
          <path d="M8 16h9m-9 4h5" fill="none" stroke="#fff1eb" strokeWidth="1.6" />
          <g className="tpf-wheel">
            <circle cx="11" cy="27" r="4" fill="#292929" stroke="#fff1eb" strokeWidth="1.6" />
            <path d="M11 24.5v5" stroke="#fff1eb" strokeWidth="1.4" />
          </g>
          <g className="tpf-wheel">
            <circle cx="29" cy="27" r="4" fill="#292929" stroke="#fff1eb" strokeWidth="1.6" />
            <path d="M29 24.5v5" stroke="#fff1eb" strokeWidth="1.4" />
          </g>
        </g>
      )}
    </svg>
  );
}
