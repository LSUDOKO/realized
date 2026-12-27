import { describe, expect, it } from "vitest";
import { OffsetClock } from "@/adapters/clock";

describe("OffsetClock", () => {
  it("follows real time by default and moves when advanced", () => {
    const clock = new OffsetClock();
    expect(Math.abs(clock.now() - Date.now())).toBeLessThan(50);
    clock.advance(60_000);
    expect(clock.now() - Date.now()).toBeGreaterThan(59_000);
  });

  it("can start at a given moment and keeps running from there", () => {
    const start = Date.parse("2026-12-21T12:00:00Z");
    const clock = new OffsetClock("2026-12-21T12:00:00Z");
    expect(Math.abs(clock.now() - start)).toBeLessThan(50);
    clock.advance(3_600_000);
    expect(Math.abs(clock.now() - start - 3_600_000)).toBeLessThan(50);
  });

  it("refuses a start it can't read", () => {
    expect(() => new OffsetClock("next tuesday")).toThrow(/REALIZED_FAKE_NOW/);
  });
});
