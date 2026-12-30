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
  readonly merchant?: string | null;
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
  | {
      kind: "purchase";
      id: string;
      amount: Usd;
      at: number;
      merchant?: string | null;
    }
  | {
      kind: "refund";
      id: string;
      amount: Usd;
      purchaseId?: string | null;
      merchant?: string | null;
      /** Read by replay() only. */
      at?: number;
    }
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

/**
 * A load's time is when we recorded it. The money can be on the card before
 * that: the minute check finds a lost payment, and the payer check may wait
 * 10 minutes. So a purchase may draw from a load recorded this much after it.
 */
export const LOAD_LAG = 15 * 60_000;

const TURN = { load: 0, purchase: 1, refund: 2, decline: 3 };

function placeOf(
  event: LedgerEvent,
  bought: ReadonlyMap<string, number>,
): [number, number, string] {
  if (event.kind === "load") {
    return [event.load.at - LOAD_LAG, TURN.load, event.load.id];
  }
  let at = event.kind === "decline" ? 0 : (event.at ?? Infinity);
  // A refund never comes before the purchase it names, whatever its date says.
  if (event.kind === "refund") {
    at = Math.max(at, bought.get(event.purchaseId ?? "") ?? at);
  }
  return [at, TURN[event.kind], event.id];
}

/**
 * The ledger after all of these events, applied in the order they happened.
 * A webhook can be late, lost or overtaken by the minute check, so the order
 * of delivery must not change who spent what.
 */
export function replay(events: readonly LedgerEvent[]): Ledger {
  const bought = new Map(
    events.flatMap((event) =>
      event.kind === "purchase" ? [[event.id, event.at] as const] : [],
    ),
  );
  return events
    .map((event) => ({ event, place: placeOf(event, bought) }))
    .sort((a, b) => {
      const differs = a.place.findIndex((part, i) => part !== b.place[i]);
      if (differs < 0) return 0;
      return a.place[differs] < b.place[differs] ? -1 : 1;
    })
    .reduce((ledger, { event }) => apply(ledger, event), EMPTY_LEDGER);
}

/** An approved purchase draws from the card's loads, oldest first. */
function applyPurchase(
  ledger: Ledger,
  event: LedgerEvent & { kind: "purchase" },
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
        merchant: event.merchant,
        refunded: ZERO_USD,
        draws,
      },
    ],
  };
}

function outstanding(purchase: Purchase): Usd {
  return (purchase.amount - purchase.refunded) as Usd;
}

/** One purchase with up to `amount` given back, newest draw first. */
function reverse(
  purchase: Purchase,
  amount: Usd,
  loads: readonly Load[],
): { purchase: Purchase; given: Usd; back: Map<LoadId, Usd> } {
  const open = outstanding(purchase);
  const given = amount < open ? amount : open;
  // Money from outside the loads was drawn last, so it goes back first.
  const outside = (open - drawnTotal(purchase)) as Usd;
  let toLoads = (given > outside ? given - outside : 0n) as Usd;
  const back = new Map<LoadId, Usd>();
  const draws: Draw[] = [];
  for (const draw of [...purchase.draws].reverse()) {
    const load = loads.find((one) => one.id === draw.loadId);
    const returned = toLoads < draw.drawn ? toLoads : draw.drawn;
    toLoads = (toLoads - returned) as Usd;
    if (returned > 0n) back.set(draw.loadId, returned);
    const drawn = (draw.drawn - returned) as Usd;
    if (drawn > 0n && load) {
      draws.unshift({
        loadId: draw.loadId,
        drawn,
        profit: profitOf(load, drawn),
      });
    }
  }
  return {
    purchase: {
      ...purchase,
      refunded: (purchase.refunded + given) as Usd,
      draws,
    },
    given,
    back,
  };
}

const merchantKey = (name?: string | null) =>
  name?.trim().toLowerCase() || null;

/** A missing name matches nothing. */
export function sameMerchant(a?: string | null, b?: string | null): boolean {
  return merchantKey(a) !== null && merchantKey(a) === merchantKey(b);
}

/**
 * The purchase a refund belongs to when it names none we know: the one
 * purchase of the same merchant with exactly that amount outstanding, else one
 * of the same merchant with room for it, else any with room for it, else any at
 * all. Where several fit, the one that gives back the most credit, then the
 * newest. So a wrong guess between them never leaves too much score.
 */
function refundTarget(
  { purchases, loads }: Ledger,
  amount: Usd,
  merchant?: string | null,
): Purchase | undefined {
  const open = purchases.filter((purchase) => outstanding(purchase) > 0n);
  const fits = open.filter((purchase) => outstanding(purchase) >= amount);
  const same = fits.filter((purchase) =>
    sameMerchant(purchase.merchant, merchant),
  );
  const exact = same.filter((purchase) => outstanding(purchase) === amount);
  const pool =
    exact.length === 1
      ? exact
      : ([same, fits, open].find((some) => some.length > 0) ?? []);
  const credit = (purchase: Purchase) =>
    spentProfit(purchase) -
    spentProfit(reverse(purchase, amount, loads).purchase);
  return pool
    .map((purchase) => ({ purchase, credit: credit(purchase) }))
    .sort((a, b) => {
      if (a.credit !== b.credit) return a.credit > b.credit ? -1 : 1;
      if (a.purchase.at !== b.purchase.at) return b.purchase.at - a.purchase.at;
      return a.purchase.id > b.purchase.id ? -1 : 1;
    })[0]?.purchase;
}

/**
 * A refund puts the money back on the same loads and removes that spent
 * profit. One that names a purchase we know reverses that purchase only. Any
 * other goes to refundTarget(), and on to the next one if money is left.
 */
function applyRefund(
  ledger: Ledger,
  event: LedgerEvent & { kind: "refund" },
): Ledger {
  if (ledger.refundIds.includes(event.id)) return ledger;
  const named = ledger.purchases.find(
    (purchase) => purchase.id === event.purchaseId,
  );
  let after: Ledger = {
    ...ledger,
    refundIds: [...ledger.refundIds, event.id],
  };
  let left = event.amount;
  while (left > 0n) {
    const target = named ?? refundTarget(after, left, event.merchant);
    if (!target) break;
    const { purchase, given, back } = reverse(target, left, after.loads);
    after = {
      ...after,
      loads: after.loads.map((load) => {
        const returned = back.get(load.id);
        return returned
          ? { ...load, remaining: (load.remaining + returned) as Usd }
          : load;
      }),
      purchases: after.purchases.map((one) =>
        one.id === purchase.id ? purchase : one,
      ),
    };
    left = (left - given) as Usd;
    if (named) break;
  }
  return after;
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
