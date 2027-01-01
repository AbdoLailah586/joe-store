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
  resolveCatalogTargetBranchIds,
  syncReverseWorkflowStepFlags,
  matchCustomerIdentity,
  recomputeProductStockFromBranches,
  autoSettleInTransitTransfers,
  syncOrderActionToBranchStockAndReplay,
  createSahlBranchTransfer,
  saveSahlItemAlias,
  isPooledBranchItem,
  ingestSahlDesktopEvents,
  mergeMissingDefaultWorkflows,
  resolveSahlSyncSettings,
  enqueueOrderToSahlDesktop,
  enqueueNewProductsToSahlDesktop,
  enqueueProductUpdatesToSahlDesktop,
  enqueueBarcodeUpdateToSahlDesktop,
  enqueueProductDeleteToSahlDesktop,
  splitOrderItemsAcrossBranches,
  enqueueSplitOrderToSahlDesktop,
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

test('default multi-branch config sums retail + wholesale stocks while isolating wholesale prices', () => {
  const cfg = resolveSahlSyncSettings({});
  assert.equal(cfg.stock_merge_mode, 'sum_enabled');
  const retail = cfg.branches.find((b) => b.id === 'retail_main');
  const wholesale = cfg.branches.find((b) => b.id === 'wholesale');
  assert.equal(retail?.merge_stock_to_store, true);
  assert.equal(wholesale?.merge_stock_to_store, true);
  assert.equal(wholesale?.merge_price_to_store, false);
  assert.equal(wholesale?.allow_online_orders, false);
  for (const wfId of ['purchase_return', 'stock_adjust', 'transfer_out_wholesale', 'transfer_in_retail']) {
    assert.ok(DEFAULT_SAHL_WORKFLOWS.some((w) => w.id === wfId), `missing workflow ${wfId}`);
  }
});

test('wholesale purchase updates branch stock and sums with retail; manual transfer auto-settles without double counting', async () => {
  const cfg = resolveSahlSyncSettings({
    sahl_sync_settings: {
      stock_merge_mode: 'sum_enabled',
      reverse_sync: { auto_apply_stock_to_store: true, auto_apply_price_to_store: false, safety_buffer: 0, hide_when_zero: true },
    },
  });

  // Scenario 1: Wholesale purchase invoice raises wholesale 2 -> 12 while retail stays 2 => master becomes 14
  const state = {
    branchItems: {
      'retail_main:6941812701234': { branch_id: 'retail_main', item_key: '6941812701234', product_id: 'prod-x', stock_qty: 2 },
      'wholesale:6941812701234': { branch_id: 'wholesale', item_key: '6941812701234', product_id: 'prod-x', stock_qty: 2 },
    },
    transfers: [],
    productStock: 4,
  };
  const sql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_events')) {
      return [{ event_id: params[0], branch_id: params[1], entity_type: params[2], entity_key: params[3], event_kind: params[4], origin: params[5], payload_json: JSON.parse(params[6]) }];
    }
    if (text.includes('SELECT product_id, manufacturer_barcode FROM sahl_item_aliases')) return [];
    if (text.includes('FROM products')) return [{ id: 'prod-x', stock_quantity: state.productStock, price: 100, is_active: true }];
    if (text.includes('SELECT stock_qty FROM sahl_branch_items WHERE branch_id = $1 AND item_key = $2')) {
      const r = state.branchItems[`${params[0]}:${params[1]}`];
      return r ? [{ stock_qty: r.stock_qty }] : [];
    }
    if (text.includes('INSERT INTO sahl_branch_items')) {
      state.branchItems[`${params[0]}:${params[1]}`] = { branch_id: params[0], item_key: params[1], product_id: params[5], stock_qty: params[6] };
      return [];
    }
    if (text.includes("FROM sahl_branch_transfers") && text.includes('COALESCE(SUM(qty)')) {
      const q = state.transfers.filter((t) => t.status === 'in_transit' && t.product_id === params[0]).reduce((s, t) => s + t.qty, 0);
      return [{ q }];
    }
    if (text.includes("SELECT id, qty, note FROM sahl_branch_transfers")) {
      return state.transfers.filter((t) => t.status === 'in_transit' && t.to_branch_id === params[0] && t.product_id === params[1]);
    }
    if (text.includes('UPDATE sahl_branch_transfers') && text.includes("SET status = 'received'")) {
      const tr = state.transfers.find((t) => t.id === params[0] && t.status === 'in_transit');
      if (tr) { tr.status = 'received'; tr.note = params[1]; }
      return tr ? [tr] : [];
    }
    if (text.includes("WHERE status IN ('pending', 'claimed')")) return [];
    if (text.includes('SELECT branch_id, stock_qty FROM sahl_branch_items')) {
      return Object.values(state.branchItems).filter((r) => r.product_id === params[0] && params[1].includes(r.branch_id));
    }
    if (text.includes('UPDATE products SET')) {
      state.productStock = params[0];
      return [];
    }
    return [];
  });

  await ingestSahlDesktopEvents(sql, [{
    eventId: 'ev-wpur-1',
    entityType: 'item_stock',
    entityKey: '6941812701234',
    eventKind: 'updated',
    payload: { barcode: '6941812701234', name: 'X', stockQuantity: 12, lastPurchaseCost: 50 },
  }], cfg, 'wholesale');
  assert.equal(state.productStock, 14); // 2 retail + 12 wholesale

  // Scenario 2: Transfer 2 pcs wholesale -> retail_main (manual deduct in wholesale, in_transit=2)
  state.branchItems['wholesale:6941812701234'].stock_qty = 10;
  state.transfers.push({ id: 'trf-1', to_branch_id: 'retail_main', product_id: 'prod-x', qty: 2, status: 'in_transit', note: 'حساب الشيخ' });

  // While on the road, master stock stays 14 (retail 2 + wholesale 10 + in_transit 2)
  const transitSum = await recomputeProductStockFromBranches(sql, 'prod-x', cfg);
  assert.equal(transitSum.nextQty, 14);

  // Retail manually adds the 2 pcs (2 -> 4): autoSettleInTransitTransfers closes trf-1 => master STAYS 14 (NOT 16!)
  const arriveRes = await ingestSahlDesktopEvents(sql, [{
    eventId: 'ev-rarr-1',
    entityType: 'item_stock',
    entityKey: '6941812701234',
    eventKind: 'updated',
    payload: { barcode: '6941812701234', name: 'X', stockQuantity: 4 },
  }], cfg, 'retail_main');
  assert.equal(arriveRes.transfersSettled, 1);
  assert.equal(state.transfers[0].status, 'received');
  assert.equal(state.productStock, 14);

  // Scenario 3: Walk-in retail customer buys 1 pc in wholesale (10 -> 9) => master becomes 13
  await ingestSahlDesktopEvents(sql, [{
    eventId: 'ev-wwalk-1',
    entityType: 'item_stock',
    entityKey: '6941812701234',
    eventKind: 'updated',
    payload: { barcode: '6941812701234', name: 'X', stockQuantity: 9 },
  }], cfg, 'wholesale');
  assert.equal(state.productStock, 13);
});

test('syncOrderActionToBranchStockAndReplay decrements branch stock and replays deferred wholesale event after ack', async () => {
  const cfg = resolveSahlSyncSettings({
    sahl_sync_settings: {
      stock_merge_mode: 'sum_enabled',
      reverse_sync: { auto_apply_stock_to_store: true, auto_apply_price_to_store: false, safety_buffer: 0, hide_when_zero: true },
    },
  });
  let retailQty = 2;
  const wholesaleQty = 12;
  let productStock = 3; // decremented by checkout before wholesale +10 event was deferred
  const deferredEvent = {
    event_id: 'ev-def-1',
    branch_id: 'wholesale',
    entity_type: 'item_stock',
    entity_key: '6941812701234',
    payload_json: { barcode: '6941812701234', code: 'C-X', stockQuantity: wholesaleQty },
    applied_to_store: false,
    apply_note: 'مؤجّل: يوجد sale معلق للطلب JOE-50',
  };

  const sql = createMockSql((text, params) => {
    if (text.includes('SELECT product_id, manufacturer_barcode FROM sahl_item_aliases')) return [];
    if (text.includes('FROM products')) return [{ id: 'prod-x', stock_quantity: productStock, price: 100, is_active: true }];
    if (text.includes('SELECT item_key, stock_qty, product_id FROM sahl_branch_items')) {
      return [{ item_key: '6941812701234', stock_qty: retailQty, product_id: 'prod-x' }];
    }
    if (text.includes('UPDATE sahl_branch_items SET stock_qty')) {
      retailQty = params[2];
      return [];
    }
    if (text.includes("WHERE status IN ('pending', 'claimed')")) return [];
    if (text.includes('SELECT branch_id, stock_qty FROM sahl_branch_items')) {
      return [
        { branch_id: 'retail_main', stock_qty: retailQty },
        { branch_id: 'wholesale', stock_qty: wholesaleQty },
      ];
    }
    if (text.includes('COALESCE(SUM(qty)')) return [{ q: 0 }];
    if (text.includes('UPDATE products SET')) {
      productStock = params[0];
      return [];
    }
    if (text.includes("apply_note LIKE 'مؤجّل:%'")) {
      return deferredEvent.applied_to_store ? [] : [deferredEvent];
    }
    if (text.includes('UPDATE sahl_desktop_events SET applied_to_store = TRUE')) {
      deferredEvent.applied_to_store = true;
      return [];
    }
    return [];
  });

  const job = {
    order_id: 'ord-50',
    branch_id: 'retail_main',
    action_type: 'sale',
    source: 'joe_store_checkout',
    items_json: [{ productId: 'prod-x', barcode: '6941812701234', code: 'C-X', quantity: 1, unitPrice: 100 }],
  };

  const out = await syncOrderActionToBranchStockAndReplay(sql, job, 'synced', 'INV-50', cfg);
  assert.equal(retailQty, 1);
  assert.equal(out.branchUpdated, 1);
  assert.equal(out.replayed, 1);
  assert.equal(out.applied, 1);
  assert.equal(deferredEvent.applied_to_store, true);
  assert.equal(productStock, 13); // 1 retail + 12 wholesale!
});

test('createSahlBranchTransfer respects manual wholesale deduction vs optional auto deduct and queues purchase_return', async () => {
  const sql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_branch_transfers')) {
      return [{ id: params[0], from_branch_id: params[1], to_branch_id: params[2], qty: params[8], status: 'in_transit' }];
    }
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });

  // Default manual wholesale deduct (queueDeductInSource=false, queuePurchaseInDest=true)
  const trManual = await createSahlBranchTransfer(sql, {
    fromBranchId: 'wholesale',
    toBranchId: 'retail_main',
    accountName: 'حساب الشيخ',
    manufacturerBarcode: '6941812701234',
    productId: 'prod-x',
    qty: 3,
    unitAmount: 50,
    queuePurchaseInDest: true,
  });
  assert.equal(trManual.deductJob, null);
  assert.equal(trManual.purchaseJob?.queued, true);
  assert.equal(trManual.purchaseJob?.branchId, 'retail_main');

  // Explicit auto deduct + purchase
  const trAuto = await createSahlBranchTransfer(sql, {
    fromBranchId: 'wholesale',
    toBranchId: 'retail_main',
    accountName: 'حساب الشيخ',
    manufacturerBarcode: '6941812701234',
    productId: 'prod-x',
    qty: 2,
    unitAmount: 50,
    queueDeductInSource: true,
    queuePurchaseInDest: true,
  });
  assert.equal(trAuto.deductJob?.queued, true);
  assert.equal(trAuto.deductJob?.branchId, 'wholesale');
  assert.equal(trAuto.purchaseJob?.queued, true);

  // purchase_return actionType accepted cleanly
  const pr = await enqueueOrderToSahlDesktop(sql, {
    orderId: 'PRET-1',
    orderNumber: 'PRET-1',
    actionType: 'purchase_return',
    branchId: 'wholesale',
    items: [{ barcode: '6941812701234', productId: 'prod-x', quantity: 2, unitPrice: 100 }],
  });
  assert.equal(pr.queued, true);
  assert.equal(pr.actionType, 'purchase_return');
  assert.equal(pr.branchId, 'wholesale');

  // Direct autoSettleInTransitTransfers ignores transfers larger than positive delta
  const settleSql = createMockSql((text) => {
    if (text.includes('SELECT id, qty, note FROM sahl_branch_transfers')) {
      return [{ id: 'trf-big', qty: 5, note: '' }];
    }
    return [];
  });
  const noSettle = await autoSettleInTransitTransfers(settleSql, 'retail_main', 'prod-x', 2);
  assert.equal(noSettle.settled, 0);
});

test('splitOrderItemsAcrossBranches takes retail_main first, overflows shortage to wholesale, and respects pending sales', async () => {
  const cfg = resolveSahlSyncSettings({ sahl_sync_settings: { stock_merge_mode: 'sum_enabled' } });
  const branchRows = [
    { branch_id: 'retail_main', item_key: '6941812701234', manufacturer_barcode: '6941812701234', internal_code: 'X', product_id: 'prod-x', stock_qty: 2 },
    { branch_id: 'wholesale', item_key: '6941812701234', manufacturer_barcode: '6941812701234', internal_code: 'X', product_id: 'prod-x', stock_qty: 10 },
  ];
  let pendingSales = [];
  const insertedOrders = [];
  const sql = createMockSql((text, params) => {
    if (text.includes('FROM sahl_branch_items')) return branchRows;
    if (text.includes("WHERE action_type = 'sale' AND status IN ('pending', 'claimed')")) return pendingSales;
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      insertedOrders.push({
        branchId: params[5],
        items: JSON.parse(params[14]),
        total: params[11],
        paid: params[12],
        remaining: params[13],
        notes: params[15],
      });
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });

  // Case 1: Order qty=1 fits inside retail_main (2) -> single retail job
  const single = await splitOrderItemsAcrossBranches(sql, [{ productId: 'prod-x', barcode: '6941812701234', quantity: 1, unitPrice: 100 }], cfg);
  assert.equal(single.length, 1);
  assert.equal(single[0].branchId, 'retail_main');
  assert.equal(single[0].items[0].quantity, 1);

  // Case 2: Order qty=5 splits retail=2 + wholesale=3 with exact payment split (paid=350 on 500)
  const splitRes = await enqueueSplitOrderToSahlDesktop(sql, {
    orderId: 'ord-split-1',
    orderNumber: 'JOE-SPLIT-1',
    paymentMethod: 'paymob',
    totalAmount: 500,
    paidAmount: 350,
    remainingAmount: 150,
    items: [{ productId: 'prod-x', barcode: '6941812701234', quantity: 5, unitPrice: 100 }],
  }, cfg);
  assert.equal(splitRes.split, true);
  assert.equal(insertedOrders.length, 2);
  assert.equal(insertedOrders[0].branchId, 'retail_main');
  assert.equal(insertedOrders[0].items[0].quantity, 2);
  assert.equal(insertedOrders[0].paid, 200);
  assert.equal(insertedOrders[0].remaining, 0);
  assert.equal(insertedOrders[1].branchId, 'wholesale');
  assert.equal(insertedOrders[1].items[0].quantity, 3);
  assert.equal(insertedOrders[1].paid, 150);
  assert.equal(insertedOrders[1].remaining, 150);
  assert.ok(insertedOrders[0].notes.includes('القطاعي (2)') && insertedOrders[0].notes.includes('الجملة (3)'));

  // Case 3: Back-to-back order sees retail's 2 units already reserved pending -> goes straight to wholesale!
  pendingSales = [{ branch_id: 'retail_main', items_json: [{ productId: 'prod-x', barcode: '6941812701234', quantity: 2 }] }];
  const overflowOnly = await splitOrderItemsAcrossBranches(sql, [{ productId: 'prod-x', barcode: '6941812701234', quantity: 2, unitPrice: 100 }], cfg);
  assert.equal(overflowOnly.length, 1);
  assert.equal(overflowOnly[0].branchId, 'wholesale');
  assert.equal(overflowOnly[0].items[0].quantity, 2);
});

test('enqueueCancelToSahlDesktop cancels BOTH branches of a synced split order with separate invoice numbers', async () => {
  const cancels = [];
  const sql = createMockSql((text, params) => {
    if (text.includes('SELECT * FROM sahl_desktop_orders')) {
      return [
        { id: 'sdo-w', order_id: 'ord-s', order_number: 'JOE-S', branch_id: 'wholesale', status: 'synced', sahl_invoice_number: '77', items_json: [{ productId: 'prod-x', quantity: 3, unitPrice: 100 }], total_amount: 300, paid_amount: 300, remaining_amount: 0, payment_method: 'paymob' },
        { id: 'sdo-r', order_id: 'ord-s', order_number: 'JOE-S', branch_id: 'retail_main', status: 'synced', sahl_invoice_number: '42', items_json: [{ productId: 'prod-x', quantity: 2, unitPrice: 100 }], total_amount: 200, paid_amount: 200, remaining_amount: 0, payment_method: 'paymob' },
      ];
    }
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      cancels.push({ branchId: params[5], targetInv: params[4], actionType: params[3] });
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });

  const res = await enqueueCancelToSahlDesktop(sql, { orderId: 'ord-s', orderNumber: 'JOE-S', reason: 'إلغاء عميل' });
  assert.equal(res.action, 'queued_cancel');
  assert.equal(cancels.length, 2);
  assert.deepEqual(cancels.map((c) => [c.branchId, c.targetInv, c.actionType]), [
    ['wholesale', '77', 'cancel_sale'],
    ['retail_main', '42', 'cancel_sale'],
  ]);
});

test('ingestSahlDesktopEvents creates product-linked in_transit transfer rows from invoice detail lines and cancels on delete', async () => {
  const cfg = resolveSahlSyncSettings({ sahl_sync_settings: { stock_merge_mode: 'sum_enabled' } });
  const transfers = [];
  let productStock = 2; // retail=2, wholesale=0 after transfer invoice #99
  const sql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_events')) {
      return [{ event_id: params[0], branch_id: params[1], entity_type: params[2], entity_key: params[3], event_kind: params[4], origin: params[5], payload_json: JSON.parse(params[6]) }];
    }
    if (text.includes('SELECT id, product_id FROM sahl_branch_transfers')) return transfers;
    if (text.includes('SELECT product_id, manufacturer_barcode FROM sahl_item_aliases')) return [];
    if (text.includes('FROM products')) return [{ id: 'prod-x', stock_quantity: productStock, price: 100, is_active: true }];
    if (text.includes('INSERT INTO sahl_branch_transfers')) {
      const tr = { id: params[0], from_branch_id: params[1], source_invoice_no: params[4], manufacturer_barcode: params[5], product_id: params[6], item_name: params[7], qty: params[8], status: 'in_transit' };
      transfers.push(tr);
      return [tr];
    }
    if (text.includes('SELECT branch_id, stock_qty FROM sahl_branch_items')) {
      return [{ branch_id: 'retail_main', stock_qty: 2 }, { branch_id: 'wholesale', stock_qty: 0 }];
    }
    if (text.includes('COALESCE(SUM(qty)')) {
      const q = transfers.filter((t) => t.status === 'in_transit' && t.product_id === params[0]).reduce((s, t) => s + t.qty, 0);
      return [{ q }];
    }
    if (text.includes('UPDATE products SET')) {
      productStock = params[0];
      return [];
    }
    if (text.includes("SET status = 'cancelled'")) {
      const matched = transfers.filter((t) => t.from_branch_id === params[0] && t.source_invoice_no === params[1] && t.status === 'in_transit');
      matched.forEach((t) => { t.status = 'cancelled'; });
      return matched;
    }
    return [];
  });

  const ing = await ingestSahlDesktopEvents(sql, [{
    eventId: 'ev-trf-lines-99',
    entityType: 'sales_invoice',
    entityKey: '99',
    eventKind: 'created',
    payload: {
      invoiceNumber: '99',
      accountName: 'حساب الشيخ',
      qty: 2,
      total: 100,
      lines: [{ barcode: '6941812701234', code: 'X', name: 'شاحن X', qty: 2, unitPrice: 50, lineTotal: 100 }],
    },
  }], cfg, 'wholesale');

  assert.equal(ing.transfersDetected, 1);
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0].product_id, 'prod-x');
  assert.equal(transfers[0].qty, 2);
  assert.equal(productStock, 4); // 2 retail + 0 wholesale + 2 in_transit!

  await ingestSahlDesktopEvents(sql, [{
    eventId: 'ev-trf-del-99',
    entityType: 'sales_invoice',
    entityKey: '99',
    eventKind: 'deleted',
    payload: { invoiceNumber: '99', accountName: 'حساب الشيخ', deleted: true },
  }], cfg, 'wholesale');

  assert.equal(transfers[0].status, 'cancelled');
  assert.equal(productStock, 2); // back to 2 once transfer invoice was deleted
});

test('enqueueNewProductsToSahlDesktop queues create_item before stocktake, skips zero stock and existing IDs, and batches', async () => {
  const inserted = [];
  const sql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      inserted.push({
        orderId: params[1],
        actionType: params[3],
        branchId: params[5],
        source: params[6],
        items: JSON.parse(params[14]),
      });
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });

  const cfg = { branches: DEFAULT_SAHL_BRANCHES };
  const res = await enqueueNewProductsToSahlDesktop(sql, [
    {
      id: 'prod-new-stock',
      name_ar: 'شاحن جديد',
      price: 250,
      stock_quantity: 5,
      specs: { 'الباركود الدولي': '2000000000999', __product_data: { sku: 'CHG-99' } },
    },
    {
      id: 'prod-new-zero',
      name_ar: 'جراب بدون كمية',
      price: 120,
      stock_quantity: 0,
      specs: {},
    },
    {
      id: 'prod-existing',
      name_ar: 'منتج قديم',
      price: 99,
      stock_quantity: 50,
      specs: {},
    },
  ], cfg, { excludeIds: new Set(['prod-existing']), batchTag: '12345678' });

  assert.equal(res.branchId, 'retail_main');
  assert.equal(res.queued, 2);
  assert.equal(res.stockQueued, 1);
  assert.equal(inserted.length, 2);
  // create_item MUST be queued first with both brand-new items (excluding existing)
  assert.equal(inserted[0].actionType, 'create_item');
  assert.equal(inserted[0].source, 'auto_new_product');
  assert.deepEqual(inserted[0].items.map((i) => i.productId), ['prod-new-stock', 'prod-new-zero']);
  assert.equal(inserted[0].items[0].barcode, '2000000000999');
  assert.equal(inserted[0].items[0].unitPrice, 250);
  // stocktake MUST run second ONLY for new items with positive stock, with unitPrice=-1 to preserve Sahl cost
  assert.equal(inserted[1].actionType, 'stocktake');
  assert.equal(inserted[1].source, 'auto_new_product_stock');
  assert.equal(inserted[1].items.length, 1);
  assert.equal(inserted[1].items[0].productId, 'prod-new-stock');
  assert.equal(inserted[1].items[0].quantity, 5);
  assert.equal(inserted[1].items[0].unitPrice, -1);

  // Batching check: 45 new zero-stock items -> 2 create_item jobs (40 + 5)
  inserted.length = 0;
  const many = Array.from({ length: 45 }, (_, i) => ({
    id: `p-${i}`,
    name_ar: `صنف ${i}`,
    price: 10,
    stock_quantity: 0,
    specs: {},
  }));
  const batchRes = await enqueueNewProductsToSahlDesktop(sql, many, cfg, { batchTag: '99999999' });
  assert.equal(batchRes.queued, 45);
  assert.equal(batchRes.stockQueued, 0);
  assert.equal(inserted.length, 2);
  assert.equal(inserted[0].items.length, 40);
  assert.equal(inserted[1].items.length, 5);
});

test('enqueueProductUpdatesToSahlDesktop queues only changed price/name/active fields and preserves -1 when price unchanged', async () => {
  const inserted = [];
  const sql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      inserted.push({
        actionType: params[3],
        branchId: params[5],
        source: params[6],
        items: JSON.parse(params[14]),
      });
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });
  const cfg = { branches: DEFAULT_SAHL_BRANCHES };
  const res = await enqueueProductUpdatesToSahlDesktop(sql, [
    {
      before: { id: 'p-1', name_ar: 'شاحن قديم', price: 100, is_active: true, specs: { 'الباركود الدولي': '2000000000111' } },
      after: { id: 'p-1', name_ar: 'شاحن قديم', price: 150, is_active: true, specs: { 'الباركود الدولي': '2000000000111' } },
    },
    {
      before: { id: 'p-2', name_ar: 'جراب X', price: 80, is_active: true, specs: {} },
      after: { id: 'p-2', name_ar: 'جراب X جديد', price: 80, is_active: false, specs: {} },
    },
    {
      before: { id: 'p-3', name_ar: 'كابل', price: 50, is_active: true, specs: {} },
      after: { id: 'p-3', name_ar: 'كابل', price: 50, is_active: true, specs: { note: 'desc changed only' } },
    },
  ], cfg, { batchTag: '77777777' });

  assert.equal(res.queued, 2);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].actionType, 'update_item');
  assert.equal(inserted[0].items[0].productId, 'p-1');
  assert.equal(inserted[0].items[0].unitPrice, 150);
  assert.equal(inserted[0].items[0].newName, undefined);
  assert.equal(inserted[0].items[1].productId, 'p-2');
  assert.equal(inserted[0].items[1].unitPrice, -1); // price unchanged -> preserve Sahl price
  assert.equal(inserted[0].items[1].newName, 'جراب X جديد');
  assert.equal(inserted[0].items[1].isActive, false);
});

test('enqueueProductDeleteToSahlDesktop cleans aliases/branch links and queues delete_item on retail_main', async () => {
  const sql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });
  const cfg = { branches: DEFAULT_SAHL_BRANCHES };
  const res = await enqueueProductDeleteToSahlDesktop(sql, {
    id: 'prod-del-1',
    name_ar: 'سماعة محذوفة',
    specs: { 'الباركود الدولي': '6941812709999', __product_data: { sku: 'SM-99' } },
  }, cfg, { batchTag: '88888888' });

  assert.equal(res.queued, true);
  assert.equal(res.actionType, 'delete_item');
  assert.equal(res.branchId, 'retail_main');
  assert.ok(sql.calls.some((c) => c.text.includes('UPDATE sahl_branch_items SET product_id = NULL')));
  assert.ok(sql.calls.some((c) => c.text.includes('DELETE FROM sahl_item_aliases')));
  assert.ok(DEFAULT_SAHL_WORKFLOWS.some((w) => w.id === 'update_sahl_item'));
  assert.ok(DEFAULT_SAHL_WORKFLOWS.some((w) => w.id === 'delete_sahl_item'));
});

test('barcode changes queue update_item jobs to Sahl preserving price (-1) and carrying oldBarcode/newBarcode', async () => {
  const inserted = [];
  const sql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      inserted.push({ actionType: params[3], branchId: params[5], source: params[6], items: JSON.parse(params[14]) });
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });
  const cfg = { branches: DEFAULT_SAHL_BRANCHES };

  const resUpd = await enqueueProductUpdatesToSahlDesktop(sql, [{
    before: { id: 'p-bc-1', name_ar: 'شاحن أنكر', price: 450, is_active: true, specs: { 'الباركود الدولي': '2000000000015' } },
    after: { id: 'p-bc-1', name_ar: 'شاحن أنكر', price: 450, is_active: true, specs: { 'الباركود الدولي': '6941812701111' } },
  }], cfg, { batchTag: '99999999' });
  assert.equal(resUpd.queued, 1);
  assert.equal(inserted[0].actionType, 'update_item');
  assert.equal(inserted[0].items[0].unitPrice, -1);
  assert.equal(inserted[0].items[0].oldBarcode, '2000000000015');
  assert.equal(inserted[0].items[0].newBarcode, '6941812701111');
  assert.ok(inserted[0].items[0].barcodes.includes('2000000000015'));
  assert.ok(inserted[0].items[0].barcodes.includes('6941812701111'));

  const resDirect = await enqueueBarcodeUpdateToSahlDesktop(sql, {
    productId: 'p-bc-2',
    name: 'سماعة',
    oldBarcode: 'OLD-SKU',
    newBarcode: '6941812702222',
    branchId: 'retail_main',
  });
  assert.equal(resDirect.queued, true);
  assert.equal(inserted[1].actionType, 'update_item');
  assert.equal(inserted[1].source, 'admin_barcode_update');
  assert.equal(inserted[1].items[0].unitPrice, -1);
  assert.equal(inserted[1].items[0].oldBarcode, 'OLD-SKU');
  assert.equal(inserted[1].items[0].newBarcode, '6941812702222');
});

test('forward orders enrich barcodes from sahl_item_aliases and tag pooled SKUs in invoice notes', async () => {
  const inserted = [];
  const sql = createMockSql((text, params) => {
    if (text.includes('FROM sahl_item_aliases') && text.includes('is_pooled_sku')) {
      return [
        { branch_item_key: 'W-SIL-ALL', product_id: 'prod-sil-ip15', manufacturer_barcode: '', is_pooled_sku: true },
        { branch_item_key: 'W-CHG-88', product_id: 'prod-chg-20', manufacturer_barcode: '6941812708888', is_pooled_sku: false },
      ];
    }
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      inserted.push({ branchId: params[5], items: JSON.parse(params[14]), notes: params[15] });
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });

  const res = await enqueueOrderToSahlDesktop(sql, {
    orderId: 'ord-alias-1',
    orderNumber: 'JOE-A1',
    branchId: 'wholesale',
    notes: 'عميل جملة',
    items: [
      { productId: 'prod-sil-ip15', barcode: 'JOE-SIL-15', name: 'جراب سيليكون iPhone 15 Pro Max', quantity: 2, unitPrice: 150 },
      { productId: 'prod-chg-20', barcode: 'JOE-CHG-20', name: 'شاحن Anker 20W', quantity: 1, unitPrice: 350 },
    ],
  });
  assert.equal(res.queued, true);
  assert.equal(inserted[0].items[0].barcode, 'W-SIL-ALL');
  assert.ok(inserted[0].items[0].barcodes.includes('W-SIL-ALL'));
  assert.ok(inserted[0].items[0].barcodes.includes('JOE-SIL-15'));
  assert.equal(inserted[0].items[0].isPooledSku, true);
  assert.equal(inserted[0].items[1].barcode, 'W-CHG-88');
  assert.ok(inserted[0].items[1].barcodes.includes('6941812708888'));
  assert.ok(inserted[0].notes.includes('موديل مجمّع: جراب سيليكون iPhone 15 Pro Max×2'));
});

test('pooled SKUs skip reverse stock overwrite and saveSahlItemAlias keeps multi-product mappings when pooled', async () => {
  const sql = createMockSql((text, params) => {
    if (text.includes('SELECT branch_item_key, product_id, manufacturer_barcode, COALESCE(is_pooled_sku')) {
      return [{ branch_item_key: 'SIL-COVER', product_id: 'prod-sil-ip15', manufacturer_barcode: '', is_pooled_sku: true }];
    }
    if (text.includes('FROM products')) {
      return [{ id: 'prod-sil-ip15', stock_quantity: 3, price: 150, is_active: true }];
    }
    return [];
  });

  assert.equal(await isPooledBranchItem(sql, 'retail_main', ['SIL-COVER'], 'prod-sil-ip15'), true);
  const recompute = await recomputeProductStockFromBranches(sql, 'prod-sil-ip15', resolveSahlSyncSettings({}));
  assert.equal(recompute.applied, false);
  assert.equal(recompute.reason, 'pooled_sku');

  const evRes = await applySingleReverseEventToStore(sql, {
    event_id: 'ev-pool-1',
    branch_id: 'retail_main',
    entity_type: 'item_stock',
    entity_key: 'SIL-COVER',
    payload_json: { barcode: 'SIL-COVER', stockQuantity: 120 },
  }, { auto_apply_stock_to_store: true }, resolveSahlSyncSettings({}));
  assert.equal(evRes.applied, false);
  assert.equal(evRes.pooled, true);
  assert.ok(!sql.calls.some((c) => c.text.includes('UPDATE products')));

  // Pooled save MUST NOT delete peer mappings for the same branch_item_key
  const pooledSaveSql = createMockSql(() => []);
  const saved = await saveSahlItemAlias(pooledSaveSql, {
    branchId: 'retail_main',
    branchItemKey: 'SIL-COVER',
    productId: 'prod-sil-a54',
    isPooledSku: true,
  }, resolveSahlSyncSettings({}));
  assert.equal(saved.isPooledSku, true);
  assert.ok(!pooledSaveSql.calls.some((c) => c.text.includes('DELETE FROM sahl_item_aliases')));

  // Non-pooled save keeps 1-to-1 replacement
  const singleSaveSql = createMockSql(() => []);
  await saveSahlItemAlias(singleSaveSql, {
    branchId: 'retail_main',
    branchItemKey: 'CHG-1',
    productId: 'prod-chg-1',
    isPooledSku: false,
  }, resolveSahlSyncSettings({}));
  assert.ok(singleSaveSql.calls.some((c) => c.text.includes('DELETE FROM sahl_item_aliases')));
});

test('sync_name_to_sahl, catalog broadcast to wholesale, delete alias preservation, and reverse workflow flag sync work cleanly', async () => {
  // 1. Default catalog target = retail_main only; opt-in wholesale sync_catalog_items broadcasts to both
  const cfgDefault = resolveSahlSyncSettings({});
  assert.deepEqual(resolveCatalogTargetBranchIds(cfgDefault), ['retail_main']);
  const cfgBoth = resolveSahlSyncSettings({
    sahl_sync_settings: {
      sync_name_to_sahl: false,
      branches: [
        { ...DEFAULT_SAHL_BRANCHES[0], sync_catalog_items: true },
        { ...DEFAULT_SAHL_BRANCHES[1], sync_catalog_items: true },
      ],
      reverse_sync: { watch_accounts_balance: true, watch_treasury_moves: true },
    },
  });
  assert.deepEqual(resolveCatalogTargetBranchIds(cfgBoth), ['retail_main', 'wholesale']);
  assert.equal(cfgBoth.sync_name_to_sahl, false);

  // 2. reverse_sahl_to_server steps sync with watch_accounts_balance / watch_treasury_moves
  const revWf = cfgBoth.workflows.find((w) => w.id === 'reverse_sahl_to_server');
  assert.equal(revWf.steps.find((s) => s.tool === 'sync_accounts_from_sahl')?.enabled, true);
  assert.equal(revWf.steps.find((s) => s.tool === 'sync_treasury_from_sahl')?.enabled, true);
  const turnedOff = syncReverseWorkflowStepFlags(cfgBoth.workflows, { watch_accounts_balance: false, watch_treasury_moves: false });
  assert.equal(turnedOff.find((w) => w.id === 'reverse_sahl_to_server').steps.find((s) => s.tool === 'sync_accounts_from_sahl')?.enabled, false);

  // 3. sync_name_to_sahl=false suppresses newName while still syncing price across both branches
  const updSql = createMockSql((text, params) => {
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    return [];
  });
  const updRes = await enqueueProductUpdatesToSahlDesktop(updSql, [
    {
      before: { id: 'p-nm', name_ar: 'اسم قديم', price: 100, is_active: true, specs: {} },
      after: { id: 'p-nm', name_ar: 'اسم تسويقي جديد', price: 120, is_active: true, specs: {} },
    },
    {
      before: { id: 'p-nm-only', name_ar: 'قديم', price: 50, is_active: true, specs: {} },
      after: { id: 'p-nm-only', name_ar: 'جديد فقط', price: 50, is_active: true, specs: {} },
    },
  ], cfgBoth, { batchTag: '11223344' });
  assert.deepEqual(updRes.branchIds, ['retail_main', 'wholesale']);
  assert.equal(updRes.queued, 1);
  const updInserts = updSql.calls.filter((c) => c.text.includes('INSERT INTO sahl_desktop_orders'));
  assert.equal(updInserts.length, 2);
  const firstItems = JSON.parse(updInserts[0].params[14]);
  assert.equal(firstItems[0].newName, undefined);
  assert.equal(firstItems[0].unitPrice, 120);

  // 4. enqueueProductDeleteToSahlDesktop enriches alias BEFORE deleting sahl_item_aliases
  const orderOfOps = [];
  const delSql = createMockSql((text, params) => {
    if (text.includes('SELECT branch_item_key, product_id, manufacturer_barcode')) {
      orderOfOps.push('select_alias');
      return [{ branch_item_key: `ALIAS-${params[0]}`, product_id: 'prod-del-2', manufacturer_barcode: '', is_pooled_sku: false }];
    }
    if (text.includes('INSERT INTO sahl_desktop_orders')) {
      orderOfOps.push(`insert_delete:${params[5]}:${JSON.parse(params[14])[0].barcode}`);
      return [{ id: params[0], order_id: params[1], action_type: params[3], branch_id: params[5] }];
    }
    if (text.includes('DELETE FROM sahl_item_aliases')) {
      orderOfOps.push('delete_alias');
    }
    return [];
  });
  const delRes = await enqueueProductDeleteToSahlDesktop(delSql, { id: 'prod-del-2', name_ar: 'صنف', specs: {} }, cfgBoth, { batchTag: '55667788' });
  assert.deepEqual(delRes.branchIds, ['retail_main', 'wholesale']);
  assert.deepEqual(orderOfOps, [
    'select_alias',
    'insert_delete:retail_main:ALIAS-retail_main',
    'select_alias',
    'insert_delete:wholesale:ALIAS-wholesale',
    'delete_alias',
  ]);
});
