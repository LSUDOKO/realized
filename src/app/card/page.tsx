import type { Metadata } from "next";
import { PageTitle } from "@/ui/kit";
import { SandboxNotice } from "@/ui/sandbox-notice";
import { CardView } from "./card-view";

export const metadata: Metadata = { title: "Virtual card" };

export default function CardPage() {
  return (
    <main>
      <PageTitle
        art="slab"
        lead="Profit you load here scores when you spend it. Vibed issues the virtual card and holds its balance."
      >
        Virtual card
      </PageTitle>
      <SandboxNotice />
      <CardView />
    </main>
  );
}
