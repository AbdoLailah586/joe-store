import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
import * as access from '../lib/access.js';
import * as totp from '../lib/totp.js';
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
const whatsappCrm = compile('server/whatsappCrm.ts', {
  '../src/utils/deliveryAddress.js': address,
  './monitoring.js': { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} }
});

test('pricing rejects SVG XSS uploads and enforces server shipping and coupon math', () => {
  const svgXss = 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9ImFsZXJ0KDEpIj48L3N2Zz4=';
  assert.equal(pricing.sanitizeUploadedImage(svgXss), undefined);
  assert.equal(pricing.sanitizeUploadedImage('http://insecure.example/a.png'), undefined);
  assert.equal(
    pricing.sanitizeUploadedImage('data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='),
    'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA='
  );

  // Free shipping kicks in at threshold, governorate tariff applies otherwise
  assert.equal(pricing.calculateServerShippingFee({ subtotal: 2500, governorate: 'القاهرة' }), 0);
  assert.equal(
    pricing.calculateServerShippingFee({ subtotal: 1000, governorate: 'القاهرة', settings: { free_shipping_threshold: 2500, shipping_fee_default: 35 } }),
    55
  );

  // Coupon discount cannot be forged without valid active coupon
  const forged = pricing.validateAndComputeCouponDiscount({
    subtotal: 3000,
    clientDiscount: 2999,
    settings: { coupons: [] }
  });
  assert.equal(forged.discount, 0);
  assert.ok(forged.error);

  const valid = pricing.validateAndComputeCouponDiscount({
    subtotal: 3000,
    couponCode: 'JOE10',
    phone: '01012345678',
    settings: {
      coupons: [{ id: 'c1', code: 'JOE10', discount_type: 'percentage', discount_value: 10, max_discount_amount: 200, is_active: true, used_by: [] }]
    }
  });
  assert.equal(valid.discount, 200);
  assert.equal(valid.couponCode, 'JOE10');
});

test('createOrder overrides client-tampered prices (3000 -> 1) and enforces idempotency replay', async () => {
  const savedOrders = [];
  const alerts = [];
  let dupHit = null;
  const mon = {
    fetchWithTimeout: fetch,
    logStructured() {},
    recordOperationalAlert: async (_sql, p) => { alerts.push(p); }
  };
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const { execute } = compile('api/store.ts', {
    '../server/store.js': {
      neonDb: {},
      mapRowToOrder: r => r,
      logAudit: async () => {}
    },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': {
      saveOrder: async (_sql, order) => { savedOrders.push(order); return true; },
      cancelOrder: async () => ({ success: true })
    },
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {}, endSession: async () => {}, endAllSessions: async () => {} }
  });

  const sql = Object.assign(
    async (strings, ...params) => {
      const q = strings.join('?');
      if (/FROM orders[\s\S]*WHERE idempotency_key/i.test(q)) {
        return dupHit ? [dupHit] : [];
      }
      if (/FROM products WHERE id = ANY/i.test(q)) {
        return [{ id: 'jacket-3k', name_ar: 'جاكيت شتوي', price: 3000, stock_quantity: 5, is_active: true, images: ['/product-placeholder.svg'], brand: 'JOE' }];
      }
      return [];
    },
    { query: async () => [] }
  );

  const store = {
    getStoreSettings: async () => ({
      store_name_ar: 'جو ستور',
      free_shipping_threshold: 2500,
      shipping_fee_default: 35,
      coupons: [],
      deposit_settings: { allow_cod: true }
    }),
    updateStoreSettings: async () => ({ success: true })
  };

  // 1) Client tempers item price (3000 -> 1): server rejects mismatched price
  await assert.rejects(
    execute(
      { headers: {} },
      { setHeader() {} },
      {
        method: 'createOrder',
        args: [{
          idempotency_key: 'idem-tamper-block',
          customer_name: 'عميل تجربة',
          customer_phone: '01012345678',
          governorate: 'الدقهلية',
          city: 'المنصورة',
          street: 'الجامعة',
          address_details: 'المنصورة - حي الجامعة - شارع 10',
          payment_method: 'cod',
          subtotal: 1,
          shipping_fee: 0,
          discount: 0,
          total: 1,
          items: [{ product: { id: 'jacket-3k', price: 1 }, quantity: 1 }]
        }]
      },
      { user: { id: 'usr-1', email: 'buyer@example.com', role: 'customer', name: 'Buyer' }, sql, store }
    ),
    e => e.status === 400
  );

  // 2) Client sends genuine DB item price/subtotal (3000) but tampers discount=2999 & total=1:
  // Server MUST reject or override invalid unverified discount back to 0 and total to 3000!
  await assert.rejects(
    execute(
      { headers: {} },
      { setHeader() {} },
      {
        method: 'createOrder',
        args: [{
          idempotency_key: 'idem-discount-block',
          customer_name: 'عميل تجربة',
          customer_phone: '01012345678',
          governorate: 'الدقهلية',
          city: 'المنصورة',
          street: 'الجامعة',
          address_details: 'المنصورة - حي الجامعة - شارع 10',
          payment_method: 'cod',
          subtotal: 3000,
          shipping_fee: 0,
          discount: 2999,
          total: 1,
          items: [{ product: { id: 'jacket-3k', price: 3000 }, quantity: 1 }]
        }]
      },
      { user: { id: 'usr-1', email: 'buyer@example.com', role: 'customer', name: 'Buyer' }, sql, store }
    ),
    e => e.status === 400
  );

  // 3) Tampered shipping fee is also rejected with HTTP 400
  await assert.rejects(
    execute(
      { headers: {} },
      { setHeader() {} },
      {
        method: 'createOrder',
        args: [{
          idempotency_key: 'idem-ship-tamper',
          customer_name: 'عميل تجربة',
          customer_phone: '01012345678',
          governorate: 'الدقهلية',
          city: 'المنصورة',
          street: 'الجامعة',
          address_details: 'المنصورة - حي الجامعة - شارع 10',
          payment_method: 'cod',
          subtotal: 3000,
          shipping_fee: 99,
          discount: 0,
          total: 3099,
          items: [{ product: { id: 'jacket-3k', price: 3000 }, quantity: 1 }]
        }]
      },
      { user: { id: 'usr-1', email: 'buyer@example.com', role: 'customer', name: 'Buyer' }, sql, store }
    ),
    e => e.status === 400
  );

  // 4) Tampered final total (3000 -> 1) is also rejected cleanly before persistence
  await assert.rejects(
    execute(
      { headers: {} },
      { setHeader() {} },
      {
        method: 'createOrder',
        args: [{
          idempotency_key: 'idem-total-tamper',
          customer_name: 'عميل تجربة',
          customer_phone: '01012345678',
          governorate: 'الدقهلية',
          city: 'المنصورة',
          street: 'الجامعة',
          address_details: 'المنصورة - حي الجامعة - شارع 10',
          payment_method: 'cod',
          subtotal: 3000,
          shipping_fee: 0,
          discount: 0,
          total: 1,
          items: [{ product: { id: 'jacket-3k', price: 3000 }, quantity: 1 }]
        }]
      },
      { user: { id: 'usr-1', email: 'buyer@example.com', role: 'customer', name: 'Buyer' }, sql, store }
    ),
    e => e.status === 400
  );

  // 5) Genuine checkout succeeds with authoritative 3000 EGP total and replays idempotently
  const res1 = await execute(
    { headers: {} },
    { setHeader() {} },
    {
      method: 'createOrder',
      args: [{
        idempotency_key: 'idem-checkout-99',
        customer_name: 'عميل تجربة',
        customer_phone: '01012345678',
        governorate: 'الدقهلية',
        city: 'المنصورة',
        street: 'الجامعة',
        address_details: 'المنصورة - حي الجامعة - شارع 10',
        payment_method: 'cod',
        subtotal: 3000,
        shipping_fee: 0,
        discount: 0,
        total: 3000,
        items: [{ product: { id: 'jacket-3k', price: 3000 }, quantity: 1 }]
      }]
    },
    { user: { id: 'usr-1', email: 'buyer@example.com', role: 'customer', name: 'Buyer' }, sql, store }
  );

  assert.equal(res1.success, true);
  assert.equal(res1.subtotal, 3000);
  assert.equal(res1.total, 3000);
  assert.equal(savedOrders.length, 1);
  assert.equal(savedOrders[0].total, 3000);
  assert.equal(savedOrders[0].items[0].product.price, 3000);

  // Double-click replay with same idempotency_key returns existing order without writing again
  dupHit = {
    id: savedOrders[0].id,
    order_number: savedOrders[0].order_number,
    invoice_number: savedOrders[0].invoice_number,
    customer_email: 'buyer@example.com',
    customer_phone: '01012345678',
    subtotal: 3000,
    discount: 0,
    shipping_fee: 0,
    total: 3000,
    payment_method: 'cod'
  };
  const replay = await execute(
    { headers: {} },
    { setHeader() {} },
    {
      method: 'createOrder',
      args: [{ idempotency_key: 'idem-checkout-99', customer_name: 'عميل تجربة', customer_phone: '01012345678', governorate: 'الدقهلية', city: 'المنصورة', street: 'الجامعة', address_details: 'المنصورة - حي الجامعة', payment_method: 'cod', items: [{ product: { id: 'jacket-3k', price: 1 }, quantity: 1 }] }]
    },
    { user: { id: 'usr-1', email: 'buyer@example.com', role: 'customer', name: 'Buyer' }, sql, store }
  );
  assert.equal(replay.duplicate, true);
  assert.equal(replay.order_number, savedOrders[0].order_number);
  assert.equal(savedOrders.length, 1, 'duplicate click must not create a second order');

  // Another user attempting to replay same idempotency key is blocked with 409
  await assert.rejects(
    execute(
      { headers: {} },
      { setHeader() {} },
      {
        method: 'createOrder',
        args: [{ idempotency_key: 'idem-checkout-99', customer_name: 'مهاجم', customer_phone: '01999999999', governorate: 'القاهرة', city: 'القاهرة', street: 'x', address_details: 'addr', payment_method: 'cod', items: [{ product: { id: 'jacket-3k', price: 3000 }, quantity: 1 }] }]
      },
      { user: { id: 'usr-other', email: 'attacker@example.com', role: 'customer', name: 'Attacker' }, sql, store }
    ),
    e => e.status === 409
  );
});

test('paymentGateway flags underpayment mismatch and orphan payment alerts', async () => {
  const { createHmac } = await import('node:crypto');
  const alerts = [];
  const queries = [];
  const mon = {
    fetchWithTimeout: fetch,
    logStructured() {},
    recordOperationalAlert: async (_sql, p) => { alerts.push(p); }
  };
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });

  const signWebhook = (dataObj, secret = 'k-test') => {
    const parts = dataObj.signatureKeys.slice().sort().map(k => `${k}=${dataObj[k] ?? ''}`).join('&');
    return createHmac('sha256', secret).update(parts).digest('hex');
  };

  // 1. Orphan payment (no order matches orderNumber -> critical alert recorded!)
  const orphanSql = Object.assign(async (strings) => {
    queries.push(strings.join('?'));
    return [];
  }, { query: async () => [] });

  const orphanData = {
    merchantOrderId: 'JOE-MISSING',
    transactionId: 'TXN-99',
    status: 'SUCCESS',
    amount: 3000,
    currency: 'EGP',
    signatureKeys: ['amount', 'currency', 'merchantOrderId', 'status', 'transactionId']
  };
  const orphanRes = await gw.processPaymentGatewayCallback({
    method: 'POST',
    sql: orphanSql,
    settings: { payment_gateway_provider: 'kashier', payment_gateway_api_key: 'k-test' },
    query: {},
    body: { data: orphanData },
    headers: { 'x-kashier-signature': signWebhook(orphanData) }
  });
  assert.equal(orphanRes.paid, true);
  assert.ok(alerts.some(a => a.source === 'paymentGateway.paidWithoutActiveOrder' && a.severity === 'critical'));

  // 2. Underpayment mismatch (order total 3000, paid 1 -> reverts payment_status & raises critical alert)
  alerts.length = 0;
  const mismatchSql = Object.assign(async (strings) => {
    const q = strings.join('?');
    queries.push(q);
    if (/UPDATE orders[\s\S]*RETURNING \*/i.test(q)) {
      return [{ id: 'ord-1', order_number: 'JOE-500', total: 3000, payment_status: 'paid' }];
    }
    return [];
  }, { query: async () => [] });

  const underData = {
    merchantOrderId: 'JOE-500',
    transactionId: 'TXN-UNDER',
    status: 'SUCCESS',
    amount: 1,
    currency: 'EGP',
    signatureKeys: ['amount', 'currency', 'merchantOrderId', 'status', 'transactionId']
  };
  const mismatchRes = await gw.processPaymentGatewayCallback({
    method: 'POST',
    sql: mismatchSql,
    settings: { payment_gateway_provider: 'kashier', payment_gateway_api_key: 'k-test' },
    query: {},
    body: { data: underData },
    headers: { 'x-kashier-signature': signWebhook(underData) }
  });
  assert.equal(mismatchRes.paid, false);
  assert.equal(mismatchRes.error, 'Paid amount mismatch');
  assert.ok(alerts.some(a => a.source === 'paymentGateway.amountMismatch' && a.severity === 'critical'));
});

test('electronic invoice builds sequential ID, CR/Tax metadata, VAT split, and offline QR data URI', () => {
  const invGen = compile('src/utils/invoiceGenerator.ts', {
    './deliveryAddress': address
  });
  const inv = invGen.buildElectronicInvoiceData(
    {
      id: 'ord-1',
      order_number: 'JOE-9901',
      invoice_number: 'INV-JOE-9901',
      created_at: '2026-11-28T10:00:00Z',
      customer_name: 'أحمد علي',
      customer_phone: '01012345678',
      governorate: 'الدقهلية',
      city: 'المنصورة',
      street: 'المشاية',
      payment_method: 'card',
      payment_status: 'paid',
      subtotal: 1140,
      discount: 0,
      shipping_fee: 0,
      total: 1140,
      items: [{ product: { name_ar: 'AirPods Pro', price: 1140 }, quantity: 1 }]
    },
    {
      store_name_ar: 'جو ستور',
      commercial_register: '98765',
      tax_id: '456-789-123',
      vat_rate: 14
    }
  );
  assert.equal(inv.invoiceNumber, 'INV-JOE-9901');
  assert.equal(inv.commercialRegister, '98765');
  assert.equal(inv.taxId, '456-789-123');
  assert.equal(inv.vatAmount, 140);
  assert.equal(inv.preVatSubtotal, 1000);
  assert.match(inv.qrDataUri, /^data:image\/svg\+xml;utf8,/);
});

test('DSAR deleteUser anonymizes orders/tickets/reviews & submitBreachReport records 48h deadline', async () => {
  const executedSql = [];
  const alerts = [];
  const mon = {
    fetchWithTimeout: fetch,
    logStructured() {},
    recordOperationalAlert: async (_sql, p) => { alerts.push(p); }
  };
  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': compile('server/paymentGateway.ts', { './whatsappCrm.js': whatsappCrm, './monitoring.js': mon, './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) } }),
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '9.9.9.9', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': {},
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {}, endSession: async () => {}, endAllSessions: async () => {} }
  });

  const sql = Object.assign(
    async (strings, ...params) => {
      const q = strings.join('?');
      executedSql.push({ q, params });
      if (/SELECT id, email FROM users WHERE id=/i.test(q)) {
        return [{ id: 'usr-del-1', email: 'victim@example.com' }];
      }
      if (/DELETE FROM users WHERE id=/i.test(q)) {
        return [{ id: 'usr-del-1' }];
      }
      return [];
    },
    { query: async () => [] }
  );

  const delRes = await execute(
    { headers: {} },
    { setHeader() {} },
    { method: 'deleteUser', args: ['usr-del-1'] },
    { user: { id: 'usr-del-1', email: 'victim@example.com', role: 'customer', name: 'Victim' }, sql, store: {} }
  );
  assert.equal(delRes.success, true);
  assert.ok(executedSql.some(s => /UPDATE\s+orders[\s\S]*REDACTED/i.test(s.q)), 'orders must be anonymized');
  assert.ok(executedSql.some(s => /DELETE FROM app_sessions/i.test(s.q)), 'sessions must be revoked');
  assert.ok(executedSql.some(s => /DELETE FROM customer_activity/i.test(s.q)), 'tracking must be purged');

  const breachRes = await execute(
    { headers: {} },
    { setHeader() {} },
    { method: 'submitBreachReport', args: [{ reporter_email: 'alert@example.com', incident_type: 'data_exposure', description: 'لاحظت عرض رابط حساس بالخطأ أثناء الفحص.' }] },
    { user: null, sql, store: {} }
  );
  assert.equal(breachRes.success, true);
  assert.ok(breachRes.report_deadline_at);
  assert.ok(alerts.some(a => a.source === 'legal.dataBreachReport' && a.severity === 'critical'));
});

test('Meta Pixel deduplicates Purchase events via eventID & CAPI includes EMQ fields on live origin', async () => {
  const fbqCalls = [];
  const headAttrs = [];
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  globalThis.document = {
    cookie: '_fbp=fb.1.1700000000000.123456789; _fbc=fb.1.1700000000001.AbCdEf_123',
    getElementById: () => ({ id: 'joe-meta-pixel-script' }),
    head: {
      appendChild(el) { headAttrs.push(el); },
      querySelector: () => null
    },
    createElement: () => {
      const attrs = {};
      return {
        setAttribute(k, v) { attrs[k] = v; },
        getAttribute(k) { return attrs[k]; },
        _attrs: attrs
      };
    }
  };
  globalThis.window = {
    fbq: (...args) => fbqCalls.push(args)
  };
  try {
    const metaPixel = compile('src/utils/metaPixel.ts');
    assert.equal(metaPixel.initMetaPixel('123456789012345'), true);
    metaPixel.trackMetaEvent('Purchase', { value: 2500, currency: 'EGP' }, 'JOE-99881');
    const purchaseCall = fbqCalls.find(c => c[0] === 'track' && c[1] === 'Purchase');
    assert.deepEqual(purchaseCall, ['track', 'Purchase', { value: 2500, currency: 'EGP' }, { eventID: 'JOE-99881' }]);

    const cookies = metaPixel.getMetaBrowserCookies();
    assert.equal(cookies.fbp, 'fb.1.1700000000000.123456789');
    assert.equal(cookies.fbc, 'fb.1.1700000000001.AbCdEf_123');

    metaPixel.disableMetaPixel();
    const countBefore = fbqCalls.length;
    metaPixel.trackMetaEvent('PageView');
    assert.equal(fbqCalls.length, countBefore, 'disabled Meta Pixel must not fire events');

    const seo = compile('src/utils/seo.ts');
    seo.syncSiteVerificationMeta('gsc-tok', '<meta name="facebook-domain-verification" content="fb-verify-xyz" />');
    assert.ok(headAttrs.some(el => el._attrs.name === 'facebook-domain-verification' && el._attrs.content === 'fb-verify-xyz'));
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }

  let capturedPayload = null;
  const prevToken = process.env.META_CAPI_ACCESS_TOKEN;
  process.env.META_CAPI_ACCESS_TOKEN = 'test-capi-token';
  try {
    const capi = compile('server/metaCapi.ts', {
      './monitoring.js': {
        logStructured() {},
        fetchWithTimeout: async (_url, init) => {
          capturedPayload = JSON.parse(init.body);
          return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
        }
      }
    });
    const res = await capi.sendMetaConversionEvent({
      pixelId: '123456789012345',
      eventName: 'Purchase',
      eventId: 'JOE-99881',
      value: 2500,
      orderNumber: 'JOE-99881',
      phone: '01554826209',
      email: 'buyer@example.com',
      city: 'Mansoura',
      externalId: 'usr-123',
      fbp: 'fb.1.1700000000000.123456789',
      fbc: 'fb.1.1700000000001.AbCdEf_123',
      testEventCode: 'TEST12345'
    });
    assert.equal(res.sent, true);
    assert.equal(capturedPayload.test_event_code, 'TEST12345');
    assert.equal(capturedPayload.data[0].event_id, 'JOE-99881');
    assert.equal(capturedPayload.data[0].event_source_url, 'https://www.joestore-eg.com/');
    assert.equal(capturedPayload.data[0].user_data.fbp, 'fb.1.1700000000000.123456789');
    assert.equal(capturedPayload.data[0].user_data.fbc, 'fb.1.1700000000001.AbCdEf_123');
    assert.ok(Array.isArray(capturedPayload.data[0].user_data.country) && capturedPayload.data[0].user_data.country[0].length === 64);
    assert.ok(Array.isArray(capturedPayload.data[0].user_data.external_id) && capturedPayload.data[0].user_data.external_id[0].length === 64);
  } finally {
    if (prevToken === undefined) delete process.env.META_CAPI_ACCESS_TOKEN;
    else process.env.META_CAPI_ACCESS_TOKEN = prevToken;
  }
});

test('configurable print template honors custom dimensions, copies, JOE STORE branding, and dynamic customer phone', () => {
  const invGen = compile('src/utils/invoiceGenerator.ts', {
    './deliveryAddress': address
  });
  const html = invGen.buildOrderPrintDocumentHtml(
    {
      id: 'ord-print-1',
      order_number: 'JOE-7701',
      invoice_number: 'INV-JOE-7701',
      created_at: '2026-12-08T10:00:00Z',
      customer_name: 'محمود عادل',
      customer_phone: '01099887766',
      governorate: 'الدقهلية',
      city: 'المنصورة',
      street: 'شارع الجمهورية',
      payment_method: 'cod',
      payment_status: 'unpaid',
      subtotal: 950,
      discount: 50,
      shipping_fee: 40,
      total: 940,
      items: [{ product: { name_ar: 'باور بانك أنكر', price: 950, sku: 'ANK-PB-1' }, quantity: 1 }]
    },
    {
      store_phone: '01200011122',
      print_settings: {
        paper_preset: 'custom',
        paper_width_mm: 80,
        paper_height_mm: 185,
        margin_mm: 2,
        copies: 2,
        template_mode: 'combined',
        show_prices: true
      }
    }
  );
  assert.match(html, /@page\s*\{[\s\S]*size:\s*80mm\s+185mm;[\s\S]*margin:\s*2mm;/);
  assert.ok(html.includes('JOE STORE'));
  assert.ok(html.includes('01200011122'));
  assert.ok(html.includes('#JOE-7701'));
  assert.equal((html.match(/class="print-page"/g) || []).length, 2);

  const thermalHtml = invGen.buildOrderPrintDocumentHtml(
    {
      id: 'ord-print-72',
      order_number: 'JOE-7702',
      customer_name: 'اختبار رول 72',
      customer_phone: '01554826209',
      governorate: 'الدقهلية',
      city: 'المنصورة',
      street: 'الفرع الرئيسي',
      payment_method: 'cod',
      payment_status: 'unpaid',
      subtotal: 500,
      discount: 0,
      shipping_fee: 0,
      total: 500,
      items: [{ product: { name_ar: 'شاحن 30W', price: 500 }, quantity: 1 }]
    },
    { print_settings: { paper_preset: 'receipt_72', copies: 1 } }
  );
  assert.match(thermalHtml, /@page\s*\{[\s\S]*size:\s*72mm\s+210mm;[\s\S]*margin:\s*2mm;/);
  assert.ok(thermalHtml.includes('border: 2px solid #000'));
});

test('print queue endpoints require admin role or valid x-print-token and safeSettings strips station token', async () => {
  let storedSettings = {
    store_name_ar: 'JOE STORE',
    store_phone: '01554826209',
    coupons: [
      { id: 'c-keep', code: 'KEEP10', discount_type: 'percentage', discount_value: 10, is_active: true, used_by: ['u-1', '01000000001'] }
    ],
    print_settings: {
      auto_print_enabled: true,
      paper_preset: 'label_100x150',
      paper_width_mm: 100,
      paper_height_mm: 150,
      print_station_token: 'jps_secret_branch_token_1234567890'
    },
    sahl_sync_settings: {
      agent_token: 'sahl_secret_token_test_1234567890',
      stock_merge_mode: 'sum_enabled',
      sync_name_to_sahl: true,
      reverse_sync: { out_of_stock_mode: 'whatsapp_inquiry', hide_when_zero: false, interval_seconds: 300 },
      branches: [{ branch_id: 'retail_main', label_ar: 'الفرع الرئيسي', enabled: true }],
      workflows: [{ id: 'wf-1', name: 'sync', enabled: true }],
      agent_heartbeat: { agent_id: 'sahl-laptop-1', branch_id: 'retail_main', last_seen_at: '2027-01-01T12:00:00.000Z' },
      agent_heartbeats: { 'sahl-laptop-1': { agent_id: 'sahl-laptop-1', branch_id: 'retail_main', last_seen_at: '2027-01-01T12:00:00.000Z' } }
    }
  };
  let marked = null;
  const mon = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const api = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => ({ success: true }) },
    '../lib/totp.js': totp,
    '../lib/session.js': {
      database: () => ({}),
      currentUser: () => null,
      applyCors() {},
      sameOrigin: req => req.headers?.origin === 'https://joestore.test',
      passwordMatches,
      passwordHash,
      pendingSecondFactor: async () => null,
      issueSession: async () => {},
      endSession: async () => {},
      endAllSessions: async () => {}
    }
  });

  const storeMock = {
    getStoreSettings: async () => storedSettings,
    updateStoreSettings: async (next) => { storedSettings = next; return { success: true }; },
    getPendingPrintOrders: async () => [{ id: 'ord-q1', order_number: 'JOE-8801', total: 500 }],
    markOrderPrinted: async (id, status) => { marked = { id, status }; return { success: true }; }
  };

  // 1. Public getStoreSettings strips print_station_token, sahl_sync_settings details, and coupon used_by PII
  const pubSettings = await api.execute({}, { setHeader() {} }, { method: 'getStoreSettings', args: [] }, { user: null, sql: async () => [], store: storeMock });
  assert.equal(pubSettings.print_settings.print_station_token, undefined);
  assert.equal(pubSettings.has_print_station_token, true);
  assert.equal(pubSettings.has_sahl_agent_token, true);
  assert.deepEqual(pubSettings.sahl_sync_settings, { out_of_stock_mode: 'whatsapp_inquiry' });
  assert.equal(pubSettings.coupons[0].used_by, undefined);

  // 2. Updating settings from client preserves stored print_station_token, sahl_sync_settings, and coupon used_by in DB
  await api.execute(
    {},
    { setHeader() {} },
    {
      method: 'updateStoreSettings',
      args: [{
        store_phone: '01011223344',
        coupons: [
          { id: 'c-keep', code: 'keep10', discount_type: 'percentage', discount_value: 10, is_active: false },
          { id: 'c-new', code: 'NEW5', discount_type: 'percentage', discount_value: 5, is_active: true, used_by: [] }
        ],
        print_settings: { auto_print_enabled: true, paper_preset: 'receipt_80' },
        sahl_sync_settings: pubSettings.sahl_sync_settings
      }]
    },
    { user: { id: 'adm-1', email: access.OWNER_EMAIL, role: 'admin', admin_permissions: [] }, sql: async () => [], store: storeMock }
  );
  assert.equal(storedSettings.store_phone, '01011223344');
  assert.equal(storedSettings.print_settings.print_station_token, 'jps_secret_branch_token_1234567890');
  assert.equal(storedSettings.sahl_sync_settings.agent_token, 'sahl_secret_token_test_1234567890');
  assert.equal(storedSettings.sahl_sync_settings.stock_merge_mode, 'sum_enabled');
  assert.equal(storedSettings.sahl_sync_settings.sync_name_to_sahl, true);
  assert.deepEqual(storedSettings.sahl_sync_settings.branches, [{ branch_id: 'retail_main', label_ar: 'الفرع الرئيسي', enabled: true }]);
  assert.deepEqual(storedSettings.sahl_sync_settings.workflows, [{ id: 'wf-1', name: 'sync', enabled: true }]);
  assert.equal(storedSettings.sahl_sync_settings.agent_heartbeat.agent_id, 'sahl-laptop-1');
  assert.equal(storedSettings.sahl_sync_settings.agent_heartbeats['sahl-laptop-1'].branch_id, 'retail_main');
  assert.equal(storedSettings.sahl_sync_settings.reverse_sync.interval_seconds, 300);
  assert.deepEqual(storedSettings.coupons[0].used_by, ['u-1', '01000000001']);
  assert.equal(storedSettings.coupons[0].is_active, false);
  assert.deepEqual(storedSettings.coupons[1].used_by, []);

  // 3. Anonymous caller or bad x-print-token is rejected with 403
  await assert.rejects(
    api.execute({ headers: { 'x-print-token': 'jps_wrong_token_0000000' } }, { setHeader() {} }, { method: 'getPendingPrintOrders', args: [10] }, { user: null, sql: async () => [], store: storeMock }),
    e => e.status === 403
  );

  // 4. Branch print agent handler POST works without Origin when valid x-print-token header is sent
  let statusOut = 200;
  let jsonOut = null;
  const mockRes = {
    setHeader() {},
    status(s) { statusOut = s; return this; },
    json(j) { jsonOut = j; return this; }
  };
  await api.default(
    { method: 'POST', headers: { 'x-print-token': 'jps_secret_branch_token_1234567890' }, body: { method: 'getPendingPrintOrders', args: [10] } },
    mockRes,
    { user: null, sql: async () => [], store: storeMock }
  );
  assert.equal(statusOut, 200);
  assert.equal(jsonOut.result.orders.length, 1);
  assert.equal(jsonOut.result.settings.print_settings.print_station_token, undefined);

  await api.default(
    { method: 'POST', headers: { 'x-print-token': 'jps_secret_branch_token_1234567890' }, body: { method: 'markOrderPrinted', args: ['ord-q1', 'printed'] } },
    mockRes,
    { user: null, sql: async () => [], store: storeMock }
  );
  assert.deepEqual(marked, { id: 'ord-q1', status: 'printed' });
});

test('StoreContext updateSettings syncs to neonDb and resolves true even when React defers setState updaters', async () => {
  const ReactActual = require('react');
  const savedPayloads = [];
  let ctxValue = null;
  let stateIndex = 0;

  const reactMock = {
    ...ReactActual,
    default: ReactActual,
    createContext: (d) => ReactActual.createContext(d),
    useContext: ReactActual.useContext,
    useEffect() {},
    useRef: (init) => ({ current: init }),
    useState: (init) => {
      const idx = stateIndex++;
      if (idx === 1) {
        return [{ store_phone: '01554826209', theme_mode: 'light' }, () => {}];
      }
      return [typeof init === 'function' ? init() : init, () => {}];
    }
  };

  let mockSaveOk = true;
  const storeCtx = compile('src/context/StoreContext.tsx', {
    react: reactMock,
    '../data/seedProducts': { initialProducts: [] },
    '../utils/whatsappService': {
      defaultSettings: { store_phone: '01554826209', theme_mode: 'light' },
      sendWhatsAppMessage: () => {},
      recordWhatsAppNotification: () => {},
      getWhatsAppLogs: () => [],
      buildOrderConfirmationMessage: () => '',
      buildPaymentConfirmedMessage: () => '',
      buildShippedMessage: () => '',
      buildOutForDeliveryMessage: () => '',
      buildDeliveredMessage: () => '',
      buildReviewRequestMessage: () => ''
    },
    '../services/neonDb': {
      neonDb: {
        getStoreSettings: async () => null,
        updateStoreSettings: async (payload) => {
          savedPayloads.push(payload);
          return mockSaveOk ? { success: true } : { success: false, error: 'DB rejected' };
        }
      }
    },
    './AuthContext': { useAuth: () => ({ user: null, canAccessSection: () => false, sessionReady: true }) },
    '../services/offlineCatalog': { deviceIsOnline: () => false, readOfflineCatalog: async () => [], saveOfflineCatalog: async () => {} },
    '../utils/browserStorage': {
      readStorage: () => null,
      writeStorage: () => true,
      removeStorage: () => true,
      writeStoredJson: () => true,
      readStoredArray: () => [],
      readStoredSettings: (d) => d,
      isStoredProduct: () => true,
      isStoredCartItem: () => true,
      isStoredOrder: () => true
    },
    '../utils/imageUrl': { normalizeProductImages: (x) => x || [] },
    '../utils/bulkProductUpdate': { applyBulkPatchToProduct: (p) => p, validateBulkProductPatch: () => ({ valid: true, patch: {} }) },
    '../utils/visitorAttribution': { detectVisitorAttribution: () => ({}), getOrCaptureVisitorAttribution: () => ({}) },
    '../utils/analytics': {
      hasAnalyticsConsent: () => true,
      initGa4: () => {},
      revokeAnalyticsIfDeclined: () => {},
      trackGa4AddToCart: () => {},
      trackGa4PageView: () => {},
      trackGa4Purchase: () => {},
      readClientTelemetry: () => ({}),
      trackVisitorEvent: () => {}
    },
    '../utils/metaPixel': { disableMetaPixel: () => {}, initMetaPixel: () => false, trackMetaEvent: () => {} },
    '../utils/seo': { applyPageSeo: () => {}, buildProductJsonLd: () => ({}), buildStoreJsonLd: () => ({}), syncSiteVerificationMeta: () => {} },
    '../utils/webVitals': { startWebVitalsObserver: () => {} },
    '../utils/storeThemes': compile('src/utils/storeThemes.ts'),
    '../utils/catalogReturn': compile('src/utils/catalogReturn.ts')
  });

  const FakeChildren = () => null;
  const elem = storeCtx.StoreProvider({ children: ReactActual.createElement(FakeChildren) });
  ctxValue = elem.props.value;
  assert.ok(ctxValue && typeof ctxValue.updateSettings === 'function');

  const ok = await ctxValue.updateSettings({ store_phone: '01554055903' });
  assert.equal(ok, true);
  assert.equal(savedPayloads.length, 1);
  assert.equal(savedPayloads[0].store_phone, '01554055903');

  mockSaveOk = false;
  const fail = await ctxValue.updateSettings({ store_phone: '01554826209' });
  assert.equal(fail, false);
});

test('deposit calculator supports fixed, percentage, and governorate shipping modes and blocks COD & deposit tampering on server', async () => {
  // 1. Fixed mode (default 50 EGP)
  assert.equal(
    pricing.calculateServerDepositAmount({ total: 1200, shippingFee: 55, governorate: 'القاهرة', settings: { deposit_settings: { mode: 'fixed', fixed_amount: 50 } } }),
    50
  );
  // 2. Percentage mode (15% of 2000 = 300)
  assert.equal(
    pricing.calculateServerDepositAmount({ total: 2000, shippingFee: 0, governorate: 'القاهرة', settings: { deposit_settings: { mode: 'percentage', percentage: 15, min_amount: 50 } } }),
    300
  );
  // 3. Governorate shipping fee mode (even with free shipping threshold met, uses Cairo tariff = 55)
  assert.equal(
    pricing.calculateServerDepositAmount({ total: 3000, shippingFee: 0, governorate: 'القاهرة', city: 'القاهرة', settings: { free_shipping_threshold: 2500, deposit_settings: { mode: 'shipping_fee', min_amount: 50 } } }),
    55
  );

  // 4. createOrder rejects raw COD when allow_cod is not true, rejects tampered deposit_amount, and charges gateway ONLY deposit_amount
  const savedOrders = [];
  const gatewayAmounts = [];
  const { createHmac } = await import('node:crypto');
  const mon = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': whatsappCrm,
    './monitoring.js': mon,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async (_s, o) => { savedOrders.push(o); return true; }, cancelOrder: async () => ({ success: true }) },
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {} }
  });

  const sql = Object.assign(
    async (strings) => {
      const q = strings.join('?');
      if (/FROM products WHERE id = ANY/i.test(q)) {
        return [{ id: 'p-1', name_ar: 'هاتف', price: 3000, stock_quantity: 5, is_active: true, images: ['/a.png'], brand: 'Apple' }];
      }
      if (/INSERT INTO payment_transactions/i.test(q)) {
        gatewayAmounts.push(q);
      }
      return [];
    },
    { query: async () => [] }
  );

  const settingsDepositGateway = {
    store_name_ar: 'JOE STORE',
    free_shipping_threshold: 2500,
    deposit_settings: { mode: 'shipping_fee', min_amount: 50, allow_cod: false },
    payment_gateway_provider: 'kashier',
    payment_gateway_merchant_id: 'MID-DEP',
    payment_gateway_api_key: 'k-secret',
    payment_gateway_enable_card: true
  };
  const store = { getStoreSettings: async () => settingsDepositGateway };

  // COD must fail when allow_cod is false
  await assert.rejects(
    execute(
      { headers: { host: 'joestore-eg.com' } },
      { setHeader() {} },
      {
        method: 'createOrder',
        args: [{
          idempotency_key: 'idem-block-cod-1',
          customer_name: 'سارة علي',
          customer_phone: '01012345678',
          governorate: 'القاهرة',
          city: 'القاهرة',
          address_details: 'شارع التسعين التجمع',
          payment_method: 'cod',
          subtotal: 3000,
          shipping_fee: 0,
          discount: 0,
          total: 3000,
          items: [{ product: { id: 'p-1', price: 3000 }, quantity: 1 }]
        }]
      },
      { user: { id: 'usr-1', email: 'sara@example.com', role: 'customer', name: 'Sara' }, sql, store }
    ),
    e => e.status === 400
  );

  // Tampered deposit_amount (client claims 1 EGP instead of 55 EGP Cairo tariff) must be rejected
  await assert.rejects(
    execute(
      { headers: { host: 'joestore-eg.com' } },
      { setHeader() {} },
      {
        method: 'createOrder',
        args: [{
          idempotency_key: 'idem-tamper-dep-1',
          customer_name: 'سارة علي',
          customer_phone: '01012345678',
          governorate: 'القاهرة',
          city: 'القاهرة',
          address_details: 'شارع التسعين التجمع',
          payment_method: 'credit_card',
          payment_scope: 'deposit',
          deposit_amount: 1,
          subtotal: 3000,
          shipping_fee: 0,
          discount: 0,
          total: 3000,
          items: [{ product: { id: 'p-1', price: 3000 }, quantity: 1 }]
        }]
      },
      { user: { id: 'usr-1', email: 'sara@example.com', role: 'customer', name: 'Sara' }, sql, store }
    ),
    e => e.status === 400
  );

  // Genuine deposit order charges exactly 55.00 EGP in Kashier URL and leaves 2945 EGP remaining
  const okRes = await execute(
    { headers: { host: 'joestore-eg.com' } },
    { setHeader() {} },
    {
      method: 'createOrder',
      args: [{
        idempotency_key: 'idem-dep-card-1',
        customer_name: 'سارة علي',
        customer_phone: '01012345678',
        governorate: 'القاهرة',
        city: 'القاهرة',
        address_details: 'شارع التسعين التجمع',
        payment_method: 'credit_card',
        payment_scope: 'deposit',
        deposit_amount: 55,
        subtotal: 3000,
        shipping_fee: 0,
        discount: 0,
        total: 3000,
        items: [{ product: { id: 'p-1', price: 3000 }, quantity: 1 }]
      }]
    },
    { user: { id: 'usr-1', email: 'sara@example.com', role: 'customer', name: 'Sara' }, sql, store }
  );
  assert.equal(okRes.deposit_amount, 55);
  assert.equal(okRes.remaining_amount, 2945);
  assert.equal(okRes.payment_scope, 'deposit');
  assert.equal(okRes.deferred, true);
  assert.equal(savedOrders.length, 0, 'gateway deposit order must NOT insert into orders before payment confirmation');
  assert.match(okRes.checkout_url, /amount=55\.00/);

  // 5. Webhook callback verifying deposit amount (55) on 3000 EGP deposit order passes instead of false amountMismatch!
  const encodedDepositNotes = address.encodeDeliveryNotes({
    governorate: 'القاهرة',
    city: 'القاهرة',
    address_details: 'شارع التسعين التجمع',
    payment_scope: okRes.payment_scope,
    deposit_amount: okRes.deposit_amount,
    remaining_amount: okRes.remaining_amount
  });
  const cbSql = Object.assign(async (strings) => {
    const q = strings.join('?');
    if (/UPDATE orders[\s\S]*RETURNING \*/i.test(q)) {
      return [{ id: 'ord-dep-1', order_number: okRes.order_number, total: 3000, payment_status: 'deposit_paid', notes: encodedDepositNotes, items: [] }];
    }
    return [];
  }, { query: async () => [] });
  const depData = {
    merchantOrderId: okRes.order_number,
    transactionId: 'TXN-DEP-55',
    status: 'SUCCESS',
    amount: 55,
    currency: 'EGP',
    signatureKeys: ['amount', 'currency', 'merchantOrderId', 'status', 'transactionId']
  };
  const sig = createHmac('sha256', 'k-secret')
    .update(depData.signatureKeys.slice().sort().map(k => `${k}=${depData[k]}`).join('&'))
    .digest('hex');
  const cbRes = await gw.processPaymentGatewayCallback({
    method: 'POST',
    sql: cbSql,
    settings: settingsDepositGateway,
    query: {},
    body: { data: depData },
    headers: { 'x-kashier-signature': sig }
  });
  assert.equal(cbRes.verified, true);
  assert.equal(cbRes.paid, true);
});
