# For the judges

Realized is a Solana trading app where profit counts only once it is spent with a virtual card. It enters **Social trading** and also fits **Cards**.

## Try it in under a minute

Open the **score calculator** on the home page. A sale for $200 after a $100 cost makes half the proceeds profit. Spend $30 from the $80 load and $15 counts. Select **Refund this purchase** to reverse it. Increase the original cost to $200 and clear the refund. The purchase still scores zero. This example runs the same attribution logic as the leaderboard and never changes a wallet or the public ranking.

[See the calculator](docs/screenshots/calculator.webp) · [See the chart](docs/screenshots/chart.webp)

- [Configured Worker](https://realized.adoranto737.workers.dev/). Verify the deployed revision and market data before the live walkthrough.
- Our own first receipt: [link to a public receipt from a real trade and a real purchase]
- Token: [name and mint address]
- No wallet at hand? The [README](README.md#run-it) runs the whole product on your computer in two minutes, without a key.

## 1. Real users and usage

As of [date], read from the production database:

| | |
|---|---|
| Traders who signed in | [number] |
| Trades settled on chain | [number] |
| Cash-outs that reached a virtual card | [number] |
| Virtual card purchases | [number] |
| Profit spent | [amount] USD |
| Public receipts | [number] |

Every shared receipt and every public trader's week is a page and a picture made to be posted, with "Make your own" on it. On a phone without a wallet, the app offers to open in Phantom or Solflare.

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
- Built on a Solana token: holders of [number] [token] get more than two exit rules and a mark on their profile. The balance is read from the chain.

## 5. Originality

Other leaderboards rank paper profit, which is easy to lose and easy to fake. Realized ranks profit that left the market and bought something.

The idea comes from research on how people treat money. Recent gains feel like "house money" and tend to be bet again (Thaler and Johnson, 1990). Money kept in a different account is treated differently (Thaler, 1999). A rule set in advance helps people keep to it (Ashraf, Karlan and Yin, 2006). So Realized moves the gain to another account and lets you decide the exit before the price moves.

## The rules of the hackathon

| Rule | How |
|---|---|
| Use a Vibed white-label | Terminal API and Cards API |
| Built during the hackathon | The commit history starts on 27 December 2026 |
| Built on a Solana token | [token link], used in section 4 |
| Call it a "virtual card" | In every text of the product |

## What it doesn't do yet

- Tokens bought outside Realized have no known cost, so their profit counts as zero.
- Exit rules alert you. They don't sell for you, because that would mean holding a key.
- A purchase becomes a receipt when Vibed's webhook arrives. If that webhook never arrives, there is no receipt.
- [anything the first real users ran into]
