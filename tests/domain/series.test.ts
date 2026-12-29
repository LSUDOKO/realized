import { describe, expect, it } from "vitest";
import { barAt, movingAverage, pricePlaces, tidyBars } from "@/domain/series";

const bar = (t: number, c = 1) => ({ t, o: c, h: c, l: c, c, v: 1 });

describe("chart series", () => {
  it("sorts bars, keeps the last of a repeated time, reads milliseconds", () => {
    const tidy = tidyBars([
      bar(1_800_000_060_000, 3),
      bar(1_800_000_000, 1),
      bar(1_800_000_000, 2),
    ]);
    expect(tidy.map((b) => [b.t, b.c])).toEqual([
      [1_800_000_000, 2],
      [1_800_000_060, 3],
    ]);
  });

  it("averages closes once there are enough of them", () => {
    const bars = [1, 2, 3, 4].map((c, i) => bar(i * 60, c));
    expect(movingAverage(bars, 3)).toEqual([
      { t: 120, value: 2 },
      { t: 180, value: 3 },
    ]);
    expect(movingAverage(bars, 9)).toEqual([]);
  });

  it("finds the bar a trade belongs to", () => {
    const bars = [bar(60), bar(120), bar(180)];
    expect(barAt(bars, 125)?.t).toBe(120);
    expect(barAt(bars, 239)?.t).toBe(180);
    expect(barAt(bars, 240)).toBeNull();
    expect(barAt(bars, 59)).toBeNull();
    expect(barAt([bar(60)], 60)).toBeNull();
  });

  it("shows four digits of a price of any size", () => {
    expect((0.00002134).toFixed(pricePlaces(0.00002134))).toBe("0.00002134");
    expect((1.92).toFixed(pricePlaces(1.92))).toBe("1.920");
    expect((242.1).toFixed(pricePlaces(242.1))).toBe("242.10");
    expect(pricePlaces(0)).toBe(2);
  });
});
