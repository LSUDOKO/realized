import type { Metadata } from "next";
import { Suspense } from "react";
import { PageTitle } from "@/ui/kit";
import { RulesView } from "./rules-view";

export const metadata: Metadata = { title: "Exit rules" };

export default function RulesPage() {
  return (
    <main>
      <PageTitle
        art="trigger"
        lead="Decide your exit before the price gets there. A rule alerts you when it fires. Selling is still your signature."
      >
        Exit rules
      </PageTitle>
      <Suspense fallback={<p className="text-faded">Loading.</p>}>
        <RulesView />
      </Suspense>
    </main>
  );
}
