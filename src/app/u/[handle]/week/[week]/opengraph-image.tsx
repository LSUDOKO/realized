import { connection } from "next/server";
import { fmtDate, fmtUsd } from "@/domain/format";
import {
  dashed,
  FADED,
  Heading,
  Row,
  SHARE_SIZE,
  shareImage,
} from "@/ui/share-image";
import { load, type Props, tokenList } from "./load";

export const alt = "One week of profit spent with a virtual card on Realized";
export const size = SHARE_SIZE;
export const contentType = "image/png";

/** The recap as a picture, for link previews. */
export default async function Image({ params }: Props) {
  await connection();
  const recap = await load(params);
  return shareImage(
    recap ? (
      <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
        <Heading name={`@${recap.handle}`} note="" />
        <div style={{ fontSize: 26, color: FADED }}>
          {`Week of ${fmtDate(Date.parse(recap.week))}`}
        </div>
        <div style={dashed} />
        <Row label="Purchases" value={String(recap.purchases)} />
        <Row
          label="Rank"
          value={recap.rank === null ? "–" : `#${recap.rank}`}
        />
        {recap.paidBy.length > 0 ? (
          <Row label="Paid by" value={tokenList(recap.paidBy)} />
        ) : null}
        <div style={dashed} />
        <Row
          label="Profit spent"
          value={fmtUsd(recap.score, { sign: true })}
          strong
        />
      </div>
    ) : (
      <div style={{ fontSize: 36 }}>There is no recap at this link.</div>
    ),
  );
}
