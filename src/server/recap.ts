import { DAY } from "@/adapters/clock";
import type { Usd } from "@/domain/money";
import type { Deps } from "./deps";
import { HttpError } from "./http";
import { scores, weekName, weekStart } from "./leaderboard";
import { publicUser, sharedReceipts } from "./profiles";

export type WeekRecap = {
  handle: string;
  /** The Monday it starts on, like 2026-12-21. */
  week: string;
  /** False while the week is still running. */
  over: boolean;
  score: Usd;
  purchases: number;
  rank: number | null;
  /** Tokens behind the receipts the trader shared that week. */
  paidBy: string[];
};

const WEEK = 7 * DAY;

/**
 * One trader's week, for anyone with the link. It says nothing that isn't
 * public already: the leaderboard's numbers and the shared receipts.
 */
export async function weekRecap(
  deps: Pick<Deps, "db" | "clock">,
  handle: unknown,
  week: unknown,
): Promise<WeekRecap> {
  const user = await publicUser(deps.db, handle);
  const monday =
    typeof week === "string" && /^\d{4}-\d\d-\d\d$/.test(week)
      ? Date.parse(week)
      : Number.NaN;
  const now = deps.clock.now();
  if (
    Number.isNaN(monday) ||
    weekName(monday) !== week ||
    weekStart(monday) !== monday ||
    monday > now
  ) {
    throw new HttpError(
      404,
      "unknown_week",
      "There is no recap for that week.",
    );
  }
  const until = monday + WEEK;
  const rows = await scores(deps.db, monday, 100_000, until);
  const index = rows.findIndex((row) => row.user_id === user.id);
  const shared = await sharedReceipts(deps.db, user.id, monday, until);
  return {
    handle: user.handle as string,
    week,
    over: until <= now,
    score: BigInt(rows[index]?.score ?? 0) as Usd,
    purchases: Number(rows[index]?.purchases ?? 0),
    rank: index < 0 ? null : index + 1,
    paidBy: [
      ...new Set(
        shared
          .filter((receipt) => receipt.spentProfit > 0n)
          .flatMap((receipt) => receipt.paidBy?.symbol ?? []),
      ),
    ],
  };
}
