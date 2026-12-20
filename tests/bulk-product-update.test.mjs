import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
import * as access from '../lib/access.js';
import { passwordHash, passwordMatches } from '../lib/session.js';
import * as totp from '../lib/totp.js';

const require = createRequire(import.meta.url);

function compile(file, mocks = {}, transform = value => value) {
  const source = transform(fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
  const code = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(
    id => mocks[id] || require(id),
    module,
    module.exports
  );
  return module.exports;
}

const bulk = compile('src/utils/bulkProductUpdate.ts');

const sampleProduct = {
  id: 'prod-100',
  sku: 'SKU-100',
  name_ar: 'شاحن أون موست 30W',
  name_en: 'ONMUST 30W Charger',
  brand: 'ONMUST',
  category: 'chargers_cables',
  condition: 'brand_new',
  price: 350,
  original_price: 450,
  discount_percentage: 22,
  stock: 10,
  in_stock: true,
  is_active: true,
  is_featured: false,
  warranty_months: 12,
  images: ['/product-images/a.webp'],
  specs: { 'الضمان': '12 شهور', 'النوع': 'شاحن' },
  quick_specs: { 'الضمان': '12 شهور', 'النوع': 'شاحن' }
};

test('bulkProductUpdate validates inputs and applies price, warranty, stock, visibility and metadata patches cleanly', () => {
  assert.equal(bulk.validateBulkProductPatch({ field: 'price', mode: 'set', value: -5 }).valid, false);
  assert.equal(bulk.validateBulkProductPatch({ field: 'price', mode: 'percent', value: -100 }).valid, false);
  assert.equal(bulk.validateBulkProductPatch({ field: 'warranty_months', warranty_months: 200 }).valid, false);

  // Price percentage increase (+10%)
  const pctCheck = bulk.validateBulkProductPatch({ field: 'price', mode: 'percent', value: 10 });
  assert.equal(pctCheck.valid, true);
  const pctUpdated = bulk.applyBulkPatchToProduct(sampleProduct, pctCheck.patch);
  assert.equal(pctUpdated.price, 385);
  assert.equal(pctUpdated.discount_percentage, 14);

  // Price fixed set (250)
  const setUpdated = bulk.applyBulkPatchToProduct(sampleProduct, { field: 'price', mode: 'set', value: 250 });
  assert.equal(setUpdated.price, 250);
  assert.equal(setUpdated.discount_percentage, 44);

  // Price delta (-500 clamps at 0 and marks in_stock false)
  const clamped = bulk.applyBulkPatchToProduct(sampleProduct, { field: 'price', mode: 'delta', value: -500 });
  assert.equal(clamped.price, 0);
  assert.equal(clamped.in_stock, false);

  // Warranty set to 0 removes warranty_months and clears stale specs['الضمان']
  const noWarranty = bulk.applyBulkPatchToProduct(sampleProduct, { field: 'warranty_months', warranty_months: 0 });
  assert.equal(noWarranty.warranty_months, 0);
  assert.equal(noWarranty.specs['الضمان'], undefined);
  assert.equal(noWarranty.quick_specs['الضمان'], undefined);
  assert.equal(noWarranty.specs['النوع'], 'شاحن');

  // Warranty set to 6 updates both warranty_months and existing spec
  const sixMonths = bulk.applyBulkPatchToProduct(sampleProduct, { field: 'warranty_months', warranty_months: 6 });
  assert.equal(sixMonths.warranty_months, 6);
  assert.equal(sixMonths.specs['الضمان'], '6 شهور');
  assert.equal(sixMonths.quick_specs['الضمان'], '6 شهور');

  // Clear original price
  const noOrig = bulk.applyBulkPatchToProduct(sampleProduct, { field: 'original_price', mode: 'clear' });
  assert.equal(noOrig.original_price, undefined);
  assert.equal(noOrig.discount_percentage, undefined);
  assert.equal(noOrig.is_flash_sale, false);
});

test('server/store bulkUpdateProducts executes single-statement batch UPDATE, cleans warranty specs, and records audit log', async () => {
  const capturedQueries = [];
  const dbRows = [
    {
      id: 'p1',
      price: '350',
      old_price: '450',
      stock_quantity: 5,
      is_active: true,
      is_featured: false,
      is_preowned: false,
      brand: 'ONMUST',
      category: 'chargers_cables',
      warranty: '12 شهور',
      specs: {
        'النوع': 'شاحن',
        'الضمان': '12 شهور من متجر جو ستور',
        __product_data: { warranty_months: 12, condition: 'brand_new' }
      }
    },
    {
      id: 'p2',
      price: '200',
      old_price: null,
      stock_quantity: 8,
      is_active: true,
      is_featured: false,
      is_preowned: false,
      brand: 'Anker',
      category: 'chargers_cables',
      warranty: null,
      specs: {
        'النوع': 'كابل',
        __product_data: { warranty_months: 0, condition: 'brand_new' }
      }
    }
  ];

  const sql = Object.assign(
    async (strings, ...params) => {
      capturedQueries.push({ query: strings.join('?'), params });
      return [];
    },
    {
      query: async (query, params) => {
        capturedQueries.push({ query, params });
        if (query.includes('SELECT id, price')) return dbRows;
        return [];
      }
    }
  );

  const { neonDb } = compile(
    'server/store.ts',
    {
      '@neondatabase/serverless': { neon: () => sql },
      '../src/utils/deliveryAddress.js': {},
      '../src/utils/nlpSearch/index.js': { getJoeStoreSearchEngine: () => ({ search: () => ({ total_hits: 0, results: [] }) }) },
      './orderWrites.js': {},
      './whatsappCrm.js': {},
      './paymentGateway.js': {},
      './monitoring.js': { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} }
    },
    s => s.replace(/const DB_URL\s*=[\s\S]*?const sql = neon\(DB_URL\);/, 'const sql = neon("mock://bulk");')
  );

  // 1. Bulk set warranty_months = 0
  const resZero = await neonDb.bulkUpdateProducts(
    ['p1', 'p2'],
    { field: 'warranty_months', warranty_months: 0 },
    { id: 'admin-1', name: 'Abdo' }
  );
  assert.deepEqual(resZero, { success: true, updatedCount: 2 });

  const updateCall = capturedQueries.find(c => /UPDATE products AS p/i.test(c.query));
  assert.ok(updateCall, 'must run batch UPDATE via jsonb_to_recordset');
  assert.match(updateCall.query, /jsonb_to_recordset/);
  const payload = JSON.parse(updateCall.params[0]);
  assert.equal(payload.length, 2);
  assert.equal(payload[0].warranty, null);
  assert.equal(payload[0].specs['الضمان'], undefined);
  assert.equal(payload[0].specs.__product_data.warranty_months, 0);
  assert.equal(payload[0].specs['النوع'], 'شاحن');

  const auditCall = capturedQueries.find(c => /PRODUCTS_BULK_UPDATED/.test(JSON.stringify(c.params)));
  assert.ok(auditCall, 'must log PRODUCTS_BULK_UPDATED audit entry');

  // 2. Bulk update price by +20%
  capturedQueries.length = 0;
  const resPrice = await neonDb.bulkUpdateProducts(
    ['p1', 'p2'],
    { field: 'price', mode: 'percent', value: 20 },
    { id: 'admin-1', name: 'Abdo' }
  );
  assert.deepEqual(resPrice, { success: true, updatedCount: 2 });
  const priceUpdateCall = capturedQueries.find(c => /UPDATE products AS p/i.test(c.query));
  const pricePayload = JSON.parse(priceUpdateCall.params[0]);
  assert.equal(pricePayload[0].price, 420);
  assert.equal(pricePayload[1].price, 240);
});

test('api/store enforces products permission for bulkUpdateProducts and forwards verified actor', async () => {
  const monMock = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const pricingMock = { sanitizeUploadedImage: x => x, calculateServerShippingFee: () => 35, validateAndComputeCouponDiscount: () => ({ discount: 0 }) };
  const rateMock = { extractClientIp: () => '127.0.0.1', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} };
  const gw = compile('server/paymentGateway.ts', {
    './whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
    './monitoring.js': monMock,
    './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
  });
  const address = compile('src/utils/deliveryAddress.ts');

  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: {}, mapRowToOrder: r => r },
    '../server/whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': monMock,
    '../server/pricing.js': pricingMock,
    '../server/rateLimit.js': rateMock,
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': {},
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {}, endAllSessions: async () => {}, clearSessionCookie() {} }
  });

  const denySql = () => { throw new Error('Authorization must run before SQL'); };
  const res = { setHeader() {} };
  const limited = { id: 'staff-1', name: 'Limited', role: 'customer', admin_permissions: ['orders'] };
  const productStaff = { id: 'staff-2', name: 'Catalog Staff', role: 'customer', admin_permissions: ['products'] };

  await assert.rejects(
    execute({}, res, { method: 'bulkUpdateProducts', args: [['p1'], { field: 'warranty_months', warranty_months: 6 }] }, { user: null, sql: denySql, store: {} }),
    e => e.status === 403
  );
  await assert.rejects(
    execute({}, res, { method: 'bulkUpdateProducts', args: [['p1'], { field: 'warranty_months', warranty_months: 6 }] }, { user: limited, sql: denySql, store: {} }),
    e => e.status === 403
  );

  let capturedArgs;
  const store = {
    bulkUpdateProducts: async (...args) => {
      capturedArgs = args;
      return { success: true, updatedCount: 2 };
    }
  };
  const ok = await execute(
    {},
    res,
    { method: 'bulkUpdateProducts', args: [['p1', 'p2'], { field: 'warranty_months', warranty_months: 6 }] },
    { user: productStaff, sql: denySql, store }
  );
  assert.deepEqual(ok, { success: true, updatedCount: 2 });
  assert.deepEqual(capturedArgs[0], ['p1', 'p2']);
  assert.equal(capturedArgs[2].id, 'staff-2');
});

test('excelParser defaults warranty_months to 0 rather than inventing 12 months', () => {
  const src = fs.readFileSync(new URL('../src/utils/excelParser.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /warranty_months.*\|\|\s*12/);
  assert.match(src, /warranty_months > 0 \? \{ 'الضمان'/);
});
