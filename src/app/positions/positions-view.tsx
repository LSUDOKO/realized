"use client";

import Link from "next/link";
import { fmtDate, fmtPrice, fmtTokens, fmtUsd } from "@/domain/format";
import { api } from "@/ui/api";
import { BtnLink, cx, Line, Note, PageTitle, Rule, Sheet } from "@/ui/kit";
import { NeedWallet } from "@/ui/need-wallet";
import { OpenSweeps } from "@/ui/sweeps";
import { TokenBadge } from "@/ui/token-badge";
import type { Portfolio, Position } from "@/ui/types";
import { useLoad } from "@/ui/use-load";

function gainTone(gain: string | null): string {
  if (gain === null || BigInt(gain) === 0n) return "";
  return BigInt(gain) > 0n ? "text-up" : "text-down";
}

function PositionSheet({ position }: { position: Position }) {
  const untracked = BigInt(position.balance) - BigInt(position.knownQty);
  return (
    <Sheet>
      <div className="flex items-center gap-3">
        <TokenBadge mint={position.mint} symbol={position.symbol} />
        <h3 className="num text-lg font-semibold">
          <Link
            href={`/trade/${position.mint}`}
            className="underline-offset-4 hover:underline"
          >
            {position.symbol}
          </Link>
        </h3>
        <span className="ml-auto text-sm text-faded">{position.name}</span>
      </div>
      <Rule />
      <Line label="You hold">
        {fmtTokens(position.balance, position.decimals)}
      </Line>
      <Line label="Price, USD">{fmtPrice(position.price)}</Line>
      <Line label="Worth, USD">
        {position.value === null ? "–" : fmtUsd(position.value)}
      </Line>
      <Line label="Cost of what you bought here, USD">
        {fmtUsd(position.knownCost)}
      </Line>
      <Line label="Gain on paper, USD" strong>
        <span className={gainTone(position.unrealized)}>
          {position.unrealized === null
            ? "–"
            : fmtUsd(position.unrealized, { sign: true })}
        </span>
      </Line>
      {untracked > 0n ? (
        <p className="mt-1 text-xs text-faded">
          {fmtTokens(untracked.toString(), position.decimals)} {position.symbol}{" "}
          arrived from outside Realized. Its cost is unknown, so selling it adds
          no profit.
        </p>
      ) : null}
      <Rule />
      <div className="flex flex-wrap gap-2">
        <BtnLink href={`/cash-out?mint=${position.mint}`} tone="glow">
          Cash out<span className="sr-only"> {position.symbol}</span>
        </BtnLink>
        <BtnLink href={`/trade/${position.mint}`} tone="quiet">
          Trade<span className="sr-only"> {position.symbol}</span>
        </BtnLink>
        <BtnLink href={`/rules?mint=${position.mint}`} tone="quiet">
          Set an exit rule
          <span className="sr-only"> for {position.symbol}</span>
        </BtnLink>
      </div>
    </Sheet>
  );
}

function Loaded({ wallet }: { wallet: string }) {
  const { data, error, loading } = useLoad(`portfolio:${wallet}`, () =>
    api<Portfolio>("/api/portfolio"),
  );
  if (error) return <Note tone="error">{error}</Note>;
  if (!data)
    return loading ? (
      <p className="text-faded">Loading your positions.</p>
    ) : null;
  const sum = (pick: (position: Position) => string | null) =>
    data.positions.reduce((all, one) => all + BigInt(pick(one) ?? 0), 0n);
  const worth = sum((position) => position.value);
  const gain = sum((position) => position.unrealized);
  return (
    <>
      <OpenSweeps wallet={wallet} />
      <dl className="sheet mb-8 grid gap-x-8 px-6 sm:grid-cols-3">
        {[
          ["USDC in your wallet", fmtUsd(data.usdc), ""],
          ["Tokens, worth in USD", fmtUsd(worth), ""],
          [
            "Gain on paper",
            fmtUsd(gain, { sign: true }),
            gainTone(gain.toString()),
          ],
        ].map(([name, value, tone]) => (
          <div
            key={name}
            className="border-line py-5 not-first:border-t sm:not-first:border-t-0 sm:not-first:border-l sm:not-first:pl-8"
          >
            <dt className="text-sm text-faded">{name}</dt>
            <dd className={cx("num mt-1 text-3xl font-medium", tone)}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {data.positions.length === 0 ? (
        <Sheet className="max-w-md">
          <p className="mb-4">
            You hold no tokens yet. A position shows here after your first buy.
          </p>
          <BtnLink href="/trade">Find a token</BtnLink>
        </Sheet>
      ) : (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {data.positions.map((position) => (
            <PositionSheet key={position.mint} position={position} />
          ))}
        </div>
      )}

      {data.trades.length > 0 ? (
        <section aria-labelledby="trades-title" className="mt-10">
          <h2 id="trades-title" className="mb-3 text-xl font-semibold">
            Your trades
          </h2>
          <Sheet>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-faded">
                    <th scope="col" className="py-2 font-normal">
                      Trade
                    </th>
                    <th scope="col" className="py-2 text-right font-normal">
                      USDC
                    </th>
                    <th scope="col" className="py-2 text-right font-normal">
                      Profit, on paper
                    </th>
                    <th
                      scope="col"
                      className="hidden py-2 text-right font-normal sm:table-cell"
                    >
                      When
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.trades.map((trade) => (
                    <tr key={trade.id} className="border-b border-line">
                      <th scope="row" className="py-2 text-left font-normal">
                        {trade.side === "buy" ? "Bought" : "Sold"}{" "}
                        <span className="num">
                          {fmtTokens(trade.tokenAmount, trade.decimals)}{" "}
                          {trade.symbol}
                        </span>
                      </th>
                      <td className="num py-2 text-right">
                        {fmtUsd(trade.usdcAmount)}
                      </td>
                      <td className="num py-2 text-right">
                        {trade.side === "sell"
                          ? fmtUsd(trade.realizedProfit, { sign: true })
                          : ""}
                        {trade.side === "sell" && !trade.eligible ? (
                          <span className="block font-sans text-xs text-faded">
                            does not score
                          </span>
                        ) : null}
                      </td>
                      <td className="num hidden py-2 text-right text-faded sm:table-cell">
                        {fmtDate(trade.createdAt, "time")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Sheet>
        </section>
      ) : null}
    </>
  );
}

export function PositionsView() {
  return (
    <>
      <PageTitle
        art="coins"
        lead="A gain here is on paper. It scores once it is on your virtual card and spent."
      >
        Positions
      </PageTitle>
      <NeedWallet what="see your positions">
        {(wallet) => <Loaded wallet={wallet} />}
      </NeedWallet>
    </>
  );
}
