-- The last good token list. For display only: never read for a quote, an exit
-- rule, liquidity eligibility or a settlement.
CREATE TABLE market_snapshots (
  name TEXT PRIMARY KEY,
  body TEXT NOT NULL,
  taken_at BIGINT NOT NULL
);

-- Whether the trader's own wallet paid for the load. NULL on cash-outs that
-- were loaded before this check existed.
ALTER TABLE sweeps ADD COLUMN payer TEXT CHECK (payer IN ('verified', 'unverified'));
-- The confirmed transfer that paid. One transfer pays for one cash-out.
ALTER TABLE sweeps ADD COLUMN payer_signature TEXT UNIQUE;
-- When Vibed first reported the payment complete while the payer was unknown.
ALTER TABLE sweeps ADD COLUMN completion_seen_at BIGINT;
-- The topup.completed event taken as this cash-out's own notice.
ALTER TABLE sweeps ADD COLUMN topup_event_id TEXT;

-- What an outside load came from, so each is recorded once.
ALTER TABLE loads ADD COLUMN outside_ref TEXT UNIQUE;

-- The purchase a refund named, and how the refund was matched.
ALTER TABLE card_transactions ADD COLUMN refund_of TEXT;
ALTER TABLE card_transactions ADD COLUMN refund_match TEXT CHECK (
  refund_match IN ('reference', 'newest_purchase')
);
