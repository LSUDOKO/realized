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

export type SweepState =
  | "quoted"
  | "sold"
  | "paying"
  | "loading"
  | "loaded"
  | "abandoned"
  | "kept"
  | "expired"
  | "underpaid"
  | "failed";

export type Sweep = {
  id: string;
  state: SweepState;
  mint: string;
  symbol: string;
  decimals: number;
  sellAmount: string;
  ruleId: string | null;
  soldProceeds: string | null;
  realizedProfit: string | null;
  paymentPurpose: "card" | "topup" | null;
  loadAmount: string | null;
  payAmount: string | null;
  payAddress: string | null;
  paymentExpiresAt: number | null;
  paySignature: string | null;
  loadedAmount: string | null;
  failure: string | null;
  createdAt: number;
  pay?: { solanaPayUrl: string | null; checkoutUrl: string | null };
};

export type Prices = {
  cardIssue: string;
  topupFeePpm: string;
  topupFixedFee: string;
  topupMin: string;
  firstTopupMin: string;
};

export type CashOutQuote = {
  first: boolean;
  cardType: "standard" | "online";
  proceeds: string;
  realizedProfit: string;
  /** One entry per card the trader can still choose. */
  options: Partial<Record<"standard" | "online", CardOption>>;
};

export type CardOption = {
  minLoad: string;
  maxLoad: string | null;
  maxCost: string | null;
  prices: Prices;
};

export type Rule = {
  id: string;
  mint: string;
  symbol: string;
  decimals: number;
  state: "active" | "fired" | "done" | "cancelled";
  triggerKind: string;
  triggerValue: string;
  shareBps: number;
  firedAt: number | null;
  createdAt: number;
  trigger: string;
  triggerPrice: string | null;
  sellAmount: string;
};
