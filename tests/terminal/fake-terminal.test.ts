import { beforeEach, describe, expect, it } from "vitest";
import { FakeChain } from "@/adapters/chain/fake";
import {
  FAKE_TOKENS,
  FakeTerminal,
  fakeSign,
} from "@/adapters/vibed/fake-terminal";
import { createVibedTerminal } from "@/adapters/vibed/terminal-http";
import {
  parsePrice,
  parseTokenDecimal,
  parseUsd,
  type TokenAmount,
} from "@/domain/money";
import { USDC } from "@/domain/tokens";
import { changeFor } from "@/ports/chain";
import type { TradeRequest, VibedTerminal } from "@/ports/vibed-terminal";

const WALLET = "Trader1111111111111111111111111111111111111";
const WIF = FAKE_TOKENS[0];

describe("the fake Vibed terminal", () => {
  let chain: FakeChain;
  let fake: FakeTerminal;
  let terminal: VibedTerminal;

  beforeEach(() => {
    chain = new FakeChain();
    fake = new FakeTerminal({ chain });
    terminal = createVibedTerminal({
      terminalKey: fake.terminalKey,
      fetch: fake.fetch,
    });
    chain.setBalance(WALLET, USDC.mint, parseUsd(1000));
  });

  async function trade(request: TradeRequest) {
    const built = await terminal.build(request);
    const { signature } = await terminal.submit({
      wallet: request.wallet,
      mint: request.mint,
      signedTransaction: fakeSign(built.transaction),
      fingerprint: built.fingerprint,
    });
    return { built, signature, status: await chain.transaction(signature) };
  }

  it("buys then sells, and the fill is read from the chain", async () => {
    const buy = await trade({
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(192),
    });
    if (buy.status.status !== "confirmed") throw new Error("buy not confirmed");
    const bought = changeFor(buy.status.changes, WALLET, WIF.mint);
    // 192 USDC less the 0.7% fee, at 1.92 a token.
    expect(bought).toBe(parseTokenDecimal("99.3", 6));
    expect(changeFor(buy.status.changes, WALLET, USDC.mint)).toBe(
      -parseUsd(192),
    );
    expect(await chain.tokenBalance(WALLET, WIF.mint)).toBe(bought);

    fake.setPrice(WIF.mint, "3.84");
    const sell = await trade({
      wallet: WALLET,
      mint: WIF.mint,
      side: "sell",
      amount: bought as TokenAmount,
    });
    if (sell.status.status !== "confirmed")
      throw new Error("sell not confirmed");
    expect(changeFor(sell.status.changes, WALLET, WIF.mint)).toBe(-bought);
    const proceeds = changeFor(sell.status.changes, WALLET, USDC.mint);
    // 99.3 tokens at 3.84 is 381.312, less the 0.7% fee rounded up.
    expect(proceeds).toBe(parseUsd("378.642816"));
    expect(await chain.tokenBalance(WALLET, WIF.mint)).toBe(0n);
    expect(await chain.tokenBalance(WALLET, USDC.mint)).toBe(
      parseUsd(1000) - parseUsd(192) + proceeds,
    );
  });

  it("fills at the price of the moment, not the quoted one", async () => {
    const request: TradeRequest = {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100),
    };
    const quote = await terminal.quote(request);
    const built = await terminal.build(request);
    expect(built.amountOut).toBe(quote.amountOut);

    fake.setPrice(WIF.mint, "2.00");
    const { signature } = await terminal.submit({
      wallet: WALLET,
      mint: WIF.mint,
      signedTransaction: fakeSign(built.transaction),
      fingerprint: built.fingerprint,
    });
    const status = await chain.transaction(signature);
    if (status.status !== "confirmed") throw new Error("not confirmed");
    const filled = changeFor(status.changes, WALLET, WIF.mint);
    expect(filled).toBeLessThan(quote.amountOut);
    expect(filled).toBe(parseTokenDecimal("49.65", 6));
  });

  it("quotes a buy with the fee stated in USDC", async () => {
    const quote = await terminal.quote({
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100),
    });
    expect(quote.amountIn).toBe(parseUsd(100));
    expect(quote.feeOut).toBe(parseUsd(0.7));
    expect(quote.partnerFee).toBe(parseUsd(0.5));
    expect(quote.minAmountOut).toBeLessThan(quote.amountOut);
    expect(quote.route).toEqual(["FakeSwap"]);
  });

  it("refuses a transaction that was changed after build", async () => {
    const request: TradeRequest = {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100),
    };
    const built = await terminal.build(request);
    await expect(
      terminal.submit({
        wallet: WALLET,
        mint: WIF.mint,
        signedTransaction: `tampered${built.transaction}.signed`,
        fingerprint: built.fingerprint,
      }),
    ).rejects.toMatchObject({ status: 400, code: "TRANSACTION_MISMATCH" });
    await expect(
      terminal.submit({
        wallet: WALLET,
        mint: WIF.mint,
        signedTransaction: fakeSign(built.transaction),
        fingerprint: "fp_unknown",
      }),
    ).rejects.toMatchObject({ code: "BAD_FINGERPRINT" });
  });

  it("uses a fingerprint once", async () => {
    const request: TradeRequest = {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100),
    };
    const built = await terminal.build(request);
    const input = {
      wallet: WALLET,
      mint: WIF.mint,
      signedTransaction: fakeSign(built.transaction),
      fingerprint: built.fingerprint,
    };
    await terminal.submit(input);
    await expect(terminal.submit(input)).rejects.toMatchObject({
      code: "BAD_FINGERPRINT",
    });
  });

  it("fails on chain when the wallet can't pay, and moves nothing", async () => {
    chain.setBalance(WALLET, USDC.mint, parseUsd(50));
    const { status } = await trade({
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100),
    });
    expect(status).toEqual({ status: "failed", error: "insufficient funds" });
    expect(await chain.tokenBalance(WALLET, USDC.mint)).toBe(parseUsd(50));
  });

  it("can land a failed trade or one the chain has not seen yet", async () => {
    const request: TradeRequest = {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100),
    };
    fake.failNextTrade("slippage exceeded");
    expect((await trade(request)).status).toEqual({
      status: "failed",
      error: "slippage exceeded",
    });
    fake.delayNextTrade();
    expect((await trade(request)).status).toEqual({ status: "pending" });
  });

  it("lists tokens with a price and liquidity a test can set", async () => {
    fake.setPrice(WIF.mint, "2.5");
    fake.setLiquidity(WIF.mint, 49_999);
    const tokens = await terminal.tokens();
    expect(tokens.length).toBe(FAKE_TOKENS.length);
    expect(tokens[0]).toMatchObject({
      mint: WIF.mint,
      symbol: "WIF",
      decimals: 6,
      price: parsePrice("2.5"),
      liquidity: parseUsd(49_999),
      trendingRank: 1,
    });
    expect(tokens[0].spark.length).toBeGreaterThan(1);
  });

  it("reads one token, and answers null for an unknown mint", async () => {
    const token = await terminal.token(WIF.mint);
    expect(token).toMatchObject({ symbol: "WIF", price: parsePrice("1.92") });
    expect(await terminal.token("Unknown111")).toBeNull();
  });

  it("searches by symbol, name and address", async () => {
    expect((await terminal.search("wif")).map((t) => t.symbol)).toEqual([
      "WIF",
    ]);
    expect((await terminal.search("Jupiter")).map((t) => t.symbol)).toEqual([
      "JUP",
    ]);
    expect((await terminal.search(WIF.mint)).map((t) => t.symbol)).toEqual([
      "WIF",
    ]);
    expect((await terminal.search("wif"))[0].decimals).toBeNull();
    await expect(terminal.search("w")).rejects.toMatchObject({ status: 400 });
  });

  it("returns candles oldest first that end at the current price", async () => {
    const candles = await terminal.candles(WIF.mint, "1h");
    expect(candles.length).toBeGreaterThan(10);
    expect(candles.at(-1)?.c).toBeCloseTo(1.92, 10);
    for (let i = 1; i < candles.length; i++) {
      expect(candles[i].t).toBeGreaterThan(candles[i - 1].t);
      expect(candles[i].h).toBeGreaterThanOrEqual(candles[i].l);
    }
    expect(await terminal.candles(WIF.mint, "1h")).toEqual(candles);
  });

  it("reads the latest trades and the top holders", async () => {
    const trades = await terminal.trades(WIF.mint);
    expect(trades.length).toBeGreaterThan(5);
    for (let i = 1; i < trades.length; i++) {
      expect(trades[i].at).toBeLessThan(trades[i - 1].at ?? 0);
    }
    const holders = await terminal.holders(WIF.mint);
    for (let i = 1; i < holders.length; i++) {
      expect(holders[i].percent).toBeLessThan(holders[i - 1].percent);
    }
  });

  it("reads the documented trade and leaves out rows it can't", async () => {
    const answer = (body: unknown) =>
      createVibedTerminal({
        terminalKey: "pk_term_x",
        fetch: async () => Response.json(body),
      });
    const good = {
      id: "a",
      side: "buy",
      usd: 120.5,
      amount: 5_700_000,
      price: 0.000021,
      wallet: "W",
      tx: "T",
      at: "2026-12-15T12:00:00Z",
    };
    expect(
      await answer({
        trades: [good, { ...good, side: "burn" }, { ...good, usd: null }],
      }).trades("m"),
    ).toEqual([
      {
        id: "a",
        side: "buy",
        usd: 120.5,
        amount: 5_700_000,
        wallet: "W",
        at: Date.parse("2026-12-15T12:00:00Z"),
      },
    ]);
    expect(
      await answer({
        holders: [{ wallet: "W", amount: 1, pct: 2.4 }, { amount: 1 }],
      }).holders("m"),
    ).toEqual([{ wallet: "W", percent: 2.4 }]);
  });

  it("reads the terminal's name and fee", async () => {
    expect(await terminal.config()).toMatchObject({
      name: "Realized (fake)",
      feePpm: 7_000n,
    });
  });

  it("rejects a wrong terminal key", async () => {
    const wrong = createVibedTerminal({
      terminalKey: "pk_term_wrong",
      fetch: fake.fetch,
    });
    await expect(wrong.tokens()).rejects.toMatchObject({ status: 401 });
  });

  it("sends the publishable key and the documented body", async () => {
    const calls: Request[] = [];
    const spy = createVibedTerminal({
      terminalKey: fake.terminalKey,
      fetch: async (input, init) => {
        calls.push(new Request(input, init));
        return fake.fetch(input, init);
      },
    });
    await spy.quote({
      wallet: WALLET,
      mint: WIF.mint,
      side: "sell",
      amount: 5_000_000n as TokenAmount,
    });
    expect(calls[0].url).toBe("https://vibed.cards/api/v1/terminal/quote");
    expect(calls[0].headers.get("x-vibed-key")).toBe(fake.terminalKey);
    expect(calls[0].headers.get("Authorization")).toBeNull();
    expect(await calls[0].json()).toEqual({
      wallet: WALLET,
      mint: WIF.mint,
      side: "sell",
      amount: "5000000",
    });
  });
});
