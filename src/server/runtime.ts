import type { FakeChain } from "@/adapters/chain/fake";
import type { OffsetClock } from "@/adapters/clock";
import type { FakeVibed } from "@/adapters/vibed/fake-server";
import type { FakeTerminal } from "@/adapters/vibed/fake-terminal";
import type { VibedCards, VibedSandbox } from "@/ports/vibed-cards";
import { checkProduction, readConfig } from "./config";
import type { Deps } from "./deps";
import { handleVibedWebhook } from "./webhook";

/**
 * The composition root: the one place that picks real adapters or fakes.
 * Routes call getDeps(). Nothing else reads process.env for a key.
 */

export type Fakes = {
  vibed: FakeVibed;
  market: FakeTerminal;
  chain: FakeChain;
  clock: OffsetClock;
  sandbox: VibedCards & VibedSandbox;
  /** Delivers the fake Vibed's queued webhooks to our own handler. */
  flush(): Promise<void>;
};

type Runtime = { deps: Deps; fakes: Fakes | null };

// Next can load this module more than once in dev. The fakes hold state, so
// they live on globalThis.
const holder = globalThis as { __realized?: Promise<Runtime> };

export function getRuntime(): Promise<Runtime> {
  // A failed start is not kept, or one slow dependency would break the
  // process until it restarts.
  holder.__realized ??= build().catch((error) => {
    holder.__realized = undefined;
    throw error;
  });
  return holder.__realized;
}

export async function getDeps(): Promise<Deps> {
  return (await getRuntime()).deps;
}

/** The fakes, or null when the app runs on real systems. */
export async function getFakes(): Promise<Fakes | null> {
  return (await getRuntime()).fakes;
}

async function build(): Promise<Runtime> {
  const config = readConfig(process.env);
  return config.fakes ? buildFakes() : buildReal();
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

/** Telegram when a bot token is set. Otherwise alerts stay in the app. */
async function notifier(demo = false) {
  const { createTelegramNotifier, FakeNotifier, silentNotifier } = await import(
    "@/adapters/notifier/telegram"
  );
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (token) return createTelegramNotifier({ token });
  return demo ? new FakeNotifier() : silentNotifier;
}

async function buildReal(): Promise<Runtime> {
  const [
    { createNeonDb },
    { createVibedCards },
    { createVibedTerminal },
    { createRpcChain },
    { systemClock },
  ] = await Promise.all([
    import("@/adapters/db/neon"),
    import("@/adapters/vibed/cards-http"),
    import("@/adapters/vibed/terminal-http"),
    import("@/adapters/chain/rpc"),
    import("@/adapters/clock"),
  ]);
  const config = readConfig(process.env);
  const problems = checkProduction(config);
  if (problems.length > 0) {
    throw new Error(`${problems.join(" ")} See .env.example.`);
  }
  const cards = createVibedCards({ apiKey: required("VIBED_API_KEY") });
  return {
    fakes: null,
    deps: {
      db: createNeonDb(required("DATABASE_URL")),
      clock: systemClock,
      cards,
      sandbox: config.sandbox ? cards : null,
      terminal: createVibedTerminal({
        terminalKey: required("VIBED_TERMINAL_KEY"),
      }),
      chain: createRpcChain({ url: required("SOLANA_RPC_URL") }),
      notifier: await notifier(),
      config,
    },
  };
}

async function buildFakes(): Promise<Runtime> {
  const [
    { createPgliteDb },
    { migrate },
    { loadMigrations },
    { FakeVibed },
    { FakeTerminal },
    { FakeChain },
    { OffsetClock },
    { createVibedCards },
    { createVibedTerminal },
  ] = await Promise.all([
    import("@/adapters/db/pglite"),
    import("@/adapters/db/migrate"),
    import("@/adapters/db/load-migrations"),
    import("@/adapters/vibed/fake-server"),
    import("@/adapters/vibed/fake-terminal"),
    import("@/adapters/chain/fake"),
    import("@/adapters/clock"),
    import("@/adapters/vibed/cards-http"),
    import("@/adapters/vibed/terminal-http"),
  ]);
  const config = readConfig(process.env);
  const clock = new OffsetClock(process.env.REALIZED_FAKE_NOW);
  const db = await createPgliteDb();
  await migrate(db, await loadMigrations(), () => clock.now());
  const chain = new FakeChain(() => clock.now());
  const vibed = new FakeVibed({ clock, webhookSecret: config.webhookSecret });
  const market = new FakeTerminal({ chain });

  let flushing: Promise<void> = Promise.resolve();
  const flush = () => {
    flushing = flushing.then(async () => {
      await vibed.deliverWebhooks();
    });
    return flushing;
  };
  // Vibed sends webhooks on its own. The fake needs a push after each call.
  const fetchThenFlush: typeof fetch = async (input, init) => {
    const response = await vibed.fetch(input, init);
    setTimeout(() => void flush().catch(() => {}), 0);
    return response;
  };
  const sandbox = createVibedCards({
    apiKey: vibed.apiKey,
    fetch: fetchThenFlush,
  });
  const deps: Deps = {
    db,
    clock,
    cards: sandbox,
    sandbox,
    terminal: createVibedTerminal({
      terminalKey: market.terminalKey,
      fetch: market.fetch,
    }),
    chain,
    notifier: await notifier(true),
    config,
  };
  vibed.onWebhook((rawBody, headers) =>
    handleVibedWebhook(deps, rawBody, new Headers(headers)),
  );
  const fakes: Fakes = { vibed, market, chain, clock, sandbox, flush };
  if (process.env.REALIZED_DEMO_SEED === "1") {
    const { seedDemo } = await import("./dev");
    await seedDemo(deps, fakes);
  }
  return { deps, fakes };
}
