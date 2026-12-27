import { describeError } from "./log";

/** An error a route turns into a JSON answer. The message is shown to the user. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export const badRequest = (code: string, message: string) =>
  new HttpError(400, code, message);

/**
 * A browser sends Origin on every cross-site POST. One that names another
 * host is refused, so a page elsewhere can't act with the session cookie.
 */
export function checkOrigin(request: Request): void {
  if (request.method === "GET" || request.method === "HEAD") return;
  const origin = request.headers.get("origin");
  if (!origin) return;
  // X-Forwarded-Host is whatever the client wrote, so it proves nothing.
  const host = request.headers.get("host");
  let originHost: string | null = null;
  try {
    originHost = new URL(origin).host;
  } catch {
    originHost = null;
  }
  if (!host || originHost !== host) {
    throw new HttpError(
      403,
      "bad_origin",
      "This request came from another site.",
    );
  }
}

/** Far above any request we accept: a signed transaction is under 2 KB. */
export const MAX_BODY_BYTES = 64 * 1024;

/** The body as text, cut off as soon as it passes the cap. */
export async function readText(request: Request): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new HttpError(413, "too_large", "The request is too large.");
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function readJson(
  request: Request,
): Promise<Record<string, unknown>> {
  const text = await readText(request);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw badRequest("bad_json", "The request body is not JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw badRequest("bad_json", "The request body is not an object.");
  }
  return body as Record<string, unknown>;
}

/**
 * JSON with every bigint as a string: money never passes through a float.
 * Nothing is cached: answers can hold balances and card details.
 */
export function json(body: unknown, init?: ResponseInit): Response {
  const text = JSON.stringify(body, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  return new Response(text, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...init?.headers,
    },
  });
}

type Handler<C> = (request: Request, context: C) => Promise<Response | object>;

/** Wraps a route: origin check, JSON answers, and errors without internals. */
export function route<C = unknown>(handler: Handler<C>) {
  return async (request: Request, context: C): Promise<Response> => {
    try {
      checkOrigin(request);
      const result = await handler(request, context);
      return result instanceof Response ? result : json(result);
    } catch (error) {
      if (error instanceof HttpError) {
        return json(
          { error: error.code, message: error.message },
          { status: error.status },
        );
      }
      console.error(
        `[route] ${request.method} ${new URL(request.url).pathname} failed: ${describeError(error)}`,
      );
      return json(
        { error: "server_error", message: "Something went wrong on our side." },
        { status: 500 },
      );
    }
  };
}
