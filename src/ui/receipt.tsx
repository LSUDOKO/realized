import Link from "next/link";
import { fmtDate, fmtMultiple, fmtUsd } from "@/domain/format";
import { cx, Line, Rule } from "./kit";

/** A receipt as the API or the server hands it over. */
export type ReceiptData = {
  slug: string;
  category: string;
  amount: string | bigint;
  refunded: string | bigint;
  spentProfit: string | bigint;
  merchant: string | null;
  paidBy: { symbol: string; multiple: number | null } | null;
  occurredAt: number;
  trader?: string | null;
};

/**
 * One purchase, printed. The red number is the profit that was spent: the
 * only number the leaderboard counts.
 */
export function ReceiptSlip({
  receipt,
  feed = false,
  link = true,
  heading = "h3",
}: {
  receipt: ReceiptData;
  feed?: boolean;
  link?: boolean;
  heading?: "h1" | "h2" | "h3";
}) {
  const Heading = heading;
  const refunded = BigInt(receipt.refunded) > 0n;
  return (
    <div className={cx("slip-wrap", feed && "feed")}>
      <article className="slip px-6 pt-6">
        <div className="flex items-baseline justify-between gap-3">
          <Heading className="text-lg font-semibold">
            {link ? (
              <Link
                href={`/r/${receipt.slug}`}
                className="underline-offset-4 hover:underline"
              >
                {receipt.category}
              </Link>
            ) : (
              receipt.category
            )}
          </Heading>
          <time
            className="num shrink-0 text-xs text-[#c3c3e6]"
            dateTime={new Date(receipt.occurredAt).toISOString()}
          >
            {fmtDate(receipt.occurredAt)}
          </time>
        </div>
        {receipt.merchant ? (
          <p className="num text-sm text-[#c3c3e6]">{receipt.merchant}</p>
        ) : null}
        <Rule />
        <Line label="Spent">{fmtUsd(receipt.amount)}</Line>
        {refunded ? (
          <Line label="Refunded">-{fmtUsd(receipt.refunded)}</Line>
        ) : null}
        <Line label="Paid by">
          {receipt.paidBy
            ? `$${receipt.paidBy.symbol} ${fmtMultiple(receipt.paidBy.multiple)}`
            : "virtual card balance"}
        </Line>
        <Rule />
        <Line label="Profit spent" strong accent>
          {fmtUsd(receipt.spentProfit, { sign: true })}
        </Line>
        {receipt.trader ? (
          <p className="mt-2 text-sm text-[#c3c3e6]">
            Spent by <span className="num text-ink">@{receipt.trader}</span>
          </p>
        ) : null}
      </article>
    </div>
  );
}
