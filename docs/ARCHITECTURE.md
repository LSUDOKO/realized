# Architecture

## Shape

One Next.js app (App Router, TypeScript). Server code talks to Vibed, Postgres and a Solana RPC. The browser talks to the wallet and to our server only.

```
browser ── wallet (signs)                 Vibed Terminal API   (quote, build, submit)
   │                                      Vibed Cards API      (cards, payments, pricing)
   └── Next.js server ── ports ──────────  Solana RPC           (balances, confirmed fills)
            │                              Telegram Bot API     (alerts)
            └── Postgres                   ▲
                 ▲                         │
   Vibed webhooks ┘        cron ── /api/cron/tick (rule checks, payment and activation polls)
```

## Ports

Every outside system sits behind an interface in `src/ports/`. Each has a real adapter and a fake. Tests and local development with no keys use the fakes.

| Port | Real adapter | Fake |
|---|---|---|
| `VibedCards` | Cards API with the bearer key, server only | In-memory copy of the sandbox behaviour in [VIBED.md](VIBED.md) |
| `VibedTerminal` | Terminal API with the publishable key, called from our server | Fixed token list and prices that a test can move |
| `Chain` | Solana RPC: token balances, confirmed transaction balance changes | Scripted balances and fills |
| `Db` | Postgres (Neon in production) | PGlite, the same SQL in-process |
| `Notifier` | Telegram Bot API `sendMessage` | Records messages in memory |
| `Clock` | System time | Settable time |

`REALIZED_FAKES=1` selects every fake, so the whole app runs with no key and no network.

## Money

- One type for dollars: `Usd`, a branded `bigint` of micro-dollars (6 decimals). It equals USDC base units, so no conversion is ever needed.
- One type for token amounts: `TokenAmount`, a branded `bigint` of base units, always carried with its mint and decimals.
- Parse Vibed's decimal numbers (`20.1`, `105.72`) into `Usd` at the boundary. Format only in the UI. Floats never touch money.

## Data

| Table | What it holds |
|---|---|
| `users` | Wallet address, handle, whether the profile is public |
| `trades` | Every trade we submitted: wallet, mint, side, token amount, USDC amount, fee, signature. Amounts come from the confirmed transaction |
| `positions` | Per wallet and mint: quantity with known cost, and that cost. Derived from `trades` |
| `cards` | Our id, the Vibed card id, type, state, last 4 |
| `sweeps` | One cash-out: state, sell trade, realized profit, Vibed payment id, pay signature, loaded amount |
| `loads` | Money that reached a card: amount, `profit_share`, amount not yet spent |
| `card_transactions` | One row per Vibed transaction id: amount, status, merchant, date |
| `attributions` | Which load paid for which purchase, and how much of it was profit |
| `receipts` | A purchase's public slug, what it may show, whether it is shared |
| `rules` | Position, trigger, share to sell, state |
| `webhook_events` | Every event id we accepted, so each is applied once |
| `submissions` | Every signed trade, stored `pending` before it is sent, until the chain confirms it. A trade Vibed refuses is removed |
| `auth_nonces` | One row per sign-in attempt: the nonce, its wallet and when it was used |
| `rate_limits` | How often one client or trader called in the current window. The key is a keyed hash or a user id, never an address. The tick deletes rows after a day |

Merchant names are private. A receipt shows a category and an amount unless the trader chooses to show the merchant. Card numbers, CVVs, wallet links and codes are never stored or logged.

## The number

This section is the single definition of profit and spend. Change it here first, then in code.

**Cost basis.** Average cost, per wallet and mint, from buys we submitted.

- Buy: `known_qty += tokens_in`, `known_cost += usdc_out` (fee included).
- Before a sell, clamp `known_qty` to the wallet's on-chain balance and scale `known_cost` with it. Tokens that left the wallet some other way lose their basis.
- Sell of `q` tokens for `proceeds` (fee already taken): `k = min(q, known_qty)`, `cost = known_cost × k / known_qty`, `known_proceeds = proceeds × k / q`, `realized_profit = max(0, known_proceeds − cost)`. Then reduce `known_qty` and `known_cost`.
- Tokens with no known cost add `0` profit.
- A loss realizes `0`. It does not reduce profit from other sells.
- Rounding never adds profit. Every amount is a whole number of micro-dollars: cost rounds up, and proceeds and shares round down.

**Eligibility.** Profit counts only for a token whose liquidity at the time of the sell was at least `MIN_LIQUIDITY_USD` (default 50,000), read from the terminal's token data. This stops a trader from faking profit in a pool they control. Ineligible sells can still load the card.

**Loads.** When a sweep's payment completes, add a load of the amount that reached the card with `profit_share = realized_profit / sold_proceeds`, between 0 and 1. A load that did not come from a sweep has `profit_share = 0`. So does a load from a sweep whose sell was not eligible.

**Loads.** In storage a load keeps `profit = amount × profit_share` in micro-dollars, never more than the sweep's realized profit.

**Purchases.** An approved purchase draws from the card's loads, oldest first. For each draw, `spent_profit += drawn × profit_share`. A purchase larger than every load pays the rest with money we never saw arrive, which adds `0`. A refund puts the money back on the same loads, newest draw first, and removes that spent profit. That unseen money goes back first. A refund that names no purchase starts at the newest purchase. A decline changes nothing.

**Leaderboard.** A trader's score is the sum of `spent_profit` over their purchases, for the week and for all time. The week starts on Monday at 00:00 UTC and a purchase belongs to the week it happened in. A refund lowers the score of the week of its purchase. Ties go to the trader whose first counted purchase is older. A trader with a private profile is ranked without a name.

**A sent trade.** Once the wallet has signed and the trade was sent, only a refusal means it did not happen. It is on record before it leaves. If the answer is late or lost, Realized follows the signature inside the signed transaction until the network confirms it or three minutes pass. A cash-out can't be signed again or cancelled in that time.

**Weekly recap.** The leaderboard's numbers for one trader and one finished or running week. Its tokens come only from receipts the trader shared.

**Receipt.** A purchase is "paid by" the token of the sweep behind the largest draw. The gain shown is that sweep's sell price over its average cost. It is rounded down to two decimals.

## Sweep states

```
quoted ─sell signed and confirmed→ sold ─payment created→ paying ─transfer confirmed→ loading ─payment.completed→ loaded
   │                                 │                       │                          │
   └→ abandoned                      └→ kept (not loaded)    └→ expired | underpaid     └→ failed (Vibed refunded our balance)
```

- Every transition is a single database update guarded by the current state, so a retry or a duplicate webhook lands in the same end state.
- After `sold`, the USDC is in the trader's wallet. Nothing is lost if they stop there.
- `paying` holds a Vibed payment with a 24 hour life. The trader signs one USDC transfer of exactly `pay_amount` to `pay_address`.
- The first sweep for a user creates the card: payment `type: "card"`. Later sweeps use `type: "topup"`.
- A new standard card switches on a few minutes after its first load. Poll until `activation_pending` is gone. If Vibed cancels it, the sweep ends `failed`.

## Card states

`none → ordering → activating → active ⇄ frozen`, and `failed` from `ordering` or `activating`.

## Exit rules

- A rule belongs to one position: trigger (a multiple of average cost, or a USD price) and a share to sell.
- `/api/cron/tick` runs every minute behind a shared secret. It reads prices through `VibedTerminal`, and marks a rule `fired` once when its trigger is crossed.
- A fired rule sends one alert with a link to a pre-filled cash-out. The trader signs. Nothing sells on its own.
- A rule moves `active → fired → done`. It is `done` once its cash-out has sold. The trader can cancel it, or arm a fired rule again.
- The alert goes to Telegram when the trader has saved a chat, and always shows in the app. A Telegram failure does not stop a rule from firing.
- The tick also settles trades the chain confirmed late, polls open payments and cards waiting to switch on, and closes cash-outs nobody came back to. Each step runs even if another fails.
- "Copy exits" copies a public trader's rule shapes (trigger multiple and share) onto the follower's own positions. It never copies amounts or entries.

## Sign-in

Sign-In With Solana: the server issues a one-time nonce, the wallet signs the message, the server checks the signature and sets an HTTP-only session cookie. All money routes need the session and check that the wallet in the request is the session's wallet.

## Webhooks

`POST /api/webhooks/vibed` reads the raw body, checks `X-Vibed-Signature` in constant time, rejects test events unless the Vibed key is a `vbd_test_` key, inserts the event id into `webhook_events`, and only then applies it. An event id seen before returns `200` and does nothing. The id and the changes commit in one transaction, so an event that fails to apply is stored nowhere and Vibed's retry applies it.

Realized loads a card only through a payment, so a load is created on `payment.completed` and nowhere else. `topup.completed` is stored and changes nothing. `card.otp` is acknowledged and its code is stored nowhere. An event for a card or payment that is not ours returns `200`.

## Limits and safe answers

- Sign-in: 20 requests in 15 minutes for one address. Market reads: 120 a minute for one address. Trades, cash-outs, rules and card actions: 60 a minute for one trader. Telegram tests: 5 in 15 minutes for one trader. `RATE_LIMIT_SCALE` multiplies all of them.
- The address is Cloudflare's `CF-Connecting-IP`. Behind anything else, every visitor shares one count.
- A request body stops at 64 KB. No API answer is cached.
- Logs carry the names and codes of errors. Text from Vibed, a parser or the database is dropped or masked, because it can repeat a card number or a key.
- A real server refuses to start with a missing or short secret, or an `NEXT_PUBLIC_APP_URL` that is not https.

## Token gate

When `TOKEN_MINT` is set, wallets holding at least `TOKEN_MIN_HOLD` unlock more than two exit rules and a holder mark on their profile. When it is unset, everyone has everything. The balance is read from the chain when it is needed and is not stored. If the chain can't be read, the trader is treated as not holding. Rules that are cancelled or done don't count towards the two.

## Where it runs

One Cloudflare Worker, built with vinext, and Postgres on Neon. Development, the page tests and the demo on the fakes use Next.js on Node. A single query is one HTTPS request. A transaction opens its own connection, because a Worker can't share one between requests. [DEPLOY.md](DEPLOY.md) has the steps.

## Folders

```
src/app/            pages and route handlers
src/ui/             shared page parts: the wallet, the header, the receipt slip
src/domain/         pure logic: money, cost basis, attribution, sweep and card state machines, rules
src/ports/          interfaces
src/adapters/       real adapters and fakes
src/server/         use cases that join domain and ports
migrations/         numbered .sql files
tests/              behaviour tests, one folder per domain area
e2e/                Playwright page tests on the fakes (`npm run e2e`)
```
