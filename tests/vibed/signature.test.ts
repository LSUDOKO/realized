import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyVibedSignature } from "@/adapters/vibed/signature";

const secret = "whsec_test";
const body = JSON.stringify({
  id: "evt_1",
  type: "card.transaction",
  data: { card_id: "pp_test_1" },
});
const sign = (payload: string, key: string) =>
  createHmac("sha256", key).update(payload).digest("hex");

describe("verifyVibedSignature", () => {
  it("accepts the signature Vibed would send", () => {
    expect(verifyVibedSignature(body, sign(body, secret), secret)).toBe(true);
  });

  it("accepts the raw bytes of the same body", () => {
    const bytes = new TextEncoder().encode(body);
    expect(verifyVibedSignature(bytes, sign(body, secret), secret)).toBe(true);
  });

  it("rejects a body changed after signing", () => {
    const changed = body.replace("pp_test_1", "pp_test_2");
    expect(verifyVibedSignature(changed, sign(body, secret), secret)).toBe(
      false,
    );
  });

  it("rejects a signature made with another secret", () => {
    expect(verifyVibedSignature(body, sign(body, "other"), secret)).toBe(false);
  });

  it.each([
    ["missing", null],
    ["empty", ""],
    ["too short", "abcd"],
    ["not hex", "z".repeat(64)],
  ])("rejects a %s signature header", (_name, header) => {
    expect(verifyVibedSignature(body, header, secret)).toBe(false);
  });

  it("rejects everything when the secret is not set", () => {
    expect(verifyVibedSignature(body, sign(body, ""), "")).toBe(false);
  });
});
