import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { unzipSync, strFromU8 } from 'fflate';
import readXlsxFile, { readSheet } from 'read-excel-file/node';
import * as access from '../lib/access.js';
import * as totp from '../lib/totp.js';
import * as mediaStorage from '../lib/mediaStorage.js';
import { passwordHash, passwordMatches } from '../lib/session.js';

const require = createRequire(import.meta.url);

function compile(file, mocks = {}) {
  const filename = fileURLToPath(new URL('../' + file, import.meta.url));
  const source = fs.readFileSync(filename, 'utf8');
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

const categories = compile('src/utils/categories.ts');
const imageUrl = compile('src/utils/imageUrl.ts');
const amazonEnricher = compile('src/utils/amazonEnricher.ts');
const exportZip = compile('src/utils/productExportZip.ts', {
  './categories': categories,
  './imageUrl': imageUrl,
  './amazonEnricher': amazonEnricher
});

const TINY_JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const TINY_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const TINY_PNG_BASE64 = Buffer.from(TINY_PNG_BYTES).toString('base64');

const richProduct = {
  id: 'prod-anker-737',
  sku: 'ANK-737-EG',
  asin: 'B09VPHVT2Z',
  model_name: 'A1289',
  catalog_status: 'estimated',
  image_is_illustrative: true,
  name_ar: 'باور بانك أنكر 737 قدرة 140 وات / شاشة ذكية',
  name_en: 'Anker 737 Power Bank 24000mAh 140W',
  brand: 'Anker',
  category: 'powerbanks',
  condition: 'brand_new',
  price: 4950,
  original_price: 5600,
  discount_percentage: 12,
  cost_price: 4100,
  stock: 8,
  in_stock: true,
  warranty_months: 18,
  storage: '',
  color_ar: 'أسود',
  color_en: 'Black',
  color_hex: '#111827',
  available_colors: [{ name_ar: 'أسود', name_en: 'Black', hex: '#111827' }],
  images: [
    '/product-images/anker-737-main.jpg',
    `data:image/png;base64,${TINY_PNG_BASE64}`,
    'https://cdn.example.net/anker-737-ports.jpg',
    'https://blocked.example.net/unreachable.jpg',
    '/product-placeholder.svg'
  ],
  recorded_images: ['/product-images/anker-737-main.jpg'],
  description_ar: 'باور بانك فائق السرعة بقدرة 140 وات وشاشة رقمية لعرض الطاقة المتبقية.',
  description_en: 'Ultra-fast 140W 2-way charging portable charger with smart digital display.',
  about_item: [
    'قدرة شحن ثنائية الاتجاه تصل إلى 140 وات PD 3.1',
    'سعة 24,000 مللي أمبير تكفي لشحن اللابتوب والهاتف'
  ],
  specs: {
    'السعة': '24000mAh',
    'القدرة القصوى': '140W PD 3.1',
    '__catalog_import': '{"secret":"internal_blob"}',
    '__product_data': '{"internal":true}'
  },
  quick_specs: {
    'المنافذ': '2x USB-C + 1x USB-A'
  },
  feature_banners: [
    {
      tag: 'GaN',
      title: 'شحن ذكي',
      description: 'حماية متكاملة ضد الحرارة',
      image_url: 'https://cdn.example.net/anker-banner.png'
    }
  ],
  data_sources: [{ url: 'https://www.anker.com/products/a1289', title: 'Anker Official' }],
  social_links: { facebook: 'https://www.facebook.com/JOESTORE2022' },
  created_at: '2026-10-12'
};

test('sanitizeExportFilename and buildProductZipFileName strip unsafe Windows chars and reserved names', () => {
  assert.equal(exportZip.sanitizeExportFilename('CON'), 'product_CON');
  assert.equal(exportZip.sanitizeExportFilename('a<b>c:d/e\\f|g?h*i'), 'a b c d e f g h i');
  const zipName = exportZip.buildProductZipFileName(richProduct);
  assert.ok(zipName.endsWith('.zip'));
  assert.ok(!/[<>:"/\\|?*]/.test(zipName));
  assert.match(zipName, /ANK-737-EG/);
});

test('collectProductExportImageUrls deduplicates images, drops placeholders, and separates banners', () => {
  const { galleryUrls, bannerUrls } = exportZip.collectProductExportImageUrls(richProduct);
  assert.deepEqual(galleryUrls, [
    '/product-images/anker-737-main.jpg',
    `data:image/png;base64,${TINY_PNG_BASE64}`,
    'https://cdn.example.net/anker-737-ports.jpg',
    'https://blocked.example.net/unreachable.jpg'
  ]);
  assert.deepEqual(bannerUrls, ['https://cdn.example.net/anker-banner.png']);
});

test('formatProductDetailsTxt includes all bilingual fields, Amazon warnings, specs, and skips __internal keys', () => {
  const txt = exportZip.formatProductDetailsTxt(richProduct, {
    storeOrigin: 'https://www.joestore-eg.com',
    manifest: [
      { filename: '01-main.jpg', source: '/product-images/anker-737-main.jpg', mimeType: 'image/jpeg', bytes: 12 }
    ],
    failedImages: [{ url: 'https://blocked.example.net/unreachable.jpg', reason: 'timeout' }]
  });

  assert.ok(txt.startsWith('\uFEFF'), 'UTF-8 BOM is present for Windows tools');
  assert.ok(txt.includes('\r\n'), 'Uses CRLF line endings for Windows Notepad');
  assert.match(txt, /حالة البيانات "تقديرية \(estimated\)"/);
  assert.match(txt, /صورة توضيحية/);
  assert.match(txt, /ANK-737-EG/);
  assert.match(txt, /B09VPHVT2Z/);
  assert.match(txt, /باور بانك أنكر 737/);
  assert.match(txt, /Anker 737 Power Bank 24000mAh 140W/);
  assert.match(txt, /4950 EGP/);
  assert.match(txt, /140W PD 3\.1/);
  assert.match(txt, /2x USB-C \+ 1x USB-A/);
  assert.match(txt, /قدرة شحن ثنائية الاتجاه/);
  assert.match(txt, /Ultra-fast 140W/);
  assert.match(txt, /01-main\.jpg/);
  assert.match(txt, /https:\/\/blocked\.example\.net\/unreachable\.jpg/);
  assert.doesNotMatch(txt, /internal_blob/);
  assert.doesNotMatch(txt, /__catalog_import/);
});

test('buildProductZipArchive creates a valid unpackable ZIP with images, banners, and product-details.xlsx by default', async () => {
  const fetchImpl = async (url) => {
    if (url === '/product-images/anker-737-main.jpg') {
      return new Response(TINY_JPEG_BYTES, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }
    throw new Error('Blocked direct external fetch');
  };

  const fetchExternalImage = async (productId, url) => {
    assert.equal(productId, 'prod-anker-737');
    if (url === 'https://cdn.example.net/anker-737-ports.jpg') {
      return { base64: Buffer.from(TINY_JPEG_BYTES).toString('base64'), contentType: 'image/jpeg' };
    }
    if (url === 'https://cdn.example.net/anker-banner.png') {
      return { base64: TINY_PNG_BASE64, contentType: 'image/png' };
    }
    return null;
  };

  const archive = await exportZip.buildProductZipArchive(richProduct, {
    storeOrigin: 'https://www.joestore-eg.com',
    fetchImpl,
    fetchExternalImage,
    convertWebpToJpeg: false
  });

  assert.equal(archive.detailsFileName, 'product-details.xlsx');
  assert.equal(archive.imageCount, 3);
  assert.equal(archive.bannerCount, 1);
  assert.equal(archive.failedImages.length, 1);
  assert.equal(archive.failedImages[0].url, 'https://blocked.example.net/unreachable.jpg');

  const unpacked = unzipSync(archive.zipBytes);
  const entryNames = Object.keys(unpacked).sort();
  assert.deepEqual(entryNames, [
    '01-main.jpg',
    '02.png',
    '03.jpg',
    'banners/banner-01.png',
    'product-details.xlsx'
  ]);
  assert.deepEqual(Array.from(unpacked['01-main.jpg']), Array.from(TINY_JPEG_BYTES));
  assert.deepEqual(Array.from(unpacked['02.png']), Array.from(TINY_PNG_BYTES));

  const xlsxBuf = Buffer.from(unpacked['product-details.xlsx']);
  assert.equal(xlsxBuf[0], 0x50, 'XLSX starts with PK zip signature');
  assert.equal(xlsxBuf[1], 0x4b, 'XLSX starts with PK zip signature');

  const sheets = await readXlsxFile(xlsxBuf);
  assert.deepEqual(sheets.map(s => s.sheet), ['تفاصيل المنتج', 'المواصفات الفنية', 'الصور والبانرات']);

  const detailsRows = await readSheet(xlsxBuf, 'تفاصيل المنتج');
  const flatDetails = detailsRows.flat().map(v => (v == null ? '' : String(v))).join('\n');
  assert.match(flatDetails, /Anker 737 Power Bank 24000mAh 140W/);
  assert.match(flatDetails, /باور بانك فائق السرعة/);
  assert.match(flatDetails, /قدرة شحن ثنائية الاتجاه/);
  assert.match(flatDetails, /4950/);
  assert.doesNotMatch(flatDetails, /internal_blob/);

  const specRows = await readSheet(xlsxBuf, 'المواصفات الفنية');
  const flatSpecs = specRows.flat().map(v => (v == null ? '' : String(v))).join('\n');
  assert.match(flatSpecs, /140W PD 3\.1/);
  assert.match(flatSpecs, /2x USB-C \+ 1x USB-A/);
  assert.doesNotMatch(flatSpecs, /__catalog_import/);

  const mediaRows = await readSheet(xlsxBuf, 'الصور والبانرات');
  const flatMedia = mediaRows.flat().map(v => (v == null ? '' : String(v))).join('\n');
  assert.match(flatMedia, /03\.jpg/);
  assert.match(flatMedia, /banners\/banner-01\.png/);
  assert.match(flatMedia, /https:\/\/blocked\.example\.net\/unreachable\.jpg/);
});

test('buildProductZipArchive honors selection flags and supports detailsFormat txt backwards compatibility', async () => {
  const fetchImpl = async (url) => {
    if (url === '/product-images/anker-737-main.jpg') {
      return new Response(TINY_JPEG_BYTES, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    }
    return new Response(null, { status: 404 });
  };

  const singleImgProduct = {
    ...richProduct,
    images: ['/product-images/anker-737-main.jpg'],
    recorded_images: []
  };

  const filteredArchive = await exportZip.buildProductZipArchive(singleImgProduct, {
    storeOrigin: 'https://www.joestore-eg.com',
    fetchImpl,
    convertWebpToJpeg: false,
    selection: {
      includeDescriptionAr: false,
      includeDescriptionEn: false,
      includeFeatures: false,
      includeSpecs: false,
      includeVariants: false,
      includeBanners: false,
      includePricingAndStock: false,
      includeWarningsAndSource: false
    }
  });

  assert.equal(filteredArchive.imageCount, 1);
  assert.equal(filteredArchive.bannerCount, 0);
  const filteredEntries = unzipSync(filteredArchive.zipBytes);
  assert.deepEqual(Object.keys(filteredEntries).sort(), ['01-main.jpg', 'product-details.xlsx']);

  const filteredXlsx = Buffer.from(filteredEntries['product-details.xlsx']);
  const filteredSheets = await readXlsxFile(filteredXlsx);
  assert.deepEqual(filteredSheets.map(s => s.sheet), ['تفاصيل المنتج', 'الصور والبانرات']);
  const filteredText = (await readSheet(filteredXlsx, 'تفاصيل المنتج'))
    .flat()
    .map(v => (v == null ? '' : String(v)))
    .join('\n');
  assert.match(filteredText, /ANK-737-EG/);
  assert.doesNotMatch(filteredText, /باور بانك فائق السرعة/);
  assert.doesNotMatch(filteredText, /Ultra-fast 140W/);
  assert.doesNotMatch(filteredText, /قدرة شحن ثنائية الاتجاه/);
  assert.doesNotMatch(filteredText, /4950/);

  const txtArchive = await exportZip.buildProductZipArchive(singleImgProduct, {
    storeOrigin: 'https://www.joestore-eg.com',
    fetchImpl,
    convertWebpToJpeg: false,
    detailsFormat: 'txt'
  });
  assert.equal(txtArchive.detailsFileName, 'product-details.txt');
  const txtUnpacked = unzipSync(txtArchive.zipBytes);
  assert.ok(txtUnpacked['product-details.txt']);
  assert.match(strFromU8(txtUnpacked['product-details.txt']), /Anker 737 Power Bank 24000mAh 140W/);
});

test('api/store fetchProductImageForExport enforces auth, product-URL binding, SSRF IP blocks, and image MIME checks', async () => {
  const address = compile('src/utils/deliveryAddress.ts');
  const monMock = {
    fetchWithTimeout: (url, init, _timeoutMs, fetchImpl = fetch) => fetchImpl(url, init),
    logStructured() {},
    recordOperationalAlert: async () => {}
  };
  const pricingMock = {
    sanitizeUploadedImage: x => x,
    calculateServerShippingFee: () => 0,
    validateAndComputeCouponDiscount: () => ({ discount: 0 })
  };
  const rateMock = {
    extractClientIp: () => '127.0.0.1',
    checkRateLimit: async () => ({ allowed: true, remaining: 5, retryAfterSeconds: 0 }),
    clearRateLimit: async () => {}
  };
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
    '../lib/mailer.js': { sendTransactionalEmail: async () => ({ sent: true }) },
    '../lib/access.js': access,
    '../lib/mediaStorage.js': mediaStorage,
    '../src/utils/deliveryAddress.js': address,
    '../server/orderWrites.js': {},
    '../lib/totp.js': totp,
    '../lib/session.js': {
      database: () => { throw new Error('Unexpected live database'); },
      currentUser: () => null,
      passwordMatches,
      passwordHash,
      pendingSecondFactor: async () => null,
      issueSession: async () => {},
      endAllSessions: async () => {},
      clearSessionCookie() {}
    }
  });

  const res = { setHeader() {} };
  const productStaff = { id: 'staff-1', role: 'customer', email: 's@example.invalid', admin_permissions: ['products'] };
  const ordersOnlyStaff = { id: 'staff-2', role: 'customer', email: 'o@example.invalid', admin_permissions: ['orders'] };
  const denySql = () => { throw new Error('Must reject before DB'); };

  // 1. Auth checks
  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://cdn.example.com/a.jpg'] }, { user: null, sql: denySql }),
    e => e.status === 403
  );
  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://cdn.example.com/a.jpg'] }, { user: ordersOnlyStaff, sql: denySql }),
    e => e.status === 403
  );

  // 2. Arbitrary URL not registered on the product in DB is rejected
  const dbRow = {
    id: 'p1',
    images: [
      'https://cdn.example.com/valid.jpg',
      'https://169.254.169.254/latest/meta-data/',
      'https://rebind.example.com/secret.jpg',
      'https://cdn.example.com/evil.svg',
      'https://cdn.example.com/huge.jpg'
    ],
    specs: {}
  };
  const sql = async () => [dbRow];
  const publicLookup = async () => [{ address: '93.184.216.34', family: 4 }];

  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://evil.example.com/other.jpg'] }, {
      user: productStaff, sql, lookup: publicLookup
    }),
    e => e.status === 403
  );

  // 3. Private / metadata IPs & DNS rebinding to private IPs are blocked
  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://169.254.169.254/latest/meta-data/'] }, {
      user: productStaff, sql, lookup: publicLookup
    }),
    e => e.status === 403
  );
  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://rebind.example.com/secret.jpg'] }, {
      user: productStaff,
      sql,
      lookup: async () => [{ address: '192.168.1.10', family: 4 }]
    }),
    e => e.status === 403
  );

  // 4. Non-raster / SVG responses are rejected
  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://cdn.example.com/evil.svg'] }, {
      user: productStaff,
      sql,
      lookup: publicLookup,
      fetch: async () => new Response('<svg/>', { status: 200, headers: { 'content-type': 'image/svg+xml' } })
    }),
    e => e.status === 415
  );

  // 5. Oversized image payloads are rejected
  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://cdn.example.com/huge.jpg'] }, {
      user: productStaff,
      sql,
      lookup: publicLookup,
      fetch: async () => new Response(new Uint8Array(2_600_000), { status: 200, headers: { 'content-type': 'image/jpeg' } })
    }),
    e => e.status === 413
  );

  // 6. Valid registered external raster image returns base64 + contentType
  const ok = await execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://cdn.example.com/valid.jpg'] }, {
    user: productStaff,
    sql,
    lookup: publicLookup,
    fetch: async () => new Response(TINY_JPEG_BYTES, { status: 200, headers: { 'content-type': 'image/jpeg' } })
  });
  assert.equal(ok.contentType, 'image/jpeg');
  assert.deepEqual(Array.from(Buffer.from(ok.base64, 'base64')), Array.from(TINY_JPEG_BYTES));

  // 7. Scraped catalog RBAC isolation + scraped_products URL binding
  const scrapedStaff = { id: 'staff-scr', role: 'customer', email: 'sc@example.invalid', admin_permissions: ['scraped_catalog'] };
  const scrapedSql = async (strings) => {
    const q = strings.join('?');
    if (/FROM scraped_products/i.test(q)) {
      return [{
        id: 'scr-1',
        images: ['https://cdn.example.com/scr-img.jpg'],
        extra_data: { feature_banners: [{ image_url: 'https://cdn.example.com/scr-banner.png' }] }
      }];
    }
    return [];
  };
  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['p1', 'https://cdn.example.com/valid.jpg', 'products'] }, {
      user: scrapedStaff, sql: denySql, lookup: publicLookup
    }),
    e => e.status === 403
  );
  await assert.rejects(
    execute({}, res, { method: 'fetchProductImageForExport', args: ['scr-1', 'https://cdn.example.com/scr-img.jpg', 'scraped_products'] }, {
      user: productStaff, sql: denySql, lookup: publicLookup
    }),
    e => e.status === 403
  );
  const okScraped = await execute({}, res, { method: 'fetchProductImageForExport', args: ['scr-1', 'https://cdn.example.com/scr-img.jpg', 'scraped_products'] }, {
    user: scrapedStaff,
    sql: scrapedSql,
    lookup: publicLookup,
    fetch: async () => new Response(TINY_JPEG_BYTES, { status: 200, headers: { 'content-type': 'image/jpeg' } })
  });
  assert.equal(okScraped.contentType, 'image/jpeg');
});

test('scrapedProductToExportProduct maps all scraped fields, images, banners, and currency reference safely', () => {
  const mappedUsd = exportZip.scrapedProductToExportProduct({
    id: 'scr-anker-1',
    source_site: 'anker',
    source_domain: 'anker.com',
    source_url: 'https://anker.com/products/a3959',
    sku: 'A3959',
    name_ar: 'Anker Soundcore P30i',
    name_en: 'Anker Soundcore P30i',
    brand: 'Anker',
    source_category: 'Audio',
    source_categories: ['Audio'],
    suggested_category: 'headsets',
    source_price: 49.99,
    source_currency: 'USD',
    source_in_stock: true,
    images: ['https://cdn.example.com/1.jpg', 'https://cdn.example.com/2.jpg'],
    description_ar: 'وصف عربي',
    description_en: 'English desc',
    features: ['ANC 42dB'],
    specs: { Bluetooth: '5.4' },
    variants: [{ title: 'Black', sku: 'A3959-BLK', price: 49.99 }],
    extra_data: { ean: '194644123456', warranty: '18 months', feature_banners: [{ title: 'Hero', image_url: 'https://cdn.example.com/b1.png' }] },
    status: 'pending',
    scraped_at: '2026-12-26T00:00:00Z'
  });
  assert.equal(mappedUsd.price, 0);
  assert.equal(mappedUsd.specs['Source Reference Price'], '49.99 USD');
  assert.equal(mappedUsd.specs['EAN / Barcode'], '194644123456');
  assert.equal(mappedUsd.images.length, 2);
  assert.equal(mappedUsd.feature_banners.length, 1);
  assert.equal(mappedUsd.about_item[0], 'ANC 42dB');
  assert.equal(mappedUsd.data_sources[0].url, 'https://anker.com/products/a3959');
});
