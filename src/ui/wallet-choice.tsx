"use client";

import { useEffect, useRef } from "react";
import { Btn } from "./kit";
import { useWallet } from "./wallet";
import { walletApps } from "./wallet-apps";

const isPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

const LINK =
  "flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-white hover:bg-accent";

/** Opens when a browser has several Solana wallets, or none. */
export function WalletChoice() {
  const { choices, connect, closeChoices } = useWallet();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (choices) dialog.current?.showModal();
    else dialog.current?.close();
  }, [choices]);

  return (
    <dialog
      ref={dialog}
      onClose={closeChoices}
      aria-labelledby="wallet-choice"
      className="m-auto w-[min(24rem,calc(100vw-2rem))] sheet sheet-lit p-6 text-ink backdrop:bg-void/80 backdrop:backdrop-blur-sm"
    >
      {choices ? (
        <>
          <h2 id="wallet-choice" className="mb-3 text-xl font-semibold">
            {choices.length > 0
              ? "Which wallet?"
              : isPhone()
                ? "Open Realized in your wallet"
                : "You need a Solana wallet"}
          </h2>
          {choices.length > 0 ? (
            <div className="grid gap-2">
              {choices.map((name) => (
                <Btn key={name} onClick={() => connect(name)}>
                  {name}
                </Btn>
              ))}
            </div>
          ) : isPhone() ? (
            <>
              <p className="mb-4 text-sm">
                Wallets on a phone work inside their own app. This page opens
                there, and you can connect.
              </p>
              <div className="grid gap-2">
                {walletApps(location.href).map((app) => (
                  <a key={app.name} href={app.href} className={LINK}>
                    Open in {app.name}
                  </a>
                ))}
              </div>
            </>
          ) : (
            <>
              <p className="mb-4 text-sm">
                This browser has none. Install one, then reload this page.
              </p>
              <div className="grid gap-2">
                <a href="https://phantom.com/download" className={LINK}>
                  Get Phantom
                </a>
                <a href="https://solflare.com/download" className={LINK}>
                  Get Solflare
                </a>
              </div>
            </>
          )}
          <Btn tone="quiet" className="mt-4 w-full" onClick={closeChoices}>
            Not now
          </Btn>
        </>
      ) : null}
    </dialog>
  );
}
