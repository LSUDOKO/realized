"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fmtDate, fmtPrice, fmtUsd, shortWallet } from "@/domain/format";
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

const tabs = ["Trending", "New", "Stocks", "Watchlist"] as const;
type Tab = (typeof tabs)[number];
const watchKey = "realized:watchlist";
const listed = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

function discover(tokens: Token[], tab: Tab, saved: string[]) {
  switch (tab) {
    case "Trending":
      return tokens
        .filter((t) => t.trendingRank !== null)
        .sort((a, b) => (a.trendingRank ?? 0) - (b.trendingRank ?? 0));
    case "New":
      return tokens
        .filter((t) => t.listedAt !== null)
        .sort((a, b) => (b.listedAt ?? 0) - (a.listedAt ?? 0));
    case "Stocks":
      return tokens.filter((t) => t.stock);
    case "Watchlist":
      return tokens.filter((t) => saved.includes(t.mint));
  }
}

function Star({
  name,
  active,
  toggle,
}: {
  name: string;
  active: boolean;
  toggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={`Watch ${name}`}
      aria-pressed={active}
      onClick={toggle}
      className={cx(
        "grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-beam/10 hover:text-beam",
        active ? "text-beam" : "text-faded",
      )}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill={active ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
      >
        <path d="m12 2 3.1 6.5 7.1 1-5.1 5 1.2 7-6.3-3.4-6.3 3.4 1.2-7-5.1-5 7.1-1Z" />
      </svg>
    </button>
  );
}

export function TokenList() {
  const [tab, setTab] = useState<Tab>("Trending");
  const [saved, setSaved] = useState<string[]>([]);
  const [temporary, setTemporary] = useState(false);
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(
        localStorage.getItem(watchKey) ?? "[]",
      );
      if (Array.isArray(stored))
        setSaved(
          stored.filter(
            (mint) =>
              typeof mint === "string" && /^[A-Za-z0-9]{8,64}$/.test(mint),
          ),
        );
    } catch {
      setTemporary(true);
    }
  }, []);

  function toggle(mint: string) {
    const next = saved.includes(mint)
      ? saved.filter((id) => id !== mint)
      : [...saved, mint];
    setSaved(next);
    try {
      localStorage.setItem(watchKey, JSON.stringify(next));
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }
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
      api<{ tokens: Token[]; asOf?: number; stale?: boolean }>(
        searching
          ? `/api/tokens/search?q=${encodeURIComponent(query)}`
          : "/api/tokens",
      ),
  );
  const available = error || loading ? [] : (data?.tokens ?? []);
  const results = searching ? available : discover(available, tab, saved);
  const missing =
    !searching && tab === "Watchlist" && !loading && !error
      ? saved.filter((mint) => !available.some((t) => t.mint === mint))
      : [];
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
          {searching ? (
            <h2 id="token-results" className="text-lg font-semibold break-all">
              Results for "{query}"
            </h2>
          ) : (
            <div
              role="tablist"
              aria-label="Token markets"
              className="flex grow items-center rounded-xl border border-line bg-void/60 p-1 sm:grow-0"
            >
              {tabs.map((name, index) => (
                <button
                  key={name}
                  id={`market-${name}`}
                  type="button"
                  role="tab"
                  aria-selected={name === tab}
                  aria-controls="token-market"
                  tabIndex={tab === name ? 0 : -1}
                  className={cx(
                    "min-h-11 grow rounded-lg px-1.5 text-xs font-semibold transition-colors sm:px-4 sm:text-sm",
                    tab === name
                      ? "bg-accent/15 text-accent ring-1 ring-inset ring-accent/20"
                      : "text-faded hover:text-ink",
                  )}
                  onClick={() => {
                    setTab(name);
                    setSort("default");
                  }}
                  onKeyDown={(event) => {
                    const next = (
                      {
                        ArrowLeft: index - 1,
                        ArrowRight: index + 1,
                        Home: 0,
                        End: tabs.length - 1,
                      } as Record<string, number>
                    )[event.key];
                    if (next === undefined) return;
                    event.preventDefault();
                    const button = document.getElementById(
                      `market-${tabs[(next + tabs.length) % tabs.length]}`,
                    );
                    button?.focus();
                    button?.click();
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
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
        {available.length > 0 && data?.asOf ? (
          <p aria-live="polite" className="text-xs text-faded">
            Prices as of {fmtDate(data.asOf, "clock")}
            {data.stale
              ? ". The live feed is not answering, so these are the last good prices."
              : ""}
          </p>
        ) : null}
        {temporary && (
          <p aria-live="polite" className="text-sm text-beam">
            Browser storage is unavailable. Watchlist changes last until you
            leave this page.
          </p>
        )}
        <div
          id="token-market"
          role="tabpanel"
          aria-labelledby={searching ? "token-results" : `market-${tab}`}
        >
          {!searching && tab === "Watchlist" && (
            <p className="text-sm text-faded">
              Star a token to follow it in this browser.
            </p>
          )}
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <caption className="sr-only">
                {searching ? "Search results" : tab} · Prices, market cap and
                24-hour volume in USD
              </caption>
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
                      <th
                        scope="row"
                        className="py-1 pr-2 text-left font-normal"
                      >
                        <div className="flex items-center">
                          <Star
                            name={token.symbol}
                            active={saved.includes(token.mint)}
                            toggle={() => toggle(token.mint)}
                          />
                          <Link
                            href={`/trade/${encodeURIComponent(token.mint)}`}
                            prefetch={false}
                            className="group flex min-h-16 items-center gap-2 sm:gap-3 [overflow-wrap:anywhere]"
                          >
                            <TokenBadge
                              mint={token.mint}
                              symbol={token.symbol}
                              className="size-7 text-xs sm:size-10"
                            />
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
                              {!searching &&
                                tab === "New" &&
                                token.listedAt !== null && (
                                  <span className="text-xs text-accent">
                                    Listed {listed.format(token.listedAt)}
                                  </span>
                                )}
                            </span>
                          </Link>
                        </div>
                      </th>
                      <td className="num py-1 pl-2 text-right">
                        {fmtPrice(token.price)}
                        <span className="mt-1 block whitespace-nowrap text-[11px] text-faded lg:hidden">
                          Cap {short(token.mcap)}
                        </span>
                      </td>
                      <td className="num py-1 pl-1 text-right sm:pl-3">
                        <span
                          className={cx(
                            "inline-block rounded-md px-2 py-1",
                            token.change24h === null || token.change24h === 0
                              ? "bg-ink/5"
                              : token.change24h > 0
                                ? "bg-void/55 text-up"
                                : "bg-void/55 text-down",
                          )}
                        >
                          {change(token.change24h)}
                        </span>
                        <span className="mt-1 block whitespace-nowrap text-[11px] text-faded lg:hidden">
                          Vol {short(token.volume24h)}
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
          {!loading && !error && tokens.length === 0 && missing.length === 0 ? (
            <p aria-live="polite" className="py-4 text-sm text-faded">
              {searching
                ? "No token matches. Try the ticker, or paste the token’s address."
                : tab === "Watchlist"
                  ? "Your watchlist is empty."
                  : tab === "Stocks"
                    ? "No tokenized stocks are listed."
                    : tab === "New"
                      ? "No new listings are available."
                      : "No trending tokens are available."}
            </p>
          ) : null}
          {missing.map((mint) => (
            <div
              key={mint}
              className="flex flex-wrap items-center gap-2 border-b border-line text-sm text-faded"
            >
              <Star
                name={shortWallet(mint)}
                active
                toggle={() => toggle(mint)}
              />
              <Link
                className="num text-accent underline"
                href={`/trade/${encodeURIComponent(mint)}`}
              >
                {shortWallet(mint)}
              </Link>
              Outside the current market list
            </div>
          ))}
        </div>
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
