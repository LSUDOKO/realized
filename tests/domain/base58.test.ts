import { describe, expect, it } from "vitest";
import { base58Decode, base58Encode, isWalletAddress } from "@/domain/base58";

const hex = (s: string) => Uint8Array.from(Buffer.from(s, "hex"));

describe("base58", () => {
  // Vectors from the Bitcoin Core base58 test file.
  it.each([
    ["", ""],
    ["61", "2g"],
    ["626262", "a3gV"],
    ["636363", "aPEr"],
    [
      "73696d706c792061206c6f6e6720737472696e67",
      "2cFupjhnEsSn59qHXstmK2ffpLv2",
    ],
    ["516b6fcd0f", "ABnLTmg"],
    ["bf4f89001e670274dd", "3SEo3LWLoPntC"],
    ["572e4794", "3EFU7m"],
    ["ecac89cad93923c02321", "EJDM8drfXA6uyA"],
    ["10c8511e", "Rt5zm"],
    ["00000000000000000000", "1111111111"],
    [
      "000111d38e5fc9071ffcd20b4a763cc9ae4f252bb4e48fd66a835e252ada93ff480d6dd43dc62a641155a5",
      "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz",
    ],
  ])("encodes %s as %s and back", (bytes, text) => {
    expect(base58Encode(hex(bytes))).toBe(text);
    expect(Buffer.from(base58Decode(text)).toString("hex")).toBe(bytes);
  });

  it("rejects characters outside the alphabet", () => {
    for (const bad of ["0", "O", "I", "l", "abc def", "é"]) {
      expect(() => base58Decode(bad)).toThrow();
    }
  });

  it("knows a wallet address is 32 bytes", () => {
    expect(
      isWalletAddress("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
    ).toBe(true);
    expect(isWalletAddress("11111111111111111111111111111111")).toBe(true);
    expect(isWalletAddress("abc")).toBe(false);
    expect(isWalletAddress("0x52908400098527886E0F7030069857D2E4169EE7")).toBe(
      false,
    );
    expect(isWalletAddress("")).toBe(false);
    expect(isWalletAddress(42)).toBe(false);
  });
});
