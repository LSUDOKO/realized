"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { base58Encode } from "@/domain/base58";
import { api, messageOf } from "./api";

/**
 * The trader's wallet. It signs the sign-in message and every transaction.
 * Realized never sees a key: a real wallet keeps its own, and the demo
 * wallet's key lives in this browser only.
 */

type Signer = {
  address: string;
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  /** Takes and returns a base64 transaction. */
  signTransaction(transaction: string): Promise<string>;
};

export type AppConfig = {
  fakes: boolean;
  /** The Cards key is a test key, so payments are off. */
  sandbox: boolean;
  tokenGate: boolean;
  telegram: boolean;
  /** Micro-dollars. Profit from a token below this does not score. */
  minLiquidity: string;
};

type WalletState = {
  /** False until we know whether a session exists. */
  ready: boolean;
  config: AppConfig | null;
  wallet: string | null;
  busy: boolean;
  error: string | null;
  /** Set when the trader has to pick a wallet, or has none. Empty means none. */
  choices: string[] | null;
  /** Without a name it uses the only wallet, or asks which one. */
  connect(name?: string): Promise<void>;
  closeChoices(): void;
  disconnect(): Promise<void>;
  signTransaction(transaction: string): Promise<string>;
};

const Context = createContext<WalletState | null>(null);

export function useWallet(): WalletState {
  const state = useContext(Context);
  if (!state) throw new Error("useWallet needs a WalletProvider above it");
  return state;
}

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/* ---------- the demo wallet ---------- */

const DEMO_KEY = "realized.demo-wallet";

/** A real Ed25519 key pair made in this browser, for the demo only. */
async function demoSigner(): Promise<Signer> {
  let stored = localStorage.getItem(DEMO_KEY);
  if (!stored) {
    const pair = (await crypto.subtle.generateKey("Ed25519", true, [
      "sign",
      "verify",
    ])) as CryptoKeyPair;
    stored = JSON.stringify({
      secret: toBase64(
        new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey)),
      ),
      address: base58Encode(
        new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
      ),
    });
    localStorage.setItem(DEMO_KEY, stored);
  }
  const { secret, address } = JSON.parse(stored) as {
    secret: string;
    address: string;
  };
  const key = await crypto.subtle.importKey(
    "pkcs8",
    fromBase64(secret),
    "Ed25519",
    false,
    ["sign"],
  );
  return {
    address,
    async signMessage(message) {
      return new Uint8Array(
        await crypto.subtle.sign("Ed25519", key, message as BufferSource),
      );
    },
    // The fake market accepts a transaction marked as signed.
    async signTransaction(transaction) {
      return `${transaction}.signed`;
    },
  };
}

/* ---------- a real wallet, found through the Wallet Standard ---------- */

type StandardAccount = { address: string; publicKey: Uint8Array };
type StandardWallet = {
  name: string;
  accounts: readonly StandardAccount[];
  features: Record<string, Record<string, unknown> | undefined>;
};

function findWallets(): StandardWallet[] {
  const found: StandardWallet[] = [];
  const register = (...wallets: StandardWallet[]) => {
    for (const wallet of wallets)
      if (!found.includes(wallet)) found.push(wallet);
    return () => {};
  };
  const onRegister = (event: Event) => {
    const callback = (
      event as CustomEvent<(api: { register: typeof register }) => void>
    ).detail;
    if (typeof callback === "function") callback({ register });
  };
  window.addEventListener("wallet-standard:register-wallet", onRegister);
  window.dispatchEvent(
    new CustomEvent("wallet-standard:app-ready", { detail: { register } }),
  );
  window.removeEventListener("wallet-standard:register-wallet", onRegister);
  return found.filter(
    (wallet) =>
      wallet.features["standard:connect"] &&
      wallet.features["solana:signMessage"] &&
      wallet.features["solana:signTransaction"],
  );
}

/** The wallet the trader picked last, so a reload doesn't ask again. */
const WALLET_KEY = "realized.wallet";

/** The wallet to use, or the names to choose from. */
function pickWallet(name?: string): StandardWallet | string[] {
  const wallets = findWallets();
  const wanted = name ?? localStorage.getItem(WALLET_KEY);
  const known = wallets.find((wallet) => wallet.name === wanted);
  if (known) return known;
  return wallets.length === 1 ? wallets[0] : wallets.map((w) => w.name);
}

async function standardSigner(wallet: StandardWallet): Promise<Signer> {
  type Call<I, O> = (input: I) => Promise<O>;
  const connect = wallet.features["standard:connect"]?.connect as Call<
    unknown,
    { accounts: readonly StandardAccount[] }
  >;
  const { accounts } = await connect({});
  const account = accounts[0] ?? wallet.accounts[0];
  if (!account) throw new Error("The wallet shared no account.");
  return {
    address: account.address,
    async signMessage(message) {
      const sign = wallet.features["solana:signMessage"]?.signMessage as Call<
        unknown,
        { signature: Uint8Array }[]
      >;
      const [signed] = await sign({ account, message });
      return signed.signature;
    },
    async signTransaction(transaction) {
      const sign = wallet.features["solana:signTransaction"]
        ?.signTransaction as Call<unknown, { signedTransaction: Uint8Array }[]>;
      const [signed] = await sign({
        account,
        transaction: fromBase64(transaction),
        chain: "solana:mainnet",
      });
      return toBase64(signed.signedTransaction);
    },
  };
}

/* ---------- the provider ---------- */

export function WalletProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [wallet, setWallet] = useState<string | null>(null);
  const [signer, setSigner] = useState<Signer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [choices, setChoices] = useState<string[] | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([
      api<AppConfig>("/api/config"),
      api<{ wallet: string | null }>("/api/auth/me"),
    ])
      .then(([loaded, me]) => {
        if (!live) return;
        setConfig(loaded);
        setWallet(me.wallet);
      })
      .catch((cause) => live && setError(messageOf(cause)))
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
  }, []);

  /** Null when the trader has to choose first. */
  const open = useCallback(
    async (name?: string): Promise<Signer | null> => {
      if (config?.fakes) return demoSigner();
      const picked = pickWallet(name);
      if (Array.isArray(picked)) {
        setChoices(picked);
        return null;
      }
      const opened = await standardSigner(picked);
      localStorage.setItem(WALLET_KEY, picked.name);
      return opened;
    },
    [config],
  );

  const connect = useCallback(
    async (name?: string) => {
      setBusy(true);
      setError(null);
      setChoices(null);
      try {
        const next = await open(name);
        if (!next) return;
        const { nonce, message } = await api<{
          nonce: string;
          message: string;
        }>("/api/auth/nonce", {
          wallet: next.address,
        });
        const signature = await next.signMessage(
          new TextEncoder().encode(message),
        );
        const session = await api<{ wallet: string }>("/api/auth/verify", {
          wallet: next.address,
          nonce,
          signature: base58Encode(signature),
        });
        setSigner(next);
        setWallet(session.wallet);
      } catch (cause) {
        setError(messageOf(cause));
      } finally {
        setBusy(false);
      }
    },
    [open],
  );

  const disconnect = useCallback(async () => {
    await api("/api/auth/signout", {}).catch(() => {});
    // Signing out is how a trader changes wallets.
    localStorage.removeItem(WALLET_KEY);
    setSigner(null);
    setWallet(null);
  }, []);

  const closeChoices = useCallback(() => setChoices(null), []);

  const signTransaction = useCallback(
    async (transaction: string) => {
      const current = signer ?? (await open());
      if (!current) {
        throw new Error(
          "The wallet you signed in with was not found in this browser. Nothing was signed.",
        );
      }
      if (wallet && current.address !== wallet) {
        throw new Error(
          "The wallet in this browser is not the one you signed in with. Connect again.",
        );
      }
      if (!signer) setSigner(current);
      return current.signTransaction(transaction);
    },
    [signer, open, wallet],
  );

  const state = useMemo(
    () => ({
      ready,
      config,
      wallet,
      busy,
      error,
      choices,
      connect,
      closeChoices,
      disconnect,
      signTransaction,
    }),
    [
      ready,
      config,
      wallet,
      busy,
      error,
      choices,
      connect,
      closeChoices,
      disconnect,
      signTransaction,
    ],
  );
  return <Context.Provider value={state}>{children}</Context.Provider>;
}
