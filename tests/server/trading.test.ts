import { beforeEach, describe, expect, it } from "vitest";
import { MINUTE } from "@/adapters/clock";
import { FAKE_TOKENS, fakeSign } from "@/adapters/vibed/fake-terminal";
import { parseTokenDecimal, parseUsd, type TokenAmount } from "@/domain/money";
import { USDC } from "@/domain/tokens";
import type { Session } from "@/server/auth";
import {
  buildTrade,
  portfolio,
  quoteTrade,
  settleSubmission,
  submitTrade,
  type TradeInput,
  tokenCandles,
  tokenMarket,
} from "@/server/trading";
import { addUser, one, WALLET, type World, world } from "./helpers";

const WIF = FAKE_TOKENS[0];
const THIN = FAKE_TOKENS[4];

describe("trading", () => {
  let w: World;
  let session: Session;

  beforeEach(async () => {
    w = await world();
    session = { userId: await addUser(w.db), wallet: WALLET, expiresAt: 0 };
    w.chain.setBalance(WALLET, USDC.mint, parseUsd(1000));
  });

  async function trade(input: TradeInput) {
    const built = await buildTrade(w, session, input);
    return submitTrade(w, session, {
      mint: input.mint,
      fingerprint: built.fingerprint,
      signedTransaction: fakeSign(built.transaction),
    });
  }
  const buy = (usd: number, mint = WIF.mint) =>
    trade({ wallet: WALLET, mint, side: "buy", usd: parseUsd(usd).toString() });
  const sell = (amount: bigint, mint = WIF.mint) =>
    trade({ wallet: WALLET, mint, side: "sell", amount: amount.toString() });
  const position = () =>
    one<{ known_qty: string; known_cost: string }>(
      w.db,
      "SELECT known_qty, known_cost FROM positions WHERE wallet = $1 AND mint = $2",
      [WALLET, WIF.mint],
    );

  it("stores the fill, not the quote, when the price moves before submit", async () => {
    const input: TradeInput = {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100).toString(),
    };
    const quote = await quoteTrade(w, session, input);
    const built = await buildTrade(w, session, input);
    expect(built.amountOut).toBe(quote.amountOut);
    // 100 less 0.7% is 99.30, at 1.92 a token.
    expect(quote.amountOut).toBe(parseTokenDecimal("51.71875", 6));

    w.market.setPrice(WIF.mint, "2.00");
    const result = await submitTrade(w, session, {
      mint: WIF.mint,
      fingerprint: built.fingerprint,
      signedTransaction: fakeSign(built.transaction),
    });
    if (result.status !== "settled") throw new Error(result.status);
    const filled = parseTokenDecimal("49.65", 6);
    expect(result.trade.tokenAmount).toBe(filled);
    expect(result.trade.tokenAmount).not.toBe(quote.amountOut);

    const stored = await one<Record<string, unknown>>(
      w.db,
      "SELECT side, token_amount, usdc_amount, signature, known_qty, realized_profit FROM trades",
    );
    expect(stored).toEqual({
      side: "buy",
      token_amount: filled.toString(),
      usdc_amount: parseUsd(100).toString(),
      signature: result.trade.signature,
      known_qty: "0",
      realized_profit: "0",
    });
    expect(await position()).toEqual({
      known_qty: filled.toString(),
      known_cost: parseUsd(100).toString(),
    });
    expect(await w.chain.tokenBalance(WALLET, WIF.mint)).toBe(filled);
  });

  it("realizes profit on a sell from the average cost of our own buys", async () => {
    await buy(192); // 99.3 tokens for 192
    w.market.setPrice(WIF.mint, "3.84");
    const result = await sell(parseTokenDecimal("49.65", 6));
    if (result.status !== "settled") throw new Error(result.status);
    // Half the position: cost 96. Proceeds 190.656 less 0.7% rounded up.
    expect(result.trade).toMatchObject({
      side: "sell",
      tokenAmount: parseTokenDecimal("49.65", 6),
      usdcAmount: parseUsd("189.321408"),
      knownQty: parseTokenDecimal("49.65", 6),
      knownCost: parseUsd(96),
      realizedProfit: parseUsd("93.321408"),
      eligible: true,
    });
    expect(await position()).toEqual({
      known_qty: parseTokenDecimal("49.65", 6).toString(),
      known_cost: parseUsd(96).toString(),
    });
  });

  it("gives tokens that came from elsewhere no profit", async () => {
    w.chain.setBalance(WALLET, WIF.mint, parseTokenDecimal("100", 6));
    const result = await sell(parseTokenDecimal("100", 6));
    if (result.status !== "settled") throw new Error(result.status);
    expect(result.trade.usdcAmount).toBeGreaterThan(0n);
    expect(result.trade.realizedProfit).toBe(0n);
    expect(result.trade.knownQty).toBe(0n);
  });

  it("clamps the known quantity to the balance before a sell", async () => {
    await buy(192); // 99.3 tokens, cost 192
    // 79.3 tokens leave the wallet some other way. 20 remain.
    w.chain.setBalance(WALLET, WIF.mint, parseTokenDecimal("20", 6));
    const result = await sell(parseTokenDecimal("20", 6));
    if (result.status !== "settled") throw new Error(result.status);
    // Cost of 20 of 99.3 tokens: 192 × 20 / 99.3, rounded up.
    expect(result.trade.knownQty).toBe(parseTokenDecimal("20", 6));
    expect(result.trade.knownCost).toBe(38_670_695n);
    expect(await position()).toEqual({ known_qty: "0", known_cost: "0" });
  });

  it("marks a sell of a thin-liquidity token as not eligible", async () => {
    await buy(10, THIN.mint);
    w.market.setPrice(THIN.mint, "0.008");
    const balance = await w.chain.tokenBalance(WALLET, THIN.mint);
    const result = await sell(balance, THIN.mint);
    if (result.status !== "settled") throw new Error(result.status);
    expect(result.trade.realizedProfit).toBeGreaterThan(0n);
    expect(result.trade.eligible).toBe(false);
    expect(result.trade.liquidity).toBe(parseUsd(1800));
  });

  it("records a trade that failed on chain and stores no trade", async () => {
    w.market.failNextTrade("slippage exceeded");
    const result = await buy(100);
    expect(result).toMatchObject({
      status: "failed",
      error: "slippage exceeded",
    });
    expect(await w.db.query("SELECT id FROM trades")).toEqual([]);
    expect(await w.db.query("SELECT state, error FROM submissions")).toEqual([
      { state: "failed", error: "slippage exceeded" },
    ]);
  });

  it("settles a trade the chain confirms later, once", async () => {
    w.market.delayNextTrade();
    const pending = await buy(100);
    expect(pending.status).toBe("pending");
    expect(await w.db.query("SELECT id FROM trades")).toEqual([]);

    w.chain.confirm(
      [
        { owner: WALLET, mint: USDC.mint, delta: -parseUsd(100) },
        { owner: WALLET, mint: WIF.mint, delta: 50_000_000n },
      ],
      pending.signature,
    );
    const first = await settleSubmission(w, pending.signature);
    const second = await settleSubmission(w, pending.signature);
    if (first.status !== "settled" || second.status !== "settled")
      throw new Error("not settled");
    expect(second.trade).toEqual(first.trade);
    expect(await w.db.query("SELECT id FROM trades")).toHaveLength(1);
    expect(await position()).toEqual({
      known_qty: "50000000",
      known_cost: parseUsd(100).toString(),
    });
  });

  it("gives up on a trade the chain never confirms", async () => {
    w.market.delayNextTrade();
    const pending = await buy(100);
    w.clock.advance(4 * MINUTE);
    expect(await settleSubmission(w, pending.signature)).toMatchObject({
      status: "failed",
      error: "not_confirmed",
    });
  });

  it("refuses a confirmed transaction that is not a swap of the token", async () => {
    w.market.delayNextTrade();
    const pending = await buy(100);
    // Tokens arrive, but the wallet paid nothing: a transfer, not a buy.
    w.chain.confirm(
      [{ owner: WALLET, mint: WIF.mint, delta: 50_000_000n }],
      pending.signature,
    );
    expect(await settleSubmission(w, pending.signature)).toMatchObject({
      status: "failed",
      error: "not_a_swap",
    });
    expect(await w.db.query("SELECT id FROM trades")).toEqual([]);
  });

  it("refuses to act for a wallet that is not the session's", async () => {
    const other = {
      ...session,
      wallet: "Other11111111111111111111111111111111111111",
    };
    const input: TradeInput = {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100).toString(),
    };
    await expect(quoteTrade(w, other, input)).rejects.toMatchObject({
      status: 403,
    });
    await expect(buildTrade(w, other, input)).rejects.toMatchObject({
      status: 403,
    });
  });

  it("refuses bad amounts, unknown tokens and a sell above the balance", async () => {
    const base = { wallet: WALLET, mint: WIF.mint };
    for (const input of [
      { ...base, side: "buy", usd: "0" },
      { ...base, side: "buy", usd: "999" },
      { ...base, side: "buy", usd: "abc" },
      { ...base, side: "buy", usd: parseUsd(10_001).toString() },
      { ...base, side: "sell", amount: "0" },
      { ...base, side: "sell", amount: "-5" },
      { ...base, side: "hold", amount: "5" },
    ]) {
      await expect(
        buildTrade(w, session, input as never),
        JSON.stringify(input),
      ).rejects.toMatchObject({
        status: 400,
      });
    }
    await expect(
      buildTrade(w, session, {
        ...base,
        mint: "Unknown1111",
        side: "buy",
        usd: parseUsd(5).toString(),
      }),
    ).rejects.toMatchObject({ status: 404, code: "unknown_token" });
    await expect(sell(5n)).rejects.toMatchObject({
      status: 400,
      code: "insufficient_balance",
    });
    await expect(buy(5000)).rejects.toMatchObject({
      status: 400,
      code: "insufficient_balance",
    });
  });

  it("shows the portfolio: balances, average cost and value at the current price", async () => {
    await buy(192);
    w.market.setPrice(WIF.mint, "3.84");
    const view = await portfolio(w, session);
    expect(view.usdc).toBe(parseUsd(808));
    expect(view.positions).toHaveLength(1);
    expect(view.positions[0]).toMatchObject({
      mint: WIF.mint,
      symbol: "WIF",
      decimals: 6,
      balance: parseTokenDecimal("99.3", 6) as TokenAmount,
      knownQty: parseTokenDecimal("99.3", 6),
      knownCost: parseUsd(192),
      value: parseUsd("381.312"),
      unrealized: parseUsd("189.312"),
    });
    expect(view.trades).toHaveLength(1);
  });

  it("returns the market's trades and holders of a known token", async () => {
    const market = await tokenMarket(w, WIF.mint);
    expect(market.trades.length).toBeGreaterThan(0);
    expect(market.holders.length).toBeGreaterThan(0);
    await expect(
      tokenMarket(w, "NotAToken1111111111111111111111111111111111"),
    ).rejects.toMatchObject({ status: 404, code: "unknown_token" });
  });

  it("returns candles, and answers 404 for a token the terminal does not know", async () => {
    const candles = await tokenCandles(w, WIF.mint, "5m");
    expect(candles.length).toBeGreaterThan(0);
    await expect(
      tokenCandles(w, "NotAToken1111111111111111111111111111111111", "5m"),
    ).rejects.toMatchObject({ status: 404, code: "unknown_token" });
    await expect(tokenCandles(w, WIF.mint, "7m")).rejects.toMatchObject({
      status: 400,
      code: "bad_timeframe",
    });
  });
});
