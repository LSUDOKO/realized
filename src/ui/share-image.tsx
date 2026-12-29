import { ImageResponse } from "next/og";
import type { ReactNode } from "react";

/** Every share picture is a slip of lit glass in the dark, next to the rule. */

export const SHARE_SIZE = { width: 1200, height: 630 };

const INK = "#f5f7ee";
const GLASS = "linear-gradient(170deg, #1c6955, #0a2a24 45%, #104236)";
const ROOM = "linear-gradient(135deg, #040e0c 40%, #114d42)";
const LIT = "#f5d59b";
export const FADED = "#caded4";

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
          <svg
            width="40"
            height="40"
            viewBox="0 0 32 32"
            aria-hidden="true"
            style={{ marginRight: 14 }}
          >
            <rect width="32" height="32" rx="9" fill="#81f3cb" />
            <path
              fill="#06201a"
              d="M6 25l4-18h10a6 6 0 0 1 .7 12L26 25h-6.4l-6.8-10H19a2 2 0 0 0 0-4h-5.2l-3.1 14z"
            />
          </svg>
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
          border: "2px solid #93d5ba",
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
