import { VibedError } from "@/ports/vibed-cards";

export const VIBED_BASE_URL = "https://vibed.cards/api/v1";

export type Call = {
  method?: "GET" | "POST";
  body?: unknown;
  idempotencyKey?: string;
  /** Send no key. /pricing needs none. */
  anonymous?: boolean;
  signal?: AbortSignal;
};

type Options = {
  /** The header that carries the key, with its value. */
  auth: Record<string, string>;
  fetch?: typeof fetch;
  baseUrl?: string;
};

/** One JSON call to Vibed. A non-2xx answer becomes a VibedError. */
export function createCaller(options: Options) {
  const fetcher = options.fetch ?? fetch;
  const baseUrl = options.baseUrl ?? VIBED_BASE_URL;

  return async function call(path: string, init: Call = {}): Promise<unknown> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (!init.anonymous) Object.assign(headers, options.auth);
    if (init.body !== undefined) headers["Content-Type"] = "application/json";
    if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
    const response = await fetcher(`${baseUrl}${path}`, {
      method: init.method ?? "GET",
      signal: init.signal,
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
  };
}

// GUESS (VIBED.md unknown 7): error bodies look like
// { "error": "CODE", "message": "…" } or { "error": { "code", "message" } }.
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
  const delay = response.headers.get("Retry-After") ?? "";
  const retryAfter = /^\d+$/.test(delay)
    ? Number(delay)
    : Math.ceil((Date.parse(delay) - Date.now()) / 1000);
  return new VibedError(
    response.status,
    code,
    message,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null,
  );
}
