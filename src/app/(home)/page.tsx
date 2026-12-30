import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { type CSSProperties, Suspense } from "react";
import { fmtDate, fmtPrice, fmtUsd } from "@/domain/format";
import type { Deps } from "@/server/deps";
import { leaderboard } from "@/server/leaderboard";
import { describeError } from "@/server/log";
import { tokenList } from "@/server/market";
import { latestSharedReceipts } from "@/server/profiles";
import { getDeps } from "@/server/runtime";
import { Art } from "@/ui/art";
import { ProfitPreview } from "@/ui/profit-preview";
import "./home.css";
import { HeroScene } from "@/ui/hero-scene";
import { BtnLink, Line, Rule, Sheet } from "@/ui/kit";
import { ReceiptSlip } from "@/ui/receipt";
import { Reveal } from "@/ui/reveal";
import { RibbonLight } from "@/ui/ribbon-light";
import { type Step, Story } from "@/ui/story";
import { Tilt } from "@/ui/tilt";
import { TokenBadge } from "@/ui/token-badge";

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  return {
    // Read now, not at build: see the receipt page.
    metadataBase: new URL((await getDeps()).config.appUrl),
    openGraph: {
      title: "Realized: paper gains don't count",
      description:
        "A Solana trading app where profit counts only once it is spent with a virtual card.",
      type: "website",
    },
    twitter: { card: "summary_large_image" },
  };
}

/** How a profit gets counted, from sale to purchase. */
const STEPS: Step[] = [
  {
    title: "Buy a token",
    state: "cost recorded",
    says: "Your wallet signs the trade. Realized reads the confirmed purchase on Solana to record your cost.",
    art: "coins",
  },
  {
    title: "Sell it",
    state: "sale confirmed · no score yet",
    says: "An exit rule alerts you when the price hits your target. You sign the sale. Realized subtracts your cost from the proceeds.",
    art: "candles",
  },
  {
    title: "Load your virtual card",
    state: "virtual card loaded · no score yet",
    says: "Choose how much USDC to load. Realized tracks the share of each load that came from profit.",
    art: "slab",
  },
  {
    title: "Buy something with it",
    state: "profit, realized",
    says: "Buy a coffee or book a flight. Your receipt shows which trade paid for it. Only the share funded by profit counts toward your score.",
    art: "receipt",
  },
];

/** Null when it fails: one source that is down must not take the page along. */
async function attempt<T>(
  name: string,
  run: (deps: Deps) => Promise<T>,
): Promise<T | null> {
  await connection();
  try {
    return await run(await getDeps());
  } catch (error) {
    console.error(`[home] ${name} failed: ${describeError(error)}`);
    return null;
  }
}

function Down() {
  return (
    <p className="text-faded">Data is unavailable. Refresh to try again.</p>
  );
}

async function Tape() {
  const list = await attempt("tokens", tokenList);
  if (!list) return null;
  const shown = list.tokens
    .filter((token) => token.price !== null)
    .slice(0, 12);
  if (shown.length < 4) return null;
  // Twice, so the strip can loop. It repeats the trade page, so it is hidden
  // from screen readers.
  return (
    <div className="bleed overflow-hidden border-y border-line bg-void/40 py-3">
      <div aria-hidden="true" className="slide-by flex w-max">
        {[...shown, ...shown].map((token, index) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: the list is shown twice and never reorders
            key={index}
            className="num flex items-center gap-2.5 px-6 text-sm"
          >
            <TokenBadge
              mint={token.mint}
              symbol={token.symbol}
              className="h-6 w-6 text-[9px]"
            />
            <span className="font-semibold">{token.symbol}</span>
            <span className="text-faded">{fmtPrice(token.price)}</span>
            {token.change24h === null ? null : (
              <span className={token.change24h >= 0 ? "text-up" : "text-down"}>
                {token.change24h > 0 ? "+" : ""}
                {token.change24h.toFixed(1)}%
              </span>
            )}
          </span>
        ))}
      </div>
      <p className="mt-2 px-6 text-right text-xs text-faded">
        Prices as of {fmtDate(list.asOf, "clock")}
      </p>
    </div>
  );
}

/** Nothing at all until someone has shared a receipt. */
async function LatestReceipts() {
  const receipts = await attempt("receipts", latestSharedReceipts);
  if (receipts?.length === 0) return null;
  return (
    <section aria-labelledby="latest">
      <h2 id="latest" className="display mb-10 text-4xl sm:text-6xl">
        Latest shared receipts
      </h2>
      {receipts ? (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {receipts.map((receipt) => (
            <li key={receipt.slug}>
              <ReceiptSlip receipt={receipt} />
            </li>
          ))}
        </ul>
      ) : (
        <Down />
      )}
    </section>
  );
}

async function BoardPreview() {
  const board = await attempt("leaderboard", (deps) =>
    leaderboard(deps, "week"),
  );
  if (!board) return <Down />;
  const top = board.rows.slice(0, 5);
  return (
    <Sheet lit>
      <h3 className="num text-sm font-semibold">
        Profit spent this week, in USD
      </h3>
      <Rule />
      {top.length === 0 ? (
        <p className="py-2 text-sm text-faded">
          Nobody has spent a profit this week. The first purchase tops the
          board.
        </p>
      ) : (
        <ol>
          {top.map((row) => (
            <li key={row.rank}>
              <Line
                accent={row.rank === 1}
                strong={row.rank === 1}
                label={
                  <>
                    <span className="num mr-2 inline-block w-5 text-faded">
                      {row.rank}
                    </span>
                    {row.handle ? (
                      <span className="num">@{row.handle}</span>
                    ) : (
                      <span className="text-faded">{row.name}</span>
                    )}
                  </>
                }
              >
                {fmtUsd(row.score)}
              </Line>
            </li>
          ))}
        </ol>
      )}
    </Sheet>
  );
}

function Waiting({ lines }: { lines: number }) {
  return (
    <div className="space-y-2" aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholder lines never reorder
        <div key={index} className="h-5 max-w-xl bg-ink/5" />
      ))}
    </div>
  );
}

const nth = (index: number) => ({ "--i": index }) as CSSProperties;

function Hero() {
  return (
    <section className="hero bleed -mt-6 sm:-mt-8">
      <RibbonLight seed={1.2} lift={0.02} className="hero-light" />
      <div className="mx-auto w-full max-w-7xl px-4 pt-10 pb-4 sm:px-6 min-[56rem]:py-16">
        <div className="relative z-10 min-[56rem]:max-w-[62%]">
          <h1 className="hero-title metal arrive">
            Paper gains
            <br />
            <em>don&rsquo;t count.</em>
          </h1>
          <p
            className="arrive mt-6 max-w-[40ch] text-lg leading-relaxed text-faded xl:text-xl"
            style={nth(1)}
          >
            Trade on Solana, spend with a virtual card, and see which trade paid
            for each purchase. Only profit you spend reaches the leaderboard.
          </p>
          <div
            className="hero-actions arrive mt-7 flex flex-wrap items-center gap-3"
            style={nth(2)}
          >
            <BtnLink href="/trade" tone="glow">
              Open the terminal
            </BtnLink>
            <BtnLink href="/try" tone="quiet">
              Run a real sandbox virtual card
            </BtnLink>
          </div>
          <div
            className="arrive mt-3 flex flex-wrap gap-x-6 font-medium underline decoration-line underline-offset-4"
            style={nth(3)}
          >
            <a
              href="#calculator"
              className="inline-flex min-h-11 items-center transition-colors hover:text-accent"
            >
              Try the score calculator
            </a>
            <Link
              href="/replay"
              className="inline-flex min-h-11 items-center transition-colors hover:text-accent"
            >
              Replay a sample receipt
            </Link>
            <Link
              href="/film"
              className="inline-flex min-h-11 items-center transition-colors hover:text-accent"
            >
              Watch the film
            </Link>
          </div>
        </div>
        <HeroScene />
      </div>
    </section>
  );
}

const TILE = "sheet h-full overflow-hidden p-6 sm:p-8";

function Why() {
  return (
    <section
      aria-labelledby="why"
      className="day bleed px-4 py-20 sm:px-6 sm:py-28"
    >
      <div className="mx-auto max-w-7xl">
        <div data-rise className="mb-10 max-w-3xl">
          <h2 id="why" className="display text-4xl sm:text-6xl">
            Plan the exit. Trace every purchase.
          </h2>
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <div data-rise>
            <Tilt className="h-full">
              <div className={TILE}>
                <div
                  aria-hidden="true"
                  className="dots absolute top-0 right-0 h-28 w-40 [mask-image:linear-gradient(225deg,#000,transparent_70%)]"
                />
                <Art name="trigger" className="mx-auto h-52 w-52" />
                <h3 className="mt-4 text-xl font-semibold">
                  Decide the exit early
                </h3>
                <p className="mt-2 text-sm text-faded">
                  Pick a multiple and a share to sell. When the price gets there
                  you get an alert, and the sale waits for your signature.
                </p>
              </div>
            </Tilt>
          </div>
          <div data-rise className="lg:row-span-2">
            <Tilt className="h-full">
              <div className={`${TILE} sheet-lit flex flex-col`}>
                <h3 className="text-xl font-semibold">
                  One line from trade to purchase
                </h3>
                <p className="mt-2 text-sm text-faded">
                  Each load remembers the sale behind it. Each purchase uses up
                  the oldest load first. So a coffee knows which token bought
                  it.
                </p>
                <Art name="chip" className="my-auto w-full" />
                <p className="num text-sm font-semibold">
                  Score = profit you spent
                </p>
                <p className="mt-1 text-sm text-faded">
                  A screenshot of a gain scores nothing. A receipt does.
                </p>
              </div>
            </Tilt>
          </div>
          <div data-rise>
            <Tilt className="h-full">
              <div className={TILE}>
                <Art name="shield" className="mx-auto h-52 w-52" />
                <h3 className="mt-4 text-xl font-semibold">
                  Nothing to hand over
                </h3>
                <p className="mt-2 text-sm text-faded">
                  No keys, no deposit, no email. Virtual card details go to you
                  and are never stored.
                </p>
              </div>
            </Tilt>
          </div>
          <div data-rise>
            <div className={TILE}>
              <h3 className="text-xl font-semibold">
                Trade with your history in view
              </h3>
              <p className="mt-2 text-sm text-faded">
                Candles, volume, averages, your own buys and sells on the chart,
                and the fee before you sign.
              </p>
            </div>
          </div>
          <div data-rise>
            <div className={TILE}>
              <h3 className="text-xl font-semibold">Copy an exit rule</h3>
              <p className="mt-2 text-sm text-faded">
                See how a public trader takes profit, and use the same rules on
                the tokens you hold.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <main>
      <Reveal>
        <Hero />
        <Suspense fallback={null}>
          <Tape />
        </Suspense>
        <section aria-labelledby="counted">
          <Story
            steps={STEPS}
            title="Four steps, and only the last one scores."
          />
        </section>

        <div className="space-y-24 py-20 sm:space-y-32 sm:py-28">
          <ProfitPreview />

          <Suspense fallback={<Waiting lines={4} />}>
            <LatestReceipts />
          </Suspense>

          <section
            aria-labelledby="board"
            className="grid items-center gap-10 lg:grid-cols-2"
          >
            <div>
              <h2 id="board" className="display text-4xl sm:text-6xl">
                Top of the leaderboard
              </h2>
              <div data-drift="30">
                <Art name="podium" className="w-full max-w-md" />
              </div>
            </div>
            <div data-rise>
              <Suspense fallback={<Waiting lines={5} />}>
                <BoardPreview />
              </Suspense>
              <BtnLink href="/leaderboard" tone="quiet" className="mt-5">
                See the whole board
              </BtnLink>
            </div>
          </section>
        </div>

        <Why />

        <section aria-labelledby="start" className="finale bleed -mb-24">
          <RibbonLight seed={6.1} className="finale-light" />
          <div className="relative mx-auto grid max-w-7xl items-center gap-8 px-4 py-20 sm:px-6 sm:py-28 lg:grid-cols-[1.4fr_.6fr]">
            <div>
              <h2 id="start" className="display">
                Take one gain off the screen.
              </h2>
              <p className="mt-6 max-w-[40ch] text-lg text-faded">
                Find a token, set the exit, and see what the profit buys.
              </p>
              <BtnLink href="/trade" className="finale-go mt-8">
                Start trading
              </BtnLink>
            </div>
            <div data-drift="60">
              <Art name="dinner" className="mx-auto w-full max-w-md" />
            </div>
          </div>
        </section>
      </Reveal>
    </main>
  );
}
