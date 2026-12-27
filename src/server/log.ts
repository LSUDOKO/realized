import { RpcError } from "@/adapters/chain/rpc";
import { WireError } from "@/adapters/vibed/wire";
import { VibedError } from "@/ports/vibed-cards";

/**
 * What an error may say in a log. Text a provider, a parser or the database
 * wrote can repeat a card number, a code or a key, so only names and codes of
 * known errors pass. Anything else has its values masked.
 */
export function describeError(error: unknown): string {
  if (error instanceof VibedError) {
    const code = /^[A-Z][A-Z_]{1,40}$/.test(error.code) ? ` ${error.code}` : "";
    return `VibedError ${error.status}${code}`;
  }
  if (error instanceof RpcError) return `RpcError ${error.code}`;
  // Our own words about a field's name, never its value.
  if (error instanceof WireError) return `WireError: ${error.message}`;
  // A JSON parser quotes the text it failed on.
  if (error instanceof SyntaxError) return "SyntaxError";
  if (!(error instanceof Error)) return "unknown";
  const masked = error.message
    .replace(/[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[url]")
    .replace(/"[^"]*"|'[^']*'/g, "[value]")
    .replace(/\d[\d -]{2,}/g, "[number]")
    .slice(0, 300);
  return `${error.name}: ${masked}`;
}
