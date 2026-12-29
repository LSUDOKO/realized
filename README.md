# Realized

**Paper gains don't count.** Realized is a Solana trading app where profit counts only once it is spent.

You sell part of a winning position. The USDC loads a virtual card. Each purchase with the card prints a receipt that names the trade that paid for it. The leaderboard ranks traders by the profit they spent, not by what their screen says.

![Realized trading and spending in demo mode](docs/screenshots/overview.webp)

Built for the [Vibed Hackathon](https://vibed.cards/hackathon) on Vibed's Terminal API and Cards API. Judges can start with [JUDGES.md](JUDGES.md).

**Try the score calculator** on the home page without connecting a wallet. Set the original cost to $100 and the purchase to $30. See $15 count toward the leaderboard, then refund the purchase to reverse it.

![The score calculator](docs/screenshots/calculator.webp)

## Market and chart

The local demo uses simulated markets, money and virtual cards. The production adapters require separate configuration. See [the owner checklist](docs/OWNER.md) before using real funds.

[Market overview](docs/screenshots/market.webp) · [Price chart](docs/screenshots/chart.webp) · [Phone layout](docs/screenshots/mobile.webp)

## Run it

You need Node 22 or newer. No key, no account and no wallet.

```bash
npm ci
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000. Everything lives in memory, so a restart starts over.

### Try the whole path in two minutes

1. Press **Connect demo wallet**.
2. Press **Open demo desk**, then **Add 1,000 USDC**. Close the desk.
3. Open **Trade**, pick **WIF** and buy for 200.
4. On the same page, press **Double it**. The demo price doubles.
5. Open **Cash out**, press **50%**, then **Sell and go to step 2**.
6. Enter `+14155550100` and an amount to load of 100. Press **Create the payment**, then **Pay from the demo wallet**.
7. Open **Virtual card**. Open the demo desk and press **Clock +1 minute** to switch the card on.
8. Under the virtual card, enter a shop and 40, and press **Buy**.
9. Open **Receipts**. The receipt shows how much of the 40 was profit and which trade paid for it.

To have the app watch the price for you, save an exit rule under **Rules** before step 4. When it fires, you still sign the sale yourself.

## How the number is computed

The leaderboard shows one number: **profit you spent**. Code computes it from three facts that a trader can't type in.

| Step | Fact | Example |
|---|---|---|
| Buy | What the chain says you paid | You buy a token for 100.00 |
| Sell | What the chain says you got, minus the average cost of the tokens sold | You sell all of it for 200.00: 100.00 is profit |
| Load | How much of the sale reached the virtual card, and which part of it was profit | You load 80.00: half of every dollar is profit, so 40.00 |
| Spend | What Vibed says you bought | You spend 30.00: **15.00 counts** |

- Money leaves the virtual card oldest load first. Every load remembers its own share of profit.
- A refund takes its profit back out.
- A loss counts as zero.
- Tokens bought elsewhere have no known cost, so they add zero.
- A token needs at least 50,000 USD of liquidity when you sell it. This limits scoring from thin pools.
- Rounding never adds profit. Amounts are whole millionths of a dollar, never floating point.

The full rules are in ["The number"](docs/ARCHITECTURE.md#the-number). `tests/domain/readme.test.ts` runs the example above.

## What Realized never does

- It never holds your keys or your funds. Your wallet signs every trade and every transfer.
- It never stores or logs the number of a virtual card, its CVV, its expiry or a code. They pass through to its owner.
- It never sells by itself. An exit rule tells you the moment has come.
- It gives no investment advice.

## Check it

```bash
npm run check    # lint, types, tests, production build
npm run e2e      # page tests in a real browser, desktop and phone (once: npx playwright install chromium)
```

## Where things are

| Read | For |
|---|---|
| [JUDGES.md](JUDGES.md) | How the project meets each judging point |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it is built |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Putting it online with Cloudflare Workers and Neon |
| [docs/VIBED.md](docs/VIBED.md) | Notes on the Vibed APIs, and what we could not confirm |
| [docs/DESIGN.md](docs/DESIGN.md) | How the pages look and why |
| [PLAN.md](PLAN.md) | The idea, the scope and the risks |
| [docs/TASKS.md](docs/TASKS.md), [docs/OWNER.md](docs/OWNER.md) | What was built, and what is left for the owner |
| [AGENTS.md](AGENTS.md) | Rules for coding agents |

The skills in `.claude/skills/` are copies of other people's work. Their licences are in `.claude/licenses/`.
