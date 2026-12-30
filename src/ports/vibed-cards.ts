import type { Usd } from "@/domain/money";

export type CardType = "standard" | "online";

export type VibedCard = {
  id: string;
  status: string;
  type: CardType;
  walletMethod: "link" | "none";
  clientRef: string | null;
  frozen: boolean;
  /** True until the card switches on, a few minutes after its first load. */
  activationPending: boolean;
  last4: string | null;
  balance: Usd | null;
  firstTopupMin: Usd | null;
};

/** Never store or log any field of this. Show it to the card's owner and drop it. */
export type CardDetails =
  | {
      kind: "inline";
      number: string;
      cvv: string;
      expiry: string;
      billingAddress: string | null;
    }
  | { kind: "url"; detailsUrl: string };

export type CardTransactionRow = {
  id: string;
  description: string | null;
  /** Signed: a purchase is negative, money coming back is positive. */
  amount: Usd;
  status: string;
  declineReason: string | null;
  date: number | null;
  /** The purchase a refund gives money back for, when Vibed names it. */
  purchaseId: string | null;
};

export type CardCode = {
  code: string;
  kind: string;
  receivedAt: number | null;
};

export type Cardholder = {
  first_name: string;
  last_name: string;
  birth_date: string;
  phone: string;
  country: string;
};

export type PaymentStatus =
  | "waiting"
  | "paid"
  | "processing"
  | "completed"
  | "failed"
  | "expired"
  | "underpaid";

export const PAYMENT_END_STATES: readonly PaymentStatus[] = [
  "completed",
  "failed",
  "expired",
  "underpaid",
];

export type Payment = {
  id: string;
  status: PaymentStatus;
  purpose: "card" | "topup";
  cardId: string | null;
  clientRef: string | null;
  /** What goes on the card. */
  amount: Usd;
  /** What Vibed charges for it. */
  price: Usd | null;
  /** Our fee, set account-wide in the Vibed dashboard. */
  fee: Usd | null;
  /** What the trader sends: price plus fee, in USDC on Solana. */
  payAmount: Usd | null;
  payAddress: string | null;
  checkoutUrl: string | null;
  solanaPayUrl: string | null;
  expiresAt: number | null;
  error: string | null;
};

export type CreatePaymentInput =
  | {
      type: "card";
      amount: Usd;
      clientRef: string;
      cardType: CardType;
      phone?: string;
      cardholder?: Cardholder;
      email?: string;
      name?: string;
    }
  | { type: "topup"; amount: Usd; clientRef: string; cardId: string };

export type IssueCardInput = {
  type: CardType;
  clientRef: string;
  phone?: string;
  cardholder?: Cardholder;
  email?: string;
  name?: string;
};

export type CardPrices = {
  cardIssue: Usd;
  /** Parts per million of the load: 3% is 30000. */
  topupFeePpm: bigint;
  topupFixedFee: Usd;
  topupMin: Usd;
  firstTopupMin: Usd;
};

export type Pricing = { standard: CardPrices; online: CardPrices };

export class VibedError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Seconds to wait before retrying with the same idempotency key. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
    this.name = "VibedError";
  }
}

/**
 * The Vibed Cards API routes Realized uses. Every POST takes an idempotency
 * key derived from our own row id, so a retry never charges twice.
 */
export interface VibedCards {
  pricing(): Promise<Pricing>;
  balance(): Promise<Usd>;

  createPayment(
    input: CreatePaymentInput,
    idempotencyKey: string,
  ): Promise<Payment>;
  getPayment(id: string): Promise<Payment>;

  issueCard(
    input: IssueCardInput,
    idempotencyKey: string,
  ): Promise<{ card: VibedCard; charged: Usd | null }>;
  topUp(
    cardId: string,
    amount: Usd,
    idempotencyKey: string,
  ): Promise<{ status: string; charged: Usd | null }>;
  listCards(clientRef?: string): Promise<VibedCard[]>;
  getCard(id: string): Promise<VibedCard>;
  revealCard(id: string): Promise<CardDetails>;
  cardTransactions(
    id: string,
    signal?: AbortSignal,
  ): Promise<{ rows: CardTransactionRow[]; stale: boolean }>;
  cardCodes(id: string): Promise<CardCode[]>;
  /** A fresh, short-lived Apple Pay / Google Pay link. Never store or log it. */
  walletLink(id: string): Promise<string>;
  freeze(id: string): Promise<void>;
  unfreeze(id: string): Promise<void>;
}

/** Routes that exist only with a vbd_test_ key. */
export interface VibedSandbox {
  payPayment(id: string): Promise<void>;
  simulateTransaction(
    cardId: string,
    input: { amount: Usd; merchant: string; outcome: "approved" | "declined" },
  ): Promise<void>;
  activate(cardId: string): Promise<void>;
  reset(): Promise<void>;
}

type EventBase = { id: string; createdAt: number | null; livemode: boolean };

export type PaymentEventType =
  | "payment.completed"
  | "payment.failed"
  | "payment.expired"
  | "payment.underpaid";

export type VibedEvent = EventBase &
  (
    | { type: "card.issued"; cardId: string; clientRef: string | null }
    | {
        type: "card.failed";
        cardId: string;
        clientRef: string | null;
        reason: string | null;
        refunded: Usd | null;
      }
    | {
        type: "card.notice";
        cardId: string;
        clientRef: string | null;
        amount: Usd;
        merchant: string;
        status: string;
        purchaseId: string | null;
      }
    | {
        type: "card.transaction";
        cardId: string;
        clientRef: string | null;
        transaction: CardTransactionRow;
      }
    | {
        type: "card.otp";
        cardId: string;
        clientRef: string | null;
        code: string;
        kind: string;
      }
    | {
        type: "topup.completed" | "topup.failed";
        cardId: string;
        clientRef: string | null;
        amount: Usd | null;
      }
    | { type: PaymentEventType; payment: Payment }
    | { type: "balance.low" | "test.ping" }
    | { type: "unknown"; rawType: string }
  );
