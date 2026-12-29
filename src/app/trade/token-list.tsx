"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fmtPrice, fmtUsd } from "@/domain/format";
import { api } from "@/ui/api";
import { Btn, BtnLink, cx, Note, PageTitle, Sheet } from "@/ui/kit";
import { Spark } from "@/ui/spark";
import { TokenBadge } from "@/ui/token-badge";
import type { Token } from "@/ui/types";
import { useLoad } from "@/ui/use-load";
import { useWallet } from "@/ui/wallet";

function change(value: number | null): string {
  if (value === null) return "–";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}

const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const short = (value: number | null) =>
  value === null ? "–" : compact.format(value);

export function TokenList() {
  const { config } = useWallet();
  const [sort, setSort] = useState("default");
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const searching = query.length >= 2;
  const { data, error, loading, reload } = useLoad(
    searching ? `search:${query}` : "trending",
    () =>
      api<{ tokens: Token[] }>(
        searching
          ? `/api/tokens/search?q=${encodeURIComponent(query)}`
          : "/api/tokens",
      ),
  );
  const results = error || loading ? [] : (data?.tokens ?? []);
  const metric = sort === "volume" ? "volume24h" : "change24h";
  const tokens =
    sort === "default"
      ? results
      : results.toSorted((a, b) => {
          const first = a[metric];
          const second = b[metric];
          if (first === null || second === null)
            return Number(first === null) - Number(second === null);
          return sort === "losers" ? first - second : second - first;
        });
  const floor = config ? BigInt(config.minLiquidity) : null;

  return (
    <>
      <PageTitle
        art="candles"
        lead={
          config?.fakes
            ? "Explore simulated Solana markets and try a trade with demo USDC."
            : "Prices and trades come from the Vibed Terminal. Your wallet signs each trade."
        }
      >
        Trade
      </PageTitle>
      {error ? (
        <div className="mb-6 space-y-3">
          <Note tone="error">{error}</Note>
          <div className="flex flex-wrap gap-2">
            <Btn onClick={reload}>Retry market data</Btn>
            <BtnLink tone="quiet" href="/replay">
              Replay a sample receipt
            </BtnLink>
            <BtnLink tone="quiet" href="/#calculator">
              Try the score calculator
            </BtnLink>
          </div>
        </div>
      ) : null}
      <Sheet>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold break-all">
            {searching ? `Results for "${query}"` : "Trending tokens"}
          </h2>
          <div className="flex flex-wrap grow items-center justify-end gap-2 sm:grow-0">
            <div className="relative grow">
              <label htmlFor="token-search" className="sr-only">
                Find a token
              </label>
              <svg
                aria-hidden="true"
                className="absolute left-3 top-3.5 text-faded"
                viewBox="0 0 20 20"
                width="17"
                height="17"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
              >
                <circle cx="8" cy="8" r="6" />
                <path d="M12 12l6 6" />
              </svg>
              <input
                id="token-search"
                type="search"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                placeholder="Name, ticker or address"
                autoComplete="off"
                className="min-h-11 w-full field pl-10 pr-3 placeholder:text-faded sm:w-64"
              />
            </div>
            <select
              className="field min-h-11 grow px-3 text-sm"
              aria-label="Sort tokens"
              value={sort}
              onChange={(event) => setSort(event.target.value)}
            >
              <option value="default">Default order</option>
              <option value="gainers">Top gainers</option>
              <option value="losers">Top losers</option>
              <option value="volume">Highest volume</option>
            </select>
          </div>
        </div>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead>
              <tr className="border-y border-line text-left text-faded">
                <th scope="col" className="py-2 font-normal">
                  Token
                </th>
                <th scope="col" className="py-2 text-right font-normal">
                  Price, USD
                </th>
                <th scope="col" className="py-2 text-right font-normal">
                  24 hours
                </th>
                <th
                  scope="col"
                  className="hidden py-2 text-right font-normal lg:table-cell"
                >
                  Market cap
                </th>
                <th
                  scope="col"
                  className="hidden py-2 text-right font-normal lg:table-cell"
                >
                  Volume, 24 hours
                </th>
                <th
                  scope="col"
                  className="hidden py-2 text-right font-normal sm:table-cell"
                >
                  Liquidity, USD
                </th>
                <th
                  scope="col"
                  className="hidden py-2 pl-8 text-right font-normal sm:table-cell"
                >
                  Last day
                </th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((token) => {
                const thin =
                  floor !== null &&
                  token.liquidity !== null &&
                  BigInt(token.liquidity) < floor;
                return (
                  <tr
                    key={token.mint}
                    className="border-b border-line transition-colors last:border-b-0 hover:bg-accent/5 focus-within:bg-accent/5"
                  >
                    <th scope="row" className="py-1 pr-2 text-left font-normal">
                      <Link
                        href={`/trade/${token.mint}`}
                        className="group flex min-h-16 items-center gap-2 sm:gap-3"
                      >
                        <TokenBadge mint={token.mint} symbol={token.symbol} />
                        <span className="flex flex-col">
                          <span className="font-semibold text-sm transition-colors group-hover:text-accent sm:text-base">
                            {token.symbol}
                          </span>
                          <span className="text-xs text-faded">
                            {token.name}
                            {thin
                              ? ". Profit from this token does not score."
                              : ""}
                          </span>
                        </span>
                      </Link>
                    </th>
                    <td className="num py-1 pl-2 text-right">
                      {fmtPrice(token.price)}
                    </td>
                    <td className="num py-1 pl-1 text-right sm:pl-3">
                      <span
                        className={cx(
                          "inline-block rounded-md px-2 py-1",
                          token.change24h === null || token.change24h === 0
                            ? "bg-white/8"
                            : token.change24h > 0
                              ? "bg-up/12 text-up"
                              : "bg-down/12 text-down",
                        )}
                      >
                        {change(token.change24h)}
                      </span>
                    </td>
                    <td className="num hidden py-1 text-right lg:table-cell">
                      {short(token.mcap)}
                    </td>
                    <td className="num hidden py-1 text-right lg:table-cell">
                      {short(token.volume24h)}
                    </td>
                    <td className="num hidden py-1 text-right sm:table-cell">
                      {token.liquidity === null
                        ? "–"
                        : fmtUsd(token.liquidity).replace(/\.\d\d$/, "")}
                    </td>
                    <td className="hidden py-1 pl-8 sm:table-cell">
                      <div className="flex justify-end">
                        <Spark points={token.spark} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {loading && tokens.length === 0 ? (
          <p className="py-4 text-sm text-faded">Loading tokens.</p>
        ) : null}
        {!loading && !error && tokens.length === 0 ? (
          <p className="py-4 text-sm text-faded">
            No token matches. Try the ticker, or paste the token&rsquo;s
            address.
          </p>
        ) : null}
      </Sheet>
      <Link
        href="/status"
        className="mt-5 inline-block text-sm text-accent underline underline-offset-4"
      >
        Service status
      </Link>
    </>
  );
}
