import { expect, it } from "vitest";
import {
  apply,
  EMPTY_LEDGER,
  loadFromSweep,
  totalSpentProfit,
} from "@/domain/attribution";
import { buy, EMPTY_POSITION, sell } from "@/domain/cost-basis";
import type { LoadId, SweepId } from "@/domain/ids";
import { parseUsd, type TokenAmount } from "@/domain/money";

it("the example in the README is right", () => {
  const tokens = 50_000_000n as TokenAmount;
  const position = buy(EMPTY_POSITION, { tokens, usdc: parseUsd(100) });
  const { realizedProfit } = sell(position, {
    tokens,
    proceeds: parseUsd(200),
  });
  expect(realizedProfit).toBe(parseUsd(100));

  const load = loadFromSweep({
    id: "lod_1" as LoadId,
    sweepId: "swp_1" as SweepId,
    amount: parseUsd(80),
    realizedProfit,
    soldProceeds: parseUsd(200),
    at: 1,
  });
  expect(load.profit).toBe(parseUsd(40));

  const ledger = apply(apply(EMPTY_LEDGER, { kind: "load", load }), {
    kind: "purchase",
    id: "tx_1",
    amount: parseUsd(30),
    at: 2,
  });
  expect(totalSpentProfit(ledger)).toBe(parseUsd(15));
});
