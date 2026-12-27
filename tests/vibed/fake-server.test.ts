import { beforeEach, describe, expect, it } from "vitest";
import { FakeClock, HOUR, MINUTE, SECOND } from "@/adapters/clock";
import { createVibedCards } from "@/adapters/vibed/cards-http";
import { FakeVibed } from "@/adapters/vibed/fake-server";
import { verifyVibedSignature } from "@/adapters/vibed/signature";
import { parseEvent } from "@/adapters/vibed/wire";
import { parseUsd } from "@/domain/money";
import { VibedError, type VibedEvent } from "@/ports/vibed-cards";

const PHONE = "+14155550123";

describe("the fake Vibed sandbox", () => {
  let clock: FakeClock;
  let fake: FakeVibed;
  let vibed: ReturnType<typeof createVibedCards>;
  let events: VibedEvent[];
  let deliveries: { rawBody: string; headers: Record<string, string> }[];

  beforeEach(() => {
    clock = new FakeClock();
    fake = new FakeVibed({ clock });
    vibed = createVibedCards({ apiKey: fake.apiKey, fetch: fake.fetch });
    events = [];
    deliveries = [];
    fake.onWebhook(async (rawBody, headers) => {
      deliveries.push({ rawBody, headers });
      events.push(parseEvent(JSON.parse(rawBody)));
    });
  });

  const types = () => events.map((event) => event.type);

  async function cardPayment(amount = 25) {
    return vibed.createPayment(
      {
        type: "card",
        cardType: "standard",
        amount: parseUsd(amount),
        clientRef: "usr_1",
        phone: PHONE,
      },
      `card-${amount}-${Math.random()}`,
    );
  }

  async function paidCard(amount = 25) {
    const payment = await cardPayment(amount);
    await vibed.payPayment(payment.id);
    return (await vibed.getPayment(payment.id)).cardId as string;
  }

  describe("webhooks", () => {
    it("signs each delivery and marks it as a test event", async () => {
      await paidCard();
      expect(await fake.deliverWebhooks()).toBe(2);
      expect(types()).toEqual(["card.issued", "payment.completed"]);
      for (const { rawBody, headers } of deliveries) {
        expect(
          verifyVibedSignature(
            rawBody,
            headers["x-vibed-signature"],
            fake.webhookSecret,
          ),
        ).toBe(true);
        expect(headers["x-vibed-test"]).toBe("1");
        expect(JSON.parse(rawBody).livemode).toBe(false);
      }
      expect(events.every((event) => event.livemode === false)).toBe(true);
    });

    it("holds deliveries until asked, then sends each once", async () => {
      await paidCard();
      expect(events).toEqual([]);
      expect(fake.pendingWebhooks).toBe(2);
      await fake.deliverWebhooks();
      expect(await fake.deliverWebhooks()).toBe(0);
      expect(events).toHaveLength(2);
    });

    it("gives every event its own id", async () => {
      await paidCard();
      await paidCard();
      await fake.deliverWebhooks();
      expect(new Set(events.map((event) => event.id)).size).toBe(events.length);
    });

    it("reports the payment with its card and amount", async () => {
      const cardId = await paidCard(25);
      await fake.deliverWebhooks();
      const completed = events.find((e) => e.type === "payment.completed");
      expect(completed).toMatchObject({
        payment: {
          status: "completed",
          purpose: "card",
          cardId,
          clientRef: "usr_1",
          amount: parseUsd(25),
        },
      });
    });

    it("sends card.transaction for a purchase, a decline and a refund", async () => {
      const cardId = await paidCard(25);
      await vibed.activate(cardId);
      await vibed.simulateTransaction(cardId, {
        amount: parseUsd(12.5),
        merchant: "AMAZON",
        outcome: "approved",
      });
      await vibed.simulateTransaction(cardId, {
        amount: parseUsd(900),
        merchant: "JEWELLER",
        outcome: "approved",
      });
      fake.refund(cardId, { amount: parseUsd(12.5), merchant: "AMAZON" });
      await fake.deliverWebhooks();
      const rows = events.flatMap((event) =>
        event.type === "card.transaction" ? [event] : [],
      );
      expect(rows.map((row) => row.transaction.amount)).toEqual([
        parseUsd(-12.5),
        parseUsd(-900),
        parseUsd(12.5),
      ]);
      expect(rows[0]).toMatchObject({ cardId, clientRef: "usr_1" });
      expect(rows[1].transaction.declineReason).toBe("insufficient_funds");
      expect(new Set(rows.map((row) => row.transaction.id)).size).toBe(3);
      expect((await vibed.getCard(cardId)).balance).toBe(parseUsd(25));
    });

    it("sends card.otp when a code arrives and lists it for 30 minutes", async () => {
      const cardId = await paidCard();
      fake.sendCode(cardId, "482913");
      await fake.deliverWebhooks();
      expect(events.at(-1)).toMatchObject({
        type: "card.otp",
        cardId,
        code: "482913",
        kind: "payment_3ds",
      });
      expect(await vibed.cardCodes(cardId)).toMatchObject([{ code: "482913" }]);
      clock.advance(31 * MINUTE);
      expect(await vibed.cardCodes(cardId)).toEqual([]);
    });
  });

  describe("activation", () => {
    it("switches a card on 30 seconds after its first load", async () => {
      const cardId = await paidCard();
      clock.advance(29 * SECOND);
      expect((await vibed.getCard(cardId)).activationPending).toBe(true);
      clock.advance(1 * SECOND);
      const card = await vibed.getCard(cardId);
      expect(card.activationPending).toBe(false);
      expect(card.balance).toBe(parseUsd(25));
    });

    it("cancels a card that is not on within 10 minutes and refunds it", async () => {
      const before = await vibed.balance();
      const payment = await cardPayment(25);
      await vibed.payPayment(payment.id);
      const cardId = (await vibed.getPayment(payment.id)).cardId as string;
      fake.neverActivate(cardId);
      clock.advance(10 * MINUTE);

      expect((await vibed.getCard(cardId)).status).toBe("failed");
      expect((await vibed.getPayment(payment.id)).status).toBe("failed");
      await fake.deliverWebhooks();
      expect(types()).toEqual([
        "card.issued",
        "payment.completed",
        "card.failed",
        "payment.failed",
      ]);
      const failed = events.find((event) => event.type === "card.failed");
      expect(failed).toMatchObject({ cardId, reason: "not_switched_on" });
      expect(await vibed.balance()).toBeGreaterThan(before);
    });

    it("has no switch-on wait for an online card", async () => {
      const payment = await vibed.createPayment(
        {
          type: "card",
          cardType: "online",
          amount: parseUsd(5),
          clientRef: "usr_1",
        },
        "online-1",
      );
      await vibed.payPayment(payment.id);
      const cardId = (await vibed.getPayment(payment.id)).cardId as string;
      const card = await vibed.getCard(cardId);
      expect(card).toMatchObject({
        type: "online",
        activationPending: false,
        walletMethod: "none",
      });
      await expect(vibed.walletLink(cardId)).rejects.toMatchObject({
        status: 409,
        code: "WALLET_NOT_SUPPORTED",
      });
    });
  });

  describe("payments", () => {
    it("prices a top-up as the load plus 3%, plus our fee", async () => {
      fake.partnerFeePpm = 20_000n;
      const cardId = await paidCard();
      const payment = await vibed.createPayment(
        { type: "topup", cardId, amount: parseUsd(100), clientRef: "usr_1" },
        "topup-1",
      );
      expect(payment.price).toBe(parseUsd(103));
      expect(payment.fee).toBe(parseUsd(2));
      expect(payment.payAmount).toBe(parseUsd(105));
    });

    it("prices a new card as the card plus the first load", async () => {
      const payment = await cardPayment(10);
      expect(payment.payAmount).toBe(parseUsd(20.1 + 10.3));
    });

    it("expires a payment nobody paid in 24 hours", async () => {
      const payment = await cardPayment();
      clock.advance(24 * HOUR);
      expect((await vibed.getPayment(payment.id)).status).toBe("expired");
      await fake.deliverWebhooks();
      expect(types()).toEqual(["payment.expired"]);
      await expect(vibed.payPayment(payment.id)).rejects.toBeInstanceOf(
        VibedError,
      );
    });

    it("marks a short transfer as underpaid", async () => {
      const payment = await cardPayment();
      fake.underpay(payment.id, parseUsd(5));
      expect((await vibed.getPayment(payment.id)).status).toBe("underpaid");
      await fake.deliverWebhooks();
      expect(types()).toEqual(["payment.underpaid"]);
    });

    it("fails a payment whose card step is refused", async () => {
      const payment = await cardPayment();
      fake.refusePayment(payment.id);
      await fake.deliverWebhooks();
      expect(events.at(-1)).toMatchObject({
        type: "payment.failed",
        payment: { id: payment.id, status: "failed", cardId: null },
      });
    });

    it("keeps a held payment in processing", async () => {
      const payment = await cardPayment();
      fake.holdPayment(payment.id);
      expect((await vibed.getPayment(payment.id)).status).toBe("processing");
    });

    it("applies the later-load minimum of 9 after the first load", async () => {
      const cardId = await paidCard();
      const topup = (amount: number) =>
        vibed.createPayment(
          {
            type: "topup",
            cardId,
            amount: parseUsd(amount),
            clientRef: "usr_1",
          },
          `min-${amount}`,
        );
      await expect(topup(8.99)).rejects.toMatchObject({ code: "BAD_AMOUNT" });
      expect((await topup(9)).status).toBe("waiting");
    });
  });

  describe("the prepaid balance", () => {
    it("starts at 1,000 and pays for a card issued from it", async () => {
      expect(await vibed.balance()).toBe(parseUsd(1000));
      const { card, charged } = await vibed.issueCard(
        { type: "standard", clientRef: "usr_1", phone: PHONE },
        "issue-1",
      );
      expect(charged).toBe(parseUsd(20.1));
      expect(card.activationPending).toBe(true);
      expect(await vibed.balance()).toBe(parseUsd(979.9));
    });

    it("charges once when the same issue is retried", async () => {
      const input = {
        type: "standard" as const,
        clientRef: "usr_1",
        phone: PHONE,
      };
      const first = await vibed.issueCard(input, "issue-retry");
      const second = await vibed.issueCard(input, "issue-retry");
      expect(second.card.id).toBe(first.card.id);
      expect(await vibed.balance()).toBe(parseUsd(979.9));
      expect(await vibed.listCards()).toHaveLength(1);
    });

    it("loads a card from the balance and sends topup.completed", async () => {
      const { card } = await vibed.issueCard(
        { type: "standard", clientRef: "usr_1", phone: PHONE },
        "issue-2",
      );
      const result = await vibed.topUp(card.id, parseUsd(50), "topup-2");
      expect(result).toEqual({ status: "processing", charged: parseUsd(51.5) });
      await fake.deliverWebhooks();
      expect(events.at(-1)).toMatchObject({
        type: "topup.completed",
        cardId: card.id,
        amount: parseUsd(50),
      });
    });

    it("answers 402 when the balance can't pay, and warns when it runs low", async () => {
      const { card } = await vibed.issueCard(
        { type: "standard", clientRef: "usr_1", phone: PHONE },
        "issue-3",
      );
      await vibed.topUp(card.id, parseUsd(940), "big");
      await expect(
        vibed.topUp(card.id, parseUsd(100), "too-big"),
      ).rejects.toMatchObject({ status: 402, code: "INSUFFICIENT_BALANCE" });
      await fake.deliverWebhooks();
      expect(types()).toContain("balance.low");
    });

    it("starts over on reset", async () => {
      await paidCard();
      await vibed.reset();
      expect(await vibed.balance()).toBe(parseUsd(1000));
      expect(await vibed.listCards()).toEqual([]);
    });
  });

  describe("errors", () => {
    it("rejects a wrong API key", async () => {
      const wrong = createVibedCards({
        apiKey: "vbd_test_wrong",
        fetch: fake.fetch,
      });
      await expect(wrong.balance()).rejects.toMatchObject({
        status: 401,
        code: "UNAUTHORIZED",
      });
    });

    it("rejects a phone number that is not international", async () => {
      await expect(
        vibed.createPayment(
          {
            type: "card",
            cardType: "standard",
            amount: parseUsd(25),
            clientRef: "usr_1",
            phone: "555-0123",
          },
          "bad-phone",
        ),
      ).rejects.toMatchObject({ status: 400, code: "BAD_PHONE" });
    });

    it("passes Retry-After on when the card system is busy, then recovers", async () => {
      const cardId = await paidCard();
      fake.busyOnce(7);
      await expect(vibed.getCard(cardId)).rejects.toMatchObject({
        status: 503,
        code: "PROVIDER_BUSY",
        retryAfter: 7,
      });
      expect((await vibed.getCard(cardId)).id).toBe(cardId);
    });

    it("answers details_url when the card system shows details on its own page", async () => {
      fake.detailsMode = "url";
      const cardId = await paidCard();
      await vibed.activate(cardId);
      const first = await vibed.revealCard(cardId);
      const second = await vibed.revealCard(cardId);
      expect(first.kind).toBe("url");
      expect(second).not.toEqual(first);
    });
  });
});

describe("the HTTP adapter", () => {
  it("sends the bearer key, the idempotency key and a JSON body", async () => {
    const calls: Request[] = [];
    const fake = new FakeVibed({ clock: new FakeClock() });
    const vibed = createVibedCards({
      apiKey: fake.apiKey,
      fetch: async (input, init) => {
        calls.push(new Request(input, init));
        return fake.fetch(input, init);
      },
    });
    await vibed.createPayment(
      {
        type: "card",
        cardType: "standard",
        amount: parseUsd(20.1),
        clientRef: "usr_1",
        phone: PHONE,
      },
      "swp_1",
    );
    const [request] = calls;
    expect(request.url).toBe("https://vibed.cards/api/v1/payments");
    expect(request.method).toBe("POST");
    expect(request.headers.get("Authorization")).toBe(`Bearer ${fake.apiKey}`);
    expect(request.headers.get("Idempotency-Key")).toBe("swp_1");
    expect(await request.json()).toEqual({
      type: "card",
      amount_usd: 20.1,
      client_ref: "usr_1",
      card_type: "standard",
      phone: PHONE,
    });
  });

  it("asks for prices without sending the key", async () => {
    const calls: Request[] = [];
    const fake = new FakeVibed({ clock: new FakeClock() });
    const vibed = createVibedCards({
      apiKey: "vbd_live_secret",
      fetch: async (input, init) => {
        calls.push(new Request(input, init));
        return fake.fetch(input, init);
      },
    });
    await vibed.pricing();
    expect(calls[0].headers.get("Authorization")).toBeNull();
  });
});
