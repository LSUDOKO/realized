import { beforeEach, describe, expect, it } from "vitest";
import { DAY } from "@/adapters/clock";
import { FAKE_TOKENS } from "@/adapters/vibed/fake-terminal";
import { parseUsd } from "@/domain/money";
import { leaderboard, weekStart } from "@/server/leaderboard";
import {
  copyExits,
  getProfile,
  getSharedReceipt,
  listReceipts,
  myProfile,
  shareReceipt,
  updateProfile,
} from "@/server/profiles";
import { createRule, listRules } from "@/server/rules";
import { one, spender, type World, world } from "./helpers";

const A = "Alice11111111111111111111111111111111111111";
const B = "Bob1111111111111111111111111111111111111111";
const C = "Carol11111111111111111111111111111111111111";
const THIN = FAKE_TOKENS[4];
/** JSON as the API sends it: bigints as strings. */
const text = (value: unknown) =>
  JSON.stringify(value, (_key, v) =>
    typeof v === "bigint" ? v.toString() : v,
  );

describe("weekStart", () => {
  it("is Monday 00:00 UTC of the week a time falls in", () => {
    const monday = Date.UTC(2026, 11, 28);
    expect(weekStart(Date.UTC(2026, 11, 28, 0, 0, 0))).toBe(monday);
    expect(weekStart(Date.UTC(2026, 11, 30, 15, 0, 0))).toBe(monday);
    expect(weekStart(Date.UTC(2027, 0, 3, 23, 59, 59))).toBe(monday);
    expect(weekStart(Date.UTC(2027, 0, 4, 0, 0, 0))).toBe(Date.UTC(2027, 0, 4));
  });
});

describe("the leaderboard", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  it("orders traders by spent profit, highest first", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    const bob = await spender(w, { wallet: B, spend: 60 });
    const carol = await spender(w, { wallet: C, spend: 40 });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    await updateProfile(w, bob.session, { handle: "bob", isPublic: true });
    await updateProfile(w, carol.session, { handle: "carol", isPublic: true });

    const board = await leaderboard(w, "all");
    expect(board.rows.map((row) => row.handle)).toEqual([
      "bob",
      "carol",
      "alice",
    ]);
    expect(board.rows.map((row) => row.rank)).toEqual([1, 2, 3]);
    expect(board.rows[0].score).toBeGreaterThan(board.rows[1].score);
    expect(board.rows[1].score).toBeGreaterThan(board.rows[2].score);
    // Bought at 1, sold at 3: about two thirds of every spent dollar was profit.
    expect(board.rows[0].score).toBeGreaterThan(parseUsd(39));
    expect(board.rows[0].score).toBeLessThan(parseUsd(41));
    expect(board.rows[0].purchases).toBe(1);
  });

  it("counts the week from Monday, and all time for everything", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    w.clock.advance(8 * DAY);
    const bob = await spender(w, { wallet: B, spend: 10 });
    await updateProfile(w, bob.session, { handle: "bob", isPublic: true });

    expect(
      (await leaderboard(w, "week")).rows.map((row) => row.handle),
    ).toEqual(["bob"]);
    expect((await leaderboard(w, "all")).rows.map((row) => row.handle)).toEqual(
      ["alice", "bob"],
    );
  });

  it("scores an ineligible token zero, though it still loads the card", async () => {
    const thin = await spender(w, {
      wallet: A,
      mint: THIN.mint,
      buyPrice: "0.004",
      sellPrice: "0.012",
      spend: 50,
    });
    await updateProfile(w, thin.session, { handle: "thin", isPublic: true });
    expect(
      await one(
        w.db,
        "SELECT eligible, realized_profit > 0 AS made FROM trades WHERE side = 'sell'",
      ),
    ).toEqual({
      eligible: false,
      made: true,
    });
    expect(await one(w.db, "SELECT amount, profit FROM loads")).toEqual({
      amount: parseUsd(100).toString(),
      profit: "0",
    });
    expect(
      await one(w.db, "SELECT spent_profit FROM card_transactions"),
    ).toEqual({ spent_profit: "0" });
    expect((await leaderboard(w, "all")).rows).toEqual([]);
    expect((await myProfile(w, thin.session)).spentProfit).toBe(0n);
  });

  it("lowers a score when a purchase is refunded", async () => {
    const alice = await spender(w, { wallet: A, spend: 60 });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    const before = (await leaderboard(w, "all")).rows[0].score;
    w.vibed.refund(alice.vibedCardId, {
      amount: parseUsd(60),
      merchant: "CORNER MARKET",
    });
    await w.deliver();
    expect(before).toBeGreaterThan(0n);
    expect((await leaderboard(w, "all")).rows).toEqual([]);
  });

  it("ranks a private trader without a name, a handle or a wallet", async () => {
    await spender(w, { wallet: A, spend: 60 });
    const bob = await spender(w, { wallet: B, spend: 20 });
    await updateProfile(w, bob.session, { handle: "bob", isPublic: true });
    const board = await leaderboard(w, "all");
    expect(board.rows.map((row) => [row.rank, row.handle, row.name])).toEqual([
      [1, null, "Private trader"],
      [2, "bob", "bob"],
    ]);
    expect(text(board)).not.toContain(A.slice(0, 8));
    expect(text(board)).not.toContain(B);
  });
});

describe("profiles", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  it("keeps a private profile hidden", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: false });
    await expect(getProfile(w, "alice")).rejects.toMatchObject({ status: 404 });
    await expect(getProfile(w, "nobody")).rejects.toMatchObject({
      status: 404,
    });
    await expect(getProfile(w, A)).rejects.toMatchObject({ status: 404 });

    await updateProfile(w, alice.session, { isPublic: true });
    expect((await getProfile(w, "alice")).handle).toBe("alice");
    expect((await getProfile(w, "ALICE")).handle).toBe("alice");
  });

  it("shows scores, shared receipts and rule shapes, and nothing else", async () => {
    const alice = await spender(w, {
      wallet: A,
      buy: 200,
      load: 100,
      spend: 20,
      merchant: "BLUE BOTTLE COFFEE",
    });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    // Carol still holds WIF and sets a rule on it.
    const carol = await spender(w, { wallet: C, spend: 5 });
    w.chain.setBalance(C, FAKE_TOKENS[0].mint, 5_000_000n);
    await updateProfile(w, carol.session, { handle: "carol", isPublic: true });
    await createRule(w, carol.session, {
      wallet: C,
      mint: FAKE_TOKENS[0].mint,
      triggerKind: "multiple",
      triggerValue: "30000",
      shareBps: 2500,
    });

    const [receipt] = await listReceipts(w, alice.session);
    expect(receipt).toMatchObject({
      category: "Coffee",
      shared: false,
      merchant: "BLUE BOTTLE COFFEE",
    });
    expect((await getProfile(w, "alice")).receipts).toEqual([]);
    await shareReceipt(w, alice.session, receipt.id, { shared: true });

    const profile = await getProfile(w, "alice");
    expect(profile.scoreAll).toBeGreaterThan(0n);
    expect(profile.scoreWeek).toBe(profile.scoreAll);
    expect(profile.rank).toBe(1);
    expect(profile.receipts).toHaveLength(1);
    expect(profile.receipts[0]).toMatchObject({
      category: "Coffee",
      amount: parseUsd(20),
      merchant: null,
      paidBy: { symbol: "WIF" },
    });
    expect(text(profile)).not.toContain(A);
    expect(text(profile)).not.toContain("BLUE BOTTLE");

    const carolProfile = await getProfile(w, "carol");
    expect(carolProfile.rules).toEqual([
      {
        symbol: "WIF",
        mint: FAKE_TOKENS[0].mint,
        triggerKind: "multiple",
        triggerValue: 30_000n,
        shareBps: 2500,
        trigger: "at 3x your average cost",
      },
    ]);
  });

  it("validates and keeps handles unique", async () => {
    const alice = await spender(w, { wallet: A });
    const bob = await spender(w, { wallet: B });
    await updateProfile(w, alice.session, { handle: "Alice_1" });
    expect((await myProfile(w, alice.session)).handle).toBe("alice_1");
    await expect(
      updateProfile(w, bob.session, { handle: "ALICE_1" }),
    ).rejects.toMatchObject({
      status: 409,
      code: "handle_taken",
    });
    for (const bad of [
      "ab",
      "has space",
      "way_too_long_for_a_handle_x",
      "émile",
      "admin",
      "api",
      5,
    ]) {
      await expect(
        updateProfile(w, bob.session, { handle: bad }),
        String(bad),
      ).rejects.toMatchObject({
        status: 400,
      });
    }
    await expect(
      updateProfile(w, bob.session, { isPublic: true }),
    ).rejects.toMatchObject({
      code: "handle_needed",
    });
  });

  it("sums a trader's own numbers", async () => {
    const alice = await spender(w, {
      wallet: A,
      buy: 100,
      load: 100,
      spend: 30,
    });
    const mine = await myProfile(w, alice.session);
    // Bought 100, sold for about 295.8: realized about 195.8.
    expect(mine.realizedProfit).toBeGreaterThan(parseUsd(190));
    expect(mine.spentProfit).toBeGreaterThan(parseUsd(19));
    expect(mine.spentProfit).toBeLessThan(parseUsd(21));
    // 70 of the 100 load is unspent, about two thirds of it profit.
    expect(mine.profitOnCard).toBeGreaterThan(parseUsd(45));
    expect(mine.profitOnCard).toBeLessThan(parseUsd(48));
    expect(mine).toMatchObject({
      handle: null,
      isPublic: false,
      telegramChatId: null,
    });
  });
});

describe("receipts", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  it("is public only once shared, and shows the merchant only if the owner says so", async () => {
    const alice = await spender(w, {
      wallet: A,
      spend: 20,
      merchant: "BLUE BOTTLE COFFEE",
    });
    await updateProfile(w, alice.session, { handle: "alice", isPublic: true });
    const [receipt] = await listReceipts(w, alice.session);
    await expect(getSharedReceipt(w, receipt.slug)).rejects.toMatchObject({
      status: 404,
    });

    await shareReceipt(w, alice.session, receipt.id, { shared: true });
    const shared = await getSharedReceipt(w, receipt.slug);
    expect(shared).toMatchObject({
      category: "Coffee",
      amount: parseUsd(20),
      merchant: null,
      paidBy: { symbol: "WIF" },
      trader: "alice",
    });
    expect(shared.spentProfit).toBeGreaterThan(parseUsd(13));
    expect(shared.paidBy?.multiple).toBeCloseTo(2.96, 1);

    await shareReceipt(w, alice.session, receipt.id, {
      shared: true,
      showMerchant: true,
    });
    expect((await getSharedReceipt(w, receipt.slug)).merchant).toBe(
      "BLUE BOTTLE COFFEE",
    );

    await shareReceipt(w, alice.session, receipt.id, { shared: false });
    await expect(getSharedReceipt(w, receipt.slug)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("hides the trader's name on a shared receipt when the profile is private", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    const [receipt] = await listReceipts(w, alice.session);
    await shareReceipt(w, alice.session, receipt.id, { shared: true });
    const shared = await getSharedReceipt(w, receipt.slug);
    expect(shared.trader).toBeNull();
    expect(text(shared)).not.toContain(A.slice(0, 6));
  });

  it("lets only the owner share a receipt", async () => {
    const alice = await spender(w, { wallet: A, spend: 20 });
    const bob = await spender(w, { wallet: B, spend: 20 });
    const [receipt] = await listReceipts(w, alice.session);
    await expect(
      shareReceipt(w, bob.session, receipt.id, { shared: true }),
    ).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe("copy exits", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  it("copies rule shapes onto the follower's own positions, with no amounts", async () => {
    const leader = await spender(w, { wallet: A });
    w.chain.setBalance(A, FAKE_TOKENS[0].mint, 900_000_000n);
    w.chain.setBalance(A, FAKE_TOKENS[2].mint, 900_000_000n);
    await updateProfile(w, leader.session, {
      handle: "leader",
      isPublic: true,
    });
    const shapeOn = (
      mint: string,
      value: string,
      share: number,
      kind = "multiple",
    ) =>
      createRule(w, leader.session, {
        wallet: A,
        mint,
        triggerKind: kind,
        triggerValue: value,
        shareBps: share,
      });
    await shapeOn(FAKE_TOKENS[0].mint, "20000", 5000);
    await shapeOn(FAKE_TOKENS[0].mint, "50000", 10_000);
    await shapeOn(FAKE_TOKENS[2].mint, "30000", 2500);
    await shapeOn(FAKE_TOKENS[0].mint, "9000000000000", 5000, "price");

    // The follower holds a small WIF position and no JUP.
    const follower = await spender(w, { wallet: B });
    w.chain.setBalance(B, FAKE_TOKENS[0].mint, 7_000_000n);

    const result = await copyExits(w, follower.session, "leader");
    expect(result.copied).toHaveLength(2);
    expect(result.skipped).toBe(1);
    const mine = await listRules(w, follower.session);
    expect(
      mine
        .map((rule) => [
          rule.symbol,
          rule.triggerValue,
          rule.shareBps,
          rule.state,
        ])
        .sort(),
    ).toEqual(
      [
        ["WIF", 20_000n, 5000, "active"],
        ["WIF", 50_000n, 10_000, "active"],
      ].sort(),
    );
    // The share applies to the follower's balance, not the leader's.
    expect(mine.find((rule) => rule.shareBps === 5000)?.sellAmount).toBe(
      3_500_000n,
    );
    const stored = await w.db.query<{ wallet: string }>(
      "SELECT wallet FROM rules WHERE user_id = $1",
      [follower.session.userId],
    );
    expect(stored.every((row) => row.wallet === B)).toBe(true);

    // Copying again adds nothing.
    expect((await copyExits(w, follower.session, "leader")).copied).toEqual([]);
    expect(await listRules(w, follower.session)).toHaveLength(2);
  });

  it("refuses a private or unknown trader, and yourself", async () => {
    const leader = await spender(w, { wallet: A });
    await updateProfile(w, leader.session, {
      handle: "leader",
      isPublic: false,
    });
    const follower = await spender(w, { wallet: B });
    await expect(
      copyExits(w, follower.session, "leader"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      copyExits(w, follower.session, "nobody"),
    ).rejects.toMatchObject({ status: 404 });
    await updateProfile(w, leader.session, { isPublic: true });
    await expect(copyExits(w, leader.session, "leader")).rejects.toMatchObject({
      status: 400,
    });
  });
});
