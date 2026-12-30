import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { parseUsd } from "@/domain/money";
import { handleVibedWebhook } from "@/server/webhook";
import { one, payingSweep, type World, world } from "./helpers";

function signed(
  body: object,
  secret = "whsec_fake",
  extra: Record<string, string> = {},
) {
  const rawBody = JSON.stringify(body);
  const signature = createHmac("sha256", secret).update(rawBody).digest("hex");
  return {
    rawBody,
    headers: new Headers({ "x-vibed-signature": signature, ...extra }),
  };
}

const count = async (w: World, table: string) =>
  Number(
    (await one<{ n: string }>(w.db, `SELECT count(*) AS n FROM ${table}`)).n,
  );

/** A paid first card that has switched on, with one load of 100 at 40% profit. */
async function liveCard(w: World) {
  const made = await payingSweep(w, { amount: 100, proceeds: 100, profit: 40 });
  await w.sandbox.payPayment(made.payment.id);
  await w.deliver();
  const card = await one<{ vibed_card_id: string }>(
    w.db,
    "SELECT vibed_card_id FROM cards WHERE id = $1",
    [made.cardId],
  );
  await w.sandbox.activate(card.vibed_card_id);
  return { ...made, vibedCardId: card.vibed_card_id };
}

describe("POST /api/webhooks/vibed", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  it("rejects a bad signature and stores nothing", async () => {
    const { rawBody } = signed({ id: "evt_1", type: "test.ping", data: {} });
    const wrong = signed(
      { id: "evt_1", type: "test.ping", data: {} },
      "whsec_other",
    );
    for (const headers of [
      wrong.headers,
      new Headers(),
      new Headers({ "x-vibed-signature": "zz" }),
    ]) {
      expect(await handleVibedWebhook(w, rawBody, headers)).toEqual({
        status: 401,
        body: { ok: false, error: "bad_signature" },
      });
    }
    expect(await count(w, "webhook_events")).toBe(0);
  });

  it("checks the signature against the raw body, not a re-encoded one", async () => {
    const { headers } = signed({ id: "evt_1", type: "test.ping", data: {} });
    const spaced = '{ "id": "evt_1", "type": "test.ping", "data": {} }';
    expect((await handleVibedWebhook(w, spaced, headers)).status).toBe(401);
  });

  it("rejects a test event in production, by field or by header", async () => {
    const production = { ...w, config: { ...w.config, production: true } };
    const byField = signed({
      id: "evt_1",
      type: "test.ping",
      livemode: false,
      data: {},
    });
    const byHeader = signed(
      { id: "evt_2", type: "test.ping", data: {} },
      "whsec_fake",
      {
        "x-vibed-test": "1",
      },
    );
    for (const { rawBody, headers } of [byField, byHeader]) {
      expect(await handleVibedWebhook(production, rawBody, headers)).toEqual({
        status: 400,
        body: { ok: false, error: "test_event" },
      });
    }
    expect(await count(w, "webhook_events")).toBe(0);

    const live = signed({
      id: "evt_3",
      type: "test.ping",
      livemode: true,
      data: {},
    });
    expect(
      (await handleVibedWebhook(production, live.rawBody, live.headers)).status,
    ).toBe(200);
    expect(await count(w, "webhook_events")).toBe(1);
  });

  it("answers 400 to a signed body it can't read", async () => {
    const notJson = "not json";
    const signature = createHmac("sha256", "whsec_fake")
      .update(notJson)
      .digest("hex");
    const result = await handleVibedWebhook(
      w,
      notJson,
      new Headers({ "x-vibed-signature": signature }),
    );
    expect(result.status).toBe(400);
    const noId = signed({ type: "test.ping" });
    expect(
      (await handleVibedWebhook(w, noId.rawBody, noId.headers)).status,
    ).toBe(400);
  });

  it("stores an unknown event type and changes nothing", async () => {
    const event = signed({ id: "evt_9", type: "card.reissued", data: {} });
    expect(
      (await handleVibedWebhook(w, event.rawBody, event.headers)).body,
    ).toEqual({ ok: true });
    expect(await one(w.db, "SELECT id, type FROM webhook_events")).toEqual({
      id: "evt_9",
      type: "card.reissued",
    });
  });

  it("payment.completed and card.issued: the sweep is loaded, the card is activating, one load exists", async () => {
    const { sweepId, cardId, payment } = await payingSweep(w, {
      amount: 100,
      proceeds: 200,
      profit: 50,
    });
    await w.sandbox.payPayment(payment.id);
    const results = await w.deliver();
    expect(results.map((r) => r.status)).toEqual([200, 200]);

    expect(
      await one(w.db, "SELECT state, loaded_amount FROM sweeps WHERE id = $1", [
        sweepId,
      ]),
    ).toEqual({
      state: "loaded",
      loaded_amount: parseUsd(100).toString(),
    });
    const card = await one<{ state: string; vibed_card_id: string }>(
      w.db,
      "SELECT state, vibed_card_id FROM cards WHERE id = $1",
      [cardId],
    );
    expect(card.state).toBe("activating");
    expect(card.vibed_card_id).toMatch(/^pp_test_/);
    // profit_share = 50 / 200, so a 100 load carries 25 of profit.
    expect(
      await one(
        w.db,
        "SELECT card_id, sweep_id, amount, profit, remaining FROM loads",
      ),
    ).toEqual({
      card_id: cardId,
      sweep_id: sweepId,
      amount: parseUsd(100).toString(),
      profit: parseUsd(25).toString(),
      remaining: parseUsd(100).toString(),
    });
  });

  it("applies the same event once", async () => {
    const { payment } = await payingSweep(w);
    await w.sandbox.payPayment(payment.id);
    const sent: { rawBody: string; headers: Record<string, string> }[] = [];
    w.vibed.onWebhook(async (rawBody, headers) => {
      sent.push({ rawBody, headers });
    });
    await w.vibed.deliverWebhooks();
    const completed = sent.find((s) => s.rawBody.includes("payment.completed"));
    if (!completed) throw new Error("no payment.completed");
    const first = await handleVibedWebhook(
      w,
      completed.rawBody,
      new Headers(completed.headers),
    );
    const second = await handleVibedWebhook(
      w,
      completed.rawBody,
      new Headers(completed.headers),
    );
    expect(first.body).toEqual({ ok: true });
    expect(second).toEqual({
      status: 200,
      body: { ok: true, duplicate: true },
    });
    expect(await count(w, "loads")).toBe(1);
    expect(await count(w, "webhook_events")).toBe(1);
  });

  it("card.transaction: a purchase draws from the load and gets a private receipt", async () => {
    const { vibedCardId, userId, sweepId } = await liveCard(w);
    await w.sandbox.simulateTransaction(vibedCardId, {
      amount: parseUsd(30),
      merchant: "BLUE BOTTLE COFFEE",
      outcome: "approved",
    });
    await w.deliver();
    expect(
      await one(
        w.db,
        "SELECT kind, amount, merchant, refunded, spent_profit FROM card_transactions",
      ),
    ).toEqual({
      kind: "purchase",
      amount: parseUsd(30).toString(),
      merchant: "BLUE BOTTLE COFFEE",
      refunded: "0",
      spent_profit: parseUsd(12).toString(),
    });
    expect(await one(w.db, "SELECT remaining FROM loads")).toEqual({
      remaining: parseUsd(70).toString(),
    });
    expect(
      await one(
        w.db,
        "SELECT a.drawn, a.profit, l.sweep_id FROM attributions a JOIN loads l ON l.id = a.load_id",
      ),
    ).toEqual({
      drawn: parseUsd(30).toString(),
      profit: parseUsd(12).toString(),
      sweep_id: sweepId,
    });
    expect(
      await one(
        w.db,
        "SELECT user_id, category, shared, show_merchant FROM receipts",
      ),
    ).toEqual({
      user_id: userId,
      category: "Coffee",
      shared: false,
      show_merchant: false,
    });
  });

  it("card.transaction: a decline is stored and changes no load", async () => {
    const { vibedCardId } = await liveCard(w);
    await w.sandbox.simulateTransaction(vibedCardId, {
      amount: parseUsd(30),
      merchant: "SHOP",
      outcome: "declined",
    });
    await w.deliver();
    expect(
      await one(
        w.db,
        "SELECT kind, decline_reason, spent_profit FROM card_transactions",
      ),
    ).toEqual({
      kind: "decline",
      decline_reason: "declined_by_test",
      spent_profit: "0",
    });
    expect(await one(w.db, "SELECT remaining FROM loads")).toEqual({
      remaining: parseUsd(100).toString(),
    });
    expect(await count(w, "receipts")).toBe(0);
  });

  it("card.transaction: a refund puts the money back and removes its spent profit", async () => {
    const { vibedCardId } = await liveCard(w);
    await w.sandbox.simulateTransaction(vibedCardId, {
      amount: parseUsd(30),
      merchant: "SHOP",
      outcome: "approved",
    });
    await w.deliver();
    w.vibed.refund(vibedCardId, { amount: parseUsd(10), merchant: "SHOP" });
    await w.deliver();
    expect(
      await one(
        w.db,
        "SELECT refunded, spent_profit FROM card_transactions WHERE kind = 'purchase'",
      ),
    ).toEqual({
      refunded: parseUsd(10).toString(),
      spent_profit: parseUsd(8).toString(),
    });
    expect(await one(w.db, "SELECT remaining FROM loads")).toEqual({
      remaining: parseUsd(80).toString(),
    });
    expect(await one(w.db, "SELECT drawn, profit FROM attributions")).toEqual({
      drawn: parseUsd(20).toString(),
      profit: parseUsd(8).toString(),
    });
    expect(await count(w, "card_transactions")).toBe(2);
  });

  it("a top-up payment adds a second load to the same card", async () => {
    const first = await liveCard(w);
    const second = await payingSweep(w, {
      userId: first.userId,
      amount: 50,
      proceeds: 50,
      profit: 50,
      topUpOf: { cardId: first.cardId, vibedCardId: first.vibedCardId },
    });
    await w.sandbox.payPayment(second.payment.id);
    await w.deliver();
    expect(await count(w, "loads")).toBe(2);
    expect(
      await one(w.db, "SELECT state FROM sweeps WHERE id = $1", [
        second.sweepId,
      ]),
    ).toEqual({ state: "loaded" });
  });

  it("payment.expired: the sweep expires and the unpaid card order fails", async () => {
    const { sweepId, cardId } = await payingSweep(w);
    w.clock.advance(25 * 60 * 60 * 1000);
    await w.deliver();
    expect(
      await one(w.db, "SELECT state, failure FROM sweeps WHERE id = $1", [
        sweepId,
      ]),
    ).toEqual({
      state: "expired",
      failure: "expired",
    });
    expect(
      await one(w.db, "SELECT state FROM cards WHERE id = $1", [cardId]),
    ).toEqual({
      state: "failed",
    });
    expect(await count(w, "loads")).toBe(0);
  });

  it("payment.underpaid: the sweep is underpaid and nothing is loaded", async () => {
    const { sweepId, payment } = await payingSweep(w);
    w.vibed.underpay(payment.id, parseUsd(5));
    await w.deliver();
    expect(
      await one(w.db, "SELECT state FROM sweeps WHERE id = $1", [sweepId]),
    ).toEqual({
      state: "underpaid",
    });
    expect(await count(w, "loads")).toBe(0);
  });

  it("payment.failed: the sweep fails with Vibed's reason", async () => {
    const { sweepId, payment } = await payingSweep(w);
    w.vibed.refusePayment(payment.id);
    await w.deliver();
    expect(
      await one(w.db, "SELECT state, failure FROM sweeps WHERE id = $1", [
        sweepId,
      ]),
    ).toEqual({
      state: "failed",
      failure: "card_step_refused",
    });
  });

  it("card.failed: a card that never switches on fails, and its loaded sweep with it", async () => {
    const { sweepId, cardId, payment } = await payingSweep(w);
    await w.sandbox.payPayment(payment.id);
    await w.deliver();
    const card = await one<{ vibed_card_id: string }>(
      w.db,
      "SELECT vibed_card_id FROM cards WHERE id = $1",
      [cardId],
    );
    w.vibed.neverActivate(card.vibed_card_id);
    w.clock.advance(11 * 60 * 1000);
    const results = await w.deliver();
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(
      await one(w.db, "SELECT state FROM cards WHERE id = $1", [cardId]),
    ).toEqual({
      state: "failed",
    });
    expect(
      await one(w.db, "SELECT state, failure FROM sweeps WHERE id = $1", [
        sweepId,
      ]),
    ).toEqual({
      state: "failed",
      failure: "not_switched_on",
    });
  });

  it("card.otp: the code is acknowledged and stored nowhere", async () => {
    const { vibedCardId } = await liveCard(w);
    w.vibed.sendCode(vibedCardId, "493817");
    const results = await w.deliver();
    expect(results).toEqual([{ status: 200, body: { ok: true } }]);
    const tables = await w.db.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
    for (const { tablename } of tables) {
      const rows = await w.db.query(`SELECT * FROM "${tablename}"`);
      expect(JSON.stringify(rows), tablename).not.toContain("493817");
    }
  });

  it("ignores events for cards and payments that are not ours", async () => {
    const { card: stranger } = await w.cards.issueCard(
      { type: "online", clientRef: "someone-else" },
      "k0",
    );
    await w.cards.topUp(stranger.id, parseUsd(20), "k1");
    await w.sandbox.simulateTransaction(stranger.id, {
      amount: parseUsd(5),
      merchant: "SHOP",
      outcome: "approved",
    });
    const results = await w.deliver();
    expect(results.length).toBeGreaterThanOrEqual(3);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(await count(w, "card_transactions")).toBe(0);
    expect(await count(w, "cards")).toBe(0);
  });

  it("stores nothing when applying an event fails, so Vibed's retry applies it", async () => {
    const { payment } = await payingSweep(w);
    await w.sandbox.payPayment(payment.id);
    const sent: { rawBody: string; headers: Record<string, string> }[] = [];
    w.vibed.onWebhook(async (rawBody, headers) => {
      sent.push({ rawBody, headers });
    });
    await w.vibed.deliverWebhooks();
    const completed = sent.find((s) => s.rawBody.includes("payment.completed"));
    if (!completed) throw new Error("no payment.completed");
    const broken = {
      ...w,
      db: {
        ...w.db,
        transaction: <T>(fn: (tx: typeof w.db) => Promise<T>) =>
          w.db.transaction(async (tx) => {
            await fn(tx);
            throw new Error("connection lost");
          }),
      },
    };
    await expect(
      handleVibedWebhook(
        broken,
        completed.rawBody,
        new Headers(completed.headers),
      ),
    ).rejects.toThrow("connection lost");
    expect(await count(w, "webhook_events")).toBe(0);
    expect(await count(w, "loads")).toBe(0);
    const retry = await handleVibedWebhook(
      w,
      completed.rawBody,
      new Headers(completed.headers),
    );
    expect(retry.body).toEqual({ ok: true });
    expect(await count(w, "loads")).toBe(1);
  });
});

it("reconciles signed sandbox notices to a real row without double counting a top-up or retry", async () => {
  const w = await world();
  const { vibedCardId } = await liveCard(w);
  const send = (id: string, merchant: string, credit = false) => {
    const { rawBody, headers } = signed({
      id,
      type: "card.transaction",
      created_at: new Date(w.clock.now()).toISOString(),
      livemode: false,
      data: {
        card_id: vibedCardId,
        amount_usd: 30,
        currency: "USD",
        merchant,
        status: "success",
        is_credit: credit,
      },
    });
    return handleVibedWebhook(w, rawBody, headers);
  };
  expect((await send("evt_first", "CAFE")).status).toBe(503);
  await w.sandbox.simulateTransaction(vibedCardId, {
    amount: parseUsd(30),
    merchant: "CAFE",
    outcome: "approved",
  });
  expect((await send("evt_first", "CAFE")).status).toBe(200);
  expect((await send("evt_first", "CAFE")).body.duplicate).toBe(true);
  expect((await send("evt_load", "Top up", true)).status).toBe(200);
  await w.deliver();
  expect(await count(w, "receipts")).toBe(1);
  expect(await one(w.db, "SELECT remaining FROM loads")).toEqual({
    remaining: parseUsd(70).toString(),
  });
});

it("leaves ambiguous same-minute charges unscored", async () => {
  const w = await world();
  const { vibedCardId } = await liveCard(w);
  for (let i = 0; i < 2; i++)
    await w.sandbox.simulateTransaction(vibedCardId, {
      amount: parseUsd(10),
      merchant: "SHOP",
      outcome: "approved",
    });
  const { rawBody, headers } = signed({
    id: "evt_same",
    type: "card.transaction",
    created_at: new Date(w.clock.now()).toISOString(),
    livemode: false,
    data: {
      card_id: vibedCardId,
      amount_usd: 10,
      merchant: "SHOP",
      status: "success",
      is_credit: false,
    },
  });
  expect((await handleVibedWebhook(w, rawBody, headers)).status).toBe(503);
  expect(await count(w, "receipts")).toBe(0);
});
