"use client";

import { shortWallet } from "@/domain/format";
import { api } from "./api";
import { cx, Sheet } from "./kit";
import { useMarketClock } from "./refresh";
import type { MarketFeeds } from "./types";
import { useLoad } from "./use-load";

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 2,
});
const dollars = new Intl.NumberFormat("en", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});

/** Who trades this token now, and who holds most of it. From Vibed's feeds. */
export function Market({ mint }: { mint: string }) {
  const { data, error, reload } = useLoad(`market:${mint}`, () =>
    api<MarketFeeds>(`/api/tokens/${encodeURIComponent(mint)}/market`),
  );
  useMarketClock(reload);
  // Extra to the chart: when the feeds are down, the page says so and goes on.
  if (error) {
    return (
      <p className="text-sm text-faded">
        Latest trades and top holders are not answering just now.
      </p>
    );
  }
  if (!data) return null;
  const most = Math.max(...data.holders.map((holder) => holder.percent), 1);
  const deepest = Math.max(...data.trades.map((trade) => trade.usd), 1);
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[1.35fr_1fr]">
      <Sheet>
        <h2 className="text-lg font-semibold">Latest trades</h2>
        <table className="num mt-2 w-full text-xs">
          <thead className="font-sans text-faded">
            <tr className="border-b border-line">
              <th scope="col" className="py-2 text-left font-normal">
                Side
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                USD
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                Amount
              </th>
              <th
                scope="col"
                className="hidden py-2 text-right font-normal sm:table-cell"
              >
                Wallet
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                Time, UTC
              </th>
            </tr>
          </thead>
          <tbody>
            {data.trades.slice(0, 12).map((trade) => (
              <tr
                key={trade.id}
                className="border-b border-line last:border-b-0 hover:brightness-125"
                style={{
                  // The bar behind a row is its size next to the largest one.
                  background: `linear-gradient(90deg, ${trade.side === "buy" ? "#35d6a01f" : "#ff6f851f"} ${(trade.usd / deepest) * 100}%, transparent 0)`,
                }}
              >
                <td
                  className={cx(
                    "py-2 pl-2 font-semibold",
                    trade.side === "buy" ? "text-up" : "text-down",
                  )}
                >
                  {trade.side === "buy" ? "Buy" : "Sell"}
                </td>
                <td className="py-2 text-right">{dollars.format(trade.usd)}</td>
                <td className="py-2 text-right">
                  {compact.format(trade.amount)}
                </td>
                <td className="hidden py-2 text-right text-faded sm:table-cell">
                  {trade.wallet ? shortWallet(trade.wallet) : "–"}
                </td>
                <td className="py-2 text-right text-faded">
                  {trade.at === null ? "–" : clock.format(trade.at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data.trades.length === 0 ? (
          <p className="py-3 text-sm text-faded">
            {data.unavailable?.includes("trades")
              ? "Latest trades are temporarily unavailable."
              : "No trades to show yet."}
          </p>
        ) : null}
      </Sheet>
      <Sheet>
        <h2 className="text-lg font-semibold">Top holders</h2>
        <ol className="mt-2">
          {data.holders.slice(0, 10).map((holder) => (
            <li
              key={holder.wallet}
              className="num border-b border-line py-2 text-xs last:border-b-0"
            >
              <span className="flex justify-between">
                <span>{shortWallet(holder.wallet)}</span>
                <span>{holder.percent.toFixed(2)}%</span>
              </span>
              <span
                aria-hidden="true"
                className="mt-1.5 block h-1 rounded-full bg-linear-to-r from-accent/40 to-accent transition-[width] motion-reduce:transition-none"
                style={{ width: `${(holder.percent / most) * 100}%` }}
              />
            </li>
          ))}
        </ol>
        {data.holders.length === 0 ? (
          <p className="py-3 text-sm text-faded">
            {data.unavailable?.includes("holders")
              ? "Top holders are temporarily unavailable."
              : "No holders to show yet."}
          </p>
        ) : null}
      </Sheet>
    </div>
  );
}
