import { createHmac } from "node:crypto";
import { MINUTE } from "@/adapters/clock";
import type { Session } from "./auth";
import type { Deps } from "./deps";
import { HttpError } from "./http";

/**
 * Fixed-window counters in the database, so every server process shares them.
 * Sign-in is counted by address and never by the wallet in the request:
 * otherwise anyone could lock a trader out by typing their wallet.
 */
const LIMITS = {
  status: { max: 20, window: MINUTE },
  /** Nonce and verify each count one. */
  signIn: { max: 20, window: 15 * MINUTE },
  /** Public reads that we pass on to Vibed. */
  market: { max: 120, window: MINUTE },
  /** Quotes, trades, cash-outs and card actions. */
  money: { max: 60, window: MINUTE },
  /** New runs of /try. Each one makes a virtual card on Vibed's sandbox. */
  run: { max: 10, window: 24 * 60 * MINUTE },
  /** Steps of a run, and the page asking for news. */
  runStep: { max: 90, window: MINUTE },
  /** Requests that make us send a Telegram message. */
  message: { max: 5, window: 15 * MINUTE },
} as const;

type Kind = keyof typeof LIMITS;
type LimitDeps = Pick<Deps, "db" | "clock" | "config">;

/** The first 64 bits of an IPv6 address: one home or server gets them all. */
function network(address: string): string {
  if (!address.includes(":")) return address;
  const [head, tail] = address.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const zeros = Array(Math.max(0, 8 - start.length - end.length)).fill("0");
  return (address.includes("::") ? [...start, ...zeros, ...end] : start)
    .slice(0, 4)
    .join(":");
}

/**
 * Cloudflare sets CF-Connecting-IP itself. X-Forwarded-For can be written by
 * the client, so it is not read. Without Cloudflare everyone shares one count.
 */
export function clientKey(request: Request, secret: string): string {
  const address = request.headers.get("cf-connecting-ip") ?? "unknown";
  return createHmac("sha256", secret)
    .update(network(address))
    .digest("base64url")
    .slice(0, 22);
}

async function count(deps: LimitDeps, kind: Kind, who: string): Promise<void> {
  const { max, window } = LIMITS[kind];
  const now = deps.clock.now();
  const start = now - (now % window);
  const [row] = await deps.db.query<{ count: number }>(
    `INSERT INTO rate_limits (key, window_start, count) VALUES ($1, $2, 1)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.window_start = $2 THEN rate_limits.count + 1 ELSE 1 END,
       window_start = $2
     RETURNING count`,
    [`${kind}:${who}`, start],
  );
  if (Number(row.count) > max * deps.config.rateLimitScale) {
    const seconds = Math.ceil((start + window - now) / 1000);
    const wait =
      seconds > 5400
        ? `${Math.ceil(seconds / 3600)} hours`
        : seconds > 90
          ? `${Math.ceil(seconds / 60)} minutes`
          : `${seconds} seconds`;
    throw new HttpError(
      429,
      "slow_down",
      `Too many requests. Try again in ${wait}.`,
    );
  }
}

export function limitClient(
  deps: LimitDeps,
  request: Request,
  kind: "signIn" | "market" | "run" | "runStep",
): Promise<void> {
  return count(deps, kind, clientKey(request, deps.config.sessionSecret));
}

export function limitUser(
  deps: LimitDeps,
  session: Pick<Session, "userId">,
  kind: "money" | "message",
): Promise<void> {
  return count(deps, kind, session.userId);
}

/** No count is kept longer than a day. */
export async function deleteOldLimits(
  deps: Pick<Deps, "db" | "clock">,
): Promise<void> {
  await deps.db.query("DELETE FROM rate_limits WHERE window_start < $1", [
    deps.clock.now() - 24 * 60 * MINUTE,
  ]);
}

// Cap origin checks across all visitors and all isolates.
export function limitStatus(deps: LimitDeps) {
  return count(deps, "status", "global");
}
