import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHmac } from 'node:crypto';
import ts from 'typescript';
import { createRequire } from 'node:module';
import * as access from '../lib/access.js';
import { passwordHash, passwordMatches } from '../lib/session.js';
import * as totp from '../lib/totp.js';
import * as botShield from '../lib/botShield.js';
import { signErpWebhook, sendErpWebhookDirect, notifySahlErp, mapDbProductToErpSync } from '../server/erpSync.js';

const require = createRequire(import.meta.url);
function compile(file, mocks = {}) {
  const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)((id) => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

test('erpSync signs payloads with HMAC-SHA256, skips cleanly when unconfigured, and falls back to background job on failure', async () => {
  const skipped = await sendErpWebhookDirect({ event: 'order_created' }, {});
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.ok, false);

  const sentRequests = [];
  const okRes = await sendErpWebhookDirect(
    { event: 'order_created', orderId: 'ord-1' },
    { JOE_SAHL_ERP_WEBHOOK_URL: 'https://erp.example.com/api/sync/joe-store-webhook', SYNC_WEBHOOK_SECRET: 'top-secret-123456' },
    async (url, init) => {
      sentRequests.push({ url, init });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
  );
  assert.equal(okRes.ok, true);
  assert.equal(sentRequests.length, 1);
  const expectedSig = createHmac('sha256', 'top-secret-123456').update(sentRequests[0].init.body).digest('hex');
  assert.equal(sentRequests[0].init.headers['x-joe-sync-signature'], expectedSig);
  assert.equal(signErpWebhook(sentRequests[0].init.body, 'top-secret-123456'), expectedSig);

  // On HTTP 500 failure, automatically queues background retry job
  const queuedJobs = [];
  const failRes = await notifySahlErp(
    async () => [],
    { event: 'order_cancelled', orderId: 'ord-99' },
    {
      env: { JOE_SAHL_ERP_WEBHOOK_URL: 'https://erp.example.com/api/sync/joe-store-webhook', SYNC_WEBHOOK_SECRET: 'top-secret-123456' },
      fetchImpl: async () => new Response('down', { status: 503 }),
      enqueueJob: async (_sql, jobType, payload) => {
        queuedJobs.push({ jobType, payload });
        return 'job-1';
      },
    }
  );
  assert.equal(failRes.ok, false);
  assert.equal(queuedJobs.length, 1);
  assert.equal(queuedJobs[0].jobType, 'erp_sync_webhook');
  assert.equal(queuedJobs[0].payload.event, 'order_cancelled');
});

test('mapDbProductToErpSync extracts price, stock, barcode, and active flag accurately', () => {
  const mapped = mapDbProductToErpSync({
    id: 'prod-123',
    name_ar: 'شاحن سريع',
    name_en: 'Fast Charger',
    category: 'chargers',
    brand: 'Hunter',
    price: '320.00',
    cost_price: '200.00',
    stock_quantity: 12,
    is_active: true,
    images: ['/p.webp'],
    specs: { 'الباركود الدولي': '622000111222', __product_data: { source_item_code: 'HN-25' } },
  });
  assert.equal(mapped.id, 'prod-123');
  assert.equal(mapped.price, 320);
  assert.equal(mapped.stockQuantity, 12);
  assert.equal(mapped.barcode, '622000111222');
  assert.equal(mapped.code, 'HN-25');
});

test('api/store emits order_created and order_cancelled webhooks to notifySahlErp on order lifecycle', async () => {
  const address = compile('src/utils/deliveryAddress.ts');
  const governorates = compile('src/data/governorates.ts');
  const pricing = compile('server/pricing.ts', { '../src/data/governorates.js': governorates, '../src/utils/deliveryAddress.js': address });
  const mon = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const whatsappCrm = compile('server/whatsappCrm.ts', { '../src/utils/deliveryAddress.js': address, './monitoring.js': mon });
  const gw = compile('server/paymentGateway.ts', { './whatsappCrm.js': whatsappCrm, './monitoring.js': mon, './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) } });
  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: (r) => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': whatsappCrm,
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': mon,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': { extractClientIp: () => '1.2.3.4', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} },
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }), processPendingBackgroundJobs: async () => ({ processed: 0, succeeded: 0, failed: 0 }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/botShield.js': botShield,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': { saveOrder: async () => true, cancelOrder: async () => true },
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: async () => null, sameOrigin: () => true, applyCors() {}, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {}, endSession: async () => {}, endAllSessions: async () => {} },
  });

  const erpEvents = [];
  const fakeSql = Object.assign(
    async (strings) => {
      const q = strings.join('?');
      if (/FROM products WHERE id = ANY/i.test(q)) {
        return [{ id: 'p-1', price: 1500, stock_quantity: 5, is_active: true }];
      }
      if (/FROM orders/i.test(q)) {
        return [{ id: 'ord-55', order_number: 'JOE-55', items: [{ product: { id: 'p-1', price: 150 }, quantity: 2 }] }];
      }
      return [];
    },
    { query: async () => [] }
  );

  await execute(
    { headers: { host: 'www.joestore-eg.com' } },
    { status() { return this; }, json() { return this; }, setHeader() {}, end() {} },
    {
      method: 'createOrder',
      args: [{
        customer_name: 'اختبار',
        customer_phone: '01012345678',
        governorate: 'القاهرة',
        city: 'مدينة نصر',
        address_details: 'شارع عباس العقاد',
        payment_method: 'cod',
        subtotal: 3000,
        shipping_fee: 0,
        total: 3000,
        items: [{ product: { id: 'p-1', price: 1500 }, quantity: 2 }],
      }],
    },
    {
      sql: fakeSql,
      store: { getStoreSettings: async () => ({ shipping_fee_default: 35, free_shipping_threshold: 2500, deposit_settings: { allow_cod: true } }) },
      notifySahlErp: async (p) => { erpEvents.push(p); },
    }
  );

  assert.equal(erpEvents.length, 1);
  assert.equal(erpEvents[0].event, 'order_created');
  assert.equal(erpEvents[0].items[0].productId, 'p-1');
  assert.equal(erpEvents[0].items[0].quantity, 2);

  await execute(
    { headers: { host: 'www.joestore-eg.com' } },
    { status() { return this; }, json() { return this; }, setHeader() {}, end() {} },
    { method: 'cancelOrder', args: ['ord-55', 'اختبار إلغاء'] },
    {
      user: { id: 'u-adm', role: 'admin', admin_permissions: ['orders'] },
      sql: fakeSql,
      store: { getStoreSettings: async () => ({}) },
      notifySahlErp: async (p) => { erpEvents.push(p); },
    }
  );

  assert.equal(erpEvents.length, 2);
  assert.equal(erpEvents[1].event, 'order_cancelled');
  assert.equal(erpEvents[1].orderNumber, 'JOE-55');
});
