import { MINUTE } from "@/adapters/clock";
import { verifyVibedSignature } from "@/adapters/vibed/signature";
import { parseEvent, WireError } from "@/adapters/vibed/wire";
import { type Load, loadFromSweep, outsideLoad } from "@/domain/attribution";
import type { CardState } from "@/domain/card-state";
import { type LoadId, newLoadId, type SweepId } from "@/domain/ids";
import type { Usd } from "@/domain/money";
import type { SweepState } from "@/domain/sweep-state";
import type { Chain } from "@/ports/chain";
import type { Clock } from "@/ports/clock";
import type { Db } from "@/ports/db";
import type { Payment, VibedCards, VibedEvent } from "@/ports/vibed-cards";
import type { Config } from "./config";
import { applyCardTransaction, isTopup, settleLedger } from "./ledger-store";
import { checkPayer, type Payer } from "./payer";
import { recordRunEvent } from "./sandbox-run";
import { transitionCard, transitionSweep, tryTransition } from "./transitions";

type WebhookDeps = {
  cards: Pick<VibedCards, "cardTransactions">;
  db: Db;
  clock: Clock;
  chain: Chain;
  config: Pick<Config, "webhookSecret" | "production">;
};

export type WebhookResult = {
  status: 200 | 400 | 401 | 503;
  body: { ok: boolean; duplicate?: boolean; error?: string };
};

/**
 * POST /api/webhooks/vibed. The order is fixed: check the signature on the
 * raw body, reject test events in production, store the event id, apply.
 * The id and the changes commit together, so a failed apply is retried and
 * a repeated event does nothing.
 */
export async function handleVibedWebhook(
  deps: WebhookDeps,
  rawBody: string,
  headers: Headers,
): Promise<WebhookResult> {
  const signature = headers.get("x-vibed-signature");
  if (!verifyVibedSignature(rawBody, signature, deps.config.webhookSecret)) {
    return { status: 401, body: { ok: false, error: "bad_signature" } };
  }
  let event: VibedEvent;
  try {
    event = parseEvent(JSON.parse(rawBody));
  } catch (error) {
    if (error instanceof WireError || error instanceof SyntaxError) {
      return { status: 400, body: { ok: false, error: "bad_event" } };
    }
    throw error;
  }
  const isTest = !event.livemode || headers.get("x-vibed-test") !== null;
  if (deps.config.production && isTest) {
    return { status: 400, body: { ok: false, error: "test_event" } };
  }

  // A run of /try keeps its events to itself and ends here.
  const run = await recordRunEvent(deps, event);
  if (run) {
    return {
      status: 200,
      body: run === "stored" ? { ok: true } : { ok: true, duplicate: true },
    };
  }

  if (event.type === "card.notice") {
    const notice = event;
    const [seen] = await deps.db.query(
      "SELECT id FROM webhook_events WHERE id=$1",
      [notice.id],
    );
    if (seen) return { status: 200, body: { ok: true, duplicate: true } };
    const [linked] = await deps.db.query(
      `SELECT id FROM cards WHERE vibed_card_id=$1
       UNION ALL SELECT id FROM sweeps WHERE id=$2 LIMIT 1`,
      [notice.cardId, notice.clientRef],
    );
    // Payment completion owns the load. Its matching credit must not undo a purchase.
    if (isTopup(notice.amount, notice.merchant) || !linked) {
      event = { ...notice, type: "unknown", rawType: "card.transaction" };
    } else {
      // Resolve the issuer's row ID before opening a database transaction.
      const history = await deps.cards
        .cardTransactions(notice.cardId)
        .catch(() => null);
      const matches = history?.rows.filter(
        (row) =>
          row.amount === notice.amount &&
          row.description === notice.merchant &&
          row.status.toLowerCase() === notice.status &&
          row.date !== null &&
          notice.createdAt !== null &&
          Math.abs(row.date - notice.createdAt) <= 60000,
      );
      if (!history || history.stale || matches?.length !== 1)
        return {
          status: 503,
          body: { ok: false, error: "transaction_pending" },
        };
      event = {
        ...notice,
        type: "card.transaction",
        transaction: {
          ...matches[0],
          purchaseId: matches[0].purchaseId ?? notice.purchaseId,
        },
      };
    }
  }
  // Also read before the transaction opens.
  const payer =
    event.type === "payment.completed"
      ? await checkPayer(deps, event.payment.id)
      : null;
  const now = deps.clock.now();
  const fresh = await deps.db.transaction(async (tx) => {
    const stored = await tx.query(
      "INSERT INTO webhook_events (id, type, received_at) VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING RETURNING id",
      [event.id, event.type === "unknown" ? event.rawType : event.type, now],
    );
    if (stored.length === 0) return false;
    await applyEvent(tx, now, event, payer);
    return true;
  });
  return {
    status: 200,
    body: fresh ? { ok: true } : { ok: true, duplicate: true },
  };
}

type CardRow = { id: string; user_id: string; state: CardState };
type SweepRow = {
  id: string;
  state: SweepState;
  card_id: string | null;
  payment_purpose: "card" | "topup" | null;
  sold_proceeds: string | null;
  realized_profit: string | null;
  sell_trade_id: string | null;
  load_amount: string | null;
  topup_event_id: string | null;
};

/** Our card for a Vibed card id, or for the sweep named in client_ref. */
async function findCard(
  tx: Db,
  vibedCardId: string,
  clientRef: string | null,
): Promise<CardRow | null> {
  const known = await tx.query<CardRow>(
    "SELECT id, user_id, state FROM cards WHERE vibed_card_id = $1",
    [vibedCardId],
  );
  if (known.length > 0) return known[0];
  if (!clientRef) return null;
  const ordered = await tx.query<CardRow>(
    `SELECT c.id, c.user_id, c.state FROM cards c JOIN sweeps s ON s.card_id = c.id
     WHERE s.id = $1 AND c.vibed_card_id IS NULL`,
    [clientRef],
  );
  if (ordered.length === 0) return null;
  await tx.query("UPDATE cards SET vibed_card_id = $1 WHERE id = $2", [
    vibedCardId,
    ordered[0].id,
  ]);
  return ordered[0];
}

async function sweepFor(tx: Db, payment: Payment): Promise<SweepRow | null> {
  const rows = await tx.query<SweepRow>(
    `SELECT id, state, card_id, payment_purpose, sold_proceeds, realized_profit, sell_trade_id,
            load_amount, topup_event_id
     FROM sweeps WHERE payment_id = $1 FOR UPDATE`,
    [payment.id],
  );
  return rows[0] ?? null;
}

async function applyEvent(
  tx: Db,
  now: number,
  event: VibedEvent,
  payer: Payer | null,
) {
  switch (event.type) {
    case "card.issued": {
      const card = await findCard(tx, event.cardId, event.clientRef);
      if (card) {
        await tryTransition(() => transitionCard(tx, now, card.id, "issued"));
      }
      return;
    }
    case "card.failed": {
      const card = await findCard(tx, event.cardId, event.clientRef);
      if (!card) return;
      const step = await tryTransition(() =>
        transitionCard(tx, now, card.id, "fail"),
      );
      if (step?.kind !== "moved") return;
      // The card never switched on. Vibed refunds our balance, not the card.
      const loaded = await tx.query<{ id: string }>(
        "SELECT id FROM sweeps WHERE card_id = $1 AND state = 'loaded'",
        [card.id],
      );
      for (const sweep of loaded) {
        await transitionSweep(tx, now, sweep.id, "card_cancelled", {
          failure: event.reason ?? "card_cancelled",
        });
      }
      return;
    }
    case "card.transaction": {
      const card = await findCard(tx, event.cardId, event.clientRef);
      if (!card) return;
      await applyCardTransaction(
        tx,
        now,
        { id: card.id, userId: card.user_id },
        event.transaction,
      );
      return;
    }
    case "topup.completed": {
      const card = await findCard(tx, event.cardId, event.clientRef);
      if (card) await topUpCompleted(tx, now, card.id, event);
      return;
    }
    case "payment.completed":
      return paymentCompleted(tx, now, event.payment, payer);
    case "payment.failed":
    case "payment.expired":
    case "payment.underpaid":
      return paymentEnded(tx, now, event.type, event.payment);
    // A 3-D Secure code is shown live to the card's owner and never stored.
    case "card.otp":
    case "topup.failed":
    case "balance.low":
    case "test.ping":
    case "unknown":
      return;
  }
}

/**
 * Applies a payment's status to its sweep. The webhook and the poll both
 * come through here, so whichever arrives first wins and the other is a
 * no-op. `payer` is checkPayer's answer for a completed payment.
 */
export async function applyPayment(
  tx: Db,
  now: number,
  payment: Payment,
  payer: Payer | null,
) {
  switch (payment.status) {
    case "completed":
      return paymentCompleted(tx, now, payment, payer);
    case "failed":
      return paymentEnded(tx, now, "payment.failed", payment);
    case "expired":
      return paymentEnded(tx, now, "payment.expired", payment);
    case "underpaid":
      return paymentEnded(tx, now, "payment.underpaid", payment);
    case "paid":
    case "processing": {
      const sweep = await sweepFor(tx, payment);
      if (sweep) {
        await tryTransition(() =>
          transitionSweep(tx, now, sweep.id, "transfer_confirmed"),
        );
      }
      return;
    }
    case "waiting":
      return;
  }
}

async function paymentCompleted(
  tx: Db,
  now: number,
  payment: Payment,
  payer: Payer | null,
) {
  const sweep = await sweepFor(tx, payment);
  if (!sweep?.card_id) return;
  if (!payer || payer.state === "pending") {
    // The money arrived but we can't say from whom yet. The tick asks again.
    await tryTransition(() =>
      transitionSweep(tx, now, sweep.id, "transfer_confirmed"),
    );
    await tx.query(
      "UPDATE sweeps SET completion_seen_at = COALESCE(completion_seen_at, $1) WHERE id = $2",
      [now, sweep.id],
    );
    return;
  }
  const step = await tryTransition(() =>
    transitionSweep(tx, now, sweep.id, "payment_completed", {
      loaded_amount: payment.amount,
      payer: payer.state,
      payer_signature: payer.state === "verified" ? payer.signature : null,
    }),
  );
  if (step?.kind !== "moved") return;

  if (payment.cardId) {
    await tx.query(
      "UPDATE cards SET vibed_card_id = $1 WHERE id = $2 AND vibed_card_id IS NULL",
      [payment.cardId, sweep.card_id],
    );
  }
  const cardId = sweep.card_id;
  await tryTransition(() => transitionCard(tx, now, cardId, "issued"));

  if (payer.state === "unverified") {
    return addLoad(
      tx,
      cardId,
      outsideLoad({
        id: newLoadId() as LoadId,
        amount: payment.amount,
        at: now,
      }),
      sweep.id,
    );
  }

  // A sell of a token below the liquidity floor loads the card with no profit.
  const sells = await tx.query<{ eligible: boolean }>(
    "SELECT eligible FROM trades WHERE id = $1",
    [sweep.sell_trade_id],
  );
  const counted = sells[0]?.eligible ? BigInt(sweep.realized_profit ?? 0) : 0n;
  const load = loadFromSweep({
    id: newLoadId() as LoadId,
    sweepId: sweep.id as SweepId,
    amount: payment.amount,
    realizedProfit: counted as Usd,
    soldProceeds: BigInt(sweep.sold_proceeds ?? 0) as Usd,
    at: now,
  });
  await addLoad(tx, cardId, load, null);
}

/** `outsideRef` names what an outside load came from: an event or a cash-out. */
async function addLoad(
  tx: Db,
  cardId: string,
  load: Load,
  outsideRef: string | null,
) {
  const added = await tx.query(
    `INSERT INTO loads (id, card_id, sweep_id, amount, profit, remaining, created_at, outside_ref)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING id`,
    [
      load.id,
      cardId,
      load.sweepId,
      load.amount,
      load.profit,
      load.remaining,
      load.at,
      outsideRef,
    ],
  );
  // A purchase can be recorded before the load that paid for it.
  if (added.length > 0) await settleLedger(tx, cardId);
}

/** A cash-out's own notice arrives with its payment, not long after it. */
const OWN_NOTICE = 10 * MINUTE;

/**
 * Money that reached the card without a cash-out is a load with no profit. It
 * has to be known, or a later purchase would seem paid from profit alone.
 */
async function topUpCompleted(
  tx: Db,
  now: number,
  cardId: string,
  event: { id: string; amount: Usd | null; createdAt: number | null },
) {
  if (event.amount === null || event.amount <= 0n) {
    console.error("[webhook] topup.completed has no amount");
    return;
  }
  // GUESS (VIBED.md unknown 6): a cash-out's payment may send this event too,
  // before or after payment.completed. client_ref can't tell them apart: a card
  // keeps the reference of the cash-out that ordered it. So a cash-out of the
  // same amount that is on its way or just landed takes one such event as its own.
  const own = await tx.query(
    `UPDATE sweeps SET topup_event_id = $1 WHERE id = (
       SELECT id FROM sweeps
       WHERE card_id = $2 AND topup_event_id IS NULL
         AND COALESCE(loaded_amount, load_amount) = $3
         AND (state IN ('paying', 'loading') OR (state = 'loaded' AND updated_at >= $4))
       ORDER BY state = 'paying', created_at LIMIT 1 FOR UPDATE
     ) RETURNING id`,
    [event.id, cardId, event.amount, now - OWN_NOTICE],
  );
  if (own.length > 0) return;
  await addLoad(
    tx,
    cardId,
    outsideLoad({
      id: newLoadId() as LoadId,
      amount: event.amount,
      at: Math.min(event.createdAt ?? now, now),
    }),
    event.id,
  );
}

async function paymentEnded(
  tx: Db,
  now: number,
  type: "payment.failed" | "payment.expired" | "payment.underpaid",
  payment: Payment,
) {
  const sweep = await sweepFor(tx, payment);
  if (!sweep) return;
  const event =
    type === "payment.expired"
      ? "payment_expired"
      : type === "payment.underpaid"
        ? "payment_underpaid"
        : sweep.state === "loaded"
          ? "card_cancelled"
          : "payment_failed";
  const step = await tryTransition(() =>
    transitionSweep(tx, now, sweep.id, event, {
      failure: payment.error ?? type.replace("payment.", ""),
    }),
  );
  // The top-up it took as its own was someone else's money after all.
  if (
    step?.kind === "moved" &&
    event !== "card_cancelled" &&
    sweep.topup_event_id &&
    sweep.load_amount &&
    sweep.card_id
  ) {
    await addLoad(
      tx,
      sweep.card_id,
      outsideLoad({
        id: newLoadId() as LoadId,
        amount: BigInt(sweep.load_amount) as Usd,
        at: now,
      }),
      sweep.topup_event_id,
    );
  }
  // A first card whose payment ended has no card behind it. Let the user order again.
  if (
    step?.kind === "moved" &&
    sweep.payment_purpose === "card" &&
    sweep.card_id
  ) {
    const cardId = sweep.card_id;
    await tryTransition(() => transitionCard(tx, now, cardId, "fail"));
  }
}
