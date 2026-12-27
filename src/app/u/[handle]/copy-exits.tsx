"use client";

import { useState } from "react";
import { api, messageOf } from "@/ui/api";
import { ConnectButton } from "@/ui/header";
import { Btn, BtnLink, Note } from "@/ui/kit";
import { refreshAll } from "@/ui/refresh";
import { useWallet } from "@/ui/wallet";

type Result = { copied: unknown[]; skipped: number; limitReached?: boolean };

/** Copies a public trader's exit rules onto the tokens the visitor also holds. */
export function CopyExits({ handle }: { handle: string }) {
  const { ready, wallet } = useWallet();
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function copy() {
    setWorking(true);
    setProblem(null);
    try {
      setResult(await api<Result>(`/api/profiles/${handle}/copy`, {}));
    } catch (cause) {
      setProblem(`${messageOf(cause)} No rule was copied.`);
    } finally {
      setWorking(false);
      refreshAll();
    }
  }

  if (!ready) return null;
  return (
    <div className="mt-3 space-y-2">
      {wallet ? (
        <Btn onClick={copy} disabled={working}>
          {working ? "Copying" : "Copy these exits"}
        </Btn>
      ) : (
        <>
          <p className="text-sm">Connect a wallet to copy these exits.</p>
          <ConnectButton />
        </>
      )}
      <p className="text-xs text-faded">
        A copy makes the same rules for tokens you hold, against your own
        average cost. It buys and sells nothing.
      </p>
      <div aria-live="polite" className="space-y-2">
        {result ? (
          <Note>
            {result.copied.length === 0
              ? "No rule was copied."
              : `Copied ${result.copied.length} ${result.copied.length === 1 ? "rule" : "rules"}.`}
            {result.skipped > 0
              ? ` Skipped ${result.skipped} for tokens you don't hold.`
              : ""}
            {result.limitReached
              ? " You reached your rule limit, so the rest were left out."
              : ""}
          </Note>
        ) : null}
        {result && result.copied.length > 0 ? (
          <BtnLink href="/rules" tone="quiet">
            See your rules
          </BtnLink>
        ) : null}
        {problem ? <Note tone="error">{problem}</Note> : null}
      </div>
    </div>
  );
}
