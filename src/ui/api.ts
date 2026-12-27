/** A refusal from our own API: a code to branch on and a sentence to show. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** GET without a body, POST with one. Money arrives as strings of whole units. */
export async function api<T>(path: string, body?: object): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    throw new ApiError(
      0,
      "offline",
      "We could not reach Realized. Check your connection and try again.",
    );
  }
  const data = (await response.json().catch(() => null)) as {
    error?: string;
    message?: string;
  } | null;
  if (!response.ok) {
    throw new ApiError(
      response.status,
      data?.error ?? "server_error",
      data?.message ?? "Something went wrong on our side.",
    );
  }
  return data as T;
}

/**
 * After something signed was sent: only a clear refusal means it did not
 * happen. A lost answer says nothing about the money.
 */
export function mayHaveHappened(error: unknown): boolean {
  return !(
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500
  );
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}
