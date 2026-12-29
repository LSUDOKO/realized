import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
    // Every database test file starts its own Postgres in memory. Sixteen at
    // once on a laptop starve each other until their setup times out.
    maxWorkers: Math.min(4, availableParallelism()),
  },
});
