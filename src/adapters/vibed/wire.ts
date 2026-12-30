import { parseDecimal, parseUsd, type Usd } from "@/domain/money";
import type {
  CardCode,
  CardDetails,
  CardPrices,
  CardTransactionRow,
  Payment,
  PaymentStatus,
  Pricing,
  VibedCard,
  VibedEvent,
} from "@/ports/vibed-cards";

/**
 * Vibed JSON to our types. Everything Vibed sends is checked here, once, and
 * trusted after. Money becomes Usd here and never travels as a float past it.
 */

type Json = Record<string, unknown>;

export class WireError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WireError";
  }
}

export function asObject(value: unknown, what: string): Json {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new WireError(`${what} is not an object`);
  }
  return value as Json;
}

function asArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) throw new WireError(`${what} is not a list`);
  return value;
}

function str(json: Json, key: string): string {
  const value = json[key];
  if (typeof value !== "string" || value === "") {
    throw new WireError(`"${key}" is missing`);
  }
  return value;
}

function optStr(json: Json, key: string): string | null {
  const value = json[key];
  return typeof value === "string" && value !== "" ? value : null;
}

function optUsd(json: Json, key: string): Usd | null {
  const value = json[key];
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" && typeof value !== "string") {
    throw new WireError(`"${key}" is not an amount`);
  }
  try {
    return parseUsd(value);
  } catch {
    throw new WireError(`"${key}" is not an amount`);
  }
}

function usd(json: Json, key: string): Usd {
  const value = optUsd(json, key);
  if (value === null) throw new WireError(`"${key}" is missing`);
  return value;
}

function optTime(json: Json, key: string): number | null {
  const value = json[key];
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

export function parseCard(value: unknown): VibedCard {
  const json = asObject(value, "card");
  const type = json.type === "online" ? "online" : "standard";
  const status = str(json, "status");
  return {
    id: str(json, "id"),
    status,
    type,
    walletMethod:
      json.wallet_method === "none" || type === "online" ? "none" : "link",
    clientRef: optStr(json, "client_ref"),
    frozen: json.frozen === true || status === "frozen",
    activationPending: json.activation_pending === true,
    last4: optStr(json, "last4"),
    balance: optUsd(json, "balance_usd"),
    firstTopupMin: optUsd(json, "first_topup_min_usd"),
  };
}

export function parseCardDetails(value: unknown): CardDetails {
  const json = asObject(value, "virtual card details");
  const detailsUrl = optStr(json, "details_url");
  if (detailsUrl) return { kind: "url", detailsUrl };
  return {
    kind: "inline",
    number: str(json, "number"),
    cvv: str(json, "cvv"),
    expiry: str(json, "expiry"),
    billingAddress: optStr(json, "billing_address"),
  };
}

// GUESS (VIBED.md unknown 2): the contract documents no reference from a refund
// to its purchase. These are the usual names, read only if one is there.
const PURCHASE_REFERENCES = [
  "original_transaction_id",
  "refunded_transaction_id",
  "parent_transaction_id",
  "purchase_id",
];

function purchaseReference(json: Json): string | null {
  for (const key of PURCHASE_REFERENCES) {
    const value = json[key];
    if (typeof value === "number") return String(value);
    if (typeof value === "string" && value !== "") return value;
  }
  return null;
}

export function parseTransactionRow(value: unknown): CardTransactionRow {
  const json = asObject(value, "transaction");
  const id = json.id;
  if (typeof id !== "string" && typeof id !== "number") {
    throw new WireError('"id" is missing');
  }
  return {
    id: String(id),
    description: optStr(json, "description"),
    amount: usd(json, "amount_usd"),
    status: optStr(json, "status") ?? "unknown",
    declineReason: optStr(json, "decline_reason"),
    date: optTime(json, "date"),
    purchaseId: purchaseReference(json),
  };
}

export function parseTransactions(value: unknown) {
  const json = asObject(value, "transactions");
  return {
    rows: asArray(json.data, "transactions").map(parseTransactionRow),
    stale: json.stale === true,
  };
}

export function parseCodes(value: unknown): CardCode[] {
  const json = asObject(value, "codes");
  return asArray(json.codes, "codes").map((entry) => {
    const code = asObject(entry, "code");
    return {
      code: str(code, "code"),
      kind: optStr(code, "kind") ?? "unknown",
      receivedAt: optTime(code, "received_at"),
    };
  });
}

const PAYMENT_STATUSES: readonly PaymentStatus[] = [
  "waiting",
  "paid",
  "processing",
  "completed",
  "failed",
  "expired",
  "underpaid",
];

export function parsePayment(value: unknown): Payment {
  const json = asObject(value, "payment");
  const status = str(json, "status") as PaymentStatus;
  if (!PAYMENT_STATUSES.includes(status)) {
    throw new WireError("Unknown payment status");
  }
  return {
    id: str(json, "id"),
    status,
    purpose: json.purpose === "card" ? "card" : "topup",
    cardId: optStr(json, "card_id"),
    clientRef: optStr(json, "client_ref"),
    amount: usd(json, "amount_usd"),
    price: optUsd(json, "price_usd"),
    fee: optUsd(json, "fee_usd"),
    payAmount: optUsd(json, "pay_amount"),
    payAddress: optStr(json, "pay_address"),
    checkoutUrl: optStr(json, "checkout_url"),
    solanaPayUrl: optStr(json, "solana_pay_url"),
    expiresAt: optTime(json, "expires_at"),
    error: optStr(json, "error"),
  };
}

function percentToPpm(json: Json, key: string): bigint {
  const value = json[key];
  if (typeof value !== "number" && typeof value !== "string") {
    throw new WireError(`"${key}" is missing`);
  }
  return parseDecimal(value, 4);
}

// The documented minimums, used only when /pricing leaves a field out.
const DOCUMENTED_TOPUP_MIN = parseUsd(9);
const DOCUMENTED_FIRST_TOPUP_MIN = parseUsd(10);

function parsePrices(json: Json, firstTopupFallback: Usd | null): CardPrices {
  const topupMin = optUsd(json, "topup_min_usd") ?? DOCUMENTED_TOPUP_MIN;
  return {
    cardIssue: usd(json, "card_issue_usd"),
    topupFeePpm: percentToPpm(json, "topup_fee_percent"),
    topupFixedFee: optUsd(json, "topup_fixed_fee_usd") ?? (0n as Usd),
    topupMin,
    firstTopupMin:
      optUsd(json, "first_topup_min_usd") ?? firstTopupFallback ?? topupMin,
  };
}

export function parsePricing(value: unknown): Pricing {
  const json = asObject(value, "pricing");
  return {
    standard: parsePrices(json, DOCUMENTED_FIRST_TOPUP_MIN),
    online: parsePrices(asObject(json.online_card, "online_card"), null),
  };
}

function cardRef(data: Json) {
  return {
    cardId: str(data, "card_id"),
    clientRef: optStr(data, "client_ref"),
  };
}

/** Parses a webhook body whose signature has already been checked. */
export function parseEvent(value: unknown): VibedEvent {
  const json = asObject(value, "event");
  const base = {
    id: str(json, "id"),
    createdAt: optTime(json, "created_at"),
    // Sandbox events say false. A live event may leave the field out.
    livemode: json.livemode !== false,
  };
  const type = str(json, "type");
  const data =
    typeof json.data === "object" && json.data !== null
      ? (json.data as Json)
      : {};
  switch (type) {
    case "card.issued":
      return { ...base, type, ...cardRef(data) };
    case "card.failed":
      return {
        ...base,
        type,
        ...cardRef(data),
        reason: optStr(data, "reason"),
        refunded: optUsd(data, "refunded_usd"),
      };
    case "card.transaction": {
      if (typeof data.is_credit === "boolean") {
        const amount = usd(data, "amount_usd");
        const status = str(data, "status").toLowerCase();
        if (amount < 0n || !["success", "declined"].includes(status))
          throw new WireError("Unexpected transaction notice");
        return {
          ...base,
          type: "card.notice",
          ...cardRef(data),
          amount: data.is_credit ? amount : (-amount as Usd),
          merchant: str(data, "merchant"),
          status,
          purchaseId: purchaseReference(data),
        };
      }
      return {
        ...base,
        type,
        ...cardRef(data),
        transaction: parseTransactionRow(data),
      };
    }
    case "card.otp":
      return {
        ...base,
        type,
        ...cardRef(data),
        code: str(data, "code"),
        kind: optStr(data, "kind") ?? "unknown",
      };
    case "topup.completed":
    case "topup.failed":
      return {
        ...base,
        type,
        ...cardRef(data),
        amount: optUsd(data, "amount_usd"),
      };
    case "payment.completed":
    case "payment.failed":
    case "payment.expired":
    case "payment.underpaid":
      return { ...base, type, payment: parsePayment(data.payment) };
    case "balance.low":
    case "test.ping":
      return { ...base, type };
    default:
      return { ...base, type: "unknown", rawType: type };
  }
}
