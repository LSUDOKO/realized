import type { CardState } from "@/domain/card-state";
import type { Usd } from "@/domain/money";
import type { Db } from "@/ports/db";
import { type CardType, VibedError } from "@/ports/vibed-cards";
import type { Session } from "./auth";
import type { Deps } from "./deps";
import { HttpError } from "./http";
import { transitionCard, transitionSweep, tryTransition } from "./transitions";

/**
 * The trader's virtual card. Card number, CVV, expiry, details links, wallet
 * links and 3-D Secure codes pass straight from Vibed to the card's owner.
 * Nothing in this file stores or logs them.
 */

type CardRow = {
  id: string;
  user_id: string;
  vibed_card_id: string | null;
  type: CardType;
  state: Exclude<CardState, "none">;
  last4: string | null;
  created_at: string;
};

export type CardView = {
  id: string;
  state: Exclude<CardState, "none">;
  type: CardType;
  last4: string | null;
  /** What Vibed says is on the card. Null while it is not on, or if Vibed is down. */
  balance: Usd | null;
  funding: { amount: Usd; remaining: Usd; profit: Usd }[] | null;
  createdAt: number;
};

async function latestCard(db: Db, userId: string): Promise<CardRow | null> {
  const rows = await db.query<CardRow>(
    `SELECT id, user_id, vibed_card_id, type, state, last4, created_at FROM cards
     WHERE user_id = $1 ORDER BY (state = 'failed'), created_at DESC LIMIT 1`,
    [userId],
  );
  return rows[0] ?? null;
}

/**
 * Looks at Vibed for a card that is waiting to switch on. There is no webhook
 * for the switch-on, so the tick and the card page both call this.
 */
export async function syncCard(
  deps: Pick<Deps, "db" | "clock" | "cards">,
  card: { id: string; state: string; vibed_card_id: string | null },
): Promise<void> {
  if (card.state !== "activating" || !card.vibed_card_id) return;
  const remote = await deps.cards.getCard(card.vibed_card_id);
  const now = deps.clock.now();
  if (remote.status === "failed" || remote.status === "cancelled") {
    await deps.db.transaction(async (tx) => {
      const step = await tryTransition(() =>
        transitionCard(tx, now, card.id, "fail"),
      );
      if (step?.kind !== "moved") return;
      const loaded = await tx.query<{ id: string }>(
        "SELECT id FROM sweeps WHERE card_id = $1 AND state = 'loaded'",
        [card.id],
      );
      for (const sweep of loaded) {
        await transitionSweep(tx, now, sweep.id, "card_cancelled", {
          failure: "card_cancelled",
        });
      }
    });
    return;
  }
  if (!remote.activationPending) {
    await tryTransition(() =>
      transitionCard(deps.db, now, card.id, "activated", {
        last4: remote.last4,
      }),
    );
  }
}

/** The signed-in trader's card, or null if they have never ordered one. */
export async function myCard(
  deps: Deps,
  session: Session,
): Promise<CardView | null> {
  let card = await latestCard(deps.db, session.userId);
  if (!card) return null;
  let balance: Usd | null = null;
  try {
    await syncCard(deps, card);
    card = (await latestCard(deps.db, session.userId)) ?? card;
    if (
      card.vibed_card_id &&
      (card.state === "active" || card.state === "frozen")
    ) {
      balance = (await deps.cards.getCard(card.vibed_card_id)).balance;
    }
  } catch (error) {
    // The page still shows the card we know about when Vibed is down.
    if (!(error instanceof VibedError)) throw error;
  }
  let funding: CardView["funding"] = null;
  if (card.state === "active" && balance !== null && balance > 0n) {
    const rows = await deps.db.query<{
      amount: string;
      remaining: string;
      profit: string;
    }>(
      `SELECT amount, remaining, profit FROM loads WHERE card_id = $1 AND remaining > 0
       ORDER BY created_at, id COLLATE "C" LIMIT 101`,
      [card.id],
    );
    // Don't project while a webhook is outstanding or if the snapshot is incomplete.
    if (
      rows.length <= 100 &&
      rows.reduce((sum, row) => sum + BigInt(row.remaining), 0n) === balance
    ) {
      funding = rows.map((row) => ({
        amount: BigInt(row.amount) as Usd,
        remaining: BigInt(row.remaining) as Usd,
        profit: BigInt(row.profit) as Usd,
      }));
    }
  }
  return {
    id: card.id,
    state: card.state,
    type: card.type,
    last4: card.last4,
    balance,
    funding,
    createdAt: Number(card.created_at),
  };
}

/** The card behind an owner-only action: it must be theirs and switched on. */
async function usableCard(
  deps: Deps,
  session: Session,
): Promise<CardRow & { vibed_card_id: string }> {
  const card = await latestCard(deps.db, session.userId);
  if (
    !card?.vibed_card_id ||
    (card.state !== "active" && card.state !== "frozen")
  ) {
    throw new HttpError(
      409,
      "no_card",
      "You have no virtual card that is switched on.",
    );
  }
  return card as CardRow & { vibed_card_id: string };
}

async function viaVibed<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof VibedError) {
      throw new HttpError(
        error.status === 503 ? 503 : 502,
        "vibed_down",
        "The virtual card provider is not answering. Try again in a minute.",
      );
    }
    throw error;
  }
}

/** Card number, CVV and expiry, or a link to them. Shown once, kept nowhere. */
export async function revealCard(deps: Deps, session: Session) {
  const card = await usableCard(deps, session);
  return viaVibed(() => deps.cards.revealCard(card.vibed_card_id));
}

/** Recent 3-D Secure codes, read live from Vibed. */
export async function cardCodes(deps: Deps, session: Session) {
  const card = await usableCard(deps, session);
  return viaVibed(() => deps.cards.cardCodes(card.vibed_card_id));
}

/** A fresh Apple Pay / Google Pay link. */
export async function cardWalletLink(deps: Deps, session: Session) {
  const card = await usableCard(deps, session);
  return {
    url: await viaVibed(() => deps.cards.walletLink(card.vibed_card_id)),
  };
}

export async function freezeCard(
  deps: Deps,
  session: Session,
): Promise<CardView | null> {
  const card = await usableCard(deps, session);
  await viaVibed(() => deps.cards.freeze(card.vibed_card_id));
  await transitionCard(deps.db, deps.clock.now(), card.id, "freeze");
  return myCard(deps, session);
}

export async function unfreezeCard(
  deps: Deps,
  session: Session,
): Promise<CardView | null> {
  const card = await usableCard(deps, session);
  await viaVibed(() => deps.cards.unfreeze(card.vibed_card_id));
  await transitionCard(deps.db, deps.clock.now(), card.id, "unfreeze");
  return myCard(deps, session);
}

export type CardTransactionView = {
  id: string;
  description: string | null;
  /** Signed: a purchase is negative, money coming back is positive. */
  amount: Usd;
  status: string;
  declined: boolean;
  declineReason: string | null;
  date: number | null;
  /** The profit this purchase realized. Null until we have scored it, and for declines. */
  spentProfit: Usd | null;
};

/**
 * The card's transactions, read live from Vibed and newest first, each with
 * the profit we scored for it. `stale` is Vibed saying its list may be behind.
 */
export async function cardTransactions(
  deps: Deps,
  session: Session,
): Promise<{ transactions: CardTransactionView[]; stale: boolean }> {
  const card = await usableCard(deps, session);
  const { rows, stale } = await viaVibed(() =>
    deps.cards.cardTransactions(card.vibed_card_id),
  );
  const scored = await deps.db.query<{ id: string; spent_profit: string }>(
    "SELECT id, spent_profit FROM card_transactions WHERE card_id = $1 AND kind = 'purchase'",
    [card.id],
  );
  const profit = new Map(scored.map((row) => [row.id, row.spent_profit]));
  return {
    stale,
    transactions: rows.map((row) => ({
      id: row.id,
      description: row.description,
      amount: row.amount,
      status: row.status,
      declined: row.declineReason !== null || /declin/i.test(row.status),
      declineReason: row.declineReason,
      date: row.date,
      spentProfit: profit.has(row.id)
        ? (BigInt(profit.get(row.id) as string) as Usd)
        : null,
    })),
  };
}
