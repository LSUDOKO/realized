import { parseUsd, type Usd } from "@/domain/money";

export type Config = {
  /** Real money: a live Vibed key. Test events are refused. */
  production: boolean;
  /** Every outside system is a fake in this process. */
  fakes: boolean;
  /**
   * Real wallets and a real market, but a vbd_test_ Cards key. A payment would
   * send real USDC for a test virtual card, so payments are refused.
   */
  sandbox: boolean;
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
  /** Multiplies every rate limit. The page tests share one address, so they raise it. */
  rateLimitScale: number;
};

type Env = Record<string, string | undefined>;

export function readConfig(env: Env): Config {
  const fakes = env.REALIZED_FAKES === "1";
  return {
    production:
      env.NODE_ENV === "production" &&
      !fakes &&
      !env.VIBED_API_KEY?.startsWith("vbd_test_"),
    fakes,
    sandbox: !fakes && env.VIBED_API_KEY?.startsWith("vbd_test_") === true,
    webhookSecret: env.VIBED_WEBHOOK_SECRET || (fakes ? "whsec_fake" : ""),
    sessionSecret:
      env.SESSION_SECRET || (fakes ? "fake-session-secret-for-local-use" : ""),
    cronSecret: env.CRON_SECRET || (fakes ? "fake-cron-secret" : ""),
    tokenMint: env.TOKEN_MINT || null,
    tokenMinHold: /^\d+$/.test(env.TOKEN_MIN_HOLD ?? "")
      ? BigInt(env.TOKEN_MIN_HOLD as string)
      : 0n,
    minLiquidity: parseUsd(env.MIN_LIQUIDITY_USD || "50000"),
    appUrl: env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
    rateLimitScale: Number(env.RATE_LIMIT_SCALE) || 1,
  };
}

/** What would make a real server unsafe. Names the variable, never its value. */
export function checkProduction(
  config: Pick<
    Config,
    "appUrl" | "sessionSecret" | "cronSecret" | "webhookSecret"
  >,
): string[] {
  const problems: string[] = [];
  // Over http the session cookie loses Secure, and wallets would sign for localhost.
  if (!config.appUrl.startsWith("https://"))
    problems.push("NEXT_PUBLIC_APP_URL must be an https address.");
  if (config.sessionSecret.length < 32)
    problems.push("SESSION_SECRET must have at least 32 characters.");
  if (config.cronSecret.length < 32)
    problems.push("CRON_SECRET must have at least 32 characters.");
  if (!config.webhookSecret) problems.push("VIBED_WEBHOOK_SECRET is not set.");
  return problems;
}
