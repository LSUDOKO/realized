import { beforeEach, describe, expect, it } from "vitest";
import { MINUTE } from "@/adapters/clock";
import { base58Encode } from "@/domain/base58";
import {
  clearedCookie,
  createNonce,
  NONCE_LIFETIME,
  openSession,
  requireSession,
  requireWallet,
  SESSION_COOKIE,
  SESSION_LIFETIME,
  sealSession,
  sessionCookie,
  verifySignIn,
} from "@/server/auth";
import { checkOrigin, HttpError } from "@/server/http";
import { type World, world } from "./helpers";

/** A wallet with a real Ed25519 key, as a browser wallet has. */
export async function testWallet() {
  const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const raw = new Uint8Array(
    await crypto.subtle.exportKey("raw", pair.publicKey),
  );
  return {
    address: base58Encode(raw),
    async sign(message: string) {
      const signature = await crypto.subtle.sign(
        { name: "Ed25519" },
        pair.privateKey,
        new TextEncoder().encode(message),
      );
      return base58Encode(new Uint8Array(signature));
    },
  };
}

const rejects = async (
  promise: Promise<unknown>,
  status: number,
  code: string,
) => {
  await expect(promise).rejects.toMatchObject({ status, code });
  await expect(promise).rejects.toBeInstanceOf(HttpError);
};

describe("sign-in with Solana", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  it("signs a wallet in with a good signature and makes its user once", async () => {
    const wallet = await testWallet();
    const { nonce, message } = await createNonce(w, wallet.address);
    expect(message).toContain(
      "localhost:3000 wants you to sign in with your Solana account:",
    );
    expect(message).toContain(wallet.address);
    expect(message).toContain(`Nonce: ${nonce}`);
    expect(message).toContain("It moves no funds.");

    const { session, token } = await verifySignIn(w, {
      wallet: wallet.address,
      nonce,
      signature: await wallet.sign(message),
    });
    expect(session.wallet).toBe(wallet.address);
    expect(session.userId).toMatch(/^usr_/);
    expect(openSession(token, w.config.sessionSecret, w.clock.now())).toEqual(
      session,
    );

    const again = await createNonce(w, wallet.address);
    const second = await verifySignIn(w, {
      wallet: wallet.address,
      nonce: again.nonce,
      signature: await wallet.sign(again.message),
    });
    expect(second.session.userId).toBe(session.userId);
    expect(await w.db.query("SELECT id FROM users")).toHaveLength(1);
  });

  it("refuses a reused nonce", async () => {
    const wallet = await testWallet();
    const { nonce, message } = await createNonce(w, wallet.address);
    const input = {
      wallet: wallet.address,
      nonce,
      signature: await wallet.sign(message),
    };
    await verifySignIn(w, input);
    await rejects(verifySignIn(w, input), 401, "bad_nonce");
  });

  it("refuses an expired nonce", async () => {
    const wallet = await testWallet();
    const { nonce, message } = await createNonce(w, wallet.address);
    w.clock.advance(NONCE_LIFETIME + 1);
    await rejects(
      verifySignIn(w, {
        wallet: wallet.address,
        nonce,
        signature: await wallet.sign(message),
      }),
      401,
      "bad_nonce",
    );
    expect(await w.db.query("SELECT id FROM users")).toHaveLength(0);
  });

  it("refuses a signature from another wallet, and uses the nonce up", async () => {
    const wallet = await testWallet();
    const thief = await testWallet();
    const { nonce, message } = await createNonce(w, wallet.address);
    await rejects(
      verifySignIn(w, {
        wallet: wallet.address,
        nonce,
        signature: await thief.sign(message),
      }),
      401,
      "bad_signature",
    );
    await rejects(
      verifySignIn(w, {
        wallet: wallet.address,
        nonce,
        signature: await wallet.sign(message),
      }),
      401,
      "bad_nonce",
    );
  });

  it("refuses a nonce issued to another wallet", async () => {
    const wallet = await testWallet();
    const other = await testWallet();
    const { nonce, message } = await createNonce(w, wallet.address);
    await rejects(
      verifySignIn(w, {
        wallet: other.address,
        nonce,
        signature: await other.sign(message),
      }),
      401,
      "bad_nonce",
    );
  });

  it("refuses a signature over a message we did not issue", async () => {
    const wallet = await testWallet();
    const { nonce, message } = await createNonce(w, wallet.address);
    const forged = message.replace("localhost:3000", "evil.example");
    await rejects(
      verifySignIn(w, {
        wallet: wallet.address,
        nonce,
        signature: await wallet.sign(forged),
      }),
      401,
      "bad_signature",
    );
  });

  it("refuses input that is not a wallet, a nonce or a signature", async () => {
    await rejects(createNonce(w, "not-a-wallet"), 400, "bad_wallet");
    await rejects(createNonce(w, undefined), 400, "bad_wallet");
    const wallet = await testWallet();
    await rejects(
      verifySignIn(w, { wallet: wallet.address, nonce: 5, signature: "x" }),
      400,
      "bad_request",
    );
    const { nonce } = await createNonce(w, wallet.address);
    await rejects(
      verifySignIn(w, { wallet: wallet.address, nonce, signature: "0OIl" }),
      400,
      "bad_signature",
    );
  });
});

describe("sessions", () => {
  const secret = "test-secret";
  const session = {
    userId: "usr_1" as never,
    wallet: "Wallet1111111111111111111111111111111111111",
    expiresAt: 1000,
  };

  it("opens what it sealed, until it expires", () => {
    const token = sealSession(session, secret);
    expect(openSession(token, secret, 999)).toEqual(session);
    expect(openSession(token, secret, 1000)).toBeNull();
  });

  it("refuses a changed payload, another secret and junk", () => {
    const token = sealSession(session, secret);
    const [payload, signature] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ u: "usr_2", w: session.wallet, e: 9e15 }),
    ).toString("base64url");
    expect(openSession(`${forged}.${signature}`, secret, 0)).toBeNull();
    expect(openSession(token, "other-secret", 0)).toBeNull();
    expect(openSession(`${payload}.`, secret, 0)).toBeNull();
    expect(openSession(`${token}.extra`, secret, 0)).toBeNull();
    expect(openSession("", secret, 0)).toBeNull();
    expect(openSession(null, secret, 0)).toBeNull();
    expect(openSession(token, "", 0)).toBeNull();
    expect(() => sealSession(session, "")).toThrow();
  });

  it("sets an HTTP-only cookie, Secure on https, and clears it on sign-out", () => {
    const local = sessionCookie("tok", "http://localhost:3000");
    expect(local).toContain(`${SESSION_COOKIE}=tok`);
    expect(local).toContain("HttpOnly");
    expect(local).toContain("SameSite=Lax");
    expect(local).toContain(`Max-Age=${SESSION_LIFETIME / 1000}`);
    expect(local).not.toContain("Secure");
    expect(sessionCookie("tok", "https://realized.example")).toContain(
      "; Secure",
    );
    expect(clearedCookie("https://realized.example")).toContain("Max-Age=0");
  });
});

describe("guards", () => {
  let w: World;
  beforeEach(async () => {
    w = await world();
  });

  const request = (cookie?: string) =>
    new Request("http://localhost:3000/api/x", {
      headers: cookie ? { cookie } : {},
    });

  it("lets a signed-in request through and stops the rest", () => {
    const session = {
      userId: "usr_1" as never,
      wallet: "Wallet1111111111111111111111111111111111111",
      expiresAt: w.clock.now() + MINUTE,
    };
    const token = sealSession(session, w.config.sessionSecret);
    expect(
      requireSession(w, request(`theme=dark; ${SESSION_COOKIE}=${token}`)),
    ).toEqual(session);
    for (const cookie of [
      undefined,
      `${SESSION_COOKIE}=junk`,
      `other=${token}`,
    ]) {
      expect(() => requireSession(w, request(cookie))).toThrow(
        expect.objectContaining({ status: 401, code: "signed_out" }),
      );
    }
    w.clock.advance(2 * MINUTE);
    expect(() =>
      requireSession(w, request(`${SESSION_COOKIE}=${token}`)),
    ).toThrow(expect.objectContaining({ status: 401 }));
  });

  it("stops a wallet that does not match the session", () => {
    const session = {
      userId: "usr_1" as never,
      wallet: "WalletA",
      expiresAt: 0,
    };
    expect(requireWallet(session, "WalletA")).toBe("WalletA");
    for (const other of ["WalletB", undefined, null, ""]) {
      expect(() => requireWallet(session, other)).toThrow(
        expect.objectContaining({ status: 403, code: "wrong_wallet" }),
      );
    }
  });

  it("refuses a POST whose Origin is another site", () => {
    const post = (headers: Record<string, string>) =>
      new Request("http://localhost:3000/api/x", { method: "POST", headers });
    expect(() => checkOrigin(post({ host: "localhost:3000" }))).not.toThrow();
    expect(() =>
      checkOrigin(
        post({ host: "localhost:3000", origin: "http://localhost:3000" }),
      ),
    ).not.toThrow();
    for (const origin of [
      "https://evil.example",
      "null",
      "http://localhost:3001",
    ]) {
      expect(() =>
        checkOrigin(post({ host: "localhost:3000", origin })),
      ).toThrow(expect.objectContaining({ status: 403, code: "bad_origin" }));
    }
    expect(() =>
      checkOrigin(
        new Request("http://localhost:3000/", {
          headers: { origin: "https://evil.example" },
        }),
      ),
    ).not.toThrow();
  });
});
