# Vibed notes

The contract is [vibed/openapi.json](vibed/openapi.json) (version 2.1.0, copied 27 December 2026). [vibed/cards-api.md](vibed/cards-api.md) is the reference page as text. The live versions are https://vibed.cards/openapi.json and https://vibed.cards/developers/docs, and they win if they differ. Network access permitting, re-fetch both before task 2 and commit any change. The cloud session of 27 December could not: `vibed.cards` was not on its allowed hosts.

This file holds only what is easy to get wrong.

## Two keys

| Key | Header | Used for | Where it may live |
|---|---|---|---|
| `vbd_test_…` or `vbd_live_…` | `Authorization: Bearer` | Cards, payments, balance, ledger | Server only |
| `pk_term_…` | `x-vibed-key` | Every `/terminal/*` route | Publishable, but we still call it from our server so we see every trade |

`GET /pricing` needs no key.

## Cards and payments

- Send an `Idempotency-Key` on every POST. Derive it from our own row id, so a retry reuses it.
- Pass our user id as `client_ref` everywhere.
- **Users pay through `POST /payments`**, not from our prepaid balance. It returns `pay_address`, `pay_amount` in USDC on Solana, and `solana_pay_url`. The amount is the Vibed price plus our fee. Our fee is one account-wide value (0 to 3%) set in the dashboard, not per payment.
- Standard card: 20.10 USD, needs the user's own mobile number, first load at least 10 USD, can be added to Apple Pay and Google Pay. Online card: 10.05 USD, no phone, loads from 5 USD, online only.
- Later top-ups of a standard card: at least 9 USD. Loads of 800 USD or more are held for a manual check.
- Read prices from `GET /pricing` at quote time. Never hard-code them.
- Payment status goes `waiting → paid → processing → completed`, or `failed`, `expired`, `underpaid`. A load can stay `processing` for up to an hour.
- A new card has `activation_pending: true` until a few minutes after its first load. There is no webhook for the switch-on: poll `GET /cards/{id}` every 30 to 60 seconds. Not on within 10 minutes means Vibed cancels it and sends `card.failed`.
- `?reveal=true` may return `number`, `cvv`, `expiry`, or a single-use `details_url`. Handle both. Show them only to the card's owner. Never store or log them.
- `wallet-code` returns a short-lived `wallet_link`. Phone: an "Open" button. Computer: a QR code. Fetch a fresh one each time.
- `503` with `Retry-After` means wait and retry with the same idempotency key. Show "Loading", not an error.

## Webhooks

- Header `X-Vibed-Signature`: hex HMAC-SHA256 of the raw body with the webhook secret. `src/adapters/vibed/signature.ts` checks it.
- Sandbox events carry `"livemode": false` and the header `x-vibed-test: 1`. Production rejects them.
- Events: `card.issued`, `card.failed`, `card.transaction`, `card.otp`, `topup.completed`, `topup.failed`, `payment.completed`, `payment.failed`, `payment.expired`, `payment.underpaid`, `balance.low`, `test.ping`.

## Sandbox

Test keys work on every card route with a fake 1,000 USD balance. Extra routes: `POST /sandbox/payments/{id}/pay`, `POST /sandbox/cards/{id}/transactions`, `POST /sandbox/cards/{id}/activate`, `POST /sandbox/reset`. The fake `VibedCards` adapter copies this behaviour, including the 30 second activation wait (driven by the `Clock` port).

`/try` uses the sandbox for real: `POST /payments` with `card_type: "online"`, `/sandbox/payments/{id}/pay`, then `/sandbox/cards/{id}/transactions`. After a deploy, `node scripts/check-sandbox-run.mjs [url]` walks one run and prints the events with their amounts. It settled unknowns 5 and 6 for the sandbox.

A payment is expected to leave the 1,000 USD test balance as it was, because the money it brings pays for the virtual card. That is a guess. Compare the balance in Vibed's dashboard before and after a run.

## Terminal

- `POST /terminal/quote` then `POST /terminal/build` (same body) then `POST /terminal/submit` with the signed transaction and the `fingerprint`.
- Buys pay USDC and sells pay out USDC. Amounts are base-unit strings.
- The wallet must sign the built transaction unchanged, so nothing can be added to it. A cash-out is therefore two signatures: the sell, then the USDC transfer to `pay_address`.
- The wallet pays the network fee and needs a little SOL.
- The quote is an estimate. Take the real fill from the confirmed transaction's token balance changes through the `Chain` port.
- `GET /terminal/tokens/{mint}` gives price, decimals and liquidity. It is the price source for exit rules and the liquidity source for eligibility.

## Unknowns

Settle each one with a real response before trusting it, and write the answer here. Until then the fake holds a guess, marked `GUESS` in a comment.

1. Verified in the Vibed sandbox on 30 December 2026. Signed `card.transaction` notices use positive amounts with `is_credit`, `merchant`, `status` and no row ID. History rows have signed amounts and stable IDs. For linked virtual cards, require a unique fresh history match by direction, amount, description, status and timestamp within one minute. If stale, missing or ambiguous, return 503 without consuming the event. The minute check reads the same history and stores rows no webhook brought, under the same row ID. It counts only rows with the status `success`, the only final status we have seen, and a date. Whether other final statuses exist, what a pending row looks like, and whether a long history is paged are not known. The minute check has run on the fake only. A top-up credit is separate from a refund. Legacy row-shaped events remain supported. Confirm live-mode parity before switching credentials.
2. Whether a refund arrives as a new transaction id or as a change to the old one, and whether it names its purchase. The contract shows no such field. The guess is a new id. If one of `original_transaction_id`, `refunded_transaction_id`, `parent_transaction_id` or `purchase_id` is there, in the event or in the history row, the refund reverses that purchase. Otherwise the merchant, the amount and the credit decide, as in [the number](ARCHITECTURE.md#the-number), and the row says `refund_match = 'inferred'`. What the history calls a top-up is not confirmed either, so the minute check takes a credit for a refund only if it names a purchase or has the merchant of one. A lost refund with another description is not recovered. The sandbox has no route that makes a refund.
3. Whether the sandbox has any terminal support. The guess is no: terminal calls are live.
4. Rate limits on any route. The minute check reads at most 5 histories a run and stops at a `429`.
5. Verified in the Vibed sandbox on 31 December 2026. `payment.completed` carries `amount_usd`, the amount that reached the virtual card: 80 for a payment of 93.19 USDC.
6. Verified in the Vibed sandbox on 31 December 2026. A first load sent four events within one second, all signed: `card.issued`, `topup.completed` (80), `card.transaction` (a credit of 80) and `payment.completed` (80). The order may differ in live mode, so the code still works either way: a cash-out takes one event of its own amount as its own. The cost of the guess is that a real outside top-up of exactly the same amount, within 10 minutes of a cash-out, is missed. It carries `amount_usd`. An event without an amount is logged and adds nothing.
7. The JSON shape of an error body. The guess is `{ "error": "CODE", "message": "…" }`. The adapter also reads `{ "error": { "code", "message" } }`.
8. Whether `GET /pricing` has `topup_min_usd` and `first_topup_min_usd` at the top level. The guess is yes. The parser falls back to the documented 9 and 10.
9. Whether a purchase has the same id in the `card.transaction` event and in `GET /cards/{id}/transactions`. The sandbox's signed notices carry no row id, so the webhook takes the id from the history and the two can't differ. It stays open for an event that carries its own row, which only our fake sends: if live mode sends one with another id, the purchase would count twice. Check the first live event before relying on the score.
10. How often and for how long Vibed sends a webhook again after an error.
11. Whether `transaction` from `/terminal/build` is base64 with the trader's signature first. The guess is yes. `src/domain/transaction.ts` reads that signature to follow a trade whose answer is lost. If the guess is wrong, a trade is recorded only after `/terminal/submit` answers. Check it with the first real trade: the row in `submissions` must have the signature the explorer shows.

12. Whether `pay_address` owns the USDC account that receives the payment, or is that account. The guess is that it owns it, because `solana_pay_url` needs an owner. The payer check reads the owner's balance change. If the guess is wrong, every real payment ends as `payer = 'unverified'` with no profit. Check it with the first live payment.
13. Who paid. Neither the payment nor its event names the sender. Realized reads the transfer from Solana instead. A payment from an exchange or another wallet therefore loads the virtual card and never scores.

The guesses live in two files: `src/adapters/vibed/wire.ts` reads them and `src/adapters/vibed/fake-server.ts` writes them.

The owner gets the keys. See [OWNER.md](OWNER.md).
