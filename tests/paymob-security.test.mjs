import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHmac } from 'node:crypto';
import ts from 'typescript';
import { createRequire } from 'node:module';
import * as access from '../lib/access.js';
import * as totp from '../lib/totp.js';
import * as pointsLib from '../lib/points.js';
import { passwordHash, passwordMatches } from '../lib/session.js';

const require = createRequire(import.meta.url);

function compile(file, mocks = {}) {
  const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

const address = compile('src/utils/deliveryAddress.ts');
const governorates = compile('src/data/governorates.ts');
const pricing = compile('server/pricing.ts', {
  '../src/data/governorates.js': governorates,
  '../src/utils/deliveryAddress.js': address
});
const makeMon = () => {
  const alerts = [];
  return {
    alerts,
    mod: {
      fetchWithTimeout: (url, init, _ms, fetchImpl) => (fetchImpl || fetch)(url, init),
      logStructured() {},
      recordOperationalAlert: async (_sql, p) => { alerts.push(p); }
    }
  };
};

function signPaymob(obj, secret) {
  const fields = [
    'amount_cents', 'created_at', 'currency', 'error_occured', 'has_parent_transaction',
    'id', 'integration_id', 'is_3d_secure', 'is_auth', 'is_capture', 'is_refunded',
    'is_standalone_payment', 'is_voided', 'order.id', 'owner', 'pending',
    'source_data.pan', 'source_data.sub_type', 'source_data.type', 'success'
  ];
  const str = fields.map(path => {
    let cur = obj;
    for (const part of path.split('.')) cur = cur?.[part];
    return cur === undefined || cur === null ? '' : String(cur);
  }).join('');
  return createHmac('sha512', secret).update(str).digest('hex');
}

const PAYMOB_LIVE_SETTINGS = {
  payment_gateway_provider: 'paymob',
  payment_gateway_mode: 'live',
  payment_gateway_public_key: 'egy_pk_live_mock_public_key',
  payment_gateway_secret_key: 'egy_sk_live_mock_secret_key',
  payment_gateway_hmac_secret: 'paymob_hmac_live_mock_secret',
  payment_gateway_card_integration_id: '6117821',
  payment_gateway_wallet_integration_id: '6117820',
  payment_gateway_enable_card: true,
  payment_gateway_enable_wallet: true,
  payment_gateway_enable_instapay: false,
  deposit_settings: { mode: 'shipping_fee', allow_cod: false, min_amount: 50 }
};

test('Paymob live config enforces HMAC secret, mode-key match, card/wallet IDs, and disables InstaPay completely', () => {
  const mon = makeMon();
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon.mod });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon.mod,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });

  // Missing HMAC secret -> NOT ready
  assert.equal(gw.resolvePaymentGatewayConfig({ ...PAYMOB_LIVE_SETTINGS, payment_gateway_hmac_secret: '' }).configured, false);
  // Test keys in Live mode -> NOT ready
  assert.equal(gw.resolvePaymentGatewayConfig({ ...PAYMOB_LIVE_SETTINGS, payment_gateway_public_key: 'egy_pk_test_abc' }).configured, false);
  assert.equal(gw.resolvePaymentGatewayConfig({ ...PAYMOB_LIVE_SETTINGS, payment_gateway_secret_key: 'egy_sk_test_abc' }).configured, false);
  // InstaPay forced off even if someone toggled enable_instapay=true in DB
  const cfg = gw.resolvePaymentGatewayConfig({ ...PAYMOB_LIVE_SETTINGS, payment_gateway_enable_instapay: true, payment_gateway_instapay_integration_id: '999999' });
  assert.equal(cfg.configured, true);
  assert.equal(cfg.methods.card, true);
  assert.equal(cfg.methods.wallet, true);
  assert.equal(cfg.methods.instapay, false);
  assert.equal(cfg.cardIntegrationId, '6117821');
  assert.equal(cfg.walletIntegrationId, '6117820');
  assert.equal(gw.shouldRouteOrderToGateway('instapay', PAYMOB_LIVE_SETTINGS), false);
  assert.equal(gw.shouldRouteOrderToGateway('credit_card', PAYMOB_LIVE_SETTINGS), true);
  assert.equal(gw.shouldRouteOrderToGateway('vodafone_cash', PAYMOB_LIVE_SETTINGS), true);
  assert.equal(gw.shouldRouteOrderToGateway('cod', PAYMOB_LIVE_SETTINGS), false);
});

test('createGatewayCheckoutSession routes card to 6117821, wallet to 6117820, never cross-falls back, normalizes phone, redacts client_secret, and prevents double sessions', async () => {
  const mon = makeMon();
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon.mod });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon.mod,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });

  const sentBodies = [];
  const storedTxRows = [];
  const fakeFetch = async (_url, init) => {
    sentBodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({
      id: `pi_live_${sentBodies.length}`,
      intention_order_id: 9000 + sentBodies.length,
      client_secret: `cs_secret_${sentBodies.length}`
    }), { status: 201, headers: { 'Content-Type': 'application/json' } });
  };

  const mockSql = Object.assign(async (strings, ...params) => {
    const q = strings.join('?');
    if (/FROM payment_transactions[\s\S]*status = 'paid'/i.test(q)) {
      return storedTxRows.filter(r => r.status === 'paid' && r.order_number.toUpperCase() === String(params[0]).toUpperCase());
    }
    if (/FROM payment_transactions[\s\S]*status = 'pending'/i.test(q)) {
      return storedTxRows.filter(r => r.status === 'pending' && r.checkout_url && (r.idempotency_key === params[0] || r.order_number.toUpperCase() === String(params[1]).toUpperCase()));
    }
    if (/INSERT INTO payment_transactions[\s\S]*'creating'/i.test(q)) {
      const idemp = params[5];
      if (storedTxRows.some(r => r.idempotency_key === idemp)) return [];
      const row = { id: params[0], order_id: params[1], order_number: params[2], provider: params[3], payment_method: params[4], amount: Number(params[5] === idemp ? 0 : 0), idempotency_key: idemp, status: 'creating', checkout_url: null };
      // Capture actual amount param index safely
      const amtMatch = params.find(p => typeof p === 'number');
      row.amount = amtMatch || 0;
      row.idempotency_key = params[params.length - 1];
      if (storedTxRows.some(r => r.idempotency_key === row.idempotency_key)) return [];
      storedTxRows.push(row);
      return [{ id: row.id }];
    }
    if (/SELECT id, checkout_url, status, provider, created_at/i.test(q)) {
      return storedTxRows.filter(r => r.idempotency_key === params[0]);
    }
    if (/UPDATE payment_transactions[\s\S]*SET status = 'pending'/i.test(q)) {
      const id = params[4];
      const hit = storedTxRows.find(r => r.id === id);
      if (hit) {
        hit.status = 'pending';
        hit.gateway_reference = params[0];
        hit.intention_order_id = params[1];
        hit.checkout_url = params[2];
        hit.raw_payload = params[3];
      }
      return [];
    }
    return [];
  }, { query: async () => [] });

  // Card routes strictly to 6117821 and normalizes Egyptian phone to +201...
  const s1 = await gw.createGatewayCheckoutSession(mockSql, {
    order: { id: 'o1', order_number: 'JOE-CARD1', payment_method: 'credit_card', total: 1500, customer_name: 'أحمد محمد', customer_phone: '01012345678', idempotency_key: 'idem-card-01' },
    baseUrl: 'https://www.joestore-eg.com',
    settings: PAYMOB_LIVE_SETTINGS,
    fetchFn: fakeFetch
  });
  assert.deepEqual(sentBodies[0].payment_methods, [6117821]);
  assert.equal(sentBodies[0].amount, 150000);
  assert.equal(sentBodies[0].billing_data.phone_number, '+201012345678');
  assert.match(s1.checkoutUrl, /^https:\/\/accept\.paymob\.com\/unifiedcheckout\//);
  assert.ok(!String(storedTxRows[0].raw_payload).includes('cs_secret_1'), 'client_secret must be redacted from DB raw_payload');
  assert.equal(storedTxRows[0].intention_order_id, '9001');

  // Replaying same order/idempotency_key returns SAME checkoutUrl without calling Paymob again!
  const s1Replay = await gw.createGatewayCheckoutSession(mockSql, {
    order: { id: 'o1', order_number: 'JOE-CARD1', payment_method: 'credit_card', total: 1500, customer_name: 'أحمد محمد', customer_phone: '01012345678', idempotency_key: 'idem-card-01' },
    baseUrl: 'https://www.joestore-eg.com',
    settings: PAYMOB_LIVE_SETTINGS,
    fetchFn: fakeFetch
  });
  assert.equal(sentBodies.length, 1, 'duplicate call must not call Paymob /v1/intention/ a second time');
  assert.equal(s1Replay.checkoutUrl, s1.checkoutUrl);

  // Wallet routes strictly to 6117820
  await gw.createGatewayCheckoutSession(mockSql, {
    order: { id: 'o2', order_number: 'JOE-WAL1', payment_method: 'vodafone_cash', total: 250, customer_name: 'سارة علي', customer_phone: '01234567890', idempotency_key: 'idem-wal-01' },
    baseUrl: 'https://www.joestore-eg.com',
    settings: PAYMOB_LIVE_SETTINGS,
    fetchFn: fakeFetch
  });
  assert.deepEqual(sentBodies[1].payment_methods, [6117820]);
  assert.equal(sentBodies[1].amount, 25000);

  // Missing wallet ID must NOT silently fall back to card ID 6117821
  await assert.rejects(
    gw.createGatewayCheckoutSession(mockSql, {
      order: { id: 'o3', order_number: 'JOE-WAL2', payment_method: 'vodafone_cash', total: 250, customer_name: 'سارة', customer_phone: '01234567890', idempotency_key: 'idem-wal-02' },
      baseUrl: 'https://www.joestore-eg.com',
      settings: { ...PAYMOB_LIVE_SETTINGS, payment_gateway_wallet_integration_id: '' },
      fetchFn: fakeFetch
    }),
    /غير مضبوط/
  );

  // Already-paid order must NEVER get a second checkout session
  storedTxRows.push({ id: 'tx-paid', order_number: 'JOE-PAID1', status: 'paid', payment_method: 'credit_card', amount: 1500, checkout_url: null });
  await assert.rejects(
    gw.createGatewayCheckoutSession(mockSql, {
      order: { id: 'o4', order_number: 'JOE-PAID1', payment_method: 'credit_card', total: 1500, customer_name: 'أحمد', customer_phone: '01012345678', idempotency_key: 'idem-paid-02' },
      baseUrl: 'https://www.joestore-eg.com',
      settings: PAYMOB_LIVE_SETTINGS,
      fetchFn: fakeFetch
    }),
    err => err.status === 409
  );
});

test('Paymob callback blocks forged HMAC, string "false", wrong currency, error/voided/refunded, wrong integration_id, Order-Swap, Replay, status downgrade, and duplicate notifications', async () => {
  const mon = makeMon();
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon.mod });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon.mod,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });

  const baseObj = {
    amount_cents: 150000,
    created_at: '2026-12-21T01:00:00Z',
    currency: 'EGP',
    error_occured: false,
    has_parent_transaction: false,
    id: 777001,
    integration_id: 6117821,
    is_3d_secure: true,
    is_auth: false,
    is_capture: false,
    is_refunded: false,
    is_standalone_payment: true,
    is_voided: false,
    order: { id: 9001, merchant_order_id: 'JOE-ORDER-A' },
    owner: 42,
    pending: false,
    source_data: { pan: '2345', sub_type: 'MasterCard', type: 'card' },
    success: true
  };

  let dbOrders = [
    { id: 'ord-a', order_number: 'JOE-ORDER-A', total: 1500, status: 'pending', payment_status: 'unpaid', notes: '' },
    { id: 'ord-b', order_number: 'JOE-ORDER-B', total: 1500, status: 'pending', payment_status: 'unpaid', notes: '' }
  ];
  let dbTx = [
    { id: 'tx-a', order_number: 'JOE-ORDER-A', provider: 'paymob', payment_method: 'credit_card', intention_order_id: '9001', gateway_txn_id: null, status: 'pending' },
    { id: 'tx-b', order_number: 'JOE-ORDER-B', provider: 'paymob', payment_method: 'credit_card', intention_order_id: '9002', gateway_txn_id: null, status: 'pending' }
  ];

  const mockSql = Object.assign(async (strings, ...params) => {
    const q = strings.join('?');
    if (/FROM payment_transactions[\s\S]*intention_order_id =/i.test(q)) {
      return dbTx.filter(t => t.intention_order_id === String(params[0]));
    }
    if (/FROM payment_transactions[\s\S]*gateway_txn_id =/i.test(q)) {
      return dbTx.filter(t => t.provider === params[0] && t.gateway_txn_id === String(params[1]) && t.status === 'paid' && t.order_number.toUpperCase() !== String(params[2]).toUpperCase());
    }
    if (/SELECT id, order_number, status, payment_status, total, notes[\s\S]*FROM orders/i.test(q)) {
      return dbOrders.filter(o => o.order_number.toUpperCase() === String(params[0]).toUpperCase());
    }
    if (/SELECT id, status, payment_status, total[\s\S]*FROM orders/i.test(q)) {
      return dbOrders.filter(o => o.order_number.toUpperCase() === String(params[0]).toUpperCase());
    }
    if (/UPDATE orders[\s\S]*RETURNING \*/i.test(q)) {
      const target = dbOrders.find(o => o.order_number.toUpperCase() === String(params[1]).toUpperCase() && !['paid', 'deposit_paid', 'verified'].includes(o.payment_status) && o.status !== 'cancelled');
      if (!target) return [];
      target.payment_status = 'paid';
      target.status = 'confirmed';
      target.payment_reference = String(params[0]);
      return [{ ...target }];
    }
    if (/UPDATE payment_transactions[\s\S]*SET status = 'paid'/i.test(q)) {
      for (const t of dbTx) {
        if (t.order_number.toUpperCase() === String(params[3]).toUpperCase() && t.status !== 'paid') {
          t.status = 'paid';
          t.gateway_txn_id = String(params[0]);
        }
      }
      return [];
    }
    if (/UPDATE payment_transactions[\s\S]*SET status =/i.test(q)) {
      for (const t of dbTx) {
        if (t.order_number.toUpperCase() === String(params[params.length - 1]).toUpperCase() && t.status !== 'paid') {
          t.status = params[0];
        }
      }
      return [];
    }
    return [];
  }, { query: async () => [] });

  const callCb = (obj, hmac, extraQuery = {}) => gw.processPaymentGatewayCallback({
    sql: mockSql,
    provider: 'paymob',
    method: 'POST',
    query: { hmac, ...extraQuery },
    body: { type: 'TRANSACTION', obj },
    headers: {},
    settings: PAYMOB_LIVE_SETTINGS
  });

  // 1. Forged HMAC rejected
  const forged = await callCb(baseObj, '0'.repeat(128));
  assert.equal(forged.verified, false);
  assert.equal(forged.paid, false);
  assert.equal(dbOrders[0].payment_status, 'unpaid');

  // 2. Provider mismatch (?provider=kashier when store is Paymob) rejected
  const wrongProv = await gw.processPaymentGatewayCallback({
    sql: mockSql, provider: 'kashier', method: 'POST', query: {}, body: {}, headers: {}, settings: PAYMOB_LIVE_SETTINGS
  });
  assert.equal(wrongProv.verified, false);
  assert.equal(wrongProv.error, 'Provider mismatch');

  // 3. String "false" for success must NOT be treated as true!
  const strFalseObj = { ...baseObj, success: 'false', pending: 'false' };
  const strFalseRes = await callCb(strFalseObj, signPaymob(strFalseObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret));
  assert.equal(strFalseRes.paid, false);
  assert.equal(dbOrders[0].payment_status, 'unpaid');

  // 4. Wrong currency (USD instead of EGP) must NOT mark paid
  const usdObj = { ...baseObj, currency: 'USD' };
  const usdRes = await callCb(usdObj, signPaymob(usdObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret));
  assert.equal(usdRes.paid, false);

  // 5. Refunded / voided / error_occured must NOT mark paid
  for (const patch of [{ error_occured: true }, { is_refunded: true }, { is_voided: true }, { is_auth: true, is_capture: false }]) {
    const badObj = { ...baseObj, ...patch };
    const badRes = await callCb(badObj, signPaymob(badObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret));
    assert.equal(badRes.paid, false, `must reject ${JSON.stringify(patch)}`);
  }

  // 6. Unauthorized integration_id rejected
  const wrongIntObj = { ...baseObj, integration_id: 999999 };
  const wrongIntRes = await callCb(wrongIntObj, signPaymob(wrongIntObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret));
  assert.equal(wrongIntRes.verified, false);
  assert.equal(wrongIntRes.error, 'Integration ID mismatch');

  // 7. Order-Swap attack: valid HMAC from order A (order.id=9001), attacker changes unsigned merchant_order_id -> JOE-ORDER-B
  const swapObj = { ...baseObj, order: { id: 9001, merchant_order_id: 'JOE-ORDER-B' } };
  const swapRes = await callCb(swapObj, signPaymob(swapObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret));
  assert.equal(swapRes.verified, false);
  assert.equal(swapRes.error, 'Order binding mismatch');
  assert.equal(dbOrders[1].payment_status, 'unpaid');
  assert.ok(mon.alerts.some(a => a.source === 'paymentGateway.orderSwapAttempt'));

  // 8. Underpayment is blocked BEFORE flipping orders.payment_status (never momentarily 'paid')
  const underObj = { ...baseObj, amount_cents: 100 };
  const underRes = await callCb(underObj, signPaymob(underObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret));
  assert.equal(underRes.paid, false);
  assert.equal(underRes.error, 'Paid amount mismatch');
  assert.equal(dbOrders[0].payment_status, 'unpaid');

  // 9. Legitimate callback succeeds ONCE; duplicate callback returns alreadyPaid=true
  const validHmac = signPaymob(baseObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret);
  const ok1 = await callCb(baseObj, validHmac);
  assert.equal(ok1.verified, true);
  assert.equal(ok1.paid, true);
  assert.equal(ok1.alreadyPaid, false);
  assert.equal(dbOrders[0].payment_status, 'paid');
  assert.equal(dbTx[0].status, 'paid');

  const ok2 = await callCb(baseObj, validHmac);
  assert.equal(ok2.verified, true);
  assert.equal(ok2.paid, true);
  assert.equal(ok2.alreadyPaid, true);

  // 10. Status downgrade attack: late failed callback must NOT revert paid transaction
  const failAfterPaid = { ...baseObj, success: false, error_occured: true, id: 777009 };
  await callCb(failAfterPaid, signPaymob(failAfterPaid, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret));
  assert.equal(dbTx[0].status, 'paid', 'paid transaction must never be downgraded to failed');

  // 11. Transaction Replay attack: same paid gatewayTxnId=777001 reused on ORDER-B (order.id=9002) is blocked!
  const replayObj = { ...baseObj, order: { id: 9002, merchant_order_id: 'JOE-ORDER-B' } };
  const replayRes = await callCb(replayObj, signPaymob(replayObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret));
  assert.equal(replayRes.verified, false);
  assert.equal(replayRes.error, 'Transaction replay blocked');
  assert.equal(dbOrders[1].payment_status, 'unpaid');
});

test('api/store blocks InstaPay & COD & unconfigured wallet, protects gateway settings in updateStoreSettings, and supports safe retryOrderPayment', async () => {
  const mon = makeMon();
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon.mod });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon.mod,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon.mod,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/points.js': pointsLib,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => true },
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {} }
  });

  let savedSettings = { ...PAYMOB_LIVE_SETTINGS, payment_gateway_public_key: '', payment_gateway_secret_key: '', payment_gateway_hmac_secret: '' };
  const storeMock = {
    getStoreSettings: async () => savedSettings,
    updateStoreSettings: async (next) => { savedSettings = next; return { success: true }; }
  };
  const sqlMock = Object.assign(async () => [], { query: async () => [] });

  const baseOrder = {
    customer_name: 'أحمد',
    customer_phone: '01012345678',
    governorate: 'الدقهلية',
    city: 'المنصورة',
    address_details: 'شارع الجمهورية',
    items: [{ product: { id: 'p1', price: 500 }, quantity: 1 }],
    subtotal: 500,
    shipping_fee: 35,
    discount: 0,
    total: 535
  };

  // InstaPay permanently blocked
  await assert.rejects(
    execute({ headers: { host: 'www.joestore-eg.com' } }, { setHeader() {} }, { method: 'createOrder', args: [{ ...baseOrder, payment_method: 'instapay' }] }, { user: null, sql: sqlMock, store: storeMock }),
    err => err.status === 400
  );
  // COD blocked when allow_cod is false
  await assert.rejects(
    execute({ headers: { host: 'www.joestore-eg.com' } }, { setHeader() {} }, { method: 'createOrder', args: [{ ...baseOrder, payment_method: 'cod' }] }, { user: null, sql: sqlMock, store: storeMock }),
    err => err.status === 400
  );
  // Wallet blocked (no manual transfer fallback!) when Paymob keys are not configured
  await assert.rejects(
    execute({ headers: { host: 'www.joestore-eg.com' } }, { setHeader() {} }, { method: 'createOrder', args: [{ ...baseOrder, payment_method: 'vodafone_cash' }] }, { user: null, sql: sqlMock, store: storeMock }),
    err => err.status === 400
  );

  // Low-privilege 'products' admin CANNOT overwrite payment_gateway_mode or integration IDs via updateStoreSettings
  savedSettings = { ...PAYMOB_LIVE_SETTINGS };
  await execute(
    { headers: {} },
    { setHeader() {} },
    { method: 'updateStoreSettings', args: [{ payment_gateway_mode: 'test', payment_gateway_enable_instapay: true, payment_gateway_card_integration_id: '111' }] },
    { user: { id: 'staff-1', email: 's@example.com', role: 'admin', admin_permissions: ['products'] }, sql: sqlMock, store: storeMock }
  );
  assert.equal(savedSettings.payment_gateway_mode, 'live');
  assert.equal(savedSettings.payment_gateway_enable_instapay, false);
  assert.equal(savedSettings.payment_gateway_card_integration_id, '6117821');

  // retryOrderPayment rejects wrong phone/stranger (403)
  const retrySql = Object.assign(async (strings) => {
    if (/SELECT \* FROM orders/i.test(strings.join('?'))) {
      return [{ id: 'o-r1', order_number: 'JOE-RETRY1', customer_phone: '01012345678', customer_email: 'owner@example.com', status: 'pending', payment_status: 'unpaid', payment_method: 'credit_card', total: 535 }];
    }
    return [];
  }, { query: async () => [] });
  await assert.rejects(
    execute({ headers: {} }, { setHeader() {} }, { method: 'retryOrderPayment', args: ['JOE-RETRY1', '01199998888', 'credit_card'] }, { user: null, sql: retrySql, store: storeMock }),
    err => err.status === 403
  );
});

test('PaymentGatewaySettingsCard & server savePaymentGatewayConfig agree on field names and reject invalid integration IDs / mode mismatch', async () => {
  const cardSrc = fs.readFileSync(new URL('../src/pages/admin/PaymentGatewaySettingsCard.tsx', import.meta.url), 'utf8');
  assert.match(cardSrc, /card_integration_id:\s*cardIntegrationId\.trim\(\)/);
  assert.match(cardSrc, /wallet_integration_id:\s*walletIntegrationId\.trim\(\)/);
  assert.doesNotMatch(cardSrc, /payment_gateway_card_integration_id:\s*cardIntegrationId/);

  const checkoutSrc = fs.readFileSync(new URL('../src/pages/Checkout.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(checkoutSrc, /value="instapay"/);
  assert.doesNotMatch(checkoutSrc, /receiptImage/);
  assert.match(checkoutSrc, /submittingRef\.current/);
  assert.match(checkoutSrc, /joe_checkout_attempt_map/);
  assert.match(checkoutSrc, /checkout-payment-test-no-pay/);
  assert.match(checkoutSrc, /settings\.deposit_settings\?\.allow_cod === true/);

  const depositCardSrc = fs.readFileSync(new URL('../src/pages/admin/DepositSettingsCard.tsx', import.meta.url), 'utf8');
  assert.match(depositCardSrc, /admin-test-no-payment-toggle/);
  assert.doesNotMatch(depositCardSrc, /allow_cod:\s*false/);
});

test('Test no-payment mode (deposit_settings.allow_cod) is restricted to settings/overview/owner admins and strictly gates COD orders', async () => {
  const mon = makeMon();
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon.mod });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon.mod,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon.mod,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/points.js': pointsLib,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => true },
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {} }
  });

  let savedSettings = { deposit_settings: { mode: 'fixed', fixed_amount: 50, allow_cod: false } };
  const storeMock = {
    getStoreSettings: async () => savedSettings,
    updateStoreSettings: async (next) => { savedSettings = next; return { success: true }; }
  };
  const sqlMock = Object.assign(async () => [], { query: async () => [] });

  // Low-privilege 'products' staff (role='customer' with scoped permissions) CANNOT enable allow_cod
  await execute(
    { headers: {} },
    { setHeader() {} },
    { method: 'updateStoreSettings', args: [{ deposit_settings: { allow_cod: true } }] },
    { user: { id: 'staff-p', email: 'p@example.com', role: 'customer', admin_permissions: ['products'] }, sql: sqlMock, store: storeMock }
  );
  assert.equal(savedSettings.deposit_settings.allow_cod, false);

  // Scoped 'settings' admin CAN enable allow_cod and preserve existing deposit fields
  await execute(
    { headers: {} },
    { setHeader() {} },
    { method: 'updateStoreSettings', args: [{ deposit_settings: { allow_cod: true } }] },
    { user: { id: 'adm-s', email: 's@example.com', role: 'customer', admin_permissions: ['settings'] }, sql: sqlMock, store: storeMock }
  );
  assert.equal(savedSettings.deposit_settings.allow_cod, true);
  assert.equal(savedSettings.deposit_settings.fixed_amount, 50);

  // createOrder accepts COD when allow_cod is true
  const testOrder = {
    customer_name: 'اختبار',
    customer_phone: '01012345678',
    governorate: 'الدقهلية',
    city: 'المنصورة',
    address_details: 'شارع الجمهورية',
    items: [{ product: { id: 'p1', price: 300 }, quantity: 1 }],
    subtotal: 300,
    shipping_fee: 35,
    discount: 0,
    total: 335,
    payment_method: 'cod',
    payment_scope: 'full',
    deposit_amount: 0,
    remaining_amount: 335
  };
  const okRes = await execute(
    { headers: { host: 'www.joestore-eg.com' } },
    { setHeader() {} },
    { method: 'createOrder', args: [testOrder] },
    { user: null, sql: sqlMock, store: storeMock }
  );
  assert.equal(okRes.success, true);

  // Turning allow_cod back OFF immediately blocks COD again with 400
  await execute(
    { headers: {} },
    { setHeader() {} },
    { method: 'updateStoreSettings', args: [{ deposit_settings: { allow_cod: false } }] },
    { user: { id: 'adm-s', email: 's@example.com', role: 'customer', admin_permissions: ['settings'] }, sql: sqlMock, store: storeMock }
  );
  assert.equal(savedSettings.deposit_settings.allow_cod, false);
  await assert.rejects(
    execute(
      { headers: { host: 'www.joestore-eg.com' } },
      { setHeader() {} },
      { method: 'createOrder', args: [testOrder] },
      { user: null, sql: sqlMock, store: storeMock }
    ),
    err => err.status === 400
  );
});

test('Deferred Paymob flow: createOrder skips saveOrder/WhatsApp/ERP, GET materializes fast without WhatsApp, and POST sends notifications once', async () => {
  const mon = makeMon();
  const waSent = [];
  const fakeCrm = {
    ...compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon.mod }),
    dispatchWhatsAppViaCrm: async (_sql, payload) => {
      waSent.push(payload.type);
      return { success: true };
    }
  };
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': fakeCrm,
    './monitoring.js': mon.mod,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });

  let saveOrderCalls = 0;
  let erpCalls = 0;
  const pendingRows = [];
  const orderRows = [];
  const txRows = [];

  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    id: 'pi_def_1',
    intention_order_id: 777888,
    client_secret: 'cs_def_secret'
  }), { status: 201, headers: { 'Content-Type': 'application/json' } });

  try {
    const { execute } = compile('api/store.ts', {
      '../server/store.js': { neonDb: {}, mapRowToOrder: r => r, logAudit: async () => {} },
      '../server/whatsappCrm.js': fakeCrm,
      '../server/paymentGateway.js': gw,
      '../server/monitoring.js': mon.mod,
      '../server/pricing.js': pricing,
      '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
      '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
      '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
      '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
      '../lib/access.js': access,
      '../lib/points.js': pointsLib,
      '../src/utils/deliveryAddress.js': address,
      '../server/orderWrites.js': { saveOrder: async () => { saveOrderCalls++; return true; }, cancelOrder: async () => true },
      '../lib/totp.js': totp,
      '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {} }
    });

    const sql = Object.assign(async (strings, ...params) => {
      const q = strings.join('?');
      if (/FROM products WHERE id = ANY/i.test(q)) {
        return [{ id: 'p-def', price: 350, stock_quantity: 5, is_active: true }];
      }
      if (/INSERT INTO pending_checkouts/i.test(q)) {
        const row = {
          id: params[0],
          order_id: params[1],
          order_number: params[2],
          idempotency_key: params[3],
          customer_id: params[4],
          customer_phone: params[5],
          customer_email: params[6],
          payment_method: params[7],
          payment_scope: params[8],
          deposit_amount: Number(params[9]),
          total: Number(params[10]),
          order_payload: JSON.parse(params[11]),
          status: 'pending',
          notifications_sent: false
        };
        pendingRows.push(row);
        return [{ id: row.id }];
      }
      if (/SELECT \* FROM pending_checkouts[\s\S]*idempotency_key/i.test(q)) {
        return pendingRows.filter(r => r.idempotency_key === params[0]);
      }
      if (/FROM pending_checkouts[\s\S]*upper\(order_number\)/i.test(q) && !/UPDATE/i.test(q)) {
        return pendingRows.filter(r => r.order_number.toUpperCase() === String(params[0]).toUpperCase());
      }
      if (/UPDATE pending_checkouts[\s\S]*SET notifications_sent = true/i.test(q)) {
        const hit = pendingRows.find(r => (r.id === params[0] || r.order_number.toUpperCase() === String(params[0]).toUpperCase()) && !r.notifications_sent);
        if (!hit) return [];
        hit.notifications_sent = true;
        return [{ ...hit }];
      }
      if (/UPDATE pending_checkouts[\s\S]*SET status = 'paid'/i.test(q)) {
        const hit = pendingRows.find(r => r.id === params[1]);
        if (hit) hit.status = 'paid';
        return [];
      }
      if (/UPDATE pending_checkouts[\s\S]*SET status = 'failed'/i.test(q)) {
        const hit = pendingRows.find(r => r.id === params[1] || r.order_number.toUpperCase() === String(params[1]).toUpperCase());
        if (hit && hit.status !== 'paid') hit.status = 'failed';
        return [];
      }
      if (/SELECT id, order_number, status, payment_status, total, notes[\s\S]*FROM orders/i.test(q)) {
        return orderRows.filter(o => o.order_number.toUpperCase() === String(params[0]).toUpperCase());
      }
      if (/FROM payment_transactions[\s\S]*intention_order_id/i.test(q)) {
        return txRows.filter(t => t.intention_order_id === String(params[0]));
      }
      if (/INSERT INTO payment_transactions[\s\S]*'creating'/i.test(q)) {
        const row = { id: params[0], order_number: params[2], provider: params[3], payment_method: params[4], status: 'creating', intention_order_id: null };
        txRows.push(row);
        return [{ id: row.id }];
      }
      if (/UPDATE payment_transactions[\s\S]*SET status = 'pending'/i.test(q)) {
        const hit = txRows.find(t => t.id === params[4]);
        if (hit) { hit.status = 'pending'; hit.intention_order_id = params[1]; hit.checkout_url = params[2]; }
        return [];
      }
      return [];
    }, { query: async () => [] });

    const deferredSettings = {
      ...PAYMOB_LIVE_SETTINGS,
      deposit_settings: { mode: 'fixed', fixed_amount: 5, allow_cod: false },
      whatsapp_automation_url: 'https://crm.example.com',
      whatsapp_automation_email: 'crm@example.com',
      whatsapp_automation_pass: 'secret',
      admin_alert_whatsapp_number: '01554826209',
      whatsapp_auto_triggers: { admin_new_order: true, payment_verified: true, order_confirmed: true }
    };

    const res = await execute(
      { headers: { host: 'www.joestore-eg.com' } },
      { setHeader() {} },
      {
        method: 'createOrder',
        args: [{
          idempotency_key: 'idem-deferred-01',
          customer_name: 'عميل تجربة',
          customer_phone: '01012345678',
          governorate: 'الدقهلية',
          city: 'المنصورة',
          address_details: 'شارع الجيش',
          items: [{ product: { id: 'p-def', name_ar: 'شاحن', price: 350 }, quantity: 1 }],
          subtotal: 350,
          shipping_fee: 35,
          discount: 0,
          total: 385,
          payment_method: 'vodafone_cash',
          payment_scope: 'deposit',
          deposit_amount: 5
        }]
      },
      { user: null, sql, store: { getStoreSettings: async () => deferredSettings }, notifySahlErp: async () => { erpCalls++; } }
    );

    assert.equal(res.success, true);
    assert.equal(res.deferred, true);
    assert.match(res.checkout_url, /^https:\/\/accept\.paymob\.com\/unifiedcheckout\//);
    assert.equal(saveOrderCalls, 0, 'createOrder must NOT create order row before Paymob confirms payment');
    assert.equal(waSent.length, 0, 'createOrder must NOT wait for WhatsApp before redirecting to Paymob');
    assert.equal(erpCalls, 0, 'createOrder must NOT notify ERP before Paymob confirms payment');
    assert.equal(pendingRows.length, 1);

    const ordNum = pendingRows[0].order_number;
    const paidObj = {
      amount_cents: 500,
      created_at: '2026-12-21T23:00:00Z',
      currency: 'EGP',
      error_occured: false,
      has_parent_transaction: false,
      id: 991122,
      integration_id: 6117820,
      is_3d_secure: false,
      is_auth: false,
      is_capture: false,
      is_refunded: false,
      is_standalone_payment: true,
      is_voided: false,
      order: { id: 777888, merchant_order_id: ordNum },
      owner: 1,
      pending: false,
      source_data: { pan: '9252', sub_type: 'wallet', type: 'wallet' },
      success: true
    };
    const hmac = signPaymob(paidObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret);

    let materializedCount = 0;
    const savePaidMock = async (_sql, snap, pStatus, txnId) => {
      materializedCount++;
      const row = { ...snap, payment_status: pStatus, status: 'confirmed', payment_reference: txnId };
      orderRows.push(row);
      return { status: 'inserted', orderRow: row };
    };

    // 1. Failed callback does NOT materialize order or deduct stock or send WhatsApp
    const failObj = { ...paidObj, success: false, id: 991120 };
    const failRes = await gw.processPaymentGatewayCallback({
      sql, provider: 'paymob', method: 'POST',
      query: { hmac: signPaymob(failObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret) },
      body: { type: 'TRANSACTION', obj: failObj },
      headers: {}, settings: deferredSettings,
      savePaidOrderFromCheckout: savePaidMock
    });
    assert.equal(failRes.paid, false);
    assert.equal(materializedCount, 0);
    assert.equal(waSent.length, 0);
    assert.equal(pendingRows[0].status, 'failed');

    // 2. Underpaid callback does NOT materialize order
    const underObj = { ...paidObj, amount_cents: 100, id: 991121 };
    const underRes = await gw.processPaymentGatewayCallback({
      sql, provider: 'paymob', method: 'POST',
      query: { hmac: signPaymob(underObj, PAYMOB_LIVE_SETTINGS.payment_gateway_hmac_secret) },
      body: { type: 'TRANSACTION', obj: underObj },
      headers: {}, settings: deferredSettings,
      savePaidOrderFromCheckout: savePaidMock
    });
    assert.equal(underRes.paid, false);
    assert.equal(materializedCount, 0);

    // 3. GET redirect arrives FIRST -> materializes order immediately, skips slow WhatsApp so browser redirects fast!
    const getRes = await gw.processPaymentGatewayCallback({
      sql, provider: 'paymob', method: 'GET',
      query: {
        hmac,
        amount_cents: '500', created_at: paidObj.created_at, currency: 'EGP', error_occured: 'false',
        has_parent_transaction: 'false', id: '991122', integration_id: '6117820', is_3d_secure: 'false',
        is_auth: 'false', is_capture: 'false', is_refunded: 'false', is_standalone_payment: 'true',
        is_voided: 'false', order: '777888', merchant_order_id: ordNum, owner: '1', pending: 'false',
        'source_data.pan': '9252', 'source_data.sub_type': 'wallet', 'source_data.type': 'wallet', success: 'true'
      },
      body: {}, headers: {}, settings: deferredSettings,
      savePaidOrderFromCheckout: savePaidMock
    });
    assert.equal(getRes.paid, true);
    assert.equal(getRes.deferredFromGet, true);
    assert.equal(materializedCount, 1);
    assert.equal(orderRows[0].payment_status, 'deposit_paid');
    assert.equal(waSent.length, 0, 'GET redirect must NOT block waiting for WhatsApp');

    // 4. POST webhook arrives SECOND -> does NOT duplicate order, claims notifications_sent, fires WhatsApp ONCE!
    const postRes = await gw.processPaymentGatewayCallback({
      sql, provider: 'paymob', method: 'POST',
      query: { hmac }, body: { type: 'TRANSACTION', obj: paidObj },
      headers: {}, settings: deferredSettings,
      savePaidOrderFromCheckout: savePaidMock
    });
    assert.equal(postRes.paid, true);
    assert.equal(postRes.shouldNotifyPostPayment, true);
    assert.equal(materializedCount, 1);
    assert.deepEqual(waSent.sort(), ['admin_new_order', 'order_confirmed', 'payment_verified']);

    // 5. Duplicate POST webhook -> does NOT re-send WhatsApp
    waSent.length = 0;
    const dupPostRes = await gw.processPaymentGatewayCallback({
      sql, provider: 'paymob', method: 'POST',
      query: { hmac }, body: { type: 'TRANSACTION', obj: paidObj },
      headers: {}, settings: deferredSettings,
      savePaidOrderFromCheckout: savePaidMock
    });
    assert.equal(dupPostRes.alreadyPaid, true);
    assert.equal(waSent.length, 0);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('paymentAttempts parses failure/success/abandoned telemetry, masks PAN to last 4, groups attempts, and api/store enforces ACL', async () => {
  const attemptsMod = compile('server/paymentAttempts.ts');
  const nowMs = Date.parse('2026-12-22T01:00:00.000Z');

  // 1. Card 401 Invalid credentials + full PAN masked to last 4 digits
  const card401 = attemptsMod.parsePaymentTransactionRow({
    id: 'tx-c1',
    order_number: 'JOE-CARD401',
    provider: 'paymob',
    payment_method: 'credit_card',
    amount: 36,
    currency: 'EGP',
    status: 'failed',
    intention_order_id: '682815391',
    gateway_txn_id: '599674397',
    created_at: '2026-12-22T00:50:00.000Z',
    updated_at: '2026-12-22T00:51:15.000Z',
    raw_payload: {
      type: 'TRANSACTION',
      issuer_bank: 'CIB',
      obj: {
        id: 599674397,
        integration_id: 6117821,
        is_3d_secure: false,
        currency: 'EGP',
        source_data: { type: 'card', sub_type: 'MasterCard', pan: '5123456789013680' },
        data: {
          status_code: 401,
          txn_response_code: '',
          acq_response_code: '-',
          json: { error: { cause: 'INVALID_REQUEST', explanation: 'Invalid credentials.' } }
        }
      }
    }
  }, nowMs);
  assert.equal(card401.effective_status, 'failed');
  assert.equal(card401.source_last4, '3680');
  assert.equal(card401.http_status_code, 401);
  assert.equal(card401.txn_response_code, null);
  assert.equal(card401.error_cause, 'INVALID_REQUEST');
  assert.equal(card401.gateway_message, 'Invalid credentials.');
  assert.equal(card401.issuer_bank, 'CIB');
  assert.equal(card401.is_3d_secure, false);
  assert.equal(card401.duration_seconds, 75);
  assert.match(card401.friendly_reason_ar, /401/);

  // 2. Wallet 1056 PIN & 583 Limits Issues & empty status_code does NOT coerce to 0
  const pinFail = attemptsMod.parsePaymentTransactionRow({
    id: 'tx-w1',
    order_number: 'JOE-WFAIL',
    payment_method: 'vodafone_cash',
    amount: 35,
    status: 'failed',
    created_at: '2026-12-22T00:40:00.000Z',
    updated_at: '2026-12-22T00:40:42.000Z',
    raw_payload: {
      type: 'TRANSACTION',
      obj: {
        id: 599100,
        integration_id: 6117820,
        data: { status_code: '', txn_response_code: '1056', message: 'الرقم السري خطأ', wallet_issuer: 'VODAFONE' }
      }
    }
  }, nowMs);
  assert.equal(pinFail.http_status_code, null);
  assert.equal(pinFail.wallet_issuer, 'VODAFONE');
  assert.match(pinFail.friendly_reason_ar, /PIN/);

  const limitReason = attemptsMod.buildFriendlyPaymentReasonAr({
    status: 'failed', hasWebhook: true, txnResponseCode: '583', gatewayMessage: 'Limits Issues',
    httpStatusCode: null, errorCause: null, walletIssuer: 'VODAFONE', issuerBank: null, integrationId: '6117820'
  });
  assert.match(limitReason, /Limits Issues|5 ج\.م/);

  // 3. Pending > 15m without webhook becomes 'abandoned'
  const abandoned = attemptsMod.parsePaymentTransactionRow({
    id: 'tx-ab',
    order_number: 'JOE-ABND',
    payment_method: 'credit_card',
    amount: 5,
    status: 'pending',
    created_at: '2026-12-22T00:30:00.000Z',
    updated_at: '2026-12-22T00:30:00.000Z',
    raw_payload: { payment_methods: [{ integration_id: 6117821 }] }
  }, nowMs);
  assert.equal(abandoned.effective_status, 'abandoned');
  assert.equal(abandoned.has_webhook, false);

  // 4. getAdminPaymentAttempts joins pending_checkouts + orders + multiple attempts
  const sqlMock = {
    query: async (q) => {
      if (/FROM orders\b/i.test(q)) {
        return [
          {
            id: 'ord-1', order_number: 'JOE-PAID1', customer_name: 'أحمد علي', customer_phone: '01099998888',
            governorate: 'الدقهلية', address: 'المنصورة', total: 385, payment_method: 'vodafone_cash',
            payment_status: 'deposit_paid', status: 'confirmed',
            notes: JSON.stringify({ __joeDelivery: 1, delivery: { city: 'المنصورة', payment_scope: 'deposit', deposit_amount: 5 } }),
            items: [{ product: { name_ar: 'باور بانك', price: 350 }, quantity: 1 }],
            created_at: new Date(nowMs - 30_000).toISOString(), updated_at: new Date(nowMs - 30_000).toISOString()
          }
        ];
      }
      if (/FROM pending_checkouts\b/i.test(q)) {
        return [
          {
            id: 'pchk-1', order_number: 'JOE-PENDFAIL', customer_phone: '01012345678',
            payment_method: 'credit_card', payment_scope: 'deposit', deposit_amount: 5, total: 385,
            status: 'failed', created_at: new Date(nowMs - 360_000).toISOString(),
            updated_at: new Date(nowMs - 240_000).toISOString(),
            order_payload: { customer_name: 'عميل تجربة', governorate: 'الدقهلية', city: 'المنصورة', items: [{ product: { name_ar: 'شاحن', price: 350 }, quantity: 1 }] }
          }
        ];
      }
      if (/FROM payment_transactions\b/i.test(q)) {
        return [
          {
            id: 'tx-p1', order_number: 'JOE-PAID1', payment_method: 'vodafone_cash', amount: 5, status: 'paid',
            gateway_txn_id: '599736638', intention_order_id: '682880001',
            created_at: new Date(nowMs - 90_000).toISOString(),
            updated_at: new Date(nowMs - 30_000).toISOString(),
            raw_payload: { type: 'TRANSACTION', obj: { id: 599736638, integration_id: 6117820, data: { txn_response_code: '200', message: 'Transaction has been completed successfully.' } } }
          },
          {
            id: 'tx-f1', order_number: 'JOE-PENDFAIL', payment_method: 'credit_card', amount: 5, status: 'failed',
            gateway_txn_id: '599738103', intention_order_id: '682885738',
            created_at: new Date(nowMs - 300_000).toISOString(),
            updated_at: new Date(nowMs - 240_000).toISOString(),
            raw_payload: { type: 'TRANSACTION', issuer_bank: 'BANQUE DU CAIRE', obj: { id: 599738103, integration_id: 6117821, data: { status_code: 401, json: { error: { explanation: 'Invalid credentials.', cause: 'INVALID_REQUEST' } } } } }
          },
          {
            id: 'tx-f0', order_number: 'JOE-PENDFAIL', payment_method: 'vodafone_cash', amount: 5, status: 'failed',
            created_at: new Date(nowMs - 360_000).toISOString(),
            updated_at: new Date(nowMs - 320_000).toISOString(),
            raw_payload: { type: 'TRANSACTION', obj: { id: 599738100, integration_id: 6117820, data: { txn_response_code: '583', message: 'Limits Issues' } } }
          }
        ];
      }
      return [];
    }
  };

  const allRes = await attemptsMod.getAdminPaymentAttempts(sqlMock, { status: 'all', search: '' });
  assert.equal(allRes.summary.total, 2);
  assert.equal(allRes.summary.paid, 1);
  assert.equal(allRes.summary.failed, 1);
  assert.equal(allRes.summary.avg_paid_duration_seconds, 60);

  const failedGroup = allRes.groups.find(g => g.order_number === 'JOE-PENDFAIL');
  assert.ok(failedGroup);
  assert.equal(failedGroup.in_orders, false);
  assert.equal(failedGroup.source, 'pending_checkouts');
  assert.equal(failedGroup.attempt_count, 2);
  assert.equal(failedGroup.customer_name, 'عميل تجربة');
  assert.equal(failedGroup.total_duration_seconds, 120);

  const searchRes = await attemptsMod.getAdminPaymentAttempts(sqlMock, { status: 'all', search: '599736638' });
  assert.equal(searchRes.groups.length, 1);
  assert.equal(searchRes.groups[0].order_number, 'JOE-PAID1');
  assert.equal(searchRes.groups[0].in_orders, true);

  // 5. api/store ACL rejects anonymous, customer, and products-only admin; allows orders admin
  const mon = makeMon();
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon.mod });
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon.mod,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon.mod,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/points.js': pointsLib,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => true },
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {} }
  });

  const depsBase = {
    sql: sqlMock,
    store: {},
    getAdminPaymentAttempts: (s, p) => attemptsMod.getAdminPaymentAttempts(s, p)
  };
  await assert.rejects(
    execute({ headers: {} }, { setHeader() {} }, { method: 'getAdminPaymentAttempts', args: [{}] }, { ...depsBase, user: null }),
    err => err.status === 403
  );
  await assert.rejects(
    execute({ headers: {} }, { setHeader() {} }, { method: 'getAdminPaymentAttempts', args: [{}] }, { ...depsBase, user: { id: 'c1', role: 'customer' } }),
    err => err.status === 403
  );
  await assert.rejects(
    execute({ headers: {} }, { setHeader() {} }, { method: 'getAdminPaymentAttempts', args: [{}] }, { ...depsBase, user: { id: 's1', role: 'customer', admin_permissions: ['products'] } }),
    err => err.status === 403
  );
  const okAdmin = await execute(
    { headers: {} },
    { setHeader() {} },
    { method: 'getAdminPaymentAttempts', args: [{ status: 'failed' }] },
    { ...depsBase, user: { id: 's2', role: 'customer', admin_permissions: ['orders'] } }
  );
  assert.equal(okAdmin.groups.length, 1);
  assert.equal(okAdmin.groups[0].order_number, 'JOE-PENDFAIL');

  // 6. AdminDashboard wires PaymentAttemptsPanel inside the Orders tab
  const adminSrc = fs.readFileSync(new URL('../src/pages/admin/AdminDashboard.tsx', import.meta.url), 'utf8');
  assert.match(adminSrc, /PaymentAttemptsPanel/);
  assert.match(adminSrc, /ordersSubView/);
});
