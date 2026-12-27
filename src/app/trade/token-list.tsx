"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fmtPrice, fmtUsd } from "@/domain/format";
import { api } from "@/ui/api";
import { Spark } from "@/ui/chart";
import { Note, PageTitle, Sheet } from "@/ui/kit";
import type { Token } from "@/ui/types";
import { useLoad } from "@/ui/use-load";
import { useWallet } from "@/ui/wallet";

function change(value: number | null): string {
  if (value === null) return "–";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;
}

export function TokenList() {
  const { config } = useWallet();
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed.trim()), 250);
    return () => clearTimeout(timer);
  }, [typed]);

  const searching = query.length >= 2;
  const { data, error, loading } = useLoad(
    searching ? `search:${query}` : "trending",
    () =>
      api<{ tokens: Token[] }>(
        searching
          ? `/api/tokens/search?q=${encodeURIComponent(query)}`
          : "/api/tokens",
      ),
  );
  const tokens = data?.tokens ?? [];
  const floor = config ? BigInt(config.minLiquidity) : null;

  return (
    <>
      <PageTitle lead="Prices and trades come from the Vibed Terminal. Your wallet signs each trade.">
        Trade
      </PageTitle>
      <div className="mb-4 max-w-md">
        <label
          htmlFor="token-search"
          className="mb-1 block text-sm font-semibold"
        >
          Find a token
        </label>
        <input
          id="token-search"
          type="search"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder="Name, ticker or address"
          autoComplete="off"
          className="num min-h-11 w-full border border-ink/60 bg-paper px-3 placeholder:text-faded"
        />
      </div>
      {error ? <Note tone="error">{error}</Note> : null}
      <Sheet>
        <h2 className="num text-sm font-semibold">
          {searching ? `Results for "${query}"` : "Trending tokens"}
        </h2>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-dashed border-line text-left text-faded">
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
                  className="hidden py-2 text-right font-normal sm:table-cell"
                >
                  Liquidity, USD
                </th>
                <th
                  scope="col"
                  className="hidden py-2 pl-4 font-normal sm:table-cell"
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
                    className="border-b border-dashed border-line"
                  >
                    <th scope="row" className="py-1 text-left font-normal">
                      <Link
                        href={`/trade/${token.mint}`}
                        className="flex min-h-11 flex-col justify-center underline-offset-4 hover:underline"
                      >
                        <span className="num font-semibold">
                          {token.symbol}
                        </span>
                        <span className="text-xs text-faded">
                          {token.name}
                          {thin
                            ? ". Profit from this token does not score."
                            : ""}
                        </span>
                      </Link>
                    </th>
                    <td className="num py-1 text-right">
                      {fmtPrice(token.price)}
                    </td>
                    <td className="num py-1 text-right">
                      {change(token.change24h)}
                    </td>
                    <td className="num hidden py-1 text-right sm:table-cell">
                      {token.liquidity === null
                        ? "–"
                        : fmtUsd(token.liquidity).replace(/\.\d\d$/, "")}
                    </td>
                    <td className="hidden py-1 pl-4 sm:table-cell">
                      <Spark points={token.spark} />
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
    </>
  );
}
