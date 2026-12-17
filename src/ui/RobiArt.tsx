import { useEffect, useRef, type ReactNode } from 'react';

export function ArtDefs() {
  return (
    <svg
      aria-hidden="true"
      width="0"
      height="0"
      style={{ position: 'absolute' }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <symbol id="i-bolt" viewBox="0 0 32 32">
          <path fill="#ffc12c" d="M15 2h12l-8 11h9L9 31l4-13H4Z" />
          <path fill="#fff49f" stroke="none" d="m16 4-8 12h3l9-12Z" />
        </symbol>
        <symbol id="i-tin" viewBox="0 0 32 32">
          <path d="M6 5h20v22c0 4-20 4-20 0Z" fill="#f34123" />
          <path
            d="M6 6q10 4 20 0v4q-10 4-20 0ZM6 23q10 4 20 0v4q-10 4-20 0Z"
            fill="#ffdf94"
            strokeWidth="1.3"
          />
          <ellipse cx="16" cy="5" rx="10" ry="3" fill="#fff1c8" />
          <circle cx="16" cy="17" r="6.5" fill="#fff2cf" stroke="none" />
          <circle cx="16" cy="17.5" r="4" stroke="none" fill="#e53119" />
          <path d="m13 14 3 1 2-3" stroke="#18814c" fill="none" />
        </symbol>
        <symbol id="i-fruit" viewBox="0 0 32 32">
          <path fill="#f3321e" d="M16 9C6 4-1 17 6 25c5 6 16 5 20 0 7-10 0-20-10-16Z" />
          <path d="m16 10-6-5 5 1 4-4-1 6 7-1-6 4-1 4-3-3-6 2Z" fill="#81bc39" strokeWidth="1.6" />
          <path d="M11 15q-3 1-3 5" stroke="#fff2cf" />
        </symbol>
        <symbol id="i-coin" viewBox="0 0 32 32">
          <circle cx="16" cy="17" r="13" fill="#d87b1a" />
          <circle cx="16" cy="14.5" r="12" fill="#ffd246" />
          <path
            d="m16 7 2.5 4.5 5 .8-3.5 3.5.8 5-4.8-2-4.8 2 .8-5-3.5-3.5 5-.8Z"
            fill="#e48a20"
            strokeWidth="1.4"
          />
          <path d="M8 10q2-4 8-4" stroke="white" />
        </symbol>
        <symbol id="i-clock" viewBox="0 0 32 32">
          <path d="M12 2h8v5h-8z" fill="#e2341c" />
          <circle cx="16" cy="18" r="12" fill="#fff2d1" />
          <path d="M16 10v8l6 3" stroke="#c53720" strokeWidth="3" />
        </symbol>
        <symbol id="i-sound" viewBox="0 0 32 32">
          <path d="M4 12h5l8-7v22l-8-7H4z" fill="currentColor" />
          <path d="M22 11q5 5 0 10m4-14q8 9 0 18" />
        </symbol>
        <symbol id="i-muted" viewBox="0 0 32 32">
          <path d="M4 12h5l8-7v22l-8-7H4z" fill="currentColor" />
          <path d="m22 12 7 8m0-8-7 8" />
        </symbol>
        <symbol id="i-help" viewBox="0 0 32 32">
          <path d="M9 11c0-10 15-10 15-1 0 5-8 5-8 10" strokeWidth="4.2" />
          <circle cx="16" cy="26" r="1.5" fill="currentColor" />
        </symbol>
        <symbol id="i-trophy" viewBox="0 0 32 32">
          <path d="M8 7H2c0 8 4 10 10 10m12-10h6q0 10-10 10" strokeWidth="3" />
          <path d="M7 3h18q0 15-7 16v5h5l2 5H7l2-5h5v-5Q7 18 7 3Z" fill="#ffb718" />
          <path d="M11 6q0 5 2 7" stroke="#fff3b9" strokeWidth="3" />
        </symbol>
        <symbol id="i-ticket" viewBox="0 0 32 32">
          <path d="M3 6h26v7a3 3 0 0 0 0 6v7H3v-7a3 3 0 0 0 0-6Z" fill="#ffe8ac" />
          <path stroke-dasharray="2 3" d="M20 7v18" />
          <path
            d="m12 11 1.5 3 3 .7-2 2.2.3 3.2L12 19l-3 1 .6-3-2.2-2.3 3.2-.7Z"
            fill="#ef4a27"
            strokeWidth="1.2"
          />
        </symbol>
        <symbol id="i-pause" viewBox="0 0 32 32">
          <path d="M8 6h5v20H8zm11 0h5v20h-5z" fill="currentColor" />
        </symbol>
        <symbol id="i-close" viewBox="0 0 32 32">
          <path d="m8 8 16 16M24 8 8 24" strokeWidth="4" />
        </symbol>
        <symbol id="i-arrow" viewBox="0 0 32 32">
          <path d="M28 16H5m10-10L5 16l10 10" strokeWidth="3.5" />
        </symbol>
        <symbol id="i-infinity" viewBox="0 0 32 32">
          <path d="M16 16c-5-9-14-9-14 0s9 9 14 0 14-9 14 0-9 9-14 0Z" strokeWidth="4" />
        </symbol>
        <symbol id="i-repeat" viewBox="0 0 32 32">
          <path d="M26 14a11 11 0 1 0-2 9M27 5v10h-9" strokeWidth="3.5" />
        </symbol>
        <symbol id="i-check" viewBox="0 0 32 32">
          <path d="m5 16 8 8L27 8" strokeWidth="4" />
        </symbol>
        <symbol id="i-copy" viewBox="0 0 32 32">
          <rect x="10" y="10" width="18" height="19" rx="3" />
          <path d="M6 22H4V4h17v2" />
        </symbol>
        <symbol id="i-star" viewBox="0 0 32 32">
          <path fill="#ffce39" d="m16 2 4 9 10 1-7.5 7 2 10-8.5-5-8.5 5 2-10L2 12l10-1Z" />
        </symbol>
      </defs>
    </svg>
  );
}

export function Icon({ name, className = '' }: { name: string; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={'icon ' + className}>
      <use href={'#i-' + name} />
    </svg>
  );
}

export function Piece({ index }: { index: number }) {
  return <i aria-hidden="true" className={'piece ' + ['hopper', 'kettle', 'press', 'truck'][index]} />;
}

export function RobiDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      id="modal"
      aria-labelledby="modal-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <button type="button" className="circle close" data-do="close" aria-label="بستن" onClick={onClose}>
        <Icon name="close" />
      </button>
      <h2 id="modal-title">{title}</h2>
      <div id="modal-body">{children}</div>
    </dialog>
  );
}
