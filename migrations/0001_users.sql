-- Times are BIGINT milliseconds since the Unix epoch, set from the Clock port.
-- Dollar amounts are BIGINT micro-dollars. Token amounts are NUMERIC base units.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  wallet TEXT NOT NULL UNIQUE,
  handle TEXT UNIQUE,
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  telegram_chat_id TEXT,
  created_at BIGINT NOT NULL
);
