import {
  apply,
  type Draw,
  type Ledger,
  type LedgerEvent,
  type Load,
  type Purchase,
  spentProfit,
} from "@/domain/attribution";
import { categoryFor } from "@/domain/category";
import { type LoadId, newReceiptId, type SweepId } from "@/domain/ids";
import type { Usd } from "@/domain/money";
import type { Db } from "@/ports/db";
import type { CardTransactionRow } from "@/ports/vibed-cards";

/** Reads one card's ledger and locks the card row until the transaction ends. */
export async function loadLedger(tx: Db, cardId: string): Promise<Ledger> {
  await tx.query("SELECT id FROM cards WHERE id = $1 FOR UPDATE", [cardId]);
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
  const transactions = await tx.query<{
    id: string;
    kind: string;
    amount: string;
    refunded: string;
    occurred_at: string;
  }>(
    "SELECT id, kind, amount, refunded, occurred_at FROM card_transactions WHERE card_id = $1 AND kind IN ('purchase', 'refund')",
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
  const drawsOf = new Map<string, Draw[]>();
  for (const row of draws) {
    const list = drawsOf.get(row.transaction_id) ?? [];
    list.push({
      loadId: row.load_id as LoadId,
      drawn: BigInt(row.drawn) as Usd,
      profit: BigInt(row.profit) as Usd,
    });
    drawsOf.set(row.transaction_id, list);
  }
  return {
    loads: loads.map(
      (row): Load => ({
        id: row.id as LoadId,
        sweepId: row.sweep_id as SweepId | null,
        amount: BigInt(row.amount) as Usd,
        profit: BigInt(row.profit) as Usd,
        remaining: BigInt(row.remaining) as Usd,
        at: Number(row.created_at),
      }),
    ),
    purchases: transactions
      .filter((row) => row.kind === "purchase")
      .map(
        (row): Purchase => ({
          id: row.id,
          amount: BigInt(row.amount) as Usd,
          at: Number(row.occurred_at),
          refunded: BigInt(row.refunded) as Usd,
          draws: drawsOf.get(row.id) ?? [],
        }),
      ),
    refundIds: transactions
      .filter((row) => row.kind === "refund")
      .map((row) => row.id),
  };
}

/** Writes what an event changed: load remainders, and each touched purchase. */
async function saveLedger(tx: Db, before: Ledger, after: Ledger) {
  const loadsBefore = new Map(before.loads.map((load) => [load.id, load]));
  for (const load of after.loads) {
    if (loadsBefore.get(load.id)?.remaining !== load.remaining) {
      await tx.query("UPDATE loads SET remaining = $1 WHERE id = $2", [
        load.remaining,
        load.id,
      ]);
    }
  }
  const purchasesBefore = new Map(before.purchases.map((p) => [p.id, p]));
  for (const purchase of after.purchases) {
    if (purchasesBefore.get(purchase.id) === purchase) continue;
    await tx.query(
      "UPDATE card_transactions SET refunded = $1, spent_profit = $2 WHERE id = $3",
      [purchase.refunded, spentProfit(purchase), purchase.id],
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
 * Stores one card transaction and applies it to the card's ledger.
 * The transaction id is the key, so the same row is applied once.
 */
export async function applyCardTransaction(
  tx: Db,
  now: number,
  card: { id: string; userId: string },
  row: CardTransactionRow,
): Promise<boolean> {
  const kind = kindOf(row);
  const amount = (row.amount < 0n ? -row.amount : row.amount) as Usd;
  const occurredAt = row.date ?? now;
  const before = await loadLedger(tx, card.id);
  // A reference we can't place would drop the refund and leave the score too
  // high, so it falls back to the rule for a refund that names no purchase.
  const purchaseId =
    kind === "refund" &&
    before.purchases.some((purchase) => purchase.id === row.purchaseId)
      ? (row.purchaseId as string)
      : undefined;
  const inserted = await tx.query(
    `INSERT INTO card_transactions
       (id, card_id, kind, amount, status, merchant, decline_reason, occurred_at, created_at,
        refund_of, refund_match)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [
      row.id,
      card.id,
      kind,
      amount,
      row.status,
      row.description,
      row.declineReason,
      occurredAt,
      now,
      kind === "refund" ? row.purchaseId : null,
      kind === "refund" ? (purchaseId ? "reference" : "newest_purchase") : null,
    ],
  );
  if (inserted.length === 0) return false;
  if (kind === "decline") return true;

  const event: LedgerEvent =
    kind === "purchase"
      ? { kind: "purchase", id: row.id, amount, at: occurredAt }
      : { kind: "refund", id: row.id, amount, purchaseId };
  await saveLedger(tx, before, apply(before, event));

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
