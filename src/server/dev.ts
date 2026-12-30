import { DAY } from "@/adapters/clock";
import { FAKE_TOKENS, fakeSign } from "@/adapters/vibed/fake-terminal";
import { base58Encode } from "@/domain/base58";
import { newUserId } from "@/domain/ids";
import { type Price, parseUsd, priceToDecimal, type Usd } from "@/domain/money";
import { USDC } from "@/domain/tokens";
import type { Session } from "./auth";
import { myCard } from "./cards";
import { payForSweep, sellSweep, startSweep } from "./cashout";
import type { Deps } from "./deps";
import { badRequest, HttpError } from "./http";
import { listReceipts, shareReceipt, updateProfile } from "./profiles";
import { createRule } from "./rules";
import type { Fakes } from "./runtime";
import { runTick } from "./tick";
import { buildTrade, submitTrade } from "./trading";

/**
 * Controls for the demo, where the market, the chain and Vibed are fakes.
 * Every function here takes the fakes, so none of it can run against the
 * real systems: the route answers 404 when there are none.
 */

function needSession(session: Session | null): Session {
  if (!session)
    throw new HttpError(401, "signed_out", "Connect a wallet first.");
  return session;
}

function microUsd(value: unknown, fallback: Usd): Usd {
  if (value === undefined) return fallback;
  if (typeof value !== "string" || !/^\d{1,12}$/.test(value)) {
    throw badRequest(
      "bad_amount",
      "The amount must be a whole number, as a string.",
    );
  }
  return BigInt(value) as Usd;
}

async function usableCard(deps: Deps, session: Session): Promise<string> {
  const rows = await deps.db.query<{ vibed_card_id: string | null }>(
    "SELECT vibed_card_id FROM cards WHERE user_id = $1 AND state IN ('active', 'frozen') ORDER BY created_at DESC LIMIT 1",
    [session.userId],
  );
  if (!rows[0]?.vibed_card_id) {
    throw new HttpError(
      409,
      "no_card",
      "You have no virtual card that is switched on.",
    );
  }
  return rows[0].vibed_card_id;
}

export async function devAction(
  deps: Deps,
  fakes: Fakes,
  maybeSession: Session | null,
  action: string,
  body: Record<string, unknown>,
): Promise<object> {
  switch (action) {
    case "fund": {
      const session = needSession(maybeSession);
      const amount = microUsd(body.usd, parseUsd(1000));
      const held = fakes.chain.balanceOf(session.wallet, USDC.mint);
      fakes.chain.setBalance(session.wallet, USDC.mint, held + amount);
      return { usdc: held + amount };
    }
    case "price": {
      const token = await deps.terminal.token(String(body.mint));
      if (!token?.price)
        throw new HttpError(404, "unknown_token", "No such token.");
      const percent = Number(body.percent);
      if (!Number.isInteger(percent) || percent < 1 || percent > 10_000) {
        throw badRequest(
          "bad_percent",
          "Give the new price as a percent of the old one, 1 to 10000.",
        );
      }
      const next = ((token.price * BigInt(percent)) / 100n) as Price;
      fakes.market.setPrice(token.mint, priceToDecimal(next));
      // The demo's price just jumped, so the kept list is wrong.
      await deps.db.query("DELETE FROM market_snapshots");
      return { price: next };
    }
    case "clock": {
      const ms = Number(body.ms);
      if (!Number.isInteger(ms) || ms < 1 || ms > 30 * DAY) {
        throw badRequest("bad_time", "Advance the clock by up to 30 days.");
      }
      fakes.clock.advance(ms);
      await fakes.flush();
      return { now: deps.clock.now() };
    }
    case "pay": {
      // Stands in for the wallet sending USDC to the payment's address.
      const session = needSession(maybeSession);
      const rows = await deps.db.query<{
        payment_id: string;
        pay_amount: string;
        pay_address: string;
      }>(
        "SELECT payment_id, pay_amount, pay_address FROM sweeps WHERE id = $1 AND user_id = $2 AND state = 'paying'",
        [body.sweepId, session.userId],
      );
      if (!rows[0])
        throw new HttpError(
          409,
          "wrong_state",
          "This cash-out is not waiting for a payment.",
        );
      const amount = BigInt(rows[0].pay_amount);
      if (fakes.chain.balanceOf(session.wallet, USDC.mint) < amount) {
        throw badRequest(
          "no_funds",
          "The wallet does not hold enough USDC for this payment.",
        );
      }
      const signature = fakes.chain.confirm([
        { owner: session.wallet, mint: USDC.mint, delta: -amount },
        { owner: rows[0].pay_address, mint: USDC.mint, delta: amount },
      ]);
      await fakes.sandbox.payPayment(rows[0].payment_id);
      await fakes.flush();
      return { signature };
    }
    case "purchase": {
      const session = needSession(maybeSession);
      const cardId = await usableCard(deps, session);
      const merchant =
        typeof body.merchant === "string" ? body.merchant.slice(0, 60) : "";
      if (!merchant.trim()) throw badRequest("bad_merchant", "Name the shop.");
      await fakes.sandbox.simulateTransaction(cardId, {
        amount: microUsd(body.amount, parseUsd(10)),
        merchant,
        outcome: body.outcome === "declined" ? "declined" : "approved",
      });
      await fakes.flush();
      return { ok: true };
    }
    case "code": {
      const session = needSession(maybeSession);
      // A made-up code for the demo. It is shown to the owner and stored nowhere.
      const code = String(100_000 + Math.floor(Math.random() * 900_000));
      fakes.vibed.sendCode(await usableCard(deps, session), code);
      await fakes.flush();
      return { ok: true };
    }
    case "tick":
      await fakes.flush();
      return runTick(deps);
    case "seed":
      return { seeded: await seedDemo(deps, fakes) };
    default:
      throw new HttpError(404, "not_found", "No such demo control.");
  }
}

type DemoTrader = {
  handle: string | null;
  token: number;
  buy: number;
  /** The token was bought at this fraction of today's price, in percent. */
  boughtAt: number;
  sellShareBps: number;
  load: number;
  purchases: [merchant: string, amount: number][];
  share: number;
  showMerchant?: boolean;
  rules?: [multipleBps: number, shareBps: number][];
};

const DEMO: DemoTrader[] = [
  {
    handle: "mira",
    token: 0,
    buy: 400,
    boughtAt: 32,
    sellShareBps: 7000,
    load: 320,
    purchases: [
      ["BLUE BOTTLE COFFEE", 6.5],
      ["WHOLE FOODS MARKET", 84.2],
      ["SHELL OIL 5742", 41],
      ["DELTA AIR LINES", 162.4],
    ],
    share: 3,
    rules: [
      // Bought at 32% of today's price, so anything under about 3x has passed.
      [40_000, 5000],
      [100_000, 10_000],
    ],
  },
  {
    handle: "oko",
    token: 1,
    buy: 250,
    boughtAt: 45,
    sellShareBps: 10_000,
    load: 240,
    purchases: [
      ["AIRBNB * LISBON", 188.9],
      ["UBER TRIP", 23.1],
    ],
    share: 2,
    showMerchant: true,
  },
  {
    handle: "juno",
    token: 2,
    buy: 150,
    boughtAt: 62,
    sellShareBps: 6000,
    load: 110,
    purchases: [
      ["SPOTIFY", 11.99],
      ["STEAM GAMES", 39.99],
    ],
    share: 1,
    rules: [[30_000, 2500]],
  },
  {
    handle: null,
    token: 3,
    buy: 300,
    boughtAt: 55,
    sellShareBps: 10_000,
    load: 200,
    purchases: [["IKEA STORE", 74.5]],
    share: 0,
  },
];

/** A stable, well-formed address for a demo trader. */
function demoWallet(index: number): string {
  const bytes = new Uint8Array(32);
  bytes.fill(index + 1);
  bytes[0] = 200 + index;
  return base58Encode(bytes);
}

/**
 * Fills the demo with a few traders who traded, cashed out and spent through
 * the same code a real trader uses. Returns false if it was already done.
 */
export async function seedDemo(deps: Deps, fakes: Fakes): Promise<boolean> {
  const done = await deps.db.query(
    "SELECT id FROM users WHERE handle = 'mira'",
  );
  if (done.length > 0) return false;

  for (const [index, trader] of DEMO.entries()) {
    const wallet = demoWallet(index);
    const userId = newUserId();
    await deps.db.query(
      "INSERT INTO users (id, wallet, created_at) VALUES ($1, $2, $3)",
      [userId, wallet, deps.clock.now()],
    );
    const session: Session = { userId, wallet, expiresAt: 0 };
    const token = FAKE_TOKENS[trader.token];
    const today = (await deps.terminal.token(token.mint))?.price;
    if (!today) continue;
    fakes.chain.setBalance(wallet, USDC.mint, parseUsd(5000));

    // Buy at the older, lower price. Then the market is back at today's.
    fakes.market.setPrice(
      token.mint,
      priceToDecimal(((today * BigInt(trader.boughtAt)) / 100n) as Price),
    );
    const built = await buildTrade(deps, session, {
      wallet,
      mint: token.mint,
      side: "buy",
      usd: parseUsd(trader.buy).toString(),
    });
    await submitTrade(deps, session, {
      mint: token.mint,
      fingerprint: built.fingerprint,
      signedTransaction: fakeSign(built.transaction),
    });
    fakes.market.setPrice(token.mint, priceToDecimal(today));

    const held = await deps.chain.tokenBalance(wallet, token.mint);
    const started = await startSweep(deps, session, {
      wallet,
      mint: token.mint,
      amount: ((held * BigInt(trader.sellShareBps)) / 10_000n).toString(),
    });
    const { sweep } = await sellSweep(deps, session, {
      sweepId: started.sweep.id,
      fingerprint: started.fingerprint,
      signedTransaction: fakeSign(started.transaction),
    });
    await payForSweep(deps, session, {
      sweepId: sweep.id,
      loadAmount: parseUsd(trader.load).toString(),
      phone: "+14155550100",
    });
    await devAction(deps, fakes, session, "pay", { sweepId: sweep.id });
    fakes.clock.advance(31_000);
    await myCard(deps, session);

    for (const [merchant, amount] of trader.purchases) {
      fakes.clock.advance(47 * 60_000);
      await devAction(deps, fakes, session, "purchase", {
        merchant,
        amount: parseUsd(amount).toString(),
      });
    }
    if (trader.handle) {
      await updateProfile(deps, session, {
        handle: trader.handle,
        isPublic: true,
      });
    }
    const receipts = await listReceipts(deps, session);
    for (const receipt of receipts.slice(0, trader.share)) {
      await shareReceipt(deps, session, receipt.id, {
        shared: true,
        showMerchant: trader.showMerchant === true,
      });
    }
    for (const [multipleBps, shareBps] of trader.rules ?? []) {
      await createRule(deps, session, {
        wallet,
        mint: token.mint,
        triggerKind: "multiple",
        triggerValue: String(multipleBps),
        shareBps,
      });
    }
  }
  return true;
}
