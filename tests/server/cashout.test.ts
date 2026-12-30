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
  listSweeps,
  payForSweep,
  rebuildSweepSell,
  recordTransfer,
  refreshSweep,
  sellSweep,
  startSweep,
} from "@/server/cashout";
import { buildTrade, submitTrade } from "@/server/trading";
import { addUser, one, WALLET, type World, world } from "./helpers";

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
});
