import { parseUsd, type Usd } from "@/domain/money";

export type Config = {
  /** Test events are rejected and dev routes are off. */
  production: boolean;
  /** Every outside system is a fake in this process. */
  fakes: boolean;
  webhookSecret: string;
  sessionSecret: string;
  cronSecret: string;
  /** The gate token's mint, or null when there is no gate. */
  tokenMint: string | null;
  /** Base units of the gate token a wallet must hold. */
  tokenMinHold: bigint;
  /** A sell counts for the leaderboard only above this pool liquidity. */
  minLiquidity: Usd;
  appUrl: string;
};

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): Config {
  const fakes = env.REALIZED_FAKES === "1";
  return {
    production: env.NODE_ENV === "production" && !fakes,
    fakes,
    webhookSecret: env.VIBED_WEBHOOK_SECRET ?? (fakes ? "whsec_fake" : ""),
    sessionSecret:
      env.SESSION_SECRET ?? (fakes ? "fake-session-secret-for-local-use" : ""),
    cronSecret: env.CRON_SECRET ?? (fakes ? "fake-cron-secret" : ""),
    tokenMint: env.TOKEN_MINT || null,
    tokenMinHold: /^\d+$/.test(env.TOKEN_MIN_HOLD ?? "")
      ? BigInt(env.TOKEN_MIN_HOLD as string)
      : 0n,
    minLiquidity: parseUsd(env.MIN_LIQUIDITY_USD || "50000"),
    appUrl: env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  };
}
