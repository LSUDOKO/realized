import { bindings, defineConfig, defineWorker, triggers } from "cf/config";

/**
 * The Worker as it is deployed. Plain values live here. Secrets are only
 * named here: `npm run worker:deploy` reads their values from a file that is
 * never committed. docs/DEPLOY.md has the steps.
 */
export default defineConfig({
  worker: defineWorker({
    name: "realized",
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-17",
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    // The tick and every refused webhook are logged. Query strings are not.
    observability: { enabled: true, redactQueryString: true },
    triggers: [triggers.scheduled({ schedule: "* * * * *" })],
    env: {
      ASSETS: bindings.assets(),

      // The https address people open. Until it is set the app answers 500.
      NEXT_PUBLIC_APP_URL: bindings.text(
        "https://realized.adoranto737.workers.dev",
      ),
      // Project token. Empty turns the token gate off.
      TOKEN_MINT: bindings.text(""),
      TOKEN_MIN_HOLD: bindings.text(""),
      MIN_LIQUIDITY_USD: bindings.text("50000"),

      DATABASE_URL: bindings.secret(),
      SOLANA_RPC_URL: bindings.secret(),
      VIBED_API_KEY: bindings.secret(),
      VIBED_WEBHOOK_SECRET: bindings.secret(),
      VIBED_TERMINAL_KEY: bindings.secret(),
      SESSION_SECRET: bindings.secret(),
      CRON_SECRET: bindings.secret(),
      // TELEGRAM_BOT_TOKEN is optional, and a named secret without a value
      // stops the deploy. Add it to the running Worker instead.
    },
  }),
});
