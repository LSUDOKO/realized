import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const names = (file: string, pattern: RegExp) =>
  [...readFileSync(file, "utf8").matchAll(pattern)].map((m) => m[1]).sort();

const example = names(".env.example", /^([A-Z_]+)=/gm);

it("the deploy guide lists every variable in .env.example, and no other", () => {
  expect(names("docs/DEPLOY.md", /^\| `([A-Z_]+)` \|/gm)).toEqual(example);
});

it("the Worker config names only variables from .env.example", () => {
  const worker = names(
    "cloudflare.config.ts",
    /^\s+([A-Z_]+): bindings\.(?:text|secret)/gm,
  );
  expect(worker.length).toBeGreaterThan(5);
  for (const name of worker) expect(example).toContain(name);
});
