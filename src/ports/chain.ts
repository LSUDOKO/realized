import type { TokenAmount } from "@/domain/money";

export type TokenBalance = {
  mint: string;
  decimals: number;
  amount: TokenAmount;
};

/** How much of a mint an owner gained (positive) or lost (negative). */
export type BalanceChange = { owner: string; mint: string; delta: bigint };

export type TransactionStatus =
  | { status: "confirmed"; changes: BalanceChange[]; blockTime: number | null }
  | { status: "failed"; error: string }
  /** The RPC does not know the signature yet. Ask again. */
  | { status: "pending" };

export interface Chain {
  confirmedSlot(): Promise<number>;
  tokenBalances(wallet: string): Promise<TokenBalance[]>;
  tokenBalance(wallet: string, mint: string): Promise<TokenAmount>;
  /** The token balance changes of a signature, summed per owner and mint. */
  transaction(signature: string): Promise<TransactionStatus>;
  /** Successful transactions an address took part in since a time, oldest first. */
  signatures(address: string, since: number): Promise<string[]>;
}

export function changeFor(
  changes: readonly BalanceChange[],
  owner: string,
  mint: string,
): bigint {
  return changes
    .filter((change) => change.owner === owner && change.mint === mint)
    .reduce((sum, change) => sum + change.delta, 0n);
}
