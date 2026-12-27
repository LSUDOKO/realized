"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useState } from "react";
import { shortWallet } from "@/domain/format";
import { api, messageOf } from "./api";
import { Btn, cx, Note } from "./kit";
import { NAV } from "./nav";
import { refreshAll } from "./refresh";
import { useWallet } from "./wallet";
import { WalletChoice } from "./wallet-choice";

export function ConnectButton({ tone = "ink" }: { tone?: "ink" | "red" }) {
  const { ready, config, wallet, busy, connect } = useWallet();
  if (!ready || wallet) return null;
  return (
    <Btn tone={tone} onClick={() => connect()} disabled={busy}>
      {busy
        ? "Waiting for the wallet"
        : config?.fakes
          ? "Connect demo wallet"
          : "Connect wallet"}
    </Btn>
  );
}

function WalletMenu() {
  const { ready, wallet, disconnect } = useWallet();
  if (!ready) return <span className="h-11 w-36" aria-hidden="true" />;
  if (!wallet) return <ConnectButton />;
  return (
    <div className="flex items-center gap-2">
      <span className="num text-sm" title={wallet}>
        <span className="sr-only">Connected wallet </span>
        {shortWallet(wallet)}
      </span>
      <Btn tone="quiet" onClick={disconnect}>
        Disconnect
      </Btn>
    </div>
  );
}

/** Shown only when the market, the chain and Vibed are fakes. */
function DemoDesk() {
  const { config, wallet } = useWallet();
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<{
    tone: "info" | "error";
    text: string;
  } | null>(null);
  if (!config?.fakes) return null;

  async function run(action: string, body: object, done: string) {
    setSaid(null);
    try {
      await api(`/api/dev/${action}`, body);
      setSaid({ tone: "info", text: done });
      refreshAll();
    } catch (cause) {
      setSaid({ tone: "error", text: messageOf(cause) });
    }
  }

  return (
    <div className="border-b border-dashed border-line bg-ink text-paper">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5 text-sm">
        <p>
          Demo mode. The market, the money and the virtual card are simulated.
        </p>
        <button
          type="button"
          className="min-h-11 underline underline-offset-4"
          aria-expanded={open}
          aria-controls="demo-desk"
          onClick={() => setOpen(!open)}
        >
          {open ? "Close demo desk" : "Open demo desk"}
        </button>
      </div>
      {open ? (
        <section
          id="demo-desk"
          aria-label="Demo desk"
          className="mx-auto max-w-6xl px-4 pb-3"
        >
          <div className="flex flex-wrap gap-2">
            <Btn
              className="bg-paper text-ink hover:bg-paper/85"
              disabled={!wallet}
              onClick={() =>
                run("fund", {}, "Added 1,000.00 USDC to your demo wallet.")
              }
            >
              Add 1,000 USDC
            </Btn>
            <Btn
              className="bg-paper text-ink hover:bg-paper/85"
              onClick={() =>
                run("clock", { ms: 60_000 }, "The clock moved one minute.")
              }
            >
              Clock +1 minute
            </Btn>
            <Btn
              className="bg-paper text-ink hover:bg-paper/85"
              onClick={() =>
                run("clock", { ms: 86_400_000 }, "The clock moved one day.")
              }
            >
              Clock +1 day
            </Btn>
            <Btn
              className="bg-paper text-ink hover:bg-paper/85"
              onClick={() =>
                run(
                  "tick",
                  {},
                  "The tick ran: rules, payments and virtual cards were checked.",
                )
              }
            >
              Run the tick
            </Btn>
          </div>
          {!wallet ? (
            <p className="mt-2 text-sm">Connect the demo wallet to add USDC.</p>
          ) : null}
          {said ? (
            <p
              role={said.tone === "error" ? "alert" : "status"}
              className="mt-2 text-sm"
            >
              {said.text}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/** `here` is the current path, or null while a dynamic route is still loading. */
function NavList({ here }: { here: string | null }) {
  const { wallet } = useWallet();
  const links = NAV.filter((item) => !item.signedIn || wallet);
  if (links.length === 0) return null;
  return (
    <nav
      aria-label="Main"
      className="order-3 -mx-1 flex w-full flex-wrap gap-x-1 sm:order-none sm:w-auto"
    >
      {links.map((item) => {
        const current = here === item.href || here?.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? "page" : undefined}
            className={cx(
              "flex min-h-11 shrink-0 items-center px-2 text-sm",
              current
                ? "font-semibold underline decoration-red decoration-2 underline-offset-8"
                : "hover:underline hover:underline-offset-8",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function NavHere() {
  return <NavList here={usePathname()} />;
}

export function Header() {
  const { error } = useWallet();
  return (
    <>
      <DemoDesk />
      <header className="border-b border-dashed border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2">
          <Link
            href="/"
            className="num flex min-h-11 items-center gap-2 text-lg font-semibold tracking-tight"
          >
            <span aria-hidden="true" className="inline-block h-3 w-3 bg-red" />
            Realized
          </Link>
          {/* The path of a dynamic route is known only at request time. */}
          <Suspense fallback={<NavList here={null} />}>
            <NavHere />
          </Suspense>
          <div className="ml-auto">
            <WalletMenu />
          </div>
        </div>
      </header>
      <WalletChoice />
      {error ? (
        <div className="mx-auto w-full max-w-6xl px-4 pt-3">
          <Note tone="error">{error} No money moved.</Note>
        </div>
      ) : null}
    </>
  );
}
