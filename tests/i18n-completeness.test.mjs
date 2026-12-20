import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
import React from 'react';
import { renderToString } from 'react-dom/server';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const noop = () => {};

function createLoader(extraMocks = {}) {
  const localCache = new Map();
  function load(relative) {
    const filename = path.join(root, relative);
    if (localCache.has(filename)) return localCache.get(filename);
    const mod = { exports: {} };
    localCache.set(filename, mod.exports);
    const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      fileName: filename,
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        esModuleInterop: true
      }
    }).outputText;

    const localRequire = (id) => {
      if (Object.prototype.hasOwnProperty.call(extraMocks, id)) return extraMocks[id];
      if (id === 'lucide-react') return new Proxy({}, { get: () => (props) => React.createElement('svg', props) });
      if (id === 'canvas-confetti') return noop;
      if (!id.startsWith('.')) return require(id);
      const resolvedBase = path.resolve(path.dirname(filename), id);
      const candidates = [
        resolvedBase,
        resolvedBase + '.ts',
        resolvedBase + '.tsx',
        resolvedBase + '.js',
        resolvedBase.replace(/\.js$/, '.ts'),
        resolvedBase.replace(/\.js$/, '.tsx'),
      ];
      const actual = candidates.find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
      if (!actual) return require(id);
      return load(path.relative(root, actual));
    };

    new Function('require', 'module', 'exports', code)(localRequire, mod, mod.exports);
    localCache.set(filename, mod.exports);
    return mod.exports;
  }
  return load;
}

const sampleProduct = {
  id: 'prod-iphone-16-pro-en-test',
  sku: 'IP16P-256',
  name_ar: 'هاتف iPhone 16 Pro سعة 256GB جديد',
  name_en: 'Apple iPhone 16 Pro 256GB Brand New',
  brand: 'Apple',
  category: 'iphones',
  condition: 'brand_new',
  model_name: 'iPhone 16 Pro',
  storage: '256GB',
  available_storages: ['256GB', '512GB'],
  color_ar: 'تيتانيوم صحراوي',
  color_en: 'Desert Titanium',
  color_hex: '#C29B7B',
  available_colors: [
    { name_ar: 'تيتانيوم صحراوي', name_en: 'Desert Titanium', hex: '#C29B7B' },
    { name_ar: 'أسود', name_en: 'Black Titanium', hex: '#111827' }
  ],
  price: 54000,
  original_price: 58000,
  discount_percentage: 7,
  stock: 8,
  in_stock: true,
  is_active: true,
  is_featured: true,
  images: ['/product-images/cat-iphone-16pm.jpg'],
  description_ar: 'هاتف iPhone 16 Pro أصلي بشاشة ProMotion وأداء فائق',
  description_en: 'Genuine Apple iPhone 16 Pro with Super Retina XDR display',
  warranty: '12 شهر ضمان وكيل',
  warranty_en: '12-Month Official Warranty',
  warranty_months: 12,
  rating: 4.9,
  reviews_count: 14,
  specs: { 'الشاشة': '6.3 بوصة OLED', 'المعالج': 'A18 Pro', 'الضمان': '12 شهر ضمان وكيل' },
  specs_ar: { 'الشاشة': '6.3 بوصة OLED', 'المعالج': 'A18 Pro', 'الضمان': '12 شهر ضمان وكيل' },
  specs_en: { 'Display': '6.3-inch OLED', 'Processor': 'A18 Pro', 'Warranty': '12-Month Official Warranty' },
  quick_specs: { 'الشاشة': '6.3 بوصة', 'المعالج': 'A18 Pro' },
  quick_specs_ar: { 'الشاشة': '6.3 بوصة', 'المعالج': 'A18 Pro' },
  quick_specs_en: { 'Display': '6.3-inch', 'Processor': 'A18 Pro' },
  about_item: ['شاشة متطورة بتردد 120Hz', 'معالج A18 Pro للألعاب والتصوير'],
  about_item_ar: ['شاشة متطورة بتردد 120Hz', 'معالج A18 Pro للألعاب والتصوير'],
  about_item_en: ['Advanced 120Hz ProMotion display', 'A18 Pro chip for pro photography'],
  feature_banners: [
    {
      image_url: '/product-images/cat-iphone-16pm.jpg',
      tag: 'كاميرا احترافية',
      tag_ar: 'كاميرا احترافية',
      tag_en: 'Pro Camera System',
      title: 'تصوير سينمائي بدقة 4K',
      title_ar: 'تصوير سينمائي بدقة 4K',
      title_en: '4K Dolby Vision Video',
      subtitle: 'ثبات فائق وألوان دقيقة',
      subtitle_ar: 'ثبات فائق وألوان دقيقة',
      subtitle_en: 'Studio stabilization and color precision',
      description: 'مستشعر متطور للتصوير الليلي.',
      description_ar: 'مستشعر متطور للتصوير الليلي.',
      description_en: 'Advanced low-light tetraprism sensor.'
    }
  ]
};

const peerProduct = {
  ...sampleProduct,
  id: 'prod-iphone-15-pro',
  name_ar: 'هاتف iPhone 15 Pro سعة 256GB',
  name_en: 'Apple iPhone 15 Pro 256GB',
  model_name: 'iPhone 15 Pro',
  specs_en: { 'Display': '6.1-inch OLED', 'Processor': 'A17 Pro', 'Warranty': '6-Month Warranty' },
  quick_specs_en: { 'Display': '6.1-inch', 'Processor': 'A17 Pro' }
};

test('amazonEnricher switches about_item, quick_specs, feature_banners, and comparison rows cleanly between AR and EN', () => {
  const load = createLoader();
  const { enrichProductData, getCategoryComparisonRows } = load('src/utils/amazonEnricher.ts');

  const enData = enrichProductData(sampleProduct, [sampleProduct, peerProduct], 'en');
  assert.deepEqual(enData.about_item, ['Advanced 120Hz ProMotion display', 'A18 Pro chip for pro photography']);
  assert.equal(enData.quick_specs['Display'], '6.3-inch');
  assert.equal(enData.quick_specs['Processor'], 'A18 Pro');
  assert.equal(enData.feature_banners[0].title, '4K Dolby Vision Video');
  assert.equal(enData.feature_banners[0].tag, 'Pro Camera System');

  const rowsEn = getCategoryComparisonRows(sampleProduct, [peerProduct], 'en');
  assert.ok(rowsEn.some(r => r.label === 'Processor' && r.currentValue === 'A18 Pro'));
  for (const r of rowsEn) {
    assert.doesNotMatch(r.label, /[\u0600-\u06FF]/);
    assert.doesNotMatch(r.currentValue, /[\u0600-\u06FF]/);
  }

  const arData = enrichProductData(sampleProduct, [sampleProduct, peerProduct], 'ar');
  assert.deepEqual(arData.about_item, ['شاشة متطورة بتردد 120Hz', 'معالج A18 Pro للألعاب والتصوير']);
  assert.equal(arData.quick_specs['الشاشة'], '6.3 بوصة');
  assert.equal(arData.feature_banners[0].title, 'تصوير سينمائي بدقة 4K');
});

test('detailModels localizes productDetail, orderDetail, orderRows, and warranty cleanly', () => {
  const load = createLoader();
  const detail = load('src/utils/detailModels.ts');
  const formatPrice = (n) => `${n} EGP`;

  const pdEn = detail.productDetail(sampleProduct, 'en', formatPrice, true);
  const pdEnJson = JSON.stringify(pdEn);
  assert.equal(pdEn.title, 'Apple iPhone 16 Pro 256GB Brand New');
  assert.ok(pdEnJson.includes('12-Month Official Warranty'));
  assert.ok(pdEnJson.includes('6.3-inch OLED'));
  assert.doesNotMatch(pdEnJson, /[\u0600-\u06FF]/);

  const sampleOrder = {
    id: 'ord-1',
    order_number: 'JOE-9001',
    order_status: 'delivered',
    payment_status: 'verified',
    payment_method: 'instapay',
    customer_name: 'Ahmed Hassan',
    governorate: 'Dakahlia',
    city: 'Mansoura',
    address_details: '15 Al-Gomhoria St',
    subtotal: 54000,
    shipping_fee: 0,
    discount: 0,
    total: 54000,
    created_at: '2026-10-20T12:00:00Z',
    items: [{ product: sampleProduct, quantity: 1, selected_color: 'Desert Titanium', selected_storage: '256GB' }]
  };

  const odEn = detail.orderDetail(sampleOrder, formatPrice, noop, 'en');
  assert.doesNotMatch(JSON.stringify(odEn), /[\u0600-\u06FF]/);
  assert.equal(odEn.facts.find(f => f.label === 'Payment method').value, 'InstaPay');
  assert.equal(odEn.facts.find(f => f.label === 'Payment status').value, 'Verified by Store');

  const orEn = detail.orderRows([sampleOrder], formatPrice, noop, 'en');
  assert.doesNotMatch(JSON.stringify(orEn), /[\u0600-\u06FF]/);
});

test('policyDefaults, seo, invoiceGenerator, and priceLabelDocument honor language selection cleanly', () => {
  const load = createLoader();
  const policies = load('src/utils/policyDefaults.ts');
  const seo = load('src/utils/seo.ts');
  const inv = load('src/utils/invoiceGenerator.ts');
  const expansion = load('src/utils/storeExpansion.ts');

  for (const key of ['terms', 'privacy', 'refund', 'shipping']) {
    assert.doesNotMatch(policies.getPolicyTabLabel(key, 'en'), /[\u0600-\u06FF]/);
    const doc = policies.getDefaultPolicyDoc(key, { storeName: 'JOE Store', freeThreshold: '2500 EGP', language: 'en' });
    assert.doesNotMatch(JSON.stringify(doc), /[\u0600-\u06FF]/);
  }

  const storeJsonLd = seo.buildStoreJsonLd('https://joestore-eg.com', { store_name_en: 'JOE Store', store_address_en: 'Mansoura St' }, 'en');
  assert.doesNotMatch(JSON.stringify(storeJsonLd), /[\u0600-\u06FF]/);

  const prodJsonLd = seo.buildProductJsonLd('https://joestore-eg.com', { ...sampleProduct, name_ar: undefined }, { store_name_en: 'JOE Store' }, 'en');
  assert.doesNotMatch(JSON.stringify(prodJsonLd), /[\u0600-\u06FF]/);
  assert.equal(prodJsonLd[0].name, 'Apple iPhone 16 Pro 256GB Brand New');

  const orderEn = {
    id: 'ord-inv-1',
    order_number: 'JOE-9910',
    invoice_number: 'INV-2026-9910',
    order_status: 'confirmed',
    payment_status: 'paid',
    payment_method: 'instapay',
    customer_name: 'Ahmed Hassan',
    customer_phone: '01012345678',
    governorate: 'Dakahlia',
    city: 'Mansoura',
    address_details: 'Imam St',
    subtotal: 54000,
    shipping_fee: 0,
    discount: 0,
    total: 54000,
    created_at: '2026-10-20T12:00:00Z',
    items: [{ product: sampleProduct, quantity: 1, selected_color: 'Desert Titanium', selected_storage: '256GB' }]
  };

  const invDataEn = inv.buildElectronicInvoiceData(orderEn, { store_name_en: 'JOE Store', store_address_en: 'El Mansoura, Egypt' }, 'en');
  assert.equal(invDataEn.language, 'en');
  assert.equal(invDataEn.items[0].name, 'Apple iPhone 16 Pro 256GB Brand New');
  assert.doesNotMatch(JSON.stringify({ ...invDataEn, qrDataUri: '' }), /[\u0600-\u06FF]/);

  const printHtmlEn = inv.buildOrderPrintDocumentHtml(orderEn, { store_name_en: 'JOE Store', store_address_en: 'El Mansoura, Egypt' }, { language: 'en' });
  assert.match(printHtmlEn, /<html lang="en" dir="ltr">/);
  assert.doesNotMatch(printHtmlEn, /[\u0600-\u06FF]/);

  const printHtmlAr = inv.buildOrderPrintDocumentHtml(orderEn, { store_name_ar: 'جو ستور' }, { language: 'ar' });
  assert.match(printHtmlAr, /<html lang="ar" dir="rtl">/);

  const tagsHtmlEn = expansion.priceLabelDocument([sampleProduct], 'JOE Store', 'en');
  assert.match(tagsHtmlEn, /<html lang="en" dir="ltr">/);
  assert.match(tagsHtmlEn, /Apple iPhone 16 Pro 256GB Brand New/);
  assert.doesNotMatch(tagsHtmlEn, /[\u0600-\u06FF]/);
});

test('server/store and neonDb retain bilingual color objects even when details has legacy strings, and expose EN specs fields', async () => {
  const prevDbUrl = process.env.DATABASE_URL;
  process.env.DATABASE_URL = 'postgresql://user:pass@localhost/db';
  try {
    const sqlMock = Object.assign(async (strings) => {
      const q = Array.isArray(strings) ? strings.join(' ') : String(strings);
      if (q.includes('COUNT(*)')) return [{ total: 1 }];
      return [{
        id: 'p-col-1',
        name_ar: 'شاحن',
        name_en: 'Charger',
        category: 'chargers',
        brand: 'Anker',
        price: 500,
        stock_quantity: 5,
        is_active: true,
        colors: [{ name_ar: 'أسود', name_en: 'Black', hex: '#111827' }],
        storage_options: [],
        images: ['/a.jpg'],
        specs: {
          __product_data: {
            available_colors: ['أسود'],
            warranty_en: '12-Month Warranty',
            specs_en: { Power: '30W' },
            quick_specs_en: { Power: '30W' },
            about_item_en: ['Fast charging']
          }
        }
      }];
    }, {
      query: async (q) => q.includes('COUNT(*)') ? [{ total: 1 }] : [{
        id: 'p-col-1',
        name_ar: 'شاحن',
        name_en: 'Charger',
        category: 'chargers',
        brand: 'Anker',
        price: 500,
        stock_quantity: 5,
        is_active: true,
        colors: [{ name_ar: 'أسود', name_en: 'Black', hex: '#111827' }],
        storage_options: [],
        images: ['/a.jpg'],
        specs: {
          __product_data: {
            available_colors: ['أسود'],
            warranty_en: '12-Month Warranty',
            specs_en: { Power: '30W' },
            quick_specs_en: { Power: '30W' },
            about_item_en: ['Fast charging']
          }
        }
      }]
    });

    const loadServer = createLoader({
      '@neondatabase/serverless': { neon: () => sqlMock },
      './monitoring': { fetchWithTimeout: fetch, logStructured: noop, recordOperationalAlert: async () => {} },
      './monitoring.js': { fetchWithTimeout: fetch, logStructured: noop, recordOperationalAlert: async () => {} },
      '../src/utils/whatsappService': { INITIAL_SETTINGS: {} },
      '../src/utils/whatsappService.js': { INITIAL_SETTINGS: {} },
      '../src/utils/deliveryAddress': { buildAddressDetails: () => '', normalizePhone: (v) => v || '' },
      '../src/utils/deliveryAddress.js': { buildAddressDetails: () => '', normalizePhone: (v) => v || '' },
    });
    const { neonDb: serverDb } = loadServer('server/store.ts');
    const res = await serverDb.getProducts({ page: 1, limit: 10 });
    assert.equal(res.products.length, 1);
    assert.deepEqual(res.products[0].available_colors, [{ name_ar: 'أسود', name_en: 'Black', hex: '#111827' }]);
    assert.equal(res.products[0].warranty_en, '12-Month Warranty');
    assert.equal(res.products[0].specs_en.Power, '30W');
    assert.equal(res.products[0].quick_specs_en.Power, '30W');
    assert.deepEqual(res.products[0].about_item_en, ['Fast charging']);
  } finally {
    if (prevDbUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDbUrl;
  }
});

test('EN mode storefront pages render completely in English without leaked Arabic UI headings', () => {
  const enLang = {
    language: 'en',
    isRTL: false,
    t: (k) => k,
    setLanguage: noop,
    toggleLanguage: noop,
    formatPrice: (n) => `${n} EGP`
  };
  const mockSettings = {
    store_name_ar: 'جو ستور',
    store_name_en: 'JOE Store',
    store_phone: '01554826209',
    store_whatsapp: '201554826209',
    store_email: 'support@joestore-eg.com',
    store_address_en: 'El Mansoura, Egypt',
    free_shipping_threshold: 2500,
    free_shipping_enabled: true,
    shipping_fee_default: 50,
    points_settings: { enabled: true, welcome_bonus_points: 50, points_per_100_egp: 5, review_bonus_points: 20, expiry_months: 6, egp_per_point: 1, min_redeem_points: 20, max_redeem_percent_of_order: 50 },
    instapay_address: 'joestore@instapay',
    vodafone_cash_number: '01000000000'
  };
  const sampleOrderEn = {
    id: 'ord-render-1',
    order_number: 'JOE-7777',
    invoice_number: 'INV-2026-7777',
    order_status: 'delivered',
    payment_status: 'verified',
    payment_method: 'instapay',
    customer_name: 'Ahmed Hassan',
    customer_phone: '01012345678',
    governorate: 'Dakahlia',
    city: 'Mansoura',
    address_details: 'Imam St',
    subtotal: 54000,
    shipping_fee: 0,
    discount: 0,
    total: 54000,
    created_at: '2026-10-20T12:00:00Z',
    items: [{ product: sampleProduct, quantity: 1, selected_color: 'Desert Titanium', selected_storage: '256GB' }]
  };
  const mockStore = {
    products: [sampleProduct, peerProduct],
    orders: [sampleOrderEn],
    currentOrder: sampleOrderEn,
    cart: [{ product: sampleProduct, quantity: 1, selected_color: 'Desert Titanium', selected_storage: '256GB' }],
    cartSubtotal: 54000,
    wishlist: [],
    recentlyViewedIds: [],
    selectedProductId: sampleProduct.id,
    lastOrder: sampleOrderEn,
    isCatalogLoading: false,
    isCatalogReadyForReports: true,
    isOfflineCatalog: false,
    selectedCategory: 'all',
    setSelectedCategory: noop,
    searchQuery: '',
    setSearchQuery: noop,
    cartCount: 1,
    currentTab: 'catalog',
    themeMode: 'light',
    toggleThemeMode: noop,
    settings: mockSettings,
    sessionId: 'sess-en-1',
    addToCart: noop,
    updateCartQuantity: noop,
    removeFromCart: noop,
    clearCart: noop,
    toggleWishlist: noop,
    isInWishlist: () => false,
    setQuickViewProduct: noop,
    setIsCartOpen: noop,
    navigate: noop,
    goBackToListing: noop,
    listingReturn: null,
    trackActivity: noop,
    createOrder: async () => sampleOrderEn,
    updateSettings: async () => {},
  };
  const mockAuth = {
    user: {
      id: 'user-en-1',
      name: 'Ahmed Hassan',
      email: 'ahmed@example.com',
      phone: '01012345678',
      role: 'customer',
      addresses: [{ id: 'addr-1', title: 'Home', governorate: 'الدقهلية', city: 'المنصورة', details: 'Imam St', isDefault: true }]
    },
    isAuthenticated: true,
    isAdmin: false,
    canAccessAdmin: false,
    logout: noop,
    logoutAll: async () => ({ success: true }),
    updateProfile: async () => ({ success: true }),
    changePassword: async () => ({ success: true }),
    updateEmail: async () => ({ success: true }),
    deleteAccount: async () => ({ success: true }),
    addAddress: async () => ({ success: true }),
    deleteAddress: async () => ({ success: true }),
    openAuthModal: noop
  };
  const shared = {
    '../context/LanguageContext': { useLanguage: () => enLang },
    '../utils/nlpSearch': { getJoeStoreSearchEngine: () => ({ search: () => ({ total_hits: 0, results: [] }) }), smartTextMatches: (q, t) => String(t).toLowerCase().includes(String(q).toLowerCase()) },
    '../context/StoreContext': { useStore: () => mockStore, useOptionalStore: () => mockStore },
    '../context/AuthContext': { useAuth: () => mockAuth },
    '../components/DetailsDialog': {
      useDetails: () => ({ openDetails: noop, closeDetails: noop }),
      InfoButton: ({ children, className }) => React.createElement('button', { type: 'button', className }, children)
    },
    './DetailsDialog': {
      useDetails: () => ({ openDetails: noop, closeDetails: noop }),
      InfoButton: ({ children, className }) => React.createElement('button', { type: 'button', className }, children)
    },
    '../components/ProductCard': { ProductCard: ({ product }) => React.createElement('div', null, product.name_en) },
    '../components/Skeletons': { ProductDetailsSkeleton: () => null, ProductGridSkeleton: () => null },
    '../components/ProductWatermark': { ProductWatermark: () => null },
    '../components/PaymentMethodsStrip': { PaymentMethodsStrip: () => null },
    '../components/SocialIcons': { ProductSocialPostButtons: () => null, SocialIconLinks: () => null },
    '../components/motion/AnimateStorefront': { AnimateStorefront: () => null },
    '../components/InvoiceModal': { InvoiceModal: () => null },
    '../components/LocationPickerMap': { LocationPickerMap: () => null },
    '../services/neonDb': { neonDb: { getProductById: async () => sampleProduct, getProductReviews: async () => [], getMyPoints: async () => null } },
    '../utils/metaPixel': { initMetaPixel: noop, trackMetaEvent: noop },
    '../utils/analytics': { hasAnalyticsConsent: () => false, initGa4: noop, trackGa4ViewItem: noop, trackGa4BeginCheckout: noop },
  };
  const load = createLoader(shared);

  // 1. PolicyPage EN
  const { PolicyPage } = load('src/pages/PolicyPage.tsx');
  for (const tab of ['terms', 'privacy', 'refund', 'shipping']) {
    const html = renderToString(React.createElement(PolicyPage, { activePolicy: tab }));
    assert.doesNotMatch(html, /[\u0600-\u06FF]/, `PolicyPage (${tab}) leaked Arabic characters in EN mode`);
  }

  // 2. OrderTracking EN
  const { OrderTracking } = load('src/pages/OrderTracking.tsx');
  const trackHtml = renderToString(React.createElement(OrderTracking));
  assert.doesNotMatch(trackHtml, /[\u0600-\u06FF]/, 'OrderTracking leaked Arabic characters in EN mode');

  // 3. OrderSuccess EN
  const { OrderSuccess } = load('src/pages/OrderSuccess.tsx');
  const successHtml = renderToString(React.createElement(OrderSuccess));
  assert.doesNotMatch(successHtml, /[\u0600-\u06FF]/, 'OrderSuccess leaked Arabic characters in EN mode');

  // 4. ShoppingPages EN (brands, finder, bundles, help, contact)
  const { ShoppingPages } = load('src/pages/ShoppingPages.tsx');
  for (const mode of ['brands', 'finder', 'bundles', 'help', 'contact']) {
    const spHtml = renderToString(React.createElement(ShoppingPages, { mode }));
    assert.doesNotMatch(spHtml, /[\u0600-\u06FF]/, `ShoppingPages (${mode}) leaked Arabic characters in EN mode`);
  }

  // 5. InvoiceModal EN
  const { InvoiceModal } = load('src/components/InvoiceModal.tsx');
  const invHtml = renderToString(React.createElement(InvoiceModal, { order: sampleOrderEn, settings: mockSettings, onClose: noop }));
  assert.doesNotMatch(invHtml, /[\u0600-\u06FF]/, 'InvoiceModal leaked Arabic characters in EN mode');

  // 6. ProductDetails EN
  const { ProductDetails } = load('src/pages/ProductDetails.tsx');
  const pdHtml = renderToString(React.createElement(ProductDetails));
  assert.match(pdHtml, /Apple iPhone 16 Pro 256GB Brand New/);
  assert.match(pdHtml, /12-Month Official Warranty/);
  assert.match(pdHtml, /A18 Pro/);
  assert.doesNotMatch(pdHtml, /[\u0600-\u06FF]/, 'ProductDetails leaked Arabic characters in EN mode');

  // 7. PointsPage EN
  const { PointsPage } = load('src/pages/PointsPage.tsx');
  const ptsHtml = renderToString(React.createElement(PointsPage));
  assert.doesNotMatch(ptsHtml, /[\u0600-\u06FF]/, 'PointsPage leaked Arabic characters in EN mode');

  // 8. Checkout EN (note: <option value="..."> holds canonical Arabic governorate/city keys for backend pricing compatibility while visible text is English)
  const { Checkout } = load('src/pages/Checkout.tsx');
  const coHtml = renderToString(React.createElement(Checkout));
  const coVisibleHtml = coHtml.replace(/value="[^"]*"/g, '');
  assert.doesNotMatch(coVisibleHtml, /[\u0600-\u06FF]/, 'Checkout leaked visible Arabic characters in EN mode');

  // 9. Profile EN (same: <option value="..."> holds canonical Arabic city/gov keys while visible UI is EN)
  const { Profile } = load('src/pages/Profile.tsx');
  const profHtml = renderToString(React.createElement(Profile));
  const profVisibleHtml = profHtml.replace(/value="[^"]*"/g, '');
  assert.doesNotMatch(profVisibleHtml, /[\u0600-\u06FF]/, 'Profile leaked visible Arabic characters in EN mode');

  // 10. Catalog EN
  const { Catalog } = load('src/pages/Catalog.tsx');
  const catHtml = renderToString(React.createElement(Catalog, { mode: 'catalog' }));
  assert.doesNotMatch(catHtml.replace(/value="[^"]*"/g, ''), /[\u0600-\u06FF]/, 'Catalog leaked visible Arabic characters in EN mode');

  // 11. Navbar EN & Footer EN
  const { Navbar } = load('src/components/Navbar.tsx');
  const navHtml = renderToString(React.createElement(Navbar));
  assert.doesNotMatch(navHtml.replace(/aria-label="التحويل للعربية"/g, '').replace(/>العربية</g, '><').replace(/value="[^"]*"/g, ''), /[\u0600-\u06FF]/, 'Navbar leaked visible Arabic characters in EN mode');

  const { Footer } = load('src/components/Footer.tsx');
  const footHtml = renderToString(React.createElement(Footer));
  assert.doesNotMatch(footHtml.replace(/value="[^"]*"/g, ''), /[\u0600-\u06FF]/, 'Footer leaked visible Arabic characters in EN mode');
});
