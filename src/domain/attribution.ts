import type { LoadId, SweepId } from "./ids";
import { mulDiv, type Usd, ZERO_USD } from "./money";

/**
 * Which load paid for which purchase, and how much of it was profit.
 * The rules are in docs/ARCHITECTURE.md, "The number". Change them there first.
 *
 * One Ledger is one card. Every function returns a new Ledger.
 */

export type Load = {
  readonly id: LoadId;
  /** Null for money that reached the card some other way. */
  readonly sweepId: SweepId | null;
  readonly amount: Usd;
  /** amount × profit_share. The share itself is profit / amount. */
  readonly profit: Usd;
  /** The part of the load no purchase has drawn. */
  readonly remaining: Usd;
  readonly at: number;
};

export type Draw = {
  readonly loadId: LoadId;
  readonly drawn: Usd;
  /** The profit in this draw: drawn × profit_share, rounded down. */
  readonly profit: Usd;
};

export type Purchase = {
  readonly id: string;
  readonly amount: Usd;
  readonly at: number;
  readonly refunded: Usd;
  /** In the order they were drawn, oldest load first. */
  readonly draws: readonly Draw[];
};

export type Ledger = {
  readonly loads: readonly Load[];
  readonly purchases: readonly Purchase[];
  /** Refund ids already applied, so each is applied once. */
  readonly refundIds: readonly string[];
};

export const EMPTY_LEDGER: Ledger = { loads: [], purchases: [], refundIds: [] };

export type LedgerEvent =
  | { kind: "load"; load: Load }
  | { kind: "purchase"; id: string; amount: Usd; at: number }
  | { kind: "refund"; id: string; amount: Usd; purchaseId?: string }
  | { kind: "decline"; id: string };

/** A load from a sweep. profit_share = realized_profit / sold_proceeds, from 0 to 1. */
export function loadFromSweep(input: {
  id: LoadId;
  sweepId: SweepId;
  amount: Usd;
  realizedProfit: Usd;
  soldProceeds: Usd;
  at: number;
}): Load {
  if (input.amount <= 0n) throw new RangeError("A load must be positive");
  let profit = ZERO_USD;
  if (input.soldProceeds > 0n && input.realizedProfit > 0n) {
    const capped =
      input.realizedProfit < input.soldProceeds
        ? input.realizedProfit
        : input.soldProceeds;
    profit = mulDiv(input.amount, capped, input.soldProceeds);
    // A load larger than the sale can't carry more profit than the sale made.
    if (profit > capped) profit = capped;
  }
  return {
    id: input.id,
    sweepId: input.sweepId,
    amount: input.amount,
    profit,
    remaining: input.amount,
    at: input.at,
  };
}

/** A load that did not come from a sweep. Its profit share is 0. */
export function outsideLoad(input: {
  id: LoadId;
  amount: Usd;
  at: number;
}): Load {
  if (input.amount <= 0n) throw new RangeError("A load must be positive");
  return {
    id: input.id,
    sweepId: null,
    amount: input.amount,
    profit: ZERO_USD,
    remaining: input.amount,
    at: input.at,
  };
}

function profitOf(load: Load, drawn: Usd): Usd {
  return mulDiv(drawn, load.profit, load.amount);
}

function oldestFirst(a: Load, b: Load): number {
  return a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

function drawnTotal(purchase: Purchase): Usd {
  return purchase.draws.reduce((sum, draw) => sum + draw.drawn, 0n) as Usd;
}

export function spentProfit(purchase: Purchase): Usd {
  return purchase.draws.reduce((sum, draw) => sum + draw.profit, 0n) as Usd;
}

export function totalSpentProfit(ledger: Ledger): Usd {
  return ledger.purchases.reduce(
    (sum, purchase) => sum + spentProfit(purchase),
    0n,
  ) as Usd;
}

export function apply(ledger: Ledger, event: LedgerEvent): Ledger {
  switch (event.kind) {
    case "load":
      return ledger.loads.some((load) => load.id === event.load.id)
        ? ledger
        : { ...ledger, loads: [...ledger.loads, event.load] };
    case "purchase":
      return applyPurchase(ledger, event);
    case "refund":
      return applyRefund(ledger, event);
    case "decline":
      return ledger;
  }
}

/** An approved purchase draws from the card's loads, oldest first. */
function applyPurchase(
  ledger: Ledger,
  event: { id: string; amount: Usd; at: number },
): Ledger {
  if (ledger.purchases.some((purchase) => purchase.id === event.id)) {
    return ledger;
  }
  let left = event.amount;
  const draws: Draw[] = [];
  const after = new Map<LoadId, Usd>();
  for (const load of [...ledger.loads].sort(oldestFirst)) {
    if (left <= 0n) break;
    if (load.remaining <= 0n) continue;
    const drawn = left < load.remaining ? left : load.remaining;
    draws.push({ loadId: load.id, drawn, profit: profitOf(load, drawn) });
    after.set(load.id, (load.remaining - drawn) as Usd);
    left = (left - drawn) as Usd;
  }
  // Anything left over was paid with money we never saw arrive. It adds 0.
  return {
    ...ledger,
    loads: ledger.loads.map((load) =>
      after.has(load.id)
        ? { ...load, remaining: after.get(load.id) as Usd }
        : load,
    ),
    purchases: [
      ...ledger.purchases,
      {
        id: event.id,
        amount: event.amount,
        at: event.at,
        refunded: ZERO_USD,
        draws,
      },
    ],
  };
}

/**
 * A refund puts the money back on the same loads, newest draw first, and
 * removes that spent profit. With no purchase named, it starts at the newest
 * purchase that still has money out.
 */
function applyRefund(
  ledger: Ledger,
  event: { id: string; amount: Usd; purchaseId?: string },
): Ledger {
  if (ledger.refundIds.includes(event.id)) return ledger;
  const targets = event.purchaseId
    ? ledger.purchases.filter((purchase) => purchase.id === event.purchaseId)
    : [...ledger.purchases].sort((a, b) => b.at - a.at);

  let left = event.amount;
  const back = new Map<LoadId, Usd>();
  const changed = new Map<string, Purchase>();
  const loads = new Map(ledger.loads.map((load) => [load.id, load]));

  for (const purchase of targets) {
    if (left <= 0n) break;
    const open = (purchase.amount - purchase.refunded) as Usd;
    if (open <= 0n) continue;
    const giving = left < open ? left : open;
    // Money from outside the loads was drawn last, so it goes back first.
    const outside = (open - drawnTotal(purchase)) as Usd;
    let toLoads = (giving > outside ? giving - outside : 0n) as Usd;
    const draws: Draw[] = [];
    for (const draw of [...purchase.draws].reverse()) {
      const load = loads.get(draw.loadId);
      const returned = toLoads < draw.drawn ? toLoads : draw.drawn;
      toLoads = (toLoads - returned) as Usd;
      if (returned > 0n) {
        back.set(
          draw.loadId,
          ((back.get(draw.loadId) ?? 0n) + returned) as Usd,
        );
      }
      const drawn = (draw.drawn - returned) as Usd;
      if (drawn > 0n && load) {
        draws.unshift({
          loadId: draw.loadId,
          drawn,
          profit: profitOf(load, drawn),
        });
      }
    }
    changed.set(purchase.id, {
      ...purchase,
      refunded: (purchase.refunded + giving) as Usd,
      draws,
    });
    left = (left - giving) as Usd;
  }

  return {
    loads: ledger.loads.map((load) =>
      back.has(load.id)
        ? {
            ...load,
            remaining: (load.remaining + (back.get(load.id) as Usd)) as Usd,
          }
        : load,
    ),
    purchases: ledger.purchases.map(
      (purchase) => changed.get(purchase.id) ?? purchase,
    ),
    refundIds: [...ledger.refundIds, event.id],
  };
}

/**
 * The sweep a purchase is "paid by": the one behind its largest draw, the
 * older draw on a tie. Null when that draw came from outside money.
 */
export function paidBy(
  purchase: Purchase,
  loads: readonly Load[],
): SweepId | null {
  let largest: Draw | null = null;
  for (const draw of purchase.draws) {
    if (!largest || draw.drawn > largest.drawn) largest = draw;
  }
  if (!largest) return null;
  const from = largest.loadId;
  return loads.find((load) => load.id === from)?.sweepId ?? null;
}
