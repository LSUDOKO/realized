import { beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Every API route, called the way Next calls it. A new route fails the first
 * test until it is listed here with who may use it.
 */
type Handler = (
  request: Request,
  context: { params: Promise<Record<string, string>> },
) => Promise<Response>;
type Module = { GET?: Handler; POST?: Handler };

const modules = import.meta.glob<Module>("../../src/app/api/**/route.ts");
const at = (path: string) => `../../src/app/api/${path}/route.ts`;

const ACCESS: Record<string, "public" | "session" | "secret" | "demo"> = {
  "GET shared/[slug]": "public",
  "GET config": "public",
  "GET status": "public",
  "GET auth/me": "public",
  "POST auth/signout": "public",
  "POST auth/nonce": "public",
  "POST auth/verify": "public",
  "GET public/receipts": "public",
  "GET profiles/[handle]": "public",
  "GET tokens": "public",
  "GET tokens/search": "public",
  "GET tokens/[mint]": "public",
  "GET tokens/[mint]/candles": "public",
  "GET tokens/[mint]/market": "public",
  "GET leaderboard": "public",
  "POST try": "public",
  "GET try/[id]": "public",
  "POST try/[id]/[action]": "public",
  "POST trades/submit": "session",
  "POST trades/build": "session",
  "GET trades/status": "session",
  "POST trades/quote": "session",
  "POST profiles/[handle]/copy": "session",
  "GET me": "session",
  "POST me": "session",
  "GET card": "session",
  "GET card/transactions": "session",
  "POST card/[action]": "session",
  "GET portfolio": "session",
  "GET receipts": "session",
  "POST receipts/[id]/share": "session",
  "POST settings/telegram": "session",
  "GET rules": "session",
  "POST rules": "session",
  "POST rules/[id]/[action]": "session",
  "GET sweeps": "session",
  "POST sweeps": "session",
  "GET sweeps/[id]": "session",
  "POST sweeps/[id]/[action]": "session",
  "POST cron/tick": "secret",
  "POST webhooks/vibed": "secret",
  "POST dev/[action]": "demo",
};

const A = "Trader1111111111111111111111111111111111111";
const B = "Trader2222222222222222222222222222222222222";
let cookie: Record<"a" | "b", string>;

async function call(
  key: string,
  params: Record<string, string> = {},
  options: { cookie?: string; body?: unknown; query?: string } = {},
): Promise<Response> {
  const [method, path] = key.split(" ");
  const module = await modules[at(path)]();
  const handler = module[method as "GET" | "POST"] as Handler;
  return handler(
    new Request(`https://app.test/api/${path}${options.query ?? ""}`, {
      method,
      headers: options.cookie ? { cookie: options.cookie } : {},
      body: method === "POST" ? JSON.stringify(options.body ?? {}) : undefined,
    }),
    { params: Promise.resolve(params) },
  );
}

// Boot the isolated in-memory database once, before seeding route fixtures.
vi.stubEnv("REALIZED_FAKES", "1");
vi.stubEnv("REALIZED_DEMO_SEED", "");
vi.stubEnv("TOKEN_MINT", "");
const { getDeps } = await import("@/server/runtime");
const deps = await getDeps();

beforeAll(async () => {
  const { sealSession, SESSION_COOKIE } = await import("@/server/auth");
  const now = deps.clock.now();
  const seal = async (id: string, wallet: string) => {
    await deps.db.query(
      "INSERT INTO users (id, wallet, created_at) VALUES ($1, $2, 0)",
      [id, wallet],
    );
    const session = { userId: id, wallet, expiresAt: now + 1e9 };
    return `${SESSION_COOKIE}=${sealSession(session as never, deps.config.sessionSecret)}`;
  };
  cookie = { a: await seal("usr_a", A), b: await seal("usr_b", B) };
  const MINT = "So11111111111111111111111111111111111111112";
  await deps.db.query(
    `INSERT INTO sweeps (id, user_id, wallet, mint, symbol, decimals, state, sell_amount, created_at, updated_at)
     VALUES ('swp_a', 'usr_a', $1, $2, 'SOL', 9, 'quoted', 1, $3, $3)`,
    [A, MINT, now],
  );
  await deps.db.query(
    `INSERT INTO rules (id, user_id, wallet, mint, trigger_kind, trigger_value, share_bps, state, created_at, updated_at)
     VALUES ('rul_a', 'usr_a', $1, $2, 'price', 1, 100, 'active', $3, $3)`,
    [A, MINT, now],
  );
  await deps.db.query(
    "INSERT INTO cards (id, user_id, type, state, created_at, updated_at) VALUES ('crd_a', 'usr_a', 'standard', 'active', 0, 0)",
  );
  await deps.db.query(
    "INSERT INTO card_transactions (id, card_id, kind, amount, status, occurred_at, created_at) VALUES ('tx_a', 'crd_a', 'purchase', 1, 'settled', 0, 0)",
  );
  await deps.db.query(
    "INSERT INTO receipts (id, slug, transaction_id, user_id, category, created_at) VALUES ('rcp_a', 'slug_a', 'tx_a', 'usr_a', 'Transport', 0)",
  );
  await deps.db.query(
    `INSERT INTO submissions (signature, user_id, wallet, mint, symbol, decimals, state, created_at, updated_at)
     VALUES ('sig_a', 'usr_a', $1, $2, 'SOL', 9, 'pending', $3, $3)`,
    [A, MINT, now],
  );
});

it("lists every route and method", async () => {
  const found: string[] = [];
  for (const [file, load] of Object.entries(modules)) {
    const path = file.slice("../../src/app/api/".length, -"/route.ts".length);
    const module = await load();
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
      if (method in module) found.push(`${method} ${path}`);
    }
  }
  expect(found.sort()).toEqual(Object.keys(ACCESS).sort());
});

describe("without a session", () => {
  for (const [key, access] of Object.entries(ACCESS)) {
    if (access !== "session" && access !== "secret") continue;
    it(`${key} answers 401`, async () => {
      expect((await call(key)).status).toBe(401);
    });
  }

  it("a session with one character changed is refused", async () => {
    const forged = cookie.a.replace(/.$/, (c) => (c === "A" ? "Q" : "A"));
    const tampered = cookie.a.replace(/=./, (m) => `${m}x`);
    for (const bad of [forged.slice(0, -2), tampered]) {
      expect((await call("GET me", {}, { cookie: bad })).status).toBe(401);
    }
  });
});

describe("with somebody else's id", () => {
  const cases: [string, Record<string, string>, unknown?, string?][] = [
    ["GET sweeps/[id]", { id: "swp_a" }],
    ...["rebuild", "sell", "pay", "transfer", "keep", "abandon"].map(
      (action): [string, Record<string, string>, unknown] => [
        "POST sweeps/[id]/[action]",
        { id: "swp_a", action },
        {
          fingerprint: "f",
          signedTransaction: "t",
          signature: "1".repeat(64),
          loadAmount: "10000000",
        },
      ],
    ),
    ["POST rules/[id]/[action]", { id: "rul_a", action: "cancel" }],
    ["POST rules/[id]/[action]", { id: "rul_a", action: "rearm" }],
    ["POST receipts/[id]/share", { id: "rcp_a" }, { shared: true }],
    ["GET trades/status", {}, undefined, "?signature=sig_a"],
  ];
  for (const [key, params, body, query] of cases) {
    it(`${key} ${params.action ?? ""} answers 404`, async () => {
      const answer = await call(key, params, { cookie: cookie.b, body, query });
      expect(answer.status).toBe(404);
    });
  }

  it("the owner is let through on the same ids", async () => {
    const mine = { cookie: cookie.a };
    expect((await call("GET sweeps/[id]", { id: "swp_a" }, mine)).status).toBe(
      200,
    );
    expect(
      (
        await call(
          "POST receipts/[id]/share",
          { id: "rcp_a" },
          { ...mine, body: { shared: true } },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          "POST rules/[id]/[action]",
          { id: "rul_a", action: "cancel" },
          mine,
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await call(
          "GET trades/status",
          {},
          { ...mine, query: "?signature=sig_a" },
        )
      ).status,
    ).toBe(200);
  });

  it("a wallet named in the body must be the one signed in", async () => {
    const mint = "So11111111111111111111111111111111111111112";
    const body = { wallet: A, mint, side: "buy", amount: "1000000" };
    for (const key of [
      "POST trades/build",
      "POST trades/quote",
      "POST sweeps",
      "POST rules",
    ]) {
      const answer = await call(
        key,
        {},
        {
          cookie: cookie.b,
          body: {
            ...body,
            triggerKind: "price",
            triggerValue: "1",
            shareBps: 1,
          },
        },
      );
      expect([key, answer.status]).toEqual([key, 403]);
    }
  });
});

describe("limits at the routes", () => {
  it("sign-in stops answering after 20 tries", async () => {
    let last = 0;
    for (let i = 0; i < 21; i++) {
      last = (await call("POST auth/nonce", {}, { body: { wallet: A } }))
        .status;
    }
    expect(last).toBe(429);
  });

  it("the money routes stop after 60 a minute for one trader only", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 70; i++) {
      statuses.push(
        (await call("POST trades/quote", {}, { cookie: cookie.a })).status,
      );
    }
    expect(statuses).toContain(429);
    expect(
      (await call("POST trades/quote", {}, { cookie: cookie.b })).status,
    ).not.toBe(429);
  });
});

describe("on a real server", () => {
  it("the demo routes do not exist", async () => {
    const runtime = await import("@/server/runtime");
    const real = vi.spyOn(runtime, "getFakes").mockResolvedValue(null);
    expect((await call("POST dev/[action]", { action: "fund" })).status).toBe(
      404,
    );
    real.mockRestore();
  });
});
