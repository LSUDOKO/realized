import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DAY } from "@/adapters/clock";
import { parseUsd } from "@/domain/money";
import { VibedError } from "@/ports/vibed-cards";
import { limitClient } from "@/server/limits";
import {
  buyOnRun,
  completedRuns,
  payRun,
  readRun,
  startRun,
} from "@/server/sandbox-run";
import { runTick } from "@/server/tick";
import { handleVibedWebhook } from "@/server/webhook";
import { one, type World, world } from "./helpers";

describe("a run on Vibed's sandbox", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
    vi.restoreAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  const rows = async (table: string) =>
    Number(
      (await one<{ n: string }>(w.db, `SELECT COUNT(*) AS n FROM ${table}`)).n,
    );
  async function bought() {
    const { id } = await startRun(w);
    await payRun(w, id);
    await w.deliver();
    await buyOnRun(w, id);
    await w.deliver();
    return id;
  }

  it("orders, loads and spends a virtual card, and credits $15 from the signed events", async () => {
    const started = await startRun(w);
    // An 80 load on an online virtual card: 10.05 + 80 + 3.8% + 0.10.
    expect(started).toMatchObject({
      state: "ordered",
      price: parseUsd("93.19"),
      loaded: null,
      events: [],
    });
    const { id } = started;

    w.clock.advance(5000);
    expect((await payRun(w, id)).state).toBe("paying");
    w.clock.advance(1400);
    await w.deliver();
    const loaded = await readRun(w, id);
    expect(loaded).toMatchObject({ state: "loaded", loaded: parseUsd(80) });
    expect(loaded.events.map((e) => [e.type, e.after])).toEqual([
      ["card.issued", 1400],
      ["payment.completed", 1400],
    ]);

    w.clock.advance(5000);
    expect((await buyOnRun(w, id)).state).toBe("buying");
    w.clock.advance(900);
    await w.deliver();
    const done = await readRun(w, id);
    expect(done).toMatchObject({
      state: "bought",
      spent: parseUsd(30),
      credited: parseUsd(15),
      creditedAfterRefund: 0n,
    });
    expect(done.events.at(-1)).toMatchObject({
      type: "card.transaction",
      amount: -parseUsd(30),
      after: 900,
    });
    expect(await completedRuns(w)).toBe(1);
  });

  it("completes on the notice the real sandbox sends, which has no row id", async () => {
    const { id } = await startRun(w);
    await payRun(w, id);
    await w.deliver();
    const { vibed_card_id } = await one<{ vibed_card_id: string }>(
      w.db,
      "SELECT vibed_card_id FROM sandbox_runs",
    );
    const notice = (event: string, credit: boolean, amount: number) => {
      const rawBody = JSON.stringify({
        id: event,
        type: "card.transaction",
        livemode: false,
        data: {
          card_id: vibed_card_id,
          amount_usd: amount,
          merchant: credit ? "Top up" : "SAMPLE CAFE",
          status: "success",
          is_credit: credit,
        },
      });
      const signature = createHmac("sha256", "whsec_fake")
        .update(rawBody)
        .digest("hex");
      return handleVibedWebhook(
        w,
        rawBody,
        new Headers({ "x-vibed-signature": signature }),
      );
    };
    expect((await notice("evt_load", true, 80)).status).toBe(200);
    expect((await readRun(w, id)).state).toBe("loaded");
    expect((await notice("evt_buy", false, 30)).body).toEqual({ ok: true });
    expect((await notice("evt_buy", false, 30)).body.duplicate).toBe(true);
    expect(await readRun(w, id)).toMatchObject({
      state: "bought",
      credited: parseUsd(15),
    });
  });

  it("stays out of every table a trader's money is in, and out of the tick", async () => {
    await bought();
    await runTick(w);
    for (const table of [
      "users",
      "cards",
      "sweeps",
      "loads",
      "card_transactions",
      "attributions",
      "receipts",
      "webhook_events",
    ]) {
      expect(await rows(table), table).toBe(0);
    }
  });

  it("does each step once, however often it is pressed", async () => {
    const pay = vi.spyOn(w.sandbox, "payPayment");
    const buy = vi.spyOn(w.sandbox, "simulateTransaction");
    const { id } = await startRun(w);
    // Out of turn: nothing to buy with yet.
    expect((await buyOnRun(w, id)).state).toBe("ordered");
    await Promise.all([payRun(w, id), payRun(w, id), payRun(w, id)]);
    await w.deliver();
    await Promise.all([buyOnRun(w, id), buyOnRun(w, id)]);
    await w.deliver();
    expect((await buyOnRun(w, id)).state).toBe("bought");
    expect(pay).toHaveBeenCalledOnce();
    expect(buy).toHaveBeenCalledOnce();
  });

  it("asks Vibed about a payment whose event is late", async () => {
    const { id } = await startRun(w);
    await payRun(w, id);
    expect((await readRun(w, id)).state).toBe("paying");
    w.clock.advance(8000);
    expect(await readRun(w, id)).toMatchObject({
      state: "loaded",
      loaded: parseUsd(80),
      events: [],
    });
  });

  it("ends when nobody pays and the payment expires", async () => {
    const { id } = await startRun(w);
    w.clock.advance(DAY);
    await w.deliver();
    expect((await readRun(w, id)).state).toBe("failed");
  });

  it("lets a refused step be pressed again, and waits after a lost answer", async () => {
    const { id } = await startRun(w);
    const pay = vi.spyOn(w.sandbox, "payPayment");
    pay.mockRejectedValueOnce(new VibedError(503, "PROVIDER_BUSY", "private"));
    await expect(payRun(w, id)).rejects.toMatchObject({
      code: "provider_busy",
    });
    expect((await readRun(w, id)).state).toBe("ordered");
    pay.mockRejectedValueOnce(new TypeError("connection reset"));
    await expect(payRun(w, id)).rejects.toMatchObject({ code: "vibed_down" });
    expect((await readRun(w, id)).state).toBe("paying");
  });

  it("says so when the sandbox account has no credit, without Vibed's words", async () => {
    vi.spyOn(w.sandbox, "createPayment").mockRejectedValueOnce(
      new VibedError(402, "INSUFFICIENT_BALANCE", "private"),
    );
    const error = await startRun(w).catch((e) => e);
    expect(error).toMatchObject({ status: 503, code: "no_credit" });
    expect(error.message).not.toContain("private");
  });

  it("caps the runs of a day for everyone, and for one address", async () => {
    await w.db.query(
      `INSERT INTO sandbox_runs (id, state, ordered_at, updated_at)
       SELECT 'old_' || n, 'failed', $1, $1 FROM generate_series(1, 200) AS n`,
      [w.clock.now()],
    );
    await expect(startRun(w)).rejects.toMatchObject({ code: "runs_used_up" });
    w.clock.advance(DAY + 1);
    expect((await startRun(w)).state).toBe("ordered");

    const request = new Request("https://app.test/api/try");
    for (let i = 0; i < 10; i++) await limitClient(w, request, "run");
    await expect(limitClient(w, request, "run")).rejects.toMatchObject({
      status: 429,
      message: expect.stringContaining("hours"),
    });
  });

  it("does not exist on a live key, or for an id we never made", async () => {
    await expect(startRun({ ...w, sandbox: null })).rejects.toMatchObject({
      status: 404,
    });
    for (const id of ["run_1", `run_${"a".repeat(32)}`, undefined]) {
      await expect(readRun(w, id)).rejects.toMatchObject({ status: 404 });
    }
  });
});
