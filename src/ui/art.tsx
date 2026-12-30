import Image from "next/image";
import candles from "@/art/candles.webp";
import chip from "@/art/chip.webp";
import coins from "@/art/coins.webp";
import dinner from "@/art/dinner.webp";
import empty from "@/art/empty.webp";
import podium from "@/art/podium.webp";
import receipt from "@/art/receipt.webp";
import shield from "@/art/shield.webp";
import slab from "@/art/slab.webp";
import trigger from "@/art/trigger.webp";
import { cx } from "./kit";

/** Chrome and cobalt objects with real transparency. docs/DESIGN.md says how. */
const ART = {
  candles,
  chip,
  coins,
  dinner,
  empty,
  podium,
  receipt,
  shield,
  slab,
  trigger,
};

export type ArtName = keyof typeof ART;

/** Decoration only: the words beside it say everything it shows. */
export function Art({
  name,
  className,
  eager = false,
}: {
  name: ArtName;
  className?: string;
  eager?: boolean;
}) {
  return (
    <Image
      src={ART[name]}
      alt=""
      unoptimized
      loading={eager ? "eager" : "lazy"}
      className={cx("art", className)}
    />
  );
}
