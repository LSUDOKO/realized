import { Pool } from "@neondatabase/serverless";
import type { Db, Row } from "@/ports/db";
import { toParams } from "./params";

type Queryable = {
  query(sql: string, params: unknown[]): Promise<{ rows: unknown[] }>;
};

function wrap(target: Queryable, transaction: Db["transaction"]): Db {
  return {
    async query<T extends Row>(sql: string, params?: readonly unknown[]) {
      const result = await target.query(sql, toParams(params));
      return result.rows as T[];
    },
    transaction,
  };
}

export type NeonDb = Db & { close(): Promise<void> };

/** Postgres on Neon over WebSockets, which allows real transactions. */
export function createNeonDb(connectionString: string): NeonDb {
  const pool = new Pool({ connectionString });
  const db = wrap(pool, async (fn) => {
    const client = await pool.connect();
    const inner: Db = wrap(client, (nested) => nested(inner));
    try {
      await client.query("BEGIN");
      const result = await fn(inner);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });
  return { ...db, close: () => pool.end() };
}
