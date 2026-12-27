# Plan

## The idea

Solana traders are good at buying and bad at taking profit. A gain on a screen is not money until it is sold and spent.

Realized is a trading app where profit only counts once it is spent. A trader sells part of a winning position, the USDC is loaded onto a virtual card, and every card purchase becomes a receipt that says which trade paid for it. A leaderboard ranks traders by profit they actually spent, not by a number on a screen.

**One sentence:** "Paper gains don't count. This dinner was paid by my $WIF."

## The rule that makes it trustworthy

**Code decides every number. No user, and no model, can claim a profit.**

A dollar counts on the leaderboard only when all three are true:

1. Realized saw the buy and the sell itself, through the Vibed Terminal API, so it knows the cost and the proceeds.
2. The proceeds were loaded onto the trader's virtual card through a Vibed payment.
3. A Vibed `card.transaction` webhook, with a valid signature, reported an approved purchase.

Tokens bought somewhere else can still be cashed out to the card. Their cost is unknown, so they add `0` to the leaderboard. The exact arithmetic is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#the-number).

## Who uses it

- **Trader:** connects a Solana wallet, trades, cashes out, shares receipts.
- **Follower:** reads the leaderboard and copies a top trader's exit rules.
- **Visitor:** sees public receipts and the leaderboard with no sign-in.

## The loop

1. Trade in the Realized terminal (Vibed Terminal API, with our fee on each trade).
2. Set an exit rule on a position: "at +100%, sell 30% to my card".
3. When the price hits, Realized alerts the trader with a pre-filled cash-out.
4. Cash-out is two signatures: sell to USDC, then pay the Vibed payment that loads the card.
5. The card pays in a shop or online. The webhook arrives. A receipt is made.
6. The trader shares the receipt. The spend moves them up the leaderboard.
7. A follower copies the trader's exit rules onto their own positions.

## Scope

**Must have**

1. Sign in with a Solana wallet.
2. Terminal: search, token page with chart, buy and sell through Vibed quote, build and submit.
3. Positions with cost basis from trades Realized submitted.
4. Cash out now: sell a share of any holding and load the card, with every state recoverable.
5. First cash-out creates the virtual card. Card page: details, Apple Pay and Google Pay link, 3-D Secure codes, freeze.
6. Verified webhooks, stored once each.
7. Profit attribution from loads to purchases, as defined in the architecture.
8. Receipts: private by default, public when the trader shares one, with a share image.
9. Exit rules in ask mode, with alerts.
10. Leaderboard, public profiles and "copy exits".
11. A token gate when `TOKEN_MINT` is set.

**Good to have:** see [docs/IDEAS.md](docs/IDEAS.md).

**Not in this version**

- Automatic selling without a signature. The Terminal API needs the wallet to sign each trade.
- Holding user keys or user funds. Realized never does.
- Copying entries. Followers copy exits only.

## Why this needs Vibed

| Vibed piece | What Realized does with it |
|---|---|
| Terminal API | Every buy and sell, so cost and proceeds are known, and our fee is earned |
| Payments (`POST /payments`) | The trader pays for the card and each load in USDC on Solana, with our fee |
| Cards API | Issue, details, wallet link, freeze, transactions |
| Webhooks | `card.transaction` is the proof of spend. `card.otp` shows codes live |
| Card bot | The owner's branded Telegram card bot, set up with no code |

## Known risks

| Risk | Answer |
|---|---|
| Similar tools move profit out of a wallet (MintPay, UPLOCK, BagSweep) | None has its own card or ranks by verified spend. Lead with the leaderboard and receipts |
| A trader fakes profit with a token they control | Only tokens with real liquidity count. See the eligibility rule in the architecture |
| The webhook payload is not fully documented | Record a real sandbox event before trusting field names. See [docs/VIBED.md](docs/VIBED.md#unknowns) |
| A cash-out stops halfway | Each sweep is a saved state machine. The USDC stays in the trader's wallet and the sweep can resume |
| Card and load cost money, so real users are hard to get | The first cash-out pays for the card from profit, in one flow |

## How we work

- One pull request for each task in [docs/TASKS.md](docs/TASKS.md). Merge only when the check in [AGENTS.md](AGENTS.md) passes.
- Real numbers only. If something was not measured, say so.
- Everything is built during the hackathon. Never change commit dates.
- Submissions close on **7 January 2027, end of day UTC**. Aim to have the live link up by 5 January.
