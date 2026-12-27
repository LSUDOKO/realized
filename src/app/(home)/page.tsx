import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { fmtUsd } from "@/domain/format";
import { leaderboard } from "@/server/leaderboard";
import { latestSharedReceipts } from "@/server/profiles";
import { getDeps } from "@/server/runtime";
import { ConnectButton } from "@/ui/header";
import { Line, Rule, Sheet } from "@/ui/kit";
import { ReceiptSlip } from "@/ui/receipt";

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

/** How the score is counted, printed the way the product prints everything. */
function HowItCounts() {
  const steps = [
    ["Buy a token", "cost recorded"],
    ["Sell it", "profit, on paper"],
    ["Load your virtual card", "still on paper"],
    ["Buy something with it", "profit, realized"],
  ];
  return (
    <Sheet torn feed className="w-full max-w-sm">
      <h2 className="num text-sm font-semibold">How a profit gets counted</h2>
      <Rule />
      <ol>
        {steps.map(([step, state], index) => (
          <li key={step} className="flex items-baseline gap-2 py-1 text-sm">
            <span className="num w-4 shrink-0 text-faded">{index + 1}</span>
            <span className="shrink-0">{step}</span>
            <span className="leader" aria-hidden="true" />
            <span
              className={`num shrink-0 ${index === 3 ? "font-semibold text-red" : "text-faded"}`}
            >
              {state}
            </span>
          </li>
        ))}
      </ol>
      <Rule />
      <p className="num text-sm font-semibold">Score = profit you spent</p>
      <p className="mt-1 text-sm text-faded">
        A screenshot of a gain scores nothing. A receipt does.
      </p>
    </Sheet>
  );
}

async function LatestReceipts() {
  await connection();
  const receipts = await latestSharedReceipts(await getDeps());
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
  await connection();
  const board = await leaderboard(await getDeps(), "week");
  const top = board.rows.slice(0, 5);
  return (
    <Sheet className="max-w-xl">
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
        <div key={index} className="h-5 max-w-xl bg-ink/8" />
      ))}
    </div>
  );
}

export default function Home() {
  return (
    <main className="space-y-16 sm:space-y-24">
      <section className="grid items-start gap-10 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <h1 className="text-5xl font-semibold leading-[1.02] tracking-tight sm:text-7xl">
            Paper gains
            <br />
            don&rsquo;t count.
          </h1>
          <p className="mt-6 max-w-[52ch] text-lg">
            Realized is a Solana trading app with one rule: a profit is scored
            only once you spend it. Trade a token, load a virtual card with what
            you made, buy something, and keep the receipt.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <ConnectButton tone="red" />
          </div>
        </div>
        <HowItCounts />
      </section>

      <section aria-labelledby="latest">
        <h2 id="latest" className="mb-6 text-2xl font-semibold tracking-tight">
          Latest shared receipts
        </h2>
        <Suspense fallback={<Waiting lines={4} />}>
          <LatestReceipts />
        </Suspense>
      </section>

      <section aria-labelledby="board">
        <h2 id="board" className="mb-6 text-2xl font-semibold tracking-tight">
          Top of the leaderboard
        </h2>
        <Suspense fallback={<Waiting lines={5} />}>
          <BoardPreview />
        </Suspense>
      </section>
    </main>
  );
}
