import { beforeEach, describe, expect, it } from "vitest";
import { FAKE_TOKENS, fakeSign } from "@/adapters/vibed/fake-terminal";
import { parseUsd } from "@/domain/money";
import { USDC } from "@/domain/tokens";
import type { Session } from "@/server/auth";
import { createRule, setTelegramChat } from "@/server/rules";
import { runTick } from "@/server/tick";
import { buildTrade, settleSubmission, submitTrade } from "@/server/trading";
import {
  addUser,
  one,
  payingSweep,
  WALLET,
  type World,
  world,
} from "./helpers";

const WIF = FAKE_TOKENS[0];

/**
 * The cron starts a tick every minute, whether or not the last one ended, and
 * webhooks arrive in the middle. PGlite runs one transaction at a time, so
 * these races are only real when this file runs against a Postgres server.
 */
describe("work that overlaps", () => {
  let w: World;
  let session: Session;

  beforeEach(async () => {
    w = await world();
    session = { userId: await addUser(w.db), wallet: WALLET, expiresAt: 0 };
    w.chain.setBalance(WALLET, USDC.mint, parseUsd(1000));
  });

  async function buy(usd: number): Promise<string> {
    const built = await buildTrade(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(usd).toString(),
    });
    const { signature } = await submitTrade(w, session, {
      mint: WIF.mint,
      fingerprint: built.fingerprint,
      signedTransaction: fakeSign(built.transaction),
    });
    return signature;
  }

  it("two first buys of one token keep both costs", async () => {
    for (let round = 0; round < 10; round++) {
      const signatures = [await buy(20), await buy(30)];
      const trades = await one<{ cost: string }>(
        w.db,
        "SELECT SUM(usdc_amount) AS cost FROM trades",
      );
      // Put both back to the moment before either was settled.
      await w.db.query("DELETE FROM trades");
      await w.db.query("DELETE FROM positions");
      await w.db.query("UPDATE submissions SET state = 'pending'");
      await Promise.all(signatures.map((s) => settleSubmission(w, s)));
      const position = await one<{ known_cost: string }>(
        w.db,
        "SELECT known_cost FROM positions",
      );
      expect(position.known_cost).toBe(trades.cost);
      await w.db.query("DELETE FROM trades");
      await w.db.query("DELETE FROM positions");
      await w.db.query("DELETE FROM submissions");
    }
  });

  it("five ticks at once settle, load and alert once", async () => {
    await setTelegramChat(w, session, "424242");
    w.notifier.sent.length = 0;
    await buy(100);
    await createRule(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      triggerKind: "multiple",
      triggerValue: "20000",
      shareBps: 5000,
    });
    w.market.setPrice(WIF.mint, "9");
    const { sweepId, payment } = await payingSweep(w, {
      userId: session.userId,
    });
    await w.sandbox.payPayment(payment.id);
    w.clock.advance(31_000);

    const results = await Promise.all([
      ...Array.from({ length: 5 }, () => runTick(w)),
      w.deliver().then(() => null),
    ]);
    // What a tick left half done, the next one finishes.
    await runTick(w);

    for (const result of results) expect(result?.errors ?? []).toEqual([]);
    expect(results.reduce((n, r) => n + (r?.fired ?? 0), 0)).toBe(1);
    expect(w.notifier.sent).toHaveLength(1);
    const loads = await one<{ n: number | string; total: string }>(
      w.db,
      "SELECT COUNT(*) AS n, SUM(amount) AS total FROM loads",
    );
    expect(Number(loads.n)).toBe(1);
    expect(loads.total).toBe(parseUsd(100).toString());
    const sweep = await one<{ state: string }>(
      w.db,
      "SELECT state FROM sweeps WHERE id = $1",
      [sweepId],
    );
    expect(sweep.state).toBe("loaded");
  });
});
