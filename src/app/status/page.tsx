import type { Metadata } from "next";
import { PageTitle } from "@/ui/kit";
import { Checks } from "./checks";

export const metadata: Metadata = { title: "Service status" };
export default function Status() {
  return (
    <main className="mx-auto max-w-4xl">
      <PageTitle
        art="shield"
        lead="Check the services behind market prices, virtual cards and settlement. No wallet needed."
      >
        Service status
      </PageTitle>
      <Checks />
    </main>
  );
}
