import { afterEach, describe, expect, it, vi } from "vitest";
import { RpcError } from "@/adapters/chain/rpc";
import { VibedError } from "@/ports/vibed-cards";
import {
  checkOrigin,
  json,
  MAX_BODY_BYTES,
  readJson,
  readText,
  route,
} from "@/server/http";
import { describeError } from "@/server/log";

const post = (body: BodyInit, headers: Record<string, string> = {}) =>
  new Request("https://app.test/api/x", { method: "POST", body, headers });

afterEach(() => vi.restoreAllMocks());

describe("request bodies", () => {
  it("refuses a body over the cap, whatever Content-Length says", async () => {
    const big = JSON.stringify({ a: "x".repeat(MAX_BODY_BYTES) });
    await expect(readJson(post(big))).rejects.toMatchObject({ status: 413 });
    await expect(
      readJson(post(big, { "content-length": "5" })),
    ).rejects.toMatchObject({ status: 413 });
  });

  it("keeps the exact text, including characters split across chunks", async () => {
    const bytes = new TextEncoder().encode('{"a":"é€😀"}');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const byte of bytes) controller.enqueue(new Uint8Array([byte]));
        controller.close();
      },
    });
    const request = new Request("https://app.test/", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    expect(await readText(request)).toBe('{"a":"é€😀"}');
  });
});

describe("checkOrigin", () => {
  it("does not let a forwarded host stand in for ours", () => {
    const request = post("{}", {
      origin: "https://evil.test",
      host: "app.test",
      "x-forwarded-host": "evil.test",
    });
    expect(() => checkOrigin(request)).toThrow("another site");
    expect(() =>
      checkOrigin(post("{}", { origin: "https://app.test", host: "app.test" })),
    ).not.toThrow();
  });
});

describe("answers", () => {
  it("are never cached, errors included", async () => {
    expect(json({}).headers.get("cache-control")).toBe("no-store");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = route(async () => {
      throw new Error("boom");
    });
    const answer = await failing(new Request("https://app.test/"), undefined);
    expect(answer.status).toBe(500);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(await answer.text()).not.toContain("boom");
  });
});

describe("describeError", () => {
  it("drops free text a provider or a parser wrote", () => {
    expect(
      describeError(
        new VibedError(400, "BAD_CARD", "card 4111111111111111 cvv 987"),
      ),
    ).toBe("VibedError 400 BAD_CARD");
    expect(
      describeError(new VibedError(400, "4111111111111111 is bad", "x")),
    ).toBe("VibedError 400");
    expect(describeError(new RpcError(-32000, "key abc123 is invalid"))).toBe(
      "RpcError -32000",
    );
    let parse: unknown;
    try {
      JSON.parse("cvv 987");
    } catch (error) {
      parse = error;
    }
    expect(describeError(parse)).toBe("SyntaxError");
  });

  it("masks URLs, quoted values and card-like numbers in other messages", () => {
    const text = describeError(
      new Error(
        'Failed on https://rpc.test/?api-key=s3cret for "4111 1111" and 4111-1111-1111-1111',
      ),
    );
    expect(text).not.toMatch(/s3cret|4111/);
    expect(text).toContain("Failed on");
  });
});
