import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkProduction, readConfig } from "@/server/config";

/** What the app sees after `cp .env.example .env.local`. */
function exampleEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(".env.example", "utf8").split("\n")) {
    const match = /^([A-Z_]+)=(.*)$/.exec(line);
    if (match) env[match[1]] = match[2];
  }
  return env;
}

describe("readConfig", () => {
  it("runs the demo from an untouched copy of .env.example", () => {
    const config = readConfig(exampleEnv());
    expect(config.fakes).toBe(true);
    expect(config.sessionSecret).not.toBe("");
    expect(config.webhookSecret).not.toBe("");
    expect(config.cronSecret).not.toBe("");
  });

  it("makes up no secret outside the demo", () => {
    const config = readConfig({ ...exampleEnv(), REALIZED_FAKES: "" });
    expect(config.sessionSecret).toBe("");
    expect(config.webhookSecret).toBe("");
    expect(config.cronSecret).toBe("");
  });
});

describe("checkProduction", () => {
  const good = {
    appUrl: "https://realized.example",
    sessionSecret: "a".repeat(64),
    cronSecret: "b".repeat(64),
    webhookSecret: "whsec_x",
  };
  it("accepts a full setup", () => {
    expect(checkProduction(good)).toEqual([]);
  });
  it("names what is missing or weak, never its value", () => {
    const problems = checkProduction({
      ...good,
      appUrl: "http://localhost:3000",
      sessionSecret: "short-secret",
      cronSecret: "",
    });
    expect(problems).toHaveLength(3);
    expect(problems.join(" ")).toMatch(
      /NEXT_PUBLIC_APP_URL.*SESSION_SECRET.*CRON_SECRET/,
    );
    expect(problems.join(" ")).not.toContain("short-secret");
  });
});
