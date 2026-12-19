/** The app icon: a square artboard with a blue comment pinned to its corner. Light or dark with the site. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect x=".75" y=".75" width="62.5" height="62.5" rx="13.7" strokeWidth="1.5" className="fill-white stroke-black/12 dark:fill-[#1b1d20] dark:stroke-white/10" />
      <rect x="11.18" y="21.75" width="31.07" height="31.07" rx="2.64" fill="none" strokeWidth="3.57" className="stroke-[#1b1d20] dark:stroke-[#f7f7f7]" />
      <path d="M33.55 30.45H43.18A9.63 9.63 0 1 0 33.55 20.82Z" fill="#3d7bf7" strokeWidth="3.1" paintOrder="stroke" className="stroke-white dark:stroke-[#1b1d20]" />
    </svg>
  );
}
