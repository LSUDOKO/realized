import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadMigrations } from "@/adapters/db/load-migrations";
import { migrate, splitStatements } from "@/adapters/db/migrate";
import { createPgliteDb, type PgliteDb } from "@/adapters/db/pglite";

const TABLES = [
  "attributions",
  "auth_nonces",
  "card_transactions",
  "cards",
  "loads",
  "market_snapshots",
  "positions",
  "rate_limits",
  "receipts",
  "rules",
  "sandbox_events",
  "sandbox_runs",
  "schema_migrations",
  "submissions",
  "sweeps",
  "trades",
  "users",
  "webhook_events",
];

async function schema(db: PgliteDb) {
  return db.query(
    `SELECT table_name, column_name, data_type, is_nullable
       FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position`,
  );
}

// Keep one in-memory Postgres per file and give each test an empty schema.
const db = await createPgliteDb();

describe("migrations", () => {
  beforeEach(async () => {
    await db.query("DROP SCHEMA public CASCADE");
    await db.query("CREATE SCHEMA public");
  });
  afterAll(() => db.close());

  it("creates every table in the architecture on a fresh database", async () => {
    const migrations = await loadMigrations();
    const applied = await migrate(db, migrations);
    expect(applied).toEqual(migrations.map((m) => m.name));
    const tables = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
        WHERE table_schema = 'public' ORDER BY table_name`,
    );
    expect(tables.map((t) => t.table_name)).toEqual(TABLES);
  });

  it("changes nothing on a second run", async () => {
    const migrations = await loadMigrations();
    await migrate(db, migrations, () => 1);
    const before = await schema(db);
    const recorded = await db.query("SELECT * FROM schema_migrations");

    expect(await migrate(db, migrations, () => 2)).toEqual([]);

    expect(await schema(db)).toEqual(before);
    expect(await db.query("SELECT * FROM schema_migrations")).toEqual(recorded);
  });

  it("applies only the new file when one is added later", async () => {
    const [first, ...rest] = await loadMigrations();
    expect(await migrate(db, [first])).toEqual([first.name]);
    expect(await migrate(db, [first, ...rest])).toEqual(
      rest.map((m) => m.name),
    );
  });

  it("leaves nothing behind when a migration fails", async () => {
    const bad = {
      name: "0001_bad.sql",
      sql: "CREATE TABLE half (id TEXT); CREATE TABLE half (id TEXT);",
    };
    await expect(migrate(db, [bad])).rejects.toThrow();
    expect(await db.query("SELECT * FROM schema_migrations")).toEqual([]);
    const tables = await db.query(
      "SELECT 1 FROM information_schema.tables WHERE table_name = 'half'",
    );
    expect(tables).toEqual([]);
  });

  it("names its files with a number so their order is fixed", async () => {
    const names = (await loadMigrations()).map((m) => m.name);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(/^\d{4}_[a-z_]+\.sql$/);
    expect(names).toEqual([...names].sort());
  });
});

describe("splitStatements", () => {
  it("drops comments and empty statements", () => {
    expect(
      splitStatements("-- note; with a semicolon\nA;\n\nB; -- tail\n"),
    ).toEqual(["A", "B"]);
  });
});
