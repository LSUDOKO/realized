import { HOUR, MINUTE } from "@/adapters/clock";
import { sell } from "@/domain/cost-basis";
import { newCardId, newSweepId } from "@/domain/ids";
import type { TokenAmount, Usd } from "@/domain/money";
import { maxLoad, paymentCost } from "@/domain/pricing";
import type { SweepState } from "@/domain/sweep-state";
import { USDC } from "@/domain/tokens";
import type { Db } from "@/ports/db";
import {
  type CardType,
  type CreatePaymentInput,
  type Payment,
  VibedError,
} from "@/ports/vibed-cards";
import { requireWallet, type Session } from "./auth";
import type { Deps } from "./deps";
import { badRequest, HttpError } from "./http";
import { checkPayer } from "./payer";
import {
  buildTrade,
  type Settlement,
  settleSubmission,
  submitTrade,
  TRADE_COLUMNS,
  type Trade,
  type TradeRow,
  toTrade,
} from "./trading";
import { transitionSweep } from "./transitions";
import { applyPayment } from "./webhook";

/**
 * A cash-out, called a sweep: sell a token, pay Vibed, load the virtual card.
 * Three systems and three steps, so every step is saved before the next
 * starts and any of them can be picked up again from the sweep's state.
 */

const QUOTED_LIFETIME = 30 * MINUTE;
const SOLD_LIFETIME = 24 * HOUR;
/** How long a sale from the trade page can still start a cash-out. */
const SALE_LIFETIME = 7 * 24 * HOUR;
const PHONE = /^\+[1-9]\d{6,14}$/;

/** Sweeps with the signature of a sale that is still on its way, if any. */
const SWEEPS = `SELECT sweeps.*, (
    SELECT signature FROM submissions
    WHERE sweep_id = sweeps.id AND state = 'pending' LIMIT 1
  ) AS pending_sell FROM sweeps`;

type SweepRow = {
  id: string;
  user_id: string;
  wallet: string;
  mint: string;
  symbol: string;
  decimals: number;
  state: SweepState;
  sell_amount: string;
  rule_id: string | null;
  sold_proceeds: string | null;
  realized_profit: string | null;
  payment_id: string | null;
  payment_purpose: "card" | "topup" | null;
  load_amount: string | null;
  pay_amount: string | null;
  pay_address: string | null;
  payment_expires_at: string | null;
  pay_signature: string | null;
  card_id: string | null;
  loaded_amount: string | null;
  payer: SweepView["payer"];
  failure: string | null;
  created_at: string;
  pending_sell: string | null;
};

export type SweepView = {
  id: string;
  state: SweepState;
  mint: string;
  symbol: string;
  decimals: number;
  sellAmount: TokenAmount;
  /** The signed sale was sent and the network has not decided yet. */
  selling: boolean;
  ruleId: string | null;
  soldProceeds: Usd | null;
  realizedProfit: Usd | null;
  paymentPurpose: "card" | "topup" | null;
  loadAmount: Usd | null;
  payAmount: Usd | null;
  payAddress: string | null;
  paymentExpiresAt: number | null;
  paySignature: string | null;
  loadedAmount: Usd | null;
  /**
   * Whether the trader's wallet sent this payment. "unverified" money loads
   * the virtual card and never scores. Null before the load.
   */
  payer: "verified" | "unverified" | null;
  failure: string | null;
  createdAt: number;
  /** Only while a payment is waiting. Fetched fresh, never stored. */
  pay?: { solanaPayUrl: string | null; checkoutUrl: string | null };
};

const usd = (value: string | null) =>
  value === null ? null : (BigInt(value) as Usd);

function view(row: SweepRow, payment?: Payment): SweepView {
  return {
    id: row.id,
    state: row.state,
    mint: row.mint,
    symbol: row.symbol,
    decimals: Number(row.decimals),
    sellAmount: BigInt(row.sell_amount) as TokenAmount,
    selling: row.state === "quoted" && row.pending_sell !== null,
    ruleId: row.rule_id,
    soldProceeds: usd(row.sold_proceeds),
    realizedProfit: usd(row.realized_profit),
    paymentPurpose: row.payment_purpose,
    loadAmount: usd(row.load_amount),
    payAmount: usd(row.pay_amount),
    payAddress: row.pay_address,
    paymentExpiresAt:
      row.payment_expires_at === null ? null : Number(row.payment_expires_at),
    paySignature: row.pay_signature,
    loadedAmount: usd(row.loaded_amount),
    payer: row.payer,
    failure: row.failure,
    createdAt: Number(row.created_at),
    ...(payment && row.state === "paying"
      ? {
          pay: {
            solanaPayUrl: payment.solanaPayUrl,
            checkoutUrl: payment.checkoutUrl,
          },
        }
      : {}),
  };
}

async function ownSweep(
  db: Db,
  session: Session,
  id: unknown,
): Promise<SweepRow> {
  if (typeof id !== "string")
    throw badRequest("bad_request", "A sweep id is required.");
  const rows = await db.query<SweepRow>(
    `${SWEEPS} WHERE id = $1 AND user_id = $2`,
    [id, session.userId],
  );
  if (!rows[0])
    throw new HttpError(
      404,
      "unknown_sweep",
      "We have no cash-out with that id.",
    );
  return rows[0];
}

function wrongState(row: SweepRow, doing: string): HttpError {
  return new HttpError(
    409,
    "wrong_state",
    `This cash-out is ${row.state}, so it can't ${doing}.`,
  );
}

/** While a sale is on its way, a second one or a cancel would be wrong. */
function requireNotSent(row: SweepRow): void {
  if (row.state === "quoted" && row.pending_sell) {
    throw new HttpError(
      409,
      "sale_sent",
      "The sale was already sent. Wait for the network to confirm it.",
    );
  }
}

async function viaVibed<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof VibedError && error.status === 503) {
      throw new HttpError(
        503,
        "provider_busy",
        "The virtual card provider is busy. Try again in a minute.",
      );
    }
    if (error instanceof VibedError && error.status < 500) {
      throw new HttpError(400, "vibed_refused", error.message);
    }
    if (error instanceof VibedError) {
      throw new HttpError(
        502,
        "vibed_down",
        "The virtual card provider is not answering. Try again.",
      );
    }
    throw error;
  }
}

/** Step 1: a sweep row and the sell for the wallet to sign. */
export async function startSweep(
  deps: Deps,
  session: Session,
  input: {
    wallet?: unknown;
    mint?: unknown;
    amount?: unknown;
    ruleId?: string | null;
  },
) {
  const wallet = requireWallet(session, input.wallet);
  const built = await buildTrade(deps, session, {
    wallet,
    mint: input.mint,
    side: "sell",
    amount: input.amount,
  });
  const token = await deps.terminal.token(input.mint as string);
  if (input.ruleId) {
    const rules = await deps.db.query(
      "SELECT id FROM rules WHERE id = $1 AND user_id = $2 AND mint = $3",
      [input.ruleId, session.userId, input.mint],
    );
    if (rules.length === 0) {
      throw new HttpError(
        404,
        "unknown_rule",
        "We have no exit rule with that id for this token.",
      );
    }
  }
  const id = newSweepId();
  const now = deps.clock.now();
  await deps.db.query(
    `INSERT INTO sweeps (id, user_id, wallet, mint, symbol, decimals, state, sell_amount, rule_id, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'quoted', $7, $8, $9, $9)`,
    [
      id,
      session.userId,
      wallet,
      input.mint,
      token?.symbol ?? "?",
      token?.decimals ?? 0,
      input.amount,
      input.ruleId ?? null,
      now,
    ],
  );
  return { sweep: view(await ownSweep(deps.db, session, id)), ...built };
}

/**
 * Sales a cash-out can start from: the trader's own confirmed sells, not made
 * by a cash-out, and recent. Takes user id, wallet and the oldest time allowed.
 */
const USABLE_SALE = `user_id = $1 AND wallet = $2 AND created_at >= $3
  AND side = 'sell' AND usdc_amount > 0
  AND EXISTS (SELECT 1 FROM submissions
    WHERE submissions.signature = trades.signature AND submissions.sweep_id IS NULL)`;

/** The predicate of the unique index sweeps_one_per_sale: the sale is taken. */
const HOLDS_SALE =
  "(state NOT IN ('kept', 'expired') OR topup_event_id IS NOT NULL)";

export type Sale = Trade & {
  /** Profit or loss on the part whose cost is known. Null when none is. */
  result: bigint | null;
};

/** Sales the trader made on the trade page and can still load. Newest first. */
export async function listSales(deps: Deps, session: Session): Promise<Sale[]> {
  const rows = await deps.db.query<TradeRow>(
    `SELECT ${TRADE_COLUMNS} FROM trades
     WHERE ${USABLE_SALE} AND NOT EXISTS (
       SELECT 1 FROM sweeps WHERE sell_trade_id = trades.id AND ${HOLDS_SALE}
     ) ORDER BY created_at DESC, id DESC LIMIT 50`,
    [session.userId, session.wallet, deps.clock.now() - SALE_LIFETIME],
  );
  return rows.map((row) => {
    const trade = toTrade(row);
    // The stored profit stops at zero, so a loss is worked out from the parts.
    const sold = sell(trade, {
      tokens: trade.tokenAmount,
      proceeds: trade.usdcAmount,
    });
    return {
      ...trade,
      result: trade.knownQty === 0n ? null : sold.knownProceeds - sold.cost,
    };
  });
}

/**
 * Step 1 for a sale made on the trade page: a sweep that starts at `sold`.
 * One statement checks the sale and claims it, and the unique index decides
 * between two requests. Every number is copied from the confirmed trade.
 */
export async function startSweepFromSale(
  deps: Deps,
  session: Session,
  tradeId: unknown,
): Promise<{ sweep: SweepView }> {
  if (typeof tradeId !== "string")
    throw badRequest("bad_request", "A sale id is required.");
  const id = newSweepId();
  const now = deps.clock.now();
  // Naming the index's predicate makes this fail, not pass, without the index.
  const claimed = await deps.db.query(
    `INSERT INTO sweeps (id, user_id, wallet, mint, symbol, decimals, state, sell_amount,
       sell_trade_id, sold_proceeds, realized_profit, created_at, updated_at)
     SELECT $4, user_id, wallet, mint, symbol, decimals, 'sold', token_amount,
       id, usdc_amount, realized_profit, $5::bigint, $5::bigint
     FROM trades WHERE id = $6 AND ${USABLE_SALE}
     ON CONFLICT (sell_trade_id) WHERE ${HOLDS_SALE} DO NOTHING RETURNING id`,
    [session.userId, session.wallet, now - SALE_LIFETIME, id, now, tradeId],
  );
  if (claimed.length === 0) {
    const [trade] = await deps.db.query<{ used: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM sweeps WHERE sell_trade_id = trades.id AND ${HOLDS_SALE}
       ) AS used FROM trades WHERE id = $1 AND user_id = $2`,
      [tradeId, session.userId],
    );
    if (!trade)
      throw new HttpError(
        404,
        "unknown_sale",
        "We have no sale of yours with that id.",
      );
    throw trade.used
      ? new HttpError(
          409,
          "sale_used",
          "This sale already belongs to a cash-out.",
        )
      : new HttpError(
          409,
          "sale_not_usable",
          "Only a sale you made on the trade page in the last 7 days can start a cash-out.",
        );
  }
  return { sweep: view(await ownSweep(deps.db, session, id)) };
}

/** Step 1 again: a fresh sell to sign, for a sweep that has not sold yet. */
export async function rebuildSweepSell(
  deps: Deps,
  session: Session,
  sweepId: unknown,
) {
  const row = await ownSweep(deps.db, session, sweepId);
  if (row.state !== "quoted") throw wrongState(row, "be sold again");
  requireNotSent(row);
  return buildTrade(deps, session, {
    wallet: row.wallet,
    mint: row.mint,
    side: "sell",
    amount: row.sell_amount,
  });
}

/** Step 2: submit the signed sell. The sweep is `sold` once the chain confirms it. */
export async function sellSweep(
  deps: Deps,
  session: Session,
  input: {
    sweepId?: unknown;
    fingerprint?: unknown;
    signedTransaction?: unknown;
  },
): Promise<{ settlement: Settlement; sweep: SweepView }> {
  const row = await ownSweep(deps.db, session, input.sweepId);
  if (row.state !== "quoted") throw wrongState(row, "be sold again");
  requireNotSent(row);
  const settlement = await submitTrade(deps, session, {
    mint: row.mint,
    fingerprint: input.fingerprint,
    signedTransaction: input.signedTransaction,
    sweepId: row.id,
  });
  const after = await ownSweep(deps.db, session, row.id);
  return { settlement, sweep: view(after) };
}

type CardRow = {
  id: string;
  state: string;
  type: CardType;
  vibed_card_id: string | null;
};

async function liveCard(db: Db, userId: string): Promise<CardRow | null> {
  const rows = await db.query<CardRow>(
    `SELECT id, state, type, vibed_card_id FROM cards
     WHERE user_id = $1 AND state <> 'failed' ORDER BY created_at DESC LIMIT 1`,
    [userId],
  );
  return rows[0] ?? null;
}

/** What a sold sweep can put on the card, and what that costs. */
export async function cashOutQuote(
  deps: Deps,
  session: Session,
  sweepId: unknown,
) {
  const row = await ownSweep(deps.db, session, sweepId);
  if (row.state !== "sold") throw wrongState(row, "be paid for");
  const card = await liveCard(deps.db, session.userId);
  const first = card === null;
  const cardType: CardType = card?.type ?? "standard";
  const pricing = await viaVibed(() => deps.cards.pricing());
  const proceeds = BigInt(row.sold_proceeds ?? 0) as Usd;
  const held = await deps.chain.tokenBalance(session.wallet, USDC.mint);
  const budget = (held < proceeds ? held : proceeds) as Usd;
  const option = (type: CardType) => {
    const prices = pricing[type];
    const most = maxLoad(prices, budget, first);
    return {
      minLoad: first ? prices.firstTopupMin : prices.topupMin,
      /** Null when the proceeds can't cover the smallest load and its fees. */
      maxLoad: most,
      maxCost: most === null ? null : paymentCost(prices, most, first),
      prices,
    };
  };
  // A first load orders the card, so the trader can still choose which one.
  const types: CardType[] = first ? ["standard", "online"] : [cardType];
  const options: Partial<Record<CardType, ReturnType<typeof option>>> = {};
  for (const type of types) options[type] = option(type);
  return {
    first,
    cardType,
    proceeds,
    realizedProfit: BigInt(row.realized_profit ?? 0) as Usd,
    ...option(cardType),
    options,
  };
}

/**
 * Step 3: create the Vibed payment. A first cash-out orders the card, later
 * ones top it up. The sweep id is the idempotency key, so asking twice gives
 * the same payment.
 */
export async function payForSweep(
  deps: Deps,
  session: Session,
  input: {
    sweepId?: unknown;
    loadAmount?: unknown;
    phone?: unknown;
    cardType?: unknown;
  },
): Promise<SweepView> {
  const row = await ownSweep(deps.db, session, input.sweepId);
  // Before the shortcut below, which would hand out an address to pay.
  if (deps.config.sandbox) {
    throw new HttpError(
      409,
      "sandbox_payments",
      "Payments are off: this site uses Vibed’s test key, so your USDC would buy a test virtual card that can’t pay anywhere. The USDC from your sale stays in your wallet.",
    );
  }
  if (row.state === "paying" && row.payment_id) {
    const paymentId = row.payment_id;
    return view(row, await viaVibed(() => deps.cards.getPayment(paymentId)));
  }
  if (row.state !== "sold") throw wrongState(row, "be paid for");
  if (
    typeof input.loadAmount !== "string" ||
    !/^\d{1,15}$/.test(input.loadAmount)
  ) {
    throw badRequest(
      "bad_amount",
      "The amount to load must be a whole number, as a string.",
    );
  }
  const amount = BigInt(input.loadAmount) as Usd;
  if (amount > BigInt(row.sold_proceeds ?? 0)) {
    throw badRequest(
      "bad_amount",
      "You can't load more than this sale brought in.",
    );
  }

  const card = await liveCard(deps.db, session.userId);
  if (card && (card.state === "ordering" || !card.vibed_card_id)) {
    throw new HttpError(
      409,
      "card_ordering",
      "Your virtual card is still being ordered. Finish or wait for that cash-out first.",
    );
  }
  const cardType: CardType =
    card?.type ?? (input.cardType === "online" ? "online" : "standard");
  const prices = (await viaVibed(() => deps.cards.pricing()))[cardType];
  const minimum = card ? prices.topupMin : prices.firstTopupMin;
  if (amount < minimum) {
    throw badRequest(
      "bad_amount",
      "That is below the smallest load the virtual card accepts.",
    );
  }

  let request: CreatePaymentInput;
  if (card?.vibed_card_id) {
    request = {
      type: "topup",
      amount,
      clientRef: row.id,
      cardId: card.vibed_card_id,
    };
  } else {
    if (
      cardType === "standard" &&
      (typeof input.phone !== "string" || !PHONE.test(input.phone))
    ) {
      throw badRequest(
        "bad_phone",
        "A new virtual card needs a mobile number in international format, like +14155550100.",
      );
    }
    // The number goes to Vibed for the card and is not stored here.
    request = {
      type: "card",
      amount,
      clientRef: row.id,
      cardType,
      ...(typeof input.phone === "string" ? { phone: input.phone } : {}),
    };
  }
  const payment = await viaVibed(() =>
    deps.cards.createPayment(request, row.id),
  );

  const now = deps.clock.now();
  await deps.db.transaction(async (tx) => {
    let cardId = card?.id ?? null;
    if (!cardId) {
      cardId = newCardId();
      await tx.query(
        "INSERT INTO cards (id, user_id, type, state, created_at, updated_at) VALUES ($1, $2, $3, 'ordering', $4, $4)",
        [cardId, session.userId, cardType, now],
      );
    }
    await transitionSweep(tx, now, row.id, "payment_created", {
      payment_id: payment.id,
      payment_purpose: payment.purpose,
      load_amount: payment.amount,
      pay_amount: payment.payAmount,
      pay_address: payment.payAddress,
      payment_expires_at: payment.expiresAt,
      card_id: cardId,
    });
  });
  return view(await ownSweep(deps.db, session, row.id), payment);
}

/** Step 4: the wallet sent the USDC. Remember the signature and look at Vibed. */
export async function recordTransfer(
  deps: Deps,
  session: Session,
  input: { sweepId?: unknown; signature?: unknown },
): Promise<SweepView> {
  const row = await ownSweep(deps.db, session, input.sweepId);
  if (
    typeof input.signature !== "string" ||
    !/^[1-9A-HJ-NP-Za-km-z]{32,100}$/.test(input.signature)
  ) {
    throw badRequest("bad_signature", "That is not a transaction signature.");
  }
  await transitionSweep(
    deps.db,
    deps.clock.now(),
    row.id,
    "transfer_confirmed",
    {
      pay_signature: input.signature,
    },
  );
  return refreshSweep(deps, session, row.id);
}

/** Asks Vibed where the payment is and moves the sweep to match. */
export async function syncSweepPayment(
  deps: Pick<Deps, "db" | "clock" | "cards" | "chain">,
  sweep: { id: string; state: string; payment_id: string | null },
): Promise<Payment | null> {
  if (
    (sweep.state !== "paying" && sweep.state !== "loading") ||
    !sweep.payment_id
  ) {
    return null;
  }
  const payment = await deps.cards.getPayment(sweep.payment_id);
  const payer =
    payment.status === "completed" ? await checkPayer(deps, payment.id) : null;
  await deps.db.transaction((tx) =>
    applyPayment(tx, deps.clock.now(), payment, payer),
  );
  return payment;
}

/** The sweep as it is now. Any open step is checked against Vibed first. */
export async function refreshSweep(
  deps: Deps,
  session: Session,
  sweepId: unknown,
): Promise<SweepView> {
  let row = await ownSweep(deps.db, session, sweepId);
  if (row.pending_sell) {
    await settleSubmission(deps, row.pending_sell);
    row = await ownSweep(deps.db, session, row.id);
  }
  const payment = await viaVibed(() => syncSweepPayment(deps, row));
  row = await ownSweep(deps.db, session, row.id);
  // On a test key nobody may be shown where to send real USDC.
  if (deps.config.sandbox) return { ...view(row), payAddress: null };
  return view(row, payment ?? undefined);
}

/** The trader keeps the USDC from the sale. Nothing goes on the card. */
export async function keepSweep(
  deps: Deps,
  session: Session,
  sweepId: unknown,
) {
  const row = await ownSweep(deps.db, session, sweepId);
  await transitionSweep(deps.db, deps.clock.now(), row.id, "keep");
  return view(await ownSweep(deps.db, session, row.id));
}

/** The trader backs out before selling. */
export async function abandonSweep(
  deps: Deps,
  session: Session,
  sweepId: unknown,
) {
  const row = await ownSweep(deps.db, session, sweepId);
  requireNotSent(row);
  await transitionSweep(deps.db, deps.clock.now(), row.id, "abandon");
  return view(await ownSweep(deps.db, session, row.id));
}

export async function listSweeps(
  deps: Deps,
  session: Session,
): Promise<SweepView[]> {
  const rows = await deps.db.query<SweepRow>(
    `${SWEEPS} WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
    [session.userId],
  );
  return rows.map((row) =>
    deps.config.sandbox ? { ...view(row), payAddress: null } : view(row),
  );
}

/**
 * For the tick: a sweep nobody came back to. An unsold one is abandoned. A
 * sold one is kept: the USDC is in the trader's wallet and nothing is lost.
 */
export async function closeStaleSweeps(
  deps: Pick<Deps, "db" | "clock">,
): Promise<number> {
  const now = deps.clock.now();
  const stale = await deps.db.query<{ id: string; state: string }>(
    `SELECT id, state FROM sweeps
     WHERE (state = 'quoted' AND created_at < $1 AND NOT EXISTS (
         SELECT 1 FROM submissions WHERE sweep_id = sweeps.id AND submissions.state = 'pending'
       )) OR (state = 'sold' AND updated_at < $2)`,
    [now - QUOTED_LIFETIME, now - SOLD_LIFETIME],
  );
  for (const sweep of stale) {
    await transitionSweep(
      deps.db,
      now,
      sweep.id,
      sweep.state === "quoted" ? "abandon" : "keep",
      {
        failure: "left_unfinished",
      },
    );
  }
  return stale.length;
}
