import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle } from "@/ui/kit";
import { SandboxNotice } from "@/ui/sandbox-notice";
import { CashOutView } from "./cash-out-view";

export const metadata: Metadata = { title: "Cash out" };

export default function CashOutPage() {
  return (
    <main>
      <PageTitle
        art="chip"
        lead="Two steps. Sell a token for USDC, then load your virtual card with it. Your wallet signs both."
      >
        Cash out
      </PageTitle>
      <SandboxNotice />
      <Suspense fallback={<p className="text-faded">Loading.</p>}>
        <CashOutView />
      </Suspense>
    </main>
  );
}
