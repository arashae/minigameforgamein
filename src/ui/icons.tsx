import type { ReactNode } from 'react';
import type { StationArtId } from '../config/gameConfig';

interface IconProps {
  className?: string;
}

// Gamein 2027 logo, rendered as a currentColor mask over the logo PNG so
// it stays white on the start screen and maroon in the game header.
export function BrandMark({ className = 'w-5 h-[30px]' }: IconProps) {
  const mask = `url(${import.meta.env.BASE_URL}assets/gamein2027-logo.png) center / contain no-repeat`;
  return (
    <span
      aria-hidden="true"
      className={`block shrink-0 bg-current ${className}`}
      style={{ mask, WebkitMask: mask }}
    />
  );
}

export function BoltIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d="M13 2 3 14h8l-1 8 11-13h-8Z" />
    </svg>
  );
}


// Theme-matched SVG icons (replace device-dependent emoji glyphs).
function strokeIcon(className: string, children: ReactNode) {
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
      {children}
    </svg>
  );
}

export function PauseIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect x="6" y="4" width="4" height="16" rx="1.2" />
      <rect x="14" y="4" width="4" height="16" rx="1.2" />
    </svg>
  );
}

export function LockIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return strokeIcon(className, (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" fill="currentColor" stroke="none" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      <circle cx="12" cy="15.5" r="1.6" fill="#FDFDFD" stroke="none" />
    </>
  ));
}

export function UnlockIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return strokeIcon(className, (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 7.7-1.4" />
      <circle cx="12" cy="15.5" r="1.6" fill="currentColor" stroke="none" />
    </>
  ));
}

export function SunIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return strokeIcon(className, (
    <>
      <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />
      <path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5 5l1.7 1.7M17.3 17.3 19 19M19 5l-1.7 1.7M6.7 17.3 5 19" />
    </>
  ));
}

export function CoinIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="#FFD75E" stroke="#E8A90C" strokeWidth="1.6" />
      <circle cx="12" cy="12" r="5.6" fill="none" stroke="#E8A90C" strokeWidth="1.4" />
      <path d="M12 8.6v6.8M9.8 10.2c.5-.7 3.9-.7 4.4.2.4.8-.3 1.4-2.2 1.6-1.9.2-2.6.8-2.2 1.6.5.9 3.9.9 4.4.2" fill="none" stroke="#B45309" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function CanIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
      <rect x="6" y="3.5" width="12" height="17" rx="2" fill="#C50032" />
      <rect x="6" y="3.5" width="12" height="3" rx="1.5" fill="#E4CBD2" />
      <rect x="6" y="17.5" width="12" height="3" rx="1.5" fill="#8F0023" />
      <circle cx="12" cy="12" r="3" fill="#FDFDFD" />
      <path d="M12 9.4c.2-.8 1-1.3 1.8-1.3-.1.9-.7 1.5-1.8 1.3Z" fill="#2E7D32" />
    </svg>
  );
}


export function PlayIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={`shrink-0 ${className}`} aria-hidden="true">
      <path d="M7 4.5v15c0 .8.9 1.3 1.6.9l12-7.5c.6-.4.6-1.4 0-1.8l-12-7.5c-.7-.4-1.6.1-1.6.9Z" />
    </svg>
  );
}

export function HomeIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return strokeIcon(className, (
    <>
      <path d="M4 11.5 12 4l8 7.5" />
      <path d="M6.5 10v9.5h11V10" />
      <path d="M10 19.5v-5h4v5" />
    </>
  ));
}

export function WrenchIcon({ className = 'w-[18px] h-[18px]' }: IconProps) {
  return strokeIcon(className, (
    <path d="M14.5 6.5a4 4 0 0 1 5.2-3.8l-2.9 2.9 1.4 2.4 3.2-.8a4 4 0 0 1-5.3 4.6L7 20.8a2 2 0 0 1-2.8-2.8l9-9a4 4 0 0 1 1.3-2.5Z" />
  ));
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
        <g>
          {/* Receiving dock platform */}
          <path d="M4 31 L16 25 L36 29 L24 35 Z" fill="#4B1321" stroke="#fff1eb" strokeWidth="1.2" opacity="0.9" />
          {/* Unloading hopper / crate */}
          <path d="M19 20 L31 18 L33 27 L21 29 Z" fill="#8C1D35" stroke="#fff1eb" strokeWidth="1.4" />
          <g className="tpf-tomato">
            <circle cx="24" cy="18" r="3.3" fill="#f66772" stroke="#fff1eb" strokeWidth="1.1" />
            <circle cx="29" cy="17.5" r="3.1" fill="#e63946" stroke="#fff1eb" strokeWidth="1.1" />
            <circle cx="26.5" cy="14.5" r="3.2" fill="#ff5a67" stroke="#fff1eb" strokeWidth="1.1" />
            <path d="M26.5 11.2v-1.8m-1.8 2.2l1.8-.4 1.6.5" stroke="#cce5a0" strokeWidth="1.3" fill="none" />
          </g>
          {/* Mini tomato delivery truck backing into dock */}
          <g className="tpf-truck">
            <rect x="4" y="13" width="12" height="10" rx="1.5" fill="#f66772" stroke="#fff1eb" strokeWidth="1.3" />
            <path d="M16 16h4l2.5 3.5V23H16Z" fill="#ffd6a4" stroke="#fff1eb" strokeWidth="1.3" />
            <circle cx="8" cy="24" r="2.3" fill="#292929" stroke="#fff1eb" strokeWidth="1.2" />
            <circle cx="19" cy="24" r="2.3" fill="#292929" stroke="#fff1eb" strokeWidth="1.2" />
          </g>
        </g>
      )}
      {art === 'mixer' && (
        <g>
          {/* Industrial 2.5D boiler tank & pipes */}
          <path d="M4 21h5M31 21h5" stroke="#ffd6a4" strokeWidth="2.2" strokeLinecap="round" />
          <ellipse cx="20" cy="31.5" rx="11" ry="3.8" fill="#540014" stroke="#fff1eb" strokeWidth="1.4" />
          <path d="M9 17v14.5c0 2.1 4.9 3.8 11 3.8s11-1.7 11-3.8V17Z" fill="#f66772" stroke="#fff1eb" strokeWidth="1.5" />
          <ellipse cx="20" cy="17" rx="11" ry="3.8" fill="#ff8a93" stroke="#fff1eb" strokeWidth="1.5" />
          {/* Steam & motorized stirrer */}
          <g className="tpf-stirrer">
            <path d="M20 7v11.5m-5 0h10" fill="none" stroke="#fff1eb" strokeWidth="2" strokeLinecap="round" />
          </g>
          <rect x="14" y="3.5" width="12" height="4" rx="1.8" fill="#ffd6a4" stroke="#fff1eb" strokeWidth="1" />
          <path d="M12 11c0-2 2-2 2-4m14 4c0-2-2-2-2-4" fill="none" stroke="#fff1eb" strokeWidth="1.3" strokeLinecap="round" opacity="0.75" />
        </g>
      )}
      {art === 'packaging' && (
        <g>
          {/* Gantry frame & pneumatic press */}
          <path d="M9 30V9.5h22V30" fill="none" stroke="#fff1eb" strokeWidth="1.7" />
          <g className="tpf-press">
            <path d="M20 5.5v6.5" fill="none" stroke="#fff1eb" strokeWidth="2" />
            <rect x="13" y="12" width="14" height="4" rx="1.5" fill="#ffd6a4" stroke="#fff1eb" strokeWidth="1" />
          </g>
          {/* Tomato paste cans on conveyor */}
          <rect x="6" y="22.5" width="6.5" height="7" rx="1.2" fill="#e63946" stroke="#fff1eb" strokeWidth="1.2" />
          <rect x="15.5" y="19.5" width="9" height="10" rx="1.5" fill="#f66772" stroke="#fff1eb" strokeWidth="1.5" />
          <path d="M15.5 23.5h9" stroke="#ffd6a4" strokeWidth="1.8" />
          <rect x="27.5" y="22.5" width="6.5" height="7" rx="1.2" fill="#e63946" stroke="#fff1eb" strokeWidth="1.2" />
          {/* Conveyor belt with rollers */}
          <rect x="3" y="29.5" width="34" height="4.5" rx="2.2" fill="#292929" stroke="#fff1eb" strokeWidth="1.4" />
          <circle cx="7" cy="31.7" r="1.1" fill="#ffd6a4" />
          <circle cx="20" cy="31.7" r="1.1" fill="#ffd6a4" />
          <circle cx="33" cy="31.7" r="1.1" fill="#ffd6a4" />
        </g>
      )}
      {art === 'delivery' && (
        <g>
          {/* Warehouse loading bay */}
          <path d="M4 11 L13 7 L22 11 V28 H4 Z" fill="#4B1321" stroke="#fff1eb" strokeWidth="1.4" />
          <rect x="6.5" y="15" width="9" height="13" rx="1" fill="#292929" stroke="#fff1eb" strokeWidth="1.1" />
          <path d="M6.5 19h9m-9 3.5h9" stroke="#fff1eb" strokeWidth="0.9" opacity="0.7" />
          {/* Dispatch truck */}
          <g className="tpf-truck">
            <path d="M14 15h14v11H14Zm14 3.5h5l4 4v3.5h-9Z" fill="#f66772" stroke="#fff1eb" strokeWidth="1.5" />
            <path d="M30 20h2.5l2 2.5H30Z" fill="#fff1eb" />
            <g className="tpf-wheel">
              <circle cx="19" cy="27" r="3.4" fill="#292929" stroke="#fff1eb" strokeWidth="1.4" />
              <path d="M19 25v4" stroke="#fff1eb" strokeWidth="1.2" />
            </g>
            <g className="tpf-wheel">
              <circle cx="32.5" cy="27" r="3.4" fill="#292929" stroke="#fff1eb" strokeWidth="1.4" />
              <path d="M32.5 25v4" stroke="#fff1eb" strokeWidth="1.2" />
            </g>
          </g>
        </g>
      )}
    </svg>
  );
}
