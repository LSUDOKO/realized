import {
  mulDiv,
  PRICE_DECIMALS,
  type Price,
  type TokenAmount,
  USD_DECIMALS,
  type Usd,
  ZERO_TOKENS,
  ZERO_USD,
} from "./money";

/**
 * Average cost per wallet and mint, from buys Realized submitted.
 * The rules are in docs/ARCHITECTURE.md, "The number". Change them there first.
 *
 * Rounding never adds profit: cost rounds up and proceeds round down.
 */

export type Position = {
  /** Tokens whose cost we know. */
  readonly knownQty: TokenAmount;
  /** What those tokens cost, fees included. */
  readonly knownCost: Usd;
};

export const EMPTY_POSITION: Position = {
  knownQty: ZERO_TOKENS,
  knownCost: ZERO_USD,
};

export function buy(
  position: Position,
  fill: { tokens: TokenAmount; usdc: Usd },
): Position {
  if (fill.tokens <= 0n || fill.usdc < 0n) {
    throw new RangeError(
      "A buy must receive tokens for a cost of zero or more",
    );
  }
  return {
    knownQty: (position.knownQty + fill.tokens) as TokenAmount,
    knownCost: (position.knownCost + fill.usdc) as Usd,
  };
}

/**
 * Before a sell: tokens that left the wallet some other way lose their basis.
 * The known quantity drops to the on-chain balance and the cost scales with it.
 */
export function clampToBalance(
  position: Position,
  balance: TokenAmount,
): Position {
  if (balance >= position.knownQty) return position;
  if (balance <= 0n) return EMPTY_POSITION;
  return {
    knownQty: balance,
    knownCost: mulDiv(position.knownCost, balance, position.knownQty, "up"),
  };
}

export type SellResult = {
  position: Position;
  /** The part of the sale that had a known cost. */
  knownQty: TokenAmount;
  cost: Usd;
  /** The share of the proceeds that the known part earned. */
  knownProceeds: Usd;
  realizedProfit: Usd;
};

/** A sell of `tokens` for `proceeds`, with the fee already taken out. */
export function sell(
  position: Position,
  fill: { tokens: TokenAmount; proceeds: Usd },
): SellResult {
  if (fill.tokens <= 0n || fill.proceeds < 0n) {
    throw new RangeError(
      "A sell must give tokens for proceeds of zero or more",
    );
  }
  const known = (
    fill.tokens < position.knownQty ? fill.tokens : position.knownQty
  ) as TokenAmount;
  if (known === 0n) {
    return {
      position,
      knownQty: ZERO_TOKENS,
      cost: ZERO_USD,
      knownProceeds: ZERO_USD,
      realizedProfit: ZERO_USD,
    };
  }
  const cost = mulDiv(position.knownCost, known, position.knownQty, "up");
  const knownProceeds = mulDiv(fill.proceeds, known, fill.tokens);
  const profit = knownProceeds - cost;
  return {
    position: {
      knownQty: (position.knownQty - known) as TokenAmount,
      knownCost: (position.knownCost - cost) as Usd,
    },
    knownQty: known,
    cost,
    knownProceeds,
    realizedProfit: (profit > 0n ? profit : 0n) as Usd,
  };
}

/** The cost of one whole token, or null when no cost is known. */
export function averageCost(
  position: Position,
  decimals: number,
): Price | null {
  if (position.knownQty === 0n) return null;
  const scale = 10n ** BigInt(decimals + PRICE_DECIMALS - USD_DECIMALS);
  return ((position.knownCost * scale) / position.knownQty) as Price;
}
