import type { Db } from "@/ports/db";

export type Migration = { readonly name: string; readonly sql: string };

/**
 * Applies the migrations not yet recorded, in name order, each in its own
 * transaction. Returns the names it applied, so a second run returns [].
 */
export async function migrate(
  db: Db,
  migrations: readonly Migration[],
  now: () => number = Date.now,
): Promise<string[]> {
  await db.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name TEXT PRIMARY KEY,
       applied_at BIGINT NOT NULL
     )`,
  );
  const done = new Set(
    (
      await db.query<{ name: string }>("SELECT name FROM schema_migrations")
    ).map((row) => row.name),
  );
  const applied: string[] = [];
  const ordered = [...migrations].sort((a, b) => a.name.localeCompare(b.name));
  for (const migration of ordered) {
    if (done.has(migration.name)) continue;
    await db.transaction(async (tx) => {
      for (const statement of splitStatements(migration.sql)) {
        await tx.query(statement);
      }
      await tx.query(
        "INSERT INTO schema_migrations (name, applied_at) VALUES ($1, $2)",
        [migration.name, now()],
      );
    });
    applied.push(migration.name);
  }
  return applied;
}

/** The extended query protocol takes one statement at a time. */
export function splitStatements(sql: string): string[] {
  return sql
    .replace(/--.*$/gm, "")
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);
}
