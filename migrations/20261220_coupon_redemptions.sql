-- Atomic coupon redemption ledger to eliminate concurrent double-redemption (TOCTOU) race conditions.
CREATE TABLE IF NOT EXISTS coupon_redemptions (
  coupon_code TEXT NOT NULL,
  redeemer_key TEXT NOT NULL,
  order_id TEXT,
  order_number TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (coupon_code, redeemer_key)
);

CREATE INDEX IF NOT EXISTS idx_coupon_redemptions_order
  ON coupon_redemptions(order_id);
