import { cx } from "./kit";

/** A glass disc with the ticker's first letters. Its colour is the mint's own. */
export function TokenBadge({
  mint,
  symbol,
  className = "h-10 w-10 text-xs",
}: {
  mint: string;
  symbol: string;
  className?: string;
}) {
  let hash = 0;
  for (const letter of mint) {
    hash = (hash * 31 + letter.charCodeAt(0)) >>> 0;
  }
  // From blue to violet, so every token belongs to the same room.
  const hue = 205 + (hash % 95);
  return (
    <span
      aria-hidden="true"
      className={cx(
        "num flex shrink-0 items-center justify-center rounded-full font-semibold text-white",
        className,
      )}
      style={{
        background: `radial-gradient(circle at 35% 20%, hsl(${hue} 95% 72%), hsl(${hue} 75% 38%) 55%, hsl(${hue} 80% 20%))`,
        boxShadow: `inset 0 1px 1px #fff9, inset 0 -4px 8px hsl(${hue} 90% 60% / .5), 0 6px 14px -6px hsl(${hue} 90% 50%)`,
      }}
    >
      {symbol.slice(0, 2).toUpperCase()}
    </span>
  );
}
