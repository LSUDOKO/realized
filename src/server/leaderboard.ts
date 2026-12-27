import { DAY } from "@/adapters/clock";
import type { Usd } from "@/domain/money";
import type { Db } from "@/ports/db";
import type { Deps } from "./deps";
import { gateFor } from "./gate";

export type Period = "week" | "all";

export type LeaderboardRow = {
  rank: number;
  /** The handle, or "Private trader" for a trader who has not gone public. */
  name: string;
  handle: string | null;
  score: Usd;
  purchases: number;
  /** Holds the project token. Checked for the top rows only. */
  holder: boolean;
};

/** Monday 00:00 UTC of the week a time falls in. */
export function weekStart(now: number): number {
  const day = Math.floor(now / DAY);
  // 1 January 1970 was a Thursday.
  return (day - ((day + 3) % 7)) * DAY;
}

/** A week as it is written in a link: its Monday, like 2026-12-21. */
export const weekName = (monday: number) =>
  new Date(monday).toISOString().slice(0, 10);

type ScoreRow = {
  user_id: string;
  wallet: string;
  handle: string | null;
  is_public: boolean;
  score: string;
  purchases: string;
};

/** Every trader with a score above zero from `since` up to `until`, best first. */
export async function scores(
  db: Db,
  since: number,
  limit = 100,
  until: number | null = null,
): Promise<ScoreRow[]> {
  return db.query<ScoreRow>(
    `SELECT u.id AS user_id, u.wallet, u.handle, u.is_public,
            SUM(t.spent_profit) AS score,
            COUNT(*) FILTER (WHERE t.spent_profit > 0) AS purchases
     FROM card_transactions t
     JOIN cards c ON c.id = t.card_id
     JOIN users u ON u.id = c.user_id
     WHERE t.kind = 'purchase' AND t.occurred_at >= $1
       AND ($3::bigint IS NULL OR t.occurred_at < $3::bigint)
     GROUP BY u.id, u.wallet, u.handle, u.is_public
     HAVING SUM(t.spent_profit) > 0
     ORDER BY SUM(t.spent_profit) DESC,
              MIN(t.occurred_at) FILTER (WHERE t.spent_profit > 0), u.id
     LIMIT $2`,
    [since, limit, until],
  );
}

/** One chain read per row, so the mark is looked up for the top rows only. */
const HOLDER_ROWS = 25;

export async function leaderboard(
  deps: Pick<Deps, "db" | "clock" | "chain" | "config">,
  period: Period,
): Promise<{ period: Period; since: number; rows: LeaderboardRow[] }> {
  const since = period === "week" ? weekStart(deps.clock.now()) : 0;
  const rows = await scores(deps.db, since);
  const holders = await Promise.all(
    rows.map(async (row, index) =>
      deps.config.tokenMint && index < HOLDER_ROWS
        ? (await gateFor(deps, row.wallet)).holder
        : false,
    ),
  );
  return {
    period,
    since,
    rows: rows.map((row, index) => {
      const shown = row.is_public && row.handle ? row.handle : null;
      return {
        rank: index + 1,
        name: shown ?? "Private trader",
        handle: shown,
        score: BigInt(row.score) as Usd,
        purchases: Number(row.purchases),
        holder: holders[index],
      };
    }),
  };
}

/** A trader's score and rank for a period. Rank is null with no score. */
export async function standing(
  deps: Pick<Deps, "db" | "clock">,
  userId: string,
  period: Period,
): Promise<{ score: Usd; rank: number | null }> {
  const since = period === "week" ? weekStart(deps.clock.now()) : 0;
  const rows = await scores(deps.db, since, 100_000);
  const index = rows.findIndex((row) => row.user_id === userId);
  if (index < 0) return { score: 0n as Usd, rank: null };
  return { score: BigInt(rows[index].score) as Usd, rank: index + 1 };
}
