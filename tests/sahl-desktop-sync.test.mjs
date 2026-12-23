import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_SAHL_WORKFLOWS,
  computeLinkedEchoWindow,
  normalizeReverseSyncTiming,
  mergeMissingDefaultWorkflows,
  resolveSahlSyncSettings,
  enqueueCancelToSahlDesktop,
  applySingleReverseEventToStore,
} from '../server/sahlDesktop.js';

function createMockSql(handler) {
  const calls = [];
  const sql = {
    calls,
    async query(text, params = []) {
      calls.push({ text: String(text), params });
      return handler(String(text), params, calls);
    },
  };
  return sql;
}

test('mergeMissingDefaultWorkflows appends new scenario workflows without overwriting edits', () => {
  const customSale = {
    id: 'sale_full_payment',
    name: 'مخصص للمتجر',
    steps: [{ id: 'custom-1', tool: 'open_tab', enabled: true, params: { tab: 'sale' } }],
  };
  const legacyOnly = [customSale];
  const merged = mergeMissingDefaultWorkflows(legacyOnly);

  assert.equal(merged.added, true);
  assert.equal(merged.workflows.length, DEFAULT_SAHL_WORKFLOWS.length);
  assert.equal(merged.workflows.find((w) => w.id === 'sale_full_payment')?.name, 'مخصص للمتجر');
  for (const id of ['cancel_sales_invoice', 'sales_return', 'purchase_invoice']) {
    assert.ok(merged.workflows.some((w) => w.id === id), `missing workflow ${id}`);
  }

  const resolved = resolveSahlSyncSettings({
    sahl_sync_settings: { workflows: legacyOnly, workflows_updated_at: '2026-01-01T00:00:00.000Z' },
  });
  assert.ok(resolved.workflows.some((w) => w.id === 'cancel_sales_invoice'));
  assert.notEqual(resolved.workflows_updated_at, '2026-01-01T00:00:00.000Z');
});

test('enqueueCancelToSahlDesktop skips unsynced pending/failed sales', async () => {
  const sql = createMockSql((text) => {
    if (text.includes('SELECT * FROM sahl_desktop_orders')) {
      return [{ id: 'sdo-1', order_id: 'ord-1', order_number: 'JOE-1', status: 'pending' }];
    }
    return [];
  });

  const res = await enqueueCancelToSahlDesktop(sql, { orderId: 'ord-1', orderNumber: 'JOE-1', reason: 'طلب العميل' });
  assert.equal(res.action, 'skipped_unsynced');
  assert.ok(sql.calls.some((c) => c.text.includes("SET status='skipped'")));
  assert.ok(!sql.calls.some((c) => c.text.includes('INSERT INTO sahl_desktop_orders')));
});

test('enqueueCancelToSahlDesktop queues cancel_sale for synced sale with targetSahlInvoice', async () => {
  const sql = createMockSql((text, params) => {
    if (text.includes('SELECT * FROM sahl_desktop_orders')) {
      return [{
        id: 'sdo-2',
        order_id: 'ord-2',
        order_number: 'JOE-2',
        status: 'synced',
        sahl_invoice_number: '42',
        customer_name: 'أحمد',
        customer_phone: '01000000000',
        customer_address: 'القاهرة',
        payment_method: 'paymob',
        total_amount: 500,
        paid_amount: 500,
        remaining_amount: 0,
        items_json: [{ productId: 'prod-1', barcode: 'BC-1', quantity: 2, unitPrice: 250 }],
      }];
    }
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      return [{ id: params[0], order_id: params[1], action_type: params[3] }];
    }
    return [];
  });

  const res = await enqueueCancelToSahlDesktop(sql, { orderId: 'ord-2', orderNumber: 'JOE-2', reason: 'إلغاء واتساب' });
  assert.equal(res.action, 'queued_cancel');
  assert.equal(res.targetSahlInvoice, '42');

  const ins = sql.calls.find((c) => c.text.includes('INSERT INTO sahl_desktop_orders'));
  assert.ok(ins);
  assert.equal(ins.params[3], 'cancel_sale');
  assert.equal(ins.params[4], '42');
});

test('applySingleReverseEventToStore defers stock overwrite when pending/claimed job references SKU', async () => {
  const eventRow = {
    event_id: 'rev-1',
    entity_type: 'item_stock',
    entity_key: 'BC-9',
    payload_json: { barcode: 'BC-9', code: 'C-9', stockQuantity: 7 },
  };

  const deferredSql = createMockSql((text) => {
    if (text.includes('FROM products')) {
      return [{ id: 'prod-9', stock_quantity: 6, price: 100, is_active: true }];
    }
    if (text.includes("WHERE status IN ('pending', 'claimed')")) {
      return [{ id: 'sdo-9', order_number: 'JOE-9', action_type: 'cancel_sale' }];
    }
    return [];
  });

  const dRes = await applySingleReverseEventToStore(deferredSql, eventRow, { safety_buffer: 0, hide_when_zero: true });
  assert.equal(dRes.applied, false);
  assert.equal(dRes.deferred, true);
  assert.ok(!deferredSql.calls.some((c) => c.text.includes('UPDATE products')));

  const appliedSql = createMockSql((text) => {
    if (text.includes('FROM products')) {
      return [{ id: 'prod-9', stock_quantity: 6, price: 100, is_active: true }];
    }
    if (text.includes("WHERE status IN ('pending', 'claimed')")) {
      return [];
    }
    return [];
  });

  const aRes = await applySingleReverseEventToStore(appliedSql, eventRow, { safety_buffer: 1, hide_when_zero: true });
  assert.equal(aRes.applied, true);
  const prodUpd = appliedSql.calls.find((c) => c.text.includes('UPDATE products'));
  assert.ok(prodUpd);
  assert.equal(prodUpd.params[0], 6); // 7 - safety_buffer(1)
  assert.equal(prodUpd.params[1], true);
});

test('normalizeReverseSyncTiming and resolveSahlSyncSettings enforce echo window >= max(1.5x, +60s) of interval', () => {
  assert.equal(computeLinkedEchoWindow(600), 900);
  assert.equal(computeLinkedEchoWindow(120), 180);
  assert.equal(computeLinkedEchoWindow(15), 75);

  const healed = normalizeReverseSyncTiming({ interval_seconds: 600, echo_window_seconds: 300 });
  assert.equal(healed.interval_seconds, 600);
  assert.equal(healed.echo_window_seconds, 900);

  const resolved = resolveSahlSyncSettings({
    sahl_sync_settings: { reverse_sync: { interval_seconds: 600, echo_window_seconds: 300 } },
  });
  assert.equal(resolved.reverse_sync.interval_seconds, 600);
  assert.equal(resolved.reverse_sync.echo_window_seconds, 900);

  const preservedLarger = normalizeReverseSyncTiming({ interval_seconds: 120, echo_window_seconds: 300 });
  assert.equal(preservedLarger.interval_seconds, 120);
  assert.equal(preservedLarger.echo_window_seconds, 300);
});
