import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { fmtDate, fmtUsd } from "@/domain/format";
import { getDeps } from "@/server/runtime";
import { BtnLink, Line, Rule, Sheet } from "@/ui/kit";
import { ShareLinks } from "@/ui/share-links";
import { load, type Props, tokenList } from "./load";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const recap = await load(params);
  if (!recap) return { title: "Recap not found", robots: { index: false } };
  const title = `@${recap.handle} spent ${fmtUsd(recap.score)} USD of profit in a week`;
  const description = `The week of ${fmtDate(Date.parse(recap.week))} on Realized, where a profit counts only once it is spent with a virtual card.`;
  return {
    // Read now, not at build: see the receipt page.
    metadataBase: new URL((await getDeps()).config.appUrl),
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
  };
}

async function Recap({ params }: Props) {
  await connection();
  const recap = await load(params);
  if (!recap) {
    return (
      <Sheet className="max-w-md">
        <h1 className="mb-2 text-xl font-semibold">
          There is no recap at this link.
        </h1>
        <p className="mb-4 text-sm">
          The trader may have gone private, or the link is mistyped.
        </p>
        <BtnLink href="/leaderboard">See the leaderboard</BtnLink>
      </Sheet>
    );
  }
  const { appUrl } = (await getDeps()).config;
  return (
    <div className="grid items-start gap-10 md:grid-cols-[minmax(0,26rem)_1fr]">
      <Sheet torn feed>
        <h1 className="num text-xl font-semibold">@{recap.handle}</h1>
        <p className="num text-sm text-faded">
          Week of {fmtDate(Date.parse(recap.week))}
          {recap.over ? "" : ", so far"}
        </p>
        <Rule />
        <Line label="Purchases that scored">{recap.purchases}</Line>
        <Line label="Rank">{recap.rank === null ? "–" : `#${recap.rank}`}</Line>
        {recap.paidBy.length > 0 ? (
          <Line label="Paid by">{tokenList(recap.paidBy)}</Line>
        ) : null}
        <Rule />
        <Line label="Profit spent, USD" strong accent>
          {fmtUsd(recap.score, { sign: true })}
        </Line>
      </Sheet>
      <div className="max-w-[52ch] space-y-4">
        <h2 className="text-xl font-semibold">What this recap says</h2>
        <p>
          <Link
            href={`/u/${recap.handle}`}
            className="num underline underline-offset-4"
          >
            @{recap.handle}
          </Link>{" "}
          {recap.score > 0n
            ? "turned trading profit into things, with a virtual card. Gains still on a screen are not in this number."
            : "has spent no trading profit this week."}
        </p>
        <p className="text-sm text-faded">
          The tokens come from receipts the trader chose to share. A later
          refund lowers the number.
        </p>
        <div className="flex flex-wrap gap-2">
          <BtnLink href="/" tone="red">
            Make your own
          </BtnLink>
          <BtnLink href="/leaderboard" tone="quiet">
            See the leaderboard
          </BtnLink>
        </div>
        {recap.score > 0n ? (
          <ShareLinks
            url={new URL(`/u/${recap.handle}/week/${recap.week}`, appUrl).href}
            text={`${fmtUsd(recap.score)} USD of trading profit spent in a week. Paper gains don't count.`}
          />
        ) : null}
      </div>
    </div>
  );
}

export default function RecapPage(props: Props) {
  return (
    <main>
      <Suspense fallback={<p className="text-faded">Printing the recap.</p>}>
        <Recap {...props} />
      </Suspense>
    </main>
  );
}
