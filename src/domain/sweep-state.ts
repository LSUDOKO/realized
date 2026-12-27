import { createMachine } from "./machine";

/**
 * One cash-out. The diagram is in docs/ARCHITECTURE.md, "Sweep states".
 *
 * payment_completed and payment_failed may leave "paying" as well as
 * "loading": Vibed's webhook can arrive before we record the transfer.
 */

export const SWEEP_STATES = [
  "quoted",
  "sold",
  "paying",
  "loading",
  "loaded",
  "abandoned",
  "kept",
  "expired",
  "underpaid",
  "failed",
] as const;
export type SweepState = (typeof SWEEP_STATES)[number];

const TABLE = {
  sell_confirmed: { quoted: "sold" },
  abandon: { quoted: "abandoned" },
  payment_created: { sold: "paying" },
  keep: { sold: "kept" },
  transfer_confirmed: { paying: "loading" },
  payment_completed: { paying: "loaded", loading: "loaded" },
  payment_expired: { paying: "expired" },
  payment_underpaid: { paying: "underpaid", loading: "underpaid" },
  payment_failed: { paying: "failed", loading: "failed" },
  card_cancelled: { loaded: "failed" },
} as const;

export type SweepEvent = keyof typeof TABLE;
export const SWEEP_EVENTS = Object.keys(TABLE) as SweepEvent[];

/** No event moves a sweep out of these, except a cancelled card after "loaded". */
export const SWEEP_END_STATES: readonly SweepState[] = [
  "loaded",
  "abandoned",
  "kept",
  "expired",
  "underpaid",
  "failed",
];

const machine = createMachine<SweepState, SweepEvent>("sweep", TABLE, [
  "quoted",
  "sold",
  "paying",
  "loading",
  "loaded",
]);

export const nextSweepState = machine.next;
export const sweepSources = machine.sources;

/** A move whose legality the compiler checks. */
export function moveSweep<
  E extends SweepEvent,
  S extends keyof (typeof TABLE)[E] & SweepState,
>(state: S, event: E): (typeof TABLE)[E][S] {
  return machine.next(state, event).state as (typeof TABLE)[E][S];
}
