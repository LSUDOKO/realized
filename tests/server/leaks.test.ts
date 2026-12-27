import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRpcChain } from "@/adapters/chain/rpc";
import { createVibedCards } from "@/adapters/vibed/cards-http";
import type { Session } from "@/server/auth";
import {
  cardCodes,
  cardTransactions,
  cardWalletLink,
  revealCard,
} from "@/server/cards";
import { route } from "@/server/http";
import { runTick } from "@/server/tick";
import { addUser, WALLET, type World, world } from "./helpers";

/** Values that must reach the owner or nobody. */
const SECRET = {
  number: "4929555566667777",
  cvv: "8462",
  expiry: "11/39",
  details: "https://vibed.cards/d/one-time-secret",
  link: "https://vibed.cards/w/wallet-secret",
  code: "739104",
  apiKey: "vbd_live_planted_key",
  rpcKey: "planted-rpc-key",
};

let w: World;
let session: Session;
let logged: string[];

beforeEach(async () => {
  w = await world();
  const userId = await addUser(w.db);
  session = { userId, wallet: WALLET, expiresAt: Number.MAX_SAFE_INTEGER };
  await w.db.query(
    "INSERT INTO cards (id, user_id, vibed_card_id, type, state, created_at, updated_at) VALUES ('crd_a', $1, 'vc_1', 'standard', 'active', 0, 0)",
    [userId],
  );
  logged = [];
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => {
      logged.push(
        args.map((a) => (a instanceof Error ? a.stack : String(a))).join(" "),
      );
    });
  }
});
afterEach(() => vi.restoreAllMocks());

async function everythingStored(): Promise<string> {
  const tables = await w.db.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
  );
  const rows = await Promise.all(
    tables.map((t) => w.db.query(`SELECT * FROM "${t.tablename}"`)),
  );
  return JSON.stringify(rows, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
}

function expectClean(where: string, text: string) {
  for (const [name, value] of Object.entries(SECRET)) {
    expect(text.includes(value), `${name} is in ${where}`).toBe(false);
  }
}

/** Runs a server call the way its route would, and returns the answer text. */
async function through(run: () => Promise<object>): Promise<string> {
  const handler = route(async () => run());
  const answer = await handler(
    new Request("https://app.test/api/card", { method: "POST" }),
    undefined,
  );
  return answer.text();
}

const cardsAnswering = (answer: () => Response) =>
  createVibedCards({ apiKey: SECRET.apiKey, fetch: async () => answer() });

describe("card details, codes and keys", () => {
  it("stay out of the logs and the database when Vibed's error repeats them", async () => {
    const all = Object.values(SECRET).join(" ");
    w.cards = cardsAnswering(() =>
      Response.json({ error: all, message: all }, { status: 500 }),
    );
    w.chain = createRpcChain({
      url: `https://rpc.test/?key=${SECRET.rpcKey}`,
      fetch: async () => {
        throw new Error(`fetch https://rpc.test/?key=${SECRET.rpcKey} failed`);
      },
    }) as unknown as World["chain"];
    await w.db.query(
      "UPDATE cards SET state = 'activating' WHERE id = 'crd_a'",
    );
    await w.db.query(
      `INSERT INTO rules (id, user_id, wallet, mint, trigger_kind, trigger_value, share_bps, state, created_at, updated_at)
       VALUES ('rul_a', $1, $2, 'So11111111111111111111111111111111111111112', 'price', 1, 100, 'active', 0, 0)`,
      [session.userId, WALLET],
    );
    const result = await runTick(w);
    expect(result.errors).toContain("cards");
    await w.db.query("UPDATE cards SET state = 'active' WHERE id = 'crd_a'");
    for (const run of [
      revealCard,
      cardCodes,
      cardWalletLink,
      cardTransactions,
    ]) {
      expectClean("an error answer", await through(() => run(w, session)));
    }
    // A call nothing translates ends in the route's own error log.
    expectClean(
      "a server error answer",
      await through(async () => ({
        card: await w.cards.getCard("vc_1"),
      })),
    );
    expect(logged.length).toBeGreaterThan(0);
    expectClean("the logs", logged.join("\n"));
    expectClean("the database", await everythingStored());
  });

  it.each([
    "inline",
    "url",
  ])("reach the owner without being stored or logged (%s)", async (mode) => {
    w.cards = cardsAnswering(() =>
      Response.json({
        id: "vc_1",
        type: "standard",
        status: "active",
        balance_usd: 10,
        number: SECRET.number,
        cvv: SECRET.cvv,
        expiry: SECRET.expiry,
        ...(mode === "url" ? { details_url: SECRET.details } : {}),
        wallet_link: SECRET.link,
        codes: [{ code: SECRET.code, kind: "payment_3ds" }],
      }),
    );
    const link = await through(() => cardWalletLink(w, session));
    expect(link).toContain(SECRET.link);
    expect(await through(() => revealCard(w, session))).toContain(
      mode === "url" ? SECRET.details : SECRET.number,
    );
    expect(
      await through(async () => ({ c: await cardCodes(w, session) })),
    ).toContain(SECRET.code);
    expectClean("the logs", logged.join("\n"));
    expectClean("the database", await everythingStored());
  });

  it("are dropped from a signed webhook that carries them", async () => {
    const vibed = w.vibed as unknown as {
      emit(type: string, data: Record<string, unknown>): void;
    };
    vibed.emit("card.otp", {
      card_id: "vc_1",
      code: SECRET.code,
      kind: "payment_3ds",
      number: SECRET.number,
      details_url: SECRET.details,
    });
    const [result] = await w.deliver();
    expect(result.status).toBe(200);
    expectClean("the logs", logged.join("\n"));
    expectClean("the database", await everythingStored());
  });
});
