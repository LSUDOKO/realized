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
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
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

export async function readJson(
  request: Request,
): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = JSON.parse(await request.text());
  } catch {
    throw badRequest("bad_json", "The request body is not JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw badRequest("bad_json", "The request body is not an object.");
  }
  return body as Record<string, unknown>;
}

/** JSON with every bigint as a string: money never passes through a float. */
export function json(body: unknown, init?: ResponseInit): Response {
  const text = JSON.stringify(body, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  return new Response(text, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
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
        return Response.json(
          { error: error.code, message: error.message },
          { status: error.status },
        );
      }
      // Only the error's name and message: never a request body or a card.
      const detail =
        error instanceof Error ? `${error.name}: ${error.message}` : "unknown";
      console.error(
        `[route] ${request.method} ${new URL(request.url).pathname} failed: ${detail}`,
      );
      return Response.json(
        { error: "server_error", message: "Something went wrong on our side." },
        { status: 500 },
      );
    }
  };
}
