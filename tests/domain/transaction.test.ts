import { describe, expect, it } from "vitest";
import { base58Encode } from "@/domain/base58";
import { signatureOf } from "@/domain/transaction";

const base64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
const first = Array.from({ length: 64 }, (_, i) => i + 1);
const message = [128, 1, 0, 3];

describe("the signature inside a signed Solana transaction", () => {
  it("is the first of its 64-byte signatures", () => {
    const expected = base58Encode(Uint8Array.from(first));
    expect(signatureOf(base64([1, ...first, ...message]))).toBe(expected);
    const second = new Array(64).fill(9);
    expect(signatureOf(base64([2, ...first, ...second, ...message]))).toBe(
      expected,
    );
  });

  it("is null when nobody signed, or when it is no transaction", () => {
    const blank = new Array(64).fill(0);
    expect(signatureOf(base64([1, ...blank, ...message]))).toBeNull();
    expect(signatureOf(base64([0, ...message]))).toBeNull();
    expect(signatureOf(base64([1, 2, 3]))).toBeNull();
    expect(signatureOf("ZmFrZQ==.signed")).toBeNull();
    expect(signatureOf("")).toBeNull();
  });
});
