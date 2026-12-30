-- When the minute check last read this virtual card's transactions at Vibed.
-- 0 is never, so it comes first.
ALTER TABLE cards ADD COLUMN history_checked_at BIGINT NOT NULL DEFAULT 0;

-- 'inferred' is a refund matched by merchant, amount and credit. Older rows may
-- still say 'newest_purchase' until their virtual card's next event.
ALTER TABLE card_transactions DROP CONSTRAINT card_transactions_refund_match_check;
ALTER TABLE card_transactions ADD CONSTRAINT card_transactions_refund_match_check CHECK (
  refund_match IN ('reference', 'newest_purchase', 'inferred')
);
