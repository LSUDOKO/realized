import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Migration } from "./migrate";

/** Reads the numbered .sql files. Node only: it needs the file system. */
export async function loadMigrations(): Promise<Migration[]> {
  // The folder is named here in full so the bundler traces only this folder.
  const names = (await readdir(join(process.cwd(), "migrations"))).filter(
    (name) => name.endsWith(".sql"),
  );
  return Promise.all(
    names.sort().map(async (name) => ({
      name,
      sql: await readFile(join(process.cwd(), "migrations", name), "utf8"),
    })),
  );
}
