import { describe, expect, it } from "vitest";
import { FakeClock } from "@/adapters/clock";
import { createVibedCards } from "@/adapters/vibed/cards-http";
import { FakeVibed } from "@/adapters/vibed/fake-server";
import { parseUsd } from "@/domain/money";
import {
  type VibedCards,
  VibedError,
  type VibedSandbox,
} from "@/ports/vibed-cards";

/**
 * One contract, two targets. It always runs against the in-memory fake. It
 * also runs against the real Vibed sandbox when VIBED_API_KEY is a test key.
 */

const PHONE = "+14155550123";
const key = process.env.VIBED_API_KEY ?? "";
const hasSandboxKey = key.startsWith("vbd_test_");
let unique = 0;
const idem = (label: string) => `contract-${label}-${Date.now()}-${++unique}`;

function contract(name: string, make: () => VibedCards & VibedSandbox) {
  describe(`VibedCards contract: ${name}`, () => {
    const vibed = make();

    async function expectError(
      call: Promise<unknown>,
      status: number,
      code: string,
    ) {
      const error = await call.then(
        () => null,
        (caught) => caught,
      );
      expect(error).toBeInstanceOf(VibedError);
      expect(error).toMatchObject({ status, code });
    }

    async function newActiveCard(amount = 25) {
      const payment = await vibed.createPayment(
        {
          type: "card",
          cardType: "standard",
          amount: parseUsd(amount),
          clientRef: "contract_user",
          phone: PHONE,
        },
        idem("card"),
      );
      await vibed.payPayment(payment.id);
      const paid = await vibed.getPayment(payment.id);
      const cardId = paid.cardId as string;
      await vibed.activate(cardId);
      return { cardId, payment: paid };
    }

    it("lists prices without a key", async () => {
      const pricing = await vibed.pricing();
      expect(pricing.standard.cardIssue).toBeGreaterThan(0n);
      expect(pricing.standard.topupFeePpm).toBeGreaterThanOrEqual(0n);
      expect(pricing.standard.firstTopupMin).toBeGreaterThan(0n);
      expect(pricing.online.cardIssue).toBeGreaterThan(0n);
      expect(pricing.online.topupMin).toBeGreaterThan(0n);
    });

    it("creates a payment for a new card that waits for USDC", async () => {
      const amount = parseUsd(25);
      const payment = await vibed.createPayment(
        {
          type: "card",
          cardType: "standard",
          amount,
          clientRef: "contract_user",
          phone: PHONE,
        },
        idem("card"),
      );
      const pricing = await vibed.pricing();
      expect(payment.status).toBe("waiting");
      expect(payment.purpose).toBe("card");
      expect(payment.amount).toBe(amount);
      expect(payment.payAddress).toBeTruthy();
      expect(payment.solanaPayUrl).toMatch(/^solana:/);
      expect(payment.payAmount).toBeGreaterThanOrEqual(
        amount + pricing.standard.cardIssue,
      );
      expect(payment.expiresAt).toBeGreaterThan(0);
    });

    it("returns the same payment for the same idempotency key", async () => {
      const input = {
        type: "card" as const,
        cardType: "standard" as const,
        amount: parseUsd(25),
        clientRef: "contract_user",
        phone: PHONE,
      };
      const once = idem("same");
      const first = await vibed.createPayment(input, once);
      const second = await vibed.createPayment(input, once);
      expect(second.id).toBe(first.id);
    });

    it("walks a new card from paid to switched on", async () => {
      const payment = await vibed.createPayment(
        {
          type: "card",
          cardType: "standard",
          amount: parseUsd(25),
          clientRef: "contract_user",
          phone: PHONE,
        },
        idem("card"),
      );
      await vibed.payPayment(payment.id);
      const paid = await vibed.getPayment(payment.id);
      expect(paid.status).toBe("completed");
      const cardId = paid.cardId as string;
      expect(cardId).toMatch(/^pp_test_/);

      const pending = await vibed.getCard(cardId);
      expect(pending.activationPending).toBe(true);
      expect(pending.clientRef).toBe("contract_user");
      await expectError(vibed.revealCard(cardId), 409, "CARD_NOT_ACTIVE");
      await expectError(vibed.walletLink(cardId), 409, "CARD_NOT_ACTIVE");

      await vibed.activate(cardId);
      const active = await vibed.getCard(cardId);
      expect(active.activationPending).toBe(false);
      expect(active.balance).toBe(parseUsd(25));
      expect(active.last4).toMatch(/^.{4}$/);

      const details = await vibed.revealCard(cardId);
      if (details.kind === "inline") {
        expect(details.number).toMatch(/^\d{12,19}$/);
        expect(details.expiry).toMatch(/^\d{2}\/\d{2}$/);
      } else {
        expect(details.detailsUrl).toMatch(/^https:\/\//);
      }
      const link = await vibed.walletLink(cardId);
      expect(link).toMatch(/^https:\/\//);
      expect(await vibed.walletLink(cardId)).not.toBe(link);

      const mine = await vibed.listCards("contract_user");
      expect(mine.map((card) => card.id)).toContain(cardId);
    });

    it("loads an existing card through a top-up payment", async () => {
      const { cardId } = await newActiveCard(25);
      const topup = await vibed.createPayment(
        {
          type: "topup",
          cardId,
          amount: parseUsd(40),
          clientRef: "contract_user",
        },
        idem("topup"),
      );
      expect(topup.purpose).toBe("topup");
      expect(topup.cardId).toBe(cardId);
      await vibed.payPayment(topup.id);
      expect((await vibed.getPayment(topup.id)).status).toBe("completed");
      expect((await vibed.getCard(cardId)).balance).toBe(parseUsd(65));
    });

    it("records an approved purchase and a decline", async () => {
      const { cardId } = await newActiveCard(25);
      await vibed.simulateTransaction(cardId, {
        amount: parseUsd(12.5),
        merchant: "AMAZON",
        outcome: "approved",
      });
      await vibed.simulateTransaction(cardId, {
        amount: parseUsd(3),
        merchant: "COFFEE",
        outcome: "declined",
      });
      const { rows } = await vibed.cardTransactions(cardId);
      const purchase = rows.find((row) => row.description === "AMAZON");
      const decline = rows.find((row) => row.description === "COFFEE");
      expect(purchase?.amount).toBe(parseUsd(-12.5));
      expect(purchase?.declineReason).toBeNull();
      expect(decline?.declineReason).toBeTruthy();
      expect((await vibed.getCard(cardId)).balance).toBe(parseUsd(12.5));
    });

    it("freezes and unfreezes a card", async () => {
      const { cardId } = await newActiveCard();
      await vibed.freeze(cardId);
      expect((await vibed.getCard(cardId)).frozen).toBe(true);
      await vibed.unfreeze(cardId);
      expect((await vibed.getCard(cardId)).frozen).toBe(false);
    });

    it("lists verification codes as an array", async () => {
      const { cardId } = await newActiveCard();
      expect(Array.isArray(await vibed.cardCodes(cardId))).toBe(true);
    });

    it("refuses a standard card with no phone number", async () => {
      await expectError(
        vibed.createPayment(
          {
            type: "card",
            cardType: "standard",
            amount: parseUsd(25),
            clientRef: "contract_user",
          },
          idem("nophone"),
        ),
        400,
        "PHONE_REQUIRED",
      );
    });

    it("refuses a first load below the minimum", async () => {
      await expectError(
        vibed.createPayment(
          {
            type: "card",
            cardType: "standard",
            amount: parseUsd(1),
            clientRef: "contract_user",
            phone: PHONE,
          },
          idem("small"),
        ),
        400,
        "BAD_AMOUNT",
      );
    });

    it("answers 404 for a card that is not ours", async () => {
      await expectError(
        vibed.getCard("pp_test_missing"),
        404,
        "CARD_NOT_FOUND",
      );
    });

    it("reads the prepaid balance", async () => {
      expect(await vibed.balance()).toBeGreaterThanOrEqual(0n);
    });
  });
}

contract("in-memory fake", () => {
  const fake = new FakeVibed({ clock: new FakeClock() });
  return createVibedCards({ apiKey: fake.apiKey, fetch: fake.fetch });
});

if (hasSandboxKey) {
  contract("real sandbox", () => createVibedCards({ apiKey: key }));
} else {
  describe("VibedCards contract: real sandbox", () => {
    it.skip("skipped: VIBED_API_KEY is not a vbd_test_ key, so only the fake ran", () => {});
  });
}
