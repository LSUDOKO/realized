import { beforeEach, describe, expect, it } from "vitest";
import { MINUTE } from "@/adapters/clock";
import { FAKE_TOKENS, fakeSign } from "@/adapters/vibed/fake-terminal";
import { base58Encode } from "@/domain/base58";
import { parseTokenDecimal, parseUsd } from "@/domain/money";
import { USDC } from "@/domain/tokens";
import { VibedError } from "@/ports/vibed-cards";
import type { Session } from "@/server/auth";
import {
  abandonSweep,
  closeStaleSweeps,
  listSweeps,
  rebuildSweepSell,
  refreshSweep,
  sellSweep,
  startSweep,
} from "@/server/cashout";
import { createRule } from "@/server/rules";
import { buildTrade, settleSubmission, submitTrade } from "@/server/trading";
import { addUser, one, WALLET, type World, world } from "./helpers";

const WIF = FAKE_TOKENS[0];
const BYTES = Array.from({ length: 64 }, (_, i) => i + 1);
const SIGNED = btoa(String.fromCharCode(1, ...BYTES, 128, 1, 0));
const SIGNATURE = base58Encode(Uint8Array.from(BYTES));

/** A sale that was sent is money in motion, whatever the answer was. */
describe("a trade whose answer is late or lost", () => {
  let w: World;
  let session: Session;
  const amount = parseTokenDecimal("10", 6);
  const fill = [
    { owner: WALLET, mint: WIF.mint, delta: -amount },
    { owner: WALLET, mint: USDC.mint, delta: parseUsd(20) },
  ];

  beforeEach(async () => {
    w = await world();
    session = { userId: await addUser(w.db), wallet: WALLET, expiresAt: 0 };
    w.chain.setBalance(WALLET, USDC.mint, parseUsd(1000));
    const built = await buildTrade(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      side: "buy",
      usd: parseUsd(100).toString(),
    });
    await submitTrade(w, session, {
      mint: WIF.mint,
      fingerprint: built.fingerprint,
      signedTransaction: fakeSign(built.transaction),
    });
  });

  const start = () =>
    startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: amount.toString(),
    });
  const answer = (error: Error) => {
    w.terminal = {
      ...w.terminal,
      submit: async () => {
        throw error;
      },
    };
  };
  const sell = (id: string, signedTransaction = SIGNED) =>
    sellSweep(w, session, {
      sweepId: id,
      fingerprint: "fp",
      signedTransaction,
    });

  /** The terminal takes the sale and the chain has not seen it yet. */
  async function pendingSale() {
    const started = await start();
    w.market.delayNextTrade();
    const { settlement, sweep } = await sellSweep(w, session, {
      sweepId: started.sweep.id,
      fingerprint: started.fingerprint,
      signedTransaction: fakeSign(started.transaction),
    });
    expect(settlement.status).toBe("pending");
    return { sweep, signature: settlement.signature };
  }

  it("can't be signed again or cancelled while the network decides", async () => {
    const { sweep } = await pendingSale();
    expect(sweep).toMatchObject({ state: "quoted", selling: true });
    expect((await listSweeps(w, session))[0].selling).toBe(true);
    const sent = { status: 409, code: "sale_sent" };
    await expect(rebuildSweepSell(w, session, sweep.id)).rejects.toMatchObject(
      sent,
    );
    await expect(sell(sweep.id)).rejects.toMatchObject(sent);
    await expect(abandonSweep(w, session, sweep.id)).rejects.toMatchObject(
      sent,
    );
    w.clock.advance(31 * MINUTE);
    expect(await closeStaleSweeps(w)).toBe(0);
  });

  it("is settled by looking at the cash-out, without waiting for the tick", async () => {
    const { sweep, signature } = await pendingSale();
    w.chain.confirm(fill, signature);
    expect(await refreshSweep(w, session, sweep.id)).toMatchObject({
      state: "sold",
      selling: false,
      soldProceeds: parseUsd(20),
    });
  });

  it("finishes its exit rule even when the network confirms later", async () => {
    const rule = await createRule(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      triggerKind: "multiple",
      triggerValue: "20000",
      shareBps: 5000,
    });
    const started = await startSweep(w, session, {
      wallet: WALLET,
      mint: WIF.mint,
      amount: amount.toString(),
      ruleId: rule.id,
    });
    w.market.delayNextTrade();
    const { settlement } = await sellSweep(w, session, {
      sweepId: started.sweep.id,
      fingerprint: started.fingerprint,
      signedTransaction: fakeSign(started.transaction),
    });
    w.chain.confirm(fill, settlement.signature);
    await settleSubmission(w, settlement.signature);
    expect(
      await one(w.db, "SELECT state FROM rules WHERE id = $1", [rule.id]),
    ).toEqual({ state: "done" });
  });

  it.each([
    ["the connection drops", new TypeError("fetch failed")],
    ["the terminal breaks", new VibedError(502, "HTTP_502", "Bad gateway")],
  ])("is still followed when %s", async (_, error) => {
    const started = await start();
    answer(error);
    const { settlement, sweep } = await sell(started.sweep.id);
    expect(settlement).toEqual({ status: "pending", signature: SIGNATURE });
    expect(sweep.selling).toBe(true);

    w.chain.confirm(fill, SIGNATURE);
    expect((await refreshSweep(w, session, sweep.id)).state).toBe("sold");
  });

  it("is on record before it is sent, so a closed browser loses nothing", async () => {
    const started = await start();
    let reached = () => {};
    let reply = (_: { signature: string; recorded: boolean }) => {};
    const submitting = new Promise<void>((resolve) => {
      reached = resolve;
    });
    w.terminal = {
      ...w.terminal,
      submit: () => {
        reached();
        return new Promise((resolve) => {
          reply = resolve;
        });
      },
    };
    const selling = sell(started.sweep.id);
    await submitting;
    const { id } = started.sweep;
    const sent = { status: 409, code: "sale_sent" };
    expect((await refreshSweep(w, session, id)).selling).toBe(true);
    await expect(rebuildSweepSell(w, session, id)).rejects.toMatchObject(sent);
    await expect(abandonSweep(w, session, id)).rejects.toMatchObject(sent);
    reply({ signature: SIGNATURE, recorded: true });
    expect((await selling).settlement.status).toBe("pending");
  });

  it("follows the signature the terminal names, if it is another one", async () => {
    const started = await start();
    w.terminal = {
      ...w.terminal,
      submit: async () => ({ signature: "other", recorded: true }),
    };
    const { settlement } = await sell(started.sweep.id);
    expect(settlement).toEqual({ status: "pending", signature: "other" });
    expect(
      await w.db.query(
        "SELECT signature FROM submissions WHERE state = 'pending'",
      ),
    ).toEqual([{ signature: "other" }]);
  });

  it("keeps an earlier record when the same sale is sent twice and refused", async () => {
    const started = await start();
    answer(new TypeError("fetch failed"));
    await sell(started.sweep.id);
    answer(new VibedError(409, "DUPLICATE", "Already submitted"));
    await expect(
      submitTrade(w, session, {
        mint: WIF.mint,
        fingerprint: "fp",
        signedTransaction: SIGNED,
      }),
    ).rejects.toMatchObject({ code: "terminal_refused" });
    expect((await refreshSweep(w, session, started.sweep.id)).selling).toBe(
      true,
    );
  });

  it("is let go when it never reached the network", async () => {
    const started = await start();
    answer(new TypeError("fetch failed"));
    const { sweep } = await sell(started.sweep.id);
    w.clock.advance(31 * MINUTE);
    expect(await settleSubmission(w, SIGNATURE)).toMatchObject({
      status: "failed",
      error: "not_confirmed",
    });
    expect(await refreshSweep(w, session, sweep.id)).toMatchObject({
      state: "abandoned",
      selling: false,
    });
  });

  it("records nothing when the terminal refused it", async () => {
    const started = await start();
    answer(new VibedError(400, "BAD_FINGERPRINT", "Unknown fingerprint"));
    await expect(sell(started.sweep.id)).rejects.toMatchObject({
      code: "terminal_refused",
    });
    expect(
      await one(
        w.db,
        "SELECT count(*)::int AS n FROM submissions WHERE state = 'pending'",
      ),
    ).toEqual({ n: 0 });
    expect((await refreshSweep(w, session, started.sweep.id)).selling).toBe(
      false,
    );
  });
});
