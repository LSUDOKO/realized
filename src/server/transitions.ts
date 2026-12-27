import {
  type CardEvent,
  type CardState,
  cardSources,
  nextCardState,
} from "@/domain/card-state";
import { IllegalTransition, type Step } from "@/domain/machine";
import {
  nextSweepState,
  type SweepEvent,
  type SweepState,
  sweepSources,
} from "@/domain/sweep-state";
import type { Db } from "@/ports/db";

type Columns = Record<string, string | number | bigint | boolean | null>;

/**
 * One guarded UPDATE: the row moves only if it is still in a state the event
 * may leave. `set` names columns from our own code, never from a request.
 */
async function guardedUpdate(
  db: Db,
  table: "sweeps" | "cards",
  id: string,
  to: string,
  sources: readonly string[],
  set: Columns,
  now: number,
): Promise<boolean> {
  const columns = Object.keys(set);
  const assignments = columns.map((column, i) => `${column} = $${i + 5}`);
  const rows = await db.query(
    `UPDATE ${table} SET state = $1, updated_at = $2${assignments.map((a) => `, ${a}`).join("")}
     WHERE id = $3 AND state = ANY($4::text[]) RETURNING id`,
    [to, now, id, sources, ...columns.map((column) => set[column])],
  );
  return rows.length > 0;
}

export async function transitionSweep(
  db: Db,
  now: number,
  id: string,
  event: SweepEvent,
  set: Columns = {},
): Promise<Step<SweepState>> {
  const rows = await db.query<{ state: SweepState }>(
    "SELECT state FROM sweeps WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (rows.length === 0) throw new Error(`No sweep ${id}`);
  const step = nextSweepState(rows[0].state, event);
  if (step.kind === "same") return step;
  const moved = await guardedUpdate(
    db,
    "sweeps",
    id,
    step.state,
    sweepSources(event),
    set,
    now,
  );
  if (!moved) throw new IllegalTransition("sweep", rows[0].state, event);
  return step;
}

export async function transitionCard(
  db: Db,
  now: number,
  id: string,
  event: CardEvent,
  set: Columns = {},
): Promise<Step<CardState>> {
  const rows = await db.query<{ state: CardState }>(
    "SELECT state FROM cards WHERE id = $1 FOR UPDATE",
    [id],
  );
  if (rows.length === 0) throw new Error(`No card ${id}`);
  const step = nextCardState(rows[0].state, event);
  if (step.kind === "same") return step;
  const moved = await guardedUpdate(
    db,
    "cards",
    id,
    step.state,
    cardSources(event),
    set,
    now,
  );
  if (!moved) throw new IllegalTransition("card", rows[0].state, event);
  return step;
}

/** Runs a transition and reports false, not an error, when it is not allowed. */
export async function tryTransition<S extends string>(
  run: () => Promise<Step<S>>,
): Promise<Step<S> | null> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof IllegalTransition) return null;
    throw error;
  }
}
