CREATE TABLE trades (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  wallet TEXT NOT NULL,
  mint TEXT NOT NULL,
  symbol TEXT NOT NULL,
  decimals INTEGER NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  token_amount NUMERIC(40, 0) NOT NULL CHECK (token_amount > 0),
  usdc_amount BIGINT NOT NULL CHECK (usdc_amount >= 0),
  fee_usdc BIGINT NOT NULL DEFAULT 0,
  signature TEXT NOT NULL UNIQUE,
  -- Sells only: the part of the sale that had a known cost, and what it earned.
  known_qty NUMERIC(40, 0) NOT NULL DEFAULT 0,
  known_cost BIGINT NOT NULL DEFAULT 0,
  realized_profit BIGINT NOT NULL DEFAULT 0 CHECK (realized_profit >= 0),
  liquidity_usd BIGINT,
  eligible BOOLEAN NOT NULL DEFAULT FALSE,
  created_at BIGINT NOT NULL
);

CREATE INDEX trades_wallet_mint ON trades (wallet, mint, created_at);

CREATE TABLE positions (
  wallet TEXT NOT NULL,
  mint TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users (id),
  symbol TEXT NOT NULL,
  decimals INTEGER NOT NULL,
  known_qty NUMERIC(40, 0) NOT NULL CHECK (known_qty >= 0),
  known_cost BIGINT NOT NULL CHECK (known_cost >= 0),
  updated_at BIGINT NOT NULL,
  PRIMARY KEY (wallet, mint)
);
