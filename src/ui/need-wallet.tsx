"use client";

import type { ReactNode } from "react";
import { ConnectButton } from "./header";
import { Sheet } from "./kit";
import { useWallet } from "./wallet";

/** Shows its children to a signed-in wallet, and a way to sign in to anyone else. */
export function NeedWallet({
  what,
  children,
}: {
  /** Completes "Connect a wallet to …". */
  what: string;
  children: (wallet: string) => ReactNode;
}) {
  const { ready, wallet } = useWallet();
  if (!ready) return <p className="text-faded">Loading.</p>;
  if (!wallet) {
    return (
      <Sheet className="max-w-md">
        <p className="mb-4">Connect a wallet to {what}.</p>
        <ConnectButton tone="red" />
      </Sheet>
    );
  }
  return <>{children(wallet)}</>;
}
