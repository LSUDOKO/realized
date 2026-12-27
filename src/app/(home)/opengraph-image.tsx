import { dashed, Heading, Row, SHARE_SIZE, shareImage } from "@/ui/share-image";

export const alt = "Realized: a profit counts only once it is spent";
export const size = SHARE_SIZE;
export const contentType = "image/png";

/** The rule itself, for links to the front page. */
export default function Image() {
  return shareImage(
    <div style={{ display: "flex", flexDirection: "column", width: "100%" }}>
      <Heading name="How it counts" note="Solana" />
      <div style={dashed} />
      <Row label="Buy a token" value="cost" />
      <Row label="Sell it" value="on paper" />
      <Row label="Load a virtual card" value="on paper" />
      <div style={dashed} />
      <Row label="Spend it" value="counts" strong />
    </div>,
  );
}
