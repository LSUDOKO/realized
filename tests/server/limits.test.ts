import { beforeEach, describe, expect, it } from "vitest";
import { MINUTE } from "@/adapters/clock";
import type { UserId } from "@/domain/ids";
import { clientKey, limitClient, limitUser } from "@/server/limits";
import { runTick } from "@/server/tick";
import { type World, world } from "./helpers";

let w: World;
beforeEach(async () => {
  w = await world();
});

const from = (ip: string, extra: Record<string, string> = {}) =>
  new Request("https://app.test/", {
    headers: { "cf-connecting-ip": ip, ...extra },
  });

describe("sign-in limit", () => {
  it("refuses the 21st try in 15 minutes and lets the next window in", async () => {
    for (let i = 0; i < 20; i++)
      await limitClient(w, from("1.2.3.4"), "signIn");
    await expect(
      limitClient(w, from("1.2.3.4"), "signIn"),
    ).rejects.toMatchObject({ status: 429, code: "slow_down" });
    // Someone else is not affected.
    await limitClient(w, from("5.6.7.8"), "signIn");
    w.clock.advance(15 * MINUTE);
    await limitClient(w, from("1.2.3.4"), "signIn");
  });

  it("counts tries that arrive together", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, () =>
        limitClient(w, from("1.2.3.4"), "signIn"),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(20);
  });

  it("ignores an address the client made up", async () => {
    for (let i = 0; i < 20; i++) {
      await limitClient(
        w,
        from("1.2.3.4", { "x-forwarded-for": `9.9.9.${i}` }),
        "signIn",
      );
    }
    await expect(
      limitClient(
        w,
        from("1.2.3.4", { "x-forwarded-for": "8.8.8.8" }),
        "signIn",
      ),
    ).rejects.toMatchObject({ status: 429 });
  });

  it("treats one IPv6 home network as one client", () => {
    const secret = "s";
    const a = clientKey(from("2001:db8:1:2::1"), secret);
    expect(clientKey(from("2001:db8:1:2:aaaa:bbbb:cccc:dddd"), secret)).toBe(a);
    expect(clientKey(from("2001:db8:1:3::1"), secret)).not.toBe(a);
  });
});

describe("signed-in limits", () => {
  it("count each user and each kind apart", async () => {
    const a = { userId: "usr_a" as UserId };
    for (let i = 0; i < 60; i++) await limitUser(w, a, "money");
    await expect(limitUser(w, a, "money")).rejects.toMatchObject({
      status: 429,
    });
    await limitUser(w, a, "message");
    await limitUser(w, { userId: "usr_b" as UserId }, "money");
  });

  it("scale with the config", async () => {
    w.config.rateLimitScale = 2;
    for (let i = 0; i < 40; i++)
      await limitClient(w, from("1.2.3.4"), "signIn");
    await expect(
      limitClient(w, from("1.2.3.4"), "signIn"),
    ).rejects.toMatchObject({ status: 429 });
  });
});

describe("what is stored", () => {
  it("holds no address, and the tick deletes it after a day", async () => {
    await limitClient(w, from("1.2.3.4"), "signIn");
    const rows = await w.db.query("SELECT * FROM rate_limits");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("1.2.3.4");
    w.clock.advance(25 * 60 * MINUTE);
    await runTick(w);
    expect(await w.db.query("SELECT * FROM rate_limits")).toHaveLength(0);
  });
});
