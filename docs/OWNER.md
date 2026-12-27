# What only the owner can do

In order. Each line names what the app needs back.

## Before 31 December 2026

1. **Apply** at https://vibed.cards/hackathon. Choose the trading terminal and the Cards API.

## While the cloud session builds

2. **Vibed developer account** at https://vibed.cards/developers. Create a test key → `VIBED_API_KEY` (`vbd_test_…`). Set the webhook URL once the app is deployed → `VIBED_WEBHOOK_SECRET`.
3. **Terminal key.** In the partner terminal panel, create the Realized terminal: name, logo, fee → `VIBED_TERMINAL_KEY` (`pk_term_…`).
4. **Record the unknowns** in [VIBED.md](VIBED.md#unknowns): with the test key, issue a sandbox card, load it, and call `POST /sandbox/cards/{id}/transactions` with the webhook pointed at the app. Save one real `card.transaction` body and one refund to `tests/fixtures/vibed/`.
5. **Database.** A Neon Postgres project → `DATABASE_URL`. `docs/DEPLOY.md` has the command that creates the tables.
6. **Solana RPC.** Any mainnet RPC with a key → `SOLANA_RPC_URL`. Then record real responses over the hand-written ones in `tests/fixtures/solana/`: one `getTransaction` for a confirmed swap, one for a failed transaction, and one `getTokenAccountsByOwner`. Run `npm test` after.
7. **Telegram.** Two bots from BotFather. Paste the first token into the Vibed partner panel for the branded card bot. Keep the second for alerts → `TELEGRAM_BOT_TOKEN`.
8. **Token.** Launch one on the Vibed launchpad or bring an existing one → `TOKEN_MINT`, `TOKEN_MIN_HOLD`.
9. **Secrets.** Put all of the above in Doppler. Generate `SESSION_SECRET` and `CRON_SECRET` with `openssl rand -hex 32`.

## After task 26

10. **Deploy** with [DEPLOY.md](DEPLOY.md). Check the webhook with the dashboard's "Send test event" button.
11. **Go live.** Swap to a `vbd_live_…` key, set our fee in the dashboard, and make one real trade, one real cash-out and one real purchase yourself. Fix what breaks before inviting anyone.
12. **Real users.** See the launch list in [IDEAS.md](IDEAS.md#getting-real-users).
13. **Fill the brackets** in `JUDGES.md` with real counts: users, trades, cash-outs, purchases.
14. **Submit** the live link on the hackathon page by **7 January 2027, end of day UTC**. Add the repo link, a short note and the token. Ask users to vote.

## Costs to expect

- Cloudflare's Workers Paid plan. The free plan is too small for the check that runs every minute. See [its price](https://developers.cloudflare.com/workers/platform/pricing/).
- A standard virtual card costs 20.10 USD and needs a first load of at least 10 USD. An online card costs 10.05 USD and loads from 5 USD. Loads cost 3% on top.
- The Vibed launchpad charges a launch fee in USDC for a new token.
- Each trade needs a little SOL in the wallet for the network fee.
