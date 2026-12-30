import { afterEach, expect, it, vi } from "vitest";
import { createVibedTerminal } from "@/adapters/vibed/terminal-http";
import { GET as candles } from "@/app/api/tokens/[mint]/candles/route";
import { GET as market } from "@/app/api/tokens/[mint]/market/route";
import { GET as detail } from "@/app/api/tokens/[mint]/route";
import { GET as list } from "@/app/api/tokens/route";
import { GET as search } from "@/app/api/tokens/search/route";

const upstream = vi.fn<typeof fetch>();
vi.mock("@/server/runtime", () => ({
  getDeps: () => ({
    db: { query: async () => [] },
    clock: { now: () => 0 },
    terminal: createVibedTerminal({ terminalKey: "test", fetch: upstream }),
  }),
}));
vi.mock("@/server/limits", () => ({ limitClient: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  upstream.mockReset();
});
const mint = "NotAToken1111111111111111111111111111111111";
const context = { params: Promise.resolve({ mint }) };
const request = new Request("https://app.test/api/tokens?q=private");
const refused = () =>
  Response.json({ error: "private", message: "private" }, { status: 403 });
for (const [name, handler] of Object.entries({
  list,
  search,
  detail,
  candles,
  market,
})) {
  it(`${name} redacts a terminal refusal and records its status`, async () => {
    const logs = vi.spyOn(console, "error").mockImplementation(() => {});
    upstream.mockImplementation(async () => refused());
    const response = await handler(request, context);
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ error: "terminal_down" });
    expect(JSON.stringify(logs.mock.calls)).toContain("403");
    expect(JSON.stringify(logs.mock.calls)).not.toContain("private");
  });
}
it("redacts connection errors without an HTTP status", async () => {
  const logs = vi.spyOn(console, "error").mockImplementation(() => {});
  upstream.mockRejectedValueOnce(new TypeError("private"));
  const response = await list(request, undefined);
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain("private");
  expect(JSON.stringify(logs.mock.calls)).not.toContain("private");
});

it("redacts failures after token lookup", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  upstream
    .mockResolvedValueOnce(Response.json({ mint, decimals: 6 }))
    .mockResolvedValueOnce(refused());
  const response = await candles(request, context);
  expect(response.status).toBe(502);
  expect(await response.text()).not.toContain("private");
});
it("keeps request validation and missing tokens distinct", async () => {
  expect(
    (await search(new Request("https://app.test/"), undefined)).status,
  ).toBe(400);
  upstream.mockResolvedValueOnce(new Response(null, { status: 404 }));
  expect((await detail(request, context)).status).toBe(404);
});

it("recovers from a transient gateway failure on a public read", async () => {
  upstream
    .mockResolvedValueOnce(new Response(null, { status: 502 }))
    .mockResolvedValueOnce(Response.json({ tokens: [{ mint, price: 1 }] }));
  const response = await list(request, undefined);
  expect(response.status).toBe(200);
  expect((await response.json()).tokens[0].mint).toBe(mint);
  expect(upstream).toHaveBeenCalledTimes(2);
});

it("does not retry when the provider specifies a waiting period", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  upstream.mockResolvedValueOnce(
    new Response(null, { status: 503, headers: { "Retry-After": "15" } }),
  );
  expect((await list(request, undefined)).status).toBe(502);
  expect(upstream).toHaveBeenCalledTimes(1);
});

const token = () => Response.json({ mint, decimals: 6 });
const trade = { id: "one", side: "buy", usd: 7, amount: 5 };
const holder = { wallet: "one", pct: 1.5 };

it("retries a dropped candle request without repeating the successful lookup", async () => {
  upstream
    .mockResolvedValueOnce(token())
    .mockRejectedValueOnce(new TypeError("connection reset"))
    .mockResolvedValueOnce(
      Response.json({ candles: [{ t: 1, o: 2, h: 3, l: 1, c: 2, v: 1 }] }),
    );
  const result = await candles(request, context);
  expect(result.status).toBe(200);
  expect((await result.json()).candles[0].c).toBe(2);
  expect(
    upstream.mock.calls.map(([url]) => String(url).endsWith("/candles?tf=5m")),
  ).toEqual([false, true, true]);
});

it("only retries the holder feed when a gateway drops it", async () => {
  upstream
    .mockResolvedValueOnce(token())
    .mockResolvedValueOnce(Response.json({ trades: [trade] }))
    .mockResolvedValueOnce(new Response(null, { status: 502 }))
    .mockResolvedValueOnce(Response.json({ holders: [holder] }));
  const result = await market(request, context);
  expect(await result.json()).toMatchObject({
    trades: [trade],
    holders: [{ wallet: "one", percent: 1.5 }],
  });
  expect(upstream).toHaveBeenCalledTimes(4);
});

it("keeps real trades if the holder feed remains unavailable", async () => {
  const logs = vi.spyOn(console, "error").mockImplementation(() => {});
  upstream
    .mockResolvedValueOnce(token())
    .mockResolvedValueOnce(Response.json({ trades: [trade] }))
    .mockImplementation(async () => new Response("private", { status: 503 }));
  const result = await market(request, context);
  expect(result.status).toBe(200);
  expect(await result.json()).toMatchObject({
    trades: [trade],
    holders: [],
    unavailable: ["holders"],
  });
  expect(upstream).toHaveBeenCalledTimes(4);
  expect(JSON.stringify(logs.mock.calls)).toContain("holders");
  expect(JSON.stringify(logs.mock.calls)).not.toContain("private");
});

it("distinguishes a malformed trade feed from a genuine empty list", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  upstream
    .mockResolvedValueOnce(token())
    .mockResolvedValueOnce(Response.json({ error: "private" }))
    .mockResolvedValueOnce(Response.json({ holders: [] }));
  const result = await market(request, context);
  expect(await result.json()).toEqual({
    trades: [],
    holders: [],
    unavailable: ["trades"],
  });
  expect(upstream).toHaveBeenCalledTimes(3);
});

it("returns a safe error when both feeds fail, without retrying rate limits", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  upstream
    .mockResolvedValueOnce(token())
    .mockImplementation(async () => new Response("private", { status: 429 }));
  const result = await market(request, context);
  expect(result.status).toBe(502);
  expect(await result.text()).not.toContain("private");
  expect(upstream).toHaveBeenCalledTimes(3);
});

it("aborts stalled market reads and caps attempts", async () => {
  vi.useFakeTimers();
  try {
    vi.spyOn(console, "error").mockImplementation(() => {});
    upstream.mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          );
        }),
    );
    const answer = list(request, undefined);
    await vi.advanceTimersByTimeAsync(10_500);
    expect(upstream).toHaveBeenCalledTimes(2);
    expect((await answer).status).toBe(502);
  } finally {
    vi.useRealTimers();
  }
});

it("never retries a terminal submission", async () => {
  upstream.mockImplementation(async () => new Response(null, { status: 502 }));
  const terminal = createVibedTerminal({
    terminalKey: "test",
    fetch: upstream,
  });
  await expect(
    terminal.submit({
      wallet: "test",
      mint,
      signedTransaction: "test",
      fingerprint: "test",
    }),
  ).rejects.toMatchObject({ status: 502 });
  expect(upstream).toHaveBeenCalledTimes(1);
});

it("also respects Retry-After as an HTTP date", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const later = new Date(Date.now() + 60_000).toUTCString();
  upstream.mockImplementation(
    async () =>
      new Response(null, { status: 503, headers: { "Retry-After": later } }),
  );
  expect((await list(request, undefined)).status).toBe(502);
  expect(upstream).toHaveBeenCalledTimes(1);
});
