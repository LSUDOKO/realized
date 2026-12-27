import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { fmtDate, fmtShare, fmtUsd } from "@/domain/format";
import { HttpError } from "@/server/http";
import { getProfile } from "@/server/profiles";
import { getDeps } from "@/server/runtime";
import { BtnLink, Line, Rule, Sheet } from "@/ui/kit";
import { ReceiptSlip } from "@/ui/receipt";
import { CopyExits } from "./copy-exits";

type Props = { params: Promise<{ handle: string }> };

async function load(handle: string) {
  try {
    return await getProfile(await getDeps(), handle);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const { handle } = await params;
  const profile = await load(handle);
  if (!profile) return { title: "Trader not found", robots: { index: false } };
  return {
    title: `@${profile.handle}`,
    description: `@${profile.handle} has spent ${fmtUsd(profile.scoreAll)} USD of trading profit with a virtual card on Realized.`,
  };
}

async function Profile({ params }: Props) {
  await connection();
  const { handle } = await params;
  const profile = await load(handle);
  if (!profile) {
    return (
      <Sheet className="max-w-md">
        <h1 className="mb-2 text-xl font-semibold">
          There is no public trader at this address.
        </h1>
        <p className="mb-4 text-sm">
          The handle may be mistyped, or its owner went private.
        </p>
        <BtnLink href="/leaderboard">See the leaderboard</BtnLink>
      </Sheet>
    );
  }
  return (
    <>
      <header className="mb-8">
        <h1 className="num text-3xl font-semibold tracking-tight sm:text-4xl">
          @{profile.handle}
          {profile.holder ? (
            <span className="ml-3 border border-ink/60 px-2 align-middle text-sm font-normal">
              holder
            </span>
          ) : null}
        </h1>
        <p className="mt-2 text-faded">
          Trading on Realized since {fmtDate(profile.joinedAt)}.
        </p>
      </header>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,24rem)_1fr]">
        <div className="space-y-8">
          <Sheet torn>
            <h2 className="num text-sm font-semibold">Profit spent, in USD</h2>
            <Rule />
            <Line label="This week" strong accent>
              {fmtUsd(profile.scoreWeek)}
            </Line>
            <Line label="Rank this week">
              {profile.rankWeek === null ? "–" : `#${profile.rankWeek}`}
            </Line>
            <Rule />
            <Line label="All time">{fmtUsd(profile.scoreAll)}</Line>
            <Line label="Rank, all time">
              {profile.rank === null ? "–" : `#${profile.rank}`}
            </Line>
            <Rule />
            <div className="flex flex-wrap gap-x-4 text-sm">
              {[
                ["This week's recap", profile.week],
                ["Last week's recap", profile.lastWeek],
              ].map(([label, week]) => (
                <Link
                  key={week}
                  href={`/u/${profile.handle}/week/${week}`}
                  className="flex min-h-11 items-center underline underline-offset-4"
                >
                  {label}
                </Link>
              ))}
            </div>
          </Sheet>

          <section aria-labelledby="exits-title">
            <h2 id="exits-title" className="mb-3 text-xl font-semibold">
              Exit rules
            </h2>
            <Sheet>
              {profile.rules.length === 0 ? (
                <p className="text-sm text-faded">
                  @{profile.handle} has no exit rules to show right now.
                </p>
              ) : (
                <>
                  <ul>
                    {profile.rules.map((rule) => (
                      <li
                        key={`${rule.mint}-${rule.triggerValue}-${rule.shareBps}`}
                        className="border-b border-dashed border-line py-2 text-sm"
                      >
                        <span className="num font-semibold">{rule.symbol}</span>
                        : sell {fmtShare(rule.shareBps)} at{" "}
                        {fmtShare(rule.triggerValue, "x")} average cost
                      </li>
                    ))}
                  </ul>
                  <p className="mt-3 text-xs text-faded">
                    Only the shape of each rule is public: a multiple and a
                    share. Prices, amounts and entries are not.
                  </p>
                  <CopyExits handle={profile.handle} />
                </>
              )}
            </Sheet>
          </section>
        </div>

        <section aria-labelledby="shared-title">
          <h2 id="shared-title" className="mb-3 text-xl font-semibold">
            Shared receipts
          </h2>
          {profile.receipts.length === 0 ? (
            <p className="text-faded">
              @{profile.handle} has not shared a receipt yet.
            </p>
          ) : (
            <ul className="grid items-start gap-6 sm:grid-cols-2">
              {profile.receipts.map((receipt) => (
                <li key={receipt.slug}>
                  <ReceiptSlip receipt={receipt} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

export default function ProfilePage(props: Props) {
  return (
    <main>
      <Suspense fallback={<p className="text-faded">Loading the trader.</p>}>
        <Profile {...props} />
      </Suspense>
    </main>
  );
}
