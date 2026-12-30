<div align="center">
  <img src="src/app/icon.svg" width="66" height="66" alt="" />
  <h1>Realized</h1>
  <p><strong>Paper gains don’t count.</strong></p>
  <p>Trade on Solana. Load a virtual card. See which trade paid for dinner.</p>
  <p>
    <a href="#see-what-counts">Try the calculator</a> ·
    <a href="#run-it">Run the demo</a> ·
    <a href="JUDGES.md">Judge’s guide</a> ·
    <a href="docs/ARCHITECTURE.md">Architecture</a> ·
    <a href="docs/DEPLOY.md">Deployment</a>
  </p>
</div>

![Realized home page in the simulated Solana trading demo](docs/screenshots/home-demo.gif)

A trader buys for **$100**, sells for **$200** and puts **$80** on a virtual card. Dinner costs **$30**. Half of that purchase came from profit, so the trader earns **$15** on the leaderboard. A full refund brings that score back to **$0**.

Realized connects a confirmed Solana sale to a Vibed virtual card purchase. A private receipt shows the trade behind the purchase. A trader can share that receipt, publish a weekly recap or let a follower copy an exit rule.

Built for the [Vibed Hackathon](https://vibed.cards/hackathon) in **Social trading** and **Cards**. [Static overview](docs/screenshots/overview.webp) · [Phone layout](docs/screenshots/mobile.webp)

> [!IMPORTANT]
> The recordings use simulated prices, traders, money and purchases. Try the [public calculator](https://realized.adoranto737.workers.dev/#calculator) or [receipt replay](https://realized.adoranto737.workers.dev/replay) without connecting a wallet. Use the local demo for the complete simulated journey. A working calculator proves the local arithmetic only. Production activity, token details and a real purchase receipt require separate evidence in [JUDGES.md](JUDGES.md).

## See what counts

Open **Try the score calculator** on the home page. No wallet, signature or server write is involved. Move **Original cost** to $200 and the same dinner scores zero. Set the cost back to $100, then check **Refund this purchase** to see the credit reverse.

![Changing cost, spending and refund status in the Realized calculator](docs/screenshots/calculator-demo.gif)

[Static calculator](docs/screenshots/calculator.webp) · [Calculator code](src/ui/profit-preview.tsx) · [Calculator tests](tests/profit-preview.test.ts)

### Replay the ledger

Open [the local replay](http://localhost:3000/replay) after starting the demo. Compare a gain with a loss, then choose mixed funding to see a purchase span multiple loads. Replay a duplicate event and check that it leaves the total unchanged. Apply a partial refund, then share a link to that exact step.

![Replaying simulated purchases and refunds in the ledger](docs/screenshots/replay-demo.gif)

| Replay a $30 train ticket | At purchase | Duplicate delivery | After a $10 refund | Full refund |
| --- | ---: | ---: | ---: | ---: |
| [Winning trade](https://realized.adoranto737.workers.dev/replay#gain-4) | $15 | $15 | $10 | $0 |
| [Losing trade](https://realized.adoranto737.workers.dev/replay#loss-4) | $0 | $0 | $0 | $0 |
| [Mixed funds](https://realized.adoranto737.workers.dev/replay#mixed-4) | $5 | $5 | $0 | $0 |

In the mixed case, $20 of older outside funds pays for the first part of the ticket. Only $10 comes from the sale. The refund restores that $10 first, removing all $5 of credit. The [replay tests](tests/replay.test.ts) check every row against the same ledger functions as the server.

## Run it

Use Node.js 22 or newer and npm. Start from a fresh checkout. The example environment enables a seeded demo with an in-memory database. You can leave every provider key blank.

```bash
git clone https://github.com/LSUDOKO/realized.git
cd realized
npm ci
cp .env.example .env.local
npm run dev
```

Open [localhost:3000](http://localhost:3000). Restarting the process clears changes. Set `REALIZED_DEMO_SEED=0` before starting if you want an empty leaderboard. Anyone using the same demo process shares the market and clock. Use fictional details throughout.

### Follow one trade to dinner

This is the [browser test’s journey](e2e/journey.e2e.ts). It uses a partial sale with fees, so its result differs from the calculator’s round numbers.

| Step | In the demo | What to check |
| --- | --- | --- |
| 01 · Fund | Select **Connect demo wallet**, then **Open demo desk** → **Add 1,000 USDC**. Close the desk. | The demo balance appears. |
| 02 · Buy | In **Trade**, open **WIF** and buy for 200 USDC. | **Positions** shows a holding with a cost basis. |
| 03 · Plan | In **Rules**, save a multiple of 1.5 and a share of 50%. | The rule waits for the price. |
| 04 · Trigger | Return to WIF, choose **Double it**, then **Run the tick** in the demo desk. | **Rules** shows the alert. You still own the tokens. |
| 05 · Sell | Follow **Sell and cash out WIF**. Select **Sell and go to step 2**. | The proceeds reach the demo wallet. The virtual card is still unfunded. |
| 06 · Load | Enter `+14155550100` and 100 USD. Select **Create the payment**, then **Pay from the demo wallet**. | The second approval funds the virtual card. |
| 07 · Spend | Open **Virtual card** and advance **Clock +1 minute** in the desk. Close it. Enter NIGHT NOODLES and 40, then **Buy**. | The balance falls to $60. **Receipts** shows the profit portion. |
| 08 · Share | Enable sharing on the receipt. Under **Settings**, set a handle and opt into public display. | Open the receipt, profile and weekly leaderboard in a private browser window. Compare the amounts. The merchant stays hidden by default. |

### Explore the terminal

| [Market discovery](docs/screenshots/market.webp) | [Token detail](docs/screenshots/chart.webp) |
| --- | --- |
| ![Demo market and token prices](docs/screenshots/market.webp) | ![Demo price history and trading controls](docs/screenshots/chart.webp) |
| Browse Trending, New and Stocks, save a Watchlist on this device, search a ticker and compare prices, volume and market cap. | Switch between candles, area and line. Inspect volume, moving averages, personal fills and average cost. Review the quote and fee before signing. Open a confirmed live swap on Solscan. |

### Explore the rest of the product

| For | Where to go | What you control |
| --- | --- | --- |
| Traders | **Positions** · **Rules** | Track gains, choose a preset or custom price trigger, cancel or rearm alerts and decide whether to sign. Optional Telegram notifications complement the in-app alert. |
| Virtual card owners | **Cash out** · **Virtual card** | Resume a sale, keep the USDC or load it. Use a wallet or Solana Pay QR. View details on demand, access wallet links and 3-D Secure codes, freeze or unfreeze. Vibed holds the virtual card balance. |
| Creators | **Receipts** · **Settings** | Choose which receipts to publish, whether to show a merchant and whether to reveal a handle. Share a link or preview image. |
| Followers | **Leaderboard** · public profiles | Compare weekly and all-time spent profit. Read a weekly recap. Copy the exit multiple and share to your own positions. Your wallet controls all trades. |
| Token communities | Optional holder gate | When configured, two open rules are available to everyone. Eligible holders unlock more rules and a profile mark. An empty mint disables the gate. |

## How the number is computed

| Evidence | Example | Leaderboard credit |
| --- | --- | ---: |
| Confirmed buy establishes cost | $100 including fees | $0 |
| Confirmed sale establishes profit | $200 net proceeds less $100 cost → 50% profit share | $0 |
| Completed payment establishes the load | $80 received × 50% → $40 profit available | $0 |
| Approved purchase draws from that load | $30 × 50% → $15 spent profit | **$15** |
| Full refund restores that draw | $15 removed from the original purchase week | **$0** |

Each purchase draws from the oldest available load first. A purchase can span several loads, each with its own profit share. A decline earns nothing. Losses, unknown cost and sales below the configured liquidity floor ($50,000 by default) contribute zero. Integer arithmetic rounds credits down to millionths of a dollar.

The [worked example test](tests/domain/readme.test.ts) checks the first four rows. The [ledger tests](tests/domain/attribution.test.ts) cover reversals and repeated events. Read [the accounting rules](docs/ARCHITECTURE.md#the-number) for partial sales, external balances, rounding and ties.

## Architecture

```mermaid
flowchart TB
  W["Trader · Solana wallet"] -->|Signs trades and transfers| A["Realized · Next.js routes"]
  U["Visitor · public views"] -->|Reads shared results| A
  C["Cloudflare schedule"] -->|Every minute| A
  A --> T["Vibed Terminal API"]
  A --> S["Solana RPC"]
  A --> V["Vibed Cards API"]
  V -->|Signed events| H["Webhook handler"]
  S -->|Confirmed fills| L["Cost basis and spend ledger"]
  H -->|Payments and purchases| L
  L --> D[("Postgres")]
  D -->|Receipts and rankings| A
  A -.-> N["Optional Telegram alerts"]
  classDef mint fill:#0a3029,stroke:#75efc0,color:#ebfff5
  classDef gold fill:#362a19,stroke:#e8c98e,color:#fff3d6
  class A,H,L mint
  class D,W gold
```

The browser signs locally. Realized keeps provider credentials on the server. The server records confirmed balance changes, payment status and verified events. Public views read the resulting ledger. The demo swaps each outside system for a simulator through the same [interfaces](src/ports).

**Privacy boundaries** · Realized never holds wallet keys or user funds. Virtual card numbers, expiry, CVV, sensitive links and verification codes stay out of storage and logs. The trader controls publication. Public receipts can be copied by viewers, so review the preview before sharing. Realized gives no investment advice.

[Detailed architecture](docs/ARCHITECTURE.md) · [Vibed contracts and open questions](docs/VIBED.md#unknowns) · [Design system](docs/DESIGN.md)

## Check the integrations

Open **Trade → Service status** to see the time of the most recent check, a confirmed Solana slot and separate results for market data, virtual card account access and the trade database. The [status page screenshot](docs/screenshots/service-status.webp) uses the local simulator. On a live Worker the page labels sandbox virtual card reads separately.

These are read-only provider checks. They cannot prove swap execution, payment settlement, webhook delivery or user adoption. See the [release checks](docs/DEPLOY.md#service-checks) and [privacy tests](tests/server/status.test.ts).

## When something goes wrong

| Symptom | Next step |
| --- | --- |
| No demo controls | Check `REALIZED_FAKES=1` in the local environment and restart. A production Worker should have no demo controls. |
| Prices or candles disappear | Check the release probe and provider access. Verify the terminal key, quota and response shape. A missing price is unknown. |
| A signed sale is pending | Keep the signature. Let reconciliation check Solana. Verify the result before signing again, even after a timeout. |
| The browser closed after a sale | Return to **Cash out**. Check the saved state before paying. USDC stays in your wallet until you authorize the transfer. |
| A payment expired, failed or was underpaid | Check its status and transaction history. Preserve the payment ID for support. Avoid sending a duplicate transfer. |
| Virtual card is activating | Wait for the provider or advance the demo clock. A completed load and activation are separate events. |
| Purchase missing from receipts | Confirm that the signed purchase event reached the webhook. Payment polling cannot recreate a missing purchase. |
| Purchase visible but score unchanged | Check cost, liquidity, load order and refunds. A declined transaction adds nothing. |
| Telegram alert missing | Check **Rules** and the saved chat. An alert failure cannot trigger a sale. |

See the [failure and recovery guide](docs/ARCHITECTURE.md#failure-and-recovery) for status codes, retries and tests.

## Check it

```bash
npm run check
npx playwright install chromium
npm run e2e
```

| Verification | Scope |
| --- | --- |
| `npm run check` | Biome, Next.js route types, TypeScript, Vitest and the production Next.js build |
| `npm run e2e -- journey.e2e.ts` | The dinner walkthrough in desktop and phone Chromium |
| `npm run e2e` | Browser suite on a fresh simulated server at port 3200, including axe accessibility checks |
| `npm run worker:build` | Separate vinext build for Cloudflare Workers |
| `node scripts/check-deployment.mjs` | Read-only checks against the configured Worker. Pass `http://localhost:3000` to check a running local demo instead. |

The [virtual card contract suite](tests/vibed/cards.contract.test.ts) runs against a fake by default. A `vbd_test_` key in the test process also runs sandbox operations that create test data. Keep production credentials out of tests. A green local build alone cannot establish live settlement or adoption.

## Deployment and evidence

1. **Demo** · Run one Node process with the simulated environment. In-memory state is process-local. See [public demo instructions](docs/DEPLOY.md#a-public-demo-on-the-fakes).
2. **Provider validation** · Provision Neon, a Solana RPC endpoint, Vibed keys, the webhook secret and independent session and scheduler secrets. Confirm the HTTPS origin and set the webhook to `/api/webhooks/vibed`. Treat Terminal operations as potentially live even with sandbox virtual card credentials.
3. **Worker** · Follow [the deployment runbook](docs/DEPLOY.md) to migrate the database, build and deploy. Check the release probe, webhook delivery and minute-by-minute scheduler logs separately. Keep sandbox data out of the production database.
4. **Before submission** · Confirm the token mint and positive holder threshold. Verify a real purchase and its public receipt with permission. Update the evidence in [JUDGES.md](JUDGES.md) only with measured production counts and dated evidence. The [owner checklist](docs/OWNER.md) tracks the external steps.

[Product plan](PLAN.md) · [Implementation history](docs/TASKS.md) · [Contributor guidance](AGENTS.md) · [Third-party skill licences](.claude/licenses/)

### Purchase planning and partial market data

Use **Before you spend** on [/replay](https://realized.adoranto737.workers.dev/replay) to preview a purchase and immediate refund with sample funds. On the virtual card page the estimate uses the owner's reconciled funding. Inputs stay in page memory. Only actual processed purchases can change a score. See [the judge walkthrough](JUDGES.md) for the arithmetic and limits.

If one market feed is unavailable, the Trade page identifies it and keeps the successful feed visible. A missing feed is different from a market with no activity.
