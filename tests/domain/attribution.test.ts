import { describe, expect, it } from "vitest";
import {
  apply,
  EMPTY_LEDGER,
  type Ledger,
  type LedgerEvent,
  loadFromSweep,
  outsideLoad,
  paidBy,
  spentProfit,
  totalSpentProfit,
} from "@/domain/attribution";
import type { LoadId, SweepId } from "@/domain/ids";
import { parseUsd, type Usd } from "@/domain/money";

const usd = (n: number | string) => parseUsd(n);
const lid = (n: number) => `lod_${n}` as LoadId;
const sid = (n: number) => `swp_${n}` as SweepId;

/** A load of `amount` from a sweep that sold for `proceeds` with `profit`. */
function sweepLoad(
  n: number,
  amount: number,
  profit: number,
  proceeds: number,
) {
  return loadFromSweep({
    id: lid(n),
    sweepId: sid(n),
    amount: usd(amount),
    realizedProfit: usd(profit),
    soldProceeds: usd(proceeds),
    at: n,
  });
}

const purchase = (
  id: string,
  amount: number | string,
  at = 100,
): LedgerEvent => ({
  kind: "purchase",
  id,
  amount: usd(amount),
  at,
});
const refund = (
  id: string,
  amount: number | string,
  purchaseId?: string,
): LedgerEvent => ({ kind: "refund", id, amount: usd(amount), purchaseId });

function run(events: LedgerEvent[], from: Ledger = EMPTY_LEDGER): Ledger {
  return events.reduce(apply, from);
}

const remaining = (ledger: Ledger) =>
  ledger.loads.map((load) => Number(load.remaining) / 1e6);

describe("loads", () => {
  it.each([
    ["all of the proceeds were profit", 100, 100, 100, "100"],
    ["half of the proceeds were profit", 100, 50, 100, "50"],
    ["the card got less than was sold", 80, 50, 100, "40"],
    ["the sweep made no profit", 100, 0, 100, "0"],
    ["a third rounds down", 100, 100, 300, "33.333333"],
    ["a load far larger than a small sale", 100, 1, 3, "1"],
    ["more reached the card than was sold", 150, 50, 100, "50"],
    ["nothing was sold", 100, 0, 0, "0"],
  ])("when %s", (_n, amount, profit, proceeds, expected) => {
    const load = sweepLoad(1, amount, profit, proceeds);
    expect(load.profit).toBe(usd(expected));
    expect(load.remaining).toBe(usd(amount));
  });

  it("gives a load that did not come from a sweep a profit of 0", () => {
    const load = outsideLoad({ id: lid(1), amount: usd(50), at: 1 });
    expect(load).toMatchObject({
      profit: 0n,
      sweepId: null,
      remaining: usd(50),
    });
  });

  it("adds a load once", () => {
    const event: LedgerEvent = {
      kind: "load",
      load: sweepLoad(1, 100, 50, 100),
    };
    expect(run([event, event]).loads).toHaveLength(1);
  });
});

describe("purchases", () => {
  const twoLoads: LedgerEvent[] = [
    { kind: "load", load: sweepLoad(1, 100, 100, 100) },
    { kind: "load", load: sweepLoad(2, 100, 25, 100) },
  ];

  it.each([
    ["inside the oldest load", 60, [40, 100], "60"],
    ["exactly the oldest load", 100, [0, 100], "100"],
    ["across both loads", 140, [0, 60], "110"],
    ["everything on the card", 200, [0, 0], "125"],
    ["more than every load: the rest is unknown money", 260, [0, 0], "125"],
  ])("a purchase %s draws oldest first", (_n, amount, left, profit) => {
    const ledger = run([...twoLoads, purchase("tx_1", amount)]);
    expect(remaining(ledger)).toEqual(left);
    expect(totalSpentProfit(ledger)).toBe(usd(profit));
  });

  it("orders loads by time, not by the order they were recorded", () => {
    const ledger = run([twoLoads[1], twoLoads[0], purchase("tx_1", 60)]);
    expect(ledger.loads.find((l) => l.id === lid(1))?.remaining).toBe(usd(40));
    expect(ledger.loads.find((l) => l.id === lid(2))?.remaining).toBe(usd(100));
  });

  it("splits one load's profit over several purchases without adding any", () => {
    const ledger = run([
      { kind: "load", load: sweepLoad(1, 100, 100, 300) },
      purchase("tx_1", 33.333333),
      purchase("tx_2", 33.333333),
      purchase("tx_3", 33.333334),
    ]);
    expect(remaining(ledger)).toEqual([0]);
    expect(ledger.purchases.map((p) => spentProfit(p))).toEqual([
      11_111_110n,
      11_111_110n,
      11_111_111n,
    ]);
    expect(totalSpentProfit(ledger)).toBeLessThanOrEqual(usd("33.333333"));
  });

  it("spends no profit from a load that had none", () => {
    const ledger = run([
      {
        kind: "load",
        load: outsideLoad({ id: lid(1), amount: usd(50), at: 1 }),
      },
      purchase("tx_1", 50),
    ]);
    expect(totalSpentProfit(ledger)).toBe(0n);
  });

  it("applies the same purchase once", () => {
    const once = run([...twoLoads, purchase("tx_1", 60)]);
    expect(apply(once, purchase("tx_1", 60))).toEqual(once);
  });

  it("changes nothing on a decline", () => {
    const before = run(twoLoads);
    expect(apply(before, { kind: "decline", id: "tx_9" })).toEqual(before);
  });
});

describe("refunds", () => {
  const start: LedgerEvent[] = [
    { kind: "load", load: sweepLoad(1, 100, 100, 100) },
    { kind: "load", load: sweepLoad(2, 100, 25, 100) },
    purchase("tx_1", 140),
  ];

  it("puts a full refund back on the same loads and removes its profit", () => {
    const ledger = run([...start, refund("rf_1", 140, "tx_1")]);
    expect(remaining(ledger)).toEqual([100, 100]);
    expect(totalSpentProfit(ledger)).toBe(0n);
    expect(ledger.purchases[0].refunded).toBe(usd(140));
  });

  it("puts a partial refund on the newest draw first", () => {
    // tx_1 drew 100 from load 1, then 40 from load 2.
    const ledger = run([...start, refund("rf_1", 50, "tx_1")]);
    expect(remaining(ledger)).toEqual([10, 100]);
    // 90 still drawn from load 1 at 100% profit. Nothing from load 2.
    expect(totalSpentProfit(ledger)).toBe(usd(90));
  });

  it("refunds unknown money before any load", () => {
    const ledger = run([
      { kind: "load", load: sweepLoad(1, 100, 100, 100) },
      purchase("tx_1", 130),
      refund("rf_1", 30, "tx_1"),
    ]);
    expect(remaining(ledger)).toEqual([0]);
    expect(totalSpentProfit(ledger)).toBe(usd(100));
  });

  it("finds the newest purchase when the refund names none", () => {
    const ledger = run([
      { kind: "load", load: sweepLoad(1, 100, 100, 100) },
      purchase("tx_1", 30, 100),
      purchase("tx_2", 30, 200),
      refund("rf_1", 30),
    ]);
    expect(ledger.purchases.find((p) => p.id === "tx_2")?.refunded).toBe(
      usd(30),
    );
    expect(ledger.purchases.find((p) => p.id === "tx_1")?.refunded).toBe(0n);
    expect(totalSpentProfit(ledger)).toBe(usd(30));
  });

  it("spills a large unnamed refund into older purchases", () => {
    const ledger = run([
      { kind: "load", load: sweepLoad(1, 100, 100, 100) },
      purchase("tx_1", 30, 100),
      purchase("tx_2", 30, 200),
      refund("rf_1", 45),
    ]);
    expect(remaining(ledger)).toEqual([85]);
    expect(totalSpentProfit(ledger)).toBe(usd(15));
  });

  it("never refunds more than was spent", () => {
    const ledger = run([...start, refund("rf_1", 500, "tx_1")]);
    expect(remaining(ledger)).toEqual([100, 100]);
    expect(ledger.purchases[0].refunded).toBe(usd(140));
  });

  it("lets refunded money be spent again, with its profit", () => {
    const ledger = run([
      ...start,
      refund("rf_1", 140, "tx_1"),
      purchase("tx_2", 100, 300),
    ]);
    expect(totalSpentProfit(ledger)).toBe(usd(100));
  });

  it("applies the same refund once", () => {
    const once = run([...start, refund("rf_1", 50, "tx_1")]);
    expect(apply(once, refund("rf_1", 50, "tx_1"))).toEqual(once);
  });

  it("ignores a refund of a purchase it has never seen", () => {
    const before = run(start);
    const after = apply(before, refund("rf_1", 10, "tx_unknown"));
    expect(remaining(after)).toEqual(remaining(before));
    expect(totalSpentProfit(after)).toBe(totalSpentProfit(before));
  });
});

describe("paidBy", () => {
  it("names the sweep behind the largest draw", () => {
    const ledger = run([
      { kind: "load", load: sweepLoad(1, 30, 30, 30) },
      { kind: "load", load: sweepLoad(2, 100, 10, 100) },
      purchase("tx_1", 90),
    ]);
    expect(paidBy(ledger.purchases[0], ledger.loads)).toBe(sid(2));
  });

  it("takes the older draw on a tie", () => {
    const ledger = run([
      { kind: "load", load: sweepLoad(1, 50, 50, 50) },
      { kind: "load", load: sweepLoad(2, 50, 50, 50) },
      purchase("tx_1", 100),
    ]);
    expect(paidBy(ledger.purchases[0], ledger.loads)).toBe(sid(1));
  });

  it("names nothing when the largest draw came from outside money", () => {
    const ledger = run([
      {
        kind: "load",
        load: outsideLoad({ id: lid(1), amount: usd(80), at: 1 }),
      },
      { kind: "load", load: sweepLoad(2, 20, 20, 20) },
      purchase("tx_1", 100),
    ]);
    expect(paidBy(ledger.purchases[0], ledger.loads)).toBeNull();
  });

  it("names nothing for a purchase with no draw left", () => {
    const ledger = run([
      { kind: "load", load: sweepLoad(1, 50, 50, 50) },
      purchase("tx_1", 50),
      refund("rf_1", 50, "tx_1"),
    ]);
    expect(paidBy(ledger.purchases[0], ledger.loads)).toBeNull();
    expect(paidBy(run([purchase("tx_2", 5)]).purchases[0], [])).toBeNull();
  });
});

describe("property: spent profit stays between zero and realized profit", () => {
  function prng(seed: number) {
    let state = seed >>> 0;
    return () => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
    };
  }

  // Plain comparisons: a message is built only when a check fails. Going
  // through expect() for every one made this test take seconds.
  function check(ledger: Ledger, realized: Usd, seed: number, step: number) {
    const must = (ok: boolean, what: string) => {
      if (!ok) throw new Error(`${what} (seed ${seed}, step ${step})`);
    };
    const drawnFrom = new Map<string, bigint>();
    const profitFrom = new Map<string, bigint>();
    for (const p of ledger.purchases) {
      let drawn = 0n;
      for (const draw of p.draws) {
        must(draw.drawn > 0n, "a draw is positive");
        must(draw.profit >= 0n, "a draw's profit is not negative");
        must(draw.profit <= draw.drawn, "a draw has no more profit than money");
        drawn += draw.drawn;
        drawnFrom.set(
          draw.loadId,
          (drawnFrom.get(draw.loadId) ?? 0n) + draw.drawn,
        );
        profitFrom.set(
          draw.loadId,
          (profitFrom.get(draw.loadId) ?? 0n) + draw.profit,
        );
      }
      must(
        p.refunded >= 0n && p.refunded <= p.amount,
        "a refund fits its purchase",
      );
      must(drawn <= p.amount - p.refunded, "draws fit what is still spent");
    }
    for (const load of ledger.loads) {
      must(load.remaining >= 0n, "a load's remainder is not negative");
      // Every micro-dollar of a load is either still on it or drawn.
      must(
        load.remaining + (drawnFrom.get(load.id) ?? 0n) === load.amount,
        "a load's draws plus its remainder equal its amount",
      );
      must(
        (profitFrom.get(load.id) ?? 0n) <= load.profit,
        "a load gives no more profit than it has",
      );
    }
    const spent = totalSpentProfit(ledger);
    must(spent >= 0n, "spent profit is not negative");
    must(spent <= realized, "spent profit is at most realized profit");
  }

  it("holds over 300 random histories, and replays change nothing", () => {
    for (let seed = 1; seed <= 300; seed++) {
      const random = prng(seed);
      const micro = (max: number) =>
        BigInt(1 + Math.floor(random() * max)) as Usd;
      let ledger = EMPTY_LEDGER;
      let realized = 0n as Usd;
      const done: LedgerEvent[] = [];
      for (let step = 0; step < 60; step++) {
        const roll = random();
        let event: LedgerEvent;
        if (roll < 0.25 || ledger.loads.length === 0) {
          const proceeds = micro(500_000_000);
          const profit = (random() < 0.3 ? 0n : micro(Number(proceeds))) as Usd;
          const amount = micro(Math.floor(Number(proceeds) * 1.2));
          realized = (realized + profit) as Usd;
          const base = { id: lid(step), amount, at: step };
          event = {
            kind: "load",
            load:
              random() < 0.15
                ? outsideLoad(base)
                : loadFromSweep({
                    ...base,
                    sweepId: sid(step),
                    realizedProfit: profit,
                    soldProceeds: proceeds,
                  }),
          };
          if (event.load.sweepId === null)
            realized = (realized - profit) as Usd;
        } else if (roll < 0.7) {
          event = {
            kind: "purchase",
            id: `tx_${step}`,
            amount: micro(300_000_000),
            at: step,
          };
        } else if (roll < 0.95) {
          const named = ledger.purchases.length > 0 && random() < 0.6;
          event = {
            kind: "refund",
            id: `rf_${step}`,
            amount: micro(300_000_000),
            purchaseId: named
              ? ledger.purchases[Math.floor(random() * ledger.purchases.length)]
                  .id
              : undefined,
          };
        } else {
          event = { kind: "decline", id: `dc_${step}` };
        }
        ledger = apply(ledger, event);
        done.push(event);
        check(ledger, realized, seed, step);
        if (random() < 0.2) {
          const again = done[Math.floor(random() * done.length)];
          expect(apply(ledger, again), `seed ${seed}, step ${step}`).toEqual(
            ledger,
          );
        }
      }
    }
  });
});
