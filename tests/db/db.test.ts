import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createPgliteDb } from "@/adapters/db/pglite";

// Keep one in-memory Postgres per file and give each test an empty schema.
const db = await createPgliteDb();

describe("the PGlite Db", () => {
  beforeEach(async () => {
    await db.query("DROP SCHEMA public CASCADE");
    await db.query("CREATE SCHEMA public");
    await db.query(
      "CREATE TABLE t (id TEXT PRIMARY KEY, n BIGINT, q NUMERIC(40, 0))",
    );
  });
  afterAll(() => db.close());

  it("takes bigint parameters and returns BIGINT and NUMERIC as text", async () => {
    const big = 18_446_744_073_709_551_615n;
    await db.query("INSERT INTO t VALUES ($1, $2, $3)", [
      "a",
      105_720_000n,
      big,
    ]);
    const [row] = await db.query<{ n: string; q: string }>(
      "SELECT n, q FROM t",
    );
    expect(row).toEqual({ n: "105720000", q: big.toString() });
    expect(BigInt(row.q)).toBe(big);
  });

  it("commits a transaction that returns", async () => {
    const result = await db.transaction(async (tx) => {
      await tx.query("INSERT INTO t (id) VALUES ('a')");
      return "done";
    });
    expect(result).toBe("done");
    expect(await db.query("SELECT id FROM t")).toEqual([{ id: "a" }]);
  });

  it("rolls back a transaction that throws", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query("INSERT INTO t (id) VALUES ('a')");
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    expect(await db.query("SELECT id FROM t")).toEqual([]);
  });

  it("joins a nested transaction to the outer one", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.transaction((inner) =>
          inner.query("INSERT INTO t (id) VALUES ('a')"),
        );
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    expect(await db.query("SELECT id FROM t")).toEqual([]);
  });
});
