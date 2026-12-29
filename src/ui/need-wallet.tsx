"use client";

import type { ReactNode } from "react";
import { Art } from "./art";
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
      <Sheet lit className="mx-auto max-w-lg text-center">
        <Art name="shield" className="mx-auto h-56 w-56" />
        <p className="mb-6 text-lg">Connect a wallet to {what}.</p>
        <div className="pb-4">
          <ConnectButton tone="glow" />
        </div>
      </Sheet>
    );
  }
  return <>{children(wallet)}</>;
}
