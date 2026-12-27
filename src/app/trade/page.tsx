import type { Metadata } from "next";
import { TokenList } from "./token-list";

export const metadata: Metadata = { title: "Trade" };

export default function TradePage() {
  return (
    <main>
      <TokenList />
    </main>
  );
}
