<div align="center">

<img src="docs/media/hero.webp" alt="The Realized home page: a crumpled paper gain beside a black virtual card in moving blue light, under the words Paper gains don't count" />

# Realized

**Paper gains don't count.**

A Solana trading app where a profit reaches the leaderboard only after you spend it with a virtual card.

[**Open the app**](https://realized.adoranto737.workers.dev) · [**Watch the film, 93 seconds**](https://youtu.be/EUwrqubKqHM) · [**Run a sandbox card, no wallet**](https://realized.adoranto737.workers.dev/try) · [**Replay a receipt**](https://realized.adoranto737.workers.dev/replay) · [Judge's guide](JUDGES.md) · [Architecture](docs/ARCHITECTURE.md)

Built for the [Vibed Hackathon](https://vibed.cards/hackathon) · **Social trading** and **Cards**

</div>

---

## The film

<div align="center">

<a href="https://youtu.be/EUwrqubKqHM"><img src="docs/media/film.webp" width="820" alt="Watch the film on YouTube: a crumpled paper gain of $1,240 is crossed out, a bowl of noodles counts for $15, under the words Only one counts" /></a>

[**Watch on YouTube**](https://youtu.be/EUwrqubKqHM) · [Watch on the site, with captions](https://realized.adoranto737.workers.dev/film) · 93 seconds

</div>

| Time | What it shows |
|---|---|
| [0:00](https://youtu.be/EUwrqubKqHM?t=0) | One wallet, one new coin, and how that usually ends |
| [0:28](https://youtu.be/EUwrqubKqHM?t=28) | Trade, set the exit, get the alert, sign the sale, load the virtual card |
| [0:41](https://youtu.be/EUwrqubKqHM?t=41) | Why a $30 dinner counts for $15, and what mixed money, a loss and a refund do to it |
| [0:59](https://youtu.be/EUwrqubKqHM?t=59) | Receipts, the leaderboard and copying someone's exits |
| [1:05](https://youtu.be/EUwrqubKqHM?t=65) | The run on Vibed's sandbox, recorded from the public site |
| [1:13](https://youtu.be/EUwrqubKqHM?t=73) | How Vibed's Terminal, Solana, Vibed's Cards API and one ledger fit together |

The market and the traders in the film are simulated. The virtual card run is real sandbox footage with test money and the waits cut.

## The five judging points

The hackathon page says: "Judges look at real users and usage, product quality, how deeply you use Vibed, your use of Solana and originality."

| Judging point | The short answer | Check it yourself |
|---|---|---|
| [**Real users and usage**](#real-users-and-usage) | The app is live and open to anyone. It has no outside users yet, and nothing on the board is seeded | [`/leaderboard`](https://realized.adoranto737.workers.dev/leaderboard) |
| [**Product quality**](#product-quality) | The whole journey is built, and a cash-out picks up again after a closed browser. 672 unit tests and 90 page tests pass | [`/status`](https://realized.adoranto737.workers.dev/status) · [saved test output](docs/evidence/tests.txt) |
| [**How deeply it uses Vibed**](#how-deeply-it-uses-vibed) | Two white-labels joined into one number: the Terminal says how a profit was made, the Cards API says where it went. Signed webhooks drive the ledger | [`/try`](https://realized.adoranto737.workers.dev/try), a virtual card on Vibed's sandbox, no wallet |
| [**Use of Solana**](#use-of-solana) | The wallet signs in and signs every trade. Profit is read from confirmed balance changes on chain, and so is who paid for a load | [`src/adapters/chain`](src/adapters/chain) · [its tests](tests/chain/rpc.test.ts) |
| [**Originality**](#originality) | It ranks profit that was spent, not profit on a screen. A refund takes the score back | [`/replay`](https://realized.adoranto737.workers.dev/replay#gain-4), the same purchase paid by a winning trade, a losing trade and mixed money |

**Entry rules.** Uses two Vibed white-labels, the trading terminal and the Cards API. Built during the hackathon: the first commit is from 27 December 2026. Trades on Solana and pays in USDC. The product always says "virtual card". What is not proven yet is [listed in one table](#what-is-proven-and-what-is-not).

## The problem

On 10 June 2026 one wallet bought a new coin on Solana. Half an hour later it was up about $4. An hour after that it went back in, and it ended down about $13. [Bitquery traced it](https://bitquery.io/investigations/solana-memecoin-traders-lose-money), and that wallet is the normal case:

| What the data says | Source |
|---|---|
| **74%** of about 2.9 million ordinary wallets that bought new Solana memecoins had less SOL two weeks later. Together they lost **$269M** over ten weeks of launches. | [Bitquery, 15 October 2026](https://bitquery.io/investigations/solana-memecoin-traders-lose-money) |
| Counted differently, **73%** of Pump.fun traders were in profit in April 2026. How you count decides who is winning. | [CoinGecko, 7 May 2026](https://www.coingecko.com/research/publications/pump-fun-traders-are-making-a-comeback) |
| Stablecoin cards moved **$1.48B** in November 2026 across about 414,000 addresses. | [Paymentscan](https://paymentscan.xyz/cards) |

Trading apps rank the first number a trader sees, the gain on the screen. People then hold on to protect that number. Money that left the market and paid for something is not on those boards, although spending it is now easy.

**Realized ranks that instead.** A screenshot scores nothing. Dinner does.

## How it works

You buy a token for **$100** and sell it for **$200**. You load **$80** on a virtual card and spend **$30** on dinner. Half of that money was profit, so **$15** counts. Get a refund, and the $15 comes off the board.

<table>
<tr>
<td width="50%"><img src="docs/media/token.webp" alt="Token page with candles, volume, averages and an order form" /><br /><b>1. Trade.</b> Buy and sell through the Vibed Terminal. Your wallet signs. The fee is shown first.</td>
<td width="50%"><img src="docs/media/rules.webp" alt="Exit rules page with templates and a rule that has fired" /><br /><b>2. Decide the exit early.</b> Pick a multiple and a share. When the price gets there you get an alert, and selling is still your signature.</td>
</tr>
<tr>
<td><img src="docs/media/card.webp" alt="Virtual card page with balance, details and freeze button" /><br /><b>3. Load the virtual card.</b> The sale's USDC orders or tops up a Vibed virtual card. A sale you already made on the trade page works too. Each load remembers the sale behind it. The public site does this on Vibed's sandbox for now.</td>
<td><img src="docs/media/receipts.webp" alt="A white till receipt: spent 30.00, paid by WIF, profit spent" /><br /><b>4. Spend it.</b> The purchase prints a receipt that names the trade that paid for it.</td>
</tr>
<tr>
<td><img src="docs/media/leaderboard.webp" alt="Weekly leaderboard ranked by profit spent" /><br /><b>5. Climb.</b> The weekly board ranks profit spent. Balances, wallets and shop names stay private.</td>
<td><img src="docs/media/profile.webp" alt="Public trader profile with shared receipts and a button to copy exit rules" /><br /><b>6. Copy the exits.</b> Follow how someone takes profit, not what they bought. The rule is rebuilt on your own cost.</td>
</tr>
</table>

## Try it now

| You have | Do this | What you see |
|---|---|---|
| **No wallet** | Open [`/try`](https://realized.adoranto737.workers.dev/try) | A real virtual card on Vibed's sandbox: ordered, loaded with $80 and spent. Each signed webhook from Vibed shows as it arrives. The last step, a refund, is worked out by our own ledger |
| **One minute** | Open [`/replay`](https://realized.adoranto737.workers.dev/replay#gain-4) | The same purchase paid by a winning trade, a losing trade and mixed money, with a duplicate event and a refund |
| **A Solana wallet** | Open [`/trade`](https://realized.adoranto737.workers.dev/trade) | Live prices, and real swaps that your wallet signs. [None is recorded yet](#what-is-proven-and-what-is-not) |
| **Node 22** | `npm ci && cp .env.example .env.local && npm run dev` | The whole journey with simulated money. No key needed |

<img src="docs/media/try.webp" alt="The sandbox run: a sample trade, a virtual card order, a payment and a purchase, with verified webhooks beside it" />

---

# For the judges

One section for each judging point, in the page's order. Every claim names the code and a way to check it.

## Real users and usage

**On 31 December 2026 (UTC) the app has no outside users yet**, and the leaderboard shows that. The production database holds one signed-in wallet and no trades, counted that day. The runs counted on `/try` are tests and count nowhere else.

What is ready for users, and what will measure them:

| Claim | Code | Check |
|---|---|---|
| Anyone can use the card flow without a wallet or money | [`src/app/try`](src/app/try) | [`/try`](https://realized.adoranto737.workers.dev/try) shows its own count of finished runs |
| Real use is counted from settled trades, completed loads and purchases after refunds | [`scripts/usage.sql`](scripts/usage.sql) | Run it on the production database |
| The public numbers come from the ledger | [`src/server/leaderboard.ts`](src/server/leaderboard.ts) | [`/api/leaderboard`](https://realized.adoranto737.workers.dev/api/leaderboard) |

Sharing is part of the product, so each use can bring the next one: receipts with a preview image, weekly recaps, and exit rules that a visitor can copy.

## Product quality

| Claim | Code | Check |
|---|---|---|
| A trade is done when Solana confirms it, never when a button was pressed | [`src/server/trading.ts`](src/server/trading.ts) | [`cash-out.e2e.ts`](e2e/cash-out.e2e.ts): "a lost answer is not called a sale that failed" |
| A cash-out picks up where it was after a closed browser | [`src/server/cashout.ts`](src/server/cashout.ts) | [`cashout.test.ts`](tests/server/cashout.test.ts) |
| A slow price feed shows the last good prices with their time | [`src/server/market.ts`](src/server/market.ts) | "Prices as of" on [`/trade`](https://realized.adoranto737.workers.dev/trade) |
| No random history of loads, purchases and refunds creates profit | [`src/domain/attribution.ts`](src/domain/attribution.ts) | [`attribution.test.ts`](tests/domain/attribution.test.ts), 300 histories |
| Card numbers and codes never reach the database or a log | [`src/app/card`](src/app/card) | A test plants fake ones and searches every table and log line |
| It works on a phone, with a keyboard and with less motion | [`e2e`](e2e) | 90 page tests at two sizes with axe. Text contrast was measured on rendered pixels, because axe cannot judge text on a gradient |
| The state of every service is public | [`src/server/status.ts`](src/server/status.ts) | [`/status`](https://realized.adoranto737.workers.dev/status) |

`npm run check` runs lint, types, the unit tests and the production build, and `npm run e2e` runs the page tests. The last output of both is saved in [`docs/evidence/tests.txt`](docs/evidence/tests.txt), and a check of the live site in [`docs/evidence/live-site.txt`](docs/evidence/live-site.txt).

## How deeply it uses Vibed

Realized joins Vibed's two products. The Terminal knows how a profit was made. The Cards API knows where it went. **The receipt needs both.**

| Vibed | What Realized does with it | Code |
|---|---|---|
| Terminal: list, search, candles, trades, holders | The market and token pages. Liquidity also decides whether a profit may count | [`terminal-http.ts`](src/adapters/vibed/terminal-http.ts) |
| Terminal: quote, build, submit | Every buy and sell | [`trading.ts`](src/server/trading.ts) |
| Cards: payments and pricing | Orders the first virtual card and tops it up, straight from a sale | [`cashout.ts`](src/server/cashout.ts) |
| Cards: details, codes, freeze, wallet link | The virtual card page. Sensitive parts go to the owner and nowhere else | [`src/app/card`](src/app/card) |
| Webhooks | Signature checked, stored once, applied in one transaction. A check every minute also finds payments, new virtual cards, purchases whose webhook got lost, and refunds that can be matched to a purchase | [`webhook.ts`](src/server/webhook.ts) · [`tick.ts`](src/server/tick.ts) |
| Sandbox | A public run of the real test system, not a mock | [`src/app/try`](src/app/try) |

<details>
<summary><b>Every Vibed route the product calls</b></summary>

| Product | Route | Where it shows |
|---|---|---|
| Terminal | `GET /terminal/config` | Our brand, our fee and the hosted link |
| Terminal | `GET /terminal/tokens`, `/terminal/search` | The market page and search |
| Terminal | `GET /terminal/tokens/{mint}` | Prices for exit rules, liquidity for scoring |
| Terminal | `GET /terminal/tokens/{mint}/candles`, `/trades`, `/holders` | The token page |
| Terminal | `POST /terminal/quote`, `/build`, `/submit` | Every buy and sell |
| Cards | `GET /pricing` | The price shown before an order or a load |
| Cards | `POST /payments`, `GET /payments/{id}` | Ordering a virtual card and loading it |
| Cards | `GET /cards/{id}`, `/cards/{id}/transactions`, `/cards/{id}/codes` | Balance, details, purchases and 3-D Secure codes |
| Cards | `POST /cards/{id}/wallet-code`, `/freeze`, `/unfreeze` | Apple Pay and Google Pay link, freeze button |
| Cards | `GET /balance` | The public status page |
| Sandbox | `POST /sandbox/payments/{id}/pay`, `/sandbox/cards/{id}/transactions` | The run on `/try` |

The callers are [`terminal-http.ts`](src/adapters/vibed/terminal-http.ts) and [`cards-http.ts`](src/adapters/vibed/cards-http.ts).

</details>

What we learned from the real API, including what its reference does not say, is in [`docs/VIBED.md`](docs/VIBED.md).

## Use of Solana

| Claim | Code | Check |
|---|---|---|
| Sign-in is a message signed by the wallet. No email, no password | [`auth.ts`](src/server/auth.ts) | [`wallets.e2e.ts`](e2e/wallets.e2e.ts) |
| Profit comes from confirmed balance changes on chain, not from the quote | [`src/adapters/chain`](src/adapters/chain) | [`rpc.test.ts`](tests/chain/rpc.test.ts) |
| A load keeps its profit only when your own wallet sent the USDC. Money from anyone else counts as zero profit | [`payer.ts`](src/server/payer.ts) | [`webhook.test.ts`](tests/server/webhook.test.ts) |
| You can pay from a phone with Solana Pay | [`src/app/cash-out`](src/app/cash-out) | [`cash-out.e2e.ts`](e2e/cash-out.e2e.ts) |
| A project token can unlock more exit rules for its holders | [`gate.ts`](src/server/gate.ts) | Off until a mint is set |

Realized never holds a key or a balance. The wallet signs every trade and every transfer.

## Originality

Other boards rank gains, volume or streaks. This one ranks **profit that was spent**, which changes what a trader is rewarded for:

- **A receipt with a source.** A coffee knows which token paid for it.
- **A score that goes down.** A refund takes its credit back, in the week of the purchase.
- **Copy the exit, not the entry.** Copy trading copies what someone bought. Here you copy how they take money out.
- **Outside money scores zero.** So do unknown cost, losses and thin markets. A trader who buys from their own shop is not detected yet.

---

## How the number is computed

| Event | Example | Score |
|---|---|---:|
| Confirmed buy | $100 including fees | $0 |
| Confirmed sale | $200 received, so half of it is profit | $0 |
| Load | $80 loaded, $40 of it profit | $0 |
| Purchase | $30 × 50% | **$15** |
| Full refund | The $15 leaves the week it was earned | **$0** |

The oldest load is spent first, and one purchase can span several loads. Amounts are integers in millionths of a dollar and round down. [A test](tests/domain/readme.test.ts) checks this table. [All rules](docs/ARCHITECTURE.md#the-number).

<img src="docs/media/replay.webp" alt="The replay page stepping through a purchase, a duplicate event and a refund" />

## Architecture

```mermaid
flowchart LR
  W["Your wallet"] -->|signs every trade| A["Realized on Cloudflare Workers"]
  A -->|quote, build, submit| T["Vibed Terminal API"]
  T --> S["Solana"]
  S -->|confirmed balance changes| L["One ledger"]
  A -->|payments, cards| V["Vibed Cards API"]
  V -->|signed webhooks| L
  L --> D[("Neon Postgres")]
  D --> R["Receipts and leaderboard"]
  C["Every minute"] -->|late trades, payments, exit rules| A
  classDef core fill:#2a5cff,stroke:#86bbff,color:#ffffff
  class A,L core
```

Outside systems sit behind [ports](src/ports), and each has a simulator. The demo, the tests and production run the same rules. Next.js 16, React 19, TypeScript, three.js, GSAP and TradingView Lightweight Charts. [Full description](docs/ARCHITECTURE.md) · [Design system](docs/DESIGN.md).

```
src/domain     money rules: cost basis, attribution, states. No I/O
src/server     what the app does: trades, cash-outs, webhooks, the minute check
src/adapters   Vibed, Solana, Postgres, Telegram, and a fake of each
src/app        pages and routes
migrations     the database, one file per change
```

## What is proven and what is not

| | Status on 31 December 2026 (UTC) |
|---|---|
| Live prices, Solana, the database and both Vibed keys | Answering on the public site. [Output of a check](docs/evidence/live-site.txt) |
| Sign-in, exit rules, the minute check | Deployed on the public site and covered by tests |
| Virtual card order, load, purchase and signed webhooks | Verified on Vibed's sandbox from the public site: five signed events, $30 spent, $15.00 credited. [Output of a run](docs/evidence/sandbox-run.txt). Open `/try` or run `node scripts/check-sandbox-run.mjs` to repeat it |
| A purchase with a real virtual card | Not done. It needs a live Cards key |
| A real swap signed on the public site | Not recorded yet |
| How Vibed reports a refund | The format is not documented. [Our reading](docs/VIBED.md#unknowns) is marked as a guess |
| A purchase whose webhook never arrives | Found by the minute check in the virtual card's history and counted once, in its own week. [Tested](tests/server/recover.test.ts) on our copy of Vibed's API, not yet against Vibed |
| Card payments on the public site | Off on purpose. The site has a test key, and nobody should send real USDC for a test card |

Realized gives no investment advice and promises no profit.

## Run it and check it

```bash
git clone https://github.com/LSUDOKO/realized.git && cd realized
npm ci && cp .env.example .env.local
npm run dev                  # localhost:3000, simulated money, no keys
npm run check                # lint, types, unit tests, build
npx playwright install chromium && npm run e2e
node scripts/check-deployment.mjs   # read-only checks of the live site
```

In the demo, **Open demo desk** adds USDC, moves the clock and runs the minute check. [`journey.e2e.ts`](e2e/journey.e2e.ts) is the whole path from an empty wallet to the leaderboard. To deploy your own, follow [`docs/DEPLOY.md`](docs/DEPLOY.md).

[Failure and recovery](docs/ARCHITECTURE.md#failure-and-recovery) · [Product plan](PLAN.md) · [History](docs/TASKS.md) · [Contributor guide](AGENTS.md) · [Third-party skill licences](.claude/licenses/)
