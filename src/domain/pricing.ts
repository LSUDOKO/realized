import type { CardPrices } from "@/ports/vibed-cards";
import { mulDiv, type Usd } from "./money";

const CENT = 10_000n;

function ceilToCent(amount: bigint): Usd {
  return (((amount + CENT - 1n) / CENT) * CENT) as Usd;
}

/**
 * What Vibed charges to put `amount` on a card, before any fee of ours:
 * the load, its percentage fee, the fixed fee, and the card itself the first
 * time. An estimate for the screen. The payment Vibed creates is the truth.
 */
export function paymentCost(
  prices: CardPrices,
  amount: Usd,
  first: boolean,
): Usd {
  const fee = mulDiv(amount, prices.topupFeePpm, 1_000_000n, "up");
  const total =
    amount + fee + prices.topupFixedFee + (first ? prices.cardIssue : 0n);
  return ceilToCent(total);
}

/** The largest load, in whole cents, whose cost fits the budget. */
export function maxLoad(
  prices: CardPrices,
  budget: Usd,
  first: boolean,
): Usd | null {
  const minimum = first ? prices.firstTopupMin : prices.topupMin;
  if (budget <= 0n || paymentCost(prices, minimum, first) > budget) return null;
  let low = minimum / CENT;
  let high = budget / CENT;
  while (low < high) {
    const middle = (low + high + 1n) / 2n;
    if (paymentCost(prices, (middle * CENT) as Usd, first) <= budget)
      low = middle;
    else high = middle - 1n;
  }
  return (low * CENT) as Usd;
}
