-- A signed trade Vibed accepted. It stays 'pending' until the chain confirms
-- it, so the tick can settle a trade whose browser tab was closed.
CREATE TABLE submissions (
  signature TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  wallet TEXT NOT NULL,
  mint TEXT NOT NULL,
  symbol TEXT NOT NULL,
  decimals INTEGER NOT NULL,
  -- The sweep this sell belongs to, if it is a cash-out.
  sweep_id TEXT REFERENCES sweeps (id),
  state TEXT NOT NULL CHECK (state IN ('pending', 'settled', 'failed')),
  error TEXT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE INDEX submissions_state ON submissions (state, created_at);
