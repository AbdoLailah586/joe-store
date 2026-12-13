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
  const storeMock = {
    addToCart: noop,
    isInWishlist: () => false,
    toggleWishlist: noop,
    setQuickViewProduct: noop,
    navigate: noop,
    settings: {}
  };
  const { ProductCard } = compile('src/components/ProductCard.tsx', {
    'lucide-react': icons,
    '../context/StoreContext': {
      useStore: () => storeMock,
      useOptionalStore: () => storeMock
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
  const cspHeader = vercel.headers.find((h) => h.source === '/(.*)')?.headers.find((h) => h.key === 'Content-Security-Policy')?.value || '';
  assert.match(cspHeader, /https:\/\/\*\.aws\.neon\.tech/);
});

test('lib/mediaStorage.js builds safe S3 object keys, SigV4 presigned PUT URLs, and rejects unsafe MIME types', async () => {
  const media = await import('../lib/mediaStorage.js');
  assert.equal(media.normalizeMediaContentType('image/svg+xml'), null);
  assert.equal(media.normalizeMediaContentType('image/webp; charset=utf-8'), 'image/webp');
  assert.throws(() => media.buildMediaObjectKey('products', 'image/svg+xml'), /نوع الصورة غير مدعوم/);

  const key = media.buildMediaObjectKey('../bad-folder', 'image/webp');
  assert.match(key, /^products\/\d{4}\/\d{2}\/[a-z0-9]+-[a-f0-9]+\.webp$/);

  const cfg = media.resolveMediaConfig({
    AWS_ENDPOINT_URL_S3: 'https://br-test.storage.c-5.eu-central-1.aws.neon.tech/',
    AWS_REGION: 'eu-central-1',
    AWS_ACCESS_KEY_ID: 'nak_test_123',
    AWS_SECRET_ACCESS_KEY: 'nsk_secret_456',
    MEDIA_BUCKET: 'joe-store-media',
    MEDIA_CDN_URL: 'https://joe-store-media.abdolailah586.workers.dev/'
  });
  assert.equal(cfg.configured, true);
  const signed = media.presignMediaPutUrl(cfg, {
    key,
    contentType: 'image/webp',
    now: new Date('2026-12-13T12:00:00Z')
  });
  assert.equal(signed.method, 'PUT');
  assert.equal(signed.headers['Content-Type'], 'image/webp');
  assert.equal(signed.headers['Cache-Control'], 'public, max-age=31536000, immutable');
  assert.equal(signed.publicUrl, `https://joe-store-media.abdolailah586.workers.dev/${key}`);
  assert.match(signed.uploadUrl, /^https:\/\/br-test\.storage\.c-5\.eu-central-1\.aws\.neon\.tech\/joe-store-media\/products\//);
  assert.match(signed.uploadUrl, /X-Amz-Algorithm=AWS4-HMAC-SHA256/);
  assert.match(signed.uploadUrl, /X-Amz-SignedHeaders=cache-control%3Bcontent-type%3Bhost/);
  assert.match(signed.uploadUrl, /X-Amz-Signature=[a-f0-9]{64}$/);
});

test('uploadOptimizedImage puts compressed bytes directly to presigned URL when configured and falls back inline when unconfigured', async () => {
  const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prevFileReader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
  const prevFetch = globalThis.fetch;

  try {
    Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: {} });
    Object.defineProperty(globalThis, 'FileReader', {
      configurable: true,
      writable: true,
      value: class FakeReader {
        readAsDataURL() {
          setImmediate(() => {
            this.result = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
            this.onload?.({ target: { result: this.result } });
          });
        }
      }
    });

    const sampleFile = new Blob(['fake-image-bytes'], { type: 'image/webp' });
    const putCalls = [];
    globalThis.fetch = async (url, init) => {
      putCalls.push({ url, init });
      return { ok: true, status: 200 };
    };

    const cloudRes = await imageUrl.uploadOptimizedImage(
      sampleFile,
      async () => ({
        configured: true,
        uploadUrl: 'https://neon.example/bucket/products/p1.webp?sig=1',
        publicUrl: 'https://cdn.example/products/p1.webp',
        headers: { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable' }
      }),
      { folder: 'products' }
    );
    assert.equal(cloudRes.source, 'cloud');
    assert.equal(cloudRes.url, 'https://cdn.example/products/p1.webp');
    assert.equal(putCalls.length, 1);
    assert.equal(putCalls[0].init.method, 'PUT');

    const inlineRes = await imageUrl.uploadOptimizedImage(
      sampleFile,
      async () => ({ configured: false }),
      { folder: 'products' }
    );
    assert.equal(inlineRes.source, 'inline');
    assert.match(inlineRes.url, /^data:image\/webp;base64,/);
  } finally {
    globalThis.fetch = prevFetch;
    if (prevWindow) Object.defineProperty(globalThis, 'window', prevWindow);
    else delete globalThis.window;
    if (prevFileReader) Object.defineProperty(globalThis, 'FileReader', prevFileReader);
    else delete globalThis.FileReader;
  }
});
