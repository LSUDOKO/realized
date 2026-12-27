import { ImageResponse } from "next/og";
import { connection } from "next/server";
import { fmtDate, fmtMultiple, fmtUsd } from "@/domain/format";
import { getSharedReceipt } from "@/server/profiles";
import { getDeps } from "@/server/runtime";

export const alt = "A receipt for profit spent with a virtual card on Realized";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#1a1814";
const PAPER = "#faf8f3";
const COUNTER = "#dddace";
const RED = "#c4221b";
const FADED = "#5f5a4e";

function Row({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
        fontSize: strong ? 44 : 30,
      }}
    >
      <span style={{ fontWeight: strong ? 700 : 400 }}>{label}</span>
      <span
        style={{ color: strong ? RED : INK, fontWeight: strong ? 700 : 400 }}
      >
        {value}
      </span>
    </div>
  );
}

const dashed = {
  display: "flex",
  height: 0,
  borderTop: `3px dashed ${FADED}`,
  width: "100%",
  margin: "18px 0",
};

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
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        background: COUNTER,
        color: INK,
        padding: "0 70px",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", width: 420 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            fontSize: 34,
            fontWeight: 700,
          }}
        >
          <div
            style={{ width: 22, height: 22, background: RED, marginRight: 14 }}
          />
          Realized
        </div>
        <div
          style={{
            fontSize: 68,
            fontWeight: 700,
            lineHeight: 1.05,
            marginTop: 28,
          }}
        >
          Paper gains do not count.
        </div>
        <div style={{ fontSize: 28, color: FADED, marginTop: 24 }}>
          Profit is scored once it is spent.
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 560,
          background: PAPER,
          padding: "40px 44px",
          boxShadow: "0 18px 40px rgba(26,24,20,0.18)",
        }}
      >
        {receipt ? (
          <div
            style={{ display: "flex", flexDirection: "column", width: "100%" }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "space-between",
              }}
            >
              <span style={{ fontSize: 44, fontWeight: 700 }}>
                {receipt.category}
              </span>
              <span style={{ fontSize: 24, color: FADED }}>
                {fmtDate(receipt.occurredAt)}
              </span>
            </div>
            {receipt.merchant ? (
              <div style={{ fontSize: 26, color: FADED }}>
                {receipt.merchant}
              </div>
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
                Spent by @{receipt.trader}
              </div>
            ) : null}
          </div>
        ) : (
          <div style={{ fontSize: 36 }}>This receipt is private.</div>
        )}
      </div>
    </div>,
    size,
  );
}
