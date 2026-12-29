/** Three steps up, the last one out of the frame: a gain that left the chart. */
export function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="logo-glass" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#8f7dff" />
          <stop offset="1" stopColor="#3a26ea" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill="url(#logo-glass)" />
      <g fill="#fff">
        <rect x="7" y="18" width="4.6" height="7" rx="1.4" opacity=".7" />
        <rect x="13.7" y="13" width="4.6" height="12" rx="1.4" opacity=".85" />
        <rect x="20.4" y="7" width="4.6" height="18" rx="1.4" />
      </g>
    </svg>
  );
}
