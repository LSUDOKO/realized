import {
  formatDecimal,
  PRICE_DECIMALS,
  type Price,
  type TokenAmount,
} from "./money";

/**
 * An exit rule: when a token reaches a trigger, the trader is told and can
 * sell a share of the position. A rule never sells on its own.
 */

export type TriggerKind = "multiple" | "price";

export type RuleShape = {
  triggerKind: TriggerKind;
  /** multiple: basis points of average cost, 20000 is 2x. price: pico-dollars. */
  triggerValue: bigint;
  /** The share of the balance to sell, in basis points. */
  shareBps: number;
};

/** The price a rule fires at, or null for a multiple of an unknown cost. */
export function triggerPrice(
  rule: RuleShape,
  averageCost: Price | null,
): Price | null {
  if (rule.triggerKind === "price") return rule.triggerValue as Price;
  if (averageCost === null) return null;
  return ((averageCost * rule.triggerValue) / 10_000n) as Price;
}

export function isTriggered(
  rule: RuleShape,
  at: { price: Price; averageCost: Price | null },
): boolean {
  const target = triggerPrice(rule, at.averageCost);
  return target !== null && at.price >= target;
}

export function sellAmountFor(
  rule: RuleShape,
  balance: TokenAmount,
): TokenAmount {
  return ((balance * BigInt(rule.shareBps)) / 10_000n) as TokenAmount;
}

function trim(decimal: string): string {
  return decimal.includes(".")
    ? decimal.replace(/0+$/, "").replace(/\.$/, "")
    : decimal;
}

export function describeTrigger(rule: RuleShape): string {
  if (rule.triggerKind === "multiple") {
    return `at ${trim(formatDecimal(rule.triggerValue, 4))}x your average cost`;
  }
  return `at $${trim(formatDecimal(rule.triggerValue, PRICE_DECIMALS))}`;
}
