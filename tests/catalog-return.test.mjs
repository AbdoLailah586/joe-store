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

function compile(file, mocks = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  }).outputText;
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(
    (id) => (Object.prototype.hasOwnProperty.call(mocks, id) ? mocks[id] : require(id)),
    mod,
    mod.exports
  );
  return mod.exports;
}

const catalogReturn = compile('src/utils/catalogReturn.ts');

test('catalogReturn extracts page numbers, detects catalog paths, and safely round-trips session snapshots', () => {
  assert.equal(catalogReturn.extractPageFromUrl('/catalog?category=audio&page=5'), 5);
  assert.equal(catalogReturn.extractPageFromUrl('/catalog'), 1);
  assert.equal(catalogReturn.extractPageFromUrl('/deals?page=0'), 1);

  assert.equal(catalogReturn.isCatalogPathname('/catalog'), true);
  assert.equal(catalogReturn.isCatalogPathname('/category/smart_watches'), true);
  assert.equal(catalogReturn.isCatalogPathname('/wishlist'), true);
  assert.equal(catalogReturn.isCatalogPathname('/product/abc-123'), false);

  const prevWin = globalThis.window;
  const storeMap = new Map();
  globalThis.window = {
    sessionStorage: {
      getItem: (k) => storeMap.get(k) ?? null,
      setItem: (k, v) => storeMap.set(k, String(v)),
      removeItem: (k) => storeMap.delete(k),
    },
  };

  try {
    const snap = catalogReturn.buildListingSnapshot({
      url: '/catalog?category=earbuds_bluetooth&page=5',
      tab: 'catalog',
      productId: 'prod-page5-19',
      scrollY: 1842.7,
      page: 5,
      now: 100000,
    });
    assert.deepEqual(snap, {
      url: '/catalog?category=earbuds_bluetooth&page=5',
      tab: 'catalog',
      productId: 'prod-page5-19',
      scrollY: 1843,
      page: 5,
      savedAt: 100000,
    });

    assert.equal(catalogReturn.saveListingReturnSnapshot(snap), true);
    assert.deepEqual(catalogReturn.readListingReturnSnapshot(60000, 110000), snap);
    assert.equal(catalogReturn.readListingReturnSnapshot(5000, 110000), null);

    // Non-listing tabs should not generate listing snapshots
    assert.equal(
      catalogReturn.buildListingSnapshot({ url: '/checkout', tab: 'checkout', productId: 'p1', scrollY: 100 }),
      null
    );
  } finally {
    globalThis.window = prevWin;
  }
});

test('restoreScrollAndProductPosition restores exact scroll offset and falls back to centering offscreen cards', () => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const calls = [];
  let scrolledIntoView = 0;
  let highlighted = '';
  let rectTop = 260;

  globalThis.window = {
    innerHeight: 900,
    scrollTo: (opts) => calls.push(opts),
    requestAnimationFrame: (fn) => {
      fn(0);
      return 1;
    },
    cancelAnimationFrame: () => {},
  };
  globalThis.document = {
    querySelectorAll: () => [
      {
        getAttribute: (attr) => (attr === 'data-product-id' ? 'prod-page5-19' : null),
        getBoundingClientRect: () => ({ top: rectTop, bottom: rectTop + 280 }),
        scrollIntoView: (opts) => {
          scrolledIntoView += 1;
          calls.push({ scrollIntoView: opts });
        },
      },
    ],
  };

  try {
    // 1. When saved scrollY places card inside viewport, scrollTo restores without moving card unnecessarily
    catalogReturn.restoreScrollAndProductPosition(
      { scrollY: 1843, productId: 'prod-page5-19' },
      (id) => {
        highlighted = id;
      }
    );
    assert.deepEqual(calls, [{ top: 1843, behavior: 'auto' }]);
    assert.equal(scrolledIntoView, 0);
    assert.equal(highlighted, 'prod-page5-19');

    // 2. When layout shifted and card sits outside viewport, it centers onto the card
    calls.length = 0;
    rectTop = 1400;
    catalogReturn.restoreScrollAndProductPosition({ scrollY: 1843, productId: 'prod-page5-19' });
    assert.equal(scrolledIntoView, 1);
    assert.deepEqual(calls[1], { scrollIntoView: { behavior: 'auto', block: 'center' } });
  } finally {
    globalThis.window = prevWin;
    globalThis.document = prevDoc;
  }
});

test('StoreContext preserves Page 5 URL, scroll position, and productId on product navigation and restores on Back & goBackToListing', () => {
  const prevWin = globalThis.window;
  const listeners = new Map();
  const sessionMap = new Map();
  const historyStack = [{ url: '/catalog?category=earbuds_bluetooth&page=5', state: { tab: 'catalog', page: 5 } }];
  let historyIndex = 0;
  let backCalls = 0;
  const scrollCalls = [];

  function applyCurrentHistoryToLocation() {
    const entry = historyStack[historyIndex];
    const parsed = new URL(entry.url, 'https://www.joestore-eg.com');
    win.location.pathname = parsed.pathname;
    win.location.search = parsed.search;
    win.history.state = entry.state;
  }

  const win = {
    scrollY: 1920,
    pageYOffset: 1920,
    innerHeight: 900,
    location: {
      origin: 'https://www.joestore-eg.com',
      pathname: '/catalog',
      search: '?category=earbuds_bluetooth&page=5',
    },
    sessionStorage: {
      getItem: (k) => sessionMap.get(k) ?? null,
      setItem: (k, v) => sessionMap.set(k, String(v)),
      removeItem: (k) => sessionMap.delete(k),
    },
    history: {
      scrollRestoration: 'auto',
      state: historyStack[0].state,
      pushState: (state, _title, url) => {
        historyStack.splice(historyIndex + 1);
        historyStack.push({ state, url });
        historyIndex = historyStack.length - 1;
        applyCurrentHistoryToLocation();
      },
      replaceState: (state, _title, url) => {
        historyStack[historyIndex] = { state, url: url || historyStack[historyIndex].url };
        applyCurrentHistoryToLocation();
      },
      back: () => {
        backCalls += 1;
        if (historyIndex > 0) {
          historyIndex -= 1;
          applyCurrentHistoryToLocation();
          for (const fn of listeners.get('popstate') || []) {
            fn({ state: historyStack[historyIndex].state });
          }
        }
      },
    },
    scrollTo: (opts) => scrollCalls.push(opts),
    addEventListener: (ev, fn) => {
      if (!listeners.has(ev)) listeners.set(ev, []);
      listeners.get(ev).push(fn);
    },
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };

  globalThis.window = win;

  const states = [];
  const effects = [];
  const refs = [];
  let stateCursor = 0;
  let refCursor = 0;
  const reactMock = {
    createContext: () => ({ Provider: (props) => ({ props }) }),
    useContext: () => null,
    useRef: (init) => {
      const idx = refCursor++;
      if (!refs[idx]) refs[idx] = { current: init };
      return refs[idx];
    },
    useEffect: (fn) => {
      effects.push(fn);
    },
    useState: (init) => {
      const idx = stateCursor++;
      if (!states[idx]) {
        const val = typeof init === 'function' ? init() : init;
        states[idx] = { value: val };
      }
      const entry = states[idx];
      return [
        entry.value,
        (next) => {
          entry.value = typeof next === 'function' ? next(entry.value) : next;
        },
      ];
    },
  };

  const noop = () => {};
  const storage = {
    readStorage: () => null,
    writeStorage: () => true,
    removeStorage: () => true,
    writeStoredJson: () => true,
    readStoredArray: () => [],
    readStoredSettings: (d) => d,
    isStoredProduct: () => true,
    isStoredCartItem: () => true,
    isStoredOrder: () => true,
  };

  try {
    const storeMod = compile('src/context/StoreContext.tsx', {
      react: reactMock,
      '../data/seedProducts': { initialProducts: [] },
      '../utils/whatsappService': { defaultSettings: {}, getWhatsAppLogs: () => [] },
      '../services/neonDb': { neonDb: { getRecentlyViewedProductIds: async () => [] } },
      './AuthContext': { useAuth: () => ({ user: null, sessionReady: true, adminSections: [] }) },
      '../services/offlineCatalog': { deviceIsOnline: () => true, readOfflineCatalog: async () => null, saveOfflineCatalog: async () => false },
      '../utils/browserStorage': storage,
      '../utils/imageUrl': { normalizeProductImages: (x) => x || [] },
      '../utils/bulkProductUpdate': { applyBulkPatchToProduct: (p) => p, validateBulkProductPatch: () => ({ valid: true, patch: {} }) },
      '../utils/visitorAttribution': { getOrCaptureVisitorAttribution: () => ({}) },
      '../utils/seo': { applyPageSeo: noop, buildProductJsonLd: () => ({}), buildStoreJsonLd: () => ({}), syncSiteVerificationMeta: noop },
      '../utils/metaPixel': { disableMetaPixel: noop, initMetaPixel: () => false, trackMetaEvent: noop },
      '../utils/analytics': { hasAnalyticsConsent: () => false, initGa4: noop, revokeAnalyticsIfDeclined: noop, trackGa4AddToCart: noop, trackGa4PageView: noop, trackGa4Purchase: noop },
      '../utils/webVitals': { startWebVitalsObserver: () => noop },
      '../utils/storeThemes': compile('src/utils/storeThemes.ts'),
      '../utils/catalogReturn': catalogReturn,
    });

    const renderCtx = () => {
      stateCursor = 0;
      refCursor = 0;
      return storeMod.StoreProvider({ children: null }).props.value;
    };

    let ctx = renderCtx();
    // Run popstate registration effect & scrollRestoration setup effect cleanly
    for (const fn of effects) {
      if (String(fn).includes('popstate') || String(fn).includes('scrollRestoration')) fn();
    }
    assert.equal(win.history.scrollRestoration, 'manual');

    // Catalog reports active page 5 before navigating to a product
    ctx.registerActiveListingPage('catalog', 5);
    ctx.navigate('product', 'prod-page5-19');

    // Re-render to pick up ref snapshot updates
    ctx = renderCtx();
    assert.equal(win.location.pathname, '/product/prod-page5-19');
    assert.equal(historyStack[0].url, '/catalog?category=earbuds_bluetooth&page=5');
    assert.equal(historyStack[0].state.scrollY, 1920);
    assert.equal(historyStack[0].state.productId, 'prod-page5-19');
    assert.equal(historyStack[1].state.fromListing, true);
    assert.equal(ctx.listingReturn?.page, 5);
    assert.equal(ctx.listingReturn?.scrollY, 1920);

    // Clicking Back UI button invokes history.back(), popping to Page 5 & queuing restore
    ctx.goBackToListing();
    assert.equal(backCalls, 1);
    assert.equal(win.location.pathname, '/catalog');
    assert.equal(win.location.search, '?category=earbuds_bluetooth&page=5');

    ctx = renderCtx();
    assert.equal(ctx.currentTab, 'catalog');
    assert.equal(ctx.selectedCategory, 'earbuds_bluetooth');
    // Must not consume if still on wrong intermediate page
    assert.equal(ctx.consumePendingListingRestore('catalog', 1), null);
    // Consumes once Page 5 renders
    const restored = ctx.consumePendingListingRestore('catalog', 5);
    assert.deepEqual(restored, {
      url: '/catalog?category=earbuds_bluetooth&page=5',
      tab: 'catalog',
      scrollY: 1920,
      productId: 'prod-page5-19',
      page: 5,
    });
    // Consumed once -> second call returns null
    assert.equal(ctx.consumePendingListingRestore('catalog', 5), null);

    // Fallback check: when user visits Page 5 -> Product A -> Related Product B
    // (no fromListing on history.state for B), goBackToListing still returns
    // directly to Page 5 instead of resetting to Page 1
    ctx.navigate('product', 'prod-page5-19');
    ctx = renderCtx();
    ctx.navigate('product', 'prod-related-2');
    ctx = renderCtx();
    assert.equal(historyStack[historyIndex].state.fromListing, undefined);
    ctx.goBackToListing();
    ctx = renderCtx();
    assert.equal(win.location.pathname, '/catalog');
    assert.equal(win.location.search, '?category=earbuds_bluetooth&page=5');
    assert.equal(ctx.consumePendingListingRestore('catalog', 5)?.productId, 'prod-page5-19');
  } finally {
    globalThis.window = prevWin;
  }
});

test('ProductCard exposes data-product-id and ProductDetails shows Back button with saved page badge', () => {
  const noop = () => {};
  const icons = new Proxy({}, { get: (_, key) => (key === '__esModule' ? true : (props) => React.createElement('svg', props)) });
  const product = {
    id: 'prod-page5-card',
    name_ar: 'شاحن أنكر سريع',
    name_en: 'Anker Fast Charger',
    brand: 'Anker',
    category: 'chargers',
    condition: 'brand_new',
    price: 550,
    stock: 5,
    in_stock: true,
    is_active: true,
    images: [],
    specs: {},
  };
  let mockStore = {
    products: [product],
    selectedProductId: product.id,
    isCatalogLoading: false,
    addToCart: noop,
    isInWishlist: () => false,
    toggleWishlist: noop,
    setQuickViewProduct: noop,
    navigate: noop,
    goBackToListing: noop,
    listingReturn: { url: '/catalog?page=5', tab: 'catalog', productId: product.id, scrollY: 1800, page: 5, savedAt: Date.now() },
    trackActivity: noop,
    settings: { store_whatsapp: '201000000000' },
  };
  const sharedMocks = {
    'lucide-react': icons,
    'canvas-confetti': noop,
    '../utils/whatsappService': { generateWhatsAppWebLink: (p, t) => `https://wa.me/${p}?text=${encodeURIComponent(t)}` },
    '../context/StoreContext': { useStore: () => mockStore, useOptionalStore: () => mockStore },
    '../context/LanguageContext': { useLanguage: () => ({ language: 'ar', t: (k) => k, formatPrice: (n) => `${n} ج.م`, isRTL: true }) },
  };

  const { ProductCard } = compile('src/components/ProductCard.tsx', {
    ...sharedMocks,
    '../utils/amazonEnricher': { canPurchaseProduct: () => true, productNotice: () => null, priceLabel: () => '550 ج.م' },
    '../utils/detailModels': { hasProductWarranty: () => false, formatProductWarranty: () => '' },
    './useProductInfo': { useProductInfo: () => ({ showProductInfo: true, showPrice: true, showStock: true, showWarranty: false, showReviews: false }) },
    '../utils/imageUrl': { normalizeProductImage: (x) => x || '/product-placeholder.svg', getOptimizedImageUrl: (x) => x || '/product-placeholder.svg', getImageFallbackUrl: () => '/product-placeholder.svg' },
    './ProductWatermark': { ProductWatermark: () => null },
  });

  const cardHtml = renderToString(React.createElement(ProductCard, { product, highlighted: true }));
  assert.match(cardHtml, /data-product-id="prod-page5-card"/);
  assert.match(cardHtml, /ring-amber-500/);

  const detailSrc = fs.readFileSync(path.join(root, 'src/pages/ProductDetails.tsx'), 'utf8');
  assert.match(detailSrc, /data-testid="product-back-button"/);
  assert.match(detailSrc, /رجوع \(صفحة \$\{listingReturn\.page\}\)/);

  const catalogSrc = fs.readFileSync(path.join(root, 'src/pages/Catalog.tsx'), 'utf8');
  assert.match(catalogSrc, /restoreScrollAndProductPosition/);
  assert.match(catalogSrc, /isCatalogPathname/);
});
