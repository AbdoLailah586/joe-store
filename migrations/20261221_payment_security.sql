-- Payment Gateway Security Hardening: Intention Order Binding & Paid Transaction Uniqueness
-- Safe and idempotent (applied to Neon production on 2026-12-21)

ALTER TABLE IF EXISTS payment_transactions
  ADD COLUMN IF NOT EXISTS intention_order_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS gateway_txn_id VARCHAR(120);

CREATE INDEX IF NOT EXISTS idx_payment_txn_intention_order
  ON payment_transactions(provider, intention_order_id)
  WHERE intention_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_txn_paid_gateway_txn
  ON payment_transactions(provider, gateway_txn_id)
  WHERE status = 'paid' AND gateway_txn_id IS NOT NULL;
