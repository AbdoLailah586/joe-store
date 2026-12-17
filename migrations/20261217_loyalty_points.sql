-- Loyalty & Bonus Points System (Ledger with per-grant expiration & idempotent claims)
CREATE TABLE IF NOT EXISTS loyalty_points_ledger (
  id VARCHAR(120) PRIMARY KEY,
  user_id VARCHAR(120) NOT NULL,
  points INT NOT NULL,
  remaining_points INT NOT NULL DEFAULT 0,
  source VARCHAR(50) NOT NULL,
  reference_id VARCHAR(160),
  note TEXT,
  expires_at TIMESTAMPTZ,
  created_by VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_loyalty_user_created
  ON loyalty_points_ledger(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_loyalty_user_active
  ON loyalty_points_ledger(user_id, expires_at ASC)
  WHERE remaining_points > 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_loyalty_unique_claim
  ON loyalty_points_ledger(user_id, source, reference_id)
  WHERE reference_id IS NOT NULL;
