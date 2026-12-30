import { DAY, SECOND } from "@/adapters/clock";
import {
  apply,
  EMPTY_LEDGER,
  loadFromSweep,
  spentProfit,
} from "@/domain/attribution";
import type { LoadId, SweepId } from "@/domain/ids";
import { parseUsd, type Usd } from "@/domain/money";
import {
  type VibedCards,
  VibedError,
  type VibedEvent,
  type VibedSandbox,
} from "@/ports/vibed-cards";
import type { Deps } from "./deps";
import { HttpError } from "./http";
import { describeError } from "./log";

/**
 * One run of /try: a sample trade, then a real virtual card on Vibed's sandbox,
 * loaded, spent and reported back by signed webhooks. A run belongs to nobody
 * and never touches users, loads, receipts or the leaderboard.
 */

/** The sale the run starts from. It never happened, and the page says so. */
export const SAMPLE = {
  cost: parseUsd(100),
  proceeds: parseUsd(200),
  load: parseUsd(80),
  purchase: parseUsd(30),
  merchant: "SAMPLE CAFE",
} as const;

/** Every run costs calls to Vibed, so a day has room for this many. */
const RUNS_A_DAY = 200;
/** After this long without an event, ask Vibed about the payment instead. */
const ASK_AFTER = 8 * SECOND;
const RUN_ID = /^run_[0-9a-f]{32}$/;

type State =
  | "ordering"
  | "ordered"
  | "paying"
  | "loaded"
  | "buying"
  | "bought"
  | "failed";

type Row = {
  id: string;
  state: State;
  payment_id: string | null;
  vibed_card_id: string | null;
  price: string | null;
  loaded_amount: string | null;
  spent_amount: string | null;
  ordered_at: string;
  order_ms: string | null;
  paid_at: string | null;
  pay_ms: string | null;
  bought_at: string | null;
  buy_ms: string | null;
};

export type SandboxRun = {
  id: string;
  state: State;
  /** What Vibed asked for the virtual card and its load. */
  price: Usd | null;
  loaded: Usd | null;
  spent: Usd | null;
  /** The share of the purchase paid from the sample profit. */
  credited: Usd | null;
  /** The same after a full refund, by the same ledger code. */
  creditedAfterRefund: Usd | null;
  /** How long Vibed took to answer each call, in milliseconds. */
  calls: { order: number | null; pay: number | null; buy: number | null };
  /** Signed events, in the order they arrived. */
  events: {
    id: string;
    type: string;
    amount: Usd | null;
    /** Milliseconds from the button that caused it to its arrival. */
    after: number;
  }[];
};

type RunDeps = Pick<Deps, "db" | "clock" | "sandbox">;

function needSandbox(deps: RunDeps): VibedCards & VibedSandbox {
  if (deps.sandbox) return deps.sandbox;
  throw new HttpError(
    404,
    "no_sandbox",
    "This site runs on Vibed’s live key, so there is no sandbox to try.",
  );
}

/** Vibed's refusal in words a visitor can use. Nothing of its text is shown. */
function refused(error: unknown): HttpError {
  console.error(`[sandbox run] ${describeError(error)}`);
  if (error instanceof VibedError && error.status === 402) {
    return new HttpError(
      503,
      "no_credit",
      "Our sandbox account is out of test credit. Try the replay instead.",
    );
  }
  if (
    error instanceof VibedError &&
    (error.status === 503 || error.status === 429)
  ) {
    return new HttpError(
      503,
      "provider_busy",
      "Vibed’s sandbox is busy. Try again in a minute.",
    );
  }
  return new HttpError(
    502,
    "vibed_down",
    "Vibed’s sandbox did not do that. Try again in a minute.",
  );
}

async function find(deps: RunDeps, id: unknown): Promise<Row> {
  const [row] =
    typeof id === "string" && RUN_ID.test(id)
      ? await deps.db.query<Row>("SELECT * FROM sandbox_runs WHERE id = $1", [
          id,
        ])
      : [];
  if (!row)
    throw new HttpError(
      404,
      "unknown_run",
      "We have no sandbox run like that.",
    );
  return row;
}

/** Moves the run only from `from`, so a second press finds nothing to move. */
async function claim(
  deps: RunDeps,
  id: string,
  from: State,
  to: State,
  pressed: "paid_at" | "bought_at",
): Promise<boolean> {
  const now = deps.clock.now();
  const moved = await deps.db.query(
    `UPDATE sandbox_runs SET state = $1, ${pressed} = $2, updated_at = $2
     WHERE id = $3 AND state = $4 RETURNING id`,
    [to, now, id, from],
  );
  return moved.length > 0;
}

async function timed<T>(
  deps: RunDeps,
  run: () => Promise<T>,
): Promise<[T, number]> {
  const started = deps.clock.now();
  const value = await run();
  return [value, deps.clock.now() - started];
}

/** Orders an online virtual card through POST /payments. It needs no phone. */
export async function startRun(deps: RunDeps): Promise<SandboxRun> {
  const vibed = needSandbox(deps);
  const now = deps.clock.now();
  const id = `run_${crypto.randomUUID().replaceAll("-", "")}`;
  // Counted by the insert itself. Two at once can pass the cap by one.
  const made = await deps.db.query(
    `INSERT INTO sandbox_runs (id, state, ordered_at, updated_at)
     SELECT $1, 'ordering', $2, $2
     WHERE (SELECT COUNT(*) FROM sandbox_runs WHERE ordered_at > $3) < $4
     RETURNING id`,
    [id, now, now - DAY, RUNS_A_DAY],
  );
  if (made.length === 0) {
    throw new HttpError(
      429,
      "runs_used_up",
      "Today’s sandbox runs are used up. The replay shows the same steps with sample data.",
    );
  }
  try {
    const [payment, ms] = await timed(deps, () =>
      vibed.createPayment(
        {
          type: "card",
          cardType: "online",
          amount: SAMPLE.load,
          clientRef: id,
        },
        id,
      ),
    );
    await deps.db.query(
      `UPDATE sandbox_runs SET state = 'ordered', payment_id = $1, price = $2, order_ms = $3
       WHERE id = $4 AND state = 'ordering'`,
      [payment.id, payment.payAmount ?? payment.price, ms, id],
    );
  } catch (error) {
    await deps.db.query(
      "UPDATE sandbox_runs SET state = 'failed' WHERE id = $1",
      [id],
    );
    throw refused(error);
  }
  return view(deps, await find(deps, id));
}

/** The sandbox plays the customer who pays. No USDC moves. */
export async function payRun(
  deps: RunDeps,
  runId: unknown,
): Promise<SandboxRun> {
  const vibed = needSandbox(deps);
  const run = await find(deps, runId);
  const paymentId = run.payment_id;
  if (
    paymentId &&
    (await claim(deps, run.id, "ordered", "paying", "paid_at"))
  ) {
    try {
      const [, ms] = await timed(deps, () => vibed.payPayment(paymentId));
      await deps.db.query("UPDATE sandbox_runs SET pay_ms = $1 WHERE id = $2", [
        ms,
        run.id,
      ]);
    } catch (error) {
      await release(deps, run.id, "paying", "ordered", error);
    }
  }
  return view(deps, await find(deps, run.id));
}

/** A purchase on the virtual card. Only its signed event completes the run. */
export async function buyOnRun(
  deps: RunDeps,
  runId: unknown,
): Promise<SandboxRun> {
  const vibed = needSandbox(deps);
  const run = await find(deps, runId);
  const cardId = run.vibed_card_id;
  if (cardId && (await claim(deps, run.id, "loaded", "buying", "bought_at"))) {
    try {
      const [, ms] = await timed(deps, () =>
        vibed.simulateTransaction(cardId, {
          amount: SAMPLE.purchase,
          merchant: SAMPLE.merchant,
          outcome: "approved",
        }),
      );
      await deps.db.query("UPDATE sandbox_runs SET buy_ms = $1 WHERE id = $2", [
        ms,
        run.id,
      ]);
    } catch (error) {
      await release(deps, run.id, "buying", "loaded", error);
    }
  }
  return view(deps, await find(deps, run.id));
}

/**
 * Lets a step be pressed again, but only after a clear refusal. A lost answer
 * may have worked, so then the run waits for its event.
 */
async function release(
  deps: RunDeps,
  id: string,
  from: State,
  to: State,
  error: unknown,
): Promise<never> {
  if (error instanceof VibedError) {
    await deps.db.query(
      "UPDATE sandbox_runs SET state = $1 WHERE id = $2 AND state = $3",
      [to, id, from],
    );
  }
  throw refused(error);
}

/** The run as it is now. A payment without news for a while is asked about. */
export async function readRun(
  deps: RunDeps,
  runId: unknown,
): Promise<SandboxRun> {
  const run = await find(deps, runId);
  if (
    deps.sandbox &&
    run.state === "paying" &&
    run.payment_id &&
    deps.clock.now() - Number(run.paid_at) >= ASK_AFTER
  ) {
    const payment = await deps.sandbox
      .getPayment(run.payment_id)
      .catch((error) => {
        console.error(`[sandbox run] ${describeError(error)}`);
        return null;
      });
    if (payment?.status === "completed") {
      await loaded(deps.db, run.id, payment.cardId, payment.amount);
    }
  }
  return view(deps, await find(deps, run.id));
}

/** Runs whose purchase came back in a signed webhook. */
export async function completedRuns(deps: Pick<Deps, "db">): Promise<number> {
  const [row] = await deps.db.query<{ n: string }>(
    "SELECT COUNT(*) AS n FROM sandbox_runs WHERE state = 'bought'",
  );
  return Number(row.n);
}

/** `cardId` may be missing when card.issued has named the virtual card already. */
async function loaded(
  db: Deps["db"],
  runId: string,
  cardId: string | null,
  amount: Usd,
): Promise<void> {
  await db.query(
    `UPDATE sandbox_runs SET state = 'loaded', vibed_card_id = COALESCE($1, vibed_card_id), loaded_amount = $2
     WHERE id = $3 AND COALESCE($1, vibed_card_id) IS NOT NULL AND state IN ('ordering', 'ordered', 'paying')`,
    [cardId, amount, runId],
  );
}

/**
 * Takes an event that belongs to a run. The webhook handler has checked its
 * signature already. Answers null when the event is for someone else.
 */
export async function recordRunEvent(
  deps: Pick<Deps, "db" | "clock">,
  event: VibedEvent,
): Promise<"stored" | "duplicate" | null> {
  const about =
    "payment" in event
      ? {
          ref: event.payment.clientRef,
          payment: event.payment.id,
          card: event.payment.cardId,
        }
      : "cardId" in event
        ? { ref: event.clientRef, payment: null, card: event.cardId }
        : null;
  if (!about) return null;
  const [run] = await deps.db.query<{ id: string }>(
    `SELECT id FROM sandbox_runs
     WHERE id = $1 OR payment_id = $2 OR vibed_card_id = $3 LIMIT 1`,
    [about.ref, about.payment, about.card],
  );
  if (!run) return null;

  const amount =
    "payment" in event
      ? event.payment.amount
      : event.type === "card.notice" || event.type === "topup.completed"
        ? event.amount
        : event.type === "card.transaction"
          ? event.transaction.amount
          : null;
  const now = deps.clock.now();
  return deps.db.transaction(async (tx) => {
    const stored = await tx.query(
      `INSERT INTO sandbox_events (id, run_id, type, amount, received_at)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING RETURNING id`,
      [
        event.id,
        run.id,
        event.type === "card.notice"
          ? "card.transaction"
          : event.type === "unknown"
            ? event.rawType
            : event.type,
        amount,
        now,
      ],
    );
    if (stored.length === 0) return "duplicate";
    if (event.type === "card.issued") {
      // Later events may name nothing but the virtual card.
      await tx.query(
        "UPDATE sandbox_runs SET vibed_card_id = $1 WHERE id = $2 AND vibed_card_id IS NULL",
        [event.cardId, run.id],
      );
    }
    if (event.type === "payment.completed") {
      await loaded(tx, run.id, event.payment.cardId, event.payment.amount);
    }
    if (
      event.type === "card.failed" ||
      event.type === "payment.expired" ||
      event.type === "payment.failed"
    ) {
      await tx.query(
        `UPDATE sandbox_runs SET state = 'failed', updated_at = $1
         WHERE id = $2 AND state IN ('ordering', 'ordered', 'paying')`,
        [now, run.id],
      );
    }
    const spent =
      event.type === "card.notice"
        ? event.status === "success"
        : event.type === "card.transaction" &&
          event.transaction.declineReason === null;
    if (spent && amount !== null && amount < 0n) {
      await tx.query(
        `UPDATE sandbox_runs SET state = 'bought', spent_amount = $1, updated_at = $2
         WHERE id = $3 AND state IN ('loaded', 'buying')`,
        [-amount, now, run.id],
      );
    }
    return "stored";
  });
}

/** What the sample profit paid for, by the ledger code real purchases use. */
function credit(loadedAmount: Usd, spent: Usd) {
  const load = loadFromSweep({
    id: "sample" as LoadId,
    sweepId: "sample" as SweepId,
    amount: loadedAmount,
    realizedProfit: (SAMPLE.proceeds - SAMPLE.cost) as Usd,
    soldProceeds: SAMPLE.proceeds,
    at: 0,
  });
  const bought = apply(apply(EMPTY_LEDGER, { kind: "load", load }), {
    kind: "purchase",
    id: "sample",
    amount: spent,
    at: 1,
  });
  const refunded = apply(bought, {
    kind: "refund",
    id: "refund",
    amount: spent,
    purchaseId: "sample",
  });
  return {
    credited: spentProfit(bought.purchases[0]),
    creditedAfterRefund: spentProfit(refunded.purchases[0]),
  };
}

const usd = (value: string | null) =>
  value === null ? null : (BigInt(value) as Usd);
const ms = (value: string | null) => (value === null ? null : Number(value));

async function view(deps: RunDeps, run: Row): Promise<SandboxRun> {
  const events = await deps.db.query<{
    id: string;
    type: string;
    amount: string | null;
    received_at: string;
  }>(
    "SELECT id, type, amount, received_at FROM sandbox_events WHERE run_id = $1 ORDER BY received_at, id",
    [run.id],
  );
  const spent = usd(run.spent_amount);
  const amount = usd(run.loaded_amount);
  return {
    id: run.id,
    state: run.state,
    price: usd(run.price),
    loaded: amount,
    spent,
    ...(spent !== null && amount !== null
      ? credit(amount, spent)
      : { credited: null, creditedAfterRefund: null }),
    calls: {
      order: ms(run.order_ms),
      pay: ms(run.pay_ms),
      buy: ms(run.buy_ms),
    },
    events: events.map((event) => {
      const at = Number(event.received_at);
      // The latest button pressed before it arrived. Clocks of two servers can differ.
      const cause = [run.paid_at, run.bought_at]
        .filter((pressed) => pressed !== null && Number(pressed) <= at)
        .reduce(
          (last, pressed) => Math.max(last, Number(pressed)),
          Number(run.ordered_at),
        );
      return {
        id: event.id,
        type: event.type,
        amount: usd(event.amount),
        after: Math.max(0, at - cause),
      };
    }),
  };
}
