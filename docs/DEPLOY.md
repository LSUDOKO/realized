# Deploy

Realized runs as one Cloudflare Worker with a Postgres database on Neon. [vinext](https://github.com/cloudflare/vinext) builds the Next.js app for Workers. You need Node 22 or newer, a Cloudflare account and the keys from [OWNER.md](OWNER.md).

Use the **Workers Paid** plan. The free plan stops a request after 10 ms of processor time and 50 outside calls. Each database query is one outside call, so the check that runs every minute would soon pass that.

## First deploy

**1. Install.**

```bash
npm ci
npx cf auth login
```

**2. Choose the address.** Either `https://realized.[your-subdomain].workers.dev` (the subdomain is in the Cloudflare dashboard under Workers & Pages) or your own domain. Write it in `cloudflare.config.ts`:

```ts
NEXT_PUBLIC_APP_URL: bindings.text("https://realized.[your-subdomain].workers.dev"),
```

For your own domain, also add `domains: ["your-domain.com"],` under `name`. If you have a token, set `TOKEN_MINT` and `TOKEN_MIN_HOLD` in the same file. Commit the change.

**3. Create the webhook** in the Vibed dashboard at `[your address]/api/webhooks/vibed`. Vibed shows its secret once.

**4. Write the secrets** to `.env.production` in the project folder. Git ignores it. Put single quotes around each value, because `$` has a meaning in this file.

```bash
DATABASE_URL='postgresql://…'
SOLANA_RPC_URL='https://…'
VIBED_API_KEY='vbd_test_…'
VIBED_WEBHOOK_SECRET='…'
VIBED_TERMINAL_KEY='pk_term_…'
SESSION_SECRET='…'   # openssl rand -hex 32
CRON_SECRET='…'      # openssl rand -hex 32, a different one
```

**5. Create the tables.** Safe to run again.

```bash
node --env-file=.env.production scripts/migrate.mjs
```

**6. Deploy.**

```bash
npm run worker:deploy -- --secrets-file .env.production
```

**7. Add the alerts bot**, if you have one. The command asks for the token.

```bash
npx cf workers secrets update TELEGRAM_BOT_TOKEN --worker realized --type secret_text
```

**8. Delete `.env.production`** once the values are in Doppler. The Worker keeps its secrets.

## Check it

1. `curl [your address]/api/config` answers 200. A 500 means a setting is missing: the Worker's log names it.
2. Press **Send test event** in the Vibed dashboard. A deploy with a `vbd_test_` key accepts it. With a live key the app refuses test events on purpose.
3. In the Cloudflare dashboard, open the Worker, then **Logs**. A line starting with `[cron]` appears every minute, with `"errors":[]`.
4. Sign in with your own wallet.

## Later deploys

```bash
node --env-file=.env.production scripts/migrate.mjs   # only if migrations/ has new files
npm run worker:deploy
```

Run the migration before the deploy. To go back, open the Worker's **Deployments** in the dashboard and roll back to the version before.

## Going live

1. Create a new, empty Neon database and run the migration on it. Sandbox purchases must not count on the leaderboard.
2. Replace `DATABASE_URL`, `VIBED_API_KEY` and `VIBED_WEBHOOK_SECRET`, using the command from step 7 with their names.

## Every variable

| Name | Where it goes | Needed |
|---|---|---|
| `NEXT_PUBLIC_APP_URL` | `cloudflare.config.ts` | Yes, https |
| `DATABASE_URL` | secret | Yes |
| `SOLANA_RPC_URL` | secret | Yes |
| `VIBED_API_KEY` | secret | Yes |
| `VIBED_WEBHOOK_SECRET` | secret | Yes |
| `VIBED_TERMINAL_KEY` | secret | Yes |
| `SESSION_SECRET` | secret, 32 characters or more | Yes |
| `CRON_SECRET` | secret, 32 characters or more | Yes |
| `TELEGRAM_BOT_TOKEN` | secret, step 7 | No. Without it alerts stay in the app |
| `TOKEN_MINT` | `cloudflare.config.ts` | No. Empty turns the token gate off |
| `TOKEN_MIN_HOLD` | `cloudflare.config.ts` | With `TOKEN_MINT` |
| `MIN_LIQUIDITY_USD` | `cloudflare.config.ts` | Set to 50000 |
| `RATE_LIMIT_SCALE` | leave out | No. For the page tests |
| `REALIZED_FAKES` | leave out | No. For the demo |
| `REALIZED_DEMO_SEED` | leave out | No. For the demo |
| `REALIZED_FAKE_NOW` | leave out | No. For the page tests |

## A public demo on the fakes

The demo keeps everything in the memory of one process, so it can't run on Workers. Any host that runs one Node process works. Its data starts over with every restart.

```bash
npm ci && npm run build
REALIZED_FAKES=1 REALIZED_DEMO_SEED=1 NEXT_PUBLIC_APP_URL=https://[demo address] \
SESSION_SECRET=$(openssl rand -hex 32) npm start
```

Everyone who opens it shares the demo controls: prices, the clock and test purchases.

## How it fits together

- `cloudflare.config.ts` names the Worker, its settings and the trigger that runs every minute.
- `worker/index.ts` is the entry. Its `scheduled` handler calls `POST /api/cron/tick` with `CRON_SECRET`, inside the Worker.
- A tick may start before the last one ends. Row locks and state checks make that safe, and `tests/server/overlap.test.ts` tests it.
- `npm run dev`, `npm run build` and the page tests use Next.js. `npm run worker:build` and `npm run worker:preview` build and run the Worker on your computer, with secrets from `.dev.vars`.
- If `worker:build` or `worker:deploy` stops with `Unknown file extension ".ts"`, your shell sets `NODE_OPTIONS=--no-experimental-strip-types`. Put `NODE_OPTIONS=` in front of the command.

## Read-only release check

Run `node scripts/check-deployment.mjs` against the configured public Worker after deployment. To check a local build, pass its origin as the first argument. A nonzero exit means the release needs attention. The check prints no response bodies and uses no credentials. It verifies that the calculator reached production, anonymous card and portfolio reads stay private, and WIF returns a priced token, candles and market activity. Local simulations are allowed only on loopback.

When the five market endpoints fail together, check the Worker log for `[Vibed Terminal]` and the operation. A 401 or 403 from Vibed calls for checking the terminal's publishable key and account access. A 429 calls for checking the provider quota. A 502, 503 or 504 gets one retry on public reads unless the provider specifies a delay. Trades and payments are never retried by this handler. For a persistent failure, verify the upstream response before claiming the market is live.

A passing public check cannot verify private integrations. Use the existing sandbox contract tests with a test key, verify the signed webhook in the dashboard and confirm the scheduled tick in Worker logs. Never use production funds for a smoke test.

## Service checks

Open `/status` or run `node scripts/check-deployment.mjs`. The script checks the status snapshot and independently verifies list, search, detail, candles and market responses. HTTP 200 on the status endpoint means a report was produced. Inspect each result.

- **Vibed Terminal** requires a positive token price. Three additional checks sample WIF five-minute candles, recent trades and holders independently. A failed or empty sample is unavailable even if the token list works. If the Worker logs an upstream 401, check the active terminal in the partner dashboard. Update the **secret** named `VIBED_TERMINAL_KEY` on the production Worker with the publishable `pk_term_` value, without shell quotes. Deploy and confirm the new version serves all traffic. The Cards API bearer key is separate.
- **Vibed Cards API** authenticates a balance read. The probe discards the value. A sandbox label means the server is in test mode. Verify signed webhook delivery separately.
- **Solana RPC** calls `getSlot` with confirmed commitment. It sends no transaction or wallet address.
- **Postgres** reads a constant from the trades table. No trade contents are returned. A database outage can prevent the whole check because the global limit uses Postgres.

Workers reuse completed results for up to one minute per isolate. The database caps new snapshots at 20 per minute across visitors at the default scale. After a refusal, wait for the next window. Each provider check stops waiting after 6.5 seconds. Only the service name and a numeric Vibed status or a generic failure marker are logged by the probes.
