import { describe, expect, it } from "vitest";
import {
  addTokens,
  addUsd,
  formatTokenDecimal,
  mulDiv,
  parseDecimal,
  parseTokenDecimal,
  parseTokenUnits,
  parseUsd,
  parseUsdUnits,
  subTokens,
  subUsd,
  tokenUnitsToString,
  usdToDecimal,
  usdToNumber,
  usdToUnits,
  ZERO_USD,
} from "@/domain/money";

describe("parseUsd", () => {
  it.each([
    [20.1, 20_100_000n, "20.1"],
    [105.72, 105_720_000n, "105.72"],
    ["105.72", 105_720_000n, "105.72"],
    [0, 0n, "0"],
    [10, 10_000_000n, "10"],
    [0.000001, 1n, "0.000001"],
    [-12.5, -12_500_000n, "-12.5"],
    ["-0.5", -500_000n, "-0.5"],
    [1e-7, 0n, "0"],
    [2.5e3, 2_500_000_000n, "2500"],
    [1234567.89, 1_234_567_890_000n, "1234567.89"],
  ])("parses %s and prints it back", (input, micro, printed) => {
    const parsed = parseUsd(input);
    expect(parsed).toBe(micro);
    expect(usdToDecimal(parsed)).toBe(printed);
    expect(parseUsd(usdToDecimal(parsed))).toBe(parsed);
    expect(parseUsdUnits(usdToUnits(parsed))).toBe(parsed);
    expect(parseUsd(usdToNumber(parsed))).toBe(parsed);
  });

  it("adds 0.1 and 0.2 to exactly 0.3", () => {
    const sum = addUsd(parseUsd(0.1), parseUsd(0.2));
    expect(sum).toBe(parseUsd(0.3));
    expect(usdToDecimal(sum)).toBe("0.3");
  });

  it("rounds the float 0.1 + 0.2 to the nearest micro-dollar", () => {
    expect(parseUsd(0.1 + 0.2)).toBe(300_000n);
  });

  it("rounds half away from zero past six decimals", () => {
    expect(parseUsd("1.0000005")).toBe(1_000_001n);
    expect(parseUsd("1.0000004")).toBe(1_000_000n);
    expect(parseUsd("-1.0000005")).toBe(-1_000_001n);
  });

  it("keeps a negative refund negative through add and subtract", () => {
    const purchase = parseUsd(-12.5);
    const refund = parseUsd(12.5);
    expect(addUsd(purchase, refund)).toBe(ZERO_USD);
    expect(subUsd(ZERO_USD, refund)).toBe(purchase);
    expect(usdToUnits(purchase)).toBe("-12500000");
  });

  it.each([
    ["", "empty"],
    ["abc", "letters"],
    ["1,5", "comma"],
    ["1.2.3", "two points"],
    [Number.NaN, "NaN"],
    [Number.POSITIVE_INFINITY, "infinity"],
    ["0x10", "hex"],
    [" 1", "space"],
  ] as [number | string, string][])("rejects %s (%s)", (input) => {
    expect(() => parseUsd(input)).toThrow();
  });
});

describe("base-unit strings", () => {
  it.each([
    "0",
    "1",
    "105720000",
    "-12500000",
    "18446744073709551615",
  ])("round-trips %s", (units) => {
    expect(usdToUnits(parseUsdUnits(units))).toBe(units);
    expect(tokenUnitsToString(parseTokenUnits(units.replace("-", "")))).toBe(
      units.replace("-", ""),
    );
  });

  it.each(["", "1.5", "1e6", "abc", "+5", " 5"])("rejects %s", (units) => {
    expect(() => parseUsdUnits(units)).toThrow();
    expect(() => parseTokenUnits(units)).toThrow();
  });

  it("rejects a negative token amount", () => {
    expect(() => parseTokenUnits("-1")).toThrow();
  });
});

describe("token amounts", () => {
  it("parses and prints a decimal amount with the mint's decimals", () => {
    const amount = parseTokenDecimal("1180.5", 6);
    expect(amount).toBe(1_180_500_000n);
    expect(formatTokenDecimal(amount, 6)).toBe("1180.5");
    expect(formatTokenDecimal(parseTokenDecimal(5700000, 5), 5)).toBe(
      "5700000",
    );
  });

  it("adds and subtracts", () => {
    const a = parseTokenUnits("10");
    const b = parseTokenUnits("4");
    expect(addTokens(a, b)).toBe(14n);
    expect(subTokens(a, b)).toBe(6n);
  });

  it("refuses to go below zero", () => {
    expect(() =>
      subTokens(parseTokenUnits("4"), parseTokenUnits("10")),
    ).toThrow();
  });
});

describe("parseDecimal", () => {
  it("handles exponent notation from small prices", () => {
    expect(parseDecimal(0.000021, 12)).toBe(21_000_000n);
    expect(parseDecimal(2.1e-5, 12)).toBe(21_000_000n);
    expect(parseDecimal("1.92", 12)).toBe(1_920_000_000_000n);
    expect(parseDecimal(1e21, 0)).toBe(10n ** 21n);
  });
});

describe("mulDiv", () => {
  it("rounds toward zero by default, so shares never exceed the whole", () => {
    const whole = parseUsd(100);
    const parts = [1n, 1n, 1n].map((n) => mulDiv(whole, n, 3n));
    expect(parts).toEqual([33_333_333n, 33_333_333n, 33_333_333n]);
    expect(parts.reduce((a, b) => a + b, 0n)).toBeLessThanOrEqual(whole);
  });

  it("rounds away from zero when asked", () => {
    expect(mulDiv(parseUsd(100), 1n, 3n, "up")).toBe(33_333_334n);
    expect(mulDiv(parseUsd(100), 1n, 4n, "up")).toBe(25_000_000n);
  });

  it("is symmetric for negative amounts", () => {
    expect(mulDiv(parseUsd(-100), 1n, 3n)).toBe(-33_333_333n);
    expect(mulDiv(parseUsd(-100), 1n, 3n, "up")).toBe(-33_333_334n);
  });

  it("rejects a zero or negative denominator and a negative numerator", () => {
    expect(() => mulDiv(parseUsd(1), 1n, 0n)).toThrow();
    expect(() => mulDiv(parseUsd(1), 1n, -2n)).toThrow();
    expect(() => mulDiv(parseUsd(1), -1n, 2n)).toThrow();
  });
});

describe("prices", () => {
  it("values tokens at a price without floats", async () => {
    const { parsePrice, valueAt, tokensFor, priceToDecimal } = await import(
      "@/domain/money"
    );
    const wif = parsePrice(1.92);
    expect(priceToDecimal(wif)).toBe("1.92");
    expect(valueAt(parseTokenDecimal("100", 6), 6, wif)).toBe(parseUsd(192));
    expect(tokensFor(parseUsd(192), 6, wif)).toBe(parseTokenDecimal("100", 6));

    const bonk = parsePrice(0.000021);
    expect(valueAt(parseTokenDecimal("5700000", 5), 5, bonk)).toBe(
      parseUsd(119.7),
    );
    expect(() => parsePrice(-1)).toThrow();
    expect(() => tokensFor(parseUsd(1), 6, parsePrice(0))).toThrow();
  });
});
