import { HttpError } from "@/server/http";
import { type WeekRecap, weekRecap } from "@/server/recap";
import { getDeps } from "@/server/runtime";

export type Props = { params: Promise<{ handle: string; week: string }> };

/** Null for a private trader, a mistyped week or one that hasn't started. */
export async function load(params: Props["params"]): Promise<WeekRecap | null> {
  const { handle, week } = await params;
  try {
    return await weekRecap(await getDeps(), handle, week);
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }
}

/** "WIF, SOL and 2 more" */
export function tokenList(symbols: string[]): string {
  const shown = symbols.slice(0, 2).join(", ");
  const more = symbols.length - 2;
  return more > 0 ? `${shown} and ${more} more` : shown;
}
