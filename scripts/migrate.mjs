// Applies the new files in migrations/ to the database in DATABASE_URL.
// Safe to run again: each file is applied once.
import { runnerImport } from "vite";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. See docs/DEPLOY.md.");
  process.exit(1);
}

const load = async (path) =>
  (
    await runnerImport(path, {
      configFile: false,
      resolve: { tsconfigPaths: true },
    })
  ).module;

const { createNeonDb } = await load("./src/adapters/db/neon.ts");
const { migrate } = await load("./src/adapters/db/migrate.ts");
const { loadMigrations } = await load("./src/adapters/db/load-migrations.ts");

const applied = await migrate(createNeonDb(url), await loadMigrations());
console.log(
  applied.length ? `Applied ${applied.join(", ")}` : "Nothing to apply.",
);
