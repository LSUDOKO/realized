import type { Metadata } from "next";
import { PurchasePlan } from "@/ui/purchase-plan";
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
      <PurchasePlan
        sample
        funding={[
          { amount: "20000000", remaining: "20000000", profit: "0" },
          { amount: "80000000", remaining: "80000000", profit: "40000000" },
        ]}
      />
    </main>
  );
}
