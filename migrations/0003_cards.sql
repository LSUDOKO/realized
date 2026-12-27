-- No card number, CVV, expiry, details_url, wallet_link or code is ever stored.

CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  vibed_card_id TEXT UNIQUE,
  type TEXT NOT NULL CHECK (type IN ('standard', 'online')),
  state TEXT NOT NULL CHECK (
    state IN ('ordering', 'activating', 'active', 'frozen', 'failed')
  ),
  last4 TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX cards_user ON cards (user_id, created_at);

CREATE TABLE rules (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  wallet TEXT NOT NULL,
  mint TEXT NOT NULL,
  -- 'multiple': trigger_value is basis points of average cost (20000 = 2x).
  -- 'price': trigger_value is pico-dollars per whole token.
  trigger_kind TEXT NOT NULL CHECK (trigger_kind IN ('multiple', 'price')),
  trigger_value NUMERIC(40, 0) NOT NULL CHECK (trigger_value > 0),
  share_bps INTEGER NOT NULL CHECK (share_bps BETWEEN 1 AND 10000),
  state TEXT NOT NULL CHECK (state IN ('active', 'fired', 'done', 'cancelled')),
  fired_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX rules_state ON rules (state);
CREATE INDEX rules_wallet_mint ON rules (wallet, mint);

CREATE TABLE sweeps (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  wallet TEXT NOT NULL,
  mint TEXT NOT NULL,
  symbol TEXT NOT NULL,
  decimals INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (
    state IN (
      'quoted', 'sold', 'paying', 'loading', 'loaded',
      'abandoned', 'kept', 'expired', 'underpaid', 'failed'
    )
  ),
  sell_amount NUMERIC(40, 0) NOT NULL CHECK (sell_amount > 0),
  rule_id TEXT REFERENCES rules (id),
  sell_trade_id TEXT REFERENCES trades (id),
  sold_proceeds BIGINT,
  realized_profit BIGINT,
  payment_id TEXT UNIQUE,
  payment_purpose TEXT CHECK (payment_purpose IN ('card', 'topup')),
  load_amount BIGINT,
  pay_amount BIGINT,
  pay_address TEXT,
  payment_expires_at BIGINT,
  pay_signature TEXT,
  card_id TEXT REFERENCES cards (id),
  loaded_amount BIGINT,
  failure TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX sweeps_user ON sweeps (user_id, created_at);
CREATE INDEX sweeps_state ON sweeps (state);
