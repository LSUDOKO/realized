import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { balanceChanges, createRpcChain, RpcError } from "@/adapters/chain/rpc";
import { USDC } from "@/domain/tokens";
import { changeFor } from "@/ports/chain";

const WALLET = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const WIF = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

const fixture = (name: string) =>
  readFileSync(join(__dirname, "../fixtures/solana", `${name}.json`), "utf8");

/** Answers each RPC call with the fixture the test maps its method to. */
function chainWith(answer: (method: string, params: unknown[]) => string) {
  const calls: { method: string; params: unknown[] }[] = [];
  const chain = createRpcChain({
    url: "https://rpc.example/solana",
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      calls.push({ method: body.method, params: body.params });
      return new Response(answer(body.method, body.params), {
        headers: { "Content-Type": "application/json" },
      });
    },
  });
  return { chain, calls };
}

describe("the Solana RPC chain adapter", () => {
  it("lists an address's successful signatures since a time, oldest first", async () => {
    const { chain, calls } = chainWith(() =>
      JSON.stringify({
        result: [
          { signature: "new", err: null, blockTime: 300 },
          {
            signature: "failed",
            err: { InstructionError: [] },
            blockTime: 250,
          },
          { signature: "timeless", err: null, blockTime: null },
          { signature: "first", err: null, blockTime: 200 },
          { signature: "old", err: null, blockTime: 100 },
        ],
      }),
    );
    expect(await chain.signatures(WALLET, 200_000)).toEqual([
      "first",
      "timeless",
      "new",
    ]);
    expect(calls[0]).toEqual({
      method: "getSignaturesForAddress",
      params: [WALLET, { limit: 100, commitment: "confirmed" }],
    });
  });

  it("reads a buy: USDC out and tokens in, for the wallet only", async () => {
    const { chain, calls } = chainWith(() => fixture("transaction-buy"));
    const status = await chain.transaction("5UxFixtureSignature");
    if (status.status !== "confirmed") throw new Error("not confirmed");
    expect(changeFor(status.changes, WALLET, USDC.mint)).toBe(-192_000_000n);
    expect(changeFor(status.changes, WALLET, WIF)).toBe(99_300_000n);
    expect(status.blockTime).toBe(1_798_761_600_000);
    expect(calls[0]).toEqual({
      method: "getTransaction",
      params: [
        "5UxFixtureSignature",
        {
          encoding: "json",
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        },
      ],
    });
  });

  it("reads a sell that drains two token accounts of the same owner", async () => {
    const { chain } = chainWith(() => fixture("transaction-sell"));
    const status = await chain.transaction("sig");
    if (status.status !== "confirmed") throw new Error("not confirmed");
    expect(changeFor(status.changes, WALLET, WIF)).toBe(-99_300_000n);
    expect(changeFor(status.changes, WALLET, USDC.mint)).toBe(378_642_816n);
  });

  it("reports a failed transaction with its error and no changes", async () => {
    const { chain } = chainWith(() => fixture("transaction-failed"));
    expect(await chain.transaction("sig")).toEqual({
      status: "failed",
      error: '{"InstructionError":[2,{"Custom":6001}]}',
    });
  });

  it("reports a signature the RPC does not know yet as pending", async () => {
    const { chain } = chainWith(() => fixture("transaction-not-found"));
    expect(await chain.transaction("sig")).toEqual({ status: "pending" });
  });

  it("sums token accounts per mint across both token programs", async () => {
    const { chain, calls } = chainWith((_method, params) =>
      (params[1] as { programId: string }).programId === TOKEN_PROGRAM
        ? fixture("token-accounts")
        : fixture("token-accounts-empty"),
    );
    const balances = await chain.tokenBalances(WALLET);
    expect(balances).toEqual([
      { mint: USDC.mint, decimals: 6, amount: 808_000_000n },
      { mint: WIF, decimals: 6, amount: 99_300_000n },
    ]);
    expect(calls.map((call) => call.method)).toEqual([
      "getTokenAccountsByOwner",
      "getTokenAccountsByOwner",
    ]);
  });

  it("reads one mint's balance, and zero when the wallet has no account", async () => {
    const held = chainWith(() => fixture("token-accounts"));
    // The fixture holds every account, as an RPC filtered by mint would not.
    expect(await held.chain.tokenBalance(WALLET, WIF)).toBeGreaterThan(0n);
    expect(held.calls[0].params[1]).toEqual({ mint: WIF });

    const none = chainWith(() => fixture("token-accounts-empty"));
    expect(await none.chain.tokenBalance(WALLET, WIF)).toBe(0n);
  });

  it("throws an RpcError when the RPC answers with an error", async () => {
    const { chain } = chainWith(() => fixture("error-invalid-param"));
    await expect(chain.transaction("bad")).rejects.toMatchObject({
      name: "RpcError",
      code: -32602,
      message: "Invalid param: WrongSize",
    });
  });

  it("throws an RpcError when the HTTP call fails", async () => {
    const chain = createRpcChain({
      url: "https://rpc.example/solana",
      fetch: async () => new Response("rate limited", { status: 429 }),
    });
    await expect(chain.tokenBalances(WALLET)).rejects.toBeInstanceOf(RpcError);
  });
});

describe("balanceChanges", () => {
  const row = (owner: string, mint: string, amount: string) => ({
    owner,
    mint,
    uiTokenAmount: { amount },
  });

  it("treats a missing pre or post entry as zero", () => {
    expect(balanceChanges([], [row("a", "m", "5")])).toEqual([
      { owner: "a", mint: "m", delta: 5n },
    ]);
    expect(balanceChanges([row("a", "m", "5")], [])).toEqual([
      { owner: "a", mint: "m", delta: -5n },
    ]);
  });

  it("leaves out balances that did not change and rows it can't read", () => {
    expect(
      balanceChanges(
        [row("a", "m", "5"), { mint: "m" }],
        [row("a", "m", "5"), null],
      ),
    ).toEqual([]);
    expect(balanceChanges(undefined, undefined)).toEqual([]);
  });
});
