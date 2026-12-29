import type { Metadata } from "next";
import { ReceiptReplay } from "./receipt-replay";

export const metadata: Metadata = {
  title: "Receipt replay",
  description:
    "Follow an example Solana sale through a virtual card purchase, duplicate and refund. No wallet required.",
};

export default function ReplayPage() {
  return (
    <main className="mx-auto max-w-6xl">
      <ReceiptReplay />
    </main>
  );
}
