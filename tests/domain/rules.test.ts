import { describe, expect, it } from "vitest";
import { parsePrice, type TokenAmount } from "@/domain/money";
import {
  describeTrigger,
  isTriggered,
  type RuleShape,
  sellAmountFor,
  triggerPrice,
} from "@/domain/rules";

const multiple = (bps: number, shareBps = 5000): RuleShape => ({
  triggerKind: "multiple",
  triggerValue: BigInt(bps),
  shareBps,
});
const price = (value: string, shareBps = 5000): RuleShape => ({
  triggerKind: "price",
  triggerValue: parsePrice(value),
  shareBps,
});

describe("isTriggered", () => {
  it.each([
    ["2x of 1.00 at 1.99", multiple(20_000), "1.99", "1.00", false],
    ["2x of 1.00 at exactly 2.00", multiple(20_000), "2.00", "1.00", true],
    ["2x of 1.00 at 3.00", multiple(20_000), "3.00", "1.00", true],
    [
      "1.5x of 0.000021 at 0.0000315",
      multiple(15_000),
      "0.0000315",
      "0.000021",
      true,
    ],
    [
      "1.5x of 0.000021 just below",
      multiple(15_000),
      "0.00003149",
      "0.000021",
      false,
    ],
    ["a price of 5 at 4.99", price("5"), "4.99", "1.00", false],
    ["a price of 5 at 5", price("5"), "5", "1.00", true],
  ])("%s", (_n, rule, now, cost, expected) => {
    expect(
      isTriggered(rule, {
        price: parsePrice(now),
        averageCost: parsePrice(cost),
      }),
    ).toBe(expected);
  });

  it("never fires a multiple when the cost is unknown, but a price rule can", () => {
    const at = { price: parsePrice("100"), averageCost: null };
    expect(isTriggered(multiple(20_000), at)).toBe(false);
    expect(isTriggered(price("5"), at)).toBe(true);
  });

  it("gives the price a rule fires at", () => {
    expect(triggerPrice(multiple(20_000), parsePrice("1.92"))).toBe(
      parsePrice("3.84"),
    );
    expect(triggerPrice(multiple(20_000), null)).toBeNull();
    expect(triggerPrice(price("5"), null)).toBe(parsePrice("5"));
  });
});

describe("sellAmountFor", () => {
  it.each([
    [5000, 1000n, 500n],
    [10_000, 1000n, 1000n],
    [3333, 1000n, 333n],
    [1, 1000n, 0n],
  ])("%i bps of %i is %i", (bps, balance, expected) => {
    expect(sellAmountFor(multiple(20_000, bps), balance as TokenAmount)).toBe(
      expected,
    );
  });
});

describe("describeTrigger", () => {
  it("says it in plain words", () => {
    expect(describeTrigger(multiple(20_000))).toBe("at 2x your average cost");
    expect(describeTrigger(multiple(15_000))).toBe("at 1.5x your average cost");
    expect(describeTrigger(price("0.0005"))).toBe("at $0.0005");
  });
});
