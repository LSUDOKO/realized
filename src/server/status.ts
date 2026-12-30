import { RpcError } from "@/adapters/chain/rpc";
import { MINUTE } from "@/adapters/clock";
import { VibedError } from "@/ports/vibed-cards";
import type { Deps } from "./deps";
import { limitStatus } from "./limits";

const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";

export type ServiceStatus = {
  checkedAt: number;
  simulated: boolean;
  sandbox: boolean;
  terminal: boolean;
  feeds: { candles: boolean; trades: boolean; holders: boolean };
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
      error instanceof VibedError
        ? error.status
        : error instanceof RpcError
          ? error.code
          : "unavailable",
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
  const [terminal, cards, slot, database, brand, candles, trades, holders] =
    await Promise.all([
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
      probe("candles", async () =>
        (await deps.terminal.candles(WIF, "5m")).some(
          (bar) => Number.isFinite(bar.t) && bar.c > 0,
        ),
      ),
      probe("trades", async () => (await deps.terminal.trades(WIF)).length > 0),
      probe(
        "holders",
        async () => (await deps.terminal.holders(WIF)).length > 0,
      ),
    ]);
  const result = {
    checkedAt,
    simulated: deps.config.fakes,
    sandbox: !deps.config.production,
    terminal: !!terminal,
    feeds: { candles: !!candles, trades: !!trades, holders: !!holders },
    brand,
    cards: !!cards,
    slot,
    database: !!database,
  };
  snapshots.set(deps, result);
  return result;
}
