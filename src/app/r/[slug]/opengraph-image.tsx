import { connection } from "next/server";
import { fmtDate, fmtMultiple, fmtUsd } from "@/domain/format";
import { getSharedReceipt } from "@/server/profiles";
import { getDeps } from "@/server/runtime";
import {
  dashed,
  FADED,
  Heading,
  Row,
  SHARE_SIZE,
  shareImage,
} from "@/ui/share-image";

export const alt = "A receipt for profit spent with a virtual card on Realized";
export const size = SHARE_SIZE;
export const contentType = "image/png";

/** The receipt as a picture, for link previews. */
export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  await connection();
  const { slug } = await params;
  const receipt = await getSharedReceipt(await getDeps(), slug).catch(
    () => null,
  );
  return shareImage(
    receipt ? (
      <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
        <Heading name={receipt.category} note={fmtDate(receipt.occurredAt)} />
        {receipt.merchant ? (
          <div style={{ fontSize: 26, color: FADED }}>{receipt.merchant}</div>
        ) : null}
        <div style={dashed} />
        <Row label="Spent" value={fmtUsd(receipt.amount)} />
        <Row
          label="Paid by"
          value={
            receipt.paidBy
              ? `$${receipt.paidBy.symbol} ${fmtMultiple(receipt.paidBy.multiple)}`
              : "virtual card balance"
          }
        />
        <div style={dashed} />
        <Row
          label="Profit spent"
          value={fmtUsd(receipt.spentProfit, { sign: true })}
          strong
        />
        {receipt.trader ? (
          <div style={{ fontSize: 26, color: FADED, marginTop: 16 }}>
            {`Spent by @${receipt.trader}`}
          </div>
        ) : null}
      </div>
    ) : (
      <div style={{ fontSize: 36 }}>This receipt is private.</div>
    ),
  );
}
