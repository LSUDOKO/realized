# Architecture

[← Realized](../README.md) · [The number](#the-number) · [Cash-out states](#sweep-states) · [Recovery](#failure-and-recovery) · [Deployment](DEPLOY.md)

## Shape

Realized joins two independent records. Solana establishes what a trade cost and what the wallet received. Vibed reports what reached the virtual card and what the owner spent. The database connects those records through a cash-out, called a **sweep** in the code.

```mermaid
sequenceDiagram
    actor W as Wallet
    participant A as Realized
    participant T as Vibed Terminal
    participant S as Solana RPC
    participant V as Vibed Cards
    participant D as Postgres
    W->>A: Request sale
    A->>T: Quote and build
    T-->>A: Transaction and fingerprint
    A-->>W: Review transaction
    W->>A: Signed sale
    A->>D: Track signature when available
    A->>T: Submit
    A->>S: Check confirmed balance changes
    A->>D: Record fill, position and sale proceeds
    W->>A: Choose load amount
    A->>V: Create payment
    A-->>W: Amount and destination
    W->>S: Authorize USDC transfer on Solana
    V-->>A: Signed payment completion
    A->>D: Record load and profit share once
    V-->>A: Signed purchase event
    A->>D: Apply draws and create private receipt
    W->>A: Publish receipt by choice
```

The diagram follows a successful cash-out after a known buy. The payment may also complete through polling. A purchase whose webhook is lost is found in the virtual card's history by the tick. Signing stays in the wallet. The server handles provider credentials and checks the session before accepting money requests.

### What each view proves

| View | Source | Limits |
| --- | --- | --- |
| Calculator and replay | Local examples using [cost basis](../src/domain/cost-basis.ts) and [attribution](../src/domain/attribution.ts) | No wallet activity or public credit |
| Seeded demo | In-memory providers and SQL tables | Shared simulated clock, prices and balances. Restart clears the process. |
| Market chart | Terminal prices plus the signed-in trader’s recorded fills | A quote cannot establish the final cost. |
| Receipt | Approved purchase and its draws from known loads | An attributed merchant purchase is a provider record. Its details are not written on Solana. |
| Ranking and recap | Aggregated spent profit after refunds | Profiles control identity. The weekly token list uses shared receipts only. |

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
| `cards` | Our id, the Vibed card id, type, state, last 4, and when the tick last read its history |
| `sweeps` | One cash-out: state, sell trade (one sale funds one cash-out), realized profit, Vibed payment id, loaded amount, and whether the trader's wallet paid (`payer`, `payer_signature`) |
| `loads` | Money that reached a card: amount, `profit_share`, amount not yet spent. `outside_ref` names what an outside load came from |
| `card_transactions` | One row per Vibed transaction id: amount, status, merchant, date |
| `attributions` | Which load paid for which purchase, and how much of it was profit |
| `receipts` | A purchase's public slug, what it may show, whether it is shared |
| `rules` | Position, trigger, share to sell, state |
| `sandbox_runs`, `sandbox_events` | Runs of `/try` and the signed events that arrived for them: type, amount and time. No user, no payload |
| `webhook_events` | Every event id we accepted, so each is applied once |
| `market_snapshots` | The last good token list and its time. For display only |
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

**Eligibility.** Profit counts only for a token whose liquidity at the time of the sell was at least `MIN_LIQUIDITY_USD` (default 50,000), read from the terminal's token data. This limits scoring from thin pools. It cannot establish who controls a pool. Ineligible sells can still load the card.

**A sale from the trade page.** A cash-out can also start from a sale the trader already made. It has to be the signed-in trader's own confirmed sell, bring in USDC, be at most 7 days old, and not come from a cash-out. The proceeds, the profit and the eligibility are the ones recorded at the time of the sale, so a loss, an unknown cost or a thin pool still gives zero. The payer rule below stays the same. One sale funds at most one cash-out, however little of it was loaded. Seven days keeps an old gain from being counted long after its USDC went elsewhere, and leaves room to try again after a payment expired, which takes a day.

**Loads.** When a sweep's payment completes, add a load of the amount that reached the card with `profit_share = realized_profit / sold_proceeds`, between 0 and 1. A load that did not come from a sweep has `profit_share = 0`. So does a load from a sweep whose sell was not eligible.

**Outside money.** A `topup.completed` event that belongs to no cash-out adds a load with no profit, at the time of the event. It takes its turn in the queue like any other load, so later purchases are not credited to profit too early. Vibed may also send that event for a cash-out's own payment. A cash-out of the same amount on the same virtual card, on its way or landed in the last 10 minutes, takes one such event as its own. If that cash-out then fails, the event becomes outside money after all.

**Payer.** A load inherits its sale's profit only when the trader's own wallet paid for it. Vibed says that a payment arrived and not from whom, so Realized looks for the transfer on Solana: a confirmed transaction the wallet took part in, in which the wallet lost at least the exact payment amount in USDC and the payment address gained at least that much. One transfer pays for one cash-out. The cash-out stays `loading` while the answer is open. After 2 minutes without such a transfer, or 10 minutes without an answer from the RPC, the load is recorded as outside money.

**Loads.** In storage a load keeps `profit = amount × profit_share` in micro-dollars, never more than the sweep's realized profit.

**Purchases.** An approved purchase draws from the card's loads, oldest first. For each draw, `spent_profit += drawn × profit_share`. A purchase larger than every load pays the rest with money we never saw arrive, which adds `0`. A refund puts the money back on the same loads, newest draw first, and removes that spent profit. That unseen money goes back first. A decline changes nothing.

**Refunds.** A refund that names a purchase we know reverses that purchase. Any other refund goes to the first of these that exists:

1. the purchase at the same merchant with exactly that amount still outstanding, if there is only one
2. a purchase at the same merchant with room for it
3. any purchase with room for it
4. any purchase, and then the next one, until the refund is used up

When several purchases fit the same line, the refund goes to the one that gives back the most credit, then to the newest. So a wrong choice between them never leaves a trader with too much score. The credit is worked out, not read from the profit share, because unseen money goes back first. `card_transactions.refund_match` says `reference` or `inferred`. Rows from before this rule may still say `newest_purchase`.

**Late rows.** Every new load, purchase or refund replays the virtual card's whole ledger in the order things happened, not the order we heard of them. So a purchase found late lands in its own week and draws what it would have drawn on time, and a refund that arrives before its purchase still takes the credit back. A load's time is when we recorded it, which can be some minutes after the money was there. So a purchase may draw from a load recorded up to 15 minutes after it. A load recorded later than that does not pay for it, which can only give too little credit.

**Leaderboard.** A trader's score is the sum of `spent_profit` over their purchases, for the week and for all time. The week starts on Monday at 00:00 UTC and a purchase belongs to the week it happened in. A refund lowers the score of the week of its purchase. Ties go to the trader whose first counted purchase is older. A trader with a private profile is ranked without a name.

**A sent trade.** Once the wallet has signed and the trade was sent, only a refusal means it did not happen. When the wallet signature can be extracted, the server records it before submission. Otherwise it needs the signature in the submission response. A lost response in that fallback path requires independent verification. If the answer is late or lost, Realized follows the signature inside the signed transaction until the network confirms it or three minutes pass. A cash-out can't be signed again or cancelled in that time.

**Weekly recap.** The leaderboard's numbers for one trader and one finished or running week. Its tokens come only from receipts the trader shared.

**Receipt.** A purchase is "paid by" the token of the sweep behind the largest draw. When outside money is the largest draw, the receipt names no token. The gain shown is that sweep's sell price over its average cost. It is rounded down to two decimals.

## Sweep states

```mermaid
stateDiagram-v2
    [*] --> quoted
    [*] --> sold : sale from the trade page
    quoted --> abandoned : abandon
    quoted --> sold : sell_confirmed
    sold --> kept : keep
    sold --> paying : payment_created
    paying --> loading : transfer_confirmed
    paying --> loaded : payment_completed
    loading --> loaded : payment_completed
    paying --> expired : payment_expired
    paying --> underpaid : payment_underpaid
    loading --> underpaid : payment_underpaid
    paying --> failed : payment_failed
    loading --> failed : payment_failed
    loaded --> failed : card_cancelled
```

[Transition table](../src/domain/sweep-state.ts) · [State machine tests](../tests/domain/state-machines.test.ts)

A completion can arrive while the browser still shows `paying`. Both the webhook and the poll use [the same transition handler](../src/server/webhook.ts). It locks the sweep and creates a load only when the state moves. A unique sweep ID on the load protects against duplicate credit.

- Every transition is a single database update guarded by the current state, so a retry or a duplicate webhook lands in the same end state.
- A cash-out from an earlier sale starts at `sold`. One `INSERT` reads the trade, checks it and copies its numbers. The unique index `sweeps_one_per_sale` decides when two requests race, and the statement names that index, so it fails when the index is missing.
- A sale is free again when its cash-out ended `kept` or `expired`. No payment was recorded in either, and nothing leaves those states, so a payment that arrives late on the old cash-out creates no load. An expired cash-out that had taken a top-up event as its own keeps the sale. Every other state holds the sale for good, because money moved or may have moved. A sale made inside a cash-out can't start another one.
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
- The tick also settles trades the chain confirmed late, polls open payments and cards waiting to switch on, closes cash-outs nobody came back to, and finds purchases and refunds whose webhook got lost. Its last step refreshes the token list that pages show. Each step runs even if another fails.
- "Copy exits" copies a public trader's rule shapes (trigger multiple and share) onto the follower's own positions. It never copies amounts or entries.

## Sign-in

Sign-In With Solana: the server issues a one-time nonce, the wallet signs the message, the server checks the signature and sets an HTTP-only session cookie. All money routes need the session and check that the wallet in the request is the session's wallet.

## Webhooks

`POST /api/webhooks/vibed` reads the raw body, checks `X-Vibed-Signature` in constant time, rejects test events unless the Vibed key is a `vbd_test_` key, inserts the event id into `webhook_events`, and only then applies it. An event id seen before returns `200` and does nothing. The id and the changes commit in one transaction, so an event that fails to apply is stored nowhere and Vibed's retry applies it.

A cash-out's load is created on `payment.completed` once the payer is known. When it is not known yet, the event is stored, the cash-out moves to `loading` and the tick finishes it. A `topup.completed` that belongs to no cash-out adds outside money. The network is always read before the database transaction opens. A pending charge and a top-up credit are not stored as transactions. `card.otp` is acknowledged and its code is stored nowhere. An event for a card or payment that is not ours returns `200`.

## Limits and safe answers

- Sign-in: 20 requests in 15 minutes for one address. Market reads: 120 a minute for one address. Trades, cash-outs, rules and card actions: 60 a minute for one trader. Telegram tests: 5 in 15 minutes for one trader. Sandbox runs: 10 a day for one address. `RATE_LIMIT_SCALE` multiplies all of them.
- The address is Cloudflare's `CF-Connecting-IP`. Behind anything else, every visitor shares one count.
- A request body stops at 64 KB. No API answer is cached.
- Logs carry the names and codes of errors. Text from Vibed, a parser or the database is dropped or masked, because it can repeat a card number or a key.
- A real server refuses to start with a missing or short secret, or an `NEXT_PUBLIC_APP_URL` that is not https.

## The token list

The terminal's token list takes 2 to 4 seconds and sometimes fails. The tick stores it every minute, and so does any page read that reaches the terminal. A page answers with the stored list when it is under 2 minutes old. Otherwise it asks the terminal, waits at most 2.5 seconds, and falls back to the stored list marked `stale`. After an hour the stored list is not used. Pages always print the time of the prices.

Only `/api/tokens` and the strip on the home page read it. Quotes, exit rules, liquidity eligibility and settlement always ask the terminal or the chain, and `/api/status` reports the live feed.

## Test Cards key

With a `vbd_test_` key and real systems, `/api/config` says `sandbox: true`. Trading is real then, and a virtual card is not. The virtual card and cash-out pages carry a notice, the server refuses to create a payment, and no answer carries a payment address. Selling and keeping the USDC still works. The local demo on the fakes is not affected.

## Sandbox runs

`/try` lets a visitor without a wallet watch the Cards API work. The trade is a sample: 100 USD of cost sold for 200. Then the server orders an online virtual card with `POST /payments`, the sandbox plays the customer who pays, and a sandbox purchase follows. The same webhook route checks the signature and hands the event to [the run](../src/server/sandbox-run.ts) before any other rule sees it. The credit comes from the amounts in those events and the ledger code above. The refund step is computed, because the sandbox has no route that makes one, and the page says so.

`ordering → ordered → paying → loaded → buying → bought`, or `failed` when Vibed refuses the order, ends the payment or cannot issue the virtual card.

- Every press moves the run only from the state before it, so a second press does nothing. After a clear refusal the step can be pressed again. After a lost answer the run waits for its event.
- A purchase completes only through its webhook. A load without news for 8 seconds is read from `GET /payments/{id}`, as for a real cash-out.
- Runs have their own tables. No score, receipt, usage report or tick reads them. The page shows one number: how many runs completed, called sandbox runs.
- One address can start 10 runs a day, and everyone together 200. A run needs no test credit of ours, because its payment brings the money.
- It exists only on a test key or the fakes. On a live key the routes answer 404.

## Token gate

When `TOKEN_MINT` is set, wallets holding at least `TOKEN_MIN_HOLD` unlock more than two exit rules and a holder mark on their profile. When it is unset, everyone has everything. The balance is read from the chain when it is needed and is not stored. A failed balance read returns zero. Set a positive threshold in base units before enabling the gate. A missing, malformed or zero threshold keeps everyone on the free tier while the mint is configured. Rules that are cancelled or done don't count towards the two.

## Failure and recovery

| Boundary | Behavior and recovery | Regression coverage |
| --- | --- | --- |
| Token list | A failed live read answers with the last good list, its time and a `stale` flag. Each failed attempt logs the route, the status or timeout, and how long it took. | [Market snapshot](../tests/server/market.test.ts) |
| Payer lookup | An RPC outage leaves the cash-out in `loading` for up to 10 minutes. After that the load carries no profit. Check the RPC, then the wallet's transfers, before correcting a load by hand. | [Webhook tests](../tests/server/webhook.test.ts) |
| Public market read | A transient 502, 503 or 504 can trigger one retry unless the provider specifies a delay. The retry policy excludes trades and payments. Check provider credentials, quota and wire format before assuming there are no trades. | [Market routes](../tests/server/market-routes.test.ts) |
| Lost submit response | Recheck the tracked signature on Solana. After three minutes pending, settlement can mark it unconfirmed. Check the chain before asking for another signature. | [Lost answers](../tests/server/lost-answers.test.ts) |
| Concurrent scheduler runs | Each tick checks pending signatures, open payments and activating virtual cards in batches of up to 100 per category. A failure in one step leaves the other steps running. Inspect the error names in the tick result. | [Overlap](../tests/server/overlap.test.ts) |
| Webhook delivery | An invalid signature returns 401. A malformed signed event or test event in live mode returns 400. Successful duplicates return 200. A failed transaction rolls back its event ID so delivery can be retried. | [Webhook tests](../tests/server/webhook.test.ts) |
| Missing purchase | Each tick reads the history of up to 5 switched-on virtual cards, the longest unread first, and starts no new read after 20 seconds. It stores final rows with a date under the history row's id, the same id the webhook uses, so each counts once. With more than 10 virtual cards, one is read every few minutes. A failed read sends that virtual card to the back of the line and the rest go on. A `429` ends the step until the next minute. A credit is stored only when it names a purchase or has a purchase's merchant. Tested on the fake, not yet on Vibed. | [Recovery tests](../tests/server/recover.test.ts), [unconfirmed provider assumptions](VIBED.md#unknowns) |
| Sensitive data | Preserve status, operation and non-sensitive references when investigating errors. Exclude payloads, credentials, verification codes and virtual card links. | [Leak checks](../tests/server/leaks.test.ts) |

The [release probe](../scripts/check-deployment.mjs) reads public pages and endpoints, including anonymous denials on protected routes. It cannot verify signing, private balances, webhook delivery or scheduler health. Validate those separately using [the deployment runbook](DEPLOY.md).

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
