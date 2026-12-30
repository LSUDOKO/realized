import { MINUTE } from "@/adapters/clock";
import {
  averageCost,
  buy,
  clampToBalance,
  EMPTY_POSITION,
  type Position,
  sell,
} from "@/domain/cost-basis";
import { newTradeId } from "@/domain/ids";
import {
  type Price,
  type TokenAmount,
  type Usd,
  valueAt,
  ZERO_USD,
} from "@/domain/money";
import { USDC } from "@/domain/tokens";
import { signatureOf } from "@/domain/transaction";
import { changeFor } from "@/ports/chain";
import type { Db } from "@/ports/db";
import { VibedError } from "@/ports/vibed-cards";
import type {
  SubmitInput,
  TerminalToken,
  TradeRequest,
} from "@/ports/vibed-terminal";
import { TIMEFRAMES, type Timeframe } from "@/ports/vibed-terminal";
import { requireWallet, type Session } from "./auth";
import type { Deps } from "./deps";
import { badRequest, HttpError } from "./http";
import { transitionSweep, tryTransition } from "./transitions";

/**
 * Buys and sells. Realized submits every trade itself, so it sees the cost
 * of every buy. The stored trade is the confirmed fill read from the chain,
 * never the quote.
 */

export type TradeInput = {
  wallet?: unknown;
  mint?: unknown;
  side?: unknown;
  /** Buys: micro-dollars of USDC to spend, as a string. */
  usd?: unknown;
  /** Sells: base units of the token, as a string. */
  amount?: unknown;
};

const MIN_BUY = 1_000_000n;
const MAX_BUY = 10_000_000_000n;
/** A Solana transaction lands within about 90 seconds or never. */
const CONFIRM_LIMIT = 3 * MINUTE;

export type Trade = {
  id: string;
  side: "buy" | "sell";
  mint: string;
  symbol: string;
  decimals: number;
  tokenAmount: TokenAmount;
  /** Buys: what was paid, fees included. Sells: what came back, fees taken out. */
  usdcAmount: Usd;
  knownQty: TokenAmount;
  knownCost: Usd;
  realizedProfit: Usd;
  liquidity: Usd | null;
  eligible: boolean;
  signature: string;
  createdAt: number;
};

export type Settlement =
  | { status: "settled"; signature: string; trade: Trade }
  | { status: "pending"; signature: string }
  | { status: "failed"; signature: string; error: string };

function units(value: unknown, name: string): bigint {
  if (typeof value !== "string" || !/^\d{1,30}$/.test(value)) {
    throw badRequest(
      "bad_amount",
      `${name} must be a whole number, as a string.`,
    );
  }
  return BigInt(value);
}

export async function knownToken(
  deps: Pick<Deps, "terminal">,
  mint: unknown,
): Promise<TerminalToken & { decimals: number }> {
  if (typeof mint !== "string" || mint.length < 8 || mint.length > 64) {
    throw badRequest("bad_mint", "That is not a token address.");
  }
  const token = await deps.terminal.token(mint);
  if (!token || token.decimals === null) {
    throw new HttpError(
      404,
      "unknown_token",
      "The terminal does not list this token.",
    );
  }
  return token as TerminalToken & { decimals: number };
}

async function tradeRequest(
  deps: Deps,
  session: Session,
  input: TradeInput,
): Promise<{
  request: TradeRequest;
  token: TerminalToken & { decimals: number };
}> {
  const wallet = requireWallet(session, input.wallet);
  if (input.side !== "buy" && input.side !== "sell") {
    throw badRequest("bad_side", 'side must be "buy" or "sell".');
  }
  const amount = units(
    input.side === "buy" ? input.usd : input.amount,
    "The amount",
  );
  if (input.side === "buy" && (amount < MIN_BUY || amount > MAX_BUY)) {
    throw badRequest("bad_amount", "A buy must be between 1 and 10,000 USDC.");
  }
  if (amount <= 0n)
    throw badRequest("bad_amount", "The amount must be above zero.");
  const token = await knownToken(deps, input.mint);
  const paying = input.side === "buy" ? USDC.mint : token.mint;
  if ((await deps.chain.tokenBalance(wallet, paying)) < amount) {
    throw badRequest(
      "insufficient_balance",
      input.side === "buy"
        ? "This wallet does not hold that much USDC."
        : `This wallet does not hold that much ${token.symbol}.`,
    );
  }
  return {
    token,
    request:
      input.side === "buy"
        ? { wallet, mint: token.mint, side: "buy", usd: amount as Usd }
        : {
            wallet,
            mint: token.mint,
            side: "sell",
            amount: amount as TokenAmount,
          },
  };
}

/** Public reads must never forward a provider's refusal or connection details. */
export async function readMarket<T>(
  operation:
    | "tokens"
    | "search"
    | "token"
    | "candles"
    | "market"
    | "trades"
    | "holders",
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError) throw error;
    const reason =
      error instanceof VibedError
        ? `HTTP ${error.status}`
        : "no usable response";
    console.error(`[Vibed Terminal] ${operation}: ${reason}`);
    throw new HttpError(
      502,
      "terminal_down",
      "Market data from the Vibed Terminal is unavailable. Try again later.",
    );
  }
}

async function viaTerminal<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof VibedError && error.status < 500) {
      throw new HttpError(400, "terminal_refused", error.message);
    }
    if (error instanceof VibedError) {
      throw new HttpError(
        502,
        "terminal_down",
        "The trading terminal is not answering. Try again.",
      );
    }
    throw error;
  }
}

export async function quoteTrade(
  deps: Deps,
  session: Session,
  input: TradeInput,
) {
  const { request, token } = await tradeRequest(deps, session, input);
  const quote = await viaTerminal(() => deps.terminal.quote(request));
  return {
    ...quote,
    symbol: token.symbol,
    decimals: token.decimals,
    price: token.price,
  };
}

export async function buildTrade(
  deps: Deps,
  session: Session,
  input: TradeInput,
) {
  const { request } = await tradeRequest(deps, session, input);
  return viaTerminal(() => deps.terminal.build(request));
}

/** Sends a signed trade to Vibed, remembers its signature, and settles it. */
/**
 * Sends a signed trade and returns the signature to follow. The trade is on
 * record before it leaves, by the signature the wallet put in it, so a request
 * that dies halfway loses nothing. Only a refusal means it was not sent.
 */
async function send(
  deps: Pick<Deps, "db" | "terminal">,
  input: SubmitInput,
  record: (signature: string) => Promise<boolean>,
): Promise<string> {
  const own = signatureOf(input.signedTransaction);
  const recorded = own !== null && (await record(own));
  const forget = async () => {
    if (!recorded) return;
    await deps.db.query(
      "DELETE FROM submissions WHERE signature = $1 AND state = 'pending'",
      [own],
    );
  };
  let signature: string;
  try {
    signature = (await deps.terminal.submit(input)).signature;
  } catch (error) {
    const refused = error instanceof VibedError && error.status < 500;
    if (own && !refused) return own;
    await forget();
    return viaTerminal(() => Promise.reject(error));
  }
  if (signature !== own) {
    await record(signature);
    await forget();
  }
  return signature;
}

export async function submitTrade(
  deps: Deps,
  session: Session,
  input: {
    mint: unknown;
    fingerprint: unknown;
    signedTransaction: unknown;
    sweepId?: string;
  },
): Promise<Settlement> {
  if (
    typeof input.fingerprint !== "string" ||
    typeof input.signedTransaction !== "string"
  ) {
    throw badRequest(
      "bad_request",
      "A fingerprint and a signed transaction are required.",
    );
  }
  const { fingerprint, signedTransaction } = input;
  const token = await knownToken(deps, input.mint);
  const record = async (signature: string) => {
    const now = deps.clock.now();
    const created = await deps.db.query(
      `INSERT INTO submissions
         (signature, user_id, wallet, mint, symbol, decimals, sweep_id, state, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8, $8)
       ON CONFLICT (signature) DO NOTHING RETURNING signature`,
      [
        signature,
        session.userId,
        session.wallet,
        token.mint,
        token.symbol,
        token.decimals,
        input.sweepId ?? null,
        now,
      ],
    );
    return created.length > 0;
  };
  const signature = await send(
    deps,
    {
      wallet: session.wallet,
      mint: token.mint,
      signedTransaction,
      fingerprint,
    },
    record,
  );
  return settleSubmission(deps, signature);
}

type SubmissionRow = {
  signature: string;
  user_id: string;
  wallet: string;
  mint: string;
  symbol: string;
  decimals: number;
  sweep_id: string | null;
  state: "pending" | "settled" | "failed";
  error: string | null;
  created_at: string;
};

export type TradeRow = {
  id: string;
  side: "buy" | "sell";
  mint: string;
  symbol: string;
  decimals: number;
  token_amount: string;
  usdc_amount: string;
  known_qty: string;
  known_cost: string;
  realized_profit: string;
  liquidity_usd: string | null;
  eligible: boolean;
  signature: string;
  created_at: string;
};

export function toTrade(row: TradeRow): Trade {
  return {
    id: row.id,
    side: row.side,
    mint: row.mint,
    symbol: row.symbol,
    decimals: Number(row.decimals),
    tokenAmount: BigInt(row.token_amount) as TokenAmount,
    usdcAmount: BigInt(row.usdc_amount) as Usd,
    knownQty: BigInt(row.known_qty) as TokenAmount,
    knownCost: BigInt(row.known_cost) as Usd,
    realizedProfit: BigInt(row.realized_profit) as Usd,
    liquidity:
      row.liquidity_usd === null ? null : (BigInt(row.liquidity_usd) as Usd),
    eligible: row.eligible,
    signature: row.signature,
    createdAt: Number(row.created_at),
  };
}

export const TRADE_COLUMNS =
  "id, side, mint, symbol, decimals, token_amount, usdc_amount, known_qty, known_cost, realized_profit, liquidity_usd, eligible, signature, created_at";

async function fail(
  db: Db,
  now: number,
  signature: string,
  error: string,
): Promise<Settlement> {
  const rows = await db.query<{ sweep_id: string | null }>(
    "UPDATE submissions SET state = 'failed', error = $1, updated_at = $2 WHERE signature = $3 AND state = 'pending' RETURNING sweep_id",
    [error, now, signature],
  );
  // A cash-out whose sell did not happen has sold nothing. Let it go.
  const sweepId = rows[0]?.sweep_id;
  if (sweepId) {
    await tryTransition(() =>
      transitionSweep(db, now, sweepId, "abandon", {
        failure: `sell_${error}`,
      }),
    );
  }
  return { status: "failed", signature, error };
}

/**
 * Reads the fill of a submitted trade from the chain and stores it. Safe to
 * call any number of times: a signature is settled once.
 */
export async function settleSubmission(
  deps: Pick<Deps, "db" | "clock" | "chain" | "terminal" | "config">,
  signature: string,
  userId?: string,
): Promise<Settlement> {
  const rows = await deps.db.query<SubmissionRow>(
    "SELECT * FROM submissions WHERE signature = $1",
    [signature],
  );
  const submission = rows[0];
  if (!submission || (userId && submission.user_id !== userId)) {
    throw new HttpError(
      404,
      "unknown_trade",
      "We have no trade with that signature.",
    );
  }
  if (submission.state === "failed") {
    return { status: "failed", signature, error: submission.error ?? "failed" };
  }
  if (submission.state === "settled") {
    const stored = await deps.db.query<TradeRow>(
      `SELECT ${TRADE_COLUMNS} FROM trades WHERE signature = $1`,
      [signature],
    );
    return { status: "settled", signature, trade: toTrade(stored[0]) };
  }

  const now = deps.clock.now();
  const status = await deps.chain.transaction(signature);
  if (status.status === "pending") {
    if (now - Number(submission.created_at) > CONFIRM_LIMIT) {
      return fail(deps.db, now, signature, "not_confirmed");
    }
    return { status: "pending", signature };
  }
  if (status.status === "failed")
    return fail(deps.db, now, signature, status.error);

  const { wallet, mint } = submission;
  const tokenDelta = changeFor(status.changes, wallet, mint);
  const usdcDelta = changeFor(status.changes, wallet, USDC.mint);
  const side =
    tokenDelta > 0n && usdcDelta < 0n
      ? "buy"
      : tokenDelta < 0n && usdcDelta > 0n
        ? "sell"
        : null;
  if (!side) return fail(deps.db, now, signature, "not_a_swap");
  const tokens = (tokenDelta < 0n ? -tokenDelta : tokenDelta) as TokenAmount;
  const usdc = (usdcDelta < 0n ? -usdcDelta : usdcDelta) as Usd;

  // Read outside the transaction: both are other systems.
  const balanceAfter = await deps.chain.tokenBalance(wallet, mint);
  const liquidity = await deps.terminal
    .token(mint)
    .then((token) => token?.liquidity ?? null)
    .catch(() => null);
  const occurredAt = status.blockTime ?? now;

  const trade = await deps.db.transaction(async (tx) => {
    const locked = await tx.query<{ state: string }>(
      "SELECT state FROM submissions WHERE signature = $1 FOR UPDATE",
      [signature],
    );
    if (locked[0]?.state !== "pending") return null;

    // FOR UPDATE locks nothing while there is no row. Two first buys settling
    // together would both start from zero and one would lose its cost.
    await tx.query(
      `INSERT INTO positions (wallet, mint, user_id, symbol, decimals, known_qty, known_cost, updated_at)
       VALUES ($1, $2, $3, $4, $5, 0, 0, $6) ON CONFLICT (wallet, mint) DO NOTHING`,
      [
        wallet,
        mint,
        submission.user_id,
        submission.symbol,
        submission.decimals,
        now,
      ],
    );
    const held = await tx.query<{ known_qty: string; known_cost: string }>(
      "SELECT known_qty, known_cost FROM positions WHERE wallet = $1 AND mint = $2 FOR UPDATE",
      [wallet, mint],
    );
    const before: Position = held[0]
      ? {
          knownQty: BigInt(held[0].known_qty) as TokenAmount,
          knownCost: BigInt(held[0].known_cost) as Usd,
        }
      : EMPTY_POSITION;

    let after: Position;
    let knownQty = 0n as TokenAmount;
    let knownCost = ZERO_USD;
    let realizedProfit = ZERO_USD;
    if (side === "buy") {
      after = buy(before, { tokens, usdc });
    } else {
      // The balance before this sell is the balance now plus what it sold.
      const balanceBefore = (balanceAfter + tokens) as TokenAmount;
      const result = sell(clampToBalance(before, balanceBefore), {
        tokens,
        proceeds: usdc,
      });
      after = result.position;
      knownQty = result.knownQty;
      knownCost = result.cost;
      realizedProfit = result.realizedProfit;
    }
    const eligible =
      side === "sell" &&
      liquidity !== null &&
      liquidity >= deps.config.minLiquidity;

    const id = newTradeId();
    await tx.query(
      `INSERT INTO trades (id, user_id, wallet, mint, symbol, decimals, side, token_amount,
         usdc_amount, signature, known_qty, known_cost, realized_profit, liquidity_usd, eligible, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [
        id,
        submission.user_id,
        wallet,
        mint,
        submission.symbol,
        submission.decimals,
        side,
        tokens,
        usdc,
        signature,
        knownQty,
        knownCost,
        realizedProfit,
        liquidity,
        eligible,
        occurredAt,
      ],
    );
    await tx.query(
      `INSERT INTO positions (wallet, mint, user_id, symbol, decimals, known_qty, known_cost, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (wallet, mint) DO UPDATE
         SET known_qty = EXCLUDED.known_qty, known_cost = EXCLUDED.known_cost, updated_at = EXCLUDED.updated_at`,
      [
        wallet,
        mint,
        submission.user_id,
        submission.symbol,
        submission.decimals,
        after.knownQty,
        after.knownCost,
        now,
      ],
    );
    await tx.query(
      "UPDATE submissions SET state = 'settled', updated_at = $1 WHERE signature = $2",
      [now, signature],
    );
    if (submission.sweep_id) {
      const sweepId = submission.sweep_id;
      if (side === "sell") {
        await tryTransition(() =>
          transitionSweep(tx, now, sweepId, "sell_confirmed", {
            sell_trade_id: id,
            sold_proceeds: usdc,
            realized_profit: realizedProfit,
          }),
        );
        // The rule did its job: the trader sold the share it named.
        await tx.query(
          `UPDATE rules SET state = 'done', updated_at = $1
           WHERE id = (SELECT rule_id FROM sweeps WHERE id = $2) AND state IN ('active', 'fired')`,
          [now, sweepId],
        );
      }
    }
    return id;
  });

  const stored = await deps.db.query<TradeRow>(
    `SELECT ${TRADE_COLUMNS} FROM trades WHERE signature = $1`,
    [signature],
  );
  if (!stored[0]) {
    // Another request settled or failed it between our read and our lock.
    return trade === null
      ? settleSubmission(deps, signature, userId)
      : { status: "pending", signature };
  }
  return { status: "settled", signature, trade: toTrade(stored[0]) };
}

export type PositionView = {
  mint: string;
  symbol: string;
  name: string;
  decimals: number;
  balance: TokenAmount;
  /** The part of the balance whose cost we know. */
  knownQty: TokenAmount;
  knownCost: Usd;
  averageCost: Price | null;
  price: Price | null;
  value: Usd | null;
  /** Value of the known part minus its cost. Negative when under water. */
  unrealized: bigint | null;
  liquidity: Usd | null;
};

export async function portfolio(deps: Deps, session: Session) {
  const { wallet } = session;
  const [balances, positions, trades] = await Promise.all([
    deps.chain.tokenBalances(wallet),
    deps.db.query<{
      mint: string;
      symbol: string;
      decimals: number;
      known_qty: string;
      known_cost: string;
    }>(
      "SELECT mint, symbol, decimals, known_qty, known_cost FROM positions WHERE wallet = $1",
      [wallet],
    ),
    deps.db.query<TradeRow>(
      `SELECT ${TRADE_COLUMNS} FROM trades WHERE wallet = $1 ORDER BY created_at DESC, id DESC LIMIT 50`,
      [wallet],
    ),
  ]);
  const known = new Map(positions.map((row) => [row.mint, row]));
  const views: PositionView[] = [];
  for (const held of balances) {
    if (held.mint === USDC.mint || held.amount <= 0n) continue;
    const token = await deps.terminal.token(held.mint).catch(() => null);
    const row = known.get(held.mint);
    if (!token && !row) continue;
    const decimals = token?.decimals ?? Number(row?.decimals ?? held.decimals);
    const position = clampToBalance(
      row
        ? {
            knownQty: BigInt(row.known_qty) as TokenAmount,
            knownCost: BigInt(row.known_cost) as Usd,
          }
        : EMPTY_POSITION,
      held.amount,
    );
    const price = token?.price ?? null;
    views.push({
      mint: held.mint,
      symbol: token?.symbol ?? row?.symbol ?? "?",
      name: token?.name ?? row?.symbol ?? held.mint,
      decimals,
      balance: held.amount,
      knownQty: position.knownQty,
      knownCost: position.knownCost,
      averageCost: averageCost(position, decimals),
      price,
      value: price === null ? null : valueAt(held.amount, decimals, price),
      unrealized:
        price === null || position.knownQty === 0n
          ? null
          : valueAt(position.knownQty, decimals, price) - position.knownCost,
      liquidity: token?.liquidity ?? null,
    });
  }
  views.sort((a, b) => Number((b.value ?? 0n) - (a.value ?? 0n)));
  return {
    wallet,
    usdc: await deps.chain.tokenBalance(wallet, USDC.mint),
    positions: views,
    trades: trades.map(toTrade),
  };
}

/** Price candles for a token the terminal lists. */
export async function tokenCandles(
  deps: Pick<Deps, "terminal">,
  mint: unknown,
  timeframe: unknown,
) {
  if (!TIMEFRAMES.includes(timeframe as Timeframe)) {
    throw badRequest("bad_timeframe", "That timeframe is not offered.");
  }
  const token = await knownToken(deps, mint);
  return deps.terminal.candles(token.mint, timeframe as Timeframe);
}

/** The latest trades of a token by anyone, and its largest holders. */
export async function tokenMarket(deps: Pick<Deps, "terminal">, mint: unknown) {
  const token = await knownToken(deps, mint);
  const [trades, holders] = await Promise.allSettled([
    readMarket("trades", () => deps.terminal.trades(token.mint)),
    readMarket("holders", () => deps.terminal.holders(token.mint)),
  ]);
  if (trades.status === "rejected" && holders.status === "rejected")
    throw trades.reason;
  const unavailable: ("trades" | "holders")[] = [];
  if (trades.status === "rejected") unavailable.push("trades");
  if (holders.status === "rejected") unavailable.push("holders");
  return {
    trades: trades.status === "fulfilled" ? trades.value : [],
    holders: holders.status === "fulfilled" ? holders.value : [],
    unavailable,
  };
}
