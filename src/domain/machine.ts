/**
 * A state machine as data: for each event, the state it leaves and the state
 * it reaches. Every caller goes through next(), so the table is the only
 * place a transition is defined.
 */

export class IllegalTransition extends Error {
  constructor(
    readonly machine: string,
    readonly state: string,
    readonly event: string,
  ) {
    super(`${machine}: "${event}" is not allowed in state "${state}"`);
    this.name = "IllegalTransition";
  }
}

export type Table<S extends string, E extends string> = Readonly<
  Record<E, Readonly<Partial<Record<S, S>>>>
>;

export type Step<S extends string> = {
  /** "same" means the event had already been applied. Nothing changes. */
  kind: "moved" | "same";
  state: S;
};

export function createMachine<S extends string, E extends string>(
  name: string,
  table: Table<S, E>,
  /** The happy path in order. A state on it is "past" every state before it. */
  path: readonly S[],
) {
  const rank = (state: S) => path.indexOf(state);

  return {
    /**
     * The state after an event. Applying an event again, or after the machine
     * has moved on along the path, changes nothing. Anything else throws.
     */
    next(state: S, event: E): Step<S> {
      const moves = table[event] as Partial<Record<S, S>>;
      const target = moves[state];
      if (target !== undefined) return { kind: "moved", state: target };
      const targets = Object.values(moves) as S[];
      const replay = targets.includes(state);
      const late =
        rank(state) >= 0 &&
        targets.some((to) => rank(to) >= 0 && rank(state) >= rank(to));
      if (replay || late) return { kind: "same", state };
      throw new IllegalTransition(name, state, event);
    },

    /** The states an event may leave: the guard of its single UPDATE. */
    sources(event: E): S[] {
      return Object.keys(table[event]) as S[];
    },
  };
}
