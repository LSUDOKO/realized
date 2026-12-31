# What only the owner can do

In order. Each line names what the app needs back.

## Now

1. **Apply** at https://vibed.cards/hackathon by 31 December 2026. Choose the trading terminal and the Cards API. The form also asks for your token: launch one on Vibed, which has a fee, or bring an existing one. When you submit, the token is optional.
2. **Make one real trade** on the live site with your own wallet: a small buy, then a sale. Send yourself the two Solscan links. They are the first proof of real use.
3. **Submit** the live link by **7 January 2027, end of day UTC**, with the repo link and [the film](https://youtu.be/EUwrqubKqHM). Ask users to vote.

## To switch real virtual cards on

4. **Live key.** Create a `vbd_live_…` key and its webhook secret in Vibed's developer dashboard. Set both as Worker secrets, then deploy. Until then the site refuses card payments on purpose.
5. **One real cash-out and one real purchase** by you. Check the receipt and unknown 12 in [VIBED.md](VIBED.md#unknowns): a real payment must not end as `payer = 'unverified'`. Fix what breaks before inviting anyone.
6. **A refund**, if you can get one. Save the event with its private fields removed, and settle unknown 2.

## Optional

7. **Telegram.** Two bots from BotFather. Paste the first token into the Vibed partner panel for the branded card bot. Keep the second for alerts → `TELEGRAM_BOT_TOKEN`.
8. **Token in the app.** Once you have chosen the token for the application in step 1, holders can get more exit rules → `TOKEN_MINT`, `TOKEN_MIN_HOLD`.
9. **Real users.** See the launch list in [IDEAS.md](IDEAS.md#getting-real-users). Then put the counts from [`scripts/usage.sql`](../scripts/usage.sql) in the README.

## Done

The Vibed test key, the Terminal key, the Neon database, the Solana RPC, the webhook and the deploy with its check every minute.

## Costs to expect

- Cloudflare's Workers Paid plan. The free plan is too small for the check that runs every minute. See [its price](https://developers.cloudflare.com/workers/platform/pricing/).
- A standard virtual card costs 20.10 USD and needs a first load of at least 10 USD. An online card costs 10.05 USD and loads from 5 USD. A load costs 3% on a standard card and 3.8% plus 0.10 USD on an online card, checked on 31 December 2026.
- The Vibed launchpad charges a launch fee in USDC for a new token.
- Each trade needs a little SOL in the wallet for the network fee.
