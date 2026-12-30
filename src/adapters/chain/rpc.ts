import type { TokenAmount } from "@/domain/money";
import type {
  BalanceChange,
  Chain,
  TokenBalance,
  TransactionStatus,
} from "@/ports/chain";

const TOKEN_PROGRAMS = [
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
];

type Json = Record<string, unknown>;

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

type Options = { url: string; fetch?: typeof fetch };

/** Solana over JSON-RPC with fetch. Reads only: it never sends a transaction. */
export function createRpcChain(options: Options): Chain {
  const fetcher = options.fetch ?? fetch;
  let id = 0;

  async function rpc(method: string, params: unknown[]): Promise<unknown> {
    id += 1;
    const response = await fetcher(options.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!response.ok) {
      throw new RpcError(
        response.status,
        `The RPC answered ${response.status}`,
      );
    }
    const json = (await response.json()) as Json;
    if (json.error) {
      const error = json.error as Json;
      throw new RpcError(
        Number(error.code ?? 0),
        String(error.message ?? method),
      );
    }
    return json.result;
  }

  async function accounts(
    wallet: string,
    filter: Json,
  ): Promise<TokenBalance[]> {
    const result = (await rpc("getTokenAccountsByOwner", [
      wallet,
      filter,
      { encoding: "jsonParsed", commitment: "confirmed" },
    ])) as Json | null;
    const rows = Array.isArray(result?.value) ? result.value : [];
    return rows.flatMap((row): TokenBalance[] => {
      const info = dig(row, ["account", "data", "parsed", "info"]);
      const amount = dig(info, ["tokenAmount"]);
      if (
        typeof info?.mint !== "string" ||
        typeof amount?.amount !== "string"
      ) {
        return [];
      }
      return [
        {
          mint: info.mint,
          decimals: Number(amount.decimals ?? 0),
          amount: BigInt(amount.amount) as TokenAmount,
        },
      ];
    });
  }

  return {
    async confirmedSlot() {
      const slot = await rpc("getSlot", [{ commitment: "confirmed" }]);
      if (typeof slot !== "number" || !Number.isSafeInteger(slot) || slot <= 0)
        throw new RpcError(-1, "Invalid confirmed slot");
      return slot;
    },
    async tokenBalances(wallet: string) {
      const lists = await Promise.all(
        TOKEN_PROGRAMS.map((programId) => accounts(wallet, { programId })),
      );
      // A wallet can hold one mint in several accounts.
      const byMint = new Map<string, TokenBalance>();
      for (const balance of lists.flat()) {
        const seen = byMint.get(balance.mint);
        byMint.set(balance.mint, {
          ...balance,
          amount: ((seen?.amount ?? 0n) + balance.amount) as TokenAmount,
        });
      }
      return [...byMint.values()].filter((balance) => balance.amount > 0n);
    },

    async tokenBalance(wallet: string, mint: string) {
      const rows = await accounts(wallet, { mint });
      return rows.reduce((sum, row) => sum + row.amount, 0n) as TokenAmount;
    },

    async transaction(signature: string): Promise<TransactionStatus> {
      const result = (await rpc("getTransaction", [
        signature,
        {
          encoding: "json",
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        },
      ])) as Json | null;
      if (!result) return { status: "pending" };
      const meta = (result.meta ?? {}) as Json;
      if (meta.err) {
        return { status: "failed", error: JSON.stringify(meta.err) };
      }
      const blockTime =
        typeof result.blockTime === "number" ? result.blockTime * 1000 : null;
      return {
        status: "confirmed",
        changes: balanceChanges(meta.preTokenBalances, meta.postTokenBalances),
        blockTime,
      };
    },

    async signatures(address: string, since: number) {
      const result = await rpc("getSignaturesForAddress", [
        address,
        { limit: 100, commitment: "confirmed" },
      ]);
      if (!Array.isArray(result)) throw new RpcError(-1, "Invalid signatures");
      return result
        .flatMap((entry): string[] => {
          const row = dig(entry, []);
          if (typeof row?.signature !== "string" || row.err) return [];
          const at = typeof row.blockTime === "number" ? row.blockTime : null;
          return at === null || at * 1000 >= since ? [row.signature] : [];
        })
        .reverse();
    },
  };
}

function dig(value: unknown, path: string[]): Json | null {
  let current: unknown = value;
  for (const key of path) {
    if (typeof current !== "object" || current === null) return null;
    current = (current as Json)[key];
  }
  return typeof current === "object" && current !== null
    ? (current as Json)
    : null;
}

/** Post minus pre for every owner and mint, leaving out what did not change. */
export function balanceChanges(pre: unknown, post: unknown): BalanceChange[] {
  const totals = new Map<string, BalanceChange>();
  const add = (rows: unknown, sign: 1n | -1n) => {
    if (!Array.isArray(rows)) return;
    for (const entry of rows) {
      const row = dig(entry, []);
      const amount = dig(row, ["uiTokenAmount"])?.amount;
      if (
        !row ||
        typeof row.owner !== "string" ||
        typeof row.mint !== "string" ||
        typeof amount !== "string"
      ) {
        continue;
      }
      const key = `${row.owner}:${row.mint}`;
      const seen = totals.get(key) ?? {
        owner: row.owner,
        mint: row.mint,
        delta: 0n,
      };
      seen.delta += sign * BigInt(amount);
      totals.set(key, seen);
    }
  };
  add(pre, -1n);
  add(post, 1n);
  return [...totals.values()].filter((change) => change.delta !== 0n);
}
