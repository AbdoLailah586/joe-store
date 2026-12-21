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
const cache = new Map();
const noop = () => {};
let context;
const lang = { language: 'ar', isRTL: true, t: value => value, formatPrice: value => `${value} ج.م` };
function source(relative) {
  const filename = path.join(root, relative);
  if (cache.has(filename)) return cache.get(filename);
  const module = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename, compilerOptions: { target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText;
  const localRequire = id => {
    if (id === 'lucide-react') return new Proxy({}, { get: () => props => React.createElement('svg', { className: props.className }) });
    if (id === 'canvas-confetti') return noop;
    if (id.endsWith('/context/StoreContext')) return { useStore: () => context, useOptionalStore: () => context };
    if (id.endsWith('/context/LanguageContext')) return { useLanguage: () => lang };
    if (id.endsWith('/DetailsDialog')) return { useDetails: () => ({ openDetails: noop, closeDetails: noop }), InfoButton: ({children, className}) => React.createElement('button', {type:'button', className}, children) };
    if (id.endsWith('/utils/whatsappService')) return { generateWhatsAppWebLink: () => 'https://wa.me/201234567890' };
    if (!id.startsWith('.')) return require(id);
    const base = path.resolve(path.dirname(filename), id);
    const actual = ['.ts', '.tsx'].map(extension => base + extension).find(fs.existsSync);
    return source(path.relative(root, actual));
  };
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports);
  cache.set(filename, module.exports);
  return module.exports;
}

const presentation = source('src/utils/amazonEnricher.ts');
const { formatProductWarranty } = source('src/utils/detailModels.ts');
const adLinks = source('src/utils/adLinks.ts');
const { ProductCard } = source('src/components/ProductCard.tsx');
const { ProductDetails } = source('src/pages/ProductDetails.tsx');
const { QuickViewModal } = source('src/components/QuickViewModal.tsx');
const product = { id: 'p1', name_ar: 'سماعة مسجلة', name_en: 'Listed headphones', brand: 'Example',
  category: 'audio', condition: 'unknown', price: 0, stock: 0, in_stock: false, is_active: true,
  images: ['/product-placeholder.svg'], description_ar: 'وصف مسجل يحتاج مراجعة', description_en: 'Saved description',
  specs: { 'النوع': 'سماعة', __catalog_meta: 'private' }, warranty_months: 0, rating: 0, reviews_count: 0,
  catalog_status: 'estimated', image_is_illustrative: true,
  data_sources: [{ url: 'https://example.com/product', title: 'Manufacturer' }] };
function setContext(overrides = {}) {
  context = { products: [product], selectedProductId: product.id, quickViewProduct: product,
    settings: { store_whatsapp: '201234567890' }, addToCart: noop, navigate: noop,
    isInWishlist: () => false, toggleWishlist: noop, setQuickViewProduct: noop, ...overrides };
}

test('presentation uses saved descriptions and does not fabricate specifications or social proof', () => {
  const result = presentation.enrichProductData(product, [product]);
  assert.equal(result.detailed_title_ar, product.name_ar);
  assert.equal(result.asin, '');
  assert.equal(result.bought_past_month, 0);
  assert.deepEqual(result.customer_reviews, []);
  assert.deepEqual(result.feature_banners, []);
  assert.deepEqual(result.about_item, [product.description_ar]);
  assert.deepEqual(result.quick_specs, { 'النوع': 'سماعة' });
  assert.doesNotMatch(JSON.stringify(result), /Bluetooth|ENC|Qi|40 ساعة|متجر.*الرسمي/);
});

test('purchase requires active product, a positive recorded price, available stock and availability', () => {
  const available = { ...product, price: 500, stock: 4, in_stock: true };
  assert.equal(presentation.canPurchaseProduct(available), true);
  for (const changes of [{ price: 0 }, { stock: 0 }, { is_active: false }, { in_stock: false }]) {
    assert.equal(presentation.canPurchaseProduct({ ...available, ...changes }), false);
  }
  assert.equal(presentation.priceLabel(product, 'ar', lang.formatPrice), 'اسأل عن السعر');
});

test('explicit no-warranty products render بدون ضمان without changing default zero-warranty fallback', () => {
  assert.equal(
    formatProductWarranty({ warranty_months: 0, specs: {} }, true, 'اسأل المحل عن الضمان', 'Ask about warranty'),
    'اسأل المحل عن الضمان'
  );
  assert.equal(
    formatProductWarranty({ warranty_months: 0, specs: { 'الضمان': 'بدون ضمان' } }, true, 'اسأل المحل عن الضمان', 'Ask about warranty'),
    'بدون ضمان'
  );
  assert.equal(
    formatProductWarranty({ warranty_months: 0, specs: { 'الضمان': 'بدون ضمان' } }, false, 'اسأل المحل عن الضمان', 'Ask about warranty'),
    'No warranty'
  );
  assert.equal(
    formatProductWarranty({ warranty_months: 12, specs: { 'الضمان': 'بدون ضمان' } }, true, 'اسأل المحل عن الضمان', 'Ask about warranty', 'شهور', 'months'),
    '12 شهور'
  );
});

test('comparison excludes hidden entries and bundles require explicit saved suggestions', () => {
  const available = { ...product, id: 'p2', price: 500, stock: 2, in_stock: true };
  const hidden = { ...available, id: 'hidden', is_active: false };
  const normal = presentation.enrichProductData(product, [product, available, hidden]);
  assert.deepEqual(normal.bundle_accessories, []);
  assert.deepEqual(normal.comparison_items.map(item => item.id), ['p2']);
  const suggested = presentation.enrichProductData({ ...product, frequently_bought_together: ['p2', 'hidden'] }, [available, hidden]);
  assert.deepEqual(suggested.bundle_accessories.map(item => item.id), ['p2']);
});

test('card and quick view label estimated content, ask price and disable unavailable purchases', () => {
  setContext();
  for (const element of [React.createElement(ProductCard, { product }), React.createElement(QuickViewModal)]) {
    const html = renderToString(element);
    assert.match(html, /صورة توضيحية ومواصفات تقديرية/);
    assert.match(html, /اسأل عن السعر/);
    assert.match(html, /disabled=""/);
    assert.doesNotMatch(html, /ضمان 0|0 ج\.م|\(0 reviews\)/);
  }
});

test('unknown direct product URL renders a not-found result rather than another product', () => {
  setContext({ selectedProductId: 'does-not-exist', products: [{ ...product, id: 'prod-joyroom-jr-t03s-plus' }] });
  const html = renderToString(React.createElement(ProductDetails));
  assert.match(html, /هذا المنتج غير موجود/);
  assert.doesNotMatch(html, /سماعة مسجلة/);
});

test('direct product links show loading until the complete catalog arrives', () => {
  setContext({ selectedProductId: 'not-in-seed', products: [], isCatalogLoading: true });
  const html = renderToString(React.createElement(ProductDetails));
  assert.match(html, /جاري تحميل بيانات المنتج/);
  assert.doesNotMatch(html, /هذا المنتج غير موجود/);
});

test('full details expose sources and uncertainty, hide reserved metadata, zero-review stars, and unconfigured warranty; show animated payment methods', () => {
  setContext();
  const html = renderToString(React.createElement(ProductDetails));
  assert.match(html, /صورة توضيحية ومواصفات تقديرية/);
  assert.match(html, /https:\/\/example.com\/product/);
  assert.match(html, /لا توجد مراجعات مسجلة/);
  assert.match(html, /تأكد من الملحقات والتوافق مع المحل قبل الشراء\./);
  assert.doesNotMatch(html, /تأكد من الملحقات والضمان/);
  assert.doesNotMatch(html, /اسأل المحل عن الضمان|الضمان المعتمد/);
  assert.doesNotMatch(html, /اسأل المحل عن خيارات الدفع المتاحة/);
  assert.match(html, /خيارات الدفع المتاحة/);
  assert.match(html, /فيزا/);
  assert.match(html, /ماستر كارد/);
  assert.match(html, /ميزة/);
  assert.match(html, /محفظة إلكترونية/);
  assert.doesNotMatch(html, /إنستا باي/);
  assert.match(html, /\/logos\/vodafone-cash\.webp/);
  assert.doesNotMatch(html, /\/logos\/instapay\.webp/);
  assert.match(html, /joe-pay-badge-a/);
  assert.doesNotMatch(html, /joe-pay-shuttle/);
  assert.doesNotMatch(html, /__catalog_meta|40 ساعة|Qi اللاسلكي|أصلي معتمد 100%|توصيل سريع مجاني/);
  assert.doesNotMatch(html, /0 ج\.م/);

  // Product with placeholder spec must not show warranty either
  const placeholderProduct = {
    ...product,
    id: 'p-placeholder-w',
    warranty_months: 0,
    specs: { 'النوع': 'شاحن', 'الضمان': 'لم تُحدد مدة ضمان لهذا الصنف' }
  };
  setContext({ products: [placeholderProduct], selectedProductId: placeholderProduct.id, quickViewProduct: placeholderProduct });
  const placeholderHtml = renderToString(React.createElement(ProductDetails));
  const placeholderQuick = renderToString(React.createElement(QuickViewModal));
  assert.doesNotMatch(placeholderHtml, /لم تُحدد مدة ضمان لهذا الصنف|الضمان المعتمد|تأكد من الملحقات والضمان/);
  assert.doesNotMatch(placeholderQuick, /الضمان المعتمد|اسأل عن الضمان/);

  // Product WITH explicit warranty displays warranty in both price box and specs
  const warranted = { ...product, id: 'p-warranted', warranty_months: 12 };
  setContext({ products: [warranted], selectedProductId: warranted.id, quickViewProduct: warranted });
  const warrantedHtml = renderToString(React.createElement(ProductDetails));
  assert.match(warrantedHtml, /ضمان معتمد: 12 شهور/);
  assert.match(warrantedHtml, /تأكد من الملحقات والضمان والتوافق مع المحل قبل الشراء\./);
  assert.match(warrantedHtml, /الضمان المعتمد/);
});

test('product social links sanitize unsafe URLs and render safe Facebook/TikTok/Instagram buttons', () => {
  const cleaned = adLinks.normalizeProductSocialLinks({
    facebook: 'facebook.com/JOESTORE2022/posts/123',
    tiktok: 'https://www.tiktok.com/@joestore2026/video/999',
    instagram: 'javascript:alert(1)'
  });
  assert.deepEqual(cleaned, {
    facebook: 'https://facebook.com/JOESTORE2022/posts/123',
    tiktok: 'https://www.tiktok.com/@joestore2026/video/999'
  });

  const withSocial = {
    ...product,
    social_links: {
      facebook: 'https://www.facebook.com/JOESTORE2022/posts/123',
      tiktok: 'https://www.tiktok.com/@joestore2026/video/999',
      instagram: 'javascript:alert(1)'
    }
  };
  setContext({ products: [withSocial], selectedProductId: withSocial.id, quickViewProduct: withSocial });
  const detailsHtml = renderToString(React.createElement(ProductDetails));
  const quickHtml = renderToString(React.createElement(QuickViewModal));
  for (const html of [detailsHtml, quickHtml]) {
    assert.match(html, /https:\/\/www\.facebook\.com\/JOESTORE2022\/posts\/123/);
    assert.match(html, /https:\/\/www\.tiktok\.com\/@joestore2026\/video\/999/);
    assert.match(html, /شاهد بوست المنتج على فيسبوك/);
    assert.match(html, /شاهد بوست المنتج على تيك توك/);
    assert.doesNotMatch(html, /javascript:alert/);
  }
});

test('manual product without optional brand, condition, warranty, battery, review warning or colors renders cleanly without fabricated badges', () => {
  const cleanManual = {
    id: 'manual-clean-1', name_ar: 'جراب شفاف أيفون', name_en: '', brand: '',
    category: 'cases_protection', condition: '', price: 150, stock: 5, in_stock: true, is_active: true,
    images: [], description_ar: '', description_en: '', specs: {}, warranty_months: 0,
    rating: 0, reviews_count: 0, available_colors: []
  };
  setContext({ products: [cleanManual], selectedProductId: cleanManual.id, quickViewProduct: cleanManual });
  const cardHtml = renderToString(React.createElement(ProductCard, { product: cleanManual }));
  const quickHtml = renderToString(React.createElement(QuickViewModal));
  const detailsHtml = renderToString(React.createElement(ProductDetails));

  for (const html of [cardHtml, quickHtml, detailsHtml]) {
    assert.doesNotMatch(html, /Apple|تحتاج تأكيد|تحتاج مراجعة|مواصفات تقديرية|ضمان 6|94%/);
    assert.doesNotMatch(html, /joe-product-colors/);
  }
  assert.doesNotMatch(cardHtml, /JOE STORE/);
  assert.match(quickHtml, /\/product-placeholder\.svg/);
  assert.match(detailsHtml, /\/product-placeholder\.svg/);

  const withColors = {
    ...cleanManual,
    id: 'manual-color-1',
    available_colors: [
      { name_ar: 'أسود', name_en: 'Black', hex: '#111827' },
      { name_ar: 'أزرق سماوي', name_en: 'Sky Blue', hex: '#38BDF8' }
    ]
  };
  setContext({ products: [withColors], selectedProductId: withColors.id, quickViewProduct: withColors });
  const colorCard = renderToString(React.createElement(ProductCard, { product: withColors }));
  const colorDetails = renderToString(React.createElement(ProductDetails));
  assert.match(colorCard, /#111827/);
  assert.match(colorCard, /#38BDF8/);
  assert.match(colorDetails, /أسود/);
  assert.match(colorDetails, /أزرق سماوي/);

  const noWarranty = {
    ...cleanManual,
    id: 'manual-no-warranty-1',
    specs: { 'الضمان': 'بدون ضمان' },
    warranty_months: 0,
  };
  setContext({ products: [noWarranty], selectedProductId: noWarranty.id, quickViewProduct: noWarranty });
  const noWarrantyDetails = renderToString(React.createElement(ProductDetails));
  const noWarrantyQuick = renderToString(React.createElement(QuickViewModal));
  assert.match(noWarrantyDetails, /بدون ضمان/);
  assert.match(noWarrantyQuick, /بدون ضمان/);
  assert.doesNotMatch(noWarrantyDetails, /اسأل المحل عن الضمان/);
});
