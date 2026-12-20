import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const cache = new Map();

function loadTs(relPath) {
  const abs = path.resolve(root, relPath);
  if (cache.has(abs)) return cache.get(abs).exports;
  const code = ts.transpileModule(fs.readFileSync(abs, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod = { exports: {} };
  cache.set(abs, mod);
  const localRequire = (spec) => {
    if (spec.startsWith('.')) {
      const target = path.resolve(path.dirname(abs), spec.replace(/\.js$/, '.ts'));
      return loadTs(path.relative(root, target));
    }
    return {};
  };
  new Function('require', 'module', 'exports', code)(localRequire, mod, mod.exports);
  return mod.exports;
}

const nlp = loadTs('src/utils/nlpSearch/index.ts');

const sampleProducts = [
  {
    id: 'prod-oraimo-otw630',
    sku: 'ORA-OTW630',
    name_ar: 'سماعة أذن لاسلكية أورايمو SpaceBuds',
    name_en: 'Oraimo SpaceBuds Wireless Earbuds OTW-630',
    brand: 'Oraimo',
    category: 'headsets',
    price: 1200,
    original_price: 1500,
    stock: 10,
    in_stock: true,
    rating: 4.9,
    description_ar: 'سماعة بلوتوث بعزل ضوضاء ANC',
    description_en: 'Bluetooth earbuds with ANC',
    specs: {},
    images: [],
    warranty_months: 12,
    reviews_count: 20,
    condition: 'brand_new',
  },
  {
    id: 'prod-anker-25w',
    sku: 'ANK-25W',
    name_ar: 'شاحن أنكر 25 واط سريع',
    name_en: 'Anker 25W Compact Fast Charger',
    brand: 'Anker',
    category: 'chargers',
    price: 450,
    stock: 5,
    in_stock: true,
    rating: 4.8,
    description_ar: 'راس شاحن اصلي USB Type-C',
    description_en: 'Original fast charging adapter',
    specs: {},
    images: [],
    warranty_months: 12,
    reviews_count: 15,
    condition: 'brand_new',
  },
  {
    id: 'prod-samsung-25w',
    sku: 'SAM-25W',
    name_ar: 'شاحن سامسونج 25 واط أصلي',
    name_en: 'Samsung 25W Fast Charger',
    brand: 'Samsung',
    category: 'chargers',
    price: 650,
    stock: 8,
    in_stock: true,
    rating: 4.7,
    description_ar: 'شاحن تايب سي سريع',
    description_en: 'Samsung USB-C wall charger',
    specs: {},
    images: [],
    warranty_months: 12,
    reviews_count: 30,
    condition: 'brand_new',
  },
  {
    id: 'prod-cable-joyroom',
    sku: 'JR-CAB-12',
    name_ar: 'كابل شحن جوي روم',
    name_en: 'Joyroom USB-C Charging Cable',
    brand: 'Joyroom',
    category: 'cables',
    price: 180,
    original_price: 250,
    stock: 20,
    in_stock: true,
    rating: 4.6,
    description_ar: 'سلك شحن سريع',
    description_en: 'Durable fast charging cable',
    specs: {},
    images: [],
    warranty_months: 6,
    reviews_count: 12,
    condition: 'brand_new',
  },
  {
    id: 'prod-watch-cheap',
    sku: 'W-100',
    name_ar: 'ساعة ذكية اقتصادية',
    name_en: 'Budget Smart Watch',
    brand: 'Generic',
    category: 'smartwatches',
    price: 650,
    stock: 4,
    in_stock: true,
    rating: 4.2,
    description_ar: 'ساعة بلوتوث',
    description_en: 'Smartwatch bluetooth',
    specs: {},
    images: [],
    warranty_months: 3,
    reviews_count: 5,
    condition: 'brand_new',
  },
  {
    id: 'prod-watch-pro',
    sku: 'W-PRO',
    name_ar: 'ساعة ذكية برو',
    name_en: 'Pro Smart Watch Ultra',
    brand: 'Generic',
    category: 'smartwatches',
    price: 2100,
    stock: 3,
    in_stock: true,
    rating: 4.8,
    description_ar: 'ساعة ذكية شاشة اموليد',
    description_en: 'AMOLED Smartwatch',
    specs: {},
    images: [],
    warranty_months: 12,
    reviews_count: 10,
    condition: 'brand_new',
  },
  {
    id: 'prod-case-android',
    sku: 'CASE-01',
    name_ar: 'جراب حماية شفاف',
    name_en: 'Clear Phone Case andriod',
    brand: 'Generic',
    category: 'cases_protection',
    price: 120,
    stock: 15,
    in_stock: true,
    rating: 4.5,
    description_ar: 'جراب شفاف ضد الصدمات',
    description_en: 'Shockproof phone cover',
    specs: {},
    images: [],
    warranty_months: 0,
    reviews_count: 4,
    condition: 'brand_new',
  },
];

test('MED DP matches course example: intention -> execution = 8', () => {
  const { distance, ops } = nlp.minEditDistance('intention', 'execution', 1, 1, 2, true);
  assert.equal(distance, 8);
  assert.ok(ops.length > 0);
});

test('Keyboard layout converters map Arabic 101 <-> English QWERTY accurately', () => {
  assert.equal(nlp.convertArToEnLayout('خقش'), 'ora');
  assert.equal(nlp.convertArToEnLayout('خقشهةخ'), 'oraimo');
  assert.equal(nlp.convertArToEnLayout('ؤشلامث'), 'cable');
  assert.equal(nlp.convertArToEnLayout('عسلا'), 'usb');
  assert.equal(nlp.convertEnToArLayout('[vhf'), 'جراب');
  assert.equal(nlp.convertEnToArLayout('uv,q'), 'عروض');
});

test('Full NLP engine handles wrong keyboard layout (exact, prefix, typo, ligature, reverse, mixed)', () => {
  const engine = nlp.getJoeStoreSearchEngine(sampleProducts);

  // Full word 'oraimo' typed on Arabic keyboard
  const r1 = engine.search('خقشهةخ');
  assert.equal(r1.results[0]?.id, 'prod-oraimo-otw630');
  assert.equal(r1.layout_corrections[0]?.converted, 'oraimo');

  // Prefix 'ora' (O=خ, R=ق, A=ش)
  const r2 = engine.search('خقش');
  assert.equal(r2.results[0]?.id, 'prod-oraimo-otw630');
  assert.equal(r2.layout_corrections[0]?.converted, 'ora');

  // Wrong layout + typo 'orimo' -> 'oraimo'
  const r3 = engine.search('خقهةخ');
  assert.equal(r3.results[0]?.id, 'prod-oraimo-otw630');

  // Ligature 'لا' -> 'b' ('cable')
  const r4 = engine.search('ؤشلامث');
  assert.equal(r4.results[0]?.id, 'prod-cable-joyroom');

  // Reverse English keyboard typing Arabic intent 'uv,q' -> 'عروض'
  const r5 = engine.search('uv,q');
  assert.equal(r5.intent.want_offers, true);
  assert.ok(r5.total_hits >= 2);

  // Mixed query: valid Arabic + wrong-layout English
  const r6 = engine.search('شاحن شىنثق');
  assert.equal(r6.results[0]?.id, 'prod-anker-25w');

  // Reverse English keyboard typing Arabic product '[vhf' -> 'جراب'
  const r7 = engine.search('[vhf');
  assert.equal(r7.results[0]?.id, 'prod-case-android');
});

test('Full NLP engine handles synonyms, typos, intents, SKU codes, and OOD rejection', () => {
  const engine = nlp.getJoeStoreSearchEngine(sampleProducts);

  assert.equal(engine.search('عاوز سماعة بلوتوث').results[0]?.id, 'prod-oraimo-otw630');
  assert.equal(engine.search('orimo earbuds').results[0]?.id, 'prod-oraimo-otw630');
  assert.equal(engine.search('شاحن سامسونج 25 واط').results[0]?.id, 'prod-samsung-25w');
  assert.equal(engine.search('أرخص ساعة ذكية').results[0]?.id, 'prod-watch-cheap');
  assert.equal(engine.search('ساعة ذكية أقل من 1000 جنيه').results[0]?.id, 'prod-watch-cheap');
  assert.equal(engine.search('جراب android').results[0]?.id, 'prod-case-android');
  assert.equal(engine.search('JR-CAB-12', { adminMode: true, disableIntentFilters: true }).results[0]?.id, 'prod-cable-joyroom');
  assert.equal(engine.search('غسالة ملابس اتوماتيك').total_hits, 0);
});

test('smartTextMatches handles Arabic normalization and wrong keyboard layout', () => {
  assert.equal(nlp.smartTextMatches('احمد', 'أحمد محمد علي'), true);
  assert.equal(nlp.smartTextMatches('خقشهةخ', 'Oraimo Accessories'), true);
});
