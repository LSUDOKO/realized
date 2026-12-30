import {
  parseDecimal,
  parsePrice,
  parseUsd,
  parseUsdUnits,
  type Usd,
  usdToNumber,
} from "@/domain/money";
import { VibedError } from "@/ports/vibed-cards";
import type {
  Candle,
  Holder,
  MarketTrade,
  Quote,
  TerminalToken,
  Timeframe,
  TradeRequest,
  VibedTerminal,
} from "@/ports/vibed-terminal";
import { createCaller } from "./http";
import { asObject, WireError } from "./wire";

type Options = {
  /** pk_term_…. Publishable, but we call from our server to see every trade. */
  terminalKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
};

type Json = Record<string, unknown>;

const num = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const text = (value: unknown) =>
  typeof value === "string" && value !== "" ? value : null;

function units(json: Json, key: string): bigint {
  const value = json[key];
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new WireError(`"${key}" is not a base-unit string`);
  }
  return BigInt(value);
}

export function parseToken(value: unknown): TerminalToken {
  const json = asObject(value, "token");
  const mint = text(json.mint);
  if (!mint) throw new WireError('"mint" is missing');
  const price = num(json.price);
  const liquidity = num(json.liquidity);
  const listedAt = Date.parse(text(json.listedAt) ?? "");
  return {
    mint,
    symbol: text(json.symbol) ?? "?",
    name: text(json.name) ?? text(json.symbol) ?? mint,
    logo: text(json.logo),
    decimals: num(json.decimals),
    price: price !== null && price >= 0 ? parsePrice(price) : null,
    liquidity:
      liquidity !== null && liquidity >= 0 ? parseUsd(liquidity) : null,
    change24h: num(json.change24h),
    mcap: num(json.mcap),
    volume24h: num(json.volume24h),
    holders: num(json.holders),
    trendingRank: num(json.trendingRank),
    stock: json.stock === true,
    listedAt: Number.isFinite(listedAt) ? listedAt : null,
    spark: Array.isArray(json.spark)
      ? json.spark.filter((point): point is number => num(point) !== null)
      : [],
  };
}

function parseTokens(value: unknown): TerminalToken[] {
  const json = asObject(value, "tokens");
  return Array.isArray(json.tokens) ? json.tokens.map(parseToken) : [];
}

function parseQuote(value: unknown): Quote {
  const json = asObject(value, "quote");
  return {
    amountIn: units(json, "amountIn"),
    amountOut: units(json, "amountOut"),
    minAmountOut: units(json, "minAmountOut"),
    feeOut: parseUsdUnits(String(units(json, "feeOut"))),
    partnerFee:
      typeof json.partnerFee === "string"
        ? parseUsdUnits(String(units(json, "partnerFee")))
        : (0n as Usd),
    route: Array.isArray(json.route)
      ? json.route.filter((hop): hop is string => typeof hop === "string")
      : [],
  };
}

function tradeBody(request: TradeRequest): Json {
  return request.side === "buy"
    ? {
        wallet: request.wallet,
        mint: request.mint,
        side: "buy",
        usd: usdToNumber(request.usd),
      }
    : {
        wallet: request.wallet,
        mint: request.mint,
        side: "sell",
        amount: request.amount.toString(),
      };
}

export function createVibedTerminal(options: Options): VibedTerminal {
  const call = createCaller({
    auth: { "x-vibed-key": options.terminalKey },
    fetch: options.fetch,
    baseUrl: options.baseUrl,
  });
  // Bound a single market GET, including reading the body. Never replay a
  // complete route, a sibling feed that already answered, or a signed POST.
  async function marketGet(path: string, patience = 3000) {
    for (let attempt = 0; ; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), patience);
      const started = Date.now();
      try {
        return await call(path, { signal: controller.signal });
      } catch (error) {
        // An unknown token is an answer, not an outage.
        if (error instanceof VibedError && error.status === 404) throw error;
        const why =
          error instanceof VibedError
            ? `HTTP ${error.status}`
            : controller.signal.aborted
              ? "timeout"
              : "no usable response";
        // The route only: a query can hold what a visitor typed.
        console.error(
          `[Vibed Terminal] GET ${path.split("?")[0]} attempt ${attempt + 1}: ${why} after ${Date.now() - started} ms`,
        );
        const transient =
          error instanceof VibedError
            ? [502, 503, 504].includes(error.status) &&
              error.retryAfter === null
            : controller.signal.aborted || error instanceof TypeError;
        if (attempt > 0 || !transient) throw error;
      } finally {
        clearTimeout(timer);
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  const post = (path: string, body: unknown) =>
    call(path, { method: "POST", body });
  const tokenPath = (mint: string) =>
    `/terminal/tokens/${encodeURIComponent(mint)}`;

  return {
    async config() {
      const json = asObject(await call("/terminal/config"), "config");
      return {
        name: text(json.name) ?? "Terminal",
        logoUrl: text(json.logo_url),
        accentColor: text(json.accent_color),
        feePpm: parseDecimal(num(json.fee_percent) ?? 0, 4),
        hostedUrl: text(json.hosted_url),
      };
    },
    async tokens() {
      // The slowest feed: good answers take up to 4 seconds. Pages show a kept
      // list meanwhile (src/server/market.ts), so patience costs nobody a wait.
      return parseTokens(await marketGet("/terminal/tokens", 5000));
    },
    async search(query: string) {
      return parseTokens(
        await marketGet(`/terminal/search?q=${encodeURIComponent(query)}`),
      );
    },
    async token(mint: string) {
      try {
        return parseToken(await marketGet(tokenPath(mint)));
      } catch (error) {
        if (error instanceof VibedError && error.status === 404) return null;
        throw error;
      }
    },
    async candles(mint: string, timeframe: Timeframe = "5m") {
      const json = asObject(
        await marketGet(`${tokenPath(mint)}/candles?tf=${timeframe}`),
        "candles",
      );
      const rows = json.candles;
      if (!Array.isArray(rows)) throw new WireError("candles is not a list");
      return rows.flatMap((row): Candle[] => {
        const c = row as Json;
        const [t, o, h, l, close] = [c.t, c.o, c.h, c.l, c.c].map(num);
        if (
          t === null ||
          o === null ||
          h === null ||
          l === null ||
          close === null
        ) {
          return [];
        }
        return [{ t, o, h, l, c: close, v: num(c.v) ?? 0 }];
      });
    },
    async trades(mint: string) {
      const json = asObject(
        await marketGet(`${tokenPath(mint)}/trades`),
        "trades",
      );
      const rows = json.trades;
      if (!Array.isArray(rows)) throw new WireError("trades is not a list");
      return rows.flatMap((row, index): MarketTrade[] => {
        const trade = row as Json;
        const [usd, amount] = [trade.usd, trade.amount].map(num);
        const { side } = trade;
        if (
          (side !== "buy" && side !== "sell") ||
          usd === null ||
          amount === null
        ) {
          return [];
        }
        const at = Date.parse(text(trade.at) ?? "");
        return [
          {
            id: text(trade.id) ?? text(trade.tx) ?? String(index),
            side,
            usd,
            amount,
            wallet: text(trade.wallet),
            at: Number.isNaN(at) ? null : at,
          },
        ];
      });
    },
    async holders(mint: string) {
      const json = asObject(
        await marketGet(`${tokenPath(mint)}/holders`),
        "holders",
      );
      const rows = json.holders;
      if (!Array.isArray(rows)) throw new WireError("holders is not a list");
      return rows.flatMap((row): Holder[] => {
        const wallet = text((row as Json).wallet);
        const percent = num((row as Json).pct);
        return wallet && percent !== null ? [{ wallet, percent }] : [];
      });
    },
    async quote(request: TradeRequest) {
      const json = asObject(
        await post("/terminal/quote", tradeBody(request)),
        "quote answer",
      );
      return parseQuote(json.quote);
    },
    async build(request: TradeRequest) {
      const json = asObject(
        await post("/terminal/build", tradeBody(request)),
        "build answer",
      );
      const transaction = text(json.transaction);
      const fingerprint = text(json.fingerprint);
      if (!transaction || !fingerprint) {
        throw new WireError(
          "The build answer has no transaction or fingerprint",
        );
      }
      const quote =
        typeof json.quote === "object" && json.quote !== null
          ? (json.quote as Json)
          : {};
      return {
        transaction,
        fingerprint,
        amountOut:
          typeof quote.amountOut === "string"
            ? units(quote, "amountOut")
            : null,
      };
    },
    async submit(input) {
      const json = asObject(
        await post("/terminal/submit", {
          wallet: input.wallet,
          mint: input.mint,
          signed_transaction: input.signedTransaction,
          fingerprint: input.fingerprint,
        }),
        "submit answer",
      );
      const signature = text(json.signature);
      if (!signature) throw new WireError("The submit answer has no signature");
      return { signature, recorded: json.recorded === true };
    },
  };
}
