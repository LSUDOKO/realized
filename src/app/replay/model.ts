import {
  apply,
  EMPTY_LEDGER,
  type Ledger,
  loadFromSweep,
  outsideLoad,
  totalSpentProfit,
} from "@/domain/attribution";
import { buy, EMPTY_POSITION, sell } from "@/domain/cost-basis";
import { loadId, sweepId } from "@/domain/ids";
import { parseTokenUnits, parseUsd } from "@/domain/money";

export const scenarios = {
  gain: "Winning trade",
  loss: "Losing trade",
  mixed: "Mixed funds",
};
export type Scenario = keyof typeof scenarios;

export function replay(mode: Scenario) {
  const cost = mode === "loss" ? 250 : 100;
  const tokens = parseTokenUnits("1");
  const position = buy(EMPTY_POSITION, { tokens, usdc: parseUsd(cost) });
  const proceeds = parseUsd(200);
  const { realizedProfit } = sell(position, { tokens, proceeds });
  const load = loadFromSweep({
    id: loadId("lod_trade"),
    sweepId: sweepId("swp_trade"),
    amount: parseUsd(80),
    soldProceeds: proceeds,
    realizedProfit,
    at: 2,
  });
  const start =
    mode === "mixed"
      ? apply(EMPTY_LEDGER, {
          kind: "load",
          load: outsideLoad({
            id: loadId("lod_other"),
            amount: parseUsd(20),
            at: 1,
          }),
        })
      : EMPTY_LEDGER;
  const funded = apply(start, { kind: "load", load });
  const purchase = {
    kind: "purchase",
    id: "train",
    amount: parseUsd(30),
    at: 3,
  } as const;
  const paid = apply(funded, purchase);
  const duplicate = apply(paid, purchase);
  const partial = apply(duplicate, {
    kind: "refund",
    id: "return1",
    purchaseId: purchase.id,
    amount: parseUsd(10),
  });
  const full = apply(partial, {
    kind: "refund",
    id: "return2",
    purchaseId: purchase.id,
    amount: parseUsd(20),
  });
  function frame(title: string, detail: string, ledger: Ledger) {
    const ticket = ledger.purchases[0];
    return {
      title,
      detail,
      score: totalSpentProfit(ledger),
      balance: ledger.loads.reduce((sum, row) => sum + row.remaining, 0n),
      spent: ticket ? ticket.amount - ticket.refunded : 0n,
      fromTrade:
        ticket?.draws.find((row) => row.loadId === load.id)?.drawn ?? 0n,
    };
  }
  return [
    frame(
      `Buy WIF for $${cost}`,
      "The confirmed purchase sets the cost basis. No points accrue while holding WIF.",
      start,
    ),
    frame(
      "Sell for $200",
      mode === "loss"
        ? "The $50 loss leaves no profit to credit."
        : "After fees, $100 of the sale is profit. Selling alone earns no points.",
      start,
    ),
    frame(
      "Load $80",
      mode === "mixed"
        ? "The virtual card already held $20 of outside funds. The oldest balance is spent first."
        : mode === "loss"
          ? "The entire load is principal."
          : "Half the sale was profit, so $40 of this load can count when spent.",
      funded,
    ),
    frame(
      "Spend $30",
      mode === "mixed"
        ? "A train ticket uses the earlier $20 first. Only $10 comes from this sale, half of it profit."
        : "The train ticket draws $30 from the load. Only the profit portion counts.",
      paid,
    ),
    frame(
      "Replay purchase",
      "The same purchase ID arrives twice. The ledger recognizes the duplicate and leaves the balance and score unchanged.",
      duplicate,
    ),
    frame(
      "Refund $10",
      "The most recent funding source is restored first. The score loses only the profit in the returned amount.",
      partial,
    ),
    frame(
      "Refund the rest",
      "The ticket is fully refunded. All funds return to their original loads. The purchase now contributes zero.",
      full,
    ),
  ];
}
