"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { fmtDate, fmtPrice, fmtTokens, fmtUsd } from "@/domain/format";
import { parseTokenDecimal, parseUsd } from "@/domain/money";
import { api, mayHaveHappened, messageOf } from "@/ui/api";
import { ConnectButton } from "@/ui/header";
import { Btn, BtnLink, cx, Line, Note, Rule, Sheet } from "@/ui/kit";
import { Market } from "@/ui/market";
import { PriceChart } from "@/ui/price-chart";
import { refreshAll, useMarketClock } from "@/ui/refresh";
import { TokenBadge } from "@/ui/token-badge";
import type { Candle, Portfolio, Quote, Settlement, Token } from "@/ui/types";
import { useLoad } from "@/ui/use-load";
import { useWallet } from "@/ui/wallet";

const TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1D"] as const;

const NO_CANDLES: Candle[] = [];
const compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
const short = (value: number | null) =>
  value === null ? "–" : compact.format(value);

type Side = "buy" | "sell";

/** What the trader typed, as whole units, or why it can't be used. */
function parseAmount(
  side: Side,
  text: string,
  decimals: number,
): { units: string } | { problem: string } | null {
  if (text.trim() === "") return null;
  try {
    const units =
      side === "buy"
        ? parseUsd(text.trim())
        : parseTokenDecimal(text.trim(), decimals);
    if (units <= 0n) return { problem: "Enter an amount above zero." };
    return { units: units.toString() };
  } catch {
    return { problem: "Enter a number, like 25 or 25.50." };
  }
}

function TradePanel({ token }: { token: Token & { decimals: number } }) {
  const { ready, wallet, signTransaction, config } = useWallet();
  const [side, setSide] = useState<Side>("buy");
  const [text, setText] = useState("");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [done, setDone] = useState<{
    side: Side;
    text: string;
    signature: string;
  } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const portfolio = useLoad(wallet ? `portfolio:${wallet}` : null, () =>
    api<Portfolio>("/api/portfolio"),
  );
  const held =
    portfolio.data?.positions.find((p) => p.mint === token.mint)?.balance ??
    "0";
  const usdc = portfolio.data?.usdc ?? "0";
  const parsed = parseAmount(side, text, token.decimals);
  const units = parsed && "units" in parsed ? parsed.units : null;

  // The quote follows the amount, a moment after the trader stops typing.
  useEffect(() => {
    setQuote(null);
    setProblem(null);
    if (!wallet || !units) return;
    let live = true;
    const timer = setTimeout(() => {
      api<Quote>("/api/trades/quote", {
        wallet,
        mint: token.mint,
        side,
        ...(side === "buy" ? { usd: units } : { amount: units }),
      })
        .then((next) => live && setQuote(next))
        .catch((cause) => live && setProblem(messageOf(cause)));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [wallet, units, side, token.mint]);

  async function settle(signature: string): Promise<Settlement> {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const result = await api<Settlement>(
        `/api/trades/status?signature=${encodeURIComponent(signature)}`,
      );
      if (result.status !== "pending") return result;
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    return { status: "pending", signature };
  }

  async function trade() {
    if (!wallet || !units) return;
    setDone(null);
    setFailed(null);
    let step: "signing" | "sending" | "sent" = "signing";
    try {
      setWorking("Building the trade");
      const built = await api<{ transaction: string; fingerprint: string }>(
        "/api/trades/build",
        {
          wallet,
          mint: token.mint,
          side,
          ...(side === "buy" ? { usd: units } : { amount: units }),
        },
      );
      setWorking("Waiting for your signature");
      const signedTransaction = await signTransaction(built.transaction);
      setWorking("Sending the trade");
      step = "sending";
      let result = await api<Settlement>("/api/trades/submit", {
        mint: token.mint,
        fingerprint: built.fingerprint,
        signedTransaction,
      });
      step = "sent";
      if (result.status === "pending") {
        setWorking("Waiting for the network to confirm");
        result = await settle(result.signature);
      }
      if (result.status === "settled") {
        const { trade: fill } = result;
        const tokens = `${fmtTokens(fill.tokenAmount, fill.decimals)} ${fill.symbol}`;
        setDone({
          side: fill.side,
          signature: result.signature,
          text: `${fill.side === "buy" ? "Bought" : "Sold"} ${tokens} for ${fmtUsd(fill.usdcAmount)} USDC.`,
        });
        setText("");
      } else if (result.status === "failed") {
        setFailed(
          `The trade failed on the network (${result.error}). No money moved.`,
        );
      } else {
        setFailed(
          "The network has not confirmed the trade yet. It will show in your positions when it does. Don't send it again.",
        );
      }
    } catch (cause) {
      setFailed(
        step === "sent" || (step === "sending" && mayHaveHappened(cause))
          ? "We lost the answer after sending the trade, so it may have gone through. Check your positions before you try again."
          : `${messageOf(cause)} No money moved.`,
      );
    } finally {
      setWorking(null);
      refreshAll();
    }
  }

  const receiveUnit = side === "buy" ? token.symbol : "USDC";
  const receive = (amount: string) =>
    side === "buy" ? fmtTokens(amount, token.decimals) : fmtUsd(amount);

  return (
    <Sheet lit>
      <h2 className="sr-only">Trade {token.symbol}</h2>
      <fieldset className="grid grid-cols-2 rounded-xl border border-line bg-void p-1">
        <legend className="sr-only">Side</legend>
        {(["buy", "sell"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={side === option}
            onClick={() => {
              setSide(option);
              setText("");
            }}
            className={cx(
              "min-h-11 rounded-lg text-sm font-semibold transition-colors",
              side !== option
                ? "text-faded hover:bg-white/8"
                : option === "buy"
                  ? "bg-up text-void"
                  : "bg-down text-void",
            )}
          >
            {option === "buy" ? "Buy" : "Sell"}
          </button>
        ))}
      </fieldset>

      <div className="mt-4">
        <label
          htmlFor="trade-amount"
          className="mb-1 block text-sm font-semibold"
        >
          {side === "buy" ? "Spend, in USDC" : `Sell, in ${token.symbol}`}
        </label>
        <input
          id="trade-amount"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="0.00"
          aria-describedby="trade-balance"
          className="num min-h-11 w-full field px-3 text-right text-lg placeholder:text-faded"
        />
        <p
          id="trade-balance"
          className="num mt-1 text-right text-xs text-faded"
        >
          {wallet
            ? side === "buy"
              ? `You hold ${fmtUsd(usdc)} USDC`
              : `You hold ${fmtTokens(held, token.decimals)} ${token.symbol}`
            : "Connect a wallet to see your balance"}
        </p>
        {side === "sell" && wallet && BigInt(held) > 0n ? (
          <div className="mt-2 flex gap-2">
            {[25, 50, 100].map((percent) => (
              <Btn
                key={percent}
                tone="quiet"
                className="flex-1"
                onClick={() => {
                  const part = (BigInt(held) * BigInt(percent)) / 100n;
                  const unit = 10n ** BigInt(token.decimals);
                  const fraction = (part % unit)
                    .toString()
                    .padStart(token.decimals, "0")
                    .replace(/0+$/, "");
                  setText(
                    fraction ? `${part / unit}.${fraction}` : `${part / unit}`,
                  );
                }}
              >
                {percent}%
              </Btn>
            ))}
          </div>
        ) : null}
      </div>

      <Rule />
      <div aria-live="polite">
        {quote ? (
          <>
            <Line label="You pay">
              {side === "buy"
                ? `${fmtUsd(quote.amountIn)} USDC`
                : `${fmtTokens(quote.amountIn, token.decimals)} ${token.symbol}`}
            </Line>
            <Line label="You get, about" strong>
              {receive(quote.amountOut)} {receiveUnit}
            </Line>
            <Line label="At least">
              {receive(quote.minAmountOut)} {receiveUnit}
            </Line>
            <Line label="Fee, already taken out">
              {fmtUsd(quote.feeOut)} USDC
            </Line>
            <Line label="Of that, to Realized">
              {fmtUsd(quote.partnerFee)} USDC
            </Line>
          </>
        ) : (
          <p className="py-2 text-sm text-faded">
            {parsed && "problem" in parsed
              ? parsed.problem
              : problem
                ? problem
                : wallet
                  ? "Enter an amount to see the quote and the fee before you sign."
                  : "The quote and the fee show here before you sign anything."}
          </p>
        )}
      </div>
      <Rule />

      {!ready ? null : wallet ? (
        <Btn
          tone="glow"
          className="w-full"
          disabled={!quote || working !== null}
          onClick={trade}
        >
          {working ??
            (side === "buy" ? `Buy ${token.symbol}` : `Sell ${token.symbol}`)}
        </Btn>
      ) : (
        <ConnectButton tone="glow" />
      )}
      <div className="mt-3 space-y-2">
        {done ? (
          <Note>
            <span>{done.text}</span>
            {config?.fakes === false && (
              <a
                className="ml-2 text-accent underline underline-offset-4"
                href={`https://solscan.io/tx/${encodeURIComponent(done.signature)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                View on Solscan ↗
              </a>
            )}
          </Note>
        ) : null}
        {done?.side === "buy" ? (
          <BtnLink
            tone="quiet"
            className="w-full"
            href={`/rules?mint=${encodeURIComponent(token.mint)}`}
          >
            Decide your exit now
          </BtnLink>
        ) : null}
        {failed ? <Note tone="error">{failed}</Note> : null}
      </div>
    </Sheet>
  );
}

function DemoPrice({ mint }: { mint: string }) {
  const { config } = useWallet();
  if (!config?.fakes) return null;
  const move = (percent: number) =>
    api("/api/dev/price", { mint, percent }).then(refreshAll, () => {});
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-sm">
      <span className="mr-auto text-faded">Demo: move the price</span>
      <Btn tone="quiet" onClick={() => move(200)}>
        Double it
      </Btn>
      <Btn tone="quiet" onClick={() => move(50)}>
        Halve it
      </Btn>
    </div>
  );
}

export function TokenView() {
  const { mint } = useParams<{ mint: string }>();
  const { config, wallet } = useWallet();
  const [timeframe, setTimeframe] = useState<(typeof TIMEFRAMES)[number]>("5m");
  const token = useLoad(`token:${mint}`, () =>
    api<{ token: Token & { decimals: number } }>(
      `/api/tokens/${encodeURIComponent(mint)}`,
    ),
  );
  const candles = useLoad(`candles:${mint}:${timeframe}`, () =>
    api<{ candles: Candle[] }>(
      `/api/tokens/${encodeURIComponent(mint)}/candles?tf=${timeframe}`,
    ),
  );

  const portfolio = useLoad(wallet ? `portfolio:${wallet}` : null, () =>
    api<Portfolio>("/api/portfolio"),
  );
  const marks = useMemo(
    () =>
      (portfolio.data?.trades ?? [])
        .filter((trade) => trade.mint === mint)
        .map((trade) => ({ side: trade.side, at: trade.createdAt })),
    [portfolio.data, mint],
  );
  useMarketClock(token.reload);
  useMarketClock(candles.reload);

  if (token.error && !token.data) {
    return (
      <div className="space-y-4">
        <Note tone="error">{token.error}</Note>
        <Btn onClick={token.reload} className="mr-4">
          Retry market data
        </Btn>
        <Link href="/trade" className="underline underline-offset-4">
          Back to all tokens
        </Link>
      </div>
    );
  }
  if (!token.data) return <p className="text-faded">Loading the token.</p>;
  const info = token.data.token;
  const thin =
    config !== null &&
    info.liquidity !== null &&
    BigInt(info.liquidity) < BigInt(config.minLiquidity);

  const position = portfolio.data?.positions.find((p) => p.mint === info.mint);
  const mine = (portfolio.data?.trades ?? []).filter(
    (trade) => trade.mint === info.mint,
  );
  const stats = [
    ["Liquidity, USD", info.liquidity === null ? "–" : fmtUsd(info.liquidity)],
    ["Market cap, USD", short(info.mcap)],
    ["Volume, 24 hours", short(info.volume24h)],
    ["Holders", short(info.holders)],
  ];

  return (
    <>
      <p className="mb-3 text-sm">
        <Link
          href="/trade"
          className="inline-flex min-h-11 items-center gap-2 text-faded hover:text-accent"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          >
            <path d="M17 10H3m6-6-6 6 6 6" />
          </svg>
          All tokens
        </Link>
      </p>
      <header className="sheet relative mb-5 flex flex-wrap items-center gap-x-10 gap-y-5 overflow-hidden px-5 py-5 sm:px-6">
        <div className="flex items-center gap-4">
          <TokenBadge
            mint={info.mint}
            symbol={info.symbol}
            className="h-14 w-14 text-lg"
          />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">
              <span className="num">{info.symbol}</span>{" "}
              <span className="text-base font-normal text-faded">
                {info.name}
              </span>
            </h1>
            <div className="flex flex-wrap items-baseline gap-3">
              <p className="num text-2xl tracking-tight sm:text-3xl">
                <span className="sr-only">Price </span>${fmtPrice(info.price)}
              </p>
              {info.change24h === null ? null : (
                <p
                  className={cx(
                    "num text-sm",
                    info.change24h >= 0 ? "text-up" : "text-down",
                  )}
                >
                  {info.change24h > 0 ? "+" : ""}
                  {info.change24h.toFixed(1)}%
                  <span className="text-faded"> 24 hours</span>
                </p>
              )}
            </div>
          </div>
        </div>
        <dl className="grid grow grid-cols-2 gap-x-6 gap-y-3 md:grid-cols-4">
          {stats.map(([name, value]) => (
            <div key={name} className="border-l border-line pl-4">
              <dt className="text-xs text-faded">{name}</dt>
              <dd className="num mt-0.5 text-sm">{value}</dd>
            </div>
          ))}
        </dl>
      </header>
      {thin ? (
        <div className="mb-5">
          <Note>
            This token has less than{" "}
            {fmtUsd(config?.minLiquidity).replace(/\.\d\d$/, "")} USD of
            liquidity. You can trade it and load your virtual card with it, but
            its profit does not score.
          </Note>
        </div>
      ) : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="min-w-0 space-y-5">
          <Sheet>
            <fieldset className="mb-2 flex flex-wrap gap-1 border-b border-line pb-2">
              <legend className="sr-only">Candle length</legend>
              {TIMEFRAMES.map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={timeframe === option}
                  onClick={() => setTimeframe(option)}
                  className={cx(
                    "num min-h-11 min-w-11 rounded-lg px-2 text-sm transition-colors",
                    timeframe === option
                      ? "bg-accent text-void"
                      : "text-faded hover:bg-white/8",
                  )}
                >
                  {option}
                </button>
              ))}
            </fieldset>
            {candles.error ? (
              <Note tone="error">{candles.error}</Note>
            ) : (
              <PriceChart
                candles={candles.data?.candles ?? NO_CANDLES}
                label={`${info.symbol} price, ${timeframe} candles`}
                view={`${info.mint}:${timeframe}`}
                trades={marks}
                averageCost={
                  position?.averageCost
                    ? Number(position.averageCost) / 1e12
                    : null
                }
              />
            )}
            <DemoPrice mint={info.mint} />
          </Sheet>
          {position || mine.length > 0 ? (
            <Sheet>
              <h2 className="text-lg font-semibold">Your {info.symbol}</h2>
              {position ? (
                <div className="mt-2 grid gap-x-10 sm:grid-cols-2">
                  <Line label="Worth, USD">
                    {position.value === null ? "–" : fmtUsd(position.value)}
                  </Line>
                  <Line label="Gain on paper, USD">
                    {position.unrealized === null
                      ? "–"
                      : fmtUsd(position.unrealized, { sign: true })}
                  </Line>
                </div>
              ) : null}
              <ul className="mt-2">
                {mine.slice(0, 8).map((trade) => (
                  <li
                    key={trade.id}
                    className="num flex flex-wrap justify-between gap-x-4 border-t border-line py-2 text-sm"
                  >
                    <span
                      className={trade.side === "buy" ? "text-up" : "text-down"}
                    >
                      {trade.side === "buy" ? "Buy" : "Sell"}
                    </span>
                    <span>{fmtTokens(trade.tokenAmount, trade.decimals)}</span>
                    <span>{fmtUsd(trade.usdcAmount)}</span>
                    <span className="text-faded">
                      {fmtDate(trade.createdAt, "time")}
                    </span>
                  </li>
                ))}
              </ul>
            </Sheet>
          ) : null}
        </div>
        {/* On a phone the order form comes before the market, not after it. */}
        <div className="lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <TradePanel token={info} />
        </div>
        <div className="min-w-0">
          <Market mint={info.mint} />
        </div>
      </div>
    </>
  );
}
