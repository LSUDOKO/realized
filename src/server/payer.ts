import { MINUTE } from "@/adapters/clock";
import { USDC } from "@/domain/tokens";
import { changeFor } from "@/ports/chain";
import type { Deps } from "./deps";
import { describeError } from "./log";

/**
 * Who paid for a load. A cash-out's load inherits the sale's profit only when
 * the trader's own wallet sent the USDC. Vibed reports that a payment arrived,
 * not from whom, so the transfer is read from Solana.
 */
export type Payer =
  | { state: "verified"; signature: string }
  /** No such transfer. The load is outside money and carries no profit. */
  | { state: "unverified" }
  /** The network may still show it. Ask again. */
  | { state: "pending" };

/** Vibed saw the transfer first, so it is on the chain. Allow the RPC some lag. */
const LOOK_FOR = 2 * MINUTE;
/** The RPC did not answer. That says nothing about the payment, so wait longer. */
const OUTAGE = 10 * MINUTE;
/** A block's time can be a little behind our clock. */
const SKEW = MINUTE;
const MOST_READS = 15;

type Row = {
  id: string;
  wallet: string;
  pay_amount: string | null;
  pay_address: string | null;
  completion_seen_at: string | null;
  created_at: string;
};

/** Reads the network, so call it before a database transaction, never inside. */
export async function checkPayer(
  deps: Pick<Deps, "db" | "clock" | "chain">,
  paymentId: string,
): Promise<Payer> {
  const [sweep] = await deps.db.query<Row>(
    `SELECT id, wallet, pay_amount, pay_address, completion_seen_at, created_at
     FROM sweeps WHERE payment_id = $1 AND state IN ('paying', 'loading')`,
    [paymentId],
  );
  // Not ours or already settled: the caller changes nothing.
  if (!sweep?.pay_amount || !sweep.pay_address) return { state: "unverified" };

  let patience = LOOK_FOR;
  try {
    const signature = await findTransfer(deps, sweep);
    if (signature) return { state: "verified", signature };
  } catch (error) {
    patience = OUTAGE;
    console.error(`[payer] lookup failed: ${describeError(error)}`);
  }
  const now = deps.clock.now();
  const waited = now - Number(sweep.completion_seen_at ?? now);
  return { state: waited >= patience ? "unverified" : "pending" };
}

async function findTransfer(
  deps: Pick<Deps, "db" | "chain">,
  sweep: Row,
): Promise<string | null> {
  const amount = BigInt(sweep.pay_amount as string);
  // The payer signs the transfer, so the network lists it under the wallet. A
  // signature the browser sent is not used: a payment by QR code has none.
  const recent = await deps.chain.signatures(
    sweep.wallet,
    Number(sweep.created_at) - SKEW,
  );
  for (const signature of recent.slice(0, MOST_READS)) {
    const seen = await deps.chain.transaction(signature);
    if (
      seen.status !== "confirmed" ||
      changeFor(seen.changes, sweep.wallet, USDC.mint) > -amount ||
      changeFor(seen.changes, sweep.pay_address as string, USDC.mint) < amount
    ) {
      continue;
    }
    const used = await deps.db.query(
      "SELECT id FROM sweeps WHERE payer_signature = $1 AND id <> $2",
      [signature, sweep.id],
    );
    if (used.length === 0) return signature;
  }
  return null;
}
