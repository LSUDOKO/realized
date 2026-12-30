-- One sale funds at most one cash-out. It is free again after 'kept', and after
-- 'expired' unless a top-up reached the card in the meantime. Nothing leaves
-- those states, so a row never comes back into this index.
CREATE UNIQUE INDEX sweeps_one_per_sale ON sweeps (sell_trade_id)
WHERE state NOT IN ('kept', 'expired') OR topup_event_id IS NOT NULL;
