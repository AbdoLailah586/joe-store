import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
import {
  DEFAULT_SAHL_WORKFLOWS,
  DEFAULT_SAHL_BRANCHES,
  computeLinkedEchoWindow,
  normalizeReverseSyncTiming,
  normalizeEgyptianPhone,
  normalizeArabicName,
  isRealManufacturerBarcode,
  isInternalTransferAccount,
  resolveBranchForAgent,
  matchCustomerIdentity,
  recomputeProductStockFromBranches,
  ingestSahlDesktopEvents,
  mergeMissingDefaultWorkflows,
  resolveSahlSyncSettings,
  enqueueOrderToSahlDesktop,
  enqueueCancelToSahlDesktop,
  applySingleReverseEventToStore,
} from '../server/sahlDesktop.js';

const require = createRequire(import.meta.url);
function loadTs(relPath) {
  const src = fs.readFileSync(new URL('../' + relPath, import.meta.url), 'utf8');
  const out = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', out)((id) => {
    if (id === './storeExpansion') return { escapeHtml: (v) => String(v ?? '') };
    return require(id);
  }, mod, mod.exports);
  return mod.exports;
}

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

test('multi-branch helpers normalize Arabic names, Egyptian phones, real box barcodes, and internal accounts', () => {
  assert.equal(normalizeEgyptianPhone('+20 100-300-3711'), '01003003711');
  assert.equal(normalizeEgyptianPhone('00201554826209'), '01554826209');
  assert.equal(normalizeEgyptianPhone('1099930530'), '01099930530');

  assert.equal(normalizeArabicName('أحمد مصطفى'), normalizeArabicName('احمد مصطفي'));
  assert.equal(normalizeArabicName('مؤسسة المدينة'), normalizeArabicName('موسسه المدينه'));

  assert.equal(isRealManufacturerBarcode('6941812701234'), true);
  assert.equal(isRealManufacturerBarcode('prod-hunter-pd-25w'), false);
  assert.equal(isRealManufacturerBarcode('sku-998877'), false);

  assert.equal(isInternalTransferAccount('حساب الشيخ', DEFAULT_SAHL_BRANCHES[1]), true);
  assert.equal(isInternalTransferAccount('صاحب المحل - الجملة', DEFAULT_SAHL_BRANCHES[0]), true);
  assert.equal(isInternalTransferAccount('عميل أونلاين Joe Store', DEFAULT_SAHL_BRANCHES[0]), false);

  const cfg = resolveSahlSyncSettings({});
  assert.equal(resolveBranchForAgent(cfg, { agent_id: 'Abdo_lap_1' }), 'retail_main');
  assert.equal(resolveBranchForAgent(cfg, { agent_id: 'wholesale_pc', branch_id: 'wholesale' }), 'wholesale');
});

test('matchCustomerIdentity flags fuzzy Arabic name typos and phone mismatches without unsafe auto-merge', () => {
  const existing = [{
    canonical_customer_id: 'cust-1',
    branch_id: 'retail_main',
    sahl_account_key: '10',
    sahl_account_name: 'أحمد محمود علي',
    normalized_name: normalizeArabicName('أحمد محمود علي'),
    normalized_phone: '01001112222',
    match_status: 'auto_matched',
  }];

  const exact = matchCustomerIdentity({ branch_id: 'wholesale', account_key: '77', name: 'احمد محمود علي', phone: '+201001112222' }, existing);
  assert.equal(exact.canonical_customer_id, 'cust-1');
  assert.equal(exact.match_status, 'auto_matched');

  const diffNameSamePhone = matchCustomerIdentity({ branch_id: 'wholesale', account_key: '78', name: 'محمد حسن', phone: '01001112222' }, existing);
  assert.equal(diffNameSamePhone.match_status, 'review_needed');

  const typoDiffPhone = matchCustomerIdentity({ branch_id: 'wholesale', account_key: '79', name: 'احمد محممود علي', phone: '01223334444' }, existing);
  assert.equal(typoDiffPhone.match_status, 'review_needed');
});

test('recomputeProductStockFromBranches includes in-transit stock in sum_enabled mode and isolates wholesale prices', async () => {
  const cfgSum = resolveSahlSyncSettings({
    sahl_sync_settings: {
      stock_merge_mode: 'sum_enabled',
      branches: [
        { ...DEFAULT_SAHL_BRANCHES[0], merge_stock_to_store: true },
        { ...DEFAULT_SAHL_BRANCHES[1], merge_stock_to_store: true, merge_price_to_store: false },
      ],
      reverse_sync: { auto_apply_stock_to_store: true, auto_apply_price_to_store: true, safety_buffer: 0, hide_when_zero: true },
    },
  });

  const sql = createMockSql((text) => {
    if (text.includes('FROM sahl_branch_items')) {
      return [
        { branch_id: 'retail_main', stock_qty: 5 },
        { branch_id: 'wholesale', stock_qty: 10 },
      ];
    }
    if (text.includes('FROM sahl_branch_transfers')) {
      return [{ q: 10 }]; // sold by wholesale to حساب الشيخ, not booked in retail yet
    }
    return [];
  });

  const out = await recomputeProductStockFromBranches(sql, 'prod-x', cfgSum);
  assert.equal(out.applied, true);
  assert.equal(out.nextQty, 25); // 5 + 10 + 10 in-transit!

  // Test ingest tags حساب الشيخ invoice as internal_transfer and blocks wholesale price overwrite
  const evSql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_events')) {
      return [{ event_id: params[0], branch_id: params[1], entity_type: params[2], entity_key: params[3], event_kind: params[4], origin: params[5], payload_json: JSON.parse(params[6]) }];
    }
    return [];
  });
  const ing = await ingestSahlDesktopEvents(evSql, [
    { eventId: 'ev-trf', entityType: 'sales_invoice', entityKey: '99', eventKind: 'created', payload: { invoiceNumber: '99', accountName: 'حساب الشيخ', qty: 10, total: 1000 } },
    { eventId: 'ev-wp', entityType: 'item_price', entityKey: '6941812701234', eventKind: 'updated', payload: { barcode: '6941812701234', price: 99 } },
  ], cfgSum, 'wholesale');

  assert.equal(ing.transfersDetected, 1);
  assert.equal(ing.applied, 0);
  const trfInsert = evSql.calls.find((c) => c.text.includes('INSERT INTO sahl_branch_transfers'));
  assert.ok(trfInsert);
  assert.ok(!evSql.calls.some((c) => c.text.includes('UPDATE products')));
});

test('out_of_stock_mode whatsapp_inquiry keeps is_active=true at stock 0 and stores wholesale costs privately in sahl_branch_items', async () => {
  const cfg = resolveSahlSyncSettings({
    sahl_sync_settings: {
      stock_merge_mode: 'sum_enabled',
      branches: [
        { ...DEFAULT_SAHL_BRANCHES[0], merge_stock_to_store: true },
        { ...DEFAULT_SAHL_BRANCHES[1], merge_stock_to_store: true, merge_price_to_store: false },
      ],
      reverse_sync: { out_of_stock_mode: 'whatsapp_inquiry', hide_when_zero: true, watch_items_cost: true, safety_buffer: 0 },
    },
  });

  const sql = createMockSql((text) => {
    if (text.includes('FROM sahl_branch_items')) return [{ branch_id: 'retail_main', stock_qty: 0 }];
    if (text.includes('FROM sahl_branch_transfers')) return [{ q: 0 }];
    return [];
  });
  const res = await recomputeProductStockFromBranches(sql, 'prod-zero', cfg);
  assert.equal(res.nextQty, 0);
  const prodUpd = sql.calls.find((c) => c.text.includes('UPDATE products'));
  assert.ok(prodUpd);
  assert.equal(prodUpd.params[0], 0);
  assert.equal(prodUpd.params[1], true); // stays visible for WhatsApp inquiry!

  const evSql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_events')) {
      return [{ event_id: params[0], branch_id: params[1], entity_type: params[2], entity_key: params[3], event_kind: params[4], origin: params[5], payload_json: JSON.parse(params[6]) }];
    }
    return [];
  });
  await ingestSahlDesktopEvents(evSql, [{
    eventId: 'ev-cost-1',
    entityType: 'item_stock',
    entityKey: '6941812701234',
    eventKind: 'updated',
    payload: { barcode: '6941812701234', name: 'شاحن', stockQuantity: 3, avgCost: 110, lastPurchaseCost: 105 },
  }], cfg, 'wholesale');

  const branchUpsert = evSql.calls.find((c) => c.text.includes('INSERT INTO sahl_branch_items'));
  assert.ok(branchUpsert);
  assert.equal(branchUpsert.params[8], 110); // avg_cost stored privately
  assert.equal(branchUpsert.params[9], 105); // last_purchase_cost stored privately
  assert.ok(!evSql.calls.some((c) => c.text.includes('UPDATE products')));
});

test('barcodeGenerator creates valid GS1 prefix-20 EAN-13 codes, 95-bit patterns, and SVGs', () => {
  const bc = loadTs('src/utils/barcodeGenerator.ts');
  const code = bc.generateInternalEan13('prod-hunter-pd-25w');
  assert.match(code, /^20\d{11}$/);
  assert.equal(bc.isValidEan13(code), true);
  assert.equal(bc.isValidEan13(code.slice(0, 12) + ((Number(code[12]) + 1) % 10)), false);
  assert.equal(bc.encodeEan13Bits(code).length, 95);
  const svg = bc.renderEan13Svg(code);
  assert.ok(svg.includes('<svg') && svg.includes(code));
  assert.equal(isRealManufacturerBarcode(code), true);
});

test('enqueueOrderToSahlDesktop preserves exact quantity=0 for stocktake jobs and merges new workflows', async () => {
  assert.ok(DEFAULT_SAHL_WORKFLOWS.some((w) => w.id === 'stocktake_count'));
  assert.ok(DEFAULT_SAHL_WORKFLOWS.some((w) => w.id === 'create_sahl_item'));

  const sql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });
  const res = await enqueueOrderToSahlDesktop(sql, {
    orderId: 'STK-ZERO-1',
    orderNumber: 'STK-1',
    actionType: 'stocktake',
    branchId: 'retail_main',
    items: [{ barcode: '2012345678903', productId: 'prod-zero', name: 'صنف مصفّر', quantity: 0, unitPrice: 100 }],
  });
  assert.equal(res.queued, true);
  const ins = sql.calls.find((c) => c.text.includes('INSERT INTO sahl_desktop_orders'));
  const savedItems = JSON.parse(ins.params[14]);
  assert.equal(savedItems[0].quantity, 0);
});
