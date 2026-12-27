import { averageCost, clampToBalance } from "@/domain/cost-basis";
import { newRuleId } from "@/domain/ids";
import type { Price, TokenAmount, Usd } from "@/domain/money";
import {
  describeTrigger,
  isTriggered,
  type RuleShape,
  sellAmountFor,
  type TriggerKind,
  triggerPrice,
} from "@/domain/rules";
import { requireWallet, type Session } from "./auth";
import type { Deps } from "./deps";
import { badRequest, HttpError } from "./http";
import { knownToken } from "./trading";

export type RuleState = "active" | "fired" | "done" | "cancelled";

type RuleRow = {
  id: string;
  user_id: string;
  wallet: string;
  mint: string;
  trigger_kind: TriggerKind;
  trigger_value: string;
  share_bps: number;
  state: RuleState;
  fired_at: string | null;
  created_at: string;
  symbol: string | null;
  decimals: number | null;
  known_qty: string | null;
  known_cost: string | null;
};

export type RuleView = RuleShape & {
  id: string;
  mint: string;
  symbol: string;
  decimals: number;
  state: RuleState;
  firedAt: number | null;
  createdAt: number;
  /** "at 2x your average cost" */
  trigger: string;
  /** The price it fires at, or null for a multiple of an unknown cost. */
  triggerPrice: Price | null;
  /** The share of today's balance, in base units. */
  sellAmount: TokenAmount;
};

const SELECT = `SELECT r.*, p.symbol, p.decimals, p.known_qty, p.known_cost
  FROM rules r LEFT JOIN positions p ON p.wallet = r.wallet AND p.mint = r.mint`;

function shape(row: RuleRow): RuleShape {
  return {
    triggerKind: row.trigger_kind,
    triggerValue: BigInt(row.trigger_value),
    shareBps: Number(row.share_bps),
  };
}

/** Average cost of what the wallet still holds, as a sell would see it. */
function costOf(row: RuleRow, balance: TokenAmount): Price | null {
  if (
    row.known_qty === null ||
    row.known_cost === null ||
    row.decimals === null
  ) {
    return null;
  }
  return averageCost(
    clampToBalance(
      {
        knownQty: BigInt(row.known_qty) as TokenAmount,
        knownCost: BigInt(row.known_cost) as Usd,
      },
      balance,
    ),
    Number(row.decimals),
  );
}

async function toView(
  deps: Pick<Deps, "chain">,
  row: RuleRow,
): Promise<RuleView> {
  const rule = shape(row);
  const balance = await deps.chain.tokenBalance(row.wallet, row.mint);
  return {
    ...rule,
    id: row.id,
    mint: row.mint,
    symbol: row.symbol ?? "?",
    decimals: Number(row.decimals ?? 0),
    state: row.state,
    firedAt: row.fired_at === null ? null : Number(row.fired_at),
    createdAt: Number(row.created_at),
    trigger: describeTrigger(rule),
    triggerPrice: triggerPrice(rule, costOf(row, balance)),
    sellAmount: sellAmountFor(rule, balance),
  };
}

async function ownRule(
  deps: Pick<Deps, "db">,
  session: Session,
  id: unknown,
): Promise<RuleRow> {
  const rows =
    typeof id === "string"
      ? await deps.db.query<RuleRow>(
          `${SELECT} WHERE r.id = $1 AND r.user_id = $2`,
          [id, session.userId],
        )
      : [];
  if (!rows[0])
    throw new HttpError(
      404,
      "unknown_rule",
      "We have no exit rule with that id.",
    );
  return rows[0];
}

export function parseShape(input: {
  triggerKind?: unknown;
  triggerValue?: unknown;
  shareBps?: unknown;
}): RuleShape {
  const { triggerKind, triggerValue, shareBps } = input;
  if (triggerKind !== "multiple" && triggerKind !== "price") {
    throw badRequest(
      "bad_trigger",
      'The trigger must be "multiple" or "price".',
    );
  }
  if (typeof triggerValue !== "string" || !/^\d{1,30}$/.test(triggerValue)) {
    throw badRequest(
      "bad_trigger",
      "The trigger value must be a whole number, as a string.",
    );
  }
  const value = BigInt(triggerValue);
  // A multiple at or below 1x would fire at a loss or at once.
  if (
    value <= 0n ||
    (triggerKind === "multiple" && (value <= 10_000n || value > 10_000_000n))
  ) {
    throw badRequest(
      "bad_trigger",
      "A multiple must be above 1x and at most 1000x.",
    );
  }
  if (
    typeof shareBps !== "number" ||
    !Number.isInteger(shareBps) ||
    shareBps < 1 ||
    shareBps > 10_000
  ) {
    throw badRequest(
      "bad_share",
      "The share to sell must be from 0.01% to 100%.",
    );
  }
  return { triggerKind, triggerValue: value, shareBps };
}

export async function createRule(
  deps: Deps,
  session: Session,
  input: {
    wallet?: unknown;
    mint?: unknown;
    triggerKind?: unknown;
    triggerValue?: unknown;
    shareBps?: unknown;
  },
  /** Stops a trader over their limit. The token gate sets it. */
  limit: (activeRules: number) => Promise<void> = async () => {},
): Promise<RuleView> {
  const wallet = requireWallet(session, input.wallet);
  const rule = parseShape(input);
  const token = await knownToken(deps, input.mint);
  if ((await deps.chain.tokenBalance(wallet, token.mint)) <= 0n) {
    throw badRequest("not_held", `This wallet holds no ${token.symbol}.`);
  }
  const active = await deps.db.query(
    "SELECT id FROM rules WHERE user_id = $1 AND state IN ('active', 'fired')",
    [session.userId],
  );
  await limit(active.length);

  const now = deps.clock.now();
  const id = newRuleId();
  // A rule shows its token even before our first trade of it.
  await deps.db.query(
    `INSERT INTO positions (wallet, mint, user_id, symbol, decimals, known_qty, known_cost, updated_at)
     VALUES ($1, $2, $3, $4, $5, 0, 0, $6) ON CONFLICT (wallet, mint) DO NOTHING`,
    [wallet, token.mint, session.userId, token.symbol, token.decimals, now],
  );
  await deps.db.query(
    `INSERT INTO rules (id, user_id, wallet, mint, trigger_kind, trigger_value, share_bps, state, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $8)`,
    [
      id,
      session.userId,
      wallet,
      token.mint,
      rule.triggerKind,
      rule.triggerValue,
      rule.shareBps,
      now,
    ],
  );
  return toView(deps, await ownRule(deps, session, id));
}

export async function listRules(
  deps: Deps,
  session: Session,
): Promise<RuleView[]> {
  const rows = await deps.db.query<RuleRow>(
    `${SELECT} WHERE r.user_id = $1 ORDER BY r.created_at DESC, r.id DESC LIMIT 100`,
    [session.userId],
  );
  return Promise.all(rows.map((row) => toView(deps, row)));
}

export async function getRule(
  deps: Deps,
  session: Session,
  id: unknown,
): Promise<RuleView> {
  return toView(deps, await ownRule(deps, session, id));
}

async function setState(
  deps: Deps,
  session: Session,
  id: unknown,
  to: RuleState,
  from: RuleState[],
): Promise<RuleView> {
  const row = await ownRule(deps, session, id);
  const moved = await deps.db.query(
    "UPDATE rules SET state = $1, updated_at = $2, fired_at = CASE WHEN $1 = 'active' THEN NULL ELSE fired_at END WHERE id = $3 AND state = ANY($4::text[]) RETURNING id",
    [to, deps.clock.now(), row.id, from],
  );
  if (moved.length === 0 && row.state !== to) {
    throw new HttpError(409, "wrong_state", `This rule is ${row.state}.`);
  }
  return toView(deps, await ownRule(deps, session, row.id));
}

export const cancelRule = (deps: Deps, session: Session, id: unknown) =>
  setState(deps, session, id, "cancelled", ["active", "fired"]);

/** A fired rule watches for its trigger again. */
export const rearmRule = (deps: Deps, session: Session, id: unknown) =>
  setState(deps, session, id, "active", ["fired"]);

/**
 * For the tick: marks each active rule whose trigger is crossed as fired,
 * once, and sends one alert. Returns how many fired.
 */
export async function checkRules(
  deps: Pick<
    Deps,
    "db" | "clock" | "terminal" | "chain" | "notifier" | "config"
  >,
): Promise<number> {
  const rows = await deps.db.query<
    RuleRow & { telegram_chat_id: string | null }
  >(
    `SELECT r.*, p.symbol, p.decimals, p.known_qty, p.known_cost, u.telegram_chat_id
     FROM rules r
     JOIN users u ON u.id = r.user_id
     LEFT JOIN positions p ON p.wallet = r.wallet AND p.mint = r.mint
     WHERE r.state = 'active' ORDER BY r.created_at`,
  );
  const prices = new Map<string, Price | null>();
  let fired = 0;
  for (const row of rows) {
    if (!prices.has(row.mint)) {
      const token = await deps.terminal.token(row.mint).catch(() => null);
      prices.set(row.mint, token?.price ?? null);
    }
    const price = prices.get(row.mint);
    if (!price) continue;
    const balance = await deps.chain.tokenBalance(row.wallet, row.mint);
    if (balance <= 0n) continue;
    const rule = shape(row);
    if (!isTriggered(rule, { price, averageCost: costOf(row, balance) }))
      continue;

    const now = deps.clock.now();
    // The state guard is what makes it fire once, even if two ticks overlap.
    const moved = await deps.db.query(
      "UPDATE rules SET state = 'fired', fired_at = $1, updated_at = $1 WHERE id = $2 AND state = 'active' RETURNING id",
      [now, row.id],
    );
    if (moved.length === 0) continue;
    fired += 1;
    if (row.telegram_chat_id) {
      const share = rule.shareBps / 100;
      const text = [
        `${row.symbol ?? "Your token"} reached your exit rule (${describeTrigger(rule)}).`,
        `Review and sign a cash-out of ${share}% of your position:`,
        `${deps.config.appUrl}/cash-out?rule=${row.id}`,
        "Nothing sells until you sign.",
      ].join("\n");
      // The rule has fired either way. The app shows the alert too.
      await deps.notifier.send(row.telegram_chat_id, text).catch(() => {});
    }
  }
  return fired;
}

/** Where Telegram alerts go. Saved only after a test message arrives. */
export async function setTelegramChat(
  deps: Deps,
  session: Session,
  chatId: unknown,
) {
  if (chatId === null || chatId === "") {
    await deps.db.query(
      "UPDATE users SET telegram_chat_id = NULL WHERE id = $1",
      [session.userId],
    );
    return { telegramChatId: null };
  }
  if (typeof chatId !== "string" || !/^-?\d{4,20}$/.test(chatId)) {
    throw badRequest("bad_chat", "A Telegram chat id is a number.");
  }
  try {
    await deps.notifier.send(
      chatId,
      "Realized alerts are on. You'll get a message here when one of your exit rules fires.",
    );
  } catch {
    throw new HttpError(
      400,
      "telegram_failed",
      "Telegram could not deliver a test message to that chat. Start a chat with the bot first.",
    );
  }
  await deps.db.query("UPDATE users SET telegram_chat_id = $1 WHERE id = $2", [
    chatId,
    session.userId,
  ]);
  return { telegramChatId: chatId };
}
