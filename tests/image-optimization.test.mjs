import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, '..');
const cache = new Map();

function compile(relative, mocks = {}) {
  const filename = path.join(root, relative);
  if (!Object.keys(mocks).length && cache.has(filename)) return cache.get(filename);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  }).outputText;
  const module = { exports: {} };
  const localRequire = (id) => {
    if (mocks[id]) return mocks[id];
    if (!id.startsWith('.')) return require(id);
    const base = path.resolve(path.dirname(filename), id);
    const actual = ['.ts', '.tsx', '.js'].map((ext) => base + ext).find(fs.existsSync);
    return compile(path.relative(root, actual), mocks);
  };
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports);
  if (!Object.keys(mocks).length) cache.set(filename, module.exports);
  return module.exports;
}

const imageUrl = compile('src/utils/imageUrl.ts');

test('getOptimizedImageUrl maps local assets to lightweight thumbs/opt WebP and rewrites Shopify/Wix CDNs', () => {
  assert.equal(
    imageUrl.getOptimizedImageUrl('/product-images/cat-iphone-16pm.jpg', 'card'),
    '/product-images/thumbs/cat-iphone-16pm.jpg.webp'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('/product-images/cat-iphone-16pm.jpg', 'detail'),
    '/product-images/opt/cat-iphone-16pm.jpg.webp'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('/product-images/ext-123456.webp', 'card'),
    '/product-images/thumbs/ext-123456.webp.webp'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('/product-images/ext-123456.webp', 'detail'),
    '/product-images/ext-123456.webp'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('/product-images/icon.svg', 'card'),
    '/product-images/icon.svg'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('/product-placeholder.svg', 'card'),
    '/product-placeholder.svg'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('data:image/webp;base64,AAA', 'card'),
    'data:image/webp;base64,AAA'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('https://cdn.shopify.com/s/files/1/img.jpg?v=5', 'card'),
    'https://cdn.shopify.com/s/files/1/img.jpg?v=5&width=420'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('https://cdn.shopify.com/s/files/1/img.jpg?v=5', 'detail'),
    'https://cdn.shopify.com/s/files/1/img.jpg?v=5&width=960'
  );
  assert.equal(
    imageUrl.getOptimizedImageUrl('https://static.wixstatic.com/media/abc_123~mv2.png', 'card'),
    'https://static.wixstatic.com/media/abc_123~mv2.png/v1/fit/w_420,h_420,q_80/file.webp'
  );
});

test('getImageFallbackUrl falls back to original URL first and then placeholder', () => {
  assert.equal(
    imageUrl.getImageFallbackUrl('/product-images/thumbs/foo.jpg.webp', '/product-images/foo.jpg'),
    '/product-images/foo.jpg'
  );
  assert.equal(
    imageUrl.getImageFallbackUrl('/product-images/foo.jpg', '/product-images/foo.jpg'),
    '/product-placeholder.svg'
  );
});

test('ProductCard loads lightweight card thumb, defers secondary hover image, and honors priority loading', () => {
  const noop = () => {};
  const icons = new Proxy({}, { get: () => (props) => React.createElement('svg', { className: props.className }) });
  const { ProductCard } = compile('src/components/ProductCard.tsx', {
    'lucide-react': icons,
    '../context/StoreContext': {
      useStore: () => ({
        addToCart: noop,
        isInWishlist: () => false,
        toggleWishlist: noop,
        setQuickViewProduct: noop,
        navigate: noop,
        settings: {}
      })
    },
    '../context/LanguageContext': {
      useLanguage: () => ({
        t: (k) => k,
        language: 'ar',
        formatPrice: (v) => `${v} ج.م`,
        isRTL: true
      })
    },
    './DetailsDialog': { useDetails: () => ({ openDetails: noop }) }
  });

  const sampleProduct = {
    id: 'prod-test-opt',
    name_ar: 'شاحن سريع',
    name_en: 'Fast Charger',
    brand: 'Anker',
    category: 'chargers',
    condition: 'brand_new',
    price: 500,
    stock: 5,
    in_stock: true,
    is_active: true,
    images: ['/product-images/test-primary.jpg', '/product-images/test-secondary.jpg'],
    specs: {},
    warranty_months: 12,
    rating: 5,
    reviews_count: 1
  };

  const lazyHtml = renderToString(React.createElement(ProductCard, { product: sampleProduct }));
  assert.match(lazyHtml, /\/product-images\/thumbs\/test-primary\.jpg\.webp/);
  assert.doesNotMatch(lazyHtml, /test-secondary\.jpg/);
  assert.match(lazyHtml, /loading="lazy"/);
  assert.match(lazyHtml, /is-multi-img/);
  assert.match(lazyHtml, /\/logo-watermark-sm\.webp\?v=2/);

  const eagerHtml = renderToString(React.createElement(ProductCard, { product: sampleProduct, priority: true }));
  assert.match(eagerHtml, /loading="eager"/);
  assert.match(eagerHtml, /fetchpriority="high"/i);
});

test('Generated root branding WebP assets exist and are ultra-lightweight', () => {
  const logoSm = path.join(root, 'public/logo-sm.webp');
  const wmSm = path.join(root, 'public/logo-watermark-sm.webp');
  assert.ok(fs.existsSync(logoSm), 'public/logo-sm.webp must exist');
  assert.ok(fs.existsSync(wmSm), 'public/logo-watermark-sm.webp must exist');
  assert.ok(fs.statSync(logoSm).size < 10 * 1024, 'logo-sm.webp must be under 10 KB');
  assert.ok(fs.statSync(wmSm).size < 8 * 1024, 'logo-watermark-sm.webp must be under 8 KB');
});

test('vercel.json caches thumbs and opt subdirectories immutably and middleware bypasses them', async () => {
  const vercel = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const imgHeader = vercel.headers.find((h) => h.source === '/product-images/(.*)');
  assert.ok(imgHeader);
  assert.match(imgHeader.headers.find((h) => h.key === 'Cache-Control').value, /immutable/);

  const { config } = await import('../middleware.js');
  const matcherRe = new RegExp('^' + config.matcher[0] + '$');
  assert.equal(matcherRe.test('/product-images/thumbs/sample.jpg.webp'), false);
  assert.equal(matcherRe.test('/product-images/opt/sample.jpg.webp'), false);
});
