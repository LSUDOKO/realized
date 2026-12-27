"use client";

import { useState } from "react";
import { fmtUsd } from "@/domain/format";
import { api, messageOf } from "@/ui/api";
import { BtnLink, Line, Note, Sheet } from "@/ui/kit";
import { NeedWallet } from "@/ui/need-wallet";
import { ReceiptSlip } from "@/ui/receipt";
import { refreshAll } from "@/ui/refresh";
import type { Me, Receipt } from "@/ui/types";
import { useLoad } from "@/ui/use-load";

function Switch({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-h-11 cursor-pointer items-center gap-3 text-sm"
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="h-5 w-5 accent-[var(--ink)]"
      />
      {label}
    </label>
  );
}

function ReceiptCard({ receipt }: { receipt: Receipt }) {
  const [working, setWorking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const path = `/r/${receipt.slug}`;

  async function save(shared: boolean, showMerchant: boolean) {
    setWorking(true);
    setProblem(null);
    try {
      await api(`/api/receipts/${receipt.id}/share`, { shared, showMerchant });
    } catch (cause) {
      setProblem(`${messageOf(cause)} Nothing changed.`);
    } finally {
      setWorking(false);
      refreshAll();
    }
  }

  return (
    <li>
      <ReceiptSlip receipt={receipt} link={receipt.shared} />
      <div className="mt-2 px-1">
        <Switch
          id={`share-${receipt.id}`}
          label="Shared: anyone with the link can see it"
          checked={receipt.shared}
          disabled={working}
          onChange={(next) => save(next, receipt.showMerchant)}
        />
        {receipt.shared ? (
          <>
            <Switch
              id={`shop-${receipt.id}`}
              label="Show the shop's name on the shared receipt"
              checked={receipt.showMerchant}
              disabled={working}
              onChange={(next) => save(true, next)}
            />
            <div className="flex flex-wrap items-center gap-x-3">
              <a
                href={path}
                className="num flex min-h-11 items-center text-sm underline underline-offset-4"
              >
                {path}
              </a>
              <button
                type="button"
                className="min-h-11 text-sm underline underline-offset-4"
                onClick={() =>
                  navigator.clipboard
                    .writeText(new URL(path, window.location.origin).toString())
                    .then(
                      () => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                      },
                      () => {},
                    )
                }
              >
                {copied ? "Copied" : "Copy the link"}
              </button>
            </div>
          </>
        ) : (
          <p className="text-xs text-faded">
            Private. The shop&rsquo;s name is only ever shown to you unless you
            choose otherwise.
          </p>
        )}
        {problem ? <Note tone="error">{problem}</Note> : null}
      </div>
    </li>
  );
}

function Loaded({ wallet }: { wallet: string }) {
  const receipts = useLoad(`receipts:${wallet}`, () =>
    api<{ receipts: Receipt[] }>("/api/receipts"),
  );
  const me = useLoad(`me:${wallet}`, () => api<{ profile: Me }>("/api/me"));
  if (receipts.error) return <Note tone="error">{receipts.error}</Note>;
  if (!receipts.data)
    return <p className="text-faded">Loading your receipts.</p>;
  const rows = receipts.data.receipts;
  if (rows.length === 0) {
    return (
      <Sheet className="max-w-md">
        <p className="mb-4">
          No receipts yet. One prints here each time you pay with your virtual
          card.
        </p>
        <BtnLink href="/card">Go to your virtual card</BtnLink>
      </Sheet>
    );
  }
  return (
    <>
      {me.data ? (
        <Sheet className="mb-8 max-w-md">
          <Line label="Profit spent this week, USD" strong accent>
            {fmtUsd(me.data.profile.spentProfitWeek)}
          </Line>
          <Line label="Profit spent, all time, USD">
            {fmtUsd(me.data.profile.spentProfit)}
          </Line>
          <Line label="Profit on the virtual card, not spent yet, USD">
            {fmtUsd(me.data.profile.profitOnCard)}
          </Line>
        </Sheet>
      ) : null}
      <ul className="grid items-start gap-x-6 gap-y-8 md:grid-cols-2 lg:grid-cols-3">
        {rows.map((receipt) => (
          <ReceiptCard key={receipt.id} receipt={receipt} />
        ))}
      </ul>
    </>
  );
}

export function ReceiptsView() {
  return (
    <NeedWallet what="see your receipts">
      {(wallet) => <Loaded wallet={wallet} />}
    </NeedWallet>
  );
}
