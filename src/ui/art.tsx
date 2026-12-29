import Image from "next/image";
import candles from "@/art/candles.webp";
import chip from "@/art/chip.webp";
import coins from "@/art/coins.webp";
import empty from "@/art/empty.webp";
import podium from "@/art/podium.webp";
import receipt from "@/art/receipt.webp";
import shield from "@/art/shield.webp";
import slab from "@/art/slab.webp";
import stack from "@/art/stack.webp";
import trigger from "@/art/trigger.webp";
import { cx } from "./kit";

/** Lit glass objects on black, made for Realized. docs/DESIGN.md says how. */
const ART = {
  candles,
  chip,
  coins,
  empty,
  podium,
  receipt,
  shield,
  slab,
  stack,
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
