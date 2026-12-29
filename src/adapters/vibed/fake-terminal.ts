import type { FakeChain } from "@/adapters/chain/fake";
import {
  mulDiv,
  type Price,
  parsePrice,
  parseUsd,
  priceToDecimal,
  type TokenAmount,
  tokensFor,
  type Usd,
  usdToNumber,
  valueAt,
} from "@/domain/money";
import { USDC } from "@/domain/tokens";

/**
 * The Vibed Terminal API in memory, behind a fetch function. A test sets a
 * token's price and liquidity. submit fills at the price of that moment and
 * confirms the trade on the FakeChain, so a fill can differ from its quote.
 */

type Json = Record<string, unknown>;

export type FakeToken = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  price: Price;
  liquidity: Usd;
  stock?: boolean;
};

type Build = {
  wallet: string;
  mint: string;
  side: "buy" | "sell";
  usd: Usd | null;
  amount: TokenAmount | null;
  transaction: string;
};

export const FAKE_TOKENS: FakeToken[] = [
  {
    mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
    symbol: "WIF",
    name: "dogwifhat",
    decimals: 6,
    price: parsePrice("1.92"),
    liquidity: parseUsd(12_400_000),
  },
  {
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    symbol: "BONK",
    name: "Bonk",
    decimals: 5,
    price: parsePrice("0.000021"),
    liquidity: parseUsd(9_800_000),
  },
  {
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    symbol: "JUP",
    name: "Jupiter",
    decimals: 6,
    price: parsePrice("0.84"),
    liquidity: parseUsd(21_000_000),
  },
  {
    mint: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
    symbol: "POPCAT",
    name: "Popcat",
    decimals: 9,
    price: parsePrice("0.37"),
    liquidity: parseUsd(4_300_000),
  },
  {
    mint: "ThinPoo1111111111111111111111111111111111111",
    symbol: "THIN",
    name: "Thin Pool",
    decimals: 6,
    price: parsePrice("0.004"),
    liquidity: parseUsd(1_800),
  },
];

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export type FakeTerminalOptions = {
  chain: FakeChain;
  terminalKey?: string;
  tokens?: FakeToken[];
  /** Total fee per trade in parts per million. 0.7% by default. */
  feePpm?: bigint;
  /** Our share of that fee. */
  partnerFeePpm?: bigint;
};

export class FakeTerminal {
  readonly terminalKey: string;
  feePpm: bigint;
  partnerFeePpm: bigint;

  private readonly chain: FakeChain;
  private tokens = new Map<string, FakeToken>();
  private builds = new Map<string, Build>();
  private counter = 0;
  private failNextWith: string | null = null;
  private pendNext = false;

  constructor(options: FakeTerminalOptions) {
    this.chain = options.chain;
    this.terminalKey = options.terminalKey ?? "pk_term_fake";
    this.feePpm = options.feePpm ?? 7_000n;
    this.partnerFeePpm = options.partnerFeePpm ?? 5_000n;
    this.chain.registerMint(USDC.mint, USDC.decimals);
    for (const token of options.tokens ?? FAKE_TOKENS) this.addToken(token);
  }

  addToken(token: FakeToken): void {
    this.tokens.set(token.mint, { ...token });
    this.chain.registerMint(token.mint, token.decimals);
  }

  setPrice(mint: string, price: number | string): void {
    this.known(mint).price = parsePrice(price);
  }

  setLiquidity(mint: string, liquidity: number | string): void {
    this.known(mint).liquidity = parseUsd(liquidity);
  }

  priceOf(mint: string): Price {
    return this.known(mint).price;
  }

  /** The next submitted trade lands on chain as a failed transaction. */
  failNextTrade(error = "slippage exceeded"): void {
    this.failNextWith = error;
  }

  /** The next submitted trade returns a signature the chain has not seen yet. */
  delayNextTrade(): void {
    this.pendNext = true;
  }

  fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1\/terminal/, "");
    try {
      if (request.headers.get("x-vibed-key") !== this.terminalKey) {
        throw new HttpError(
          401,
          "UNAUTHORIZED",
          "Missing or wrong terminal key",
        );
      }
      const body =
        request.method === "POST" ? ((await request.json()) as Json) : {};
      return json(200, this.route(request.method, path, url, body));
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      return json(error.status, { error: error.code, message: error.message });
    }
  };

  private route(method: string, path: string, url: URL, body: Json): Json {
    const at = `${method} ${path}`;
    if (at === "GET /config") {
      return {
        name: "Realized (fake)",
        logo_url: null,
        accent_color: "#d6402b",
        fee_percent: Number(this.feePpm) / 10_000,
        show_powered_by: true,
        hosted_url: null,
      };
    }
    if (at === "GET /tokens") {
      const tokens = [...this.tokens.values()];
      return {
        tokens: tokens.map((token, i) => this.tokenJson(token, i + 1)),
      };
    }
    if (at === "GET /search") {
      const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      if (query.length < 2 || query.length > 64) {
        throw new HttpError(400, "BAD_REQUEST", "q must be 2 to 64 characters");
      }
      const hits = [...this.tokens.values()].filter(
        (token) =>
          token.symbol.toLowerCase().includes(query) ||
          token.name.toLowerCase().includes(query) ||
          token.mint.toLowerCase() === query,
      );
      return {
        tokens: hits.map((token) => ({
          mint: token.mint,
          symbol: token.symbol,
          name: token.name,
          price: Number(priceToDecimal(token.price)),
        })),
      };
    }
    if (at === "POST /quote") return { quote: this.quote(body) };
    if (at === "POST /build") return this.build(body);
    if (at === "POST /submit") return this.submit(body);
    const candles = /^\/tokens\/([^/]+)\/candles$/.exec(path);
    if (method === "GET" && candles) {
      const token = this.known(decodeURIComponent(candles[1]));
      return { candles: walk(token, url.searchParams.get("tf") ?? "5m") };
    }
    const feed = /^\/tokens\/([^/]+)\/(trades|holders)$/.exec(path);
    if (method === "GET" && feed) {
      const token = this.known(decodeURIComponent(feed[1]));
      return feed[2] === "trades"
        ? { trades: crowd(token) }
        : { holders: whales(token) };
    }
    const one = /^\/tokens\/([^/]+)$/.exec(path);
    if (method === "GET" && one) {
      return this.tokenJson(this.known(decodeURIComponent(one[1])), null);
    }
    throw new HttpError(404, "NOT_FOUND", `No such endpoint: ${at}`);
  }

  private known(mint: string): FakeToken {
    const token = this.tokens.get(mint);
    if (!token) throw new HttpError(404, "NOT_FOUND", "No such token");
    return token;
  }

  private tokenJson(token: FakeToken, rank: number | null): Json {
    const price = Number(priceToDecimal(token.price));
    const spark = walk(token, "1h")
      .slice(-24)
      .map((candle) => candle.c);
    return {
      mint: token.mint,
      symbol: token.symbol,
      name: token.name,
      logo: null,
      decimals: token.decimals,
      price,
      change24h: spark[0] ? ((price - spark[0]) / spark[0]) * 100 : 0,
      mcap: Math.round(usdToNumber(token.liquidity) * 40),
      liquidity: usdToNumber(token.liquidity),
      volume24h: Math.round(usdToNumber(token.liquidity) * 3),
      holders: 1000 + (seed(token.mint) % 900_000),
      trendingRank: rank,
      stock: token.stock === true,
      spark,
    };
  }

  private trade(body: Json): Omit<Build, "transaction"> {
    const wallet = body.wallet;
    const mint = body.mint;
    if (typeof wallet !== "string" || typeof mint !== "string") {
      throw new HttpError(400, "BAD_REQUEST", "wallet and mint are required");
    }
    this.known(mint);
    if (body.side === "buy") {
      const usd = body.usd;
      if (typeof usd !== "number" || usd < 1 || usd > 10_000) {
        throw new HttpError(400, "BAD_REQUEST", "usd must be 1 to 10000");
      }
      return { wallet, mint, side: "buy", usd: parseUsd(usd), amount: null };
    }
    if (body.side === "sell") {
      const amount = body.amount;
      if (typeof amount !== "string" || !/^[1-9]\d*$/.test(amount)) {
        throw new HttpError(
          400,
          "BAD_REQUEST",
          "amount must be a whole number of base units, as a string",
        );
      }
      return {
        wallet,
        mint,
        side: "sell",
        usd: null,
        amount: BigInt(amount) as TokenAmount,
      };
    }
    throw new HttpError(400, "BAD_REQUEST", 'side must be "buy" or "sell"');
  }

  /** What a trade pays and receives at the current price. */
  private price(trade: Omit<Build, "transaction">) {
    const token = this.known(trade.mint);
    if (trade.side === "buy" && trade.usd !== null) {
      const fee = mulDiv(trade.usd, this.feePpm, 1_000_000n, "up");
      const net = (trade.usd - fee) as Usd;
      return {
        amountIn: trade.usd as bigint,
        amountOut: tokensFor(net, token.decimals, token.price) as bigint,
        fee,
      };
    }
    const amount = trade.amount ?? (0n as TokenAmount);
    const gross = valueAt(amount, token.decimals, token.price);
    const fee = mulDiv(gross, this.feePpm, 1_000_000n, "up");
    return {
      amountIn: amount as bigint,
      amountOut: (gross - fee) as bigint,
      fee,
    };
  }

  private quote(body: Json): Json {
    const trade = this.trade(body);
    const { amountIn, amountOut, fee } = this.price(trade);
    return {
      amountIn: amountIn.toString(),
      amountOut: amountOut.toString(),
      minAmountOut: ((amountOut * 99n) / 100n).toString(),
      feeOut: fee.toString(),
      partnerFee: mulDiv(fee, this.partnerFeePpm, this.feePpm).toString(),
      route: ["FakeSwap"],
    };
  }

  private build(body: Json): Json {
    const trade = this.trade(body);
    this.counter += 1;
    const fingerprint = `fp_${this.counter.toString().padStart(6, "0")}`;
    const transaction = btoa(JSON.stringify({ fake: "trade", fingerprint }));
    this.builds.set(fingerprint, { ...trade, transaction });
    return {
      transaction,
      fingerprint,
      quote: { amountOut: this.price(trade).amountOut.toString() },
    };
  }

  private submit(body: Json): Json {
    const fingerprint =
      typeof body.fingerprint === "string" ? body.fingerprint : "";
    const build = this.builds.get(fingerprint);
    if (!build) {
      throw new HttpError(400, "BAD_FINGERPRINT", "Unknown fingerprint");
    }
    // A fake wallet "signs" by adding a suffix. Anything else was changed.
    const signed = body.signed_transaction;
    if (
      typeof signed !== "string" ||
      !signed.startsWith(`${build.transaction}.`) ||
      body.wallet !== build.wallet ||
      body.mint !== build.mint
    ) {
      throw new HttpError(
        400,
        "TRANSACTION_MISMATCH",
        "The signed transaction is not the one /build made",
      );
    }
    this.builds.delete(fingerprint);
    if (this.pendNext) {
      this.pendNext = false;
      return { signature: this.chain.pending(), recorded: true };
    }
    if (this.failNextWith) {
      const error = this.failNextWith;
      this.failNextWith = null;
      return { signature: this.chain.fail(error), recorded: false };
    }
    const { amountIn, amountOut } = this.price(build);
    const [pays, receives] =
      build.side === "buy" ? [USDC.mint, build.mint] : [build.mint, USDC.mint];
    const signature = this.chain.confirm([
      { owner: build.wallet, mint: pays, delta: -amountIn },
      { owner: build.wallet, mint: receives, delta: amountOut },
    ]);
    return { signature, recorded: true };
  }
}

/** What a fake wallet does to a built transaction. */
export function fakeSign(transaction: string): string {
  return `${transaction}.signed`;
}

function json(status: number, body: Json): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function seed(text: string): number {
  let hash = 2166136261;
  for (const char of text) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  }
  return hash;
}

const STEP_SECONDS: Record<string, number> = {
  "1m": 60,
  "5m": 300,
  "15m": 900,
  "1h": 3600,
  "4h": 14_400,
  "1D": 86_400,
};

function dice(from: string): () => number {
  let state = seed(from);
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const LETTERS = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const stranger = (random: () => number) =>
  Array.from({ length: 43 }, () => LETTERS[Math.floor(random() * 58)]).join("");

/** Trades by nobody in particular, newest first. */
function crowd(token: FakeToken): Json[] {
  const random = dice(`${token.mint}trades`);
  const price = Number(priceToDecimal(token.price));
  let at = END_SECONDS * 1000;
  return Array.from({ length: 24 }, (_, index) => {
    at -= Math.round(2_000 + random() * 40_000);
    const usd = Math.round(100 * (8 + 900 * random() ** 3)) / 100;
    return {
      id: `trade_${index}`,
      side: random() > 0.46 ? "buy" : "sell",
      usd,
      amount: usd / price,
      price,
      wallet: stranger(random),
      tx: stranger(random),
      at: new Date(at).toISOString(),
    };
  });
}

function whales(token: FakeToken): Json[] {
  const random = dice(`${token.mint}holders`);
  let pct = 5 + random() * 3;
  return Array.from({ length: 10 }, () => {
    pct *= 0.7 + random() * 0.25;
    return { wallet: stranger(random), amount: pct * 1e7, pct };
  });
}

// A repeatable random walk that ends at the token's current price.
// Chart data only: floats are fine here.
const END_SECONDS = 1_798_761_600;

function walk(token: FakeToken, timeframe: string) {
  const step = STEP_SECONDS[timeframe] ?? 300;
  const random = dice(token.mint + timeframe);
  const count = 96;
  const moves = Array.from({ length: count }, () => (random() - 0.48) * 0.04);
  const end = Number(priceToDecimal(token.price));
  let close = end / moves.reduce((value, move) => value * (1 + move), 1);
  const start = END_SECONDS - count * step;
  return moves.map((move, i) => {
    const open = close;
    close = i === count - 1 ? end : open * (1 + move);
    const high = Math.max(open, close) * (1 + random() * 0.01);
    const low = Math.min(open, close) * (1 - random() * 0.01);
    return {
      t: start + i * step,
      o: open,
      h: high,
      l: low,
      c: close,
      v: Math.round(1000 + random() * 50_000),
    };
  });
}
