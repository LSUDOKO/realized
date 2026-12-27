CREATE TABLE loads (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards (id),
  -- NULL for money that reached the card some other way. Its profit is 0.
  sweep_id TEXT UNIQUE REFERENCES sweeps (id),
  amount BIGINT NOT NULL CHECK (amount > 0),
  -- amount x profit_share, so profit_share = profit / amount.
  profit BIGINT NOT NULL CHECK (profit >= 0 AND profit <= amount),
  remaining BIGINT NOT NULL CHECK (remaining >= 0 AND remaining <= amount),
  created_at BIGINT NOT NULL
);

CREATE INDEX loads_card ON loads (card_id, created_at);

CREATE TABLE card_transactions (
  -- The Vibed transaction id, so each one is stored once.
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards (id),
  kind TEXT NOT NULL CHECK (kind IN ('purchase', 'decline', 'refund', 'topup')),
  amount BIGINT NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL,
  merchant TEXT,
  decline_reason TEXT,
  refunded BIGINT NOT NULL DEFAULT 0 CHECK (refunded >= 0),
  spent_profit BIGINT NOT NULL DEFAULT 0 CHECK (spent_profit >= 0),
  occurred_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL
);

CREATE INDEX card_transactions_card ON card_transactions (card_id, occurred_at);

CREATE TABLE attributions (
  transaction_id TEXT NOT NULL REFERENCES card_transactions (id),
  load_id TEXT NOT NULL REFERENCES loads (id),
  seq INTEGER NOT NULL,
  drawn BIGINT NOT NULL CHECK (drawn >= 0),
  profit BIGINT NOT NULL CHECK (profit >= 0 AND profit <= drawn),
  PRIMARY KEY (transaction_id, load_id)
);

CREATE TABLE receipts (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  transaction_id TEXT NOT NULL UNIQUE REFERENCES card_transactions (id),
  user_id TEXT NOT NULL REFERENCES users (id),
  category TEXT NOT NULL,
  show_merchant BOOLEAN NOT NULL DEFAULT FALSE,
  shared BOOLEAN NOT NULL DEFAULT FALSE,
  shared_at BIGINT,
  created_at BIGINT NOT NULL
);

CREATE INDEX receipts_user ON receipts (user_id, created_at);

CREATE TABLE webhook_events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  received_at BIGINT NOT NULL
);
