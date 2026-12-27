import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Migration } from "./migrate";

/** Reads the numbered .sql files. Node only: it needs the file system. */
export async function loadMigrations(
  dir = join(process.cwd(), "migrations"),
): Promise<Migration[]> {
  const names = (await readdir(dir)).filter((name) => name.endsWith(".sql"));
  return Promise.all(
    names.sort().map(async (name) => ({
      name,
      sql: await readFile(join(dir, name), "utf8"),
    })),
  );
}
