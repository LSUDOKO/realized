# Judge's guide

The film is [on YouTube, 93 seconds](https://youtu.be/EUwrqubKqHM). The table below takes about five minutes and needs no wallet. The [README](README.md#for-the-judges) answers each judging point with its code and a check.

| Minute | Open | Look for |
|---|---|---|
| 1 | [`/replay`](https://realized.adoranto737.workers.dev/replay#gain-4), then **Mixed funds**, then **Losing trade** | The same $30 purchase scores $15, $5 and $0. Only the money behind it changed |
| 2 | [`/try`](https://realized.adoranto737.workers.dev/try) | A virtual card ordered, loaded and spent on Vibed's sandbox, with each signed webhook as it lands. The refund at the end is our ledger's own step, and the page says so |
| 3 | [`/trade`](https://realized.adoranto737.workers.dev/trade) | Live Solana prices from the Vibed Terminal, with the time they are from |
| 4 | [`/status`](https://realized.adoranto737.workers.dev/status) | What is up right now |
| 5 | `npm ci && cp .env.example .env.local && npm run dev` | The whole journey with simulated money. **Open demo desk** moves the clock |

## Where each judging point is answered

| The page asks for | Short answer | Detail |
|---|---|---|
| Real users and usage | None from outside the team yet. The live board is empty and nothing on it is seeded. [`usage.sql`](scripts/usage.sql) measures real use | [README](README.md#real-users-and-usage) |
| Product quality | Trades are done when Solana confirms them, cash-outs survive a closed browser, and the money rules are tested on 300 random histories | [README](README.md#product-quality) |
| How deeply it uses Vibed | Both products, joined: the Terminal says how a profit was made, the Cards API says where it went | [README](README.md#how-deeply-it-uses-vibed) |
| Use of Solana | Wallet sign-in, profit from confirmed balance changes, and a check on chain that your own wallet paid for the load | [README](README.md#use-of-solana) |
| Originality | It ranks profit that was spent. Refunds take the score back | [README](README.md#originality) |

## What we have not proven

- No purchase with a real virtual card. The public site has a Vibed test key, so card payments are off there.
- No swap signed on the public site is recorded yet.
- How Vibed reports a refund is not documented. [Our reading is marked as a guess](docs/VIBED.md#unknowns).
- A purchase whose webhook never arrives is found by a check of the virtual card's history. That is tested on our copy of Vibed's API, not yet against Vibed.
