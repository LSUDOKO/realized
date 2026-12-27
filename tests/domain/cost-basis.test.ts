import { describe, expect, it } from "vitest";
import {
  averageCost,
  buy,
  clampToBalance,
  EMPTY_POSITION,
  type Position,
  sell,
} from "@/domain/cost-basis";
import {
  parsePrice,
  parseUsd,
  type TokenAmount,
  type Usd,
} from "@/domain/money";

const t = (n: number | bigint) => BigInt(n) as TokenAmount;
const pos = (qty: number | bigint, cost: number | string): Position => ({
  knownQty: t(qty),
  knownCost: parseUsd(cost),
});

describe("buy", () => {
  it.each([
    ["a first buy", EMPTY_POSITION, 100, "50", pos(100, "50")],
    [
      "a second buy at a higher price",
      pos(100, "50"),
      100,
      "150",
      pos(200, "200"),
    ],
    ["a tiny buy", pos(100, "50"), 1, "0.000001", pos(101, "50.000001")],
  ])("%s adds tokens and their cost, fee included", (_n, before, tokens, usdc, after) => {
    expect(buy(before, { tokens: t(tokens), usdc: parseUsd(usdc) })).toEqual(
      after,
    );
  });

  it("rejects a buy of nothing", () => {
    expect(() =>
      buy(EMPTY_POSITION, { tokens: t(0), usdc: parseUsd(1) }),
    ).toThrow();
  });
});

describe("clampToBalance", () => {
  it.each([
    [
      "the balance covers the known quantity",
      pos(100, "50"),
      100,
      pos(100, "50"),
    ],
    [
      "the wallet holds more than we know about",
      pos(100, "50"),
      250,
      pos(100, "50"),
    ],
    ["half the tokens left the wallet", pos(100, "50"), 50, pos(50, "25")],
    ["every token left the wallet", pos(100, "50"), 0, EMPTY_POSITION],
    ["an uneven share rounds the cost up", pos(3, "1"), 1, pos(1, "0.333334")],
    ["nothing was known", EMPTY_POSITION, 40, EMPTY_POSITION],
  ])("when %s", (_n, before, balance, after) => {
    expect(clampToBalance(before, t(balance))).toEqual(after);
  });
});

describe("sell", () => {
  type Case = {
    name: string;
    before: Position;
    tokens: number;
    proceeds: string;
    known: number;
    cost: string;
    knownProceeds: string;
    profit: string;
    after: Position;
  };
  const cases: Case[] = [
    {
      name: "all of a position at a gain",
      before: pos(100, "50"),
      tokens: 100,
      proceeds: "120",
      known: 100,
      cost: "50",
      knownProceeds: "120",
      profit: "70",
      after: EMPTY_POSITION,
    },
    {
      name: "30% of a position that doubled",
      before: pos(100, "50"),
      tokens: 30,
      proceeds: "30",
      known: 30,
      cost: "15",
      knownProceeds: "30",
      profit: "15",
      after: pos(70, "35"),
    },
    {
      name: "at a loss, which realizes nothing",
      before: pos(100, "50"),
      tokens: 100,
      proceeds: "20",
      known: 100,
      cost: "50",
      knownProceeds: "20",
      profit: "0",
      after: EMPTY_POSITION,
    },
    {
      name: "at exactly cost",
      before: pos(100, "50"),
      tokens: 40,
      proceeds: "20",
      known: 40,
      cost: "20",
      knownProceeds: "20",
      profit: "0",
      after: pos(60, "30"),
    },
    {
      name: "more than the known quantity: only the known part can profit",
      before: pos(100, "50"),
      tokens: 400,
      proceeds: "800",
      known: 100,
      cost: "50",
      knownProceeds: "200",
      profit: "150",
      after: EMPTY_POSITION,
    },
    {
      name: "tokens bought somewhere else: unknown cost adds 0",
      before: EMPTY_POSITION,
      tokens: 500,
      proceeds: "900",
      known: 0,
      cost: "0",
      knownProceeds: "0",
      profit: "0",
      after: EMPTY_POSITION,
    },
    {
      name: "an uneven share: cost rounds up and proceeds round down",
      before: pos(3, "1"),
      tokens: 1,
      proceeds: "1",
      known: 1,
      cost: "0.333334",
      knownProceeds: "1",
      profit: "0.666666",
      after: pos(2, "0.666666"),
    },
    {
      name: "more than known with uneven proceeds",
      before: pos(1, "0.1"),
      tokens: 3,
      proceeds: "1",
      known: 1,
      cost: "0.1",
      knownProceeds: "0.333333",
      profit: "0.233333",
      after: EMPTY_POSITION,
    },
  ];

  it.each(cases)("$name", (c) => {
    const result = sell(c.before, {
      tokens: t(c.tokens),
      proceeds: parseUsd(c.proceeds),
    });
    expect(result).toEqual({
      position: c.after,
      knownQty: t(c.known),
      cost: parseUsd(c.cost),
      knownProceeds: parseUsd(c.knownProceeds),
      realizedProfit: parseUsd(c.profit),
    });
  });

  it("rejects a sell of nothing", () => {
    expect(() =>
      sell(pos(1, "1"), { tokens: t(0), proceeds: parseUsd(1) }),
    ).toThrow();
  });

  it("gives tokens that left the wallet no basis once clamped", () => {
    // Bought 100 for 50, sent 80 away, then sold the 20 left for 40.
    const clamped = clampToBalance(pos(100, "50"), t(20));
    const result = sell(clamped, { tokens: t(20), proceeds: parseUsd("40") });
    expect(result.realizedProfit).toBe(parseUsd("30"));
    expect(result.position).toEqual(EMPTY_POSITION);
  });

  it("never realizes more in parts than in one sale at the same price", () => {
    const start = pos(7, "1");
    const whole = sell(start, { tokens: t(7), proceeds: parseUsd("7") });
    let position = start;
    let profit = 0n;
    for (let i = 0; i < 7; i++) {
      const part = sell(position, { tokens: t(1), proceeds: parseUsd("1") });
      position = part.position;
      profit += part.realizedProfit;
    }
    expect(position).toEqual(EMPTY_POSITION);
    expect(profit).toBeLessThanOrEqual(whole.realizedProfit);
    expect(whole.realizedProfit - (profit as Usd)).toBeLessThan(7n);
  });
});

describe("averageCost", () => {
  it("is the cost of one whole token", () => {
    // 100 whole tokens (6 decimals) for 192 dollars.
    expect(averageCost(pos(100_000_000, "192"), 6)).toBe(parsePrice("1.92"));
  });

  it("is null when no cost is known", () => {
    expect(averageCost(EMPTY_POSITION, 6)).toBeNull();
  });
});
