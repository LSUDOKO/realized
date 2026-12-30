# Tasks

Take the first unticked **cloud** task. One task, one pull request. Each task is done when its **Check** passes and the output is in the pull request.

Cloud tasks need no key and no login. They run on the fakes. Owner tasks are in [OWNER.md](OWNER.md).

## Phase A: foundations

- [x] **1. Scaffold.** Next.js app, Biome, Vitest, CI, and the webhook signature check with tests.
  Check: `npm run check` passes on a fresh clone.

- [x] **2. Money and ids.** `Usd` and `TokenAmount` as branded bigints in `src/domain/money.ts`: parse Vibed decimals, parse and print base-unit strings, add, subtract, multiply by a ratio with a stated rounding rule. Branded ids for user, card, sweep, load.
  Check: tests cover `20.1`, `105.72`, `0.1 + 0.2`, a negative refund, and a round trip of every case.

- [x] **3. Database.** `Db` port, PGlite fake, Neon adapter, numbered `.sql` migrations for every table in the architecture, and a migration runner. Ask in the pull request before adding an ORM.
  Check: a test applies all migrations to a fresh PGlite twice and the second run changes nothing.

- [x] **4. Vibed Cards port and fake.** `VibedCards` with every card, payment and pricing route we use, typed from `docs/vibed/openapi.json`. The fake copies the sandbox: balance, activation wait on the `Clock` port, payment states, idempotency keys, the sandbox-only routes, and signed webhook delivery to a handler.
  Check: one contract test file runs against the fake, and against the real sandbox when `VIBED_API_KEY` starts with `vbd_test_`. It skips the real run, and says so, when the key is absent.

- [x] **5. Vibed Terminal port and fake.** `VibedTerminal`: config, tokens, search, one token, candles, quote, build, submit. The fake has a token list whose prices and liquidity a test can set, and `build` returns a transaction the fake `Chain` can "confirm".
  Check: a test buys then sells through the fake and reads the fill from `Chain`.

- [x] **6. Chain port.** Token balances for a wallet and the token balance changes of a confirmed signature, over JSON-RPC with `fetch`. Fake with scripted balances.
  Check: tests on recorded RPC responses in `tests/fixtures/`, including a failed transaction and one not yet confirmed.

## Phase B: the number

- [x] **7. Cost basis.** Pure functions in `src/domain/cost-basis.ts` for the rules in "The number": buy, clamp to balance, sell, realized profit, unknown cost.
  Check: table-driven tests, including a sell larger than the known quantity, a loss, and tokens that left the wallet.

- [x] **8. Attribution.** Pure functions for loads, purchases oldest-first, refunds, declines, spent profit, and the "paid by" choice.
  Check: table-driven tests, plus a property test that spent profit never exceeds realized profit and never goes below zero.

- [x] **9. Sweep and card state machines.** Transitions as data, each guarded by the current state. Illegal transitions are type errors where possible and rejected at runtime otherwise.
  Check: every legal transition has a test, and replaying any event twice gives the same state.

## Phase C: server

- [x] **10. Webhook route.** `POST /api/webhooks/vibed`: raw body, signature, test-event rejection in production, store once, then apply to cards, sweeps, loads, transactions and attributions.
  Check: tests send each event type signed by the fake, send one twice, send one with a bad signature, and send a test event in production mode.

- [x] **11. Sign-in.** Sign-In With Solana: nonce, signature check, HTTP-only session cookie, sign-out. A guard for routes that need a session and a matching wallet.
  Check: tests for a good signature, a reused nonce, an expired nonce, and a wallet that does not match the session.

- [x] **12. Trading use cases.** Quote, build and submit through `VibedTerminal`, read the fill through `Chain`, write `trades`, update `positions`.
  Check: a test where the fill differs from the quote and the stored trade matches the fill.

- [x] **13. Cash-out use cases.** Start a sweep, sell, create the Vibed payment (card for the first, top-up after), record the transfer, finish on `payment.completed`, activate the card. Resume from any state.
  Check: a test walks the whole path on the fakes, and one test per failure: abandoned after the sell, expired, underpaid, card cancelled.

- [x] **14. Exit rules and the tick.** Create, list, cancel. `/api/cron/tick` behind `CRON_SECRET`: fire rules once, poll open payments and activating cards. `Notifier` port with the Telegram adapter and fake.
  Check: tests move the fake price across a trigger twice and see one alert, and call the tick without the secret.

- [x] **15. Leaderboard, profiles, copy exits.** Weekly and all-time scores, public profile with shared receipts and rule shapes, copy a trader's rule shapes onto your positions. Eligibility by liquidity.
  Check: tests for ordering, a private profile that stays hidden, an ineligible token that scores zero, and a copy that carries no amounts.

- [x] **16. Token gate.** Read the `TOKEN_MINT` balance through `Chain` and apply the gate from the architecture.
  Check: tests with the variable unset, below the threshold and above it.

## Phase D: product

Read [DESIGN.md](DESIGN.md) and `.claude/skills/frontend-design/SKILL.md` before any page. Every page works on the fakes with `REALIZED_FAKES=1`.

- [x] **17. Shell and landing page.** Layout, type, colours, wallet connect, the landing page with a live leaderboard preview.
- [x] **18. Terminal pages.** Token list, search, token page with a chart, buy and sell with a clear quote and fee.
- [x] **19. Positions and cash-out.** Holdings with cost and gain, the two-signature cash-out with a visible state at every step and a resume path.
- [x] **20. Card page.** Order state, details reveal, Apple Pay and Google Pay link (button on a phone, QR on a computer), live codes, freeze, transactions.
- [x] **21. Receipts.** Private list, share switch, public receipt page, share image.
- [x] **22. Rules, leaderboard, profiles.** Rule editor on a position, leaderboard, public profile, copy exits.
  Check for 17 to 22: a Playwright test per page on the fakes, an axe scan with no serious issue, and screenshots at phone and desktop width in the pull request.

## Phase E: ready to ship

- [x] **23. End to end.** One Playwright test on the fakes: sign in, buy, price rises, rule fires, cash out, card activates, purchase arrives, receipt is shared, leaderboard shows it.
  Check: it passes three times in a row.

- [x] **24. Hardening.** Follow `.claude/skills/security-and-hardening/SKILL.md`: input parsing at every route, rate limits on sign-in and money routes, security headers, no secret or card detail in any log, a review of every place a wallet address is trusted.
  Check: a test per fix, and a list of what was checked in the pull request.

- [x] **25. Deploy config.** Follow `.claude/skills/nextjs-on-cloudflare/SKILL.md` and choose the approach it recommends for this app. Add the config, a cron trigger every minute for the tick, and `docs/DEPLOY.md` with the exact commands for the owner. Do not deploy.
  Check: the production build passes locally and `docs/DEPLOY.md` lists every variable from `.env.example`.

- [x] **26. README and judges' page.** README with what it is, how to run it on the fakes, and how the number is computed. `JUDGES.md` mapping each judging point to where it is met, with `[brackets]` for numbers the owner must fill in.
  Check: a fresh clone runs from the README alone.

## Product follow-up

- [x] **27. Refresh the app and make the scoring rule testable before sign-in.** Review the responsive landing page, navigation, trading chart, token list and calculator. Keep demo receipts separate from live activity.
  Check: change the original cost, refund a purchase, and recover from an unavailable token list in desktop and phone tests.

- [x] **28. Show how each funding source changes a receipt.** Replay purchases, duplicates and refunds without connecting a wallet. Include the walkthrough and operator usage query in the judge guide.
  Check: reload a mixed-funding step on desktop and phone, then verify the refund and losing trade both leave zero credit.

- [x] **29. Verify services separately.** Expose read-only integration checks with no private values. Link from Trade and offer a sample receipt during an outage.
  Check: a failing refresh clears prior success indicators. Desktop and phone visitors can open the replay while market data is unavailable.

- [x] **30. Make a trade and its costs easier to inspect.** Add keyboard-accessible market tabs, watchlists on this device, listing dates, Solscan links and exact cash-out totals.
  Check: filter by market, reload favorites, inspect fee components and run the demo journey on desktop and phone.

- [x] **31. Keep purchase planning and market inspection usable with incomplete provider data.** Preview mixed funds and immediate refunds on the replay and on a reconciled virtual card. Identify missing market feeds independently.
  Check: verify estimates disappear on a stale balance or invalid input, confirm card activity after a purchase and exercise partial market failures.

- [x] **32. Verify each WIF feed independently.** Keep the token list separate from candle, trade and holder results.
  Check: a partial failure leaves six successful checks visible. A failed refresh clears them.

- [x] **33. Reconcile signed Vibed sandbox notices.** Use the history row ID when the signed notice has direction and amount but no transaction ID.
  Check: test signature rejection, duplicate handling, missing and ambiguous matches, exact receipt attribution and top-up separation.

- [x] **34. Keep the numbers true when a source is slow or a payment is not yours.** A saved price list with its time, a check on Solana of who paid for a load, refund references, and no card payments on a test key.
  Check: a market outage shows the last list and says so. A load paid by another wallet carries no profit.

- [x] **35. Run a virtual card without a wallet.** `/try` orders, loads and spends one on Vibed's sandbox and shows each signed event.
  Check: `node scripts/check-sandbox-run.mjs` prints PASS on the deployed site.

- [x] **36. Black and white pages with one blue light.**
  Check: page tests at both sizes, and text contrast measured on rendered pixels.

- [x] **37. README and judge's guide by judging point.** Every claim names its code and a check, and what is not proven is listed.
  Check: every link in both files resolves.

- [x] **38. Recover lost purchases and place unnamed refunds safely.** The minute check reads card histories, and each new row replays the ledger in time order.
  Check: `tests/server/recover.test.ts` and the random histories pass in every delivery order.

- [x] **39. Load a virtual card from a sale already made.**
  Check: two requests for one sale make one cash-out, and the score equals a sale inside the flow.
