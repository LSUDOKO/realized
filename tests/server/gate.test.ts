import { beforeEach, describe, expect, it } from "vitest";
import { FAKE_TOKENS } from "@/adapters/vibed/fake-terminal";
import type { Session } from "@/server/auth";
import { FREE_RULES, gateFor, ruleLimit } from "@/server/gate";
import { leaderboard } from "@/server/leaderboard";
import { getProfile, myProfile, updateProfile } from "@/server/profiles";
import { createRule } from "@/server/rules";
import { addUser, spender, WALLET, type World, world } from "./helpers";

const TOKEN = "RealizedToken1111111111111111111111111111111";
const WIF = FAKE_TOKENS[0];

describe("the token gate", () => {
  let w: World;
  let session: Session;

  async function setup(config: {
    tokenMint: string | null;
    tokenMinHold: bigint;
  }) {
    w = await world(config);
    session = { userId: await addUser(w.db), wallet: WALLET, expiresAt: 0 };
    w.chain.setBalance(WALLET, WIF.mint, 100_000_000n);
  }
  const rule = (bps: number) =>
    createRule(
      w,
      session,
      {
        wallet: WALLET,
        mint: WIF.mint,
        triggerKind: "multiple",
        triggerValue: String(bps),
        shareBps: 1000,
      },
      ruleLimit(w, session),
    );

  it("keeps the free tier when a mint lacks a positive threshold", async () => {
    await setup({ tokenMint: TOKEN, tokenMinHold: 0n });
    w.chain.setBalance(WALLET, TOKEN, 1n);
    expect(await gateFor(w, WALLET)).toMatchObject({
      holder: false,
      unlocked: false,
      ruleLimit: FREE_RULES,
    });
  });

  describe("unset", () => {
    beforeEach(() => setup({ tokenMint: null, tokenMinHold: 0n }));

    it("gives everyone everything and marks nobody", async () => {
      expect(await gateFor(w, WALLET)).toEqual({
        enabled: false,
        holder: false,
        unlocked: true,
        ruleLimit: null,
      });
      for (const bps of [20_000, 30_000, 40_000, 50_000]) await rule(bps);
      expect((await myProfile(w, session)).gate).toMatchObject({
        enabled: false,
        holder: false,
      });
    });
  });

  describe("set", () => {
    beforeEach(() => setup({ tokenMint: TOKEN, tokenMinHold: 1_000_000n }));

    it("below: two rules, then a refusal that says why", async () => {
      w.chain.setBalance(WALLET, TOKEN, 999_999n);
      expect(await gateFor(w, WALLET)).toEqual({
        enabled: true,
        holder: false,
        unlocked: false,
        ruleLimit: FREE_RULES,
      });
      await rule(20_000);
      await rule(30_000);
      await expect(rule(40_000)).rejects.toMatchObject({
        status: 403,
        code: "rule_limit",
      });
    });

    it("counts only rules still watching or waiting", async () => {
      const first = await rule(20_000);
      await rule(30_000);
      await w.db.query("UPDATE rules SET state = 'cancelled' WHERE id = $1", [
        first.id,
      ]);
      await rule(40_000);
      await expect(rule(50_000)).rejects.toMatchObject({ code: "rule_limit" });
    });

    it("above: more than two rules and a holder mark", async () => {
      w.chain.setBalance(WALLET, TOKEN, 1_000_000n);
      expect(await gateFor(w, WALLET)).toEqual({
        enabled: true,
        holder: true,
        unlocked: true,
        ruleLimit: null,
      });
      for (const bps of [20_000, 30_000, 40_000]) await rule(bps);
      expect((await myProfile(w, session)).gate.holder).toBe(true);
    });

    it("shows the holder mark on the profile and the board", async () => {
      const holder = await spender(w, {
        wallet: "Holder1111111111111111111111111111111111111",
        spend: 30,
      });
      const other = await spender(w, {
        wallet: "Other11111111111111111111111111111111111111",
        spend: 10,
      });
      w.chain.setBalance(holder.session.wallet, TOKEN, 5_000_000n);
      await updateProfile(w, holder.session, {
        handle: "holder",
        isPublic: true,
      });
      await updateProfile(w, other.session, {
        handle: "other",
        isPublic: true,
      });
      expect((await getProfile(w, "holder")).holder).toBe(true);
      expect((await getProfile(w, "other")).holder).toBe(false);
      expect(
        (await leaderboard(w, "all")).rows.map((row) => [
          row.handle,
          row.holder,
        ]),
      ).toEqual([
        ["holder", true],
        ["other", false],
      ]);
    });

    it("treats a chain that can't be read as not holding", async () => {
      const broken = {
        ...w,
        chain: {
          ...w.chain,
          tokenBalance: async () => Promise.reject(new Error("rpc down")),
        },
      };
      expect(await gateFor(broken as unknown as World, WALLET)).toMatchObject({
        enabled: true,
        holder: false,
      });
    });
  });
});

describe("copy exits under the gate", () => {
  it("copies up to the free limit and says it stopped", async () => {
    const w = await world({ tokenMint: TOKEN, tokenMinHold: 1_000_000n });
    const { copyExits } = await import("@/server/profiles");
    const leader = await spender(w, {
      wallet: "Leader1111111111111111111111111111111111111",
    });
    w.chain.setBalance(leader.session.wallet, TOKEN, 1_000_000n);
    w.chain.setBalance(leader.session.wallet, WIF.mint, 100_000_000n);
    await updateProfile(w, leader.session, {
      handle: "leader",
      isPublic: true,
    });
    for (const bps of [20_000, 30_000, 40_000]) {
      await createRule(
        w,
        leader.session,
        {
          wallet: leader.session.wallet,
          mint: WIF.mint,
          triggerKind: "multiple",
          triggerValue: String(bps),
          shareBps: 1000,
        },
        ruleLimit(w, leader.session),
      );
    }
    const follower = await spender(w, {
      wallet: "Follow1111111111111111111111111111111111111",
    });
    w.chain.setBalance(follower.session.wallet, WIF.mint, 5_000_000n);
    const result = await copyExits(
      w,
      follower.session,
      "leader",
      ruleLimit(w, follower.session),
    );
    expect(result.copied).toHaveLength(2);
    expect(result.limitReached).toBe(true);
    await expect(
      copyExits(w, follower.session, "leader", ruleLimit(w, follower.session)),
    ).rejects.toMatchObject({ code: "rule_limit" });
  });
});
