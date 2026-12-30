-- Runs of /try on Vibed's sandbox. No row here belongs to a user, and nothing
-- else reads these tables: no score, receipt, usage report or tick.
CREATE TABLE sandbox_runs (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL CHECK (
    state IN ('ordering', 'ordered', 'paying', 'loaded', 'buying', 'bought', 'failed')
  ),
  payment_id TEXT UNIQUE,
  vibed_card_id TEXT UNIQUE,
  price BIGINT,
  loaded_amount BIGINT,
  spent_amount BIGINT,
  -- When each button was pressed and how long Vibed took to answer the call.
  ordered_at BIGINT NOT NULL,
  order_ms BIGINT,
  paid_at BIGINT,
  pay_ms BIGINT,
  bought_at BIGINT,
  buy_ms BIGINT,
  updated_at BIGINT NOT NULL
);

CREATE INDEX sandbox_runs_state ON sandbox_runs (state);

-- Signed events that arrived for a run. The Vibed event id is the key, so each
-- is stored once. No payload is kept: no code, card number or link.
CREATE TABLE sandbox_events (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL REFERENCES sandbox_runs (id),
  type TEXT NOT NULL,
  amount BIGINT,
  received_at BIGINT NOT NULL
);

CREATE INDEX sandbox_events_run ON sandbox_events (run_id, received_at);
