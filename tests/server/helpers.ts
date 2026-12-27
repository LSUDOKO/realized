import { FakeChain } from "@/adapters/chain/fake";
import { FakeClock } from "@/adapters/clock";
import { loadMigrations } from "@/adapters/db/load-migrations";
import { migrate } from "@/adapters/db/migrate";
import { createPgliteDb, type PgliteDb } from "@/adapters/db/pglite";
import { FakeNotifier } from "@/adapters/notifier/telegram";
import { createVibedCards } from "@/adapters/vibed/cards-http";
import { FakeVibed } from "@/adapters/vibed/fake-server";
import { FakeTerminal } from "@/adapters/vibed/fake-terminal";
import { createVibedTerminal } from "@/adapters/vibed/terminal-http";
import { newCardId, newSweepId, newUserId } from "@/domain/ids";
import { parseUsd } from "@/domain/money";
import { type Config, readConfig } from "@/server/config";
import type { Deps } from "@/server/deps";
import { handleVibedWebhook, type WebhookResult } from "@/server/webhook";

let shared: PgliteDb | null = null;

/** One database per test file, emptied before each test. */
export async function freshDb(): Promise<PgliteDb> {
  if (!shared) {
    shared = await createPgliteDb();
    await migrate(shared, await loadMigrations());
  } else {
    const tables = await shared.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
    );
    await shared.query(
      `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`,
    );
  }
  return shared;
}

export type World = Deps & {
  clock: FakeClock;
  chain: FakeChain;
  notifier: FakeNotifier;
  vibed: FakeVibed;
  market: FakeTerminal;
  sandbox: ReturnType<typeof createVibedCards>;
  /** Every webhook result since the last call to deliver(). */
  results: WebhookResult[];
  /** Sends the fake's queued webhooks to the handler. */
  deliver(): Promise<WebhookResult[]>;
};

export async function world(config: Partial<Config> = {}): Promise<World> {
  const db = await freshDb();
  const clock = new FakeClock();
  const chain = new FakeChain(() => clock.now());
  const vibed = new FakeVibed({ clock });
  const market = new FakeTerminal({ chain });
  const cards = createVibedCards({ apiKey: vibed.apiKey, fetch: vibed.fetch });
  const deps: World = {
    db,
    clock,
    chain,
    notifier: new FakeNotifier(),
    vibed,
    market,
    cards,
    sandbox: cards,
    terminal: createVibedTerminal({
      terminalKey: market.terminalKey,
      fetch: market.fetch,
    }),
    config: { ...readConfig({ REALIZED_FAKES: "1" }), ...config },
    results: [],
    async deliver() {
      deps.results = [];
      await vibed.deliverWebhooks();
      return deps.results;
    },
  };
  vibed.onWebhook(async (rawBody, headers) => {
    deps.results.push(
      await handleVibedWebhook(deps, rawBody, new Headers(headers)),
    );
  });
  return deps;
}

export const WALLET = "Trader1111111111111111111111111111111111111";

export async function addUser(db: PgliteDb | Deps["db"], wallet = WALLET) {
  const id = newUserId();
  await db.query(
    "INSERT INTO users (id, wallet, created_at) VALUES ($1, $2, 0)",
    [id, wallet],
  );
  return id;
}

/**
 * A user whose sweep has a Vibed payment waiting: the state the webhook
 * route finds things in. `card` picks a first card or a top-up of a live one.
 */
export async function payingSweep(
  w: World,
  options: {
    userId?: string;
    amount?: number;
    proceeds?: number;
    profit?: number;
    topUpOf?: { cardId: string; vibedCardId: string };
  } = {},
) {
  const userId = options.userId ?? (await addUser(w.db));
  const amount = parseUsd(options.amount ?? 100);
  const sweepId = newSweepId();
  let cardId = options.topUpOf?.cardId ?? "";
  if (!options.topUpOf) {
    cardId = newCardId();
    await w.db.query(
      "INSERT INTO cards (id, user_id, type, state, created_at, updated_at) VALUES ($1, $2, 'standard', 'ordering', 0, 0)",
      [cardId, userId],
    );
  }
  const payment = await w.cards.createPayment(
    options.topUpOf
      ? {
          type: "topup",
          amount,
          clientRef: sweepId,
          cardId: options.topUpOf.vibedCardId,
        }
      : {
          type: "card",
          amount,
          clientRef: sweepId,
          cardType: "standard",
          phone: "+15550100",
        },
    sweepId,
  );
  await w.db.query(
    `INSERT INTO sweeps (id, user_id, wallet, mint, symbol, decimals, state, sell_amount,
       sold_proceeds, realized_profit, payment_id, payment_purpose, load_amount, pay_amount,
       card_id, created_at, updated_at)
     VALUES ($1, $2, $3, 'Mint', 'WIF', 6, 'paying', 1, $4, $5, $6, $7, $8, $9, $10, 0, 0)`,
    [
      sweepId,
      userId,
      WALLET,
      parseUsd(options.proceeds ?? options.amount ?? 100),
      parseUsd(options.profit ?? 40),
      payment.id,
      options.topUpOf ? "topup" : "card",
      amount,
      payment.payAmount,
      cardId,
    ],
  );
  return { userId, sweepId, cardId, payment };
}

export async function one<T>(
  db: Deps["db"],
  sql: string,
  params: unknown[] = [],
): Promise<T> {
  const rows = await db.query(sql, params);
  return rows[0] as T;
}
