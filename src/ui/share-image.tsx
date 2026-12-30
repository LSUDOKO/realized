import { ImageResponse } from "next/og";
import type { ReactNode } from "react";

/** Every share picture is a white till receipt on black and blue, next to the rule. */

export const SHARE_SIZE = { width: 1200, height: 630 };

const INK = "#0b0e1c";
const GLASS = "#ffffff";
const ROOM = "linear-gradient(118deg, #050609 38%, #1a3fe8 78%, #86bbff)";
const LIT = "#1d3bff";
export const FADED = "#50586e";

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
        color: "#ffffff",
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
            <rect width="32" height="32" rx="9" fill="#ffffff" />
            <path
              fill="#2436ff"
              d="M8 6h9.6c4 0 6.4 2.5 6.4 6 0 3.1-1.6 5.1-4 6.1L24.5 26h-6.3l-4-6.5H14V26l-1.5-1.8L11 26l-1.5-1.8L8 26zM14 10.6v4h3.1c2.5 0 2.5-4 0-4z"
              fillRule="evenodd"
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
          Paper gains don&rsquo;t count.
        </div>
        <div style={{ fontSize: 28, color: "#dfe5ff", marginTop: 24 }}>
          Profit is scored once it is spent.
        </div>
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          width: 560,
          background: GLASS,
          color: INK,
          borderRadius: 6,
          padding: "40px 44px",
          boxShadow: "0 40px 80px rgba(8,12,80,0.45)",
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
