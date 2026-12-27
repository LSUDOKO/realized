/** API answers as the browser sees them: every money amount is a string. */

export type Token = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number | null;
  price: string | null;
  liquidity: string | null;
  change24h: number | null;
  mcap: number | null;
  volume24h: number | null;
  holders: number | null;
  spark: number[];
};

export type Candle = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
};

export type Quote = {
  amountIn: string;
  amountOut: string;
  minAmountOut: string;
  feeOut: string;
  partnerFee: string;
  symbol: string;
  decimals: number;
  price: string | null;
};

export type Trade = {
  id: string;
  side: "buy" | "sell";
  mint: string;
  symbol: string;
  decimals: number;
  tokenAmount: string;
  usdcAmount: string;
  realizedProfit: string;
  eligible: boolean;
  signature: string;
  createdAt: number;
};

export type Settlement =
  | { status: "settled"; signature: string; trade: Trade }
  | { status: "pending"; signature: string }
  | { status: "failed"; signature: string; error: string };

export type Position = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  balance: string;
  knownQty: string;
  knownCost: string;
  averageCost: string | null;
  price: string | null;
  value: string | null;
  unrealized: string | null;
  liquidity: string | null;
};

export type Portfolio = {
  wallet: string;
  usdc: string;
  positions: Position[];
  trades: Trade[];
};
