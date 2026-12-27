import type { Metadata } from "next";
import { Suspense } from "react";
import { TokenView } from "./token-view";

export const metadata: Metadata = { title: "Token" };

export default function TokenPage() {
  return (
    <main>
      <Suspense fallback={<p className="text-faded">Loading the token.</p>}>
        <TokenView />
      </Suspense>
    </main>
  );
}
