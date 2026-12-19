/** The app icon: a square artboard with a blue comment pinned to its corner. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect width="64" height="64" rx="14.4" fill="#1b1d20" />
      <rect x="11.18" y="21.75" width="31.07" height="31.07" rx="2.64" fill="none" stroke="#f7f7f7" strokeWidth="3.57" />
      <path d="M33.55 30.45H43.18A9.63 9.63 0 1 0 33.55 20.82Z" fill="#3d7bf7" stroke="#1b1d20" strokeWidth="3.1" paintOrder="stroke" />
    </svg>
  );
}
