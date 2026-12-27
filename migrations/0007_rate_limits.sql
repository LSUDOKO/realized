-- One row per client and kind of request, counting the current window.
-- The key is a keyed hash or a user id, never an address.
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  window_start BIGINT NOT NULL,
  count INTEGER NOT NULL
);

CREATE INDEX rate_limits_window ON rate_limits (window_start);
