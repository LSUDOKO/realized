"use client";

import Link from "next/link";
import { Note } from "./kit";
import { useWallet } from "./wallet";

/** On the pages that load a virtual card, for as long as the Cards key is a test key. */
export function SandboxNotice() {
  const { config } = useWallet();
  if (!config?.sandbox) return null;
  return (
    <div className="mb-6">
      <Note>
        <strong>Virtual cards here are for testing.</strong> This site runs on
        Vibed&rsquo;s test key: a virtual card can&rsquo;t pay anywhere and
        payments are off, so nobody sends real USDC for one. Trading is real.
        You can sell a token and keep the USDC, or{" "}
        <Link href="/try" className="underline underline-offset-4">
          watch a virtual card work on Vibed&rsquo;s sandbox
        </Link>
        .
      </Note>
    </div>
  );
}
