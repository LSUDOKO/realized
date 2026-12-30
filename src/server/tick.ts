import { timingSafeEqual } from "node:crypto";
import { SECOND } from "@/adapters/clock";
import { VibedError } from "@/ports/vibed-cards";
import { syncCard } from "./cards";
import { closeStaleSweeps, syncSweepPayment } from "./cashout";
import type { Deps } from "./deps";
import { HttpError } from "./http";
import { type HistoryCard, recoverTransactions } from "./ledger-store";
import { deleteOldLimits } from "./limits";
import { describeError } from "./log";
import { refreshTokenList } from "./market";
import { checkRules } from "./rules";
import { settleSubmission } from "./trading";

export type TickResult = {
  settled: number;
  payments: number;
  cards: number;
  closed: number;
  fired: number;
  /** Purchases and refunds found in a history that no webhook brought. */
  purchases: number;
  /** The names of steps that failed. Details go to the server log only. */
  errors: string[];
};

/**
 * Vibed documents no rate limit, and every read is also a request that the
 * host may count, so one run reads at most this many histories and starts no
 * new read after this long.
 */
const HISTORY_CARDS = 5;
const HISTORY_TIME = 20 * SECOND;

/**
 * Everything that has to happen without a browser open: settle trades the
 * chain confirmed late, poll open payments and cards waiting to switch on,
 * close cash-outs nobody came back to, check exit rules, find purchases whose
 * webhook got lost, and keep the token list that pages show when the live feed
 * is slow.
 * Each step runs even if another fails.
 */
export async function runTick(deps: Deps): Promise<TickResult> {
  const result: TickResult = {
    settled: 0,
    payments: 0,
    cards: 0,
    closed: 0,
    fired: 0,
    purchases: 0,
    errors: [],
  };

  async function step(name: string, run: () => Promise<void>) {
    try {
      await run();
    } catch (error) {
      result.errors.push(name);
      console.error(`[tick] ${name} failed: ${describeError(error)}`);
    }
  }

  /** One bad row must not stop the rest of its step. */
  async function each<T>(
    name: string,
    rows: T[],
    run: (row: T) => Promise<void>,
  ) {
    let failed = false;
    for (const row of rows) {
      try {
        await run(row);
      } catch (error) {
        failed = true;
        console.error(
          `[tick] ${name} failed for one row: ${describeError(error)}`,
        );
      }
    }
    if (failed) result.errors.push(name);
  }

  await step("trades", async () => {
    const pending = await deps.db.query<{ signature: string }>(
      "SELECT signature FROM submissions WHERE state = 'pending' ORDER BY created_at LIMIT 100",
    );
    await each("trades", pending, async ({ signature }) => {
      const settlement = await settleSubmission(deps, signature);
      if (settlement.status !== "pending") result.settled += 1;
    });
  });

  await step("payments", async () => {
    const open = await deps.db.query<{
      id: string;
      state: string;
      payment_id: string | null;
    }>(
      "SELECT id, state, payment_id FROM sweeps WHERE state IN ('paying', 'loading') ORDER BY updated_at LIMIT 100",
    );
    await each("payments", open, async (sweep) => {
      await syncSweepPayment(deps, sweep);
      result.payments += 1;
    });
  });

  await step("cards", async () => {
    const waiting = await deps.db.query<{
      id: string;
      state: string;
      vibed_card_id: string | null;
    }>(
      "SELECT id, state, vibed_card_id FROM cards WHERE state = 'activating' ORDER BY updated_at LIMIT 100",
    );
    await each("cards", waiting, async (card) => {
      await syncCard(deps, card);
      result.cards += 1;
    });
  });

  await step("sweeps", async () => {
    result.closed = await closeStaleSweeps(deps);
  });

  await step("limits", async () => {
    await deleteOldLimits(deps);
  });

  await step("rules", async () => {
    result.fired = await checkRules(deps);
  });

  // After the payments, so a purchase finds its load, and after the rules, so a
  // slow history never delays an alert.
  await step("purchases", async () => {
    const until = deps.clock.now() + HISTORY_TIME;
    const oldest = await deps.db.query<HistoryCard>(
      `SELECT id, user_id, vibed_card_id, history_checked_at FROM cards
       WHERE vibed_card_id IS NOT NULL AND state IN ('active', 'frozen')
       ORDER BY history_checked_at, id LIMIT $1`,
      [HISTORY_CARDS],
    );
    let stop = false;
    await each("purchases", oldest, async (card) => {
      if (stop || deps.clock.now() >= until) return;
      try {
        result.purchases += await recoverTransactions(deps, card);
      } catch (error) {
        stop = error instanceof VibedError && error.status === 429;
        throw error;
      }
    });
  });

  // Last, so a slow feed never delays a step that moves money.
  await step("market", async () => {
    await refreshTokenList(deps);
  });

  return result;
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** POST /api/cron/tick with `Authorization: Bearer <CRON_SECRET>`. */
export async function handleTick(
  deps: Deps,
  request: Request,
): Promise<TickResult> {
  const header = request.headers.get("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (
    !deps.config.cronSecret ||
    !given ||
    !sameSecret(given, deps.config.cronSecret)
  ) {
    throw new HttpError(401, "unauthorized", "The tick needs the cron secret.");
  }
  return runTick(deps);
}
