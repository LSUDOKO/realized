export type Row = Record<string, unknown>;

/**
 * Postgres through one small surface. BIGINT and NUMERIC columns come back as
 * strings from every adapter, so callers turn them into bigint themselves.
 */
export interface Db {
  query<T extends Row = Row>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<T[]>;
  /** Runs fn in one transaction. A throw rolls everything back. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}
