-- Deferred Paymob Checkout Table:
-- Orders are NOT inserted and stock is NOT deducted until Paymob confirms payment (deposit or full).
-- Safe and idempotent.

CREATE TABLE IF NOT EXISTS pending_checkouts (
  id VARCHAR(120) PRIMARY KEY,
  order_id VARCHAR(120) NOT NULL UNIQUE,
  order_number VARCHAR(120) NOT NULL UNIQUE,
  idempotency_key VARCHAR(160),
  customer_id VARCHAR(120),
  customer_phone VARCHAR(40) NOT NULL,
  customer_email VARCHAR(255),
  payment_method VARCHAR(40) NOT NULL,
  payment_scope VARCHAR(20) NOT NULL DEFAULT 'full',
  deposit_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  total NUMERIC(12,2) NOT NULL DEFAULT 0,
  order_payload JSONB NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  gateway_txn_id VARCHAR(120),
  notifications_sent BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '2 hours')
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_checkouts_idempotency
  ON pending_checkouts(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pending_checkouts_number_upper
  ON pending_checkouts(upper(order_number));

CREATE INDEX IF NOT EXISTS idx_pending_checkouts_status
  ON pending_checkouts(status, created_at DESC);
