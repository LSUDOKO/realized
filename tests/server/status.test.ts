import { expect, it, vi } from "vitest";
import { createRpcChain } from "@/adapters/chain/rpc";
import { VibedError } from "@/ports/vibed-cards";
import { serviceStatus } from "@/server/status";
import { world } from "./helpers";

it("keeps private values out of a successful snapshot and reuses it for a minute", async () => {
  const w = await world({ fakes: true });
  const read = vi.spyOn(w.cards, "balance");
  const result = await serviceStatus(w);
  expect(result).toEqual({
    checkedAt: w.clock.now(),
    simulated: true,
    sandbox: true,
    terminal: true,
    feeds: { candles: true, trades: true, holders: true },
    brand: { name: "Realized (fake)", feePercent: 0.7, hostedUrl: null },
    cards: true,
    slot: 1,
    database: true,
  });
  expect(await serviceStatus(w)).toEqual(result);
  expect(read).toHaveBeenCalledTimes(1);
  w.clock.advance(60001);
  await serviceStatus(w);
  expect(read).toHaveBeenCalledTimes(2);
});
it("isolates provider failures and logs only the service and status", async () => {
  const w = await world();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    vi.spyOn(w.cards, "balance").mockRejectedValue(
      new VibedError(401, "private", "private"),
    );
    vi.spyOn(w.chain, "confirmedSlot").mockRejectedValue(new Error("private"));
    vi.spyOn(w.terminal, "tokens").mockResolvedValue([]);
    const result = await serviceStatus(w);
    expect(result).toMatchObject({
      cards: false,
      slot: null,
      terminal: false,
      database: true,
    });
    expect(JSON.stringify([result, log.mock.calls])).not.toContain("private");
    expect(JSON.stringify(log.mock.calls)).toContain("401");
  } finally {
    log.mockRestore();
  }
});
it("requests a confirmed slot and rejects malformed replies", async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ result: 123 }))
    .mockResolvedValueOnce(Response.json({ result: "123" }));
  const chain = createRpcChain({ url: "https://rpc.test", fetch });
  expect(await chain.confirmedSlot()).toBe(123);
  expect(JSON.parse(String(fetch.mock.calls[0][1]?.body))).toMatchObject({
    method: "getSlot",
    params: [{ commitment: "confirmed" }],
  });
  await expect(chain.confirmedSlot()).rejects.toThrow();
});

it("keeps non-Vibed destinations out of the terminal link", async () => {
  const w = await world();
  vi.spyOn(w.terminal, "config").mockResolvedValue({
    name: "Realized",
    logoUrl: null,
    accentColor: null,
    feePpm: 2000n,
    hostedUrl: "https://vibed.cards.example/t/realized",
  });
  expect((await serviceStatus(w)).brand).toEqual({
    name: "Realized",
    feePercent: 0.2,
    hostedUrl: null,
  });
});

it("does not give a healthy list credit for failed detail feeds", async () => {
  const w = await world();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    vi.spyOn(w.terminal, "candles").mockRejectedValue(
      new VibedError(502, "private", "private"),
    );
    vi.spyOn(w.terminal, "holders").mockResolvedValue([]);
    const snapshot = await serviceStatus(w);
    expect(snapshot.terminal).toBe(true);
    expect(snapshot.feeds).toEqual({
      candles: false,
      trades: true,
      holders: false,
    });
    expect(JSON.stringify([snapshot, log.mock.calls])).not.toContain("private");
  } finally {
    log.mockRestore();
  }
});
