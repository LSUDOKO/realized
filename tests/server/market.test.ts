import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MINUTE } from "@/adapters/clock";
import { FAKE_TOKENS } from "@/adapters/vibed/fake-terminal";
import { parseUsd } from "@/domain/money";
import { VibedError } from "@/ports/vibed-cards";
import { refreshTokenList, tokenList } from "@/server/market";
import { runTick } from "@/server/tick";
import { quoteTrade } from "@/server/trading";
import { addUser, one, WALLET, type World, world } from "./helpers";

const down = async () => {
  throw new VibedError(502, "HTTP_502", "private");
};

describe("the token list pages show", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  const terminal = (tokens: World["terminal"]["tokens"]) => ({
    ...w,
    terminal: { ...w.terminal, tokens },
  });

  it("keeps a good read with exact prices and answers with it without asking again", async () => {
    const live = await tokenList(w);
    expect(live).toMatchObject({ stale: false, asOf: w.clock.now() });
    const asOf = live.asOf;
    w.clock.advance(MINUTE);
    const tokens = vi.fn(down);
    const kept = await tokenList(terminal(tokens));
    expect(tokens).not.toHaveBeenCalled();
    expect(kept).toEqual({ tokens: live.tokens, asOf, stale: false });
    expect(typeof kept.tokens[0].price).toBe("bigint");
  });

  it("falls back to the last good list with its time when the live read fails", async () => {
    const live = await tokenList(w);
    w.clock.advance(10 * MINUTE);
    expect(await tokenList(terminal(down))).toEqual({
      tokens: live.tokens,
      asOf: live.asOf,
      stale: true,
    });
  });

  it("does not make a visitor wait for a slow feed when an older list exists", async () => {
    await tokenList(w);
    w.clock.advance(10 * MINUTE);
    vi.useFakeTimers();
    let answered = false;
    const answer = tokenList(
      terminal(() => new Promise<never>(() => {})),
    ).finally(() => {
      answered = true;
    });
    // The database read is real, so let it finish before the timer runs.
    await vi.waitFor(async () => {
      await vi.advanceTimersByTimeAsync(2600);
      expect(answered).toBe(true);
    });
    expect((await answer).stale).toBe(true);
  });

  it("fails when there is no list, or only one too old to show", async () => {
    await expect(tokenList(terminal(down))).rejects.toMatchObject({
      status: 502,
    });
    await tokenList(w);
    w.clock.advance(61 * MINUTE);
    await expect(tokenList(terminal(down))).rejects.toMatchObject({
      status: 502,
    });
  });

  it("writes at most about once a minute and never replaces prices with nothing", async () => {
    const taken = async () =>
      Number(
        (
          await one<{ taken_at: string }>(
            w.db,
            "SELECT taken_at FROM market_snapshots",
          )
        ).taken_at,
      );
    const first = w.clock.now();
    await refreshTokenList(w);
    w.clock.advance(20_000);
    await refreshTokenList(w);
    expect(await taken()).toBe(first);
    w.clock.advance(MINUTE);
    await refreshTokenList(terminal(async () => []));
    expect(await taken()).toBe(first);
    await refreshTokenList(w);
    expect(await taken()).toBe(w.clock.now());
  });

  it("still answers from the live feed when the database is down", async () => {
    const db = {
      ...w.db,
      query: async () => {
        throw new Error("connection lost");
      },
    };
    expect((await tokenList({ ...w, db })).tokens).toHaveLength(
      FAKE_TOKENS.length,
    );
  });

  it("the tick refreshes it, and names the step when the feed is down", async () => {
    expect((await runTick(w)).errors).toEqual([]);
    expect((await tokenList(terminal(down))).stale).toBe(false);
    expect((await runTick(terminal(down))).errors).toEqual(["market"]);
  });

  it("is never the price behind a quote", async () => {
    await tokenList(w);
    const broken = {
      ...w,
      terminal: { ...w.terminal, token: down, quote: down },
    };
    await expect(
      quoteTrade(
        broken,
        { userId: await addUser(w.db), wallet: WALLET, expiresAt: 0 },
        {
          wallet: WALLET,
          mint: FAKE_TOKENS[0].mint,
          side: "buy",
          usd: parseUsd(10).toString(),
        },
      ),
    ).rejects.toThrow();
  });
});
