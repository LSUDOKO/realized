import {
  type Draw,
  type LedgerEvent,
  replay,
  sameMerchant,
  spentProfit,
} from "@/domain/attribution";
import { categoryFor } from "@/domain/category";
import { type LoadId, newReceiptId, type SweepId } from "@/domain/ids";
import type { Usd } from "@/domain/money";
import type { Db } from "@/ports/db";
import type { CardTransactionRow } from "@/ports/vibed-cards";
import type { Deps } from "./deps";

const lockCard = (tx: Db, cardId: string) =>
  tx.query("SELECT id FROM cards WHERE id = $1 FOR UPDATE", [cardId]);

/** A purchase's stored result, to see whether a replay changed it. */
const drawKey = (refunded: bigint, spent: bigint, draws: readonly Draw[]) =>
  [
    refunded,
    spent,
    ...draws.map((draw) => `${draw.loadId}:${draw.drawn}:${draw.profit}`),
  ].join();

/**
 * Works out one card's whole ledger again from its stored loads and rows, and
 * writes what changed. It runs after every new load or row, so one that comes
 * late ends as if it had come on time.
 * ponytail: replays every row of the card each time. Keep a checkpoint if one
 * card ever has thousands of them.
 */
export async function settleLedger(tx: Db, cardId: string): Promise<void> {
  await lockCard(tx, cardId);
  const loads = await tx.query<{
    id: string;
    sweep_id: string | null;
    amount: string;
    profit: string;
    remaining: string;
    created_at: string;
  }>(
    "SELECT id, sweep_id, amount, profit, remaining, created_at FROM loads WHERE card_id = $1",
    [cardId],
  );
  const rows = await tx.query<{
    id: string;
    kind: "purchase" | "refund";
    amount: string;
    refunded: string;
    spent_profit: string;
    merchant: string | null;
    refund_of: string | null;
    occurred_at: string;
  }>(
    `SELECT id, kind, amount, refunded, spent_profit, merchant, refund_of, occurred_at
     FROM card_transactions WHERE card_id = $1 AND kind IN ('purchase', 'refund')`,
    [cardId],
  );
  const draws = await tx.query<{
    transaction_id: string;
    load_id: string;
    drawn: string;
    profit: string;
  }>(
    `SELECT a.transaction_id, a.load_id, a.drawn, a.profit
     FROM attributions a JOIN card_transactions t ON t.id = a.transaction_id
     WHERE t.card_id = $1 ORDER BY a.transaction_id, a.seq`,
    [cardId],
  );

  const ledger = replay([
    ...loads.map(
      (row): LedgerEvent => ({
        kind: "load",
        load: {
          id: row.id as LoadId,
          sweepId: row.sweep_id as SweepId | null,
          amount: BigInt(row.amount) as Usd,
          profit: BigInt(row.profit) as Usd,
          remaining: BigInt(row.amount) as Usd,
          at: Number(row.created_at),
        },
      }),
    ),
    ...rows.map(
      (row): LedgerEvent => ({
        kind: row.kind,
        id: row.id,
        amount: BigInt(row.amount) as Usd,
        at: Number(row.occurred_at),
        merchant: row.merchant,
        purchaseId: row.refund_of,
      }),
    ),
  ]);

  const remainingBefore = new Map(
    loads.map((row) => [row.id, BigInt(row.remaining)]),
  );
  for (const load of ledger.loads) {
    if (remainingBefore.get(load.id) !== load.remaining) {
      await tx.query("UPDATE loads SET remaining = $1 WHERE id = $2", [
        load.remaining,
        load.id,
      ]);
    }
  }
  const drawsBefore = new Map<string, Draw[]>();
  for (const row of draws) {
    const list = drawsBefore.get(row.transaction_id) ?? [];
    list.push({
      loadId: row.load_id as LoadId,
      drawn: BigInt(row.drawn) as Usd,
      profit: BigInt(row.profit) as Usd,
    });
    drawsBefore.set(row.transaction_id, list);
  }
  const before = new Map(
    rows.map((row) => [
      row.id,
      drawKey(
        BigInt(row.refunded),
        BigInt(row.spent_profit),
        drawsBefore.get(row.id) ?? [],
      ),
    ]),
  );
  for (const purchase of ledger.purchases) {
    const spent = spentProfit(purchase);
    if (
      before.get(purchase.id) ===
      drawKey(purchase.refunded, spent, purchase.draws)
    ) {
      continue;
    }
    await tx.query(
      "UPDATE card_transactions SET refunded = $1, spent_profit = $2 WHERE id = $3",
      [purchase.refunded, spent, purchase.id],
    );
    await tx.query("DELETE FROM attributions WHERE transaction_id = $1", [
      purchase.id,
    ]);
    for (const [seq, draw] of purchase.draws.entries()) {
      await tx.query(
        "INSERT INTO attributions (transaction_id, load_id, seq, drawn, profit) VALUES ($1, $2, $3, $4, $5)",
        [purchase.id, draw.loadId, seq, draw.drawn, draw.profit],
      );
    }
  }
  if (rows.some((row) => row.kind === "refund")) {
    await tx.query(
      `UPDATE card_transactions r SET refund_match = CASE WHEN EXISTS (
         SELECT 1 FROM card_transactions p
         WHERE p.id = r.refund_of AND p.card_id = r.card_id AND p.kind = 'purchase'
       ) THEN 'reference' ELSE 'inferred' END
       WHERE r.card_id = $1 AND r.kind = 'refund'`,
      [cardId],
    );
  }
}

export type TransactionKind = "purchase" | "decline" | "refund";

// GUESS (VIBED.md unknowns 1 and 2): a declined row says so in its status, a
// purchase has a negative amount, and money coming back has a positive one.
export function kindOf(row: CardTransactionRow): TransactionKind {
  if (row.declineReason || /declin|fail|reject/i.test(row.status)) {
    return "decline";
  }
  return row.amount > 0n ? "refund" : "purchase";
}

function slug(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join("");
}

/**
 * Money put on the card. Its load comes from the payment, so this credit is
 * neither a purchase nor a refund. "Top up" is what the sandbox's webhook says.
 */
export const isTopup = (amount: Usd, merchant: string | null): boolean =>
  amount > 0n && /^top[ -]?up$/i.test(merchant?.trim() ?? "");

/**
 * Stores one card transaction and settles the card's ledger. The transaction
 * id is the key, so the webhook and the minute check store a row once between
 * them. Returns whether the row was new.
 */
export async function applyCardTransaction(
  tx: Db,
  now: number,
  card: { id: string; userId: string },
  row: CardTransactionRow,
): Promise<boolean> {
  // GUESS (VIBED.md unknown 1): a charge that isn't final says so in its
  // status. Its id must stay free for the final row.
  if (
    /pending|processing/i.test(row.status) ||
    isTopup(row.amount, row.description)
  ) {
    return false;
  }
  const kind = kindOf(row);
  const amount = (row.amount < 0n ? -row.amount : row.amount) as Usd;
  await lockCard(tx, card.id);
  const inserted = await tx.query(
    `INSERT INTO card_transactions
       (id, card_id, kind, amount, status, merchant, decline_reason, occurred_at, created_at, refund_of)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [
      row.id,
      card.id,
      kind,
      amount,
      row.status,
      row.description,
      row.declineReason,
      row.date ?? now,
      now,
      kind === "refund" ? row.purchaseId : null,
    ],
  );
  if (inserted.length === 0) {
    // The webhook can name the purchase when the stored row did not.
    if (kind !== "refund" || !row.purchaseId) return false;
    const named = await tx.query(
      `UPDATE card_transactions SET refund_of = $1
       WHERE id = $2 AND card_id = $3 AND kind = 'refund' AND refund_of IS NULL RETURNING id`,
      [row.purchaseId, row.id, card.id],
    );
    if (named.length > 0) await settleLedger(tx, card.id);
    return false;
  }
  if (kind === "decline") return true;
  await settleLedger(tx, card.id);

  if (kind === "purchase") {
    await tx.query(
      `INSERT INTO receipts (id, slug, transaction_id, user_id, category, created_at)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (transaction_id) DO NOTHING`,
      [
        newReceiptId(),
        slug(),
        row.id,
        card.userId,
        categoryFor(row.description),
        now,
      ],
    );
  }
  return true;
}

export type HistoryCard = {
  id: string;
  user_id: string;
  vibed_card_id: string;
  history_checked_at: string;
};

/** Vibed's Cards API documents no time limit, so one slow answer gets this long. */
const READ_TIMEOUT = 5_000;

/**
 * Reads one card's history at Vibed and stores the purchases and refunds that
 * no webhook brought. Returns how many. Only a final row with a date counts.
 */
export async function recoverTransactions(
  deps: Pick<Deps, "db" | "clock" | "cards">,
  card: HistoryCard,
): Promise<number> {
  // Marked before the read: a card that fails goes to the back of the line,
  // and of two runs at once only one reads it.
  const [claimed] = await deps.db.query<{
    known: { id: string; kind: string; merchant: string | null }[];
  }>(
    `UPDATE cards SET history_checked_at = $1 WHERE id = $2 AND history_checked_at = $3
     RETURNING (
       SELECT COALESCE(json_agg(json_build_object('id', t.id, 'kind', t.kind, 'merchant', t.merchant)), '[]')
       FROM card_transactions t WHERE t.card_id = cards.id
     ) AS known`,
    [deps.clock.now(), card.id, card.history_checked_at],
  );
  if (!claimed) return 0;
  const { rows, stale } = await deps.cards.cardTransactions(
    card.vibed_card_id,
    AbortSignal.timeout(READ_TIMEOUT),
  );
  if (stale) return 0;

  const known = new Set(claimed.known.map((row) => row.id));
  // GUESS (VIBED.md unknown 1): "success" is the only final status seen.
  const final = rows.filter(
    (row) =>
      row.status.toLowerCase() === "success" &&
      !row.declineReason &&
      row.date !== null &&
      row.amount !== 0n,
  );
  const purchases = [
    ...claimed.known.filter((row) => row.kind === "purchase"),
    ...final
      .filter((row) => row.amount < 0n)
      .map((row) => ({ id: row.id, merchant: row.description })),
  ];
  const missing = final.filter(
    (row) =>
      !known.has(row.id) &&
      // GUESS (VIBED.md unknown 2): what the history calls a top-up is not
      // confirmed, so a credit is a refund only if it points at a purchase.
      (row.amount < 0n ||
        purchases.some(
          (purchase) =>
            purchase.id === row.purchaseId ||
            sameMerchant(purchase.merchant, row.description),
        )),
  );
  if (missing.length === 0) return 0;
  return deps.db.transaction(async (tx) => {
    let stored = 0;
    for (const row of missing) {
      const isNew = await applyCardTransaction(
        tx,
        deps.clock.now(),
        { id: card.id, userId: card.user_id },
        row,
      );
      if (isNew) stored += 1;
    }
    return stored;
  });
}
