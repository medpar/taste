/** The app icon: a solid artboard with a blue comment pinned to its corner. Light or dark with the site. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect x=".75" y=".75" width="62.5" height="62.5" rx="14" strokeWidth="1.5" className="fill-white stroke-black/12 dark:fill-[#1b1d20] dark:stroke-white/12" />
      <rect x="13.5" y="28.5" width="22" height="22" rx="3" className="fill-[#1b1d20] dark:fill-[#f2f2f3]" />
      <path d="M35.5 28.5H43A7.5 7.5 0 1 0 35.5 21Z" fill="#3d7bf7" strokeWidth="3.5" strokeLinejoin="round" paintOrder="stroke" className="stroke-white dark:stroke-[#1b1d20]" />
    </svg>
  );
}
