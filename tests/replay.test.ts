import { expect, it } from "vitest";
import { replay } from "@/app/replay/model";
import { parseUsd } from "@/domain/money";

it.each([
  ["gain", 15, 10],
  ["loss", 0, 0],
  ["mixed", 5, 0],
] as const)("scores %s, ignores replays and reverses only the refunded share", (mode, score, corrected) => {
  const frames = replay(mode);
  expect(frames.map((f) => f.score)).toEqual(
    [0, 0, 0, score, score, corrected, 0].map((n) => parseUsd(n)),
  );
  expect(frames[4].balance).toBe(frames[3].balance);
  expect(frames[6].balance).toBe(frames[2].balance);
  expect(frames[3].spent).toBe(parseUsd(30));
  expect(frames[5].spent).toBe(parseUsd(20));
  expect(frames[6].spent).toBe(0n);
});
