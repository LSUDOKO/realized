import { type TokenAmount, ZERO_TOKENS } from "@/domain/money";
import type {
  BalanceChange,
  Chain,
  TokenBalance,
  TransactionStatus,
} from "@/ports/chain";

/** Balances and fills a test scripts by hand. */
export class FakeChain implements Chain {
  async confirmedSlot() {
    return 1;
  }
  private balances = new Map<string, bigint>();
  private decimals = new Map<string, number>();
  private transactions = new Map<string, TransactionStatus>();
  private counter = 0;
  private now: () => number;

  constructor(now: () => number = () => 0) {
    this.now = now;
  }

  registerMint(mint: string, decimals: number): void {
    this.decimals.set(mint, decimals);
  }

  setBalance(wallet: string, mint: string, amount: bigint): void {
    this.balances.set(`${wallet}:${mint}`, amount);
  }

  balanceOf(wallet: string, mint: string): bigint {
    return this.balances.get(`${wallet}:${mint}`) ?? 0n;
  }

  /**
   * Confirms a transaction and moves the balances it changed. If a balance
   * would go below zero the transaction fails and nothing moves.
   */
  confirm(changes: BalanceChange[], signature = this.nextSignature()): string {
    for (const change of changes) {
      if (this.balanceOf(change.owner, change.mint) + change.delta < 0n) {
        return this.fail("insufficient funds", signature);
      }
    }
    for (const change of changes) {
      this.setBalance(
        change.owner,
        change.mint,
        this.balanceOf(change.owner, change.mint) + change.delta,
      );
    }
    this.transactions.set(signature, {
      status: "confirmed",
      changes,
      blockTime: this.now(),
    });
    return signature;
  }

  fail(error: string, signature = this.nextSignature()): string {
    this.transactions.set(signature, { status: "failed", error });
    return signature;
  }

  /** A signature the RPC has not seen yet. confirm() or fail() it later. */
  pending(signature = this.nextSignature()): string {
    this.transactions.delete(signature);
    return signature;
  }

  nextSignature(): string {
    this.counter += 1;
    return `FakeSig${this.counter.toString().padStart(6, "0")}`;
  }

  async tokenBalances(wallet: string): Promise<TokenBalance[]> {
    const result: TokenBalance[] = [];
    for (const [key, amount] of this.balances) {
      const [owner, mint] = key.split(":");
      if (owner !== wallet || amount <= 0n) continue;
      result.push({
        mint,
        decimals: this.decimals.get(mint) ?? 0,
        amount: amount as TokenAmount,
      });
    }
    return result;
  }

  async tokenBalance(wallet: string, mint: string): Promise<TokenAmount> {
    const amount = this.balanceOf(wallet, mint);
    return amount > 0n ? (amount as TokenAmount) : ZERO_TOKENS;
  }

  async transaction(signature: string): Promise<TransactionStatus> {
    return this.transactions.get(signature) ?? { status: "pending" };
  }

  async signatures(address: string, since: number): Promise<string[]> {
    return [...this.transactions].flatMap(([signature, seen]) =>
      seen.status === "confirmed" &&
      (seen.blockTime ?? 0) >= since &&
      seen.changes.some((change) => change.owner === address)
        ? [signature]
        : [],
    );
  }
}
