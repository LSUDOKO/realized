import { describe, expect, it } from "vitest";
import {
  CARD_EVENTS,
  CARD_STATES,
  type CardEvent,
  type CardState,
  cardSources,
  moveCard,
  nextCardState,
} from "@/domain/card-state";
import { IllegalTransition } from "@/domain/machine";
import {
  moveSweep,
  nextSweepState,
  SWEEP_END_STATES,
  SWEEP_EVENTS,
  SWEEP_STATES,
  type SweepEvent,
  type SweepState,
  sweepSources,
} from "@/domain/sweep-state";

// Written out by hand from the diagrams in docs/ARCHITECTURE.md, so a change
// to the table in the code has to be made here too.
const SWEEP_LEGAL: [SweepState, SweepEvent, SweepState][] = [
  ["quoted", "sell_confirmed", "sold"],
  ["quoted", "abandon", "abandoned"],
  ["sold", "payment_created", "paying"],
  ["sold", "keep", "kept"],
  ["paying", "transfer_confirmed", "loading"],
  ["paying", "payment_completed", "loaded"],
  ["paying", "payment_expired", "expired"],
  ["paying", "payment_underpaid", "underpaid"],
  ["paying", "payment_failed", "failed"],
  ["loading", "payment_completed", "loaded"],
  ["loading", "payment_underpaid", "underpaid"],
  ["loading", "payment_failed", "failed"],
  ["loaded", "card_cancelled", "failed"],
];

const CARD_LEGAL: [CardState, CardEvent, CardState][] = [
  ["none", "order", "ordering"],
  ["ordering", "issued", "activating"],
  ["ordering", "fail", "failed"],
  ["activating", "activated", "active"],
  ["activating", "fail", "failed"],
  ["active", "freeze", "frozen"],
  ["frozen", "unfreeze", "active"],
];

// A late or repeated event that changes nothing, beyond plain replays.
const SWEEP_LATE: [SweepState, SweepEvent][] = [
  ["paying", "sell_confirmed"],
  ["loading", "sell_confirmed"],
  ["loaded", "sell_confirmed"],
  ["loading", "payment_created"],
  ["loaded", "payment_created"],
  ["loaded", "transfer_confirmed"],
];
const CARD_LATE: [CardState, CardEvent][] = [
  ["activating", "order"],
  ["active", "order"],
  ["frozen", "order"],
  ["active", "issued"],
  ["frozen", "issued"],
  ["frozen", "activated"],
];

function suite<S extends string, E extends string>(
  name: string,
  states: readonly S[],
  events: readonly E[],
  legal: [S, E, S][],
  late: [S, E][],
  next: (state: S, event: E) => { kind: "moved" | "same"; state: S },
  sources: (event: E) => readonly S[],
) {
  describe(name, () => {
    it.each(legal)("%s --%s--> %s", (from, event, to) => {
      expect(next(from, event)).toEqual({ kind: "moved", state: to });
    });

    it.each(
      legal,
    )("replaying %s --%s--> %s changes nothing", (from, event, to) => {
      const once = next(from, event).state;
      expect(once).toBe(to);
      expect(next(once, event)).toEqual({ kind: "same", state: to });
    });

    it.each(late)("%s ignores a late %s", (state, event) => {
      expect(next(state, event)).toEqual({ kind: "same", state });
    });

    it("rejects every other pair, and never moves anywhere unlisted", () => {
      const moves = new Map(
        legal.map(([from, event, to]) => [`${from}|${event}`, to]),
      );
      const quiet = new Set(late.map(([state, event]) => `${state}|${event}`));
      for (const [, event, to] of legal) quiet.add(`${to}|${event}`);
      let rejected = 0;
      for (const state of states) {
        for (const event of events) {
          const key = `${state}|${event}`;
          if (moves.has(key)) {
            expect(next(state, event).state, key).toBe(moves.get(key));
          } else if (quiet.has(key)) {
            expect(next(state, event), key).toEqual({ kind: "same", state });
          } else {
            expect(() => next(state, event), key).toThrow(IllegalTransition);
            rejected += 1;
          }
        }
      }
      expect(rejected).toBeGreaterThan(0);
    });

    it("gives the same state when any event is applied twice", () => {
      for (const state of states) {
        for (const event of events) {
          let once: S;
          try {
            once = next(state, event).state;
          } catch {
            continue;
          }
          expect(next(once, event).state, `${state}|${event}`).toBe(once);
        }
      }
    });

    it("lists the states an event may leave, for the guarded UPDATE", () => {
      for (const event of events) {
        const expected = legal
          .filter(([, e]) => e === event)
          .map(([from]) => from);
        expect([...sources(event)].sort()).toEqual([...expected].sort());
      }
    });
  });
}

suite(
  "sweep states",
  SWEEP_STATES,
  SWEEP_EVENTS,
  SWEEP_LEGAL,
  SWEEP_LATE,
  nextSweepState,
  sweepSources,
);
suite(
  "card states",
  CARD_STATES,
  CARD_EVENTS,
  CARD_LEGAL,
  CARD_LATE,
  nextCardState,
  cardSources,
);

describe("typed moves", () => {
  it("returns the target state as a literal type", () => {
    const sold: "sold" = moveSweep("quoted", "sell_confirmed");
    const active: "active" = moveCard("activating", "activated");
    expect([sold, active]).toEqual(["sold", "active"]);
  });

  it("makes an illegal move a type error", () => {
    // @ts-expect-error a quoted sweep has no payment to complete
    expect(() => moveSweep("quoted", "payment_completed")).toThrow(
      IllegalTransition,
    );
    // @ts-expect-error a loaded sweep can't be abandoned
    expect(() => moveSweep("loaded", "abandon")).toThrow(IllegalTransition);
    // @ts-expect-error a card that is not on can't be frozen
    expect(() => moveCard("activating", "freeze")).toThrow(IllegalTransition);
    // @ts-expect-error a failed card stays failed
    expect(() => moveCard("failed", "activated")).toThrow(IllegalTransition);
  });
});

describe("sweep end states", () => {
  it("are the states no event leaves, except a cancelled card after loaded", () => {
    for (const state of SWEEP_END_STATES) {
      for (const event of SWEEP_EVENTS) {
        if (state === "loaded" && event === "card_cancelled") continue;
        try {
          expect(nextSweepState(state, event).kind).toBe("same");
        } catch (error) {
          expect(error).toBeInstanceOf(IllegalTransition);
        }
      }
    }
    expect([...SWEEP_END_STATES].sort()).toEqual(
      ["abandoned", "expired", "failed", "kept", "loaded", "underpaid"].sort(),
    );
  });
});
