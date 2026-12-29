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
    // Each isolated database suite boots WebAssembly Postgres. Compiling
    // hot functions again in each short-lived fork competes with startup.
    execArgv: ["--no-wasm-tier-up"],
    maxWorkers: Math.min(2, availableParallelism()),
  },
});
