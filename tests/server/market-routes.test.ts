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
