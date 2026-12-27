import type { Metadata } from "next";
import { BtnLink, Rule, Sheet } from "@/ui/kit";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main>
      <Sheet torn className="max-w-md">
        <h1 className="text-xl font-semibold">There is no page here.</h1>
        <Rule />
        <p className="mb-4 text-sm">
          The link may be mistyped, or the page has moved.
        </p>
        <div className="flex flex-wrap gap-2">
          <BtnLink href="/">Go to the front page</BtnLink>
          <BtnLink href="/leaderboard" tone="quiet">
            See the leaderboard
          </BtnLink>
        </div>
      </Sheet>
    </main>
  );
}
