import { describe, expect, it } from "vitest";
import {
  fmtDate,
  fmtGain,
  fmtMultiple,
  fmtPrice,
  fmtShare,
  fmtTokens,
  fmtUsd,
  shortWallet,
} from "@/domain/format";

describe("fmtUsd", () => {
  it.each([
    ["0", "0.00"],
    ["1", "0.00"],
    ["9999", "0.00"],
    ["10000", "0.01"],
    ["1234567890", "1,234.56"],
    ["1234569999", "1,234.56"],
    ["100000000000000", "100,000,000.00"],
    ["-2500000", "-2.50"],
  ])("%s micro-dollars is %s", (micro, text) => {
    expect(fmtUsd(micro)).toBe(text);
    expect(fmtUsd(BigInt(micro))).toBe(text);
  });

  it("can show a plus sign, and never rounds up", () => {
    expect(fmtUsd("24646290", { sign: true })).toBe("+24.64");
    expect(fmtUsd("0", { sign: true })).toBe("0.00");
    expect(fmtUsd("-1990000", { sign: true })).toBe("-1.99");
  });

  it("shows a dash for a missing amount", () => {
    expect(fmtUsd(null)).toBe("–");
    expect(fmtUsd(undefined)).toBe("–");
  });
});

describe("fmtTokens", () => {
  it.each([
    ["99300000", 6, "99.3"],
    ["1", 6, "0.000001"],
    ["123456789", 6, "123.4567"],
    ["1234567890000", 6, "1,234,567.89"],
    ["5000000000", 9, "5"],
    ["123", 0, "123"],
    ["1234", 9, "0.000001234"],
  ])("%s base units at %i decimals is %s", (base, decimals, text) => {
    expect(fmtTokens(base, decimals)).toBe(text);
  });
});

describe("fmtPrice", () => {
  it.each([
    ["1920000000000", "1.92"],
    ["3840000000000", "3.84"],
    ["21340000", "0.00002134"],
    ["123456789000000", "123.45"],
    ["1234567000000000", "1,234.56"],
    ["999999999", "0.0009999"],
    ["0", "0"],
  ])("%s pico-dollars is %s", (pico, text) => {
    expect(fmtPrice(pico)).toBe(text);
  });
  it("shows a dash for no price", () => {
    expect(fmtPrice(null)).toBe("–");
  });
});

describe("gains and shares", () => {
  it("writes a gain as a signed whole percent of the cost, rounded down", () => {
    expect(fmtGain("195810000", "100000000")).toBe("+195%");
    expect(fmtGain("-25500000", "100000000")).toBe("-25%");
    expect(fmtGain("0", "100000000")).toBe("0%");
    expect(fmtGain("5", "0")).toBe("–");
    expect(fmtGain(null, "100")).toBe("–");
  });
  it("writes a multiple with two decimals", () => {
    expect(fmtMultiple(2.95)).toBe("2.95x");
    expect(fmtMultiple(3)).toBe("3.00x");
    expect(fmtMultiple(null)).toBe("–");
  });
  it("writes basis points as a percent", () => {
    expect(fmtShare(5000)).toBe("50%");
    expect(fmtShare(3333)).toBe("33.33%");
    expect(fmtShare(10_000)).toBe("100%");
    expect(fmtShare(20_000, "x")).toBe("2x");
    expect(fmtShare(15_000, "x")).toBe("1.5x");
  });
});

describe("shortWallet and fmtDate", () => {
  it("keeps the ends of a wallet address", () => {
    expect(shortWallet("7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU")).toBe(
      "7xKX…gAsU",
    );
    expect(shortWallet("short")).toBe("short");
  });
  it("writes dates in UTC so the server and the browser agree", () => {
    const at = Date.UTC(2026, 11, 27, 14, 5, 9);
    expect(fmtDate(at)).toBe("27 Dec 2026");
    expect(fmtDate(at, "time")).toBe("27 Dec 2026, 14:05 UTC");
    expect(fmtDate(at, "clock")).toBe("14:05 UTC");
    expect(fmtDate(Date.UTC(2027, 0, 3, 0, 0), "time")).toBe(
      "3 Jan 2027, 00:00 UTC",
    );
  });
});
