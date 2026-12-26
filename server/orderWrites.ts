import { formatDeliveryAddress, encodeDeliveryNotes } from '../src/utils/deliveryAddress.js';

let pendingCheckoutsReadyPromise: Promise<void> | null = null;

export async function ensurePendingCheckoutsTable(sql: any) {
  if (!sql || typeof sql.query !== 'function') return;
  if (!pendingCheckoutsReadyPromise) {
    pendingCheckoutsReadyPromise = (async () => {
      await sql.query(`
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
      `);
      await sql.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_pending_checkouts_idempotency
        ON pending_checkouts(idempotency_key)
        WHERE idempotency_key IS NOT NULL;
      `);
      await sql.query(`
        CREATE INDEX IF NOT EXISTS idx_pending_checkouts_number_upper
        ON pending_checkouts(upper(order_number));
      `);
    })().catch(err => {
      pendingCheckoutsReadyPromise = null;
      throw err;
    });
  }
  return pendingCheckoutsReadyPromise;
}

export async function saveOrder(sql: any, order: any) {
  const idempotencyKey = order.idempotency_key ? String(order.idempotency_key).slice(0, 160) : null;
  const discount = Number.isFinite(Number(order.discount)) ? Math.max(0, Number(order.discount)) : 0;
  const couponCode = order.coupon_code ? String(order.coupon_code).slice(0, 80) : null;
  const receiptUrl = order.payment_receipt_url ? String(order.payment_receipt_url) : null;
  const invoiceNumber = order.invoice_number ? String(order.invoice_number).slice(0, 80) : `INV-${order.order_number}`;

  const rows = await sql.query(
    `WITH payload AS (SELECT $1::jsonb AS o),
    request AS (SELECT i->'product'->>'id' AS id, SUM((i->>'quantity')::int) AS quantity,
      MIN((i->'product'->>'price')::numeric) AS quoted_price
      FROM payload, jsonb_array_elements(o->'items') i GROUP BY i->'product'->>'id'),
    locked AS (SELECT p.id,p.price,p.stock_quantity,p.is_active,r.quantity,r.quoted_price FROM products p JOIN request r ON r.id=p.id FOR UPDATE OF p),
    dup_check AS (
      SELECT id FROM orders WHERE ($4::text IS NOT NULL AND idempotency_key = $4) OR id = (SELECT o->>'id' FROM payload) LIMIT 1
    ),
    inserted AS (
      INSERT INTO orders (id,order_number,customer_id,customer_name,customer_phone,customer_email,governorate,address,notes,items,subtotal,shipping_fee,discount,coupon_code,payment_receipt_url,idempotency_key,invoice_number,total,payment_method,payment_status,status)
      SELECT o->>'id',o->>'order_number',o->>'customer_email',o->>'customer_name',o->>'customer_phone',o->>'customer_email',o->>'governorate',$2,$3,o->'items',
        (o->>'subtotal')::numeric,(o->>'shipping_fee')::numeric,$5,$6,$7,$4,$8,(o->>'total')::numeric,o->>'payment_method','unpaid','pending'
      FROM payload
      WHERE NOT EXISTS(SELECT 1 FROM dup_check)
        AND (SELECT COUNT(*) FROM locked)=(SELECT COUNT(*) FROM request)
        AND NOT EXISTS(SELECT 1 FROM locked WHERE is_active IS NOT TRUE OR price<=0 OR price<>quoted_price OR quantity<=0 OR stock_quantity<quantity)
      ON CONFLICT DO NOTHING RETURNING id
    ),
    adjusted AS (
      UPDATE products p SET stock_quantity=p.stock_quantity-r.quantity,updated_at=NOW() FROM request r
      WHERE p.id=r.id AND EXISTS(SELECT 1 FROM inserted) RETURNING p.id
    )
    SELECT id FROM inserted`,
    [
      JSON.stringify(order),
      formatDeliveryAddress(order),
      encodeDeliveryNotes(order),
      idempotencyKey,
      discount,
      couponCode,
      receiptUrl,
      invoiceNumber
    ]
  );
  const inserted = rows.length === 1;
  if (inserted && typeof order.cart_link_token === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(order.cart_link_token.trim())) {
    await sql.query(
      `UPDATE ai_agent_cart_links
       SET status = 'converted', converted_order_id = $2
       WHERE token = $1 AND status <> 'converted'`,
      [order.cart_link_token.trim(), String(order.id || order.order_number || '')]
    ).catch(() => {});
  }
  return inserted;
}

/**
 * Atomically inserts a confirmed paid/deposit_paid order and deducts inventory ONLY after
 * Paymob confirms payment. If inventory sold out while the customer was completing payment,
 * force-records the paid order with status='pending' and returns status='out_of_stock' so
 * the customer's payment is never lost and the admin receives a critical alert.
 */
export async function savePaidOrderFromCheckout(
  sql: any,
  order: any,
  paymentStatus: 'paid' | 'deposit_paid',
  gatewayTxnId: string
): Promise<{ status: 'inserted' | 'duplicate' | 'out_of_stock'; orderRow?: any }> {
  const idempotencyKey = order.idempotency_key ? String(order.idempotency_key).slice(0, 160) : null;
  const discount = Number.isFinite(Number(order.discount)) ? Math.max(0, Number(order.discount)) : 0;
  const couponCode = order.coupon_code ? String(order.coupon_code).slice(0, 80) : null;
  const receiptUrl = order.payment_receipt_url ? String(order.payment_receipt_url) : null;
  const invoiceNumber = order.invoice_number ? String(order.invoice_number).slice(0, 80) : `INV-${order.order_number}`;
  const txnRef = gatewayTxnId ? String(gatewayTxnId).slice(0, 120) : null;

  const rows = await sql.query(
    `WITH payload AS (SELECT $1::jsonb AS o),
    request AS (SELECT i->'product'->>'id' AS id, SUM((i->>'quantity')::int) AS quantity
      FROM payload, jsonb_array_elements(o->'items') i GROUP BY i->'product'->>'id'),
    locked AS (SELECT p.id,p.stock_quantity,p.is_active,r.quantity FROM products p JOIN request r ON r.id=p.id FOR UPDATE OF p),
    dup_check AS (
      SELECT id FROM orders
      WHERE ($4::text IS NOT NULL AND idempotency_key = $4)
         OR id = (SELECT o->>'id' FROM payload)
         OR upper(order_number) = upper((SELECT o->>'order_number' FROM payload))
      LIMIT 1
    ),
    inserted AS (
      INSERT INTO orders (id,order_number,customer_id,customer_name,customer_phone,customer_email,governorate,address,notes,items,subtotal,shipping_fee,discount,coupon_code,payment_receipt_url,idempotency_key,invoice_number,total,payment_method,payment_status,payment_reference,status)
      SELECT o->>'id',o->>'order_number',o->>'customer_email',o->>'customer_name',o->>'customer_phone',o->>'customer_email',o->>'governorate',$2,$3,o->'items',
        (o->>'subtotal')::numeric,(o->>'shipping_fee')::numeric,$5,$6,$7,$4,$8,(o->>'total')::numeric,o->>'payment_method',$9,$10,'confirmed'
      FROM payload
      WHERE NOT EXISTS(SELECT 1 FROM dup_check)
        AND (SELECT COUNT(*) FROM locked)=(SELECT COUNT(*) FROM request)
        AND NOT EXISTS(SELECT 1 FROM locked WHERE is_active IS NOT TRUE OR quantity<=0 OR stock_quantity<quantity)
      ON CONFLICT DO NOTHING RETURNING *
    ),
    adjusted AS (
      UPDATE products p SET stock_quantity=p.stock_quantity-r.quantity,updated_at=NOW() FROM request r
      WHERE p.id=r.id AND EXISTS(SELECT 1 FROM inserted) RETURNING p.id
    )
    SELECT * FROM inserted`,
    [
      JSON.stringify(order),
      formatDeliveryAddress(order),
      encodeDeliveryNotes(order),
      idempotencyKey,
      discount,
      couponCode,
      receiptUrl,
      invoiceNumber,
      paymentStatus,
      txnRef
    ]
  );

  if (Array.isArray(rows) && rows.length === 1) {
    if (typeof order.cart_link_token === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(order.cart_link_token.trim())) {
      await sql.query(
        `UPDATE ai_agent_cart_links
         SET status = 'converted', converted_order_id = $2
         WHERE token = $1 AND status <> 'converted'`,
        [order.cart_link_token.trim(), String(rows[0].id || order.id || order.order_number || '')]
      ).catch(() => {});
    }
    return { status: 'inserted', orderRow: rows[0] };
  }

  // Check if a concurrent webhook already inserted this order.
  const existing = await sql.query(
    `SELECT * FROM orders
     WHERE ($1::text IS NOT NULL AND idempotency_key = $1)
        OR id = $2
        OR upper(order_number) = upper($3)
     LIMIT 1`,
    [idempotencyKey, String(order.id || ''), String(order.order_number || '')]
  ).catch(() => []);
  if (Array.isArray(existing) && existing[0]) {
    return { status: 'duplicate', orderRow: existing[0] };
  }

  // Otherwise stock ran out or product was hidden while the customer was paying.
  // Force-record the paid order as 'pending' without dropping stock below 0 so payment is never lost.
  const fallbackRows = await sql.query(
    `INSERT INTO orders (id,order_number,customer_id,customer_name,customer_phone,customer_email,governorate,address,notes,items,subtotal,shipping_fee,discount,coupon_code,payment_receipt_url,idempotency_key,invoice_number,total,payment_method,payment_status,payment_reference,status)
     VALUES ($1,$2,$3,$4,$5,$3,$6,$7,$8,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'pending')
     ON CONFLICT DO NOTHING
     RETURNING *`,
    [
      String(order.id),
      String(order.order_number),
      order.customer_email || null,
      String(order.customer_name || ''),
      String(order.customer_phone || ''),
      String(order.governorate || ''),
      formatDeliveryAddress(order),
      encodeDeliveryNotes({
        ...order,
        customer_notes: [
          order.customer_notes,
          'تنبيه مخزون: تم تأكيد الدفع بعد نفاد/تغيير المخزون أثناء إتمام الدفع — يرجى المراجعة.'
        ].filter(Boolean).join(' | ')
      }),
      JSON.stringify(order.items || []),
      Number(order.subtotal || 0),
      Number(order.shipping_fee || 0),
      discount,
      couponCode,
      receiptUrl,
      idempotencyKey,
      invoiceNumber,
      Number(order.total || 0),
      String(order.payment_method || 'credit_card'),
      paymentStatus,
      txnRef
    ]
  ).catch(() => []);

  if (Array.isArray(fallbackRows) && fallbackRows[0]) {
    return { status: 'out_of_stock', orderRow: fallbackRows[0] };
  }

  const retryExisting = await sql.query(
    `SELECT * FROM orders WHERE upper(order_number) = upper($1) LIMIT 1`,
    [String(order.order_number || '')]
  ).catch(() => []);
  return { status: 'duplicate', orderRow: retryExisting?.[0] };
}

export async function cancelOrder(sql: any, id: string, reason: string, by: string) {
  const rows = await sql.query(
    `WITH cancelled AS (UPDATE orders SET status='cancelled',cancellation_reason=$2,cancelled_by=$3,cancelled_at=NOW(),updated_at=NOW()
      WHERE (id=$1 OR order_number=$1) AND status<>'cancelled' RETURNING id,items),
      quantities AS (SELECT COALESCE(i->'product'->>'id',i->>'product_id') AS id,SUM((i->>'quantity')::int) AS quantity FROM cancelled,jsonb_array_elements(items) i GROUP BY 1),
      adjusted AS (UPDATE products p SET stock_quantity=p.stock_quantity+q.quantity,updated_at=NOW() FROM quantities q WHERE p.id=q.id RETURNING p.id)
      SELECT id FROM cancelled`,
    [id, reason, by]
  );
  if (rows.length) return true;
  const current = await sql`SELECT status FROM orders WHERE id=${id} OR order_number=${id} LIMIT 1`;
  return current[0]?.status === 'cancelled';
}
