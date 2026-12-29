/** A small line of recent prices. Decoration: the numbers are beside it. */
export function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const high = Math.max(...points);
  const low = Math.min(...points);
  const span = high - low || 1;
  const color = points[points.length - 1] >= points[0] ? "up" : "down";
  const path = points
    .map((point, index) => {
      const x = (index / (points.length - 1)) * 96 + 2;
      const y = 22 - ((point - low) / span) * 20;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox="0 0 100 24" className="h-7 w-28" aria-hidden="true">
      <path
        d={`${path} L98 24 L2 24 Z`}
        fill={`var(--${color})`}
        opacity="0.14"
      />
      <path
        d={path}
        fill="none"
        stroke={`var(--${color})`}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
    </svg>
  );
}
