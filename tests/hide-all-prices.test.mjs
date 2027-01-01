import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as access from '../lib/access.js';
import { passwordHash, passwordMatches } from '../lib/session.js';
import * as totp from '../lib/totp.js';
import { handleMetaFeed } from '../server/feeds.js';

const require = createRequire(import.meta.url);
function compile(file, mocks = {}) {
  const filename = fileURLToPath(new URL('../' + file, import.meta.url));
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      jsx: ts.JsxEmit.ReactJSX
    }
  }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)(id => mocks[id] || require(id), module, module.exports);
  return module.exports;
}

const enricher = compile('src/utils/amazonEnricher.ts');
const whatsapp = compile('src/utils/whatsappService.ts', { './browserStorage': { readStoredArray: () => [], writeStoredJson: () => true, isStoredNotification: () => true } });
const seo = compile('src/utils/seo.ts');
const searchIdx = compile('src/pages/admin/adminSearchIndex.ts');
const address = compile('src/utils/deliveryAddress.ts');
const monMock = { fetchWithTimeout: fetch, logStructured() {}, recordOperationalAlert: async () => {} };
const pricingMock = { sanitizeUploadedImage: x => x, calculateServerShippingFee: () => 35, validateAndComputeCouponDiscount: () => ({ discount: 0 }) };
const rateMock = { extractClientIp: () => '127.0.0.1', checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }), clearRateLimit: async () => {} };
const gw = compile('server/paymentGateway.ts', {
  './whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
  './monitoring.js': monMock,
  './metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) }
});
const { execute } = compile('api/store.ts', {
  '../server/store.js': { neonDb: {}, mapRowToOrder: r => r },
  '../server/whatsappCrm.js': { buildServerOrderWhatsAppMessage: () => '', dispatchWhatsAppViaCrm: async () => ({}), resolveCrmConfig: () => ({ configured: false }) },
  '../server/paymentGateway.js': gw,
  '../server/monitoring.js': monMock,
  '../server/pricing.js': pricingMock,
  '../server/rateLimit.js': rateMock,
  '../server/jobs.js': { enqueueBackgroundJob: async () => ({ queued: true }) },
  '../server/metaCapi.js': { sendMetaConversionEvent: async () => ({ sent: false }) },
  '../server/aiAgent/rag.js': { syncSingleProductToRag: async () => {} },
  '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
  '../lib/access.js': access,
  '../src/utils/deliveryAddress.js': address,
  '../server/orderWrites.js': {},
  '../lib/totp.js': totp,
  '../lib/session.js': { database: () => { throw new Error('No DB'); }, currentUser: () => null, passwordMatches, passwordHash, pendingSecondFactor: async () => null, issueSession: async () => {}, endAllSessions: async () => {}, clearSessionCookie() {} }
});

const fmt = v => `${v} ج.م`;
const res = { setHeader() {} };
const denySql = () => { throw new Error('Unexpected SQL'); };

test('hide_all_prices replaces price labels, disables purchase, and builds WhatsApp inquiry URL', () => {
  const sample = { id: 'p-1', sku: 'SKU-1', name_ar: 'شاحن أنكر 30 واط', name_en: 'Anker 30W', price: 500, stock: 5, in_stock: true, is_active: true };
  assert.equal(enricher.priceLabel(sample, 'ar', fmt, false), '500 ج.م');
  assert.equal(enricher.canPurchaseProduct(sample, false), true);
  assert.equal(enricher.priceLabel(sample, 'ar', fmt, true), enricher.ASK_PRICE_WHATSAPP_AR);
  assert.equal(enricher.priceLabel(sample, 'en', fmt, true), enricher.ASK_PRICE_WHATSAPP_EN);
  assert.equal(enricher.canPurchaseProduct(sample, true), false);

  const url = whatsapp.buildWhatsAppPriceInquiryUrl('01554826209', sample, 'ar', 'https://www.joestore-eg.com/product/p-1');
  assert.ok(url.startsWith('https://wa.me/201554826209?text='));
  const decoded = decodeURIComponent(url.split('?text=')[1]);
  assert.match(decoded, /شاحن أنكر 30 واط/);
  assert.match(decoded, /SKU-1/);
  assert.match(decoded, /https:\/\/www\.joestore-eg\.com\/product\/p-1/);
});

test('buildProductJsonLd strips price and currency when hide_all_prices is enabled', () => {
  const prod = { id: 'p-1', name_ar: 'منتج', price: 999, in_stock: true, images: ['/img.jpg'], category: 'chargers' };
  const visible = seo.buildProductJsonLd('https://www.joestore-eg.com', prod, { hide_all_prices: false }, 'ar')[0];
  assert.equal(visible.offers.price, 999);
  assert.equal(visible.offers.priceCurrency, 'EGP');

  const hidden = seo.buildProductJsonLd('https://www.joestore-eg.com', prod, { hide_all_prices: true }, 'ar')[0];
  assert.equal(hidden.offers.price, undefined);
  assert.equal(hidden.offers.priceCurrency, undefined);
});

test('api/store masks public prices, preserves admin prices, allows products-section toggle, and blocks checkout', async () => {
  let savedSettings = { store_name_ar: 'JOE', hide_all_prices: false, shipping_fee_default: 35 };
  const productRow = {
    id: 'p-1',
    name_ar: 'شاحن',
    price: 450,
    original_price: 600,
    discount_percentage: 25,
    cost_price: 300,
    model_variants: [{ name: 'Black', id: 'p-1', price: 450 }]
  };
  const store = {
    getStoreSettings: async () => savedSettings,
    updateStoreSettings: async (next) => { savedSettings = next; return { success: true }; },
    getProducts: async () => ({ total: 1, products: [structuredClone(productRow)] }),
    getProductById: async () => structuredClone(productRow)
  };
  const productsStaff = { id: 'u1', email: 'p@example.invalid', role: 'customer', admin_permissions: ['products'] };

  // Products staff toggles hide_all_prices ON
  const toggledOn = await execute({}, res, { method: 'updateStoreSettings', args: [{ hide_all_prices: true }] }, { user: productsStaff, sql: denySql, store });
  assert.equal(toggledOn.success, true);
  assert.equal(savedSettings.hide_all_prices, true);

  // Unrelated settings save omitting hide_all_prices preserves it
  await execute({}, res, { method: 'updateStoreSettings', args: [{ store_name_ar: 'JOE Updated' }] }, { user: productsStaff, sql: denySql, store });
  assert.equal(savedSettings.hide_all_prices, true);

  // Public getStoreSettings exposes boolean flag
  const publicSettings = await execute({}, res, { method: 'getStoreSettings', args: [] }, { user: null, sql: denySql, store });
  assert.equal(publicSettings.hide_all_prices, true);

  // Public getProducts & getProductById mask all prices and variant prices
  const guestList = await execute({}, res, { method: 'getProducts', args: [{}] }, { user: null, sql: denySql, store });
  assert.equal(guestList.products[0].price, 0);
  assert.equal(guestList.products[0].original_price, undefined);
  assert.equal(guestList.products[0].discount_percentage, undefined);
  assert.equal(guestList.products[0].model_variants[0].price, undefined);
  assert.equal(guestList.products[0].cost_price, undefined);

  const guestOne = await execute({}, res, { method: 'getProductById', args: ['p-1'] }, { user: null, sql: denySql, store });
  assert.equal(guestOne.price, 0);
  assert.equal(guestOne.original_price, undefined);

  // Privileged products admin still receives original prices safely
  const adminList = await execute({}, res, { method: 'getProducts', args: [{}] }, { user: productsStaff, sql: denySql, store });
  assert.equal(adminList.products[0].price, 450);
  assert.equal(adminList.products[0].original_price, 600);
  assert.equal(adminList.products[0].cost_price, 300);

  // Public checkout is rejected while prices are hidden
  await assert.rejects(
    execute(
      { headers: {} },
      res,
      {
        method: 'createOrder',
        args: [{
          customer_name: 'أحمد',
          customer_phone: '01012345678',
          address_details: 'المنصورة',
          payment_method: 'credit_card',
          items: [{ product: { id: 'p-1', price: 450 }, quantity: 1 }]
        }]
      },
      { user: null, sql: denySql, store }
    ),
    e => e.status === 400 && /الواتساب/.test(e.message)
  );

  // Restore prices ON
  await execute({}, res, { method: 'updateStoreSettings', args: [{ hide_all_prices: false }] }, { user: productsStaff, sql: denySql, store });
  assert.equal(savedSettings.hide_all_prices, false);
  const guestRestored = await execute({}, res, { method: 'getProducts', args: [{}] }, { user: null, sql: denySql, store });
  assert.equal(guestRestored.products[0].price, 450);
  assert.equal(guestRestored.products[0].original_price, 600);
});

test('meta feed returns zero priced rows when hideAllPrices is enabled', async () => {
  let body = '';
  const mockRes = {
    setHeader() {},
    status() { return this; },
    send(payload) { body = String(payload); return payload; }
  };
  await handleMetaFeed({ url: '/meta-feed.csv?format=csv', headers: { host: 'www.joestore-eg.com' } }, mockRes, {
    hideAllPrices: true,
    products: [{ id: 'p-1', name_ar: 'شاحن', price: 500, stock_quantity: 5, images: ['/a.jpg'] }]
  });
  const lines = body.replace(/^\uFEFF/, '').trim().split('\n');
  assert.equal(lines.length, 1); // header only
});

test('admin deep search finds hide-all-prices button and enforces products RBAC', () => {
  const denied = searchIdx.searchAdminDeepIndex('اخفاء الاسعار', ['orders', 'settings']);
  assert.equal(denied.some(h => h.id === 'prod-hide-all-prices-whatsapp'), false);

  const permitted = searchIdx.searchAdminDeepIndex('اسال عن السعر واتساب', ['products']);
  assert.ok(permitted.some(h => h.id === 'prod-hide-all-prices-whatsapp' && h.section === 'products'));
});
