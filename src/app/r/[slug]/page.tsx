import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { fmtUsd } from "@/domain/format";
import { HttpError } from "@/server/http";
import { getSharedReceipt } from "@/server/profiles";
import { getDeps } from "@/server/runtime";
import { BtnLink, Sheet } from "@/ui/kit";
import { ReceiptSlip } from "@/ui/receipt";
import { ShareLinks } from "@/ui/share-links";

type Props = { params: Promise<{ slug: string }> };

async function load(slug: string) {
  try {
    return await getSharedReceipt(await getDeps(), slug);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  // The receipt can change or go private, so this is read on each request.
  await connection();
  const { slug } = await params;
  const receipt = await load(slug);
  if (!receipt) return { title: "Receipt not found", robots: { index: false } };
  const who = receipt.trader ? `@${receipt.trader}` : "A trader";
  const title = `${fmtUsd(receipt.spentProfit, { sign: true })} USD of profit, spent on ${receipt.category.toLowerCase()}`;
  const description = `${who} spent ${fmtUsd(receipt.amount)} USD with a virtual card on Realized. ${fmtUsd(receipt.spentProfit)} USD of it was trading profit.`;
  return {
    // Read now, not at build: the built app doesn't know its own address, and
    // without one the share picture would point at localhost.
    metadataBase: new URL((await getDeps()).config.appUrl),
    title,
    description,
    openGraph: { title, description, type: "article" },
    twitter: { card: "summary_large_image", title, description },
  };
}

async function Receipt({ params }: Props) {
  await connection();
  const { slug } = await params;
  const receipt = await load(slug);
  if (!receipt) {
    return (
      <Sheet className="max-w-md">
        <h1 className="mb-2 text-xl font-semibold">
          There is no shared receipt at this link.
        </h1>
        <p className="mb-4 text-sm">
          Its owner may have made it private again, or the link is mistyped.
        </p>
        <BtnLink href="/">See the latest shared receipts</BtnLink>
      </Sheet>
    );
  }
  return (
    <div className="grid items-start gap-10 md:grid-cols-[minmax(0,26rem)_1fr]">
      <ReceiptSlip receipt={receipt} link={false} heading="h1" feed />
      <div className="max-w-[52ch] space-y-4">
        <h2 className="text-xl font-semibold">What this receipt says</h2>
        <p>
          {receipt.trader ? (
            <Link
              href={`/u/${receipt.trader}`}
              className="num underline underline-offset-4"
            >
              @{receipt.trader}
            </Link>
          ) : (
            "A trader"
          )}{" "}
          paid <span className="num">{fmtUsd(receipt.amount)}</span> USD with a
          virtual card.{" "}
          <span className="num">{fmtUsd(receipt.spentProfit)}</span> USD of that
          was profit from a trade.
        </p>
        <p className="text-faded">
          Realized counts a profit only when it is spent. The virtual card was
          loaded with the proceeds of a sale, and each purchase uses up the
          oldest load first. The profit share of that load is what this purchase
          realized. A refund takes it back.
        </p>
        <p className="text-sm text-faded">
          The virtual card number is never part of a receipt, and the name of
          the shop shows only if the owner chose to show it.
        </p>
        <div className="flex flex-wrap gap-2">
          <BtnLink href="/" tone="glow">
            Make your own
          </BtnLink>
          <BtnLink href="/leaderboard" tone="quiet">
            See the leaderboard
          </BtnLink>
        </div>
        <ShareLinks
          url={
            new URL(`/r/${receipt.slug}`, (await getDeps()).config.appUrl).href
          }
          text={`${fmtUsd(receipt.spentProfit)} USD of profit, spent on ${receipt.category.toLowerCase()}. Paper gains don't count.`}
        />
      </div>
    </div>
  );
}

export default function ReceiptPage(props: Props) {
  return (
    <main>
      <Suspense fallback={<p className="text-faded">Printing the receipt.</p>}>
        <Receipt {...props} />
      </Suspense>
    </main>
  );
}
