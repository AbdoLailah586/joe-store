import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as access from '../lib/access.js';
import { passwordHash, passwordMatches } from '../lib/session.js';
import * as totp from '../lib/totp.js';
import {
  PRINT_DIRTY_KEY,
  PRINT_PUSH_CHANNEL,
  clearPrintDirtySignal,
  getPrintPushClientConfig,
  notifyPrintQueueChanged
} from '../server/printPush.js';

const require = createRequire(import.meta.url);
function compile(file, mocks = {}) {
  const filename = fileURLToPath(new URL('../' + file, import.meta.url));
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

const address = compile('src/utils/deliveryAddress.ts');
const monMock = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
const gw = compile('server/paymentGateway.ts', {
  './whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
  './monitoring.js': monMock,
  './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
});
const { default: handler } = compile('api/store.ts', {
  '../server/store.js': { neonDb: {}, mapRowToOrder: r => r },
  '../server/whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
  '../server/paymentGateway.js': gw,
  '../server/monitoring.js': monMock,
  '../server/pricing.js': { sanitizeUploadedImage: x => x, calculateServerShippingFee: ({ subtotal }) => (subtotal >= 2500 ? 0 : 35), validateAndComputeCouponDiscount: () => ({ discount: 0 }) },
  '../server/rateLimit.js': { extractClientIp: () => '127.0.0.1', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
  '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
  '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
  '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
  '../lib/access.js': access,
  '../src/utils/deliveryAddress.js': address,
  '../server/orderWrites.js': {},
  '../lib/totp.js': totp,
  '../lib/session.js': {
    database: () => { throw new Error('Unexpected live database'); },
    currentUser: async () => ({ id: 'admin', role: 'admin', admin_permissions: ['products'] }),
    sameOrigin: () => true,
    passwordMatches,
    passwordHash,
    pendingSecondFactor: async () => null,
    issueSession: async () => {},
    endSession: async () => {}
  }
});

function createRes() {
  const headers = {};
  let statusCode = 200;
  let body = null;
  return {
    headers,
    get statusCode() { return statusCode; },
    get body() { return body; },
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    status(code) { statusCode = code; return this; },
    json(data) { body = data; return this; }
  };
}

test('GET /api/store?method=getProducts caches public projection and strips private fields even with admin cookie', async () => {
  const calls = [];
  const store = {
    getProducts: async p => {
      calls.push(p);
      return {
        total: 1,
        products: [{ id: 'p1', price: 100, cost_price: 70, source_name: 'secret', raw_source_stock: 5 }]
      };
    }
  };
  const res = createRes();
  await handler({
    method: 'GET',
    url: '/api/store?method=getProducts&limit=300&offset=0&includeHidden=true',
    headers: { cookie: 'joe_session=' + 'a'.repeat(64) }
  }, res, { store, sql: async () => [] });

  assert.equal(res.statusCode, 200);
  assert.match(res.headers['cache-control'], /s-maxage=30/);
  assert.match(res.headers['cache-control'], /stale-while-revalidate=120/);
  assert.equal(calls[0].includeHidden, false);
  assert.equal(calls[0].limit, 300);
  assert.equal(calls[0].offset, 0);
  assert.equal(res.body.result.products[0].cost_price, undefined);
  assert.equal(res.body.result.products[0].source_name, undefined);
});

test('GET /api/store?method=getProducts stays no-store on empty fallback result', async () => {
  const res = createRes();
  const store = { getProducts: async () => ({ products: [], total: 0 }) };
  await handler({ method: 'GET', url: '/api/store?method=getProducts&limit=300&offset=0', headers: {} }, res, { store, sql: async () => [] });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
});

test('GET /api/store?method=getStoreSettings caches settings on CDN', async () => {
  const res = createRes();
  const store = { getStoreSettings: async () => ({ store_name: 'JOE Store' }) };
  await handler({ method: 'GET', url: '/api/store?method=getStoreSettings', headers: {} }, res, { store, sql: async () => [] });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers['cache-control'], /s-maxage=30/);
  assert.deepEqual(res.body.result, { store_name: 'JOE Store' });
});

test('GET /api/store rejects non-public methods with 405 and no-store', async () => {
  for (const method of ['getAllUsers', 'getOrders', 'createOrder', 'getSession', '']) {
    const res = createRes();
    await handler({ method: 'GET', url: `/api/store?method=${method}`, headers: {} }, res, { store: {}, sql: async () => [] });
    assert.equal(res.statusCode, 405);
    assert.equal(res.headers['cache-control'], 'no-store');
  }
});

test('POST /api/store keeps Cache-Control: no-store even for getProducts', async () => {
  const res = createRes();
  const store = { getProducts: async () => ({ total: 1, products: [{ id: 'p1', cost_price: 70 }] }) };
  await handler({ method: 'POST', url: '/api/store', headers: {}, body: { method: 'getProducts', args: [{ includeHidden: true }] } }, res, { store, sql: async () => [] });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.body.result.products[0].cost_price, 70);
});

test('client neonDb uses GET for public catalog/settings and POST when includeHidden is true', async () => {
  const prior = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return { ok: true, json: async () => ({ result: { products: [], total: 0 } }) };
  };
  try {
    const { neonDb } = compile('src/services/neonDb.ts', { '../utils/deliveryAddress': {} });
    await neonDb.getProducts({ limit: 300, offset: 0 });
    await neonDb.getProducts({ includeHidden: true, limit: 300, offset: 0 });
    await neonDb.getStoreSettings();

    assert.equal(calls[0].url, '/api/store?method=getProducts&limit=300&offset=0');
    assert.equal(calls[0].options.method, 'GET');

    assert.equal(calls[1].url, '/api/store');
    assert.equal(calls[1].options.method, 'POST');

    assert.equal(calls[2].url, '/api/store?method=getStoreSettings');
    assert.equal(calls[2].options.method, 'GET');
  } finally {
    globalThis.fetch = prior;
  }
});

test('GET /api/store?method=getProducts&summary=1 strips heavy blobs and proxies oversized data URIs', async () => {
  const bigDataUri = 'data:image/webp;base64,' + 'A'.repeat(3000);
  const store = {
    getProducts: async () => ({
      total: 1,
      products: [{
        id: 'p-heavy',
        price: 200,
        cost_price: 120,
        images: [bigDataUri, '/product-images/ok.webp'],
        recorded_images: [bigDataUri],
        feature_banners: [{ title: 'banner' }],
        customer_reviews: [{ id: 'r1' }]
      }]
    })
  };
  const res = createRes();
  await handler({
    method: 'GET',
    url: '/api/store?method=getProducts&limit=300&offset=0&summary=1',
    headers: {}
  }, res, { store, sql: async () => [] });

  assert.equal(res.statusCode, 200);
  const out = res.body.result.products[0];
  assert.equal(out.cost_price, undefined);
  assert.equal(out.recorded_images, undefined);
  assert.equal(out.feature_banners, undefined);
  assert.equal(out.customer_reviews, undefined);
  assert.deepEqual(out.images, ['/api/og-product?kind=img&id=p-heavy&idx=0', '/product-images/ok.webp']);
});

test('GET /api/store?method=getProductById caches full public product and strips private fields', async () => {
  const store = {
    getProductById: async (id, includeHidden) => {
      assert.equal(id, 'p1');
      assert.equal(includeHidden, false);
      return { id: 'p1', price: 350, cost_price: 200, recorded_images: ['/a.webp'], feature_banners: [{ title: 'Pro' }] };
    }
  };
  const res = createRes();
  await handler({
    method: 'GET',
    url: '/api/store?method=getProductById&id=p1',
    headers: {}
  }, res, { store, sql: async () => [] });

  assert.equal(res.statusCode, 200);
  assert.match(res.headers['cache-control'], /s-maxage=30/);
  assert.equal(res.body.result.cost_price, undefined);
  assert.equal(res.body.result.recorded_images, undefined);
  assert.equal(res.body.result.feature_banners[0].title, 'Pro');
});

test('client neonDb.getAllProducts emits onFirstPage immediately before remaining pages complete', async () => {
  const prior = globalThis.fetch;
  let firstBatchSeen = null;
  globalThis.fetch = async (url) => {
    const u = new URL(url, 'https://store.test');
    const off = Number(u.searchParams.get('offset') || 0);
    if (off === 0) {
      return { ok: true, json: async () => ({ result: { total: 301, products: Array.from({ length: 300 }, (_, i) => ({ id: `p-${i}` })) } }) };
    }
    return { ok: true, json: async () => ({ result: { total: 301, products: [{ id: 'p-300' }] } }) };
  };
  try {
    const { neonDb } = compile('src/services/neonDb.ts', { '../utils/deliveryAddress': {} });
    const all = await neonDb.getAllProducts({
      summary: true,
      onFirstPage: (first, total) => {
        firstBatchSeen = { len: first.length, total };
      }
    });
    assert.deepEqual(firstBatchSeen, { len: 300, total: 301 });
    assert.equal(all.length, 301);
  } finally {
    globalThis.fetch = prior;
  }
});

test('printPush publishes Upstash pipeline SET+PUBLISH, clears dirty key, and never leaks write token', async () => {
  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init?.method, headers: init?.headers, body: init?.body });
    return { ok: true, status: 200 };
  };
  const env = {
    UPSTASH_REDIS_REST_URL: 'https://redis.upstash.test/',
    UPSTASH_REDIS_REST_TOKEN: 'rw_secret_token',
    UPSTASH_REDIS_REST_READONLY_TOKEN: 'ro_safe_token',
    PRINT_PUSH_WEBHOOK_URL: 'https://hook.test/print',
    PRINT_PUSH_WEBHOOK_SECRET: 'hook_sec'
  };

  await notifyPrintQueueChanged({ event: 'new_order', orderId: 'o1', orderNumber: 'JOE-100' }, env, mockFetch);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://redis.upstash.test/pipeline');
  assert.equal(calls[0].headers.Authorization, 'Bearer rw_secret_token');
  const commands = JSON.parse(calls[0].body);
  assert.equal(commands[0][0], 'SET');
  assert.equal(commands[0][1], PRINT_DIRTY_KEY);
  assert.equal(commands[1][0], 'PUBLISH');
  assert.equal(commands[1][1], PRINT_PUSH_CHANNEL);
  assert.equal(JSON.parse(commands[1][2]).orderNumber, 'JOE-100');

  assert.equal(calls[1].url, 'https://hook.test/print');
  assert.equal(calls[1].headers['x-print-webhook-secret'], 'hook_sec');

  await clearPrintDirtySignal(env, mockFetch);
  assert.equal(calls[2].url, `https://redis.upstash.test/del/${encodeURIComponent(PRINT_DIRTY_KEY)}`);

  const clientCfg = getPrintPushClientConfig(env);
  assert.deepEqual(clientCfg, {
    mode: 'upstash_sse',
    url: 'https://redis.upstash.test',
    token: 'ro_safe_token',
    channel: PRINT_PUSH_CHANNEL,
    dirtyKey: PRINT_DIRTY_KEY
  });
  assert.notEqual(clientCfg.token, 'rw_secret_token');
  assert.equal(getPrintPushClientConfig({ UPSTASH_REDIS_REST_URL: 'https://redis.upstash.test', UPSTASH_REDIS_REST_TOKEN: 'rw_only' }), null);

  const kvCfg = getPrintPushClientConfig({
    KV_REST_API_URL: 'https://kv-upstash.test/',
    KV_REST_API_TOKEN: 'kv_rw',
    KV_REST_API_READ_ONLY_TOKEN: 'kv_ro'
  });
  assert.deepEqual(kvCfg, {
    mode: 'upstash_sse',
    url: 'https://kv-upstash.test',
    token: 'kv_ro',
    channel: PRINT_PUSH_CHANNEL,
    dirtyKey: PRINT_DIRTY_KEY
  });
});

test('api/store triggers push notification on requeueOrderPrint and printable updateOrderStatus only', async () => {
  const pushEvents = [];
  const store = {
    requeueOrderPrint: async (id) => ({ success: true, id, order_number: 'JOE-55' }),
    updateOrderStatus: async (id, status) => ({ success: true, id, status, order_number: 'JOE-56' })
  };

  const makeReq = (method, args) => ({
    method: 'POST',
    url: '/api/store',
    headers: { 'content-type': 'application/json' },
    body: { method, args }
  });

  const deps = {
    store,
    sql: async () => [],
    notifyPrintQueueChanged: async (payload) => { pushEvents.push(payload); }
  };

  const res1 = createRes();
  await handler(makeReq('requeueOrderPrint', ['ord-1']), res1, deps);
  assert.equal(res1.statusCode, 200);

  const res2 = createRes();
  await handler(makeReq('updateOrderStatus', ['ord-2', 'confirmed']), res2, deps);
  assert.equal(res2.statusCode, 200);

  const res3 = createRes();
  await handler(makeReq('updateOrderStatus', ['ord-3', 'delivered']), res3, deps);
  assert.equal(res3.statusCode, 200);

  assert.deepEqual(
    pushEvents.map((e) => ({ event: e.event, orderId: e.orderId, orderNumber: e.orderNumber })),
    [
      { event: 'requeue_print', orderId: 'ord-1', orderNumber: 'JOE-55' },
      { event: 'status_printable', orderId: 'ord-2', orderNumber: 'JOE-56' }
    ]
  );
});

test('api/payment-callback triggers print push only when payment is verified and paid', async () => {
  const pushEvents = [];
  let gatewayOutcome = { verified: true, paid: true, orderNumber: 'JOE-77' };
  const { default: callbackHandler } = compile('api/payment-callback.ts', {
    '../lib/session.js': { database: () => (async () => []) },
    '../server/store.js': { neonDb: { getStoreSettings: async () => ({}) } },
    '../server/paymentGateway.js': { processPaymentGatewayCallback: async () => gatewayOutcome },
    '../server/rateLimit.js': { extractClientIp: () => '127.0.0.1', checkRateLimit: async () => ({ allowed: true, retryAfterSeconds: 0 }) },
    '../server/erpSync.js': { notifySahlErp: async () => ({ ok: true }) },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/sahlDesktop.js': { ensureSahlDesktopTables: async () => {}, enqueueOrderToSahlDesktop: async () => {} },
    '../server/monitoring.js': { recordOperationalAlert: async () => {} }
  });

  const deps = {
    sql: async () => [],
    store: { getStoreSettings: async () => ({}) },
    notifyPrintQueueChanged: async (payload) => { pushEvents.push(payload); }
  };

  const resPaid = createRes();
  await callbackHandler({ method: 'POST', url: '/api/payment-callback?provider=paymob', headers: {}, body: {} }, resPaid, deps);
  assert.equal(resPaid.statusCode, 200);

  gatewayOutcome = { verified: true, paid: true, deferredFromGet: true, orderNumber: 'JOE-77' };
  const resGetDeferred = createRes();
  resGetDeferred.end = () => {};
  await callbackHandler({ method: 'GET', url: '/api/payment-callback?provider=paymob', headers: {}, body: {} }, resGetDeferred, deps);
  assert.equal(resGetDeferred.statusCode, 302);

  gatewayOutcome = { verified: true, paid: true, alreadyPaid: true, orderNumber: 'JOE-77' };
  const resDupPaid = createRes();
  await callbackHandler({ method: 'POST', url: '/api/payment-callback?provider=paymob', headers: {}, body: {} }, resDupPaid, deps);
  assert.equal(resDupPaid.statusCode, 200);

  gatewayOutcome = { verified: true, paid: false, pending: true, orderNumber: 'JOE-78' };
  const resPending = createRes();
  await callbackHandler({ method: 'POST', url: '/api/payment-callback?provider=paymob', headers: {}, body: {} }, resPending, deps);
  assert.equal(resPending.statusCode, 200);

  assert.deepEqual(pushEvents, [{ event: 'payment_paid', orderNumber: 'JOE-77' }]);
});
