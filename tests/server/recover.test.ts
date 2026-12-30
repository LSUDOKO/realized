import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DAY, MINUTE, SECOND } from "@/adapters/clock";
import { parseUsd } from "@/domain/money";
import { type CardTransactionRow, VibedError } from "@/ports/vibed-cards";
import { scores, weekStart } from "@/server/leaderboard";
import { runTick } from "@/server/tick";
import { handleVibedWebhook } from "@/server/webhook";
import { addUser, one, payingSweep, type World, world } from "./helpers";

type Sent = { rawBody: string; headers: Record<string, string> };

/** Webhooks sent from now on are kept here and never delivered. */
function loseWebhooks(w: World): Sent[] {
  const lost: Sent[] = [];
  w.vibed.onWebhook(async (rawBody, headers) => {
    lost.push({ rawBody, headers });
  });
  return lost;
}

const send = (w: World, { rawBody, headers }: Sent) =>
  handleVibedWebhook(w, rawBody, new Headers(headers));

/** A notice as Vibed's sandbox signs it: no row id. */
function notice(w: World, data: Record<string, unknown>, id = "evt_notice") {
  const rawBody = JSON.stringify({
    id,
    type: "card.transaction",
    created_at: new Date(w.clock.now()).toISOString(),
    livemode: false,
    data: { status: "success", is_credit: false, ...data },
  });
  const signature = createHmac("sha256", "whsec_fake")
    .update(rawBody)
    .digest("hex");
  return handleVibedWebhook(
    w,
    rawBody,
    new Headers({ "x-vibed-signature": signature }),
  );
}

type LiveCard = { userId: string; cardId: string; vibedCardId: string };

/** Loads `amount` on a new virtual card, or on `card`, with this much profit. */
async function load(
  w: World,
  amount: number,
  profit: number,
  options: { card?: LiveCard; wallet?: string } = {},
): Promise<LiveCard> {
  const made = await payingSweep(w, {
    amount,
    proceeds: amount,
    profit,
    userId:
      options.card?.userId ??
      (options.wallet ? await addUser(w.db, options.wallet) : undefined),
    topUpOf: options.card,
  });
  await w.sandbox.payPayment(made.payment.id);
  await w.deliver();
  if (options.card) return options.card;
  const { vibed_card_id: vibedCardId } = await one<{ vibed_card_id: string }>(
    w.db,
    "SELECT vibed_card_id FROM cards WHERE id = $1",
    [made.cardId],
  );
  await w.sandbox.activate(vibedCardId);
  await w.db.query("UPDATE cards SET state = 'active' WHERE id = $1", [
    made.cardId,
  ]);
  return { userId: made.userId, cardId: made.cardId, vibedCardId };
}

const buy = (w: World, card: LiveCard, usd: number, merchant = "SHOP") =>
  w.sandbox.simulateTransaction(card.vibedCardId, {
    amount: parseUsd(usd),
    merchant,
    outcome: "approved",
  });

/** Everything a card's history decides, without when each row was stored. */
async function books(w: World) {
  return {
    transactions: await w.db.query(
      `SELECT id, kind, amount, status, merchant, occurred_at, refunded, spent_profit,
              refund_of, refund_match FROM card_transactions ORDER BY id`,
    ),
    loads: await w.db.query(
      "SELECT amount, profit, remaining FROM loads ORDER BY created_at, amount",
    ),
    draws: await w.db.query(
      "SELECT transaction_id, seq, drawn, profit FROM attributions ORDER BY transaction_id, seq",
    ),
    receipts: await w.db.query(
      "SELECT transaction_id, user_id, category, shared FROM receipts ORDER BY transaction_id",
    ),
  };
}

const spentProfit = async (w: World, merchant: string) =>
  BigInt(
    (
      await one<{ spent_profit: string }>(
        w.db,
        "SELECT spent_profit FROM card_transactions WHERE merchant = $1 AND kind = 'purchase'",
        [merchant],
      )
    ).spent_profit,
  );

const kinds = async (w: World) =>
  (
    await w.db.query<{ kind: string }>(
      "SELECT kind FROM card_transactions ORDER BY kind",
    )
  ).map((row) => row.kind);

/** Adds rows to every history Vibed answers with, on top of its own. */
function addRows(
  w: World,
  rows: (Partial<CardTransactionRow> & { id: string })[],
) {
  const read = w.cards.cardTransactions;
  w.cards.cardTransactions = async (id) => {
    const history = await read(id);
    return {
      ...history,
      rows: [
        ...rows.map((row) => ({
          description: "SHOP",
          amount: parseUsd(-10),
          status: "success",
          declineReason: null,
          date: w.clock.now(),
          purchaseId: null,
          ...row,
        })),
        ...history.rows,
      ],
    };
  };
}

describe("a purchase whose webhook never arrives", () => {
  let w: World;
  let card: LiveCard;
  beforeEach(async () => {
    w = await world();
    card = await load(w, 100, 40);
    w.clock.advance(MINUTE);
  });

  it("is found by the minute check, with its receipt and its credit", async () => {
    loseWebhooks(w);
    await buy(w, card, 30, "BLUE BOTTLE COFFEE");
    await w.deliver();
    expect(await kinds(w)).toEqual([]);

    const at = w.clock.now();
    w.clock.advance(5 * MINUTE);
    expect(await runTick(w)).toMatchObject({ purchases: 1, errors: [] });
    const { transactions, loads, receipts } = await books(w);
    expect(transactions).toMatchObject([
      {
        kind: "purchase",
        amount: parseUsd(30).toString(),
        merchant: "BLUE BOTTLE COFFEE",
        occurred_at: String(at),
        spent_profit: parseUsd(12).toString(),
      },
    ]);
    expect(loads).toMatchObject([{ remaining: parseUsd(70).toString() }]);
    expect(receipts).toMatchObject([
      { user_id: card.userId, category: "Coffee", shared: false },
    ]);

    w.clock.advance(MINUTE);
    expect((await runTick(w)).purchases).toBe(0);
  });

  it.each([
    ["with its row id", false],
    ["without a row id", true],
  ])("is one entry in every order, for a webhook %s", async (_name, bare) => {
    const lost = loseWebhooks(w);
    await buy(w, card, 30, "CAFE");
    await w.deliver();
    const webhook = () =>
      bare
        ? notice(w, {
            card_id: card.vibedCardId,
            amount_usd: 30,
            merchant: "CAFE",
          })
        : send(w, lost[0]);
    const reset = async () => {
      await w.db.query("DELETE FROM attributions");
      await w.db.query("DELETE FROM receipts");
      await w.db.query("DELETE FROM card_transactions");
      await w.db.query("DELETE FROM webhook_events");
      await w.db.query("UPDATE loads SET remaining = amount");
      await w.db.query("UPDATE cards SET history_checked_at = 0");
    };

    expect((await webhook()).status).toBe(200);
    expect((await runTick(w)).purchases).toBe(0);
    const webhookFirst = await books(w);
    expect(webhookFirst.transactions).toHaveLength(1);
    expect(webhookFirst.receipts).toHaveLength(1);

    await reset();
    expect((await runTick(w)).purchases).toBe(1);
    expect((await webhook()).status).toBe(200);
    expect(await books(w)).toEqual(webhookFirst);

    await reset();
    const [, answer] = await Promise.all([runTick(w), webhook(), runTick(w)]);
    expect(answer.status).toBe(200);
    expect(await books(w)).toEqual(webhookFirst);
  });

  it("settles two equal charges that a webhook alone can't tell apart", async () => {
    loseWebhooks(w);
    await buy(w, card, 10, "CAFE");
    await buy(w, card, 10, "CAFE");
    await runTick(w);
    expect(await kinds(w)).toEqual(["purchase", "purchase"]);
    expect((await books(w)).loads).toMatchObject([
      { remaining: parseUsd(80).toString() },
    ]);
  });

  it("lands in its own week and draws what it would have drawn on time", async () => {
    // $100 at 40% is loaded. The first $100 is spent this week, the next $50
    // at 100% is loaded and spent the week after.
    const thisWeek = weekStart(w.clock.now());
    const lost = loseWebhooks(w);
    await buy(w, card, 100, "FIRST");
    w.clock.advance(5 * DAY);
    const nextWeek = weekStart(w.clock.now());
    expect(nextWeek).toBeGreaterThan(thisWeek);
    await w.deliver();
    w.vibed.onWebhook(async (rawBody, headers) => {
      await send(w, { rawBody, headers });
    });
    await load(w, 50, 50, { card });
    w.clock.advance(MINUTE);
    await buy(w, card, 50, "SECOND");
    await w.deliver();
    // Without the first purchase, the second seems paid by the older load.
    expect(await spentProfit(w, "SECOND")).toBe(parseUsd(20));
    expect(lost.length).toBeGreaterThan(0);

    await runTick(w);
    expect(await spentProfit(w, "FIRST")).toBe(parseUsd(40));
    expect(await spentProfit(w, "SECOND")).toBe(parseUsd(50));
    const [first] = await scores(w.db, thisWeek, 10, nextWeek);
    const [second] = await scores(w.db, nextWeek);
    expect(first.score).toBe(parseUsd(40).toString());
    expect(second.score).toBe(parseUsd(50).toString());
  });

  it("draws from a load whose own webhook was lost too", async () => {
    loseWebhooks(w);
    await buy(w, card, 100, "FIRST");
    const second = await payingSweep(w, {
      userId: card.userId,
      amount: 50,
      proceeds: 50,
      profit: 50,
      topUpOf: card,
    });
    await w.sandbox.payPayment(second.payment.id);
    await buy(w, card, 50, "SECOND");
    await w.deliver();
    w.clock.advance(MINUTE);
    await runTick(w);
    expect(await spentProfit(w, "SECOND")).toBe(parseUsd(50));
  });

  it("gives a purchase its load even when the load is recorded after it", async () => {
    const lost = loseWebhooks(w);
    await buy(w, card, 100, "FIRST");
    const second = await payingSweep(w, {
      userId: card.userId,
      amount: 50,
      proceeds: 50,
      profit: 50,
      topUpOf: card,
    });
    await w.sandbox.payPayment(second.payment.id);
    await buy(w, card, 50, "SECOND");
    await w.deliver();
    const payments = lost.filter((s) => s.rawBody.includes('"payment.'));
    for (const one of lost.filter((s) => !payments.includes(s)))
      await send(w, one);
    expect(await spentProfit(w, "SECOND")).toBe(0n);
    for (const one of payments) await send(w, one);
    expect(await spentProfit(w, "SECOND")).toBe(parseUsd(50));
  });

  it("leaves declined, pending, undated and unknown rows alone", async () => {
    loseWebhooks(w);
    await w.sandbox.simulateTransaction(card.vibedCardId, {
      amount: parseUsd(10),
      merchant: "SHOP",
      outcome: "declined",
    });
    addRows(w, [
      { id: "row_pending", status: "pending" },
      { id: "row_unknown", status: "unknown" },
      { id: "row_reason", declineReason: "limit" },
      { id: "row_undated", date: null },
      { id: "row_zero", amount: parseUsd(0) },
    ]);
    expect(await runTick(w)).toMatchObject({ purchases: 0, errors: [] });
    expect(await kinds(w)).toEqual([]);

    // The same row, settled a minute later.
    addRows(w, [{ id: "row_settled" }]);
    w.clock.advance(MINUTE);
    expect((await runTick(w)).purchases).toBe(1);
  });

  it("does not store a webhook's pending row, so the settled one still counts", async () => {
    const lost = loseWebhooks(w);
    await buy(w, card, 10, "CAFE");
    await w.deliver();
    const body = JSON.parse(lost[0].rawBody);
    const rawBody = JSON.stringify({
      ...body,
      data: { ...body.data, status: "pending" },
    });
    const signature = createHmac("sha256", "whsec_fake")
      .update(rawBody)
      .digest("hex");
    await send(w, { rawBody, headers: { "x-vibed-signature": signature } });
    expect(await kinds(w)).toEqual([]);
    expect((await runTick(w)).purchases).toBe(1);
  });

  it("waits for a fresh list when Vibed's is stale", async () => {
    loseWebhooks(w);
    await buy(w, card, 10);
    const read = w.cards.cardTransactions;
    w.cards.cardTransactions = async (id) => ({
      ...(await read(id)),
      stale: true,
    });
    expect((await runTick(w)).purchases).toBe(0);
    w.cards.cardTransactions = read;
    w.clock.advance(MINUTE);
    expect((await runTick(w)).purchases).toBe(1);
  });

  it("never takes a load on the virtual card for a refund", async () => {
    await buy(w, card, 30, "CAFE");
    await w.deliver();
    const before = await books(w);
    addRows(w, [
      { id: "row_1", description: "Top up", amount: parseUsd(30) },
      { id: "row_2", description: "TOP-UP", amount: parseUsd(30) },
      // Vibed's words for this row are not confirmed.
      { id: "row_3", description: "Card funding", amount: parseUsd(30) },
      { id: "row_4", description: null, amount: parseUsd(30) },
    ]);
    expect(await runTick(w)).toMatchObject({ purchases: 0, errors: [] });
    expect(await books(w)).toEqual(before);

    // The same credit in a webhook that carries its row.
    w.vibed.refund(card.vibedCardId, {
      amount: parseUsd(30),
      merchant: "Top up",
    });
    await w.deliver();
    expect(await books(w)).toEqual(before);
  });
});

describe("a refund whose webhook never arrives", () => {
  let w: World;
  let card: LiveCard;
  beforeEach(async () => {
    w = await world();
    card = await load(w, 100, 40);
    w.clock.advance(MINUTE);
  });

  it("is found with its purchase, or after it", async () => {
    loseWebhooks(w);
    await buy(w, card, 30, "CAFE");
    w.clock.advance(MINUTE);
    w.vibed.refund(card.vibedCardId, {
      amount: parseUsd(30),
      merchant: "CAFE",
    });
    expect((await runTick(w)).purchases).toBe(2);
    expect(await spentProfit(w, "CAFE")).toBe(0n);

    await buy(w, card, 20, "SHOP");
    w.clock.advance(MINUTE);
    await runTick(w);
    expect(await spentProfit(w, "SHOP")).toBe(parseUsd(8));
    w.vibed.refund(card.vibedCardId, {
      amount: parseUsd(20),
      merchant: "SHOP",
    });
    w.clock.advance(MINUTE);
    expect((await runTick(w)).purchases).toBe(1);
    expect(await spentProfit(w, "SHOP")).toBe(0n);
  });

  it("takes the credit back when it is delivered before its purchase", async () => {
    const lost = loseWebhooks(w);
    await buy(w, card, 30, "CAFE");
    w.clock.advance(MINUTE);
    w.vibed.refund(card.vibedCardId, {
      amount: parseUsd(30),
      merchant: "CAFE",
    });
    await w.deliver();
    await send(w, lost[1]);
    expect(await kinds(w)).toEqual(["refund"]);
    await runTick(w);
    expect(await kinds(w)).toEqual(["purchase", "refund"]);
    expect(await spentProfit(w, "CAFE")).toBe(0n);
  });

  it("keeps a reference that comes with the later webhook", async () => {
    loseWebhooks(w);
    await buy(w, card, 30, "CAFE");
    w.clock.advance(2 * MINUTE);
    await buy(w, card, 30, "CAFE");
    await runTick(w);
    const [older] = await w.db.query<{ id: string }>(
      "SELECT id FROM card_transactions ORDER BY occurred_at",
    );
    w.clock.advance(2 * MINUTE);
    w.vibed.refund(card.vibedCardId, {
      amount: parseUsd(30),
      merchant: "CAFE",
    });
    await runTick(w);
    const refund = () =>
      one(
        w.db,
        `SELECT r.refund_of, r.refund_match, p.refunded FROM card_transactions r, card_transactions p
         WHERE r.kind = 'refund' AND p.id = $1`,
        [older.id],
      );
    expect(await refund()).toEqual({
      refund_of: null,
      refund_match: "inferred",
      refunded: "0",
    });
    const result = await notice(w, {
      card_id: card.vibedCardId,
      amount_usd: 30,
      merchant: "CAFE",
      is_credit: true,
      original_transaction_id: older.id,
    });
    expect(result.status).toBe(200);
    expect(await refund()).toEqual({
      refund_of: older.id,
      refund_match: "reference",
      refunded: parseUsd(30).toString(),
    });
  });
});

describe("how much one run reads", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });
  const wallet = (n: number) => `Trader${String(n).padStart(3, "0")}`;

  it("reads 5 virtual cards, the longest unread first", async () => {
    const cards: LiveCard[] = [];
    for (let i = 0; i < 8; i++)
      cards.push(await load(w, 10, 0, { wallet: wallet(i) }));
    w.clock.advance(MINUTE);
    const read = vi.spyOn(w.cards, "cardTransactions");
    await runTick(w);
    const first = read.mock.calls.map(([id]) => id);
    expect(new Set(first).size).toBe(5);
    // Each read can be cut short.
    expect(read.mock.calls[0][1]).toBeInstanceOf(AbortSignal);
    read.mockClear();
    w.clock.advance(MINUTE);
    await runTick(w);
    const second = read.mock.calls.map(([id]) => id);
    expect(second).toHaveLength(5);
    const missed = cards
      .map((card) => card.vibedCardId)
      .filter((id) => !first.includes(id));
    expect(new Set(second.slice(0, 3))).toEqual(new Set(missed));
  });

  it("goes on after a virtual card that fails, and does not let it block the rest", async () => {
    const logs = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = await load(w, 100, 40, { wallet: wallet(1) });
    const fine = await load(w, 100, 40, { wallet: wallet(2) });
    w.clock.advance(MINUTE);
    loseWebhooks(w);
    await buy(w, broken, 10, "BROKEN");
    await buy(w, fine, 10, "FINE");
    const read = w.cards.cardTransactions;
    w.cards.cardTransactions = (id) =>
      id === broken.vibedCardId
        ? Promise.reject(new VibedError(500, "BROKEN", "4242424242424242"))
        : read(id);
    expect(await runTick(w)).toMatchObject({
      purchases: 1,
      errors: ["purchases"],
    });
    expect(await spentProfit(w, "FINE")).toBe(parseUsd(4));
    expect(logs.mock.calls.join(" ")).not.toContain("4242");
    const waiting = await w.db.query(
      "SELECT id FROM cards WHERE history_checked_at = 0",
    );
    expect(waiting).toEqual([]);
    logs.mockRestore();
  });

  it("stops when Vibed says it is asked too often", async () => {
    const logs = vi.spyOn(console, "error").mockImplementation(() => {});
    for (let i = 0; i < 3; i++) await load(w, 10, 0, { wallet: wallet(i) });
    w.clock.advance(MINUTE);
    const read = vi
      .spyOn(w.cards, "cardTransactions")
      .mockRejectedValue(new VibedError(429, "RATE_LIMITED", "Slow down"));
    expect((await runTick(w)).errors).toEqual(["purchases"]);
    expect(read).toHaveBeenCalledTimes(1);
    logs.mockRestore();
  });

  it("stops after 20 seconds and leaves the others first in line", async () => {
    for (let i = 0; i < 4; i++) await load(w, 10, 0, { wallet: wallet(i) });
    w.clock.advance(MINUTE);
    const read = w.cards.cardTransactions;
    const slow = vi
      .spyOn(w.cards, "cardTransactions")
      .mockImplementation(async (id) => {
        w.clock.advance(10 * SECOND);
        return read(id);
      });
    await runTick(w);
    expect(slow).toHaveBeenCalledTimes(2);
    expect(
      await w.db.query("SELECT id FROM cards WHERE history_checked_at = 0"),
    ).toHaveLength(2);
  });

  it("reads only virtual cards that a trader has and that are switched on", async () => {
    const card = await load(w, 10, 0);
    await w.cards.issueCard({ type: "online", clientRef: "run" }, "k0");
    await payingSweep(w, { userId: card.userId });
    const failed = await load(w, 10, 0, { wallet: wallet(1) });
    await w.db.query("UPDATE cards SET state = 'failed' WHERE id = $1", [
      failed.cardId,
    ]);
    w.clock.advance(MINUTE);
    const read = vi.spyOn(w.cards, "cardTransactions");
    await runTick(w);
    expect(read.mock.calls.map(([id]) => id)).toEqual([card.vibedCardId]);
  });
});

describe("a refund that names no purchase, across two weeks", () => {
  /** $30 at 100% profit this week, then $30 at 20% the week after. */
  async function twoWeeks(
    w: World,
    merchants: [string, string],
    refund: { usd: number; merchant: string },
    order: number[],
  ) {
    const card = await load(w, 30, 30);
    const thisWeek = weekStart(w.clock.now());
    const sent = loseWebhooks(w);
    await buy(w, card, 30, merchants[0]);
    await w.vibed.deliverWebhooks();
    w.clock.advance(5 * DAY);
    const nextWeek = weekStart(w.clock.now());
    const second = await payingSweep(w, {
      userId: card.userId,
      amount: 30,
      proceeds: 30,
      profit: 6,
      topUpOf: card,
    });
    await w.sandbox.payPayment(second.payment.id);
    await w.vibed.deliverWebhooks();
    await buy(w, card, 30, merchants[1]);
    w.clock.advance(MINUTE);
    w.vibed.refund(card.vibedCardId, {
      amount: parseUsd(refund.usd),
      merchant: refund.merchant,
    });
    await w.vibed.deliverWebhooks();
    const rows = sent.filter((s) => s.rawBody.includes('"card.transaction"'));
    for (const s of sent.filter((s) => !rows.includes(s))) await send(w, s);
    expect(rows).toHaveLength(3);
    for (const index of order) await send(w, rows[index]);
    const score = async (since: number, until: number | null) =>
      BigInt((await scores(w.db, since, 1, until))[0]?.score ?? 0);
    return {
      first: await score(thisWeek, nextWeek),
      second: await score(nextWeek, null),
    };
  }
  const ORDERS = [
    [0, 1, 2],
    [0, 2, 1],
    [1, 0, 2],
    [1, 2, 0],
    [2, 0, 1],
    [2, 1, 0],
  ];

  it.each(
    ORDERS,
  )("belongs to its merchant's week, delivered %i %i %i", async (...order) => {
    const w = await world();
    // The newest purchase has the same amount and is not the one refunded.
    expect(
      await twoWeeks(
        w,
        ["CAFE", "BOOKS"],
        { usd: 30, merchant: "Cafe" },
        order,
      ),
    ).toEqual({ first: 0n, second: parseUsd(6) });
  });

  it.each(
    ORDERS,
  )("takes back the most credit when both fit, delivered %i %i %i", async (...order) => {
    const w = await world();
    expect(
      await twoWeeks(w, ["CAFE", "CAFE"], { usd: 15, merchant: "CAFE" }, order),
    ).toEqual({ first: parseUsd(15), second: parseUsd(6) });
  });
});
