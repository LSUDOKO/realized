import type { Metadata } from "next";
import { PositionsView } from "./positions-view";

export const metadata: Metadata = { title: "Positions" };

export default function PositionsPage() {
  return (
    <main>
      <PositionsView />
    </main>
  );
}
