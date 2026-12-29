import type { Metadata } from "next";
import { PageTitle } from "@/ui/kit";
import { ReceiptsView } from "./receipts-view";

export const metadata: Metadata = { title: "Receipts" };

export default function ReceiptsPage() {
  return (
    <main>
      <PageTitle
        art="receipt"
        lead="One receipt per purchase with your virtual card. A receipt is private until you share it."
      >
        Receipts
      </PageTitle>
      <ReceiptsView />
    </main>
  );
}
