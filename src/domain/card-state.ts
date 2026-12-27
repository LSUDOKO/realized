import { createMachine } from "./machine";

/**
 * A user's virtual card. The diagram is in docs/ARCHITECTURE.md, "Card states".
 * "none" is a user with no card row yet.
 */

export const CARD_STATES = [
  "none",
  "ordering",
  "activating",
  "active",
  "frozen",
  "failed",
] as const;
export type CardState = (typeof CARD_STATES)[number];

const TABLE = {
  order: { none: "ordering" },
  issued: { ordering: "activating" },
  activated: { activating: "active" },
  freeze: { active: "frozen" },
  unfreeze: { frozen: "active" },
  fail: { ordering: "failed", activating: "failed" },
} as const;

export type CardEvent = keyof typeof TABLE;
export const CARD_EVENTS = Object.keys(TABLE) as CardEvent[];

// "frozen" is not on the path, so a late "activated" must not unfreeze a card.
// It is handled as a late event because it sits where "active" does.
const machine = createMachine<CardState, CardEvent>("card", TABLE, [
  "none",
  "ordering",
  "activating",
  "active",
]);

export function nextCardState(state: CardState, event: CardEvent) {
  if (state === "frozen" && event !== "unfreeze" && event !== "freeze") {
    const asActive = machine.next("active", event);
    if (asActive.kind === "same") return { kind: "same" as const, state };
  }
  return machine.next(state, event);
}

export const cardSources = machine.sources;

/** A move whose legality the compiler checks. */
export function moveCard<
  E extends CardEvent,
  S extends keyof (typeof TABLE)[E] & CardState,
>(state: S, event: E): (typeof TABLE)[E][S] {
  return machine.next(state, event).state as (typeof TABLE)[E][S];
}
