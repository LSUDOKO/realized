import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { fmtDate, fmtUsd } from "@/domain/format";
import { leaderboard } from "@/server/leaderboard";
import { getDeps } from "@/server/runtime";
import { cx, PageTitle, Sheet } from "@/ui/kit";

export const metadata: Metadata = {
  title: "Leaderboard",
  description:
    "Traders ranked by the profit they spent with a virtual card. Paper gains score nothing.",
};

type Props = { searchParams: Promise<{ period?: string }> };

async function Board({ searchParams }: Props) {
  await connection();
  const period = (await searchParams).period === "all" ? "all" : "week";
  const deps = await getDeps();
  const board = await leaderboard(deps, period);
  return (
    <>
      <nav aria-label="Period" className="mb-4 flex gap-1">
        {(
          [
            ["week", "This week", "/leaderboard"],
            ["all", "All time", "/leaderboard?period=all"],
          ] as const
        ).map(([value, label, href]) => (
          <Link
            key={value}
            href={href}
            aria-current={period === value ? "page" : undefined}
            className={cx(
              "flex min-h-11 items-center px-4 text-sm font-semibold",
              period === value
                ? "bg-ink text-paper"
                : "border border-ink/60 hover:bg-ink/8",
            )}
          >
            {label}
          </Link>
        ))}
      </nav>
      <Sheet torn className="max-w-3xl">
        <table className="w-full text-sm">
          <caption className="num pb-2 text-left text-sm font-semibold">
            {period === "week"
              ? `Profit spent since ${fmtDate(board.since)}, in USD`
              : "Profit spent, all time, in USD"}
          </caption>
          <thead>
            <tr className="border-y border-dashed border-line text-left text-faded">
              <th scope="col" className="w-10 py-2 font-normal">
                Rank
              </th>
              <th scope="col" className="py-2 font-normal">
                Trader
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                Purchases
              </th>
              <th scope="col" className="py-2 text-right font-normal">
                Profit spent
              </th>
            </tr>
          </thead>
          <tbody>
            {board.rows.map((row) => (
              <tr key={row.rank} className="border-b border-dashed border-line">
                <td className="num py-1 text-faded">{row.rank}</td>
                <th scope="row" className="py-1 text-left font-normal">
                  {row.handle ? (
                    <Link
                      href={`/u/${row.handle}`}
                      className="num inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
                    >
                      @{row.handle}
                    </Link>
                  ) : (
                    <span className="inline-flex min-h-11 items-center text-faded">
                      {row.name}
                    </span>
                  )}
                  {row.holder ? (
                    <span className="num ml-2 border border-ink/60 px-1 text-xs">
                      holder
                    </span>
                  ) : null}
                </th>
                <td className="num py-1 text-right">{row.purchases}</td>
                <td
                  className={cx(
                    "num py-1 text-right",
                    row.rank === 1 && "text-base font-semibold text-red",
                  )}
                >
                  {fmtUsd(row.score)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {board.rows.length === 0 ? (
          <p className="py-4 text-sm text-faded">
            Nobody has spent a profit {period === "week" ? "this week" : "yet"}.
            The first purchase tops the board.
          </p>
        ) : null}
      </Sheet>
      <p className="mt-4 max-w-[60ch] text-sm text-faded">
        The score is profit from eligible trades that was loaded onto a virtual
        card and spent. A refund takes its share back. A tie goes to whoever
        spent first. The week starts Monday, 00:00 UTC. A trader who has not
        chosen a public handle is listed as a private trader.
      </p>
    </>
  );
}

export default function LeaderboardPage(props: Props) {
  return (
    <main>
      <PageTitle lead="Ranked by profit that was spent. A gain that is still on a screen is not on this list.">
        Leaderboard
      </PageTitle>
      <Suspense fallback={<p className="text-faded">Adding up the board.</p>}>
        <Board {...props} />
      </Suspense>
    </main>
  );
}
