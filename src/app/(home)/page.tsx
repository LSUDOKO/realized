import type { Metadata } from "next";
import { connection } from "next/server";
import { type CSSProperties, Suspense } from "react";
import { fmtPrice, fmtUsd } from "@/domain/format";
import type { Deps } from "@/server/deps";
import { leaderboard } from "@/server/leaderboard";
import { describeError } from "@/server/log";
import { latestSharedReceipts } from "@/server/profiles";
import { getDeps } from "@/server/runtime";
import { Art } from "@/ui/art";
import { Film } from "@/ui/film";
import { ConnectButton } from "@/ui/header";
import { HeroScene } from "@/ui/hero-scene";
import { BtnLink, Eyebrow, Line, Rule, Sheet } from "@/ui/kit";
import { ReceiptSlip } from "@/ui/receipt";
import { Reveal } from "@/ui/reveal";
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

/** How a profit gets counted, one scroll at a time. */
const STEPS: Step[] = [
  {
    title: "Buy a token",
    state: "cost recorded",
    says: "Your wallet signs the trade. Realized reads what you paid from the chain, not from its own notes.",
    art: "coins",
  },
  {
    title: "Sell it",
    state: "profit, on paper",
    says: "An exit rule can tell you when. The gain is worked out from the confirmed sale, and it still scores nothing.",
    art: "candles",
  },
  {
    title: "Load your virtual card",
    state: "still on paper",
    says: "The USDC from the sale goes onto a virtual card, out of reach of the next trade.",
    art: "slab",
  },
  {
    title: "Buy something with it",
    state: "profit, realized",
    says: "Coffee, a flight, rent. The purchase prints a receipt that names the token that paid for it.",
    art: "receipt",
  },
];

const FACTS = [
  ["0", "keys or funds of yours that Realized holds"],
  ["2", "signatures from a token to a loaded virtual card: the sale, the load"],
  ["1 min", "between two checks of your exit rules and your payments"],
] as const;

/** What the terminal is trading now. The page is whole without it. */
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
  return <p className="text-faded">This is not answering just now.</p>;
}

async function Tape() {
  const tokens =
    (await attempt("tokens", (deps) => deps.terminal.tokens())) ?? [];
  const shown = tokens.filter((token) => token.price !== null).slice(0, 12);
  if (shown.length < 4) return null;
  // Twice, so the strip can loop. It repeats the trade page, so it is hidden
  // from screen readers.
  return (
    <div
      aria-hidden="true"
      className="bleed overflow-hidden border-y border-line bg-panel/70 py-3"
    >
      <div className="slide-by flex w-max">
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
    </div>
  );
}

async function LatestReceipts() {
  const receipts = await attempt("receipts", latestSharedReceipts);
  if (!receipts) return <Down />;
  if (receipts.length === 0) {
    return (
      <p className="max-w-[60ch] text-faded">
        No receipt has been shared yet. The first trader to spend a profit and
        share it prints here.
      </p>
    );
  }
  return (
    <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {receipts.map((receipt) => (
        <li key={receipt.slug}>
          <ReceiptSlip receipt={receipt} />
        </li>
      ))}
    </ul>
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
        <div key={index} className="h-5 max-w-xl bg-white/8" />
      ))}
    </div>
  );
}

const nth = (index: number) => ({ "--i": index }) as CSSProperties;

function Hero() {
  return (
    <section className="bleed relative -mt-6 overflow-hidden sm:-mt-8">
      <div className="mx-auto grid max-w-7xl items-center px-4 sm:px-6 lg:min-h-[min(46rem,calc(100vh-5rem))] lg:grid-cols-[1fr_1.05fr]">
        <div className="relative z-10 pt-12 lg:py-16">
          <div className="arrive">
            <Eyebrow>Solana trading, scored by spending</Eyebrow>
          </div>
          <h1
            className="display arrive mt-6 text-6xl leading-[0.98] sm:text-7xl xl:text-[5.5rem]"
            style={nth(1)}
          >
            Paper gains
            <br />
            don&rsquo;t count.
          </h1>
          <p
            className="arrive mt-6 max-w-[46ch] text-lg text-faded"
            style={nth(2)}
          >
            Realized is a Solana trading app with one rule: a profit is scored
            only once you spend it. Trade a token, load a virtual card with what
            you made, buy something, and keep the receipt.
          </p>
          <div
            className="arrive mt-10 flex flex-wrap items-center gap-5"
            style={nth(3)}
          >
            <ConnectButton tone="glow" />
            <BtnLink href="/trade" tone="quiet">
              Open the terminal
            </BtnLink>
          </div>
        </div>
        <div className="relative mt-4 h-[25rem] sm:h-[32rem] lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:h-auto lg:w-[58%]">
          <HeroScene
            still={
              <Art
                name="stack"
                eager
                className="absolute inset-0 m-auto h-full w-auto object-contain"
              />
            }
          />
        </div>
      </div>
      <ul className="relative z-10 mx-auto grid max-w-7xl gap-x-8 px-4 pb-10 sm:px-6 md:grid-cols-3">
        {[
          ["Your wallet signs", "Every trade and every transfer. No password."],
          ["Exits set in advance", "Decide at 2x before the price is at 2x."],
          ["A receipt as proof", "It says which token paid, and how much."],
        ].map(([name, says]) => (
          <li
            key={name}
            className="border-t border-line py-5 md:border-t-0 md:border-l md:py-1 md:pl-6"
          >
            <p className="font-semibold">{name}</p>
            <p className="mt-1 text-sm text-faded">{says}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const TILE = "sheet h-full overflow-hidden p-6 sm:p-8";

function Why() {
  return (
    <section aria-labelledby="why">
      <div data-rise className="mb-10 max-w-3xl">
        <Eyebrow>Why it works this way</Eyebrow>
        <h2 id="why" className="display mt-4 text-4xl sm:text-6xl">
          Money you moved out is harder to lose again.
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
                the oldest load first. So a coffee knows which token bought it.
              </p>
              <Art
                name="chip"
                className="my-auto w-full [mask-image:linear-gradient(transparent_12%,#000_30%)]"
              />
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
            <h3 className="text-xl font-semibold">A real terminal</h3>
            <p className="mt-2 text-sm text-faded">
              Candles, volume, averages, your own buys and sells on the chart,
              and the fee before you sign.
            </p>
          </div>
        </div>
        <div data-rise>
          <div className={TILE}>
            <h3 className="text-xl font-semibold">
              Copy the exit, not the bet
            </h3>
            <p className="mt-2 text-sm text-faded">
              See how a public trader takes profit, and use the same rules on
              the tokens you hold.
            </p>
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
        <div className="space-y-24 pt-20 sm:space-y-32 sm:pt-28">
          <section aria-labelledby="counted">
            <div data-rise className="max-w-3xl">
              <Eyebrow>How a profit gets counted</Eyebrow>
              <h2 id="counted" className="display mt-4 text-4xl sm:text-6xl">
                Four steps, and only the last one scores.
              </h2>
            </div>
            <Story steps={STEPS} />
          </section>

          <Why />

          <section aria-labelledby="facts">
            <h2 id="facts" className="sr-only">
              Realized in numbers
            </h2>
            <dl>
              {FACTS.map(([number, says]) => (
                <div
                  key={says}
                  data-rise
                  className="flex flex-col-reverse items-baseline justify-between gap-x-10 border-t border-line py-8 sm:flex-row"
                >
                  <dt className="max-w-[34ch] text-lg text-faded">{says}</dt>
                  <dd className="display text-7xl whitespace-nowrap sm:text-9xl">
                    {number}
                  </dd>
                </div>
              ))}
            </dl>
          </section>

          <section aria-labelledby="latest">
            <div data-rise className="mb-10">
              <Eyebrow>Proof</Eyebrow>
              <h2 id="latest" className="display mt-4 text-4xl sm:text-6xl">
                Latest shared receipts
              </h2>
            </div>
            <Suspense fallback={<Waiting lines={4} />}>
              <LatestReceipts />
            </Suspense>
          </section>

          <section
            aria-labelledby="board"
            className="grid items-center gap-10 lg:grid-cols-2"
          >
            <div>
              <Eyebrow>This week</Eyebrow>
              <h2 id="board" className="display mt-4 text-4xl sm:text-6xl">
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

          <section
            aria-labelledby="start"
            className="relative overflow-hidden rounded-[2rem] border border-[#8f8cff80] bg-void bg-[radial-gradient(90%_70%_at_50%_110%,#4a36ff,#1a1080_45%,transparent)] pb-16 text-center sm:pb-24"
          >
            <div className="floor" aria-hidden="true" />
            <Film
              src="/film/flow.mp4"
              still="/film/flow.webp"
              className="aspect-[1600/520] w-full mix-blend-screen"
            />
            <div className="relative mx-auto max-w-2xl px-6 pt-6">
              <h2 id="start" className="display text-4xl sm:text-6xl">
                Take one gain off the screen.
              </h2>
              <p className="mx-auto mt-4 max-w-[44ch] text-[#d6d6ff]">
                Find a token, set the exit, and see what the profit buys.
              </p>
              <div className="mt-9 flex justify-center">
                <BtnLink href="/trade">Start trading</BtnLink>
              </div>
            </div>
          </section>
        </div>
      </Reveal>
    </main>
  );
}
