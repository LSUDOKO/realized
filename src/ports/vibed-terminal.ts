import type { Price, TokenAmount, Usd } from "@/domain/money";

export type TerminalConfig = {
  name: string;
  logoUrl: string | null;
  accentColor: string | null;
  /** The total fee on each trade, in parts per million: 0.7% is 7000. */
  feePpm: bigint;
  hostedUrl: string | null;
};

export type TerminalToken = {
  mint: string;
  symbol: string;
  name: string;
  logo: string | null;
  /** Missing from search results. Read one token to get it. */
  decimals: number | null;
  price: Price | null;
  liquidity: Usd | null;
  // Shown, never used in a money calculation.
  change24h: number | null;
  mcap: number | null;
  volume24h: number | null;
  holders: number | null;
  trendingRank: number | null;
  stock: boolean;
  /** Listing time in milliseconds since the Unix epoch. */
  listedAt: number | null;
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

export const TIMEFRAMES = ["1m", "5m", "15m", "1h", "4h", "1D"] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];

/** Buys pay USDC. Sells pay out USDC. */
export type TradeRequest = { wallet: string; mint: string } & (
  | { side: "buy"; usd: Usd }
  | { side: "sell"; amount: TokenAmount }
);

/** An estimate. The real fill comes from the confirmed transaction. */
export type Quote = {
  /** Base units of what the wallet pays: USDC for a buy, the token for a sell. */
  amountIn: bigint;
  /** Base units of what the wallet receives. */
  amountOut: bigint;
  minAmountOut: bigint;
  feeOut: Usd;
  partnerFee: Usd;
  route: string[];
};

export type BuiltTrade = {
  /** Base64. The wallet signs it unchanged. */
  transaction: string;
  fingerprint: string;
  amountOut: bigint | null;
};

export type SubmitInput = {
  wallet: string;
  mint: string;
  signedTransaction: string;
  fingerprint: string;
};

export interface VibedTerminal {
  config(): Promise<TerminalConfig>;
  tokens(): Promise<TerminalToken[]>;
  search(query: string): Promise<TerminalToken[]>;
  /** Null when the terminal does not know the mint. */
  token(mint: string): Promise<TerminalToken | null>;
  candles(mint: string, timeframe?: Timeframe): Promise<Candle[]>;
  /** Newest first. */
  trades(mint: string): Promise<MarketTrade[]>;
  /** Largest first. */
  holders(mint: string): Promise<Holder[]>;
  quote(request: TradeRequest): Promise<Quote>;
  build(request: TradeRequest): Promise<BuiltTrade>;
  submit(input: SubmitInput): Promise<{ signature: string; recorded: boolean }>;
}
