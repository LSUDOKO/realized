import { base58Encode } from "./base58";

const SIGNATURE = 64;

/**
 * The signature a signed transaction goes by on chain, read from its base64
 * bytes: a count, then that many 64-byte signatures, the fee payer's first.
 * Null when it isn't there. The count takes one byte below 128, and a
 * transaction has no room for more.
 */
export function signatureOf(signedTransaction: string): string | null {
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(signedTransaction), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
  const count = bytes[0] ?? 0;
  if (count === 0 || count > 127 || bytes.length <= 1 + count * SIGNATURE) {
    return null;
  }
  const first = bytes.slice(1, 1 + SIGNATURE);
  return first.some((byte) => byte !== 0) ? base58Encode(first) : null;
}
