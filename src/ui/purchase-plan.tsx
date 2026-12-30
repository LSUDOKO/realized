"use client";

import { useState } from "react";
import { apply, EMPTY_LEDGER, totalSpentProfit } from "@/domain/attribution";
import { fmtUsd } from "@/domain/format";
import { loadId } from "@/domain/ids";
import { formatDecimal, parseUsd, parseUsdUnits } from "@/domain/money";
import { Rule } from "./kit";
import type { Card } from "./types";

function exact(value: bigint) {
  return value % 10000n === 0n ? fmtUsd(value) : formatDecimal(value, 6);
}

type Funding = NonNullable<Card["funding"]>;

export function PurchasePlan({
  funding,
  sample = false,
}: {
  funding: Funding;
  sample?: boolean;
}) {
  const [input, setInput] = useState(sample ? "30" : "");
  const [refund, setRefund] = useState("");
  const loads = funding.map((row, i) => ({
    id: loadId(`lod_${i}`),
    sweepId: null,
    at: i,
    amount: parseUsdUnits(row.amount),
    remaining: parseUsdUnits(row.remaining),
    profit: parseUsdUnits(row.profit),
  }));
  const balance = loads.reduce((s, l) => s + l.remaining, 0n);
  const cents = /^\d{1,12}(?:\.\d{1,2})?$/;
  const amount = cents.test(input) ? parseUsd(input) : null;
  const returned = cents.test(refund || "0") ? parseUsd(refund || "0") : null;
  function preview() {
    if (!amount || amount <= 0n)
      return input
        ? "Enter a positive USD amount with up to two decimal places."
        : "Enter a purchase to see the estimate.";
    if (amount > balance) return "That exceeds the available balance.";
    if (returned === null || returned > amount)
      return "Enter a refund between zero and the purchase amount, to the cent.";
    const purchase = apply(
      { ...EMPTY_LEDGER, loads },
      { kind: "purchase", id: "estimate", amount, at: loads.length },
    );
    const after = returned
      ? apply(purchase, {
          kind: "refund",
          id: "estimateRefund",
          amount: returned,
          purchaseId: "estimate",
        })
      : purchase;
    const credit = totalSpentProfit(after);
    const net = amount - returned;
    return (
      <>
        <dl>
          {(
            [
              ["Balance after", balance - net],
              ["Other funds spent", net - credit],
              ["Estimated profit spent", credit],
            ] as const
          ).map(([label, value]) => (
            <div
              key={label}
              className="flex flex-wrap justify-between gap-x-3 py-1 last:font-semibold last:text-accent"
            >
              <dt>{label}</dt>
              <dd className="num ml-auto">${exact(value)}</dd>
            </div>
          ))}
        </dl>
        <div
          aria-hidden="true"
          className="my-3 h-2 rounded-full bg-raised overflow-hidden"
        >
          <div
            className="h-full bg-accent motion-safe:transition-[width]"
            style={{
              width: `${net ? Number((credit * 10000n) / net) / 100 : 0}%`,
            }}
          />
        </div>
        <p className="text-sm text-faded">
          {returned > 0n
            ? `Refund removes $${exact(totalSpentProfit(purchase) - credit)} of credit. `
            : ""}
          {after.purchases[0].draws
            .filter((d) => d.drawn > 0n)
            .map(
              (d) =>
                `Load ${loads.findIndex((l) => l.id === d.loadId) + 1} pays $${exact(d.drawn)}, including $${exact(d.profit)} profit.`,
            )
            .join(" ")}
        </p>
      </>
    );
  }
  return (
    <section
      aria-label="Purchase planner"
      className="sheet sheet-lit mt-6 p-5 sm:p-7"
    >
      <p className="num text-accent uppercase text-xs tracking-widest">
        {sample ? "Sample balance" : "Private estimate"}
      </p>
      <h2 className="display mt-2 text-3xl">Before you spend</h2>
      <p className="mt-3 text-sm text-faded">
        {sample
          ? "Try a separate $100 example. The first $20 came from outside the app. Half of the next $80 is profit. "
          : "Based on your latest virtual card balance. "}
        Oldest funds pay first. An immediate refund restores the last funds used
        first. This preview moves no money and changes no score.
      </p>
      <div className="my-4 grid gap-3 sm:grid-cols-2">
        {(
          [
            ["Purchase, USD", input, setInput],
            ["Refund, USD", refund, setRefund],
          ] as const
        ).map(([label, value, set]) => (
          <label key={label} className="text-sm">
            {label}
            <input
              className="num mt-1 block w-full min-w-0 rounded-xl border border-line bg-void p-3 text-base"
              value={value}
              placeholder="0.00"
              inputMode="decimal"
              autoComplete="off"
              maxLength={15}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        ))}
      </div>
      <Rule />
      <div aria-live="polite" aria-atomic="true" className="text-sm">
        {preview()}
      </div>
    </section>
  );
}
