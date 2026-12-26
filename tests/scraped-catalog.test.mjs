import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createRequire } from 'node:module';
import * as access from '../lib/access.js';
import * as totp from '../lib/totp.js';
import { passwordHash, passwordMatches } from '../lib/session.js';

const require = createRequire(import.meta.url);

function compile(file, mocks = {}, transform = x => x) {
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
  new Function('require', 'module', 'exports', code)(id => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

function mockSql() {
  const calls = [];
  const queue = [];
  const queryQueue = [];
  const fn = async (strings, ...params) => {
    const query = strings.join('?');
    calls.push({ kind: 'tag', query, params });
    return queue.length ? queue.shift() : [];
  };
  const sql = Object.assign(fn, {
    query: async (query, params = []) => {
      calls.push({ kind: 'query', query, params });
      return queryQueue.length ? queryQueue.shift() : [];
    }
  });
  return { sql, calls, queue, queryQueue };
}

function loadStore(sql) {
  return compile('server/store.ts', {
    '@neondatabase/serverless': { neon: () => sql },
    '../src/utils/nlpSearch/index.js': { getJoeStoreSearchEngine: () => ({ search: () => ({ hits: [] }) }) },
    '../src/utils/deliveryAddress.js': {},
    '../src/utils/deliveryAddress': {},
    './orderWrites.js': {},
    './whatsappCrm.js': {},
    './paymentGateway.js': {},
    './monitoring.js': { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} }
  });
}

test('getScrapedProducts uses explicit columns, pagination, and returns matched product info', async () => {
  const { sql, calls, queue, queryQueue } = mockSql();
  const { neonDb } = loadStore(sql);

  const sampleRow = {
    id: 'scr-zoka-soundcore-p30i',
    source_site: 'zoka',
    source_domain: 'zoka.co/collections/sounds',
    source_url: 'https://zoka.co/products/soundcore-p30i',
    sku: 'A3959',
    model_name: 'Soundcore P30i',
    name_ar: 'Anker Soundcore P30i',
    name_en: 'Anker Soundcore P30i',
    brand: 'Soundcore',
    source_category: 'Sounds / Earbuds',
    source_categories: ['Sounds', 'Earbuds'],
    suggested_category: 'headsets',
    source_price: 2150,
    source_currency: 'EGP',
    source_in_stock: true,
    images: [
      'https://cdn.shopify.com/1.jpg',
      'https://cdn.shopify.com/2.jpg',
      'https://cdn.shopify.com/3.jpg',
      'https://cdn.shopify.com/4.jpg'
    ],
    description_ar: 'سماعة ANC',
    description_en: 'ANC Earbuds',
    features: ['45dB ANC', 'Bluetooth 5.4'],
    specs: { Bluetooth: '5.4' },
    variants: [],
    extra_data: {},
    status: 'already_in_store',
    matched_product_id: 'prod-soundcore-p30i',
    approved_product_id: null,
    scraped_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z'
  };

  // ensureScrapedCatalogSchema executes 6 sql.query DDL calls first
  for (let i = 0; i < 7; i++) queryQueue.push([]);
  queryQueue.push([sampleRow]);
  queryQueue.push([{ total: 1 }]);
  queryQueue.push([{ source_site: 'zoka', count: 1, pending: 0, approved: 0, matched: 1 }]);
  queryQueue.push([{ status: 'already_in_store', count: 1 }]);
  queryQueue.push([{ brand: 'Soundcore', count: 1 }]);
  queryQueue.push([{ category: 'headsets', count: 1 }]);
  queue.push([{ id: 'prod-soundcore-p30i', name_ar: 'سماعة P30i', price: 2299, is_active: true, images_count: 1 }]);

  const res = await neonDb.getScrapedProducts({ sourceSite: 'zoka', limit: 24, offset: 0 });
  assert.equal(res.total, 1);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].images.length, 4);
  assert.equal(res.items[0].matched_product_summary?.images_count, 1);
  const selectCall = calls.find(c => c.query.includes('FROM scraped_products WHERE'));
  assert.ok(selectCall && !selectCall.query.includes('SELECT *'));
});

test('approveScrapedProduct saves ALL selected images and requires valid selling price', async () => {
  const { sql, calls, queryQueue } = mockSql();
  const { neonDb } = loadStore(sql);

  const fourImages = [
    'https://cdn.example.com/1.jpg',
    'https://cdn.example.com/2.jpg',
    'https://cdn.example.com/3.jpg',
    'https://cdn.example.com/4.jpg'
  ];

  // Missing price while active -> fails
  for (let i = 0; i < 7; i++) queryQueue.push([]);
  queryQueue.push([{
    id: 'scr-anker-a2123',
    source_site: 'anker',
    source_domain: 'www.anker.com',
    source_url: 'https://www.anker.com/products/a2123',
    name_ar: 'Anker 60W Charger',
    name_en: 'Anker 60W Charger',
    brand: 'Anker',
    suggested_category: 'chargers',
    images: fourImages,
    features: ['60W 6-Port'],
    specs: { Power: '60W' },
    variants: [],
    status: 'pending'
  }]);
  const bad = await neonDb.approveScrapedProduct('scr-anker-a2123', { price: 0, is_active: true }, { id: 'adm-1', name: 'Admin' });
  assert.equal(bad.success, false);

  // Valid price -> inserts into products with all 4 images and updates scraped_products
  queryQueue.push([{
    id: 'scr-anker-a2123',
    source_site: 'anker',
    source_domain: 'www.anker.com',
    source_url: 'https://www.anker.com/products/a2123',
    name_ar: 'شاحن أنكر 60 وات',
    name_en: 'Anker 60W Charger',
    brand: 'Anker',
    suggested_category: 'chargers',
    images: fourImages,
    features: ['60W 6-Port', 'PowerIQ'],
    specs: { Power: '60W' },
    variants: [{ color: 'Black' }],
    status: 'pending'
  }]);
  const ok = await neonDb.approveScrapedProduct('scr-anker-a2123', {
    name_ar: 'شاحن أنكر 60 وات',
    price: 1850,
    stock: 8,
    images: fourImages
  }, { id: 'adm-1', name: 'Admin' });

  assert.equal(ok.success, true);
  assert.equal(ok.product?.price, 1850);
  assert.deepEqual(ok.product?.images, fourImages);
  const insertProd = calls.find(c => c.query.includes('INSERT INTO products'));
  assert.ok(insertProd, 'must insert approved product into products');
  assert.ok(insertProd.params.includes(JSON.stringify(fourImages)));
  const updateScraped = calls.find(c => c.query.includes("SET status = 'approved'"));
  assert.ok(updateScraped, 'must mark scraped row approved while keeping it in scraped_products');
});

test('api/store enforces scraped_catalog RBAC and strips unsafe image URLs on approval', async () => {
  const address = compile('src/utils/deliveryAddress.ts');
  const monMock = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const pricing = compile('server/pricing.ts', { '../src/data/governorates.js': { egyptianGovernorates: [], findAddressGovernorate: () => null }, '../src/utils/deliveryAddress.js': address });
  const rateMock = { extractClientIp: () => '127.0.0.1', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} };
  const gw = compile('server/paymentGateway.ts', { './whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) }, './monitoring.js': monMock, './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) } });

  let capturedApproveArgs = null;
  const mockStore = {
    approveScrapedProduct: async (...args) => { capturedApproveArgs = args; return { success: true }; }
  };

  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: mockStore, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': monMock,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': rateMock,
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': {},
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {}, endSession: async () => {}, endAllSessions: async () => {} }
  });

  const res = { setHeader() {} };
  const scraperStaff = { id: 'staff-s', name: 'Scraper Staff', role: 'customer', email: 's@example.com', admin_permissions: ['scraped_catalog'] };
  const unrelatedStaff = { id: 'staff-o', name: 'Order Staff', role: 'customer', email: 'o@example.com', admin_permissions: ['orders'] };

  await assert.rejects(
    execute({}, res, { method: 'approveScrapedProduct', args: ['scr-1', { price: 500 }] }, { user: unrelatedStaff, sql: async () => [], store: mockStore }),
    e => e.status === 403
  );

  await assert.rejects(
    execute({}, res, { method: 'approveScrapedProduct', args: ['scr-1', { price: -5 }] }, { user: scraperStaff, sql: async () => [], store: mockStore }),
    e => e.status === 400
  );

  await execute({}, res, {
    method: 'approveScrapedProduct',
    args: ['scr-1', {
      price: 999,
      images: [
        'https://cdn.example.com/1.jpg',
        'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
        'https://cdn.example.com/2.jpg',
        '/product-images/local.webp'
      ]
    }]
  }, { user: scraperStaff, sql: async () => [], store: mockStore });

  assert.deepEqual(capturedApproveArgs[1].images, [
    'https://cdn.example.com/1.jpg',
    'https://cdn.example.com/2.jpg',
    '/product-images/local.webp'
  ]);
  assert.equal(capturedApproveArgs[2].id, 'staff-s');
});

test('deleteProduct removes row from Postgres products, resets scraped links, logs audit, and enforces products RBAC', async () => {
  const { sql, calls, queue } = mockSql();
  const { neonDb } = loadStore(sql);

  queue.push([{ id: 'prod-del-1', name_ar: 'شاحن محذوف', name_en: 'Deleted Charger', brand: 'Anker', category: 'chargers', price: 450 }]);
  const ok = await neonDb.deleteProduct('prod-del-1', { id: 'adm-1', name: 'Admin' });
  assert.equal(ok, true);
  assert.ok(calls.some(c => c.query.includes('DELETE FROM products WHERE id =') && c.params.includes('prod-del-1')));
  assert.ok(calls.some(c => c.query.includes('UPDATE scraped_products') && c.params.includes('prod-del-1')));
  assert.ok(calls.some(c => c.query.includes('INSERT INTO audit_log') && c.params.includes('PRODUCT_DELETED')));

  const address = compile('src/utils/deliveryAddress.ts');
  const monMock = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
  const pricing = compile('server/pricing.ts', { '../src/data/governorates.js': { egyptianGovernorates: [], findAddressGovernorate: () => null }, '../src/utils/deliveryAddress.js': address });
  const rateMock = { extractClientIp: () => '127.0.0.1', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} };
  const gw = compile('server/paymentGateway.ts', { './whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) }, './monitoring.js': monMock, './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) } });

  let capturedDelete = null;
  const mockStore = {
    deleteProduct: async (...args) => { capturedDelete = args; return true; }
  };
  const { execute } = compile('api/store.ts', {
    '../server/store.js': { neonDb: mockStore, mapRowToOrder: r => r, logAudit: async () => {} },
    '../server/whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
    '../server/paymentGateway.js': gw,
    '../server/monitoring.js': monMock,
    '../server/pricing.js': pricing,
    '../server/rateLimit.js': rateMock,
    '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
    '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': {},
    '../lib/totp.js': totp,
    '../lib/session.js': { database: () => ({}), currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {}, endSession: async () => {}, endAllSessions: async () => {} }
  });

  const res = { setHeader() {} };
  const prodStaff = { id: 'staff-p', name: 'Products Staff', role: 'customer', email: 'p@example.com', admin_permissions: ['products'] };
  const unrelatedStaff = { id: 'staff-o', name: 'Orders Staff', role: 'customer', email: 'o@example.com', admin_permissions: ['orders'] };

  await assert.rejects(
    execute({}, res, { method: 'deleteProduct', args: ['prod-del-1'] }, { user: unrelatedStaff, sql: async () => [], store: mockStore }),
    e => e.status === 403
  );
  await assert.rejects(
    execute({}, res, { method: 'deleteProduct', args: ['   '] }, { user: prodStaff, sql: async () => [], store: mockStore }),
    e => e.status === 400
  );
  const resVal = await execute({}, res, { method: 'deleteProduct', args: ['prod-del-1'] }, { user: prodStaff, sql: async () => [], store: mockStore });
  assert.equal(resVal, true);
  assert.equal(capturedDelete[0], 'prod-del-1');
  assert.equal(capturedDelete[1].id, 'staff-p');
});

test('AdminShell exposes scraped_catalog section and ScrapedCatalogPanel renders all multi-image previews', () => {
  const icons = new Proxy({}, { get: () => () => null });
  const { adminSections } = compile('src/pages/admin/AdminShell.tsx', {
    react: React,
    'lucide-react': icons,
    '../../components/JoeStoreLogo': { JoeStoreLogo: () => null },
    '../../utils/nlpSearch': { smartTextMatches: (q, t) => !q || String(t).toLowerCase().includes(String(q).toLowerCase()) },
    './adminSearchIndex': { normalizeAdminQuery: q => String(q || ''), searchAdminDeepIndex: () => [] }
  });
  const section = adminSections.find(s => s[0] === 'scraped_catalog');
  assert.ok(section, 'AdminShell must register scraped_catalog section');
  assert.equal(section[1], 'كتالوج الويب سكرابينج');

  const sampleItems = [{
    id: 'scr-zoka-p30i',
    source_site: 'zoka',
    source_domain: 'zoka.co/collections/sounds',
    source_url: 'https://zoka.co/products/anker-soundcore-p30i',
    sku: 'A3959',
    name_ar: 'Anker Soundcore P30i',
    name_en: 'Anker Soundcore P30i',
    brand: 'Anker',
    source_category: 'Audio & Sounds',
    source_categories: ['Audio & Sounds'],
    suggested_category: 'headsets',
    source_price: 2150,
    source_currency: 'EGP',
    source_in_stock: true,
    images: [
      'https://cdn.shopify.com/1.jpg',
      'https://cdn.shopify.com/2.jpg',
      'https://cdn.shopify.com/3.jpg',
      'https://cdn.shopify.com/4.jpg'
    ],
    description_ar: 'وصف تجريبي',
    description_en: 'Sample description',
    features: ['ANC 42dB'],
    specs: { Bluetooth: '5.4' },
    variants: [],
    status: 'pending',
    scraped_at: '2026-12-08T00:00:00Z',
    updated_at: '2026-12-08T00:00:00Z'
  }];
  const summary = {
    total: 1,
    by_site: [{ source_site: 'zoka', count: 1, pending: 1, approved: 0, matched: 0 }],
    by_status: { pending: 1 },
    brands: [{ brand: 'Anker', count: 1 }],
    categories: [{ category: 'headsets', count: 1 }]
  };
  const states = [sampleItems, 1, summary, false];
  let idx = 0;
  const reactMock = {
    ...React,
    default: React,
    useState: init => [idx < states.length ? states[idx++] : (typeof init === 'function' ? init() : init), () => {}],
    useEffect: () => {},
    useCallback: fn => fn,
    useMemo: fn => fn()
  };

  const categories = compile('src/utils/categories.ts');
  const { ScrapedCatalogPanel } = compile('src/pages/admin/ScrapedCatalogPanel.tsx', {
    react: reactMock,
    'lucide-react': icons,
    '../../context/StoreContext': { useStore: () => ({ products: [], refreshCatalog: () => {}, settings: {} }) },
    '../../context/LanguageContext': { useLanguage: () => ({ formatPrice: v => `${v} ج.م` }) },
    '../../services/neonDb': { neonDb: {} },
    '../../utils/categories': categories,
    '../../components/Pagination': { Pagination: () => null }
  });

  const html = renderToString(React.createElement(ScrapedCatalogPanel));
  assert.match(html, /مخزن الويب سكرابينج/);
  assert.match(html, /Anker Soundcore P30i/);
  assert.match(html, /4(?:<!-- -->)? صور/);
  assert.match(html, /اعتماد وتحديد السعر/);
  assert.match(html, /https:\/\/cdn\.shopify\.com\/4\.jpg/);
  for (const label of [
    'elshennawy.com',
    'targetstoreg.com',
    'kimostore.net',
    'vontx.com',
    'juomla.net/en',
    'shiftstore-eg.com',
    'hardwaremarket.net',
    'handasia.net',
    'three-egypt.com',
    'makerselectronics.com',
    'raneen.com',
    '3rafoty.com'
  ]) {
    assert.ok(html.includes(label), `ScrapedCatalogPanel must include Batch 3 domain ${label}`);
  }
});
