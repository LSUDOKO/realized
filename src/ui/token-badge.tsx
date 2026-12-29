import Image from "next/image";
import { cx } from "./kit";

// Local icons from https://dd.dexscreener.com/ds-data/tokens/solana/{mint}.png.
// Match by mint because a lookalike can use the same symbol.
const icons = new Set([
  "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
]);

export function TokenBadge({
  mint,
  symbol,
  className = "h-10 w-10 text-xs",
}: {
  mint: string;
  symbol: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "num flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-linear-to-br from-accent/20 to-void font-semibold text-accent ring-1 ring-ink/15",
        className,
      )}
    >
      {icons.has(mint) ? (
        <Image
          src={`/tokens/${mint}.webp`}
          width={64}
          height={64}
          alt=""
          unoptimized
          className="size-full object-cover"
        />
      ) : (
        symbol.slice(0, 2).toUpperCase()
      )}
    </span>
  );
}
