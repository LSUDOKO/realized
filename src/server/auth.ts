import { createHmac, timingSafeEqual } from "node:crypto";
import { MINUTE } from "@/adapters/clock";
import { base58Decode, isWalletAddress } from "@/domain/base58";
import { newUserId, type UserId } from "@/domain/ids";
import type { Clock } from "@/ports/clock";
import type { Db } from "@/ports/db";
import type { Config } from "./config";
import { badRequest, HttpError } from "./http";

/**
 * Sign-In With Solana. The wallet signs a plain-text message that names our
 * domain and a nonce we issued. Nothing here can move funds.
 */

export const NONCE_LIFETIME = 10 * MINUTE;
export const SESSION_LIFETIME = 7 * 24 * 60 * MINUTE;
export const SESSION_COOKIE = "realized_session";

type AuthDeps = {
  db: Db;
  clock: Clock;
  config: Pick<Config, "appUrl" | "sessionSecret">;
};

export type Session = { userId: UserId; wallet: string; expiresAt: number };

export function signInMessage(input: {
  appUrl: string;
  wallet: string;
  nonce: string;
  issuedAt: number;
}): string {
  const url = new URL(input.appUrl);
  return [
    `${url.host} wants you to sign in with your Solana account:`,
    input.wallet,
    "",
    "Sign in to Realized. This signature proves you own the wallet. It moves no funds.",
    "",
    `URI: ${url.origin}`,
    "Version: 1",
    "Chain ID: mainnet",
    `Nonce: ${input.nonce}`,
    `Issued At: ${new Date(input.issuedAt).toISOString()}`,
    `Expiration Time: ${new Date(input.issuedAt + NONCE_LIFETIME).toISOString()}`,
  ].join("\n");
}

function randomToken(bytes: number): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(bytes))).toString(
    "base64url",
  );
}

export async function createNonce(deps: AuthDeps, wallet: unknown) {
  if (!isWalletAddress(wallet)) {
    throw badRequest("bad_wallet", "That is not a Solana wallet address.");
  }
  const nonce = randomToken(16);
  const issuedAt = deps.clock.now();
  await deps.db.query("DELETE FROM auth_nonces WHERE expires_at < $1", [
    issuedAt - NONCE_LIFETIME,
  ]);
  await deps.db.query(
    "INSERT INTO auth_nonces (nonce, wallet, issued_at, expires_at) VALUES ($1, $2, $3, $4)",
    [nonce, wallet, issuedAt, issuedAt + NONCE_LIFETIME],
  );
  return {
    nonce,
    message: signInMessage({
      appUrl: deps.config.appUrl,
      wallet,
      nonce,
      issuedAt,
    }),
  };
}

async function verifyEd25519(
  wallet: string,
  message: string,
  signature: Uint8Array,
): Promise<boolean> {
  if (signature.length !== 64) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    base58Decode(wallet) as BufferSource,
    { name: "Ed25519" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    { name: "Ed25519" },
    key,
    signature as BufferSource,
    new TextEncoder().encode(message),
  );
}

/** Checks a signed nonce, uses it up, and returns a session for the wallet. */
export async function verifySignIn(
  deps: AuthDeps,
  input: { wallet: unknown; nonce: unknown; signature: unknown },
): Promise<{ session: Session; token: string }> {
  const { wallet, nonce, signature } = input;
  if (!isWalletAddress(wallet)) {
    throw badRequest("bad_wallet", "That is not a Solana wallet address.");
  }
  if (typeof nonce !== "string" || typeof signature !== "string") {
    throw badRequest("bad_request", "A nonce and a signature are required.");
  }
  let signatureBytes: Uint8Array;
  try {
    signatureBytes = base58Decode(signature);
  } catch {
    throw badRequest("bad_signature", "The signature is not base58.");
  }

  const now = deps.clock.now();
  // Using the nonce up is the first write, so two requests can't share one.
  const used = await deps.db.query<{ issued_at: string }>(
    `UPDATE auth_nonces SET used_at = $1
     WHERE nonce = $2 AND wallet = $3 AND used_at IS NULL AND expires_at > $1
     RETURNING issued_at`,
    [now, nonce, wallet],
  );
  if (used.length === 0) {
    throw new HttpError(
      401,
      "bad_nonce",
      "That sign-in request has expired or was already used. Try again.",
    );
  }
  const message = signInMessage({
    appUrl: deps.config.appUrl,
    wallet,
    nonce,
    issuedAt: Number(used[0].issued_at),
  });
  if (!(await verifyEd25519(wallet, message, signatureBytes))) {
    throw new HttpError(
      401,
      "bad_signature",
      "The signature does not match this wallet.",
    );
  }

  const users = await deps.db.query<{ id: string }>(
    `INSERT INTO users (id, wallet, created_at) VALUES ($1, $2, $3)
     ON CONFLICT (wallet) DO UPDATE SET wallet = EXCLUDED.wallet RETURNING id`,
    [newUserId(), wallet, now],
  );
  const session: Session = {
    userId: users[0].id as UserId,
    wallet,
    expiresAt: now + SESSION_LIFETIME,
  };
  return { session, token: sealSession(session, deps.config.sessionSecret) };
}

function mac(payload: string, secret: string): Buffer {
  return createHmac("sha256", secret).update(payload).digest();
}

/** payload.signature, both base64url. The server keeps no session table. */
export function sealSession(session: Session, secret: string): string {
  if (!secret) throw new Error("SESSION_SECRET is not set");
  const payload = Buffer.from(
    JSON.stringify({
      u: session.userId,
      w: session.wallet,
      e: session.expiresAt,
    }),
  ).toString("base64url");
  return `${payload}.${mac(payload, secret).toString("base64url")}`;
}

export function openSession(
  token: string | null | undefined,
  secret: string,
  now: number,
): Session | null {
  if (!token || !secret) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const given = Buffer.from(signature, "base64url");
  const expected = mac(payload, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (
      typeof data.u !== "string" ||
      typeof data.w !== "string" ||
      typeof data.e !== "number" ||
      data.e <= now
    ) {
      return null;
    }
    return { userId: data.u as UserId, wallet: data.w, expiresAt: data.e };
  } catch {
    return null;
  }
}

export function sessionCookie(token: string, appUrl: string): string {
  const secure = appUrl.startsWith("https://") ? "; Secure" : "";
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_LIFETIME / 1000}${secure}`;
}

export function clearedCookie(appUrl: string): string {
  const secure = appUrl.startsWith("https://") ? "; Secure" : "";
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

function cookieValue(header: string | null, name: string): string | null {
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

export function sessionFrom(
  deps: Pick<AuthDeps, "clock" | "config">,
  request: Request,
): Session | null {
  return openSession(
    cookieValue(request.headers.get("cookie"), SESSION_COOKIE),
    deps.config.sessionSecret,
    deps.clock.now(),
  );
}

/** The guard for routes that need a signed-in user. */
export function requireSession(
  deps: Pick<AuthDeps, "clock" | "config">,
  request: Request,
): Session {
  const session = sessionFrom(deps, request);
  if (!session) {
    throw new HttpError(401, "signed_out", "Connect your wallet to continue.");
  }
  return session;
}

/** The guard for routes that act for one wallet: it must be the session's. */
export function requireWallet(session: Session, wallet: unknown): string {
  if (wallet !== session.wallet) {
    throw new HttpError(
      403,
      "wrong_wallet",
      "This wallet is not the one you signed in with.",
    );
  }
  return session.wallet;
}
