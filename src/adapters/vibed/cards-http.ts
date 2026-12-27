import { parseUsd, type Usd, usdToNumber } from "@/domain/money";
import {
  type CreatePaymentInput,
  type IssueCardInput,
  type VibedCards,
  VibedError,
  type VibedSandbox,
} from "@/ports/vibed-cards";
import {
  asObject,
  parseCard,
  parseCardDetails,
  parseCodes,
  parsePayment,
  parsePricing,
  parseTransactions,
} from "./wire";

export const VIBED_BASE_URL = "https://vibed.cards/api/v1";

type Options = {
  /** vbd_test_… or vbd_live_…. Server only. */
  apiKey: string;
  fetch?: typeof fetch;
  baseUrl?: string;
};

type Call = {
  method?: "GET" | "POST";
  body?: unknown;
  idempotencyKey?: string;
  /** /pricing needs no key, so it sends none. */
  anonymous?: boolean;
};

export function createVibedCards(options: Options): VibedCards & VibedSandbox {
  const fetcher = options.fetch ?? fetch;
  const baseUrl = options.baseUrl ?? VIBED_BASE_URL;

  async function call(path: string, init: Call = {}): Promise<unknown> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (!init.anonymous) headers.Authorization = `Bearer ${options.apiKey}`;
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
    const response = await fetcher(`${baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const text = await response.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (!response.ok) throw toError(response, json);
    return json;
  }

  const post = (path: string, body?: unknown, idempotencyKey?: string) =>
    call(path, { method: "POST", body: body ?? {}, idempotencyKey });
  const card = (id: string) => `/cards/${encodeURIComponent(id)}`;

  return {
    async pricing() {
      return parsePricing(await call("/pricing", { anonymous: true }));
    },
    async balance() {
      const json = asObject(await call("/balance"), "balance");
      return parseUsd(json.balance_usd as number);
    },

    async createPayment(input: CreatePaymentInput, idempotencyKey: string) {
      const body =
        input.type === "card"
          ? {
              type: "card",
              amount_usd: usdToNumber(input.amount),
              client_ref: input.clientRef,
              card_type: input.cardType,
              phone: input.phone,
              cardholder: input.cardholder,
              email: input.email,
              name: input.name,
            }
          : {
              type: "topup",
              amount_usd: usdToNumber(input.amount),
              client_ref: input.clientRef,
              card_id: input.cardId,
            };
      return parsePayment(await post("/payments", body, idempotencyKey));
    },
    async getPayment(id: string) {
      return parsePayment(await call(`/payments/${encodeURIComponent(id)}`));
    },

    async issueCard(input: IssueCardInput, idempotencyKey: string) {
      const json = asObject(
        await post(
          "/cards",
          {
            type: input.type,
            client_ref: input.clientRef,
            phone: input.phone,
            cardholder: input.cardholder,
            email: input.email,
            name: input.name,
          },
          idempotencyKey,
        ),
        "issued card",
      );
      return {
        card: parseCard(json.card),
        charged: optionalUsd(json.charged_usd),
      };
    },
    async topUp(cardId: string, amount: Usd, idempotencyKey: string) {
      const json = asObject(
        await post(
          `${card(cardId)}/topup`,
          { amount: usdToNumber(amount) },
          idempotencyKey,
        ),
        "top-up",
      );
      return {
        status: typeof json.status === "string" ? json.status : "processing",
        charged: optionalUsd(json.charged_usd),
      };
    },
    async listCards(clientRef?: string) {
      const query = clientRef
        ? `?client_ref=${encodeURIComponent(clientRef)}`
        : "";
      const json = asObject(await call(`/cards${query}`), "cards");
      return (Array.isArray(json.data) ? json.data : []).map(parseCard);
    },
    async getCard(id: string) {
      return parseCard(await call(card(id)));
    },
    async revealCard(id: string) {
      return parseCardDetails(await call(`${card(id)}?reveal=true`));
    },
    async cardTransactions(id: string) {
      return parseTransactions(await call(`${card(id)}/transactions`));
    },
    async cardCodes(id: string) {
      return parseCodes(await call(`${card(id)}/codes`));
    },
    async walletLink(id: string) {
      const json = asObject(
        await post(`${card(id)}/wallet-code`),
        "wallet link",
      );
      if (typeof json.wallet_link !== "string") {
        throw new VibedError(
          502,
          "BAD_RESPONSE",
          "No wallet_link in the answer",
        );
      }
      return json.wallet_link;
    },
    async freeze(id: string) {
      await post(`${card(id)}/freeze`);
    },
    async unfreeze(id: string) {
      await post(`${card(id)}/unfreeze`);
    },

    async payPayment(id: string) {
      await post(`/sandbox/payments/${encodeURIComponent(id)}/pay`);
    },
    async simulateTransaction(cardId, input) {
      await post(`/sandbox${card(cardId)}/transactions`, {
        amount_usd: usdToNumber(input.amount),
        merchant: input.merchant,
        outcome: input.outcome,
      });
    },
    async activate(cardId: string) {
      await post(`/sandbox${card(cardId)}/activate`);
    },
    async reset() {
      await post("/sandbox/reset");
    },
  };
}

function optionalUsd(value: unknown): Usd | null {
  return typeof value === "number" || typeof value === "string"
    ? parseUsd(value)
    : null;
}

// GUESS: error bodies look like { "error": "CODE", "message": "…" } or
// { "error": { "code": "CODE", "message": "…" } }. Both are read.
function toError(response: Response, json: unknown): VibedError {
  let code = `HTTP_${response.status}`;
  let message = response.statusText || code;
  if (typeof json === "object" && json !== null) {
    const body = json as Record<string, unknown>;
    const error = body.error;
    if (typeof error === "string") code = error;
    if (typeof body.code === "string") code = body.code;
    if (typeof body.message === "string") message = body.message;
    if (typeof error === "object" && error !== null) {
      const inner = error as Record<string, unknown>;
      if (typeof inner.code === "string") code = inner.code;
      if (typeof inner.message === "string") message = inner.message;
    }
  }
  const retryAfter = Number(response.headers.get("Retry-After"));
  return new VibedError(
    response.status,
    code,
    message,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
  );
}
