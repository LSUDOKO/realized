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
import { USDC } from "@/domain/tokens";
import { type Config, readConfig } from "@/server/config";
import type { Deps } from "@/server/deps";
import { handleVibedWebhook, type WebhookResult } from "@/server/webhook";

// Finish the cold WebAssembly startup and migrations before any test can
// see the database. A failed migration must never leave a partial fixture.
const shared = await createPgliteDb();
// Wall-clock timestamps can contain the four-digit sentinel in the leak tests.
await migrate(shared, await loadMigrations(), () => new FakeClock().now());

/** One database per test file, emptied before each test. */
export async function freshDb(): Promise<PgliteDb> {
  const tables = await shared.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
  );
  await shared.query(
    `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(", ")} CASCADE`,
  );
  return shared;
}

export type World = Deps & {
  clock: FakeClock;
  chain: FakeChain;
  notifier: FakeNotifier;
  vibed: FakeVibed;
  market: FakeTerminal;
  cards: ReturnType<typeof createVibedCards>;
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
    sandbox: {
      ...cards,
      /** The trader's wallet sends the USDC on Solana, then Vibed sees it. */
      async payPayment(id) {
        // A payment without a cash-out has no trader who could send anything.
        const ours = await db.query(
          "SELECT id FROM sweeps WHERE payment_id = $1",
          [id],
        );
        if (ours.length > 0) await sendUsdc(deps, id);
        await cards.payPayment(id);
      },
    },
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

/** A confirmed transfer for a payment: from the trader's wallet, unless told. */
export async function sendUsdc(
  w: Pick<World, "db" | "chain">,
  paymentId: string,
  change: { from?: string; to?: string; amount?: bigint } = {},
): Promise<string> {
  const row = await one<{
    wallet: string;
    pay_amount: string;
    pay_address: string;
  }>(
    w.db,
    "SELECT wallet, pay_amount, pay_address FROM sweeps WHERE payment_id = $1",
    [paymentId],
  );
  const from = change.from ?? row.wallet;
  const amount = change.amount ?? BigInt(row.pay_amount);
  const held = w.chain.balanceOf(from, USDC.mint);
  if (held < amount) w.chain.setBalance(from, USDC.mint, amount);
  return w.chain.confirm([
    { owner: from, mint: USDC.mint, delta: -amount },
    {
      owner: change.to ?? row.pay_address,
      mint: USDC.mint,
      delta: amount,
    },
  ]);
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
  // The eligible sell behind the sweep. Without it the load carries no profit.
  const tradeId = `trd_${sweepId}`;
  await w.db.query(
    `INSERT INTO trades (id, user_id, wallet, mint, symbol, decimals, side, token_amount,
       usdc_amount, signature, realized_profit, eligible, created_at)
     VALUES ($1, $2, $3, 'Mint', 'WIF', 6, 'sell', 1, $4, $5, $6, TRUE, 0)`,
    [
      tradeId,
      userId,
      WALLET,
      parseUsd(options.proceeds ?? options.amount ?? 100),
      `sig_${sweepId}`,
      parseUsd(options.profit ?? 40),
    ],
  );
  await w.db.query(
    `INSERT INTO sweeps (id, user_id, wallet, mint, symbol, decimals, state, sell_amount,
       sold_proceeds, realized_profit, payment_id, payment_purpose, load_amount, pay_amount,
       pay_address, card_id, sell_trade_id, created_at, updated_at)
     VALUES ($1, $2, $3, 'Mint', 'WIF', 6, 'paying', 1, $4, $5, $6, $7, $8, $9, $10, $11, $12, 0, 0)`,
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
      payment.payAddress,
      cardId,
      tradeId,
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

/**
 * A trader who buys a token, sees it rise, cashes out to a card and spends.
 * Returns the session and the ids a test needs.
 */
export async function spender(
  w: World,
  options: {
    wallet: string;
    mint?: string;
    buy?: number;
    buyPrice?: string;
    sellPrice?: string;
    load?: number;
    spend?: number;
    merchant?: string;
  },
) {
  const { FAKE_TOKENS, fakeSign } = await import(
    "@/adapters/vibed/fake-terminal"
  );
  const trading = await import("@/server/trading");
  const cashout = await import("@/server/cashout");
  const cards = await import("@/server/cards");
  const mint = options.mint ?? FAKE_TOKENS[0].mint;
  const session = {
    userId: await addUser(w.db, options.wallet),
    wallet: options.wallet,
    expiresAt: 0,
  };
  w.chain.setBalance(options.wallet, USDC.mint, parseUsd(10_000));
  w.market.setPrice(mint, options.buyPrice ?? "1");
  const built = await trading.buildTrade(w, session, {
    wallet: options.wallet,
    mint,
    side: "buy",
    usd: parseUsd(options.buy ?? 100).toString(),
  });
  await trading.submitTrade(w, session, {
    mint,
    fingerprint: built.fingerprint,
    signedTransaction: fakeSign(built.transaction),
  });
  w.market.setPrice(mint, options.sellPrice ?? "3");
  const balance = await w.chain.tokenBalance(options.wallet, mint);
  const started = await cashout.startSweep(w, session, {
    wallet: options.wallet,
    mint,
    amount: balance.toString(),
  });
  const { sweep } = await cashout.sellSweep(w, session, {
    sweepId: started.sweep.id,
    fingerprint: started.fingerprint,
    signedTransaction: fakeSign(started.transaction),
  });
  const paying = await cashout.payForSweep(w, session, {
    sweepId: sweep.id,
    loadAmount: parseUsd(options.load ?? 100).toString(),
    phone: "+14155550100",
  });
  const row = await one<{ payment_id: string; card_id: string }>(
    w.db,
    "SELECT payment_id, card_id FROM sweeps WHERE id = $1",
    [sweep.id],
  );
  await w.sandbox.payPayment(row.payment_id);
  await w.deliver();
  w.clock.advance(31_000);
  await cards.myCard(w, session);
  const card = await one<{ vibed_card_id: string }>(
    w.db,
    "SELECT vibed_card_id FROM cards WHERE id = $1",
    [row.card_id],
  );
  if (options.spend) {
    await w.sandbox.simulateTransaction(card.vibed_card_id, {
      amount: parseUsd(options.spend),
      merchant: options.merchant ?? "CORNER MARKET",
      outcome: "approved",
    });
    await w.deliver();
  }
  return { session, sweep: paying, vibedCardId: card.vibed_card_id, mint };
}
