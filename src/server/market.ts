import { MINUTE } from "@/adapters/clock";
import type { Price, Usd } from "@/domain/money";
import type { TerminalToken } from "@/ports/vibed-terminal";
import type { Deps } from "./deps";
import { describeError } from "./log";

/**
 * The token list as pages show it. The live feed takes seconds and sometimes
 * fails, so the last good answer is kept in the database and refreshed by the
 * tick. For display only: quotes, exit rules, eligibility and settlement read
 * the terminal itself.
 */

export type TokenList = {
  tokens: TerminalToken[];
  /** When the terminal gave these prices. */
  asOf: number;
  /** The live feed did not answer, so these are the last good prices. */
  stale: boolean;
};

type MarketDeps = Pick<Deps, "db" | "clock" | "terminal">;

/** Young enough to answer with, without asking the terminal. */
const FRESH = 2 * MINUTE;
/** Older prices mislead more than an error does, so then only the live feed counts. */
const USABLE = 60 * MINUTE;
/** How long a visitor waits for the live feed when an older list exists. */
const PATIENCE = 2500;
const WRITE_EVERY = MINUTE - 5000;

export async function tokenList(deps: MarketDeps): Promise<TokenList> {
  const saved = await readSnapshot(deps);
  const age = saved ? deps.clock.now() - saved.asOf : Number.POSITIVE_INFINITY;
  if (saved && age < FRESH) return saved;
  if (!saved || age > USABLE) return refreshTokenList(deps);

  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), PATIENCE);
  });
  // The adapter logs why a read failed.
  const live = refreshTokenList(deps).catch(() => null);
  const answer = await Promise.race([live, late]);
  clearTimeout(timer);
  return answer ?? { ...saved, stale: true };
}

/** Reads the live list and keeps it. The tick calls this every minute. */
export async function refreshTokenList(deps: MarketDeps): Promise<TokenList> {
  const tokens = await deps.terminal.tokens();
  const asOf = deps.clock.now();
  // An empty or unpriced answer must not replace a good one.
  if (tokens.some((token) => token.price !== null && token.price > 0n)) {
    await deps.db
      .query(
        `INSERT INTO market_snapshots (name, body, taken_at) VALUES ('tokens', $1, $2)
         ON CONFLICT (name) DO UPDATE SET body = $1, taken_at = $2
         WHERE market_snapshots.taken_at <= $3`,
        [
          JSON.stringify(tokens, (_key, value) =>
            typeof value === "bigint" ? value.toString() : value,
          ),
          asOf,
          asOf - WRITE_EVERY,
        ],
      )
      .catch((error) => failed("write", error));
  }
  return { tokens, asOf, stale: false };
}

async function readSnapshot(deps: MarketDeps): Promise<TokenList | null> {
  try {
    const [row] = await deps.db.query<{ body: string; taken_at: string }>(
      "SELECT body, taken_at FROM market_snapshots WHERE name = 'tokens'",
    );
    if (!row) return null;
    const tokens = (JSON.parse(row.body) as TerminalToken[]).map((token) => ({
      ...token,
      price: token.price === null ? null : (BigInt(token.price) as Price),
      liquidity:
        token.liquidity === null ? null : (BigInt(token.liquidity) as Usd),
    }));
    return { tokens, asOf: Number(row.taken_at), stale: false };
  } catch (error) {
    // The live feed can still answer.
    failed("read", error);
    return null;
  }
}

function failed(what: string, error: unknown): void {
  console.error(`[market] snapshot ${what} failed: ${describeError(error)}`);
}
