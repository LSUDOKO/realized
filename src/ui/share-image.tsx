import { ImageResponse } from "next/og";
import type { ReactNode } from "react";

/** Every share picture is a slip of paper on the counter, next to the rule. */

export const SHARE_SIZE = { width: 1200, height: 630 };

const INK = "#1a1814";
const PAPER = "#faf8f3";
const COUNTER = "#dddace";
const RED = "#c4221b";
export const FADED = "#5f5a4e";

/** A line on the slip. */
export function Row({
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

/** The dashed line between parts of the slip. */
export const dashed = {
  display: "flex",
  height: 0,
  borderTop: `3px dashed ${FADED}`,
  width: "100%",
  margin: "18px 0",
};

/** The picture. Its renderer needs an explicit direction on every flex box. */
export function shareImage(slip: ReactNode): ImageResponse {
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
        {slip}
      </div>
    </div>,
    SHARE_SIZE,
  );
}

/** The top line of a slip: a name on the left, a date on the right. */
export function Heading({ name, note }: { name: string; note: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "baseline",
        justifyContent: "space-between",
      }}
    >
      <span style={{ fontSize: 44, fontWeight: 700 }}>{name}</span>
      <span style={{ fontSize: 24, color: FADED }}>{note}</span>
    </div>
  );
}
