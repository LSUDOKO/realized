# Realized · A leaderboard for profit you actually spend

**Social trading · Cards** · [Vibed Hackathon](https://vibed.cards/hackathon) · [Architecture](docs/ARCHITECTURE.md) · [Run the demo](README.md#run-it)

A $30 ticket earns $15, $5 or nothing. The difference is which money paid for it. Realized traces a virtual card purchase back to confirmed Solana trades, then corrects the score when money comes back.

![Sample receipt and refund sequence](docs/screenshots/replay-demo.gif)

## Try it in a minute

Open [Realized](https://realized.adoranto737.workers.dev/) or run the [local demo](README.md#run-it). Choose **Replay a sample receipt** on the home page. No wallet is needed.

1. Open [Winning trade](https://realized.adoranto737.workers.dev/replay#gain-4). The trader spent $100 to get $200 back. Half the $80 load is profit. Half the $30 ticket counts.
2. Choose **Mixed funds**. An older $20 balance pays first. The sale covers only $10, so the score falls to $5.
3. Select **Next event** twice. A duplicate leaves $5 intact. A $10 refund restores the trade funds and reverses all $5.
4. Return to **Spend $30** and select **Losing trade**. The same ticket earns zero because the original cost was $250. Use **Copy link** to share this exact step.

The [replay](src/app/replay/model.ts) calls the same [cost basis](src/domain/cost-basis.ts) and [ledger](src/domain/attribution.ts) functions as settlement. It simulates events locally and writes nothing. The [full journey](e2e/journey.e2e.ts) covers the surrounding product using simulated services.

## 1. Real users and usage

On 29 December 2026 UTC, the [configured Worker](https://realized.adoranto737.workers.dev/) returned an empty [weekly board](https://realized.adoranto737.workers.dev/api/leaderboard) and no [public receipts](https://realized.adoranto737.workers.dev/api/public/receipts). Private usage and live settlement remain unverified. The deployed calculator and replay worked on desktop and phone. After configuring the Terminal key, all five market checks returned usable data on 29 December 2026 UTC. The public market feed does not prove customer usage. Recheck with `node scripts/check-deployment.mjs` after deployment.

Use the [read-only usage report](scripts/usage.sql) against a production-only database with team and test accounts excluded. It measures settled trades, completed loads, purchases after refunds, repeat purchasing wallets and profit spent. Wallet counts cannot establish unique people. Share only consented receipts and privacy-safe aggregates. Demo activity never qualifies.

## 2. Product quality

- **One path, no dead ends.** Buy, set an exit from a template, sell, load, spend, share. If you close the browser halfway through a cash-out, it is there when you come back.
- **Honest states.** A trade is shown as done when the chain confirms it. A virtual card is shown as loaded when Vibed says so.
- **A real terminal.** A full chart with volume, averages and your own buys, sells and average cost on it, next to the latest trades and the top holders.
- **Works on a phone and with a keyboard.** The page tests run at both sizes and check accessibility with axe.
- **The number can be checked.** 300 random histories of loads, purchases and refunds are tested to never create profit. The same events applied twice change nothing.
- **Your data stays yours.** Card details are never stored or logged, and a test plants fake ones and searches every table and log line. Shop names on receipts are hidden until you show them.

## 3. How deeply it uses Vibed

The table describes the production adapters. The local demo uses fakes and does not demonstrate a live settlement.

| Vibed | What Realized does with it |
|---|---|
| Terminal API: tokens, search, candles, latest trades, top holders | The trade pages. Liquidity also decides whether a profit counts |
| Terminal API: quote, build, submit | Every buy and every sell, signed by the trader's wallet |
| Cards API: payments | Orders the first virtual card and tops it up, straight from the sale |
| Cards API: card, freeze, details, codes, wallet link | The virtual card page. Sensitive parts go to the owner and nowhere else |
| Cards API: transactions and webhooks | Each purchase, refund and decline becomes a receipt or a correction |
| Signed webhooks | Verified, stored once, then applied in one database transaction. A check every minute also catches payments and new virtual cards whose webhook got lost |

The join between the two is the product: a virtual card purchase knows which trade paid for it.

## 4. Its use of Solana

- Sign-in is a message signed by the wallet. There is no password and no email.
- Profit is computed from confirmed balance changes on chain, not from what our own app says happened.
- The wallet signs every trade and every USDC transfer. Realized never holds keys or funds.
- Payments can also be made from a phone with a Solana Pay code.
- [Token eligibility](src/server/gate.ts) reads the configured mint balance. A positive threshold unlocks more than two rules for qualifying holders. The deployed gate was off at review time.

## 5. Originality

The ranking measures tracked profit spent. It cannot establish overall trading performance. Outside funds and holdings with unknown cost earn zero credit. The [tests](tests/replay.test.ts) show how the purchase score changes across funding sources, duplicate delivery and refunds.

## Eligibility and limits

- The [commit history](https://github.com/LSUDOKO/realized/commits/main/) and [Vibed adapters](src/adapters/vibed/) document the build and white-label integrations.
- The [event page](https://vibed.cards/hackathon) describes Solana token options. Confirm the project mint and the current eligibility rules before submission.
- Exit rules notify traders. Selling still requires a wallet signature.
- A purchase receipt depends on a verified transaction event. Payment polling alone cannot recover a missing purchase notification.

### Try a purchase before signing in

Open [Receipt replay](https://realized.adoranto737.workers.dev/replay) and find **Before you spend**. This separate sample starts with $20 of outside money followed by $80 with a 50% profit share. A $30 purchase uses $10 of the second load, so $5 counts. Enter a $6 refund to reduce that to $2. Enter $101 for the purchase and the preview stops. No payment or leaderboard update occurs.

On an active virtual card, the same planner uses the signed-in owner's remaining loads, in order, only when their sum matches the provider balance and there are at most 100 open loads. The estimate assumes the next event is this purchase followed immediately by its refund. Actual events can arrive later. Refunds without a purchase reference unwind the newest open purchase first.
