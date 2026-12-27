<!-- Copy of https://vibed.cards/developers/docs taken on 2026-12-27. The live page and docs/vibed/openapi.json win if they differ. -->

# Crypto cards for your users, in minutes.

Issue virtual cards (Apple Pay & Google Pay ready) and load them from your own product, under your brand. No KYC for your cardholders. Free to start: sign up, create an API key, add funds in USDC and go live right away.

## Integrate with one prompt

Using Claude Code, Cursor or another AI coding tool? Put your key in

```
VIBED_API_KEY
```

and paste this prompt into your project:

```
```
Integrate the Vibed Cards API into this project so my users can get a virtual card (Apple Pay / Google Pay ready) and top it up.
Read the full API reference first: https://vibed.cards/llms.txt (OpenAPI: https://vibed.cards/openapi.json).
- Call the API only from the server. The API key is in the environment variable VIBED_API_KEY (Authorization: Bearer). Never send it to the browser.
- Use my own user id as client_ref, and an Idempotency-Key header on every POST.
- Add: a "Get your card" button (POST /cards), a card page with balance, last 4 digits, transactions and a "Show card details" button (GET /cards/{id}?reveal=true, only to the card owner), a top-up form (POST /cards/{id}/topup, minimum 9 USD; a card's first top-up must be at least its first_topup_min_usd, 10 USD; top-ups usually answer 202 processing and land with the topup.completed webhook). A new card switches on a few minutes after its first top-up: show "Switching on…" while GET /cards/{id} has activation_pending: true and poll it every 30–60 s, freeze/unfreeze, and a verification codes panel (GET /cards/{id}/codes). Apple Pay / Google Pay: call POST /cards/{id}/wallet-code and open the returned wallet_link on the user's phone: an "Open" button on phones, a QR code to scan with the phone on desktop (fresh each time, never stored).
- Add a webhook endpoint that verifies the X-Vibed-Signature header (hex HMAC-SHA256 of the raw body with my webhook secret in VIBED_WEBHOOK_SECRET) and updates the card on card.issued, card.transaction and card.otp.
- Show clear errors (402 = top up the API balance, 409 = card not ready or not switched on yet).
```
```

## Prices

These are API prices, not the personal Vibed card prices. GET /api/v1/pricing always returns exactly what your key is charged.

## Setup checklist

## Basics

* Base URL:

  ```
  https://vibed.cards/api/v1
  ```
* Auth:

  ```
  Authorization: Bearer vbd_live_…
  ```

  . Call the API from your server only; never put the key in a browser or app.
* Send an

  ```
  Idempotency-Key
  ```

  header on every POST: a retry with the same key never charges twice.
* Pass your own customer id as

  ```
  client_ref
  ```

  : cards and money are tracked per customer in your dashboard.
* No limit on cards per API account or per customer. A new card is created first (the

  ```
  card.issued
  ```

  webhook), then needs a first top-up of at least $10; it switches on a few minutes after that top-up. Until then

  ```
  activation_pending
  ```

  is true and card details and wallet-code answer

  ```
  409 CARD_NOT_ACTIVE
  ```

  . There is no webhook for the switch-on: poll GET /cards/{id} every 30–60 seconds.
* Anything that couldn't be confirmed right away (status

  ```
  processing
  ```

  ) completes on its own, or its full price returns to your balance automatically.

```
```
const res = await fetch("https://vibed.cards/api/v1/cards", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${process.env.VIBED_API_KEY}`,
    "Content-Type": "application/json",
    "Idempotency-Key": `card-${user.id}`,
  },
  body: JSON.stringify({ email: user.email, name: user.name, client_ref: user.id }),
});
const { card } = await res.json();
```
```

## Sandbox (test mode)

Build and test your whole integration for free. Create a test key in your dashboard (API keys → Create test key). It starts with

```
vbd_test_
```

and works on every endpoint below, with the same request and response shapes, but nothing real happens: no card is issued, no USDC moves and nothing is charged. You start with a fake $1,000 balance, priced like live.

* Every sandbox response has

  ```
  "livemode": false
  ```

  . Test card ids start with

  ```
  pp_test_
  ```

  ; revealed numbers are dummies that can't pay anywhere.
* Webhooks go to your saved URL, signed like live, with

  ```
  "livemode": false
  ```

  in the body and an

  ```
  x-vibed-test: 1
  ```

  header. Ignore them in production.
* Simulate what happens in the real world with these sandbox-only endpoints:
  + ```
    POST /sandbox/payments/{id}/pay
    ```

    : your customer pays a POST /payments link; the card is made or loaded and

    ```
    payment.completed
    ```

    fires.
  + ```
    POST /sandbox/cards/{id}/transactions
    ```

    with

    ```
    { "amount_usd": 12.5, "merchant": "AMAZON", "outcome": "approved" }
    ```

    (or

    ```
    "declined"
    ```

    ): a purchase or decline, with its

    ```
    card.transaction
    ```

    webhook.
  + ```
    POST /sandbox/cards/{id}/activate
    ```

    : switch a test card on right after its first top-up, instead of waiting.
  + ```
    POST /sandbox/reset
    ```

    : start over with a fresh $1,000.
  + Sandbox cards follow the live flow: a first top-up of at least $10, then

    ```
    activation_pending
    ```

    for about 30 seconds (409 CARD\_NOT\_ACTIVE for details and wallet-code), then active. Top-ups answer 202

    ```
    processing
    ```

    and land with

    ```
    topup.completed
    ```

    ; wallet-code returns a test wallet\_link.
* Switch to live by swapping the test key for a live key (

  ```
  vbd_live_
  ```

  ). Nothing else changes.

```
```
const H = { Authorization: "Bearer vbd_test_…", "Content-Type": "application/json" };
const { card } = await (await fetch("https://vibed.cards/api/v1/cards", {
  method: "POST", headers: H, body: JSON.stringify({ client_ref: "user_42" }),
})).json();
await fetch(`https://vibed.cards/api/v1/cards/${card.id}/topup`, {
  method: "POST", headers: H, body: JSON.stringify({ amount: 50 }),
});
await fetch(`https://vibed.cards/api/v1/sandbox/cards/${card.id}/transactions`, {
  method: "POST", headers: H, body: JSON.stringify({ amount_usd: 12.5, merchant: "AMAZON" }),
});
```
```

## Endpoints

```
/api/v1/cards
```

· Issue a card

Creates a virtual card (Apple Pay / Google Pay ready) for one of your customers. Send the customer's mobile number in `phone` (required; no ID or documents). The card price is taken from your API balance. Answers 201 with the card (status 'active': it can be topped up), or 202 with `processing: true` when the answer is still being confirmed (poll GET /cards/{id} or wait for card.issued; a retry with the same Idempotency-Key never creates a second card). Every new card needs a first top-up of at least `first\_topup\_min\_usd` (10 USD); it switches on a few minutes after that top-up (GET /cards/{id} shows `activation\_pending: true` until then) and can pay from then on. Cards are added to Apple Pay / Google Pay with a link (`wallet\_method: "link"`, see POST /cards/{id}/wallet-code). Send `type: "online"` for an online shopping card instead: it pays online only and can't be added to Apple Pay / Google Pay (`wallet\_method: "none"`; wallet-code answers 409 WALLET\_NOT\_SUPPORTED), needs no phone, has no first top-up minimum or switch-on wait (top-ups from 5 USD), and has its own prices (`online\_card` in GET /pricing).

```
type
```

— "standard" (default: Apple Pay / Google Pay card) or "online" (online shopping card, no phone needed). Anything else: 400 BAD\_REQUEST.

```
email
```

— Cardholder email (optional; recommended).

```
name
```

— Your label for the card, shown in your dashboard, up to 50 characters (optional).

```
client_ref
```

— Your own customer id, to group cards and money per customer (optional).

```
phone
```

— Required (not for type online). The customer's own mobile number in international format, e.g. +14155550123. The card is registered with this number and its country; we fill in the other holder details. Without it: 400 PHONE\_REQUIRED; not a valid mobile number: 400 BAD\_PHONE; a number the card issuer refuses: 400 CARDHOLDER\_REJECTED. Nothing is charged in those cases.

```
cardholder
```

— Instead of phone, the full cardholder details (optional): first\_name, last\_name, birth\_date (YYYY-MM-DD, 18 or older), phone (international format) and country (2 letters, e.g. US). Invalid details answer 400 BAD\_CARDHOLDER; details the card issuer refuses answer 400 CARDHOLDER\_REJECTED (not charged).

```
{
  "card": { "id": "pp_8f2…", "status": "active", "type": "standard", "wallet_method": "link", "first_topup_min_usd": 10, "client_ref": "user_42", "name": "Alice", "email": "alice@example.com", "created_at": "…" },
  "charged_usd": 20.1,
  "balance_usd": 479.9
}
```

```
/api/v1/cards/{id}/topup
```

· Top up a card

Loads exactly `amount` USD onto the card. The price (amount + fee) is taken from your API balance. Usually answers 202 with status 'processing' (the card issuer confirms loads, normally within a few minutes): you get a topup.completed webhook when it lands, or a topup.failed webhook and the full price back in your balance if it can't. 'completed' (200) = already on the card. Don't send the same top-up again while it is processing. Send an Idempotency-Key header. A new card's first top-up must be at least `first\_topup\_min\_usd` (10 USD); later top-ups at least 9 USD; smaller amounts answer 400 BAD\_AMOUNT. Top-ups of 800 USD or more are held for a short manual check (status 'processing' with a `message`).

```
amount
```

— USD to put on the card (minimum 9; a card's first top-up: at least first\_topup\_min\_usd, 10).

```
{ "card_id": "pp_8f2…", "amount_usd": 50, "charged_usd": 51.5, "status": "processing", "balance_usd": 428.4 }
```

```
/api/v1/cards/{id}
```

· Get a card

Status, last 4 digits, expiry (standard cards: only with ?reveal=true), live balance, `type` ("standard" or "online") and `wallet\_method` ("link": the card is added to Apple Pay / Google Pay with a link; "none": an online shopping card, which can't be added). Add ?reveal=true to also get the card details (show them only to the cardholder, never log them): `number` (string, digits only, no spaces), `cvv` (string), `expiry` (string "MM/YY", e.g. "12/29", passed on exactly as the card system gives it; never an object) and `billing\_address` (string to enter at online checkouts). `name` is the cardholder name. For some cards the card system shows the details only on its own secure page: then ?reveal=true answers `details\_url` instead of number / CVV / expiry. It is a single-use link: open it for the cardholder right away (new tab, in-app browser or WebView; on a computer it can also be shown as a QR code), never store or log it, and call ?reveal=true again for a new one. A new card switches on a few minutes after its first top-up: until then `activation\_pending` is true, last 4, expiry and balance are not shown yet, ?reveal=true and wallet-code answer 409 CARD\_NOT\_ACTIVE, and the card can't pay. There is no webhook for the switch-on: after the first top-up, poll this endpoint every 30–60 seconds until `activation\_pending` is gone. If the card system does not switch it on within 10 minutes of its first top-up, the card is cancelled automatically: its status becomes `failed`, its price and every top-up go back to your API balance in full, and you get a card.failed webhook (data.reason, data.refunded\_usd). When the card system is busy, `balance\_usd` can be the last known balance: `balance\_as\_of` then says when it was read. A 503 PROVIDER\_BUSY means the card system is busy for a moment: wait the Retry-After seconds and ask again (show the cardholder "Loading your card details", not an error).

```
reveal
```

— true to include number, cvv, expiry and billing\_address.

```
{ "id": "pp_8f2…", "status": "active", "last4": "4242", "expiry": "12/29", "balance_usd": 50, "frozen": false, "wallet_method": "link", "client_ref": "user_42", … }
```

```
/api/v1/cards
```

· List cards

Your cards, newest first. Filter by your customer id with ?client\_ref=. For balance, last 4 digits and whether a new card is switched on yet, use GET /cards/{id}.

```
client_ref
```

— Only this customer's cards (optional).

```
{ "data": [ { "id": "pp_8f2…", "status": "active", "client_ref": "user_42", … } ] }
```

```
/api/v1/cards/{id}/transactions
```

· Card transactions

Purchases, declines (with reason), refunds and top-ups on the card. When the card system is busy for a moment, the answer is the last list we read for the card with `stale: true` and `as\_of` (when it was read; null if none yet): show it and refresh later.

```
{ "data": [ { "id": "…", "description": "AMAZON", "amount_usd": -12.5, "status": "success", "decline_reason": null, "date": "…" } ] }
```

```
/api/v1/cards/{id}/codes
```

· Verification codes

One-time codes of the last 30 minutes: online payment checks (3-D Secure, kind payment\_3ds); other kinds can appear, show them all. Show them to the cardholder. Apple Pay / Google Pay need no code: cards are added with the wallet\_link (POST /cards/{id}/wallet-code). Every code is also sent as a card.otp webhook the moment it arrives.

```
{ "codes": [ { "code": "482913", "kind": "payment_3ds", "received_at": "…" } ], "wallet_code_status": "none" }
```

```
/api/v1/cards/{id}/wallet-code
```

· Prepare Apple Pay / Google Pay

Call this right before the cardholder adds the card to Apple Pay or Google Pay. The answer has status "link" and a `wallet\_link`: open it on the cardholder's phone (Apple Wallet / Google Wallet opens and adds the card, no code needed). On a phone, show an "Open" button; on a computer, show the link as a QR code for the cardholder to scan with their phone (opened on a computer, it can't add the card). The link is personal and short-lived: show it only to the cardholder, never store or log it, and call this again for a fresh one each time. Before a new card is switched on this answers 409 CARD\_NOT\_ACTIVE.

```
{ "id": "pp_51c…", "status": "link", "wallet_link": "https://…" }
```

```
/api/v1/cards/{id}/freeze
```

· Freeze a card

Blocks new payments until unfrozen. /unfreeze turns it back on.

```
{ "id": "pp_8f2…", "status": "frozen" }
```

```
/api/v1/payments
```

· Customer payment (earn your fee)

Your customer pays for a new card or a top-up themselves, in USDC on Solana: you get a one-time address, the exact amount and a ready checkout page (checkout\_url) to send them. The amount = API price + your fee (set 0–3% in your dashboard; it goes to your earnings). Once paid (usually seconds), the money lands in your API balance, the card is made / loaded from it automatically and you get a payment.completed webhook. No prepaid balance needed. Links are valid 24 hours.

```
type
```

— "topup" (needs card\_id) or "card" (a new card). Default: topup when card\_id is sent.

```
card_id
```

— The card to load (type topup).

```
amount_usd
```

— What goes on the card, in USD (top-up: minimum 9; new card: minimum 10; online shopping card (new or top-up): minimum 5; no maximum).

```
client_ref
```

— Your own customer id (optional; shown per customer in your dashboard).

```
email
```

— Cardholder email for a new card (optional).

```
name
```

— Your label for a new card (optional).

```
card_type
```

— Type "card": "standard" (default) or "online" (online shopping card: no phone needed, its own prices from GET /pricing online\_card). A top-up of an online shopping card is priced as one automatically.

```
phone
```

— Type "card" (not for card\_type online): required. The customer's own mobile number in international format (e.g. +14155550123), as in POST /cards. Checked before the customer pays: 400 PHONE\_REQUIRED / BAD\_PHONE.

```
cardholder
```

— Type card, instead of phone: the full cardholder details (optional), as in POST /cards.

```
{ "id": "8c1e…", "object": "payment", "status": "waiting", "purpose": "topup", "card_type": null, "card_id": "pp_8f2…", "amount_usd": 100, "price_usd": 103.72, "fee_usd": 2, "pay_amount": 105.72, "pay_currency": "USDC", "pay_network": "solana", "pay_address": "7xKX…", "checkout_url": "https://vibed.cards/pay/8c1e…", "solana_pay_url": "solana:7xKX…?amount=105.72&spl-token=EPjF…", "expires_at": "…" }
```

```
/api/v1/payments/{id}
```

· Payment status

Checks the payment on chain and returns it: waiting → paid → processing (card being made / loaded) → completed (paid and loaded; a new card then switches on a few minutes later: check GET /cards/{card\_id} until `activation\_pending` is gone before showing its details). failed = the card step was refused, or the new card wasn't switched on within 10 minutes of its first top-up and was cancelled; the money is in your API balance (a cancelled card's price and top-up are refunded in full; `error` says which). expired = nothing paid in 24 h. underpaid = less than pay\_amount arrived; it was added to your API balance without your fee. Poll every few seconds while your customer pays, and keep checking until it is completed, failed, expired or underpaid: a card load is usually done in about a minute but can stay processing for up to an hour while the card provider confirms it. Best: also set a webhook URL and handle the payment.\* events.

```
{ "id": "8c1e…", "status": "completed", "card_id": "pp_8f2…", "received_usdc": 105.72, … }
```

```
/api/v1/payments
```

· List payments

Your customer payments, newest first.

```
limit
```

— 1–200 (default 50).

```
{ "data": [ { "id": "8c1e…", "status": "completed", "amount_usd": 100, "fee_usd": 2, … } ] }
```

```
/api/v1/balance
```

· API balance

Your prepaid balance in USD. Add funds on vibed.cards/developers.

```
{ "balance_usd": 470.48 }
```

```
/api/v1/ledger
```

· Money flow

Every deposit, card, top-up, return and refund on your balance, newest first.

```
limit
```

— 1–500 (default 100).

```
{ "data": [ { "id": 812, "type": "card_topup", "amount_usd": -51.91, "balance_after_usd": 427.99, "card_id": "pp_8f2…", "client_ref": "user_42", "status": "done", "created_at": "…" } ] }
```

```
/api/v1/pricing
```

· Prices

Current prices (no API key needed).

```
{ "card_issue_usd": 20.1, "topup_fee_percent": 3, "topup_fixed_fee_usd": 0, …, "online_card": { "card_issue_usd": 10.05, "topup_fee_percent": 3.8, "topup_fixed_fee_usd": 0.1, "topup_min_usd": 5, … } }
```

## Webhooks

Set your webhook URL in your dashboard. Each event is a POST with JSON

```
{ id, type, created_at, data: { card_id, client_ref, … } }
```

and an

```
X-Vibed-Signature
```

header: hex HMAC-SHA256 of the raw body with your webhook secret. Verify it before trusting the event.

```
card.issued
```

The card was created (data.status: active). It still needs its first top-up of at least first\_topup\_min\_usd (10 USD) and switches on a few minutes after it; GET /cards/{id} shows activation\_pending until then.

```
card.failed
```

The card couldn't be made, or it wasn't switched on within 10 minutes of its first top-up (then it is cancelled). Its price and any top-ups are back in your balance in full. data: card\_id, client\_ref, status (failed), and for a card that wasn't switched on: reason and refunded\_usd.

```
card.transaction
```

A purchase, decline, refund or top-up on the card.

```
card.otp
```

A verification code arrived: data.code and data.kind (usually payment\_3ds).

```
topup.completed / topup.failed
```

A top-up finished (a failed one is refunded to your balance).

```
balance.low
```

A charge took your API balance below $25. Add funds to keep issuing.

```
payment.completed / payment.failed
```

A customer payment was paid and the card made / loaded (failed: the money is in your API balance). data: { payment: { id, status, purpose, card\_id, client\_ref, amount\_usd, … } }.

```
payment.expired / payment.underpaid
```

A customer payment link expired unpaid, or less than the amount arrived (added to your API balance).

```
test.ping
```

Sent by the Send test event button in your dashboard.

```
```
import crypto from "node:crypto";

const expected = crypto
  .createHmac("sha256", process.env.VIBED_WEBHOOK_SECRET)
  .update(rawBody)
  .digest("hex");
const ok = crypto.timingSafeEqual(
  Buffer.from(expected),
  Buffer.from(req.headers["x-vibed-signature"] ?? ""),
);
```
```

## Errors

```
401 UNAUTHORIZED
```

Missing, wrong or revoked API key.

```
402 INSUFFICIENT_BALANCE
```

Your API balance is too low. Add funds.

```
403 ACCOUNT_PAUSED
```

Your API account is paused.

```
404 CARD_NOT_FOUND
```

No such card on your account.

```
409 CARD_NOT_READY
```

The card is still issuing, closed or failed.

```
409 CARD_NOT_ACTIVE
```

The card isn't switched on yet: e.g. an Apple Pay / Google Pay link or ?reveal=true before it is on. It switches on a few minutes after its first top-up; try again then.

```
400 BAD_AMOUNT / BAD_REQUEST / BAD_JSON
```

Check the request body.

```
400 BAD_CARDHOLDER
```

The cardholder details are missing a field or invalid (see POST /cards).

```
400 PHONE_REQUIRED / BAD_PHONE
```

New cards need the customer's mobile number in phone (international format, e.g. +14155550123); nothing was charged.

```
400 CARDHOLDER_REJECTED
```

The card issuer refused this phone number or these cardholder details; nothing was charged. Check them and try again.

```
404 NOT_FOUND / PAYMENT_NOT_FOUND
```

No such endpoint, or no such payment on your account.

```
409 CARD_RETIRED
```

A card issued before December 10, 2026 can't be topped up; nothing was charged. Issue a new card.

```
502 ISSUE_FAILED / TOPUP_FAILED
```

Refused right now; you were not charged. Retry later.

```
503 RETRY_SHORTLY
```

New cards only: issuing is busy for a moment; you were not charged. Retry after the Retry-After header, same Idempotency-Key is fine.

```
503 UNAVAILABLE / PROVIDER_BUSY
```

Card issuing is briefly unavailable or busy; nothing was charged. Retry after the Retry-After header (or in a minute).

```
500 INTERNAL
```

Something went wrong on our side; nothing was charged twice. Retry with the same Idempotency-Key.
