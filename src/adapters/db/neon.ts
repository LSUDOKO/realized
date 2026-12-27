import { Client, neon } from "@neondatabase/serverless";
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

/**
 * Postgres on Neon. One query is one HTTPS request. A transaction opens its
 * own WebSocket and closes it at the end. Nothing is kept between requests:
 * a Cloudflare Worker may not use a socket another request opened.
 */
export function createNeonDb(connectionString: string): Db {
  const http = neon(connectionString, { fullResults: true });
  return wrap(http, async (fn) => {
    const client = new Client(connectionString);
    // Without a listener a dropped socket would end the process. The query
    // that was waiting on it still rejects.
    client.on("error", () => {});
    await client.connect();
    const inner: Db = wrap(client, (nested) => nested(inner));
    try {
      await client.query("BEGIN");
      const result = await fn(inner);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      // The first error is the one worth reading. Closing also rolls back.
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      await client.end();
    }
  });
}
