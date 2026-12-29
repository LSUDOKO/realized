"use client";

import { useState } from "react";
import {
  apply,
  EMPTY_LEDGER,
  loadFromSweep,
  totalSpentProfit,
} from "@/domain/attribution";
import { buy, EMPTY_POSITION, sell } from "@/domain/cost-basis";
import { fmtUsd } from "@/domain/format";
import { loadId, sweepId } from "@/domain/ids";
import { parseTokenUnits, parseUsd } from "@/domain/money";

const proceeds = parseUsd(200);
const loaded = 80;

export function previewProfit(cost: number, spend: number, refunded: boolean) {
  const tokens = parseTokenUnits("1");
  const position = buy(EMPTY_POSITION, { tokens, usdc: parseUsd(cost) });
  const { realizedProfit } = sell(position, { tokens, proceeds });
  const load = loadFromSweep({
    id: loadId("lod_preview"),
    sweepId: sweepId("swp_preview"),
    amount: parseUsd(loaded),
    soldProceeds: proceeds,
    realizedProfit,
    at: 1,
  });
  const amount = parseUsd(spend);
  const purchase = apply(apply(EMPTY_LEDGER, { kind: "load", load }), {
    kind: "purchase",
    id: "coffee",
    amount,
    at: 2,
  });
  const ledger = refunded
    ? apply(purchase, {
        kind: "refund",
        id: "return",
        amount,
        purchaseId: "coffee",
      })
    : purchase;
  return {
    share: Number((load.profit * 100n) / load.amount),
    score: totalSpentProfit(ledger),
  };
}

export function ProfitPreview() {
  const [cost, setCost] = useState(100);
  const [spend, setSpend] = useState(30);
  const [refunded, setRefunded] = useState(false);
  const { share, score } = previewProfit(cost, spend, refunded);

  return (
    <section
      id="calculator"
      aria-labelledby="preview-title"
      className="sheet sheet-lit grid scroll-mt-28 items-center gap-8 p-6 sm:p-10 lg:grid-cols-[1.25fr_1fr] lg:gap-16"
    >
      <div>
        <p className="num text-xs uppercase tracking-widest text-accent">
          Interactive example
        </p>
        <h2 id="preview-title" className="display mt-3 text-4xl sm:text-5xl">
          How much counts?
        </h2>
        <p className="mt-4 max-w-[48ch] text-faded">
          Suppose you sell a token for ${fmtUsd(proceeds)} after fees and load $
          {loaded} onto your empty virtual card. Change what you paid and what
          you spend.
        </p>
        <div className="mt-7 space-y-2">
          {(
            [
              ["Original cost", cost, 250, 10, setCost],
              ["Purchase amount", spend, loaded, 5, setSpend],
            ] as const
          ).map(([label, value, max, step, change]) => (
            <label key={label} className="block">
              <span className="flex justify-between">
                {label}
                <span aria-hidden="true" className="num text-accent">
                  ${value}
                </span>
              </span>
              <input
                type="range"
                min={step}
                max={max}
                step={step}
                value={value}
                aria-valuetext={`$${value}`}
                onChange={(event) => change(event.currentTarget.valueAsNumber)}
                className="block h-11 w-full cursor-pointer accent-accent"
              />
            </label>
          ))}
        </div>
        <label className="flex min-h-11 w-fit cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={refunded}
            onChange={(event) => setRefunded(event.currentTarget.checked)}
          />
          Refund this purchase
        </label>
      </div>
      <div className="rounded-3xl border border-line bg-void/60 p-6 sm:p-9">
        <p className="text-faded">Profit share of the load</p>
        <div
          aria-hidden="true"
          className="my-4 h-2 overflow-hidden rounded-full bg-raised"
        >
          <div
            className="h-full rounded-full bg-linear-to-r from-accent to-[#f5d69c] motion-safe:transition-[width]"
            style={{ width: `${share}%` }}
          />
        </div>
        <p className="num text-xl">{share}%</p>
        <div className="mt-6 border-t border-line pt-6">
          <p className="text-faded">Leaderboard credit</p>
          <output className="num mt-2 block text-4xl text-accent sm:text-5xl">
            ${fmtUsd(score)}
          </output>
          <p className="mt-4 min-h-12 text-faded">
            {refunded
              ? "The refund reverses the credit for this purchase."
              : share === 0
                ? "The sale made no profit, so the purchase adds nothing."
                : `${share}% of the $${spend} purchase came from profit. Only that part counts.`}
          </p>
        </div>
      </div>
    </section>
  );
}
