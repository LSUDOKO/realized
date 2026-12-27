import { beforeEach, describe, expect, it } from "vitest";
import { FAKE_TOKENS, fakeSign } from "@/adapters/vibed/fake-terminal";
import { parsePrice, parseTokenDecimal, parseUsd } from "@/domain/money";
import { USDC } from "@/domain/tokens";
import type { Session } from "@/server/auth";
import { myCard } from "@/server/cards";
import { payForSweep, sellSweep, startSweep } from "@/server/cashout";
import {
  cancelRule,
  checkRules,
  createRule,
  listRules,
  rearmRule,
  setTelegramChat,
} from "@/server/rules";
import { handleTick, runTick } from "@/server/tick";
import { buildTrade, submitTrade } from "@/server/trading";
import { addUser, one, WALLET, type World, world } from "./helpers";

const WIF = FAKE_TOKENS[0];

describe("exit rules", () => {
  let w: World;
  let session: Session;

  beforeEach(async () => {
    w = await world();
    session = { userId: await addUser(w.db), wallet: WALLET, expiresAt: 0 };
    w.chain.setBalance(WALLET, USDC.mint, parseUsd(1000));
    // 99.3 WIF at an average cost of about 1.9335.
    const built = await buildTrade(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(192).toString(),
    });
    await submitTrade(w, session, {
      mint: WIF.mint,
      fingerprint: built.fingerprint,
      signedTransaction: fakeSign(built.transaction),
    });
  });

  const twoX = () =>
    createRule(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      triggerKind: "multiple",
      triggerValue: "20000",
      shareBps: 5000,
    });

  it("creates, lists and cancels a rule", async () => {
    const rule = await twoX();
    expect(rule).toMatchObject({
      mint: WIF.mint,
      symbol: "WIF",
      triggerKind: "multiple",
      triggerValue: 20_000n,
      shareBps: 5000,
      state: "active",
    });
    expect(await listRules(w, session)).toHaveLength(1);
    expect((await cancelRule(w, session, rule.id)).state).toBe("cancelled");
    expect((await listRules(w, session))[0].state).toBe("cancelled");
    await expect(cancelRule(w, session, "rul_unknown")).rejects.toMatchObject({
      status: 404,
    });
  });

  it("fires once when the price crosses the trigger twice, and sends one alert", async () => {
    await setTelegramChat(w, session, "424242");
    w.notifier.sent.length = 0;
    const rule = await twoX();

    w.market.setPrice(WIF.mint, "3.80");
    expect(await checkRules(w)).toBe(0);
    w.market.setPrice(WIF.mint, "3.90");
    expect(await checkRules(w)).toBe(1);
    w.market.setPrice(WIF.mint, "3.00");
    expect(await checkRules(w)).toBe(0);
    w.market.setPrice(WIF.mint, "4.20");
    expect(await checkRules(w)).toBe(0);

    expect(w.notifier.sent).toHaveLength(1);
    expect(w.notifier.sent[0].chatId).toBe("424242");
    expect(w.notifier.sent[0].text).toContain("WIF");
    expect(w.notifier.sent[0].text).toContain(`/cash-out?rule=${rule.id}`);
    const [listed] = await listRules(w, session);
    expect(listed.state).toBe("fired");
    expect(listed.firedAt).toBe(w.clock.now());
  });

  it("fires without a Telegram chat: the alert is in the app", async () => {
    await twoX();
    w.market.setPrice(WIF.mint, "4");
    expect(await checkRules(w)).toBe(1);
    expect(w.notifier.sent).toEqual([]);
    expect((await listRules(w, session))[0].state).toBe("fired");
  });

  it("still fires when Telegram is down", async () => {
    await setTelegramChat(w, session, "424242");
    await twoX();
    w.notifier.failNext = true;
    w.market.setPrice(WIF.mint, "4");
    expect(await checkRules(w)).toBe(1);
    expect((await listRules(w, session))[0].state).toBe("fired");
  });

  it("fires a price rule at its price", async () => {
    await createRule(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      triggerKind: "price",
      triggerValue: parsePrice("2.50").toString(),
      shareBps: 10_000,
    });
    w.market.setPrice(WIF.mint, "2.49");
    expect(await checkRules(w)).toBe(0);
    w.market.setPrice(WIF.mint, "2.50");
    expect(await checkRules(w)).toBe(1);
  });

  it("can be armed again after it fired", async () => {
    const rule = await twoX();
    w.market.setPrice(WIF.mint, "4");
    await checkRules(w);
    expect((await rearmRule(w, session, rule.id)).state).toBe("active");
    expect(await checkRules(w)).toBe(1);
  });

  it("is done once its cash-out has sold, and pre-fills the share to sell", async () => {
    const rule = await twoX();
    w.market.setPrice(WIF.mint, "4");
    await checkRules(w);
    const [fired] = await listRules(w, session);
    // Half of 99.3 tokens.
    expect(fired.sellAmount).toBe(parseTokenDecimal("49.65", 6));

    const started = await startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: fired.sellAmount.toString(),
      ruleId: rule.id,
    });
    await sellSweep(w, session, {
      sweepId: started.sweep.id,
      fingerprint: started.fingerprint,
      signedTransaction: fakeSign(started.transaction),
    });
    expect((await listRules(w, session))[0].state).toBe("done");
  });

  it("refuses a rule for another wallet, an unknown token, a token not held, and bad numbers", async () => {
    const base = {
      wallet: WALLET,
      mint: WIF.mint,
      triggerKind: "multiple",
      triggerValue: "20000",
      shareBps: 5000,
    };
    await expect(
      createRule(w, { ...session, wallet: "Other" }, base),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createRule(w, session, { ...base, mint: "Unknown111" }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      createRule(w, session, { ...base, mint: FAKE_TOKENS[1].mint }),
    ).rejects.toMatchObject({
      code: "not_held",
    });
    for (const bad of [
      { triggerKind: "moon" },
      { triggerValue: "0" },
      { triggerValue: "10000" },
      { triggerValue: "abc" },
      { shareBps: 0 },
      { shareBps: 10_001 },
      { shareBps: 12.5 },
    ]) {
      await expect(
        createRule(w, session, { ...base, ...bad }),
        JSON.stringify(bad),
      ).rejects.toMatchObject({
        status: 400,
      });
    }
  });

  it("keeps a rule for a wallet that sold everything from firing", async () => {
    await twoX();
    w.chain.setBalance(WALLET, WIF.mint, 0n);
    w.market.setPrice(WIF.mint, "10");
    expect(await checkRules(w)).toBe(0);
  });

  it("saves a Telegram chat only after a test message goes through", async () => {
    w.notifier.failNext = true;
    await expect(setTelegramChat(w, session, "424242")).rejects.toMatchObject({
      code: "telegram_failed",
    });
    expect(await one(w.db, "SELECT telegram_chat_id FROM users")).toEqual({
      telegram_chat_id: null,
    });
    await expect(
      setTelegramChat(w, session, "not a chat"),
    ).rejects.toMatchObject({ status: 400 });
    await setTelegramChat(w, session, "424242");
    expect(w.notifier.sent.at(-1)?.chatId).toBe("424242");
    await setTelegramChat(w, session, null);
    expect(await one(w.db, "SELECT telegram_chat_id FROM users")).toEqual({
      telegram_chat_id: null,
    });
  });
});

describe("the tick", () => {
  let w: World;
  let session: Session;
  const request = (authorization?: string) =>
    new Request("http://localhost:3000/api/cron/tick", {
      method: "POST",
      headers: authorization ? { authorization } : {},
    });

  beforeEach(async () => {
    w = await world();
    session = { userId: await addUser(w.db), wallet: WALLET, expiresAt: 0 };
    w.chain.setBalance(WALLET, USDC.mint, parseUsd(1000));
  });

  it("refuses a call without the secret, with a wrong one, and when none is set", async () => {
    for (const header of [
      undefined,
      "Bearer wrong",
      "fake-cron-secret",
      "Bearer ",
    ]) {
      await expect(handleTick(w, request(header))).rejects.toMatchObject({
        status: 401,
      });
    }
    const unset = { ...w, config: { ...w.config, cronSecret: "" } };
    await expect(handleTick(unset, request("Bearer "))).rejects.toMatchObject({
      status: 401,
    });
    const ok = await handleTick(w, request("Bearer fake-cron-secret"));
    expect(ok.errors).toEqual([]);
  });

  it("fires rules, settles trades, polls payments and switches cards on", async () => {
    // A buy the chain confirms later.
    w.market.delayNextTrade();
    const built = await buildTrade(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(192).toString(),
    });
    const pending = await submitTrade(w, session, {
      mint: WIF.mint,
      fingerprint: built.fingerprint,
      signedTransaction: fakeSign(built.transaction),
    });
    w.chain.confirm(
      [
        { owner: WALLET, mint: USDC.mint, delta: -parseUsd(192) },
        { owner: WALLET, mint: WIF.mint, delta: 99_300_000n },
      ],
      pending.signature,
    );
    expect((await runTick(w)).settled).toBe(1);
    expect(await w.db.query("SELECT id FROM trades")).toHaveLength(1);

    await createRule(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      triggerKind: "multiple",
      triggerValue: "20000",
      shareBps: 10_000,
    });
    w.market.setPrice(WIF.mint, "4");
    expect((await runTick(w)).fired).toBe(1);

    // A cash-out whose webhooks never arrive.
    const started = await startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: "99300000",
    });
    await sellSweep(w, session, {
      sweepId: started.sweep.id,
      fingerprint: started.fingerprint,
      signedTransaction: fakeSign(started.transaction),
    });
    await payForSweep(w, session, {
      sweepId: started.sweep.id,
      loadAmount: parseUsd(100).toString(),
      phone: "+14155550100",
    });
    const payment = await one<{ payment_id: string }>(
      w.db,
      "SELECT payment_id FROM sweeps",
    );
    w.vibed.onWebhook(async () => {});
    await w.sandbox.payPayment(payment.payment_id);
    await w.vibed.deliverWebhooks();

    const first = await runTick(w);
    expect(first.payments).toBe(1);
    expect(await one(w.db, "SELECT state FROM sweeps")).toEqual({
      state: "loaded",
    });
    expect(await one(w.db, "SELECT state FROM cards")).toEqual({
      state: "activating",
    });

    w.clock.advance(31_000);
    const second = await runTick(w);
    expect(second.cards).toBe(1);
    expect(second.errors).toEqual([]);
    expect(await one(w.db, "SELECT state FROM cards")).toEqual({
      state: "active",
    });
    expect((await myCard(w, session))?.state).toBe("active");
  });

  it("carries on when one step fails, and reports it without details", async () => {
    await w.db.query(
      "INSERT INTO sweeps (id, user_id, wallet, mint, symbol, decimals, state, sell_amount, payment_id, created_at, updated_at) VALUES ('swp_x', $1, $2, 'M', 'S', 6, 'paying', 1, 'pay_missing', 0, 0)",
      [session.userId, WALLET],
    );
    const result = await runTick(w);
    expect(result.errors).toEqual(["payments"]);
    expect(result.fired).toBe(0);
  });
});
