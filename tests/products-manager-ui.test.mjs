import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

function compile(file, mocks = {}) {
  const source = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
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

const icons = new Proxy({}, { get: () => () => null });
const imageUrl = compile('src/utils/imageUrl.ts');
const fileValidation = compile('src/utils/fileValidation.ts');
const bulkProductUpdate = compile('src/utils/bulkProductUpdate.ts');

function loadManager(reactMock = React) {
  return compile('src/pages/admin/ProductsCatalogManager.tsx', {
    react: reactMock,
    'lucide-react': icons,
    '../../utils/imageUrl': imageUrl,
    '../../utils/fileValidation': fileValidation,
    '../../utils/bulkProductUpdate': bulkProductUpdate,
    '../../components/Pagination': { Pagination: () => null }
  });
}

const sampleProducts = [
  {
    id: 'prod-1',
    name_ar: 'شاحن أنكر زولو 20 وات',
    name_en: 'Anker Zolo 20W Charger',
    brand: 'Anker',
    category: 'chargers',
    condition: 'brand_new',
    price: 499,
    stock: 12,
    warranty_months: 18,
    is_active: true,
    is_featured: false,
    images: ['https://cdn.example.com/zolo-1.jpg', 'https://cdn.example.com/zolo-2.jpg'],
    specs: {}
  },
  {
    id: 'prod-2',
    name_ar: 'سماعة سوند كور P30i',
    name_en: 'Soundcore P30i',
    brand: 'Soundcore',
    category: 'headsets',
    condition: 'brand_new',
    price: 2150,
    stock: 5,
    warranty_months: 12,
    is_active: false,
    is_featured: true,
    images: ['https://cdn.example.com/p30i-1.jpg'],
    specs: {}
  }
];

test('validateQuickSaveDraft and isDraftDirty enforce clean inline name/price/image edits', () => {
  const { validateQuickSaveDraft, isDraftDirty } = loadManager();

  assert.equal(isDraftDirty(sampleProducts[0], undefined), false);
  assert.equal(
    isDraftDirty(sampleProducts[0], {
      name_ar: 'شاحن أنكر زولو 20 وات',
      priceInput: '499',
      images: ['https://cdn.example.com/zolo-1.jpg', 'https://cdn.example.com/zolo-2.jpg']
    }),
    false
  );
  assert.equal(
    isDraftDirty(sampleProducts[0], {
      name_ar: 'شاحن أنكر زولو 20W الجديد',
      priceInput: '499',
      images: ['https://cdn.example.com/zolo-1.jpg', 'https://cdn.example.com/zolo-2.jpg']
    }),
    true
  );

  const emptyName = validateQuickSaveDraft({ name_ar: '   ', priceInput: '500', images: [] });
  assert.equal(emptyName.valid, false);

  const badPrice = validateQuickSaveDraft({ name_ar: 'شاحن', priceInput: '-10', images: [] });
  assert.equal(badPrice.valid, false);

  const valid = validateQuickSaveDraft({
    name_ar: ' شاحن أنكر زولو ',
    priceInput: '549',
    images: ['https://cdn.example.com/new.jpg', '/product-placeholder.svg']
  });
  assert.equal(valid.valid, true);
  assert.deepEqual(valid.payload, {
    name_ar: 'شاحن أنكر زولو',
    price: 549,
    images: ['https://cdn.example.com/new.jpg']
  });
});

test('ProductsCatalogManager renders focused inline table view (image, inline name, inline price, save, full edit, zip export)', () => {
  const { ProductsCatalogManager } = loadManager();
  const html = renderToString(
    React.createElement(ProductsCatalogManager, {
      products: sampleProducts,
      homepageFeaturedIds: ['prod-2'],
      initialViewMode: 'table',
      onQuickSave: () => {},
      onFullEdit: () => {},
      onToggleVisibility: () => {},
      onToggleFeatured: () => {},
      onDuplicate: () => {},
      onDelete: () => {},
      onShowInfo: () => {},
      onDownloadZip: () => {}
    })
  );

  assert.match(html, /عرض جدول/);
  assert.match(html, /عرض مربعات/);
  assert.match(html, /تحديد الكل في الصفحة/);
  assert.match(html, /تحديد جميع منتجات هذه الصفحة/);
  assert.match(html, /تحديد شاحن أنكر زولو 20 وات/);
  assert.match(html, /<table/);
  assert.match(html, /value="شاحن أنكر زولو 20 وات"/);
  assert.match(html, /value="499"/);
  assert.match(html, /حفظ/);
  assert.match(html, /تعديل كامل/);
  assert.match(html, /تنزيل ملف مضغوط للمنتج شاحن أنكر زولو 20 وات/);
  assert.match(html, />ZIP</);
  // Table remains focused without heavy battery/condition spec columns
  assert.doesNotMatch(html, /<th>البطارية<\/th>/);
  assert.doesNotMatch(html, /<th>الحالة<\/th>/);
});

test('ProductsCatalogManager renders square card grid view with large image, inline name, inline price, save, zip export and details trigger', () => {
  const { ProductsCatalogManager } = loadManager();
  const html = renderToString(
    React.createElement(ProductsCatalogManager, {
      products: sampleProducts,
      homepageFeaturedIds: [],
      initialViewMode: 'grid',
      onQuickSave: () => {},
      onFullEdit: () => {},
      onToggleVisibility: () => {},
      onToggleFeatured: () => {},
      onDuplicate: () => {},
      onDelete: () => {},
      onShowInfo: () => {},
      onDownloadZip: () => {}
    })
  );

  assert.doesNotMatch(html, /<table/);
  assert.match(html, /تحديد شاحن أنكر زولو 20 وات/);
  assert.match(html, /تحديد سماعة سوند كور P30i/);
  assert.match(html, /aspect-square/);
  assert.match(html, /https:\/\/cdn\.example\.com\/zolo-1\.jpg/);
  assert.match(html, /تغيير الصورة/);
  assert.match(html, /value="سماعة سوند كور P30i"/);
  assert.match(html, /value="2150"/);
  assert.match(html, /حفظ/);
  assert.match(html, /التفاصيل/);
  assert.match(html, /تنزيل ملف مضغوط للمنتج سماعة سوند كور P30i/);
  assert.match(html, />ZIP</);
});
