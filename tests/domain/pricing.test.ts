import { describe, expect, it } from "vitest";
import { parseUsd } from "@/domain/money";
import { maxLoad, paymentCost } from "@/domain/pricing";
import type { CardPrices } from "@/ports/vibed-cards";

const prices: CardPrices = {
  cardIssue: parseUsd(4),
  topupFeePpm: 30_000n,
  topupFixedFee: parseUsd(1),
  topupMin: parseUsd(9),
  firstTopupMin: parseUsd(10),
};

describe("paymentCost", () => {
  it.each([
    ["a top-up of 100", 100, false, "104"],
    ["a first card with 100", 100, true, "108"],
    ["a fee that rounds up to the cent", 33.33, false, "35.33"],
    ["the smallest top-up", 9, false, "10.27"],
  ])("%s", (_n, amount, first, cost) => {
    expect(paymentCost(prices, parseUsd(amount), first)).toBe(parseUsd(cost));
  });
});

describe("maxLoad", () => {
  it.each([
    ["exactly enough for 100", "104", false, "100"],
    ["one cent short of 100", "103.99", false, "99.99"],
    ["a first card from 108", "108", true, "100"],
    ["an odd budget", "50", false, "47.57"],
  ])("%s", (_n, budget, first, load) => {
    const result = maxLoad(prices, parseUsd(budget), first);
    expect(result).toBe(parseUsd(load));
  });

  it("is the largest load whose cost fits the budget, for many budgets", () => {
    for (let cents = 1100; cents < 30_000; cents += 137) {
      const budget = parseUsd(cents / 100);
      for (const first of [true, false]) {
        const load = maxLoad(prices, budget, first);
        if (load === null) continue;
        expect(paymentCost(prices, load, first)).toBeLessThanOrEqual(budget);
        const more = (load + 10_000n) as typeof load;
        expect(paymentCost(prices, more, first)).toBeGreaterThan(budget);
      }
    }
  });

  it("is null when the budget can't cover the minimum load", () => {
    expect(maxLoad(prices, parseUsd("10.26"), false)).toBeNull();
    expect(maxLoad(prices, parseUsd("10.27"), false)).toBe(parseUsd(9));
    expect(maxLoad(prices, parseUsd("15.29"), true)).toBeNull();
    expect(maxLoad(prices, parseUsd("15.30"), true)).toBe(parseUsd(10));
    expect(maxLoad(prices, parseUsd(0), true)).toBeNull();
  });
});
