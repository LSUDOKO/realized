import { PGlite, type Transaction, types } from "@electric-sql/pglite";
import type { Db, Row } from "@/ports/db";
import { toParams } from "./params";

// node-postgres and Neon return BIGINT as text. PGlite must match them.
const options = { parsers: { [types.INT8]: (value: string) => value } };

type Queryable = Pick<PGlite | Transaction, "query">;

function wrap(target: Queryable, transaction: Db["transaction"]): Db {
  return {
    async query<T extends Row>(sql: string, params?: readonly unknown[]) {
      const result = await target.query<T>(sql, toParams(params), options);
      return result.rows;
    },
    transaction,
  };
}

export type PgliteDb = Db & { close(): Promise<void> };

/** Postgres in this process, in memory. Used by tests and by REALIZED_FAKES=1. */
export async function createPgliteDb(): Promise<PgliteDb> {
  const pg = await PGlite.create();
  const db = wrap(pg, (fn) =>
    pg.transaction((tx) => {
      const inner: Db = wrap(tx, (nested) => nested(inner));
      return fn(inner);
    }),
  );
  return { ...db, close: () => pg.close() };
}
