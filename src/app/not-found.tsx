import type { Metadata } from "next";
import { Art } from "@/ui/art";
import { BtnLink, Rule, Sheet } from "@/ui/kit";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main>
      <Sheet lit className="mx-auto max-w-lg">
        <Art name="empty" eager className="mx-auto h-64 w-64" />
        <h1 className="display text-4xl">There is no page here.</h1>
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
