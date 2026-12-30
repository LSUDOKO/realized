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
  stock: boolean;
  listedAt: number | null;
  trendingRank: number | null;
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

/** One trade by anyone, for reading only: floats are fine here. */
export type MarketTrade = {
  id: string;
  side: "buy" | "sell";
  usd: number;
  amount: number;
  wallet: string | null;
  at: number | null;
};

/** A large holder and their share of the supply, in percent. */
export type Holder = { wallet: string; percent: number };

export type MarketFeeds = {
  trades: MarketTrade[];
  holders: Holder[];
  unavailable?: ("trades" | "holders")[];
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

/** A sale a cash-out can start from, with its profit or loss if known. */
export type Sale = Trade & { result: string | null };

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
  selling: boolean;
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
  payer: "verified" | "unverified" | null;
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

export type Card = {
  id: string;
  state: "ordering" | "activating" | "active" | "frozen" | "failed";
  type: "standard" | "online";
  last4: string | null;
  balance: string | null;
  funding?: { amount: string; remaining: string; profit: string }[] | null;
  createdAt: number;
};

/** Held in page memory only while its owner looks at it. Never stored. */
export type CardDetails =
  | {
      kind: "inline";
      number: string;
      cvv: string;
      expiry: string;
      billingAddress: string | null;
    }
  | { kind: "url"; detailsUrl: string };

export type CardCode = {
  code: string;
  kind: string;
  receivedAt: number | null;
};

export type CardTransaction = {
  id: string;
  description: string | null;
  amount: string;
  status: string;
  declined: boolean;
  declineReason: string | null;
  date: number | null;
  spentProfit: string | null;
};

export type Receipt = {
  id: string;
  slug: string;
  category: string;
  amount: string;
  refunded: string;
  spentProfit: string;
  merchant: string | null;
  paidBy: { symbol: string; mint: string; multiple: number | null } | null;
  shared: boolean;
  showMerchant: boolean;
  occurredAt: number;
};

export type Gate = {
  enabled: boolean;
  holder: boolean;
  unlocked: boolean;
  ruleLimit: number | null;
};

export type Me = {
  wallet: string;
  handle: string | null;
  isPublic: boolean;
  telegramChatId: string | null;
  realizedProfit: string;
  spentProfit: string;
  spentProfitWeek: string;
  profitOnCard: string;
  rank: number | null;
  rankWeek: number | null;
  gate: Gate;
};

/** One run of /try on Vibed's sandbox. */
export type SandboxRun = {
  id: string;
  state:
    | "ordering"
    | "ordered"
    | "paying"
    | "loaded"
    | "buying"
    | "bought"
    | "failed";
  price: string | null;
  loaded: string | null;
  spent: string | null;
  credited: string | null;
  creditedAfterRefund: string | null;
  calls: { order: number | null; pay: number | null; buy: number | null };
  events: { id: string; type: string; amount: string | null; after: number }[];
};
