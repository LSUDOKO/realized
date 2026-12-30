import { DAY } from "@/adapters/clock";
import type { Usd } from "@/domain/money";
import {
  describeTrigger,
  type RuleShape,
  type TriggerKind,
} from "@/domain/rules";
import type { Db } from "@/ports/db";
import type { Session } from "./auth";
import type { Deps } from "./deps";
import { gateFor } from "./gate";
import { badRequest, HttpError } from "./http";
import { standing, weekName, weekStart } from "./leaderboard";
import { createRule, type RuleView } from "./rules";

const HANDLE = /^[a-z0-9_]{3,20}$/;
// Names a path or a role could be mistaken for.
const RESERVED = new Set([
  "admin",
  "api",
  "app",
  "card",
  "cash_out",
  "judges",
  "leaderboard",
  "me",
  "new",
  "null",
  "profile",
  "realized",
  "receipts",
  "rules",
  "settings",
  "support",
  "trade",
  "undefined",
  "vibed",
]);

type UserRow = {
  id: string;
  wallet: string;
  handle: string | null;
  is_public: boolean;
  telegram_chat_id: string | null;
  created_at: string;
};

async function userById(db: Db, id: string): Promise<UserRow> {
  const rows = await db.query<UserRow>("SELECT * FROM users WHERE id = $1", [
    id,
  ]);
  if (!rows[0]) throw new HttpError(401, "signed_out", "Sign in again.");
  return rows[0];
}

export async function publicUser(db: Db, handle: unknown): Promise<UserRow> {
  const rows =
    typeof handle === "string"
      ? await db.query<UserRow>(
          "SELECT * FROM users WHERE handle = $1 AND is_public",
          [handle.toLowerCase()],
        )
      : [];
  // A private profile and a missing one look the same from outside.
  if (!rows[0])
    throw new HttpError(
      404,
      "unknown_profile",
      "There is no public profile with that name.",
    );
  return rows[0];
}

/* ---------- receipts ---------- */

export type PaidBy = {
  symbol: string;
  mint: string;
  /** Sell price over average cost, rounded down to two decimals. */
  multiple: number | null;
};

export type ReceiptView = {
  id: string;
  slug: string;
  category: string;
  amount: Usd;
  refunded: Usd;
  spentProfit: Usd;
  /** Null on a public view unless the owner chose to show it. */
  merchant: string | null;
  paidBy: PaidBy | null;
  shared: boolean;
  showMerchant: boolean;
  occurredAt: number;
};

type ReceiptRow = {
  id: string;
  slug: string;
  transaction_id: string;
  user_id: string;
  category: string;
  show_merchant: boolean;
  shared: boolean;
  amount: string;
  refunded: string;
  spent_profit: string;
  merchant: string | null;
  occurred_at: string;
};

const RECEIPTS = `SELECT r.id, r.slug, r.transaction_id, r.user_id, r.category, r.show_merchant, r.shared,
    t.amount, t.refunded, t.spent_profit, t.merchant, t.occurred_at
  FROM receipts r JOIN card_transactions t ON t.id = r.transaction_id`;

/** The token behind the largest draw of each purchase. None when outside money paid most. */
async function paidByFor(
  db: Db,
  transactionIds: string[],
): Promise<Map<string, PaidBy>> {
  const found = new Map<string, PaidBy>();
  const seen = new Set<string>();
  if (transactionIds.length === 0) return found;
  const rows = await db.query<{
    transaction_id: string;
    symbol: string | null;
    mint: string | null;
    usdc_amount: string | null;
    token_amount: string | null;
    known_qty: string | null;
    known_cost: string | null;
  }>(
    `SELECT a.transaction_id, s.symbol, s.mint, tr.usdc_amount, tr.token_amount, tr.known_qty, tr.known_cost
     FROM attributions a
     JOIN loads l ON l.id = a.load_id
     LEFT JOIN sweeps s ON s.id = l.sweep_id
     LEFT JOIN trades tr ON tr.id = s.sell_trade_id
     WHERE a.transaction_id = ANY($1::text[]) AND a.drawn > 0
     ORDER BY a.drawn DESC, a.seq`,
    [transactionIds],
  );
  for (const row of rows) {
    if (seen.has(row.transaction_id)) continue;
    seen.add(row.transaction_id);
    if (!row.symbol || !row.mint) continue;
    let multiple: number | null = null;
    const sold = BigInt(row.token_amount ?? 0);
    const known = BigInt(row.known_qty ?? 0);
    const cost = BigInt(row.known_cost ?? 0);
    if (sold > 0n && known > 0n && cost > 0n) {
      const knownProceeds = (BigInt(row.usdc_amount ?? 0) * known) / sold;
      multiple = Number((knownProceeds * 100n) / cost) / 100;
    }
    found.set(row.transaction_id, {
      symbol: row.symbol,
      mint: row.mint,
      multiple,
    });
  }
  return found;
}

async function toViews(
  db: Db,
  rows: ReceiptRow[],
  owner: boolean,
): Promise<ReceiptView[]> {
  const paid = await paidByFor(
    db,
    rows.map((row) => row.transaction_id),
  );
  return rows.map((row) => ({
    id: row.id,
    slug: row.slug,
    category: row.category,
    amount: BigInt(row.amount) as Usd,
    refunded: BigInt(row.refunded) as Usd,
    spentProfit: BigInt(row.spent_profit) as Usd,
    merchant: owner || row.show_merchant ? row.merchant : null,
    paidBy: paid.get(row.transaction_id) ?? null,
    shared: row.shared,
    showMerchant: row.show_merchant,
    occurredAt: Number(row.occurred_at),
  }));
}

/** The signed-in trader's own receipts, newest first. */
export async function listReceipts(
  deps: Deps,
  session: Session,
): Promise<ReceiptView[]> {
  const rows = await deps.db.query<ReceiptRow>(
    `${RECEIPTS} WHERE r.user_id = $1 ORDER BY t.occurred_at DESC, r.id DESC LIMIT 100`,
    [session.userId],
  );
  return toViews(deps.db, rows, true);
}

export async function shareReceipt(
  deps: Deps,
  session: Session,
  id: unknown,
  input: { shared?: unknown; showMerchant?: unknown },
): Promise<ReceiptView> {
  if (typeof input.shared !== "boolean") {
    throw badRequest("bad_request", "Say whether the receipt is shared.");
  }
  const updated = await deps.db.query(
    `UPDATE receipts SET shared = $1, show_merchant = $2, shared_at = CASE WHEN $1 THEN $3::bigint ELSE NULL END
     WHERE id = $4 AND user_id = $5 RETURNING id`,
    [
      input.shared,
      input.shared && input.showMerchant === true,
      deps.clock.now(),
      typeof id === "string" ? id : "",
      session.userId,
    ],
  );
  if (updated.length === 0) {
    throw new HttpError(
      404,
      "unknown_receipt",
      "We have no receipt with that id.",
    );
  }
  const rows = await deps.db.query<ReceiptRow>(`${RECEIPTS} WHERE r.id = $1`, [
    id,
  ]);
  return (await toViews(deps.db, rows, true))[0];
}

/** A shared receipt, for anyone with the link. */
export async function getSharedReceipt(
  deps: Pick<Deps, "db">,
  slug: unknown,
): Promise<ReceiptView & { trader: string | null }> {
  const rows =
    typeof slug === "string"
      ? await deps.db.query<ReceiptRow>(
          `${RECEIPTS} WHERE r.slug = $1 AND r.shared`,
          [slug],
        )
      : [];
  if (!rows[0])
    throw new HttpError(
      404,
      "unknown_receipt",
      "There is no shared receipt at this link.",
    );
  const [receipt] = await toViews(deps.db, rows, false);
  const owner = await deps.db.query<UserRow>(
    "SELECT * FROM users WHERE id = $1",
    [rows[0].user_id],
  );
  return {
    ...receipt,
    trader: owner[0]?.is_public ? owner[0].handle : null,
  };
}

/** What a trader shared, newest first. Times are optional bounds. */
export async function sharedReceipts(
  db: Db,
  userId: string,
  since = 0,
  until: number | null = null,
): Promise<ReceiptView[]> {
  const rows = await db.query<ReceiptRow>(
    `${RECEIPTS} WHERE r.user_id = $1 AND r.shared AND t.occurred_at >= $2
       AND ($3::bigint IS NULL OR t.occurred_at < $3::bigint)
     ORDER BY t.occurred_at DESC, r.id DESC LIMIT 50`,
    [userId, since, until],
  );
  return toViews(db, rows, false);
}

/** The newest shared receipts, for the landing page. */
export async function latestSharedReceipts(
  deps: Pick<Deps, "db">,
  limit = 3,
): Promise<(ReceiptView & { trader: string | null })[]> {
  const rows = await deps.db.query<
    ReceiptRow & { handle: string | null; is_public: boolean }
  >(
    `SELECT r.id, r.slug, r.transaction_id, r.user_id, r.category, r.show_merchant, r.shared,
       t.amount, t.refunded, t.spent_profit, t.merchant, t.occurred_at, u.handle, u.is_public
     FROM receipts r
     JOIN card_transactions t ON t.id = r.transaction_id
     JOIN users u ON u.id = r.user_id
     WHERE r.shared ORDER BY r.shared_at DESC, r.id DESC LIMIT $1`,
    [limit],
  );
  const views = await toViews(deps.db, rows, false);
  return views.map((view, index) => ({
    ...view,
    trader: rows[index].is_public ? rows[index].handle : null,
  }));
}

/* ---------- profiles ---------- */

export type PublicRule = RuleShape & {
  symbol: string;
  mint: string;
  trigger: string;
};

async function publicRules(db: Db, userId: string): Promise<PublicRule[]> {
  const rows = await db.query<{
    mint: string;
    symbol: string | null;
    trigger_kind: TriggerKind;
    trigger_value: string;
    share_bps: number;
  }>(
    `SELECT r.mint, p.symbol, r.trigger_kind, r.trigger_value, r.share_bps
     FROM rules r LEFT JOIN positions p ON p.wallet = r.wallet AND p.mint = r.mint
     WHERE r.user_id = $1 AND r.state = 'active' AND r.trigger_kind = 'multiple'
     ORDER BY r.created_at, r.id`,
    [userId],
  );
  // Only the shape: a multiple and a share. No price, amount or entry.
  return rows.map((row) => {
    const shape: RuleShape = {
      triggerKind: row.trigger_kind,
      triggerValue: BigInt(row.trigger_value),
      shareBps: Number(row.share_bps),
    };
    return {
      symbol: row.symbol ?? "?",
      mint: row.mint,
      ...shape,
      trigger: describeTrigger(shape),
    };
  });
}

export async function getProfile(
  deps: Pick<Deps, "db" | "clock" | "chain" | "config">,
  handle: unknown,
) {
  const user = await publicUser(deps.db, handle);
  const monday = weekStart(deps.clock.now());
  const [all, week] = await Promise.all([
    standing(deps, user.id, "all"),
    standing(deps, user.id, "week"),
  ]);
  return {
    handle: user.handle as string,
    joinedAt: Number(user.created_at),
    holder: (await gateFor(deps, user.wallet)).holder,
    scoreAll: all.score,
    scoreWeek: week.score,
    week: weekName(monday),
    lastWeek: weekName(monday - 7 * DAY),
    rank: all.rank,
    rankWeek: week.rank,
    receipts: await sharedReceipts(deps.db, user.id),
    rules: await publicRules(deps.db, user.id),
  };
}

/** The signed-in trader's own numbers and settings. */
export async function myProfile(deps: Deps, session: Session) {
  const user = await userById(deps.db, session.userId);
  const [realized] = await deps.db.query<{ total: string }>(
    "SELECT COALESCE(SUM(realized_profit), 0) AS total FROM trades WHERE user_id = $1 AND side = 'sell' AND eligible",
    [user.id],
  );
  // Each load's share of profit, on what is still on the card. Rounded down.
  const [onCard] = await deps.db.query<{ total: string }>(
    `SELECT COALESCE(SUM((l.profit::numeric * l.remaining) / l.amount), 0)::bigint AS total
     FROM loads l JOIN cards c ON c.id = l.card_id WHERE c.user_id = $1`,
    [user.id],
  );
  const [all, week] = await Promise.all([
    standing(deps, user.id, "all"),
    standing(deps, user.id, "week"),
  ]);
  return {
    wallet: user.wallet,
    handle: user.handle,
    isPublic: user.is_public,
    telegramChatId: user.telegram_chat_id,
    realizedProfit: BigInt(realized.total) as Usd,
    spentProfit: all.score,
    spentProfitWeek: week.score,
    profitOnCard: BigInt(onCard.total) as Usd,
    rank: all.rank,
    rankWeek: week.rank,
    gate: await gateFor(deps, user.wallet),
  };
}

export async function updateProfile(
  deps: Deps,
  session: Session,
  input: { handle?: unknown; isPublic?: unknown },
) {
  const user = await userById(deps.db, session.userId);
  let handle = user.handle;
  if (input.handle !== undefined) {
    if (typeof input.handle !== "string")
      throw badRequest("bad_handle", "A handle is text.");
    const wanted = input.handle.trim().toLowerCase();
    if (!HANDLE.test(wanted) || RESERVED.has(wanted)) {
      throw badRequest(
        "bad_handle",
        "A handle is 3 to 20 letters, numbers or underscores, and not a reserved word.",
      );
    }
    handle = wanted;
  }
  let isPublic = user.is_public;
  if (input.isPublic !== undefined) {
    if (typeof input.isPublic !== "boolean")
      throw badRequest("bad_request", "Public is true or false.");
    isPublic = input.isPublic;
  }
  if (isPublic && !handle) {
    throw badRequest(
      "handle_needed",
      "Choose a handle before making your profile public.",
    );
  }
  try {
    await deps.db.query(
      "UPDATE users SET handle = $1, is_public = $2 WHERE id = $3",
      [handle, isPublic, user.id],
    );
  } catch (error) {
    const taken = await deps.db.query(
      "SELECT id FROM users WHERE handle = $1 AND id <> $2",
      [handle, user.id],
    );
    if (taken.length > 0)
      throw new HttpError(409, "handle_taken", "That handle is taken.");
    throw error;
  }
  return myProfile(deps, session);
}

/**
 * Copies a public trader's rule shapes onto the follower's own positions:
 * the multiple and the share, for tokens the follower holds. Nothing about
 * the leader's amounts, prices or entries is read.
 */
export async function copyExits(
  deps: Deps,
  session: Session,
  handle: unknown,
  limit?: (activeRules: number) => Promise<void>,
): Promise<{
  copied: RuleView[];
  skipped: number;
  limitReached?: boolean;
}> {
  const leader = await publicUser(deps.db, handle);
  if (leader.id === session.userId) {
    throw badRequest("own_profile", "These are already your rules.");
  }
  const shapes = await publicRules(deps.db, leader.id);
  const mine = await deps.db.query<{
    mint: string;
    trigger_value: string;
    share_bps: number;
  }>(
    "SELECT mint, trigger_value, share_bps FROM rules WHERE user_id = $1 AND trigger_kind = 'multiple' AND state IN ('active', 'fired')",
    [session.userId],
  );
  const have = new Set(
    mine.map((r) => `${r.mint}:${r.trigger_value}:${r.share_bps}`),
  );
  const copied: RuleView[] = [];
  let skipped = 0;
  for (const shape of shapes) {
    const key = `${shape.mint}:${shape.triggerValue}:${shape.shareBps}`;
    if (have.has(key)) continue;
    try {
      copied.push(
        await createRule(
          deps,
          session,
          {
            wallet: session.wallet,
            mint: shape.mint,
            triggerKind: "multiple",
            triggerValue: shape.triggerValue.toString(),
            shareBps: shape.shareBps,
          },
          limit,
        ),
      );
      have.add(key);
    } catch (error) {
      // A token the follower does not hold, or one the terminal no longer lists.
      if (
        error instanceof HttpError &&
        (error.code === "not_held" || error.status === 404)
      ) {
        skipped += 1;
        continue;
      }
      // Over the free limit: keep what was copied and stop.
      if (
        error instanceof HttpError &&
        error.code === "rule_limit" &&
        copied.length > 0
      ) {
        return { copied, skipped, limitReached: true };
      }
      throw error;
    }
  }
  return { copied, skipped };
}
