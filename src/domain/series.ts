/** Helpers for price charts. Chart data only: floats are fine here. */

export type Bar = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
};

/** Rising times in seconds with one bar each, as a chart needs them. */
export function tidyBars(bars: readonly Bar[]): Bar[] {
  const byTime = new Map<number, Bar>();
  for (const bar of bars) {
    // The API documents no unit. A time this large can only be milliseconds.
    const t = Math.floor(bar.t > 100_000_000_000 ? bar.t / 1000 : bar.t);
    byTime.set(t, { ...bar, t });
  }
  return [...byTime.values()].sort((a, b) => a.t - b.t);
}

/** The average of the last `length` closes, from the first bar that has one. */
export function movingAverage(
  bars: readonly Bar[],
  length: number,
): { t: number; value: number }[] {
  const points: { t: number; value: number }[] = [];
  let sum = 0;
  bars.forEach((bar, index) => {
    sum += bar.c;
    if (index >= length) sum -= bars[index - length].c;
    if (index >= length - 1) points.push({ t: bar.t, value: sum / length });
  });
  return points;
}

/** The bar a moment falls in, or null when it is outside the chart. */
export function barAt(bars: readonly Bar[], seconds: number): Bar | null {
  if (bars.length < 2) return null;
  const step = bars[bars.length - 1].t - bars[bars.length - 2].t;
  if (seconds < bars[0].t || seconds >= bars[bars.length - 1].t + step) {
    return null;
  }
  return bars.findLast((bar) => bar.t <= seconds) ?? null;
}

/** Decimals that show four digits of a price, however small it is. */
export function pricePlaces(price: number): number {
  if (!(price > 0) || price >= 100) return 2;
  if (price >= 1) return 3;
  return Math.min(12, Math.ceil(-Math.log10(price)) + 3);
}
