import type { Session } from "./auth";
import type { Deps } from "./deps";
import { HttpError } from "./http";

/** Exit rules a trader can keep watching without holding the project token. */
export const FREE_RULES = 2;

export type Gate = {
  /** False when TOKEN_MINT is unset: then everyone has everything. */
  enabled: boolean;
  /** Holds at least TOKEN_MIN_HOLD. Shown as a mark on the profile. */
  holder: boolean;
  unlocked: boolean;
  /** Null means no limit. */
  ruleLimit: number | null;
};

type GateDeps = Pick<Deps, "chain" | "config">;

export async function gateFor(deps: GateDeps, wallet: string): Promise<Gate> {
  const mint = deps.config.tokenMint;
  if (!mint)
    return { enabled: false, holder: false, unlocked: true, ruleLimit: null };
  // If the chain can't be read, the trader keeps the free tier. Nothing breaks.
  const balance = await deps.chain.tokenBalance(wallet, mint).catch(() => 0n);
  const holder =
    deps.config.tokenMinHold > 0n && balance >= deps.config.tokenMinHold;
  return {
    enabled: true,
    holder,
    unlocked: holder,
    ruleLimit: holder ? null : FREE_RULES,
  };
}

/** For createRule and copyExits: refuses a rule past the free limit. */
export function ruleLimit(deps: GateDeps, session: Session) {
  return async (activeRules: number): Promise<void> => {
    if (!deps.config.tokenMint || activeRules < FREE_RULES) return;
    const gate = await gateFor(deps, session.wallet);
    if (gate.ruleLimit !== null && activeRules >= gate.ruleLimit) {
      throw new HttpError(
        403,
        "rule_limit",
        `You can keep ${FREE_RULES} exit rules. Holding the project token unlocks more.`,
      );
    }
  };
}
