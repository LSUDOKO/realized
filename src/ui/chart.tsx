import type { Candle } from "./types";

function plain(value: number): string {
  if (value >= 100) return value.toFixed(2);
  if (value >= 1) return value.toFixed(3);
  return value.toPrecision(4);
}

/** Candles, drawn by hand. The only place green and red mean up and down. */
export function CandleChart({
  candles,
  label,
}: {
  candles: Candle[];
  label: string;
}) {
  if (candles.length === 0) {
    return (
      <p className="py-10 text-center text-sm text-faded">
        No trades in this period yet.
      </p>
    );
  }
  const width = 720;
  const height = 280;
  const pad = { top: 12, right: 64, bottom: 12, left: 4 };
  const high = Math.max(...candles.map((c) => c.h));
  const low = Math.min(...candles.map((c) => c.l));
  const span = high - low || high || 1;
  const step = (width - pad.left - pad.right) / candles.length;
  const y = (price: number) =>
    pad.top + ((high - price) / span) * (height - pad.top - pad.bottom);
  const last = candles[candles.length - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`${label}. Last ${plain(last.c)}, high ${plain(high)}, low ${plain(low)}.`}
      className="h-auto w-full"
    >
      {[high, (high + low) / 2, low].map((price) => (
        <g key={price}>
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={y(price)}
            y2={y(price)}
            stroke="var(--line)"
            strokeDasharray="3 4"
          />
          <text
            x={width - pad.right + 6}
            y={y(price) + 4}
            fontSize="11"
            fill="var(--faded)"
            fontFamily="var(--font-mono)"
          >
            {plain(price)}
          </text>
        </g>
      ))}
      {candles.map((candle, index) => {
        const up = candle.c >= candle.o;
        const color = up ? "var(--up)" : "var(--down)";
        const x = pad.left + index * step + step / 2;
        const top = y(Math.max(candle.o, candle.c));
        const bottom = y(Math.min(candle.o, candle.c));
        return (
          <g key={candle.t}>
            <line
              x1={x}
              x2={x}
              y1={y(candle.h)}
              y2={y(candle.l)}
              stroke={color}
              strokeWidth="1"
            />
            <rect
              x={x - Math.max(step * 0.32, 1)}
              y={top}
              width={Math.max(step * 0.64, 2)}
              height={Math.max(bottom - top, 1)}
              fill={color}
            />
          </g>
        );
      })}
    </svg>
  );
}

/** A small line of recent prices. Decoration: the numbers are beside it. */
export function Spark({ points }: { points: number[] }) {
  if (points.length < 2) return null;
  const high = Math.max(...points);
  const low = Math.min(...points);
  const span = high - low || 1;
  const path = points
    .map((point, index) => {
      const x = (index / (points.length - 1)) * 96 + 2;
      const y = 22 - ((point - low) / span) * 20;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox="0 0 100 24" className="h-6 w-24" aria-hidden="true">
      <path d={path} fill="none" stroke="var(--ink)" strokeWidth="1.25" />
    </svg>
  );
}
