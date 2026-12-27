import { describe, expect, it } from "vitest";
import { parseUsd } from "@/domain/money";
import { USDC } from "@/domain/tokens";
import { devAction, seedDemo } from "@/server/dev";
import { leaderboard } from "@/server/leaderboard";
import { getProfile, latestSharedReceipts } from "@/server/profiles";
import type { Fakes } from "@/server/runtime";
import { addUser, WALLET, type World, world } from "./helpers";

function fakesOf(w: World): Fakes {
  return {
    vibed: w.vibed,
    market: w.market,
    chain: w.chain,
    sandbox: w.sandbox,
    clock: w.clock as unknown as Fakes["clock"],
    flush: async () => {
      await w.deliver();
    },
  };
}

describe("the demo seed", () => {
  it("fills the board through the real use cases, once", async () => {
    const w = await world();
    const before = (await w.terminal.tokens()).map((t) => t.price);
    expect(await seedDemo(w, fakesOf(w))).toBe(true);
    expect(await seedDemo(w, fakesOf(w))).toBe(false);

    const board = await leaderboard(w, "all");
    expect(board.rows).toHaveLength(4);
    expect(
      board.rows
        .map((row) => row.handle)
        .filter(Boolean)
        .sort(),
    ).toEqual(["juno", "mira", "oko"]);
    expect(board.rows.some((row) => row.name === "Private trader")).toBe(true);
    for (const row of board.rows) expect(row.score).toBeGreaterThan(0n);

    const latest = await latestSharedReceipts(w);
    expect(latest).toHaveLength(3);
    expect(latest.every((receipt) => receipt.shared && receipt.trader)).toBe(
      true,
    );
    // Only oko chose to show the shop.
    for (const receipt of latest) {
      expect(receipt.merchant === null).toBe(receipt.trader !== "oko");
    }
    expect((await getProfile(w, "mira")).rules).toHaveLength(2);
    // The market is left where it was.
    expect((await w.terminal.tokens()).map((t) => t.price)).toEqual(before);
  });
});

describe("demo controls", () => {
  it("funds the signed-in wallet and refuses a visitor", async () => {
    const w = await world();
    const session = {
      userId: await addUser(w.db),
      wallet: WALLET,
      expiresAt: 0,
    };
    await devAction(w, fakesOf(w), session, "fund", {});
    await devAction(w, fakesOf(w), session, "fund", {
      usd: parseUsd(50).toString(),
    });
    expect(w.chain.balanceOf(WALLET, USDC.mint)).toBe(parseUsd(1050));
    await expect(
      devAction(w, fakesOf(w), null, "fund", {}),
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      devAction(w, fakesOf(w), session, "nope", {}),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("moves a price by a percent and the clock by a time", async () => {
    const w = await world();
    const [token] = await w.terminal.tokens();
    await devAction(w, fakesOf(w), null, "price", {
      mint: token.mint,
      percent: 200,
    });
    expect((await w.terminal.token(token.mint))?.price).toBe(
      (token.price as bigint) * 2n,
    );
    const now = w.clock.now();
    await devAction(w, fakesOf(w), null, "clock", { ms: 60_000 });
    expect(w.clock.now()).toBe(now + 60_000);
    await expect(
      devAction(w, fakesOf(w), null, "clock", { ms: -5 }),
    ).rejects.toMatchObject({ status: 400 });
  });
});
