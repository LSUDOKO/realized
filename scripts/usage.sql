-- Operator-only, lifetime snapshot. Run with a read-only role on a live-only
-- database. There is no per-row flag for simulations, sandbox activity or staff.
-- Before publishing, supply a reviewed JSON array of internal user IDs through
-- the session setting realized.excluded_user_ids (use [] if none). Never commit
-- the list. An unset setting includes all accounts and marks the report unfiltered.
-- Wallets are not unique people. Suppress small-group figures if they could
-- expose an individual's financial activity. Do not publish raw query logs.
WITH settings AS (
  SELECT NULLIF(current_setting('realized.excluded_user_ids', true), '')::jsonb AS excluded
), accounts AS (
  SELECT u.id FROM users u CROSS JOIN settings
  WHERE NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements_text(settings.excluded) AS x(id)
    WHERE x.id = u.id
  )
), purchases AS (
  -- Refunds update the original purchase's spent_profit in the ledger.
  -- Exclude fully refunded purchases from activity and repeat-use counts.
  SELECT c.user_id, t.spent_profit, t.occurred_at / 86400000 AS utc_day
  FROM card_transactions t
  JOIN cards c ON c.id = t.card_id
  JOIN accounts a ON a.id = c.user_id
  WHERE t.kind = 'purchase' AND t.amount > t.refunded
), buyers AS (
  SELECT user_id, COUNT(DISTINCT utc_day) AS days_active
  FROM purchases GROUP BY user_id
)
SELECT
  CURRENT_TIMESTAMP AT TIME ZONE 'UTC' AS as_of_utc,
  CASE WHEN excluded IS NULL THEN 'unfiltered' ELSE 'exclusion list supplied' END AS scope,
  (SELECT COUNT(*) FROM accounts) AS signed_in_wallets,
  (SELECT COUNT(*) FROM trades t JOIN accounts a ON a.id = t.user_id) AS settled_trades,
  (SELECT COUNT(*) FROM sweeps s JOIN accounts a ON a.id = s.user_id
   WHERE s.state = 'loaded') AS completed_cash_outs,
  (SELECT COUNT(*) FROM purchases) AS purchases_after_refunds,
  (SELECT COUNT(*) FROM buyers) AS purchasing_wallets,
  (SELECT COUNT(*) FROM buyers WHERE days_active >= 2) AS wallets_purchasing_on_multiple_utc_days,
  (SELECT COUNT(*) FROM purchases WHERE spent_profit > 0) AS profit_funded_purchases,
  (SELECT ROUND(COALESCE(SUM(spent_profit), 0) / 1000000, 6) FROM purchases) AS spent_profit_usd,
  -- Visibility is current, independent of later refunds.
  (SELECT COUNT(*) FROM receipts r JOIN accounts a ON a.id = r.user_id
   WHERE r.shared) AS public_receipts
FROM settings;
