-- Branch Auto-Print Queue & Print Status Tracking Migration
-- Idempotent: marks pre-existing historical orders as 'skipped' so activating
-- the branch printer only prints new incoming orders.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables WHERE table_name = 'orders'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'orders' AND column_name = 'print_status'
  ) THEN
    ALTER TABLE orders ADD COLUMN print_status VARCHAR(24);
    UPDATE orders SET print_status = 'skipped' WHERE print_status IS NULL;
    ALTER TABLE orders ALTER COLUMN print_status SET DEFAULT 'pending';
    ALTER TABLE orders ALTER COLUMN print_status SET NOT NULL;
  END IF;
END $$;

ALTER TABLE IF EXISTS orders
  ADD COLUMN IF NOT EXISTS printed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_orders_print_pending
  ON orders(created_at ASC)
  WHERE print_status = 'pending' AND status <> 'cancelled';
