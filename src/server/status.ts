import { MINUTE } from "@/adapters/clock";
import { VibedError } from "@/ports/vibed-cards";
import type { Deps } from "./deps";
import { limitStatus } from "./limits";

export type ServiceStatus = {
  checkedAt: number;
  simulated: boolean;
  sandbox: boolean;
  terminal: boolean;
  brand: { name: string; feePercent: number; hostedUrl: string | null } | null;
  cards: boolean;
  slot: number | null;
  database: boolean;
};

// Never share pending network I/O between Cloudflare requests.
const snapshots = new WeakMap<Deps, ServiceStatus>();

async function probe<T>(
  name: string,
  read: () => Promise<T>,
): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      read(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Timeout")), 6500);
      }),
    ]);
  } catch (error) {
    console.error(
      "[service check]",
      name,
      error instanceof VibedError ? error.status : "unavailable",
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function serviceStatus(deps: Deps): Promise<ServiceStatus> {
  const checkedAt = deps.clock.now();
  const previous = snapshots.get(deps);
  if (
    previous &&
    checkedAt >= previous.checkedAt &&
    checkedAt - previous.checkedAt < MINUTE
  )
    return previous;
  await limitStatus(deps);
  const [terminal, cards, slot, database, brand] = await Promise.all([
    probe("terminal", async () =>
      (await deps.terminal.tokens()).some(
        (t) => t.price !== null && t.price > 0n,
      ),
    ),
    probe("cards", async () => {
      await deps.cards.balance();
      return true;
    }),
    probe("solana", () => deps.chain.confirmedSlot()),
    probe("database", async () => {
      await deps.db.query("SELECT 1 FROM trades LIMIT 1");
      return true;
    }),
    probe("brand", async () => {
      const { name, hostedUrl, feePpm } = await deps.terminal.config();
      return {
        name,
        feePercent: Number(feePpm) / 10000,
        hostedUrl:
          hostedUrl &&
          /^https:\/\/vibed\.cards\/t\/[a-zA-Z0-9_-]+$/.test(hostedUrl)
            ? hostedUrl
            : null,
      };
    }),
  ]);
  const result = {
    checkedAt,
    simulated: deps.config.fakes,
    sandbox: !deps.config.production,
    terminal: !!terminal,
    brand,
    cards: !!cards,
    slot,
    database: !!database,
  };
  snapshots.set(deps, result);
  return result;
}
