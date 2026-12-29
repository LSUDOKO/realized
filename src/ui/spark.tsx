import { useId } from "react";

/** A small line of recent prices. Decoration: the numbers are beside it. */
export function Spark({ points }: { points: number[] }) {
  const gradient = useId();
  if (points.length < 2) return null;
  const high = Math.max(...points);
  const low = Math.min(...points);
  const last = points[points.length - 1];
  const color = last === points[0] ? "faded" : last > points[0] ? "up" : "down";
  const y = (value: number) =>
    high === low ? 12 : 21 - ((value - low) / (high - low)) * 18;
  const path = points
    .map((point, index) => {
      const x = (index / (points.length - 1)) * 94 + 2;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y(point).toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg
      viewBox="0 0 100 24"
      className="h-8 w-28"
      aria-hidden="true"
      color={`var(--${color})`}
    >
      <defs>
        <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="currentColor" stopOpacity=".32" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${path} L96 24 L2 24 Z`} fill={`url(#${gradient})`} />
      <path
        d={path}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="96" cy={y(last)} r="2.4" fill="currentColor" />
    </svg>
  );
}
