import { ImageResponse } from "next/og";
import type { ReactNode } from "react";

/** Every share picture is a slip of lit glass in the dark, next to the rule. */

export const SHARE_SIZE = { width: 1200, height: 630 };

const INK = "#f3f3ff";
const GLASS = "linear-gradient(170deg, #4a3be0, #17114f 45%, #231a78)";
const ROOM = "linear-gradient(135deg, #03030d 40%, #1c1380)";
const LIT = "#cfd9ff";
export const FADED = "#c0c1e6";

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
        style={{ color: strong ? LIT : INK, fontWeight: strong ? 700 : 400 }}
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
        background: ROOM,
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
            style={{
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              width: 40,
              height: 40,
              paddingBottom: 9,
              borderRadius: 11,
              background: "linear-gradient(135deg, #8f7dff, #3a26ea)",
              marginRight: 14,
            }}
          >
            {[9, 15, 22].map((height) => (
              <div
                key={height}
                style={{
                  width: 6,
                  height,
                  margin: "0 1px",
                  borderRadius: 2,
                  background: "#fff",
                }}
              />
            ))}
          </div>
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
          background: GLASS,
          border: "2px solid #a9acff",
          borderRadius: 28,
          padding: "40px 44px",
          boxShadow: "0 0 90px rgba(90,72,255,0.6)",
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
