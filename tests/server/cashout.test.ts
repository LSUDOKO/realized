import { beforeEach, describe, expect, it, vi } from "vitest";
import { HOUR, MINUTE } from "@/adapters/clock";
import { FAKE_TOKENS, fakeSign } from "@/adapters/vibed/fake-terminal";
import { parseTokenDecimal, parseUsd } from "@/domain/money";
import { USDC } from "@/domain/tokens";
import type { Session } from "@/server/auth";
import {
  cardTransactions,
  freezeCard,
  myCard,
  revealCard,
  unfreezeCard,
} from "@/server/cards";
import {
  abandonSweep,
  cashOutQuote,
  closeStaleSweeps,
  keepSweep,
  listSales,
  listSweeps,
  payForSweep,
  rebuildSweepSell,
  recordTransfer,
  refreshSweep,
  sellSweep,
  startSweep,
  startSweepFromSale,
} from "@/server/cashout";
import { buildTrade, submitTrade } from "@/server/trading";
import { applyPayment } from "@/server/webhook";
import { addUser, one, sendUsdc, WALLET, type World, world } from "./helpers";

const WIF = FAKE_TOKENS[0];
const PHONE = "+14155550100";
const SIGNATURE = "5".repeat(64);

describe("cash-out", () => {
  let w: World;
  let session: Session;

  beforeEach(async () => {
    w = await world();
    session = { userId: await addUser(w.db), wallet: WALLET, expiresAt: 0 };
    w.chain.setBalance(WALLET, USDC.mint, parseUsd(1000));
    // Buy 99.3 WIF for 192, then the price doubles.
    const built = await buildTrade(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(192).toString(),
    });
    await submitTrade(w, session, {
      mint: WIF.mint,
      fingerprint: built.fingerprint,
      signedTransaction: fakeSign(built.transaction),
    });
    w.market.setPrice(WIF.mint, "3.84");
  });

  /** Sells the whole position through a sweep. Proceeds 378.642816, profit 186.642816. */
  async function sold(amount = parseTokenDecimal("99.3", 6)) {
    const started = await startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: amount.toString(),
    });
    const { sweep } = await sellSweep(w, session, {
      sweepId: started.sweep.id,
      fingerprint: started.fingerprint,
      signedTransaction: fakeSign(started.transaction),
    });
    return sweep;
  }
  const cardRow = () =>
    one<{
      id: string;
      state: string;
      vibed_card_id: string | null;
      last4: string | null;
    }>(
      w.db,
      "SELECT id, state, vibed_card_id, last4 FROM cards ORDER BY created_at DESC",
    );

  it("on a test Cards key, sells and keeps the USDC but creates no payment", async () => {
    const sweep = await sold();
    const site = { ...w, config: { ...w.config, sandbox: true } };
    const createPayment = vi.spyOn(w.cards, "createPayment");
    const input = {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    };
    await expect(payForSweep(site, session, input)).rejects.toMatchObject({
      status: 409,
      code: "sandbox_payments",
    });
    expect(createPayment).not.toHaveBeenCalled();
    expect((await keepSweep(site, session, sweep.id)).state).toBe("kept");
  });

  it("on a test Cards key, never shows an address a payment already has", async () => {
    const sweep = await sold();
    const input = {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    };
    expect((await payForSweep(w, session, input)).payAddress).toBeTruthy();
    const site = { ...w, config: { ...w.config, sandbox: true } };
    await expect(payForSweep(site, session, input)).rejects.toMatchObject({
      code: "sandbox_payments",
    });
    const seen = await refreshSweep(site, session, sweep.id);
    expect(seen).toMatchObject({ state: "paying", payAddress: null });
    expect(seen.pay).toBeUndefined();
    expect((await listSweeps(site, session))[0].payAddress).toBeNull();
  });

  it("walks the whole path: sell, pay, load, switch on, spend", async () => {
    const started = await startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: parseTokenDecimal("99.3", 6).toString(),
    });
    expect(started.sweep.state).toBe("quoted");

    const { settlement, sweep } = await sellSweep(w, session, {
      sweepId: started.sweep.id,
      fingerprint: started.fingerprint,
      signedTransaction: fakeSign(started.transaction),
    });
    expect(settlement.status).toBe("settled");
    expect(sweep).toMatchObject({
      state: "sold",
      soldProceeds: parseUsd("378.642816"),
      realizedProfit: parseUsd("186.642816"),
    });

    const quote = await cashOutQuote(w, session, sweep.id);
    expect(quote).toMatchObject({
      first: true,
      cardType: "standard",
      minLoad: parseUsd(10),
    });
    expect(quote.maxLoad).not.toBeNull();
    expect(quote.maxCost as bigint).toBeLessThanOrEqual(parseUsd("378.642816"));
    // A first load can order either card, so both are priced.
    expect(quote.options.standard?.minLoad).toBe(parseUsd(10));
    expect(quote.options.online?.minLoad).toBe(parseUsd(5));
    expect(quote.options.online?.maxLoad as bigint).toBeGreaterThan(
      quote.options.standard?.maxLoad as bigint,
    );

    const paying = await payForSweep(w, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(200).toString(),
      phone: PHONE,
    });
    expect(paying).toMatchObject({
      state: "paying",
      paymentPurpose: "card",
      loadAmount: parseUsd(200),
    });
    expect(paying.payAmount as bigint).toBeGreaterThan(parseUsd(200));
    expect(paying.payAddress).toBeTruthy();
    expect(paying.pay?.solanaPayUrl).toContain("solana:");
    expect((await cardRow()).state).toBe("ordering");

    const loading = await recordTransfer(w, session, {
      sweepId: sweep.id,
      signature: SIGNATURE,
    });
    expect(loading).toMatchObject({
      state: "loading",
      paySignature: SIGNATURE,
    });

    const payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps",
    );
    await w.sandbox.payPayment(payment.payment_id);
    await w.deliver();
    const loaded = await refreshSweep(w, session, sweep.id);
    expect(loaded).toMatchObject({
      state: "loaded",
      loadedAmount: parseUsd(200),
    });

    expect((await myCard(w, session))?.state).toBe("activating");
    await expect(revealCard(w, session)).rejects.toMatchObject({
      status: 409,
      code: "no_card",
    });
    w.clock.advance(31_000);
    const card = await myCard(w, session);
    expect(card).toMatchObject({ state: "active", balance: parseUsd(200) });
    expect(card?.funding).toEqual([
      {
        amount: parseUsd(200),
        remaining: parseUsd(200),
        profit: expect.any(BigInt),
      },
    ]);
    expect(card?.last4).toMatch(/^\w{4}$/);

    const vibedCardId = (await cardRow()).vibed_card_id as string;
    await w.sandbox.simulateTransaction(vibedCardId, {
      amount: parseUsd(50),
      merchant: "CORNER MARKET",
      outcome: "approved",
    });
    expect((await myCard(w, session))?.funding).toBeNull();
    await w.deliver();
    expect((await myCard(w, session))?.funding?.[0].remaining).toEqual(
      parseUsd(150),
    );
    // profit_share = 186.642816 / 378.642816. On 50 dollars that is 24.646290.
    expect(
      await one(w.db, "SELECT amount, spent_profit FROM card_transactions"),
    ).toEqual({
      amount: parseUsd(50).toString(),
      spent_profit: "24646290",
    });

    // The card's own list, read live from Vibed: newest first, declines included.
    await w.sandbox.simulateTransaction(vibedCardId, {
      amount: parseUsd(900),
      merchant: "BIG TICKET",
      outcome: "declined",
    });
    await w.deliver();
    const list = await cardTransactions(w, session);
    expect(list.stale).toBe(false);
    expect(list.transactions).toHaveLength(2);
    expect(list.transactions[0]).toMatchObject({
      description: "BIG TICKET",
      amount: -parseUsd(900),
      declined: true,
    });
    expect(list.transactions[1]).toMatchObject({
      description: "CORNER MARKET",
      amount: -parseUsd(50),
      declined: false,
      spentProfit: 24646290n,
    });
    expect(list.transactions[0].spentProfit).toBeNull();
  });

  it("reaches loaded by polling when no webhook arrives", async () => {
    const sweep = await sold();
    await payForSweep(w, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    const payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps",
    );
    w.vibed.onWebhook(async () => {});
    await w.sandbox.payPayment(payment.payment_id);
    await w.vibed.deliverWebhooks();
    expect((await refreshSweep(w, session, sweep.id)).state).toBe("loaded");
    expect(await w.db.query("SELECT id FROM loads")).toHaveLength(1);
    expect((await cardRow()).state).toBe("activating");
    // The late webhook then changes nothing.
    expect((await refreshSweep(w, session, sweep.id)).state).toBe("loaded");
    expect(await w.db.query("SELECT id FROM loads")).toHaveLength(1);
  });

  it("shows a held payment as loading", async () => {
    const sweep = await sold();
    await payForSweep(w, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    const payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps",
    );
    w.vibed.holdPayment(payment.payment_id);
    expect((await refreshSweep(w, session, sweep.id)).state).toBe("loading");
  });

  it("gives the same payment when asked twice, and resumes a paying sweep", async () => {
    const sweep = await sold();
    const input = {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    };
    const first = await payForSweep(w, session, input);
    const second = await payForSweep(w, session, input);
    expect(second.payAddress).toBe(first.payAddress);
    expect(second.payAmount).toBe(first.payAmount);
    expect(await w.db.query("SELECT id FROM cards")).toHaveLength(1);
    const resumed = await refreshSweep(w, session, sweep.id);
    expect(resumed.state).toBe("paying");
    expect(resumed.pay?.checkoutUrl).toBeTruthy();
    expect((await listSweeps(w, session)).map((s) => s.state)).toEqual([
      "paying",
    ]);
  });

  it("tops up the same card on a second cash-out", async () => {
    const half = parseTokenDecimal("49.65", 6);
    const first = await sold(half);
    await payForSweep(w, session, {
      sweepId: first.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    let payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps WHERE id = $1",
      [first.id],
    );
    await w.sandbox.payPayment(payment.payment_id);
    await w.deliver();
    w.clock.advance(31_000);
    await myCard(w, session);

    const second = await sold(half);
    const again = await cashOutQuote(w, session, second.id);
    expect(again.first).toBe(false);
    expect(Object.keys(again.options)).toEqual(["standard"]);
    const paying = await payForSweep(w, session, {
      sweepId: second.id,
      loadAmount: parseUsd(50).toString(),
    });
    expect(paying.paymentPurpose).toBe("topup");
    payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps WHERE id = $1",
      [second.id],
    );
    await w.sandbox.payPayment(payment.payment_id);
    await w.deliver();
    expect(await w.db.query("SELECT id FROM cards")).toHaveLength(1);
    expect(await w.db.query("SELECT id FROM loads")).toHaveLength(2);
    expect((await myCard(w, session))?.balance).toBe(parseUsd(150));
  });

  it("failure: abandoned after the sell. The USDC is kept and nothing is loaded", async () => {
    const sweep = await sold();
    expect(await closeStaleSweeps(w)).toBe(0);
    w.clock.advance(25 * HOUR);
    expect(await closeStaleSweeps(w)).toBe(1);
    expect(await refreshSweep(w, session, sweep.id)).toMatchObject({
      state: "kept",
      failure: "left_unfinished",
    });
    expect(await w.db.query("SELECT id FROM loads")).toEqual([]);
    expect(await w.db.query("SELECT id FROM cards")).toEqual([]);
    await expect(
      payForSweep(w, session, {
        sweepId: sweep.id,
        loadAmount: parseUsd(100).toString(),
        phone: PHONE,
      }),
    ).rejects.toMatchObject({ status: 409, code: "wrong_state" });
  });

  it("lets the trader keep the USDC on purpose", async () => {
    const sweep = await sold();
    expect((await keepSweep(w, session, sweep.id)).state).toBe("kept");
  });

  it("failure: expired. The sweep expires and a new first card can be ordered", async () => {
    const sweep = await sold(parseTokenDecimal("49.65", 6));
    await payForSweep(w, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    w.clock.advance(25 * HOUR);
    expect(await refreshSweep(w, session, sweep.id)).toMatchObject({
      state: "expired",
    });
    expect((await cardRow()).state).toBe("failed");
    expect(await myCard(w, session)).toMatchObject({ state: "failed" });

    const again = await sold(parseTokenDecimal("49.65", 6));
    const paying = await payForSweep(w, session, {
      sweepId: again.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    expect(paying.paymentPurpose).toBe("card");
  });

  it("failure: underpaid. Nothing is loaded", async () => {
    const sweep = await sold();
    await payForSweep(w, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    const payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps",
    );
    w.vibed.underpay(payment.payment_id, parseUsd(20));
    await w.deliver();
    expect(await refreshSweep(w, session, sweep.id)).toMatchObject({
      state: "underpaid",
    });
    expect(await w.db.query("SELECT id FROM loads")).toEqual([]);
  });

  it("failure: card cancelled. The card and its loaded sweep fail", async () => {
    const sweep = await sold();
    await payForSweep(w, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    const payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps",
    );
    await w.sandbox.payPayment(payment.payment_id);
    await w.deliver();
    w.vibed.neverActivate((await cardRow()).vibed_card_id as string);
    w.clock.advance(11 * MINUTE);
    // Found by polling: the webhooks are dropped.
    w.vibed.onWebhook(async () => {});
    await w.vibed.deliverWebhooks();
    expect(await myCard(w, session)).toMatchObject({ state: "failed" });
    expect(await refreshSweep(w, session, sweep.id)).toMatchObject({
      state: "failed",
      failure: "card_cancelled",
    });
  });

  it("failure: the sell fails on chain. The sweep is abandoned", async () => {
    const started = await startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: parseTokenDecimal("99.3", 6).toString(),
    });
    w.market.failNextTrade("slippage exceeded");
    const { settlement, sweep } = await sellSweep(w, session, {
      sweepId: started.sweep.id,
      fingerprint: started.fingerprint,
      signedTransaction: fakeSign(started.transaction),
    });
    expect(settlement.status).toBe("failed");
    expect(sweep).toMatchObject({
      state: "abandoned",
      failure: "sell_slippage exceeded",
    });
  });

  it("rebuilds the sell for an unsold sweep, and closes one nobody signs", async () => {
    const started = await startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: parseTokenDecimal("10", 6).toString(),
    });
    const rebuilt = await rebuildSweepSell(w, session, started.sweep.id);
    expect(rebuilt.fingerprint).not.toBe(started.fingerprint);
    w.clock.advance(31 * MINUTE);
    expect(await closeStaleSweeps(w)).toBe(1);
    expect((await refreshSweep(w, session, started.sweep.id)).state).toBe(
      "abandoned",
    );
    const other = await startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: parseTokenDecimal("10", 6).toString(),
    });
    expect((await abandonSweep(w, session, other.sweep.id)).state).toBe(
      "abandoned",
    );
  });

  it("refuses a bad load, a missing phone and a second first-card order", async () => {
    const sweep = await sold(parseTokenDecimal("49.65", 6));
    const pay = (loadAmount: string, phone?: string) =>
      payForSweep(w, session, { sweepId: sweep.id, loadAmount, phone });
    await expect(pay(parseUsd(5).toString(), PHONE)).rejects.toMatchObject({
      code: "bad_amount",
    });
    await expect(pay(parseUsd(5000).toString(), PHONE)).rejects.toMatchObject({
      code: "bad_amount",
    });
    await expect(pay("12.5", PHONE)).rejects.toMatchObject({
      code: "bad_amount",
    });
    await expect(pay(parseUsd(50).toString())).rejects.toMatchObject({
      code: "bad_phone",
    });
    await expect(
      pay(parseUsd(50).toString(), "555-0100"),
    ).rejects.toMatchObject({ code: "bad_phone" });
    await pay(parseUsd(50).toString(), PHONE);

    const second = await sold(parseTokenDecimal("49.65", 6));
    await expect(
      payForSweep(w, session, {
        sweepId: second.id,
        loadAmount: parseUsd(50).toString(),
        phone: PHONE,
      }),
    ).rejects.toMatchObject({ status: 409, code: "card_ordering" });
  });

  it("keeps the phone number out of our database", async () => {
    const sweep = await sold();
    await payForSweep(w, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    const tables = await w.db.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
    for (const { tablename } of tables) {
      const rows = await w.db.query(`SELECT * FROM "${tablename}"`);
      expect(JSON.stringify(rows), tablename).not.toContain("4155550100");
    }
  });

  it("hides another trader's sweep", async () => {
    const sweep = await sold();
    const stranger: Session = {
      userId: await addUser(
        w.db,
        "Other11111111111111111111111111111111111111",
      ),
      wallet: "Other11111111111111111111111111111111111111",
      expiresAt: 0,
    };
    await expect(refreshSweep(w, stranger, sweep.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(keepSweep(w, stranger, sweep.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(
      startSweep(w, stranger, { wallet: WALLET, mint: WIF.mint, amount: "5" }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it("freezes and unfreezes the card, and reveals it only to its owner", async () => {
    const sweep = await sold();
    await payForSweep(w, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: PHONE,
    });
    const payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps",
    );
    await w.sandbox.payPayment(payment.payment_id);
    await w.deliver();
    w.clock.advance(31_000);
    await myCard(w, session);

    const details = await revealCard(w, session);
    expect(details.kind).toBe("inline");
    if (details.kind !== "inline") throw new Error("expected inline details");
    const tables = await w.db.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
    for (const { tablename } of tables) {
      const rows = JSON.stringify(
        await w.db.query(`SELECT * FROM "${tablename}"`),
      );
      expect(rows, tablename).not.toContain(details.number);
    }

    expect((await freezeCard(w, session))?.state).toBe("frozen");
    expect((await unfreezeCard(w, session))?.state).toBe("active");

    const stranger: Session = {
      userId: await addUser(
        w.db,
        "Other11111111111111111111111111111111111111",
      ),
      wallet: "Other11111111111111111111111111111111111111",
      expiresAt: 0,
    };
    expect(await myCard(w, stranger)).toBeNull();
    await expect(revealCard(w, stranger)).rejects.toMatchObject({
      status: 409,
      code: "no_card",
    });
  });

  describe("from a sale already made on the trade page", () => {
    const DAY = 24 * HOUR;

    async function trade(side: "buy" | "sell", amount: bigint) {
      const built = await buildTrade(w, session, {
        wallet: WALLET,
        mint: WIF.mint,
        side,
        ...(side === "buy"
          ? { usd: amount.toString() }
          : { amount: amount.toString() }),
      });
      const settlement = await submitTrade(w, session, {
        mint: WIF.mint,
        fingerprint: built.fingerprint,
        signedTransaction: fakeSign(built.transaction),
      });
      if (settlement.status !== "settled") throw new Error("not settled");
      return settlement.trade;
    }
    const sale = (tokens = "99.3") =>
      trade("sell", parseTokenDecimal(tokens, 6));
    const pay = (sweepId: string, usd = 100) =>
      payForSweep(w, session, {
        sweepId,
        loadAmount: parseUsd(usd).toString(),
        phone: PHONE,
      });
    const paymentOf = async (sweepId: string) =>
      (
        await one<{ payment_id: string }>(
          w.db,
          "SELECT payment_id FROM sweeps WHERE id = $1",
          [sweepId],
        )
      ).payment_id;
    const load = () =>
      one<{ amount: string; profit: string; sweep_id: string | null }>(
        w.db,
        "SELECT amount, profit, sweep_id FROM loads",
      );

    it("loads the proceeds, and the sale's profit scores when it is spent", async () => {
      const { id } = await sale();
      const [offered] = await listSales(w, session);
      expect(offered).toMatchObject({
        id,
        symbol: "WIF",
        usdcAmount: parseUsd("378.642816"),
        result: parseUsd("186.642816"),
        eligible: true,
      });
      // The cash-out starts now. Payments from before it are not its own.
      w.clock.advance(HOUR);
      const { sweep } = await startSweepFromSale(w, session, id);
      expect(sweep).toMatchObject({
        state: "sold",
        symbol: "WIF",
        sellAmount: parseTokenDecimal("99.3", 6),
        soldProceeds: parseUsd("378.642816"),
        realizedProfit: parseUsd("186.642816"),
        createdAt: w.clock.now(),
      });
      expect(await listSales(w, session)).toEqual([]);
      expect(await cashOutQuote(w, session, sweep.id)).toMatchObject({
        first: true,
        proceeds: parseUsd("378.642816"),
      });

      await pay(sweep.id, 200);
      await w.sandbox.payPayment(await paymentOf(sweep.id));
      await w.deliver();
      expect(await refreshSweep(w, session, sweep.id)).toMatchObject({
        state: "loaded",
        payer: "verified",
      });
      w.clock.advance(31_000);
      await myCard(w, session);
      await w.sandbox.simulateTransaction(
        (await cardRow()).vibed_card_id as string,
        {
          amount: parseUsd(50),
          merchant: "CORNER MARKET",
          outcome: "approved",
        },
      );
      await w.deliver();
      // The same number as the same sale made inside a cash-out.
      expect(
        await one(w.db, "SELECT spent_profit FROM card_transactions"),
      ).toEqual({ spent_profit: "24646290" });
    });

    it("two requests at once get one cash-out, and the database refuses a second", async () => {
      const { id } = await sale();
      const answers = await Promise.allSettled(
        Array.from({ length: 5 }, () => startSweepFromSale(w, session, id)),
      );
      expect(answers.filter((a) => a.status === "fulfilled")).toHaveLength(1);
      for (const answer of answers) {
        if (answer.status === "rejected") {
          expect(answer.reason).toMatchObject({
            status: 409,
            code: "sale_used",
          });
        }
      }
      expect(await w.db.query("SELECT id FROM sweeps")).toHaveLength(1);
      await expect(
        w.db.query(
          `INSERT INTO sweeps (id, user_id, wallet, mint, symbol, decimals, state, sell_amount, sell_trade_id, created_at, updated_at)
           SELECT 'swp_second', user_id, wallet, mint, symbol, decimals, 'sold', sell_amount, sell_trade_id, 0, 0 FROM sweeps`,
        ),
      ).rejects.toThrow(/sweeps_one_per_sale/);
    });

    it("refuses another trader's sale, a buy, and an id that is not one", async () => {
      const { id } = await sale();
      const other = "Other11111111111111111111111111111111111111";
      const stranger: Session = {
        userId: await addUser(w.db, other),
        wallet: other,
        expiresAt: 0,
      };
      expect(await listSales(w, stranger)).toEqual([]);
      const unknown = { status: 404, code: "unknown_sale" };
      await expect(startSweepFromSale(w, stranger, id)).rejects.toMatchObject(
        unknown,
      );
      await expect(
        startSweepFromSale(w, session, "trd_none"),
      ).rejects.toMatchObject(unknown);
      await expect(startSweepFromSale(w, session, 7)).rejects.toMatchObject({
        status: 400,
      });
      const bought = await trade("buy", parseUsd(20));
      await expect(
        startSweepFromSale(w, session, bought.id),
      ).rejects.toMatchObject({ status: 409, code: "sale_not_usable" });
      expect(await w.db.query("SELECT id FROM sweeps")).toEqual([]);
    });

    it("refuses a sale a cash-out made, also after the USDC was kept", async () => {
      const own = await sold();
      const { sell_trade_id: id } = await one<{ sell_trade_id: string }>(
        w.db,
        "SELECT sell_trade_id FROM sweeps",
      );
      expect(await listSales(w, session)).toEqual([]);
      await expect(startSweepFromSale(w, session, id)).rejects.toMatchObject({
        status: 409,
      });
      await keepSweep(w, session, own.id);
      expect(await listSales(w, session)).toEqual([]);
      await expect(startSweepFromSale(w, session, id)).rejects.toMatchObject({
        status: 409,
        code: "sale_not_usable",
      });
    });

    it("refuses a sale older than seven days", async () => {
      const { id } = await sale();
      w.clock.advance(7 * DAY);
      expect(await listSales(w, session)).toHaveLength(1);
      w.clock.advance(MINUTE);
      expect(await listSales(w, session)).toEqual([]);
      await expect(startSweepFromSale(w, session, id)).rejects.toMatchObject({
        status: 409,
        code: "sale_not_usable",
      });
    });

    it("can't load more than the sale brought in", async () => {
      const { id } = await sale("49.65");
      const { sweep } = await startSweepFromSale(w, session, id);
      await expect(pay(sweep.id, 190)).rejects.toMatchObject({
        code: "bad_amount",
      });
    });

    it("on a test Cards key, creates no payment and gives the sale back", async () => {
      const site = { ...w, config: { ...w.config, sandbox: true } };
      const { id } = await sale();
      const { sweep } = await startSweepFromSale(site, session, id);
      await expect(
        payForSweep(site, session, {
          sweepId: sweep.id,
          loadAmount: parseUsd(100).toString(),
          phone: PHONE,
        }),
      ).rejects.toMatchObject({ status: 409, code: "sandbox_payments" });
      await keepSweep(site, session, sweep.id);
      expect(await listSales(site, session)).toHaveLength(1);
    });

    it("a kept or expired cash-out frees the sale, and a late payment on it scores nothing", async () => {
      const { id } = await sale();
      const kept = await startSweepFromSale(w, session, id);
      await keepSweep(w, session, kept.sweep.id);
      expect(await listSales(w, session)).toHaveLength(1);

      const old = await startSweepFromSale(w, session, id);
      await pay(old.sweep.id);
      const oldPayment = await paymentOf(old.sweep.id);
      await expect(startSweepFromSale(w, session, id)).rejects.toMatchObject({
        code: "sale_used",
      });
      w.clock.advance(25 * HOUR);
      expect((await refreshSweep(w, session, old.sweep.id)).state).toBe(
        "expired",
      );
      expect(await listSales(w, session)).toHaveLength(1);

      const next = await startSweepFromSale(w, session, id);
      const signature = await sendUsdc(w, oldPayment);
      const late = await w.cards.getPayment(oldPayment);
      await w.db.transaction((tx) =>
        applyPayment(
          tx,
          w.clock.now(),
          { ...late, status: "completed" },
          { state: "verified", signature },
        ),
      );
      expect(await w.db.query("SELECT id FROM loads")).toEqual([]);

      await pay(next.sweep.id);
      await w.sandbox.payPayment(await paymentOf(next.sweep.id));
      await w.deliver();
      expect(await w.db.query("SELECT id FROM loads")).toHaveLength(1);
      expect((await load()).sweep_id).toBe(next.sweep.id);
    });

    it("keeps the sale of an expired cash-out when a top-up had reached the card", async () => {
      const { id } = await sale();
      const { sweep } = await startSweepFromSale(w, session, id);
      await pay(sweep.id);
      await w.db.query("UPDATE sweeps SET topup_event_id = 'evt_topup'");
      w.clock.advance(25 * HOUR);
      expect((await refreshSweep(w, session, sweep.id)).state).toBe("expired");
      expect(await listSales(w, session)).toEqual([]);
      await expect(startSweepFromSale(w, session, id)).rejects.toMatchObject({
        code: "sale_used",
      });
    });

    it.each([
      "loading",
      "loaded",
      "underpaid",
      "failed",
    ])("never frees a sale once money may have moved: %s", async (state) => {
      const { id } = await sale();
      const { sweep } = await startSweepFromSale(w, session, id);
      await pay(sweep.id);
      const payment = await paymentOf(sweep.id);
      if (state === "loading") w.vibed.holdPayment(payment);
      if (state === "loaded") await w.sandbox.payPayment(payment);
      if (state === "underpaid") w.vibed.underpay(payment, parseUsd(20));
      if (state === "failed") w.vibed.refusePayment(payment);
      await w.deliver();
      expect((await refreshSweep(w, session, sweep.id)).state).toBe(state);
      expect(await listSales(w, session)).toEqual([]);
      await expect(startSweepFromSale(w, session, id)).rejects.toMatchObject({
        status: 409,
        code: "sale_used",
      });
    });

    it.each([
      {
        name: "a loss",
        before: () => w.market.setPrice(WIF.mint, "0.96"),
        result: -parseUsd("97.339296"),
      },
      {
        name: "tokens of unknown cost",
        before: () => w.db.query("DELETE FROM positions"),
        result: null,
      },
      {
        name: "a thin market, even when it is deep again at the load",
        before: () => w.market.setLiquidity(WIF.mint, "49999"),
        after: () => w.market.setLiquidity(WIF.mint, "5000000"),
        result: parseUsd("186.642816"),
      },
      {
        name: "a payment from another wallet",
        before: () => {},
        from: "Other11111111111111111111111111111111111111",
        result: parseUsd("186.642816"),
      },
    ])("gives the load no profit after $name", async (scene) => {
      await scene.before();
      const { id } = await sale();
      await scene.after?.();
      expect((await listSales(w, session))[0].result).toBe(scene.result);
      const { sweep } = await startSweepFromSale(w, session, id);
      await pay(sweep.id, 50);
      const payment = await paymentOf(sweep.id);
      if (scene.from) {
        await sendUsdc(w, payment, { from: scene.from });
        await w.cards.payPayment(payment);
        await w.deliver();
        w.clock.advance(3 * MINUTE);
      } else {
        await w.sandbox.payPayment(payment);
        await w.deliver();
      }
      expect((await refreshSweep(w, session, sweep.id)).state).toBe("loaded");
      expect(await load()).toMatchObject({
        amount: parseUsd(50).toString(),
        profit: "0",
      });
    });
  });
});
