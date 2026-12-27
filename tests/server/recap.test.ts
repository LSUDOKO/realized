import { beforeEach, describe, expect, it } from "vitest";
import { DAY } from "@/adapters/clock";
import { weekStart } from "@/server/leaderboard";
import {
  getProfile,
  listReceipts,
  shareReceipt,
  updateProfile,
} from "@/server/profiles";
import { weekRecap } from "@/server/recap";
import { spender, type World, world } from "./helpers";

const A = "Alice11111111111111111111111111111111111111";
const B = "Bob1111111111111111111111111111111111111111";
const iso = (time: number) => new Date(time).toISOString().slice(0, 10);

describe("the weekly recap", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  it("adds up one week, and matches the profile's score", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    const bob = await spender(w, { wallet: B, spend: 60 });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    await updateProfile(w, bob.session, { handle: "bob", isPublic: true });

    const week = iso(weekStart(w.clock.now()));
    const recap = await weekRecap(w, "alice", week);
    expect(recap).toMatchObject({
      handle: "alice",
      week,
      purchases: 1,
      rank: 2,
      over: false,
    });
    expect(recap.score).toBeGreaterThan(0n);
    expect(recap.score).toBe((await getProfile(w, "alice")).scoreWeek);
  });

  it("names only tokens from receipts the trader shared", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    const week = iso(weekStart(w.clock.now()));
    expect((await weekRecap(w, "alice", week)).paidBy).toEqual([]);

    const [receipt] = await listReceipts(w, alice.session);
    await shareReceipt(w, alice.session, receipt.id, { shared: true });
    expect((await weekRecap(w, "alice", week)).paidBy).toEqual([
      receipt.paidBy?.symbol,
    ]);
  });

  it("keeps a past week as it was, and starts the next one empty", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    const monday = weekStart(w.clock.now());
    const before = await weekRecap(w, "alice", iso(monday));
    w.clock.advance(7 * DAY);
    expect(await weekRecap(w, "alice", iso(monday))).toEqual({
      ...before,
      over: true,
    });
    expect(await weekRecap(w, "alice", iso(monday + 7 * DAY))).toMatchObject({
      score: 0n,
      purchases: 0,
      rank: null,
    });
  });

  it("answers 404 for a private trader and for anything but a past Monday", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    const monday = weekStart(w.clock.now());
    const missing = { status: 404 };
    await expect(weekRecap(w, "alice", iso(monday))).rejects.toMatchObject(
      missing,
    );
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    for (const week of [
      iso(monday + DAY),
      iso(monday + 7 * DAY),
      "2026-02-31",
      "now",
      "",
    ]) {
      await expect(weekRecap(w, "alice", week)).rejects.toMatchObject(missing);
    }
  });
});
