"use client";

import { useCallback, useEffect, useState } from "react";
import { fmtDate, fmtUsd } from "@/domain/format";
import { parseUsd } from "@/domain/money";
import { api, messageOf } from "@/ui/api";
import { Btn, BtnLink, cx, Line, Note, Rule, Sheet } from "@/ui/kit";
import { Logo } from "@/ui/logo";
import { NeedWallet } from "@/ui/need-wallet";
import { PurchasePlan } from "@/ui/purchase-plan";
import { Qr } from "@/ui/qr";
import { refreshAll, useRefresh } from "@/ui/refresh";
import { OpenSweeps } from "@/ui/sweeps";
import { Tilt } from "@/ui/tilt";
import type { Card, CardCode, CardDetails, CardTransaction } from "@/ui/types";
import { useLoad } from "@/ui/use-load";
import { useWallet } from "@/ui/wallet";

/** How long card details and wallet links stay on screen before they are dropped. */
const SHOWN_FOR = 60_000;

function CopyBtn({ value, what }: { value: string; what: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="min-h-11 px-2 text-sm underline underline-offset-4"
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          },
          () => {},
        )
      }
    >
      {copied ? "Copied" : "Copy"}
      <span className="sr-only"> the {what}</span>
    </button>
  );
}

function Details({ frozen }: { frozen: boolean }) {
  const [details, setDetails] = useState<CardDetails | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Details live in this component's memory and are dropped after a minute.
  useEffect(() => {
    if (!details) return;
    const timer = setTimeout(() => setDetails(null), SHOWN_FOR);
    return () => clearTimeout(timer);
  }, [details]);

  async function reveal() {
    setWorking(true);
    setProblem(null);
    try {
      setDetails(
        (await api<{ details: CardDetails }>("/api/card/reveal", {})).details,
      );
    } catch (cause) {
      setProblem(messageOf(cause));
    } finally {
      setWorking(false);
    }
  }

  return (
    <section aria-labelledby="details-title">
      <h2 id="details-title" className="num text-sm font-semibold">
        Virtual card details
      </h2>
      {details?.kind === "inline" ? (
        <div className="mt-1">
          {(
            [
              [
                "Virtual card number",
                details.number.replace(/(.{4})(?=.)/g, "$1 "),
                details.number,
                "virtual card number",
              ],
              ["Expires", details.expiry, details.expiry, "expiry date"],
              [
                "Security code (CVV)",
                details.cvv,
                details.cvv,
                "security code",
              ],
            ] as const
          ).map(([label, shown, raw, what]) => (
            <div
              key={label}
              className="flex items-center justify-between gap-2 border-t border-line"
            >
              <span className="text-sm">{label}</span>
              <span className="flex items-center">
                <span className="num">{shown}</span>
                <CopyBtn value={raw} what={what} />
              </span>
            </div>
          ))}
          {details.billingAddress ? (
            <p className="border-t border-line py-2 text-sm">
              Billing address: {details.billingAddress}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Btn tone="quiet" onClick={() => setDetails(null)}>
              Hide the details
            </Btn>
            <p className="text-xs text-faded">
              They hide by themselves after a minute. Realized does not keep
              them.
            </p>
          </div>
        </div>
      ) : details?.kind === "url" ? (
        <div className="mt-2 space-y-2">
          <a
            href={details.detailsUrl}
            target="_blank"
            rel="noreferrer"
            onClick={() => setDetails(null)}
            className="flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-void"
          >
            Open your virtual card details on Vibed
          </a>
          <p className="text-xs text-faded">
            The link works once and opens Vibed&rsquo;s own page. Realized does
            not keep it.
          </p>
        </div>
      ) : (
        <div className="mt-2">
          <p className="mb-2 text-sm text-faded">
            The number, expiry date and security code, for paying online.
            {frozen
              ? " The virtual card is frozen, so shops will decline it until you unfreeze it."
              : ""}
          </p>
          <Btn onClick={reveal} disabled={working}>
            {working ? "Asking Vibed" : "Show virtual card details"}
          </Btn>
        </div>
      )}
      {problem ? (
        <div className="mt-2">
          <Note tone="error">{problem}</Note>
        </div>
      ) : null}
    </section>
  );
}

function PhoneWallet() {
  const [url, setUrl] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    if (!url) return;
    const timer = setTimeout(() => setUrl(null), SHOWN_FOR * 2);
    return () => clearTimeout(timer);
  }, [url]);

  async function fetchLink() {
    setWorking(true);
    setProblem(null);
    try {
      const { url } = await api<{ url: string }>("/api/card/wallet-link", {});
      // Asked now, not at load: a tablet can gain or lose its mouse.
      setTouch(matchMedia("(pointer: coarse)").matches);
      setUrl(url);
    } catch (cause) {
      setProblem(messageOf(cause));
    } finally {
      setWorking(false);
    }
  }

  return (
    <section aria-labelledby="wallet-title">
      <h2 id="wallet-title" className="num text-sm font-semibold">
        Apple Pay and Google Pay
      </h2>
      {url ? (
        <div className="mt-2 grid gap-4 sm:grid-cols-[auto_1fr] sm:items-center">
          {touch ? null : (
            <Qr
              text={url}
              label="QR code that adds this virtual card to Apple Pay or Google Pay on your phone"
            />
          )}
          <div className="space-y-2">
            {touch ? (
              <a
                href={url}
                rel="noreferrer"
                className="flex min-h-11 items-center justify-center rounded-xl bg-ink px-4 text-sm font-semibold text-void"
              >
                Add to this phone&rsquo;s wallet
              </a>
            ) : (
              <p className="text-sm">
                Scan the code with your phone&rsquo;s camera. It opens
                Vibed&rsquo;s page that adds the virtual card to your phone.
              </p>
            )}
            <p className="text-xs text-faded">
              The link is fresh and short-lived. It hides after two minutes.
            </p>
            {touch ? null : (
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center text-sm underline underline-offset-4"
              >
                Open the link on this device instead
              </a>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-2">
          <p className="mb-2 text-sm text-faded">
            Pay in shops by tapping your phone.
          </p>
          <Btn onClick={fetchLink} disabled={working}>
            {working ? "Asking Vibed" : "Add to Apple Pay or Google Pay"}
          </Btn>
        </div>
      )}
      {problem ? (
        <div className="mt-2">
          <Note tone="error">{problem}</Note>
        </div>
      ) : null}
    </section>
  );
}

function Codes() {
  const { config } = useWallet();
  const [codes, setCodes] = useState<CardCode[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    api<{ codes: CardCode[] }>("/api/card/codes", {}).then(
      (next) => {
        setCodes(next.codes);
        setProblem(null);
      },
      (cause) => setProblem(messageOf(cause)),
    );
  }, []);
  // Codes are read live every few seconds while the page is open, and kept nowhere.
  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);
  useRefresh(load);

  return (
    <section aria-labelledby="codes-title">
      <h2 id="codes-title" className="num text-sm font-semibold">
        Security codes
      </h2>
      <div aria-live="polite" className="mt-1">
        {codes.length === 0 ? (
          <p className="text-sm text-faded">
            A shop may ask for a code when you pay online. It shows here within
            a few seconds. None right now.
          </p>
        ) : (
          <ul>
            {codes.map((code) => (
              <li
                key={`${code.code}-${code.receivedAt}`}
                className="flex items-center justify-between gap-2 border-t border-line"
              >
                <span className="text-sm text-faded">
                  {code.receivedAt
                    ? fmtDate(code.receivedAt, "time")
                    : "Just now"}
                </span>
                <span className="flex items-center">
                  <span className="num text-xl font-semibold tracking-widest">
                    {code.code}
                  </span>
                  <CopyBtn value={code.code} what="code" />
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {problem ? (
        <p className="mt-1 text-xs text-faded">
          Couldn&rsquo;t read codes just now: {problem}
        </p>
      ) : null}
      {config?.fakes ? (
        <Btn
          tone="quiet"
          className="mt-2"
          onClick={() => api("/api/dev/code", {}).then(refreshAll, () => {})}
        >
          Demo: send a code
        </Btn>
      ) : null}
    </section>
  );
}

function DemoPurchase() {
  const { config } = useWallet();
  const [merchant, setMerchant] = useState("CORNER MARKET");
  const [amount, setAmount] = useState("12.50");
  const [problem, setProblem] = useState<string | null>(null);
  if (!config?.fakes) return null;
  async function buy(outcome: "approved" | "declined") {
    setProblem(null);
    try {
      await api("/api/dev/purchase", {
        merchant,
        amount: parseUsd(amount.trim()).toString(),
        outcome,
      });
    } catch (cause) {
      setProblem(messageOf(cause));
    }
    refreshAll();
  }
  return (
    <fieldset className="mt-4 border-t border-line pt-3">
      <legend className="text-sm font-semibold">
        Demo: pay with the virtual card
      </legend>
      <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_7rem]">
        <div>
          <label htmlFor="demo-shop" className="mb-1 block text-xs text-faded">
            Shop
          </label>
          <input
            id="demo-shop"
            value={merchant}
            onChange={(event) => setMerchant(event.target.value)}
            className="num min-h-11 w-full field px-3"
          />
        </div>
        <div>
          <label
            htmlFor="demo-amount"
            className="mb-1 block text-xs text-faded"
          >
            Amount, USD
          </label>
          <input
            id="demo-amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className="num min-h-11 w-full field px-3 text-right"
          />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Btn tone="quiet" onClick={() => buy("approved")}>
          Buy
        </Btn>
        <Btn tone="quiet" onClick={() => buy("declined")}>
          Try a purchase that is declined
        </Btn>
      </div>
      {problem ? (
        <div className="mt-2">
          <Note tone="error">{problem}</Note>
        </div>
      ) : null}
    </fieldset>
  );
}

function Transactions({ wallet }: { wallet: string }) {
  const { data, error } = useLoad(`card-tx:${wallet}`, () =>
    api<{ transactions: CardTransaction[]; stale: boolean }>(
      "/api/card/transactions",
    ),
  );
  const rows = data?.transactions ?? [];
  return (
    <section aria-labelledby="tx-title" className="mt-10">
      <h2 id="tx-title" className="mb-3 text-xl font-semibold">
        Virtual card transactions
      </h2>
      <Sheet>
        {error ? <Note tone="error">{error}</Note> : null}
        {data?.stale ? (
          <Note>Vibed says this list may be a few minutes behind.</Note>
        ) : null}
        {rows.length === 0 && !error ? (
          <p className="text-sm text-faded">
            Nothing yet. A purchase shows here seconds after you pay.
          </p>
        ) : (
          <ul>
            {rows.map((row) => {
              const amount = BigInt(row.amount);
              return (
                <li key={row.id} className="border-b border-line py-2">
                  <div className="flex items-baseline gap-2">
                    <span className="num min-w-0 truncate text-sm font-semibold">
                      {row.description ?? "Virtual card transaction"}
                    </span>
                    <span className="leader" aria-hidden="true" />
                    <span
                      className={cx(
                        "num shrink-0 text-sm",
                        row.declined && "line-through",
                      )}
                    >
                      {fmtUsd(amount < 0n ? -amount : amount, {
                        sign: amount > 0n,
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-faded">
                    {row.date ? `${fmtDate(row.date, "time")}. ` : ""}
                    {row.declined
                      ? `Declined${row.declineReason ? `: ${row.declineReason.replaceAll("_", " ")}` : ""}. No money left the virtual card.`
                      : amount > 0n
                        ? "Money back on the virtual card."
                        : row.spentProfit !== null
                          ? `Profit spent: ${fmtUsd(row.spentProfit)} USD.`
                          : "Paid."}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
        <DemoPurchase />
      </Sheet>
      <p className="mt-3 text-sm">
        <BtnLink href="/receipts" tone="quiet">
          See your receipts
        </BtnLink>
      </p>
    </section>
  );
}

function LiveCard({
  card,
  wallet,
  onChange,
}: {
  card: Card;
  wallet: string;
  onChange: () => void;
}) {
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const frozen = card.state === "frozen";

  async function toggle() {
    setWorking(true);
    setProblem(null);
    try {
      await api(`/api/card/${frozen ? "unfreeze" : "freeze"}`, {});
    } catch (cause) {
      setProblem(
        `${messageOf(cause)} The virtual card is still ${frozen ? "frozen" : "switched on"}.`,
      );
    } finally {
      setWorking(false);
      onChange();
    }
  }

  return (
    <>
      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,27rem)_1fr]">
        <div>
          <Tilt className="mb-6" max={12}>
            <div
              className={cx(
                "slab flex flex-col justify-between p-6 sm:p-7",
                frozen && "slab-frozen",
              )}
            >
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold">
                  <Logo className="h-7 w-7" />
                  Realized
                </span>
                <p className="num rounded-full bg-void/60 px-3 py-1 text-xs">
                  {frozen ? "Frozen" : "Switched on"}
                </p>
              </div>
              <span
                aria-hidden="true"
                className="h-9 w-12 rounded-md bg-[linear-gradient(135deg,#ffffff,#9aa3c4_45%,#eef1ff)] shadow-[inset_0_0_0_1px_#5b6384,inset_16px_0_0_-15px_#5b6384,inset_-16px_0_0_-15px_#5b6384]"
              />
              <div>
                <p className="num text-lg tracking-[0.14em] sm:text-xl">
                  <span className="sr-only">
                    Virtual card ending {card.last4 ?? "unknown"}
                  </span>
                  <span aria-hidden="true">
                    •••• •••• •••• {card.last4 ?? "••••"}
                  </span>
                </p>
                <p className="mt-2 text-sm">
                  {card.type === "standard"
                    ? "Standard virtual card"
                    : "Online virtual card"}
                </p>
              </div>
            </div>
          </Tilt>
          <Sheet lit>
            <Line label="Balance, USD" strong accent>
              {card.balance === null ? "–" : fmtUsd(card.balance)}
            </Line>
            {card.balance === null ? (
              <p className="text-xs text-faded">
                Vibed did not answer with the balance just now.
              </p>
            ) : null}
            <Rule />
            <div className="flex flex-wrap gap-2">
              <BtnLink href="/cash-out" tone="glow" className="grow">
                Load more
              </BtnLink>
              <Btn
                tone="quiet"
                onClick={toggle}
                disabled={working}
                aria-describedby="freeze-note"
              >
                {working
                  ? "Asking Vibed"
                  : frozen
                    ? "Unfreeze the virtual card"
                    : "Freeze the virtual card"}
              </Btn>
            </div>
            <p id="freeze-note" className="mt-2 text-xs text-faded">
              {frozen
                ? "Frozen: every purchase is declined. The balance stays where it is."
                : "Freezing declines every purchase until you unfreeze. The balance stays where it is."}
            </p>
            {problem ? (
              <div className="mt-2">
                <Note tone="error">{problem}</Note>
              </div>
            ) : null}
          </Sheet>
          {card.funding ? (
            <PurchasePlan key={card.id} funding={card.funding} />
          ) : !frozen && card.balance && BigInt(card.balance) > 0n ? (
            <p className="mt-4 text-sm text-faded">
              Purchase estimates are unavailable until the virtual card balance
              can be matched to its funding.
            </p>
          ) : null}
        </div>

        <Sheet>
          <div className="space-y-5">
            <Details frozen={frozen} />
            {card.type === "standard" ? (
              <>
                <Rule />
                <PhoneWallet />
              </>
            ) : null}
            <Rule />
            <Codes />
          </div>
        </Sheet>
      </div>
      <Transactions wallet={wallet} />
    </>
  );
}

function Loaded({ wallet }: { wallet: string }) {
  const { data, error, reload } = useLoad(`card:${wallet}`, () =>
    api<{ card: Card | null }>("/api/card"),
  );
  const state = data?.card?.state;
  // A card being ordered or switched on changes by itself, so ask again.
  useEffect(() => {
    if (state !== "ordering" && state !== "activating") return;
    const timer = setInterval(reload, 3000);
    return () => clearInterval(timer);
  }, [state, reload]);

  if (error && !data) return <Note tone="error">{error}</Note>;
  if (!data) return <p className="text-faded">Loading your virtual card.</p>;
  const { card } = data;

  if (!card || card.state === "failed") {
    return (
      <Sheet className="max-w-md">
        <p className="mb-2 font-semibold">
          {card
            ? "Your virtual card could not be issued."
            : "You have no virtual card yet."}
        </p>
        <p className="mb-4 text-sm">
          {card
            ? "Vibed refunds a load that did not reach a virtual card. Your next cash-out orders a new one."
            : "Your first cash-out orders one: sell a token, then load the virtual card with what the sale brought in."}
        </p>
        <BtnLink href="/cash-out" tone="glow">
          Cash out
        </BtnLink>
      </Sheet>
    );
  }
  if (card.state === "ordering" || card.state === "activating") {
    return (
      <>
        <Sheet className="mb-6 max-w-md">
          <ol>
            {(
              [
                ["Payment received", card.state === "activating"],
                ["Virtual card issued by Vibed", card.state === "activating"],
                ["Virtual card switched on", false],
              ] as const
            ).map(([label, done]) => (
              <li key={label} className="flex items-baseline gap-2 py-1">
                <span className="text-sm">{label}</span>
                <span className="leader" aria-hidden="true" />
                <span className="num text-sm">{done ? "Done" : "Waiting"}</span>
              </li>
            ))}
          </ol>
          <Rule />
          <output className="block text-sm">
            {card.state === "ordering"
              ? "Your virtual card is ordered when the payment for your cash-out arrives. Finish that cash-out below."
              : "Vibed is switching your virtual card on. This usually takes under a minute, and this page updates by itself."}
          </output>
        </Sheet>
        <OpenSweeps wallet={wallet} />
      </>
    );
  }
  return <LiveCard card={card} wallet={wallet} onChange={refreshAll} />;
}

export function CardView() {
  return (
    <NeedWallet what="see your virtual card">
      {(wallet) => <Loaded wallet={wallet} />}
    </NeedWallet>
  );
}
