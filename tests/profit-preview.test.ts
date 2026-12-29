import { expect, it } from "vitest";
import { parseUsd } from "@/domain/money";
import { previewProfit } from "@/ui/profit-preview";

it.each([
  [100, 30, false, 15],
  [150, 35, false, 8.75],
  [250, 80, false, 0],
  [200, 30, false, 0],
  [100, 30, true, 0],
])("cost $%i, purchase $%i, refunded %s gives $%f spent profit", (cost, spend, refunded, expected) => {
  expect(previewProfit(cost, spend, refunded).score).toBe(parseUsd(expected));
});
