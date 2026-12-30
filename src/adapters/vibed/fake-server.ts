import { createHmac } from "node:crypto";
import { MINUTE, SECOND } from "@/adapters/clock";
import {
  addUsd,
  mulDiv,
  parseUsd,
  subUsd,
  type Usd,
  usdToDecimal,
  usdToNumber,
  ZERO_USD,
} from "@/domain/money";
import type { Clock } from "@/ports/clock";
import type { CardType, PaymentStatus } from "@/ports/vibed-cards";

/**
 * An in-memory copy of the Vibed sandbox that speaks the same JSON over a
 * fetch function. The real HTTP adapter runs on top of it, so tests and
 * REALIZED_FAKES=1 use the same request and parsing code as production.
 *
 * Lines marked GUESS copy docs/VIBED.md "Unknowns". Fix them here and in
 * wire.ts once a real sandbox response is recorded.
 */

export type WebhookHandler = (
  rawBody: string,
  headers: Record<string, string>,
) => Promise<unknown>;

type Json = Record<string, unknown>;

type Transaction = {
  id: string;
  description: string;
  amount: Usd;
  status: "success" | "declined";
  declineReason: string | null;
  date: number;
  /** The purchase a refund is for. */
  original?: string;
};

type Card = {
  id: string;
  type: CardType;
  clientRef: string | null;
  name: string | null;
  email: string | null;
  createdAt: number;
  status: "active" | "frozen" | "failed";
  firstTopupAt: number | null;
  activated: boolean;
  neverActivate: boolean;
  balance: Usd;
  /** Everything our balance paid for this card, refunded if it is cancelled. */
  charged: Usd;
  transactions: Transaction[];
  codes: { code: string; kind: string; receivedAt: number }[];
};

type Payment = {
  id: string;
  status: PaymentStatus;
  purpose: "card" | "topup";
  cardType: CardType | null;
  cardId: string | null;
  clientRef: string | null;
  email: string | null;
  name: string | null;
  amount: Usd;
  price: Usd;
  fee: Usd;
  payAmount: Usd;
  payAddress: string;
  expiresAt: number;
  received: Usd | null;
  error: string | null;
};

type Prices = {
  card_issue_usd: number;
  topup_fee_percent: number;
  topup_fixed_fee_usd: number;
  topup_min_usd: number;
  first_topup_min_usd: number;
};

const STANDARD: Prices = {
  card_issue_usd: 20.1,
  topup_fee_percent: 3,
  topup_fixed_fee_usd: 0,
  topup_min_usd: 9,
  first_topup_min_usd: 10,
};
const ONLINE: Prices = {
  card_issue_usd: 10.05,
  topup_fee_percent: 3.8,
  topup_fixed_fee_usd: 0.1,
  topup_min_usd: 5,
  first_topup_min_usd: 5,
};

const START_BALANCE = parseUsd(1000);
const LOW_BALANCE = parseUsd(25);
const ACTIVATION_WAIT = 30 * SECOND;
const ACTIVATION_LIMIT = 10 * MINUTE;
const PAYMENT_LIFE = 24 * 60 * MINUTE;
const CODE_LIFE = 30 * MINUTE;
const CENT = 10_000n;
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const PHONE = /^\+[1-9]\d{7,14}$/;

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly retryAfter?: number,
  ) {
    super(message);
  }
}

export type FakeVibedOptions = {
  clock: Clock;
  apiKey?: string;
  webhookSecret?: string;
  /** Our account-wide fee on each payment, in parts per million of the load. */
  partnerFeePpm?: bigint;
  /** "url" makes ?reveal=true answer a single-use details_url. */
  detailsMode?: "inline" | "url";
};

export class FakeVibed {
  readonly apiKey: string;
  readonly webhookSecret: string;
  detailsMode: "inline" | "url";
  partnerFeePpm: bigint;

  private readonly clock: Clock;
  private balance = START_BALANCE;
  private cards = new Map<string, Card>();
  private payments = new Map<string, Payment>();
  private idempotent = new Map<string, { status: number; body: Json }>();
  private queue: { rawBody: string; headers: Record<string, string> }[] = [];
  private handler: WebhookHandler | null = null;
  private counter = 0;
  private busyFor: number | null = null;
  private wasLow = false;

  constructor(options: FakeVibedOptions) {
    this.clock = options.clock;
    this.apiKey = options.apiKey ?? "vbd_test_fake";
    this.webhookSecret = options.webhookSecret ?? "whsec_fake";
    this.partnerFeePpm = options.partnerFeePpm ?? 0n;
    this.detailsMode = options.detailsMode ?? "inline";
  }

  // ---- what a test or the dev panel may do beyond the sandbox routes ----

  onWebhook(handler: WebhookHandler): void {
    this.handler = handler;
  }

  get pendingWebhooks(): number {
    return this.queue.length;
  }

  /** Sends every queued webhook to the handler, in order. Returns the count. */
  async deliverWebhooks(): Promise<number> {
    this.tick();
    let sent = 0;
    while (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next && this.handler) await this.handler(next.rawBody, next.headers);
      sent += 1;
    }
    return sent;
  }

  /** Applies everything the clock has made due: switch-ons, cancels, expiries. */
  tick(): void {
    const now = this.clock.now();
    for (const card of this.cards.values()) {
      if (card.status === "failed" || card.activated || !card.firstTopupAt) {
        continue;
      }
      if (!card.neverActivate && now >= card.firstTopupAt + ACTIVATION_WAIT) {
        card.activated = true;
      } else if (
        card.neverActivate &&
        now >= card.firstTopupAt + ACTIVATION_LIMIT
      ) {
        this.cancelCard(card);
      }
    }
    for (const payment of this.payments.values()) {
      if (payment.status === "waiting" && now >= payment.expiresAt) {
        payment.status = "expired";
        this.emit("payment.expired", { payment: this.paymentJson(payment) });
      }
    }
  }

  /** The card system never switches this card on, so Vibed cancels it. */
  neverActivate(cardId: string): void {
    this.card(cardId).neverActivate = true;
  }

  /** Less than pay_amount arrives. */
  underpay(paymentId: string, amount: Usd): void {
    const payment = this.payment(paymentId);
    this.requireWaiting(payment);
    payment.status = "underpaid";
    payment.received = amount;
    this.balance = addUsd(this.balance, amount);
    this.emit("payment.underpaid", { payment: this.paymentJson(payment) });
  }

  /** The trader pays, but the card step is refused. The money is in our balance. */
  refusePayment(paymentId: string): void {
    const payment = this.payment(paymentId);
    this.requireWaiting(payment);
    payment.status = "failed";
    payment.received = payment.payAmount;
    payment.error = "card_step_refused";
    this.balance = addUsd(this.balance, payment.price);
    this.emit("payment.failed", { payment: this.paymentJson(payment) });
  }

  /** The trader's transfer is seen, but the card provider has not confirmed the load. */
  holdPayment(paymentId: string): void {
    const payment = this.payment(paymentId);
    this.requireWaiting(payment);
    payment.status = "processing";
    payment.received = payment.payAmount;
  }

  sendCode(cardId: string, code: string, kind = "payment_3ds"): void {
    const card = this.card(cardId);
    card.codes.push({ code, kind, receivedAt: this.clock.now() });
    this.emit("card.otp", { ...this.ref(card), code, kind });
  }

  // GUESS (VIBED.md unknown 2): a refund is a new transaction with a positive amount.
  // `of` names its purchase, as Vibed might.
  refund(
    cardId: string,
    input: { amount: Usd; merchant: string; of?: string },
  ): string {
    const card = this.card(cardId);
    card.balance = addUsd(card.balance, input.amount);
    return this.record(card, {
      description: input.merchant,
      amount: input.amount,
      status: "success",
      declineReason: null,
      original: input.of,
    });
  }

  /** The next request answers 503 PROVIDER_BUSY with this Retry-After. */
  busyOnce(retryAfterSeconds: number): void {
    this.busyFor = retryAfterSeconds;
  }

  // ---- the HTTP surface ----

  fetch: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1/, "");
    try {
      const body = await this.readBody(request);
      if (path !== "/pricing") this.authorize(request);
      if (this.busyFor !== null) {
        const retryAfter = this.busyFor;
        this.busyFor = null;
        throw new HttpError(
          503,
          "PROVIDER_BUSY",
          "Busy for a moment",
          retryAfter,
        );
      }
      this.tick();
      const key = request.headers.get("Idempotency-Key");
      const slot = key ? `${request.method} ${path} ${key}` : null;
      const seen = slot ? this.idempotent.get(slot) : undefined;
      if (seen) return this.respond(seen.status, seen.body);
      const answer = this.route(request.method, path, url, body);
      if (slot) this.idempotent.set(slot, answer);
      return this.respond(answer.status, answer.body);
    } catch (error) {
      if (!(error instanceof HttpError)) throw error;
      return this.respond(
        error.status,
        { error: error.code, message: error.message },
        error.retryAfter,
      );
    }
  };

  private respond(status: number, body: Json, retryAfter?: number): Response {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (retryAfter) headers["Retry-After"] = String(retryAfter);
    return new Response(JSON.stringify({ ...body, livemode: false }), {
      status,
      headers,
    });
  }

  private async readBody(request: Request): Promise<Json> {
    if (request.method !== "POST") return {};
    const text = await request.text();
    if (!text) return {};
    try {
      const json = JSON.parse(text);
      if (typeof json === "object" && json !== null) return json as Json;
    } catch {
      // falls through
    }
    throw new HttpError(400, "BAD_JSON", "The body is not a JSON object");
  }

  private authorize(request: Request): void {
    if (request.headers.get("Authorization") !== `Bearer ${this.apiKey}`) {
      throw new HttpError(401, "UNAUTHORIZED", "Missing or wrong API key");
    }
  }

  private route(
    method: string,
    path: string,
    url: URL,
    body: Json,
  ): { status: number; body: Json } {
    const ok = (json: Json, status = 200) => ({ status, body: json });
    type Handler = (id: string) => { status: number; body: Json };
    const routes: [string, RegExp, Handler][] = [
      ["GET", /^\/pricing$/, () => ok({ ...STANDARD, online_card: ONLINE })],
      [
        "GET",
        /^\/balance$/,
        () => ok({ balance_usd: usdToNumber(this.balance) }),
      ],
      ["POST", /^\/cards$/, () => ok(this.issueCard(body), 201)],
      [
        "GET",
        /^\/cards$/,
        () => {
          const ref = url.searchParams.get("client_ref");
          const cards = [...this.cards.values()]
            .filter((card) => !ref || card.clientRef === ref)
            .reverse();
          return ok({ data: cards.map((card) => this.cardJson(card)) });
        },
      ],
      ["POST", /^\/payments$/, () => ok(this.createPayment(body))],
      [
        "POST",
        /^\/sandbox\/reset$/,
        () => {
          this.reset();
          return ok({ balance_usd: usdToNumber(this.balance) });
        },
      ],
      [
        "GET",
        /^\/payments\/([^/]+)$/,
        (id) => ok(this.paymentJson(this.payment(id))),
      ],
      [
        "GET",
        /^\/cards\/([^/]+)$/,
        (id) => {
          const card = this.card(id);
          if (url.searchParams.get("reveal") !== "true") {
            return ok(this.cardJson(card));
          }
          this.requireOn(card);
          return ok({ ...this.cardJson(card), ...this.details(card) });
        },
      ],
      [
        "GET",
        /^\/cards\/([^/]+)\/transactions$/,
        (id) => {
          const rows = [...this.card(id).transactions].reverse();
          return ok({ data: rows.map(transactionJson) });
        },
      ],
      [
        "GET",
        /^\/cards\/([^/]+)\/codes$/,
        (id) => {
          const since = this.clock.now() - CODE_LIFE;
          const codes = this.card(id).codes.filter(
            (c) => c.receivedAt >= since,
          );
          return ok({
            codes: codes.map((c) => ({
              code: c.code,
              kind: c.kind,
              received_at: new Date(c.receivedAt).toISOString(),
            })),
            wallet_code_status: "none",
          });
        },
      ],
      [
        "POST",
        /^\/cards\/([^/]+)\/topup$/,
        (id) => ok(this.topUp(this.card(id), body), 202),
      ],
      [
        "POST",
        /^\/cards\/([^/]+)\/wallet-code$/,
        (id) => {
          const card = this.card(id);
          if (card.type === "online") {
            throw new HttpError(
              409,
              "WALLET_NOT_SUPPORTED",
              "An online virtual card can't be added to a wallet",
            );
          }
          this.requireOn(card);
          return ok({
            id: card.id,
            status: "link",
            wallet_link: `https://vibed.cards/test-wallet/${this.next("wl")}`,
          });
        },
      ],
      [
        "POST",
        /^\/cards\/([^/]+)\/(?:un)?freeze$/,
        (id) => {
          const card = this.card(id);
          this.requireUsable(card);
          card.status = path.endsWith("/unfreeze") ? "active" : "frozen";
          return ok({ id: card.id, status: card.status });
        },
      ],
      [
        "POST",
        /^\/sandbox\/payments\/([^/]+)\/pay$/,
        (id) => ok(this.pay(this.payment(id))),
      ],
      [
        "POST",
        /^\/sandbox\/cards\/([^/]+)\/transactions$/,
        (id) => ok(this.purchase(this.card(id), body)),
      ],
      [
        "POST",
        /^\/sandbox\/cards\/([^/]+)\/activate$/,
        (id) => {
          const card = this.card(id);
          this.requireUsable(card);
          if (!card.firstTopupAt) {
            throw new HttpError(
              409,
              "CARD_NOT_ACTIVE",
              "The virtual card needs its first top-up before it can switch on",
            );
          }
          card.activated = true;
          return ok(this.cardJson(card));
        },
      ],
    ];
    for (const [verb, pattern, handler] of routes) {
      const found = verb === method ? pattern.exec(path) : null;
      if (found) return handler(decodeURIComponent(found[1] ?? ""));
    }
    throw new HttpError(
      404,
      "NOT_FOUND",
      `No such endpoint: ${method} ${path}`,
    );
  }

  // ---- cards ----

  private issueCard(body: Json): Json {
    const type = cardType(body.type);
    const prices = type === "online" ? ONLINE : STANDARD;
    checkHolder(type, body);
    const price = parseUsd(prices.card_issue_usd);
    this.charge(price);
    const card = this.newCard(type, body, price);
    return {
      card: this.cardJson(card),
      charged_usd: usdToNumber(price),
      balance_usd: usdToNumber(this.balance),
    };
  }

  private newCard(type: CardType, from: Json, charged: Usd): Card {
    const card: Card = {
      id: this.next("pp_test"),
      type,
      clientRef: text(from.client_ref),
      name: text(from.name),
      email: text(from.email),
      createdAt: this.clock.now(),
      status: "active",
      firstTopupAt: null,
      // An online card has no switch-on wait.
      activated: type === "online",
      neverActivate: false,
      balance: ZERO_USD,
      charged,
      transactions: [],
      codes: [],
    };
    this.cards.set(card.id, card);
    this.emit("card.issued", { ...this.ref(card), status: "active" });
    return card;
  }

  private topUp(card: Card, body: Json): Json {
    this.requireUsable(card);
    const amount = amountOf(body.amount);
    this.checkMinimum(card.type, amount, card.firstTopupAt === null);
    const price = topupPrice(card.type, amount);
    this.charge(price);
    this.load(card, amount, price);
    // GUESS (VIBED.md unknown 5): the event carries amount_usd.
    this.emit("topup.completed", {
      ...this.ref(card),
      amount_usd: usdToNumber(amount),
    });
    return {
      card_id: card.id,
      amount_usd: usdToNumber(amount),
      charged_usd: usdToNumber(price),
      status: "processing",
      balance_usd: usdToNumber(this.balance),
    };
  }

  private load(card: Card, amount: Usd, charged: Usd): void {
    card.balance = addUsd(card.balance, amount);
    card.charged = addUsd(card.charged, charged);
    card.firstTopupAt ??= this.clock.now();
  }

  private cancelCard(card: Card): void {
    card.status = "failed";
    this.balance = addUsd(this.balance, card.charged);
    this.emit("card.failed", {
      ...this.ref(card),
      status: "failed",
      reason: "not_switched_on",
      refunded_usd: usdToNumber(card.charged),
    });
    for (const payment of this.payments.values()) {
      if (payment.cardId === card.id && payment.status === "completed") {
        payment.status = "failed";
        payment.error = "card_cancelled";
        this.emit("payment.failed", { payment: this.paymentJson(payment) });
      }
    }
  }

  private purchase(card: Card, body: Json): Json {
    this.requireOn(card);
    const amount = amountOf(body.amount_usd);
    const merchant = text(body.merchant) ?? "TEST MERCHANT";
    let reason: string | null = null;
    if (body.outcome === "declined") reason = "declined_by_test";
    else if (card.status === "frozen") reason = "card_frozen";
    else if (amount > card.balance) reason = "insufficient_funds";
    if (!reason) card.balance = subUsd(card.balance, amount);
    const id = this.record(card, {
      description: merchant,
      amount: -amount as Usd,
      status: reason ? "declined" : "success",
      declineReason: reason,
    });
    return { id, status: reason ? "declined" : "success" };
  }

  private record(card: Card, row: Omit<Transaction, "id" | "date">): string {
    const transaction = {
      ...row,
      id: this.next("tx_test"),
      date: this.clock.now(),
    };
    card.transactions.push(transaction);
    // GUESS (VIBED.md unknown 1): the row's fields plus card_id and client_ref.
    this.emit("card.transaction", {
      ...this.ref(card),
      ...transactionJson(transaction),
    });
    return transaction.id;
  }

  private details(card: Card): Json {
    if (this.detailsMode === "url") {
      return {
        details_url: `https://vibed.cards/test-details/${this.next("du")}`,
      };
    }
    return {
      number: `424242424242${last4(card)}`,
      cvv: "123",
      expiry: "12/29",
      billing_address: "1 Test Street, Testville",
      name: card.name ?? "TEST CARDHOLDER",
    };
  }

  private cardJson(card: Card): Json {
    const pending = !card.activated && card.status !== "failed";
    const prices = card.type === "online" ? ONLINE : STANDARD;
    return {
      id: card.id,
      status: card.status,
      type: card.type,
      wallet_method: card.type === "online" ? "none" : "link",
      first_topup_min_usd: prices.first_topup_min_usd,
      client_ref: card.clientRef,
      name: card.name,
      email: card.email,
      frozen: card.status === "frozen",
      created_at: new Date(card.createdAt).toISOString(),
      ...(pending
        ? { activation_pending: true }
        : { last4: last4(card), balance_usd: usdToNumber(card.balance) }),
    };
  }

  // ---- payments ----

  private createPayment(body: Json): Json {
    const purpose =
      body.type === "card" || (!body.type && !body.card_id) ? "card" : "topup";
    const amount = amountOf(body.amount_usd);
    let type: CardType;
    let price: Usd;
    let cardId: string | null = null;
    if (purpose === "card") {
      type = cardType(body.card_type);
      checkHolder(type, body);
      this.checkMinimum(type, amount, true);
      const prices = type === "online" ? ONLINE : STANDARD;
      price = addUsd(parseUsd(prices.card_issue_usd), topupPrice(type, amount));
    } else {
      const card = this.card(text(body.card_id) ?? "");
      this.requireUsable(card);
      type = card.type;
      cardId = card.id;
      this.checkMinimum(type, amount, card.firstTopupAt === null);
      price = topupPrice(type, amount);
    }
    const fee = toCents(mulDiv(amount, this.partnerFeePpm, 1_000_000n, "up"));
    const id = this.next("pay_test");
    const payment: Payment = {
      id,
      status: "waiting",
      purpose,
      cardType: purpose === "card" ? type : null,
      cardId,
      clientRef: text(body.client_ref),
      email: text(body.email),
      name: text(body.name),
      amount,
      price,
      fee,
      payAmount: addUsd(price, fee),
      payAddress: `FakePay${id.replaceAll("_", "")}`,
      expiresAt: this.clock.now() + PAYMENT_LIFE,
      received: null,
      error: null,
    };
    this.payments.set(id, payment);
    return this.paymentJson(payment);
  }

  private pay(payment: Payment): Json {
    this.requireWaiting(payment);
    payment.received = payment.payAmount;
    let card: Card;
    if (payment.purpose === "card") {
      const type = payment.cardType ?? "standard";
      const prices = type === "online" ? ONLINE : STANDARD;
      card = this.newCard(
        type,
        {
          client_ref: payment.clientRef,
          name: payment.name,
          email: payment.email,
        },
        parseUsd(prices.card_issue_usd),
      );
      payment.cardId = card.id;
      this.load(card, payment.amount, topupPrice(type, payment.amount));
    } else {
      card = this.card(payment.cardId ?? "");
      this.load(card, payment.amount, payment.price);
    }
    payment.status = "completed";
    this.emit("payment.completed", { payment: this.paymentJson(payment) });
    return this.paymentJson(payment);
  }

  private paymentJson(payment: Payment): Json {
    const pay = usdToDecimal(payment.payAmount);
    return {
      id: payment.id,
      object: "payment",
      status: payment.status,
      purpose: payment.purpose,
      card_type: payment.cardType,
      card_id: payment.cardId,
      client_ref: payment.clientRef,
      amount_usd: usdToNumber(payment.amount),
      price_usd: usdToNumber(payment.price),
      fee_usd: usdToNumber(payment.fee),
      pay_amount: usdToNumber(payment.payAmount),
      pay_currency: "USDC",
      pay_network: "solana",
      pay_address: payment.payAddress,
      checkout_url: `https://vibed.cards/pay/${payment.id}`,
      solana_pay_url: `solana:${payment.payAddress}?amount=${pay}&spl-token=${USDC_MINT}`,
      expires_at: new Date(payment.expiresAt).toISOString(),
      received_usdc:
        payment.received === null ? null : usdToNumber(payment.received),
      error: payment.error,
    };
  }

  // ---- shared ----

  private reset(): void {
    this.balance = START_BALANCE;
    this.cards.clear();
    this.payments.clear();
    this.idempotent.clear();
    this.queue = [];
    this.wasLow = false;
  }

  private charge(price: Usd): void {
    if (price > this.balance) {
      throw new HttpError(
        402,
        "INSUFFICIENT_BALANCE",
        "The API balance is too low",
      );
    }
    this.balance = subUsd(this.balance, price);
    const low = this.balance < LOW_BALANCE;
    if (low && !this.wasLow) {
      this.emit("balance.low", { balance_usd: usdToNumber(this.balance) });
    }
    this.wasLow = low;
  }

  private checkMinimum(type: CardType, amount: Usd, first: boolean): void {
    const prices = type === "online" ? ONLINE : STANDARD;
    const minimum = first ? prices.first_topup_min_usd : prices.topup_min_usd;
    if (amount < parseUsd(minimum)) {
      throw new HttpError(400, "BAD_AMOUNT", `The minimum is ${minimum} USD`);
    }
  }

  private card(id: string): Card {
    const card = this.cards.get(id);
    if (!card)
      throw new HttpError(404, "CARD_NOT_FOUND", "No such virtual card");
    return card;
  }

  private payment(id: string): Payment {
    const payment = this.payments.get(id);
    if (!payment) {
      throw new HttpError(404, "PAYMENT_NOT_FOUND", "No such payment");
    }
    return payment;
  }

  private requireUsable(card: Card): void {
    if (card.status === "failed") {
      throw new HttpError(409, "CARD_NOT_READY", "The virtual card failed");
    }
  }

  private requireOn(card: Card): void {
    this.requireUsable(card);
    if (!card.activated) {
      throw new HttpError(
        409,
        "CARD_NOT_ACTIVE",
        "The virtual card isn't switched on yet",
      );
    }
  }

  private requireWaiting(payment: Payment): void {
    if (payment.status !== "waiting") {
      throw new HttpError(
        409,
        "PAYMENT_NOT_WAITING",
        `The payment is ${payment.status}`,
      );
    }
  }

  private ref(card: Card): Json {
    return { card_id: card.id, client_ref: card.clientRef };
  }

  private next(prefix: string): string {
    this.counter += 1;
    return `${prefix}_${this.counter.toString().padStart(4, "0")}`;
  }

  private emit(type: string, data: Json): void {
    const rawBody = JSON.stringify({
      id: this.next("evt_test"),
      type,
      created_at: new Date(this.clock.now()).toISOString(),
      livemode: false,
      data,
    });
    this.queue.push({
      rawBody,
      headers: {
        "content-type": "application/json",
        "x-vibed-signature": createHmac("sha256", this.webhookSecret)
          .update(rawBody)
          .digest("hex"),
        "x-vibed-test": "1",
      },
    });
  }
}

function text(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function cardType(value: unknown): CardType {
  if (value === undefined || value === null || value === "standard") {
    return "standard";
  }
  if (value === "online") return "online";
  throw new HttpError(
    400,
    "BAD_REQUEST",
    'type must be "standard" or "online"',
  );
}

function checkHolder(type: CardType, body: Json): void {
  if (type === "online") return;
  const holder = body.cardholder;
  const phone =
    typeof holder === "object" && holder !== null
      ? (holder as Json).phone
      : body.phone;
  if (typeof phone !== "string" || phone === "") {
    throw new HttpError(
      400,
      "PHONE_REQUIRED",
      "A new virtual card needs a mobile number",
    );
  }
  if (!PHONE.test(phone)) {
    throw new HttpError(
      400,
      "BAD_PHONE",
      "Not a mobile number in international format",
    );
  }
}

function amountOf(value: unknown): Usd {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new HttpError(
      400,
      "BAD_AMOUNT",
      "The amount must be a positive number",
    );
  }
  return parseUsd(value);
}

function toCents(amount: Usd): Usd {
  return (((amount + CENT - 1n) / CENT) * CENT) as Usd;
}

function topupPrice(type: CardType, amount: Usd): Usd {
  const prices = type === "online" ? ONLINE : STANDARD;
  const ppm = BigInt(Math.round(prices.topup_fee_percent * 10_000));
  const fee = mulDiv(amount, ppm, 1_000_000n, "up");
  return toCents(
    addUsd(addUsd(amount, fee), parseUsd(prices.topup_fixed_fee_usd)),
  );
}

function last4(card: Card): string {
  return card.id.slice(-4);
}

function transactionJson(row: Transaction): Json {
  return {
    id: row.id,
    description: row.description,
    amount_usd: usdToNumber(row.amount),
    status: row.status,
    decline_reason: row.declineReason,
    date: new Date(row.date).toISOString(),
    ...(row.original ? { original_transaction_id: row.original } : {}),
  };
}
