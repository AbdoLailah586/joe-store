import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';

process.loadEnvFile('.env');
const rawUrl = process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '';
if (!rawUrl) {
  console.error('❌ Missing DATABASE_URL');
  process.exit(1);
}
const sql = neon(rawUrl);

const SCRAPED_DIR = path.resolve('data/scraped_catalog');
const DEFAULT_SITES = [
  'hainoteko',
  'elmaktabatech',
  'anker',
  'oraimo',
  'zoka',
  'amazon_eg',
  'eloroby',
  'etisal',
  'elshennawy',
  'targetstoreg',
  'kimostore',
  'vontx',
  'juomla',
  'shiftstore',
  'hardwaremarket',
  'handasia',
  'three_egypt',
  'makerselectronics',
  'raneen',
  '3rafoty'
];

function resolveSelectedSites() {
  const idx = process.argv.indexOf('--sites');
  if (idx !== -1) {
    const cliSites = process.argv.slice(idx + 1).filter(s => s && !s.startsWith('--'));
    if (cliSites.length > 0) return cliSites;
  }
  return DEFAULT_SITES;
}
const SITES = resolveSelectedSites();

const MATCH_STOP_WORDS = new Set([
  'original', 'brand', 'new', 'with', 'and', 'for', 'the', 'edition', 'pro', 'plus', 'max', 'mini',
  'wireless', 'bluetooth', 'smart', 'watch', 'smartwatch', 'earbuds', 'headphones', 'headset',
  'charger', 'cable', 'power', 'bank', 'powerbank', 'speaker', 'usb', 'type', 'black', 'white',
  'اصلي', 'أصلي', 'جديد', 'ساعة', 'ذكية', 'سماعة', 'شاحن', 'كابل', 'باور', 'بانك', 'سبيكر', 'مكبر', 'صوت', 'بلوتوث', 'مع', 'لون', 'اسود', 'أبيض'
]);

function normalizeMatchText(raw) {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
    .trim();
}

const SPEC_UNIT_CODE_RE = /^(?:\d+(?:mah|wh|hz|khz|ghz|gb|tb|mb|mm|cm|ft|db|mp|hr|hrs|days?|w|a|v|k|g|m|s|p)|usb\d*|typec|pd\d*|qc\d*|qi\d*|ipx?\d+|bt\d*|gen\d+|pro\d*|max\d*|ultra\d*|mini\d*|air\d*|lite\d*|plus\d*|5g|4g|3d|4k|8k|hd)$/i;

function extractDistinctiveCodes(raw) {
  const tokens = String(raw ?? '').toLowerCase().match(/[a-z0-9]+(?:[-_][a-z0-9]+)*/g) || [];
  const codes = new Set();
  for (const t of tokens) {
    const compact = t.replace(/[-_]/g, '');
    if (compact.length >= 3 && /[a-z]/.test(compact) && /\d/.test(compact) && !SPEC_UNIT_CODE_RE.test(compact)) {
      codes.add(compact);
    }
  }
  return [...codes];
}

function extractMatchTokens(raw) {
  return normalizeMatchText(raw)
    .split(/\s+/)
    .filter(t => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
}

function buildStoreIndex(storeRows) {
  return storeRows.map(r => {
    let details = {};
    try {
      const raw = r.specs?.__product_data;
      details = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
    } catch {}
    const combined = `${r.name_en || ''} ${r.name_ar || ''} ${details?.sku || ''} ${details?.model_name || ''}`;
    return {
      id: String(r.id),
      brandNorm: normalizeMatchText(r.brand),
      skuNorm: normalizeMatchText(details?.sku || '').replace(/\s+/g, ''),
      modelNorm: normalizeMatchText(details?.model_name || '').replace(/\s+/g, ''),
      titleArNorm: normalizeMatchText(r.name_ar),
      titleEnNorm: normalizeMatchText(r.name_en),
      codes: new Set(extractDistinctiveCodes(combined)),
      tokens: new Set(extractMatchTokens(`${r.name_en || ''} ${r.name_ar || ''}`))
    };
  });
}

const BRAND_GROUPS = {
  soundcore: 'anker',
  anker: 'anker',
  eufy: 'anker',
  nebula: 'anker',
  hollyview: 'hollyview',
  hollyland: 'hollyview',
  redmi: 'xiaomi',
  xiaomi: 'xiaomi'
};
function brandsCompatible(a, b) {
  if (!a || !b) return false;
  const ga = BRAND_GROUPS[a] || a;
  const gb = BRAND_GROUPS[b] || b;
  return ga === gb || ga.includes(gb) || gb.includes(ga);
}

function findMatch(item, candidates) {
  const brandNorm = normalizeMatchText(item.brand);
  const skuNorm = normalizeMatchText(item.sku).replace(/\s+/g, '');
  const modelNorm = normalizeMatchText(item.model_name).replace(/\s+/g, '');
  const titleEnNorm = normalizeMatchText(item.name_en);
  const titleArNorm = normalizeMatchText(item.name_ar);
  const itemCodes = extractDistinctiveCodes(`${item.sku || ''} ${item.model_name || ''} ${item.name_en || ''} ${item.name_ar || ''}`);
  const itemTokens = extractMatchTokens(`${item.name_en || ''} ${item.name_ar || ''}`);

  for (const c of candidates) {
    if (titleEnNorm && titleEnNorm.length >= 6 && titleEnNorm === c.titleEnNorm) return c.id;
    if (titleArNorm && titleArNorm.length >= 6 && titleArNorm === c.titleArNorm) return c.id;
    if (skuNorm && skuNorm.length >= 5 && /[a-z]/.test(skuNorm) && /\d/.test(skuNorm) && (skuNorm === c.skuNorm || skuNorm === c.modelNorm)) return c.id;
    if (modelNorm && modelNorm.length >= 5 && /[a-z]/.test(modelNorm) && /\d/.test(modelNorm) && (modelNorm === c.modelNorm || modelNorm === c.skuNorm)) return c.id;
  }

  let bestId = null;
  let bestScore = 0;
  for (const c of candidates) {
    const sameBrand = brandsCompatible(brandNorm, c.brandNorm);
    const sharedCodes = itemCodes.filter(code => c.codes.has(code));
    if (sharedCodes.length > 0 && sameBrand) {
      const score = 100 + sharedCodes.length * 10;
      if (score > bestScore) { bestScore = score; bestId = c.id; }
      continue;
    }
    if (sameBrand && itemTokens.length >= 3 && c.tokens.size >= 3) {
      const overlap = itemTokens.filter(t => c.tokens.has(t)).length;
      const ratio = overlap / Math.max(itemTokens.length, c.tokens.size);
      if (overlap >= 3 && ratio >= 0.78) {
        const score = Math.round(ratio * 90);
        if (score > bestScore) { bestScore = score; bestId = c.id; }
      }
    }
  }
  return bestId;
}

async function main() {
  const items = [];
  for (const site of SITES) {
    const fpath = path.join(SCRAPED_DIR, `${site}.json`);
    if (!fs.existsSync(fpath)) {
      console.warn(`⚠️ Missing ${fpath}, skipping`);
      continue;
    }
    const list = JSON.parse(fs.readFileSync(fpath, 'utf8'));
    console.log(`📦 Loaded ${list.length} items from ${site}.json`);
    items.push(...list);
  }

  if (!items.length) {
    console.error('❌ No scraped items found to ingest.');
    process.exit(1);
  }

  const storeRows = await sql`SELECT id, name_ar, name_en, brand, specs FROM products;`;
  const candidates = buildStoreIndex(storeRows);
  console.log(`🔎 Matching against ${candidates.length} existing JOE Store products...`);

  const seenUrls = new Set();
  const deduped = [];
  for (const item of items) {
    if (!item.source_url || seenUrls.has(item.source_url)) continue;
    seenUrls.add(item.source_url);
    deduped.push(item);
  }

  let matched = 0;
  let inserted = 0;
  const chunkSize = 80;
  for (let i = 0; i < deduped.length; i += chunkSize) {
    const chunk = deduped.slice(i, i + chunkSize).map(item => {
      const mId = findMatch(item, candidates);
      if (mId) matched++;
      return {
        id: String(item.id).slice(0, 140),
        source_site: String(item.source_site).slice(0, 60),
        source_domain: String(item.source_domain).slice(0, 160),
        source_url: String(item.source_url).slice(0, 1500),
        source_product_id: item.source_product_id ? String(item.source_product_id).slice(0, 160) : null,
        sku: item.sku ? String(item.sku).slice(0, 140) : null,
        model_name: item.model_name ? String(item.model_name).slice(0, 200) : null,
        name_ar: String(item.name_ar || item.name_en).slice(0, 350),
        name_en: String(item.name_en || item.name_ar).slice(0, 350),
        brand: String(item.brand || 'Generic').slice(0, 140),
        source_category: String(item.source_category || '').slice(0, 500),
        source_categories: Array.isArray(item.source_categories) ? item.source_categories : [],
        suggested_category: String(item.suggested_category || 'accessories').slice(0, 80),
        source_price: item.source_price != null ? Number(item.source_price) : null,
        source_currency: String(item.source_currency || 'EGP').slice(0, 16),
        source_in_stock: item.source_in_stock !== false,
        images: Array.isArray(item.images) ? item.images.slice(0, 60) : [],
        description_ar: String(item.description_ar || '').slice(0, 8000),
        description_en: String(item.description_en || '').slice(0, 8000),
        features: Array.isArray(item.features) ? item.features.slice(0, 35) : [],
        specs: item.specs && typeof item.specs === 'object' ? item.specs : {},
        variants: Array.isArray(item.variants) ? item.variants.slice(0, 30) : [],
        extra_data: item.extra_data && typeof item.extra_data === 'object' ? item.extra_data : {},
        status: mId ? 'already_in_store' : 'pending',
        matched_product_id: mId
      };
    });

    await sql.query(
      `INSERT INTO scraped_products (
        id, source_site, source_domain, source_url, source_product_id, sku, model_name,
        name_ar, name_en, brand, source_category, source_categories, suggested_category,
        source_price, source_currency, source_in_stock, images, description_ar, description_en,
        features, specs, variants, extra_data, status, matched_product_id
      )
      SELECT
        r.id, r.source_site, r.source_domain, r.source_url, r.source_product_id, r.sku, r.model_name,
        r.name_ar, r.name_en, r.brand, r.source_category, r.source_categories, r.suggested_category,
        r.source_price, r.source_currency, r.source_in_stock, r.images, r.description_ar, r.description_en,
        r.features, r.specs, r.variants, r.extra_data, r.status, r.matched_product_id
      FROM jsonb_to_recordset($1::jsonb) AS r(
        id VARCHAR(140), source_site VARCHAR(60), source_domain VARCHAR(160), source_url TEXT,
        source_product_id VARCHAR(160), sku VARCHAR(140), model_name VARCHAR(200),
        name_ar VARCHAR(350), name_en VARCHAR(350), brand VARCHAR(140),
        source_category TEXT, source_categories JSONB, suggested_category VARCHAR(80),
        source_price NUMERIC(12,2), source_currency VARCHAR(16), source_in_stock BOOLEAN,
        images JSONB, description_ar TEXT, description_en TEXT,
        features JSONB, specs JSONB, variants JSONB, extra_data JSONB,
        status VARCHAR(32), matched_product_id VARCHAR(100)
      )
      ON CONFLICT (source_url) DO UPDATE SET
        source_product_id = EXCLUDED.source_product_id,
        sku = EXCLUDED.sku,
        model_name = EXCLUDED.model_name,
        name_ar = EXCLUDED.name_ar,
        name_en = EXCLUDED.name_en,
        brand = EXCLUDED.brand,
        source_category = EXCLUDED.source_category,
        source_categories = EXCLUDED.source_categories,
        suggested_category = EXCLUDED.suggested_category,
        source_price = EXCLUDED.source_price,
        source_currency = EXCLUDED.source_currency,
        source_in_stock = EXCLUDED.source_in_stock,
        images = EXCLUDED.images,
        description_ar = EXCLUDED.description_ar,
        description_en = EXCLUDED.description_en,
        features = EXCLUDED.features,
        specs = EXCLUDED.specs,
        variants = EXCLUDED.variants,
        extra_data = EXCLUDED.extra_data,
        matched_product_id = CASE
          WHEN scraped_products.status = 'approved' THEN scraped_products.matched_product_id
          ELSE EXCLUDED.matched_product_id
        END,
        status = CASE
          WHEN scraped_products.status IN ('approved', 'ignored') THEN scraped_products.status
          WHEN EXCLUDED.matched_product_id IS NOT NULL THEN 'already_in_store'
          ELSE 'pending'
        END,
        updated_at = NOW();`,
      [JSON.stringify(chunk)]
    );
    inserted += chunk.length;
    console.log(`   Upserted ${inserted}/${deduped.length}...`);
  }

  const [{ total: liveProductsCount }] = await sql`SELECT COUNT(*)::int AS total FROM products;`;
  const siteBreakdown = await sql`
    SELECT source_site, COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
      COUNT(*) FILTER (WHERE status = 'already_in_store')::int AS matched,
      ROUND(AVG(jsonb_array_length(images)), 2) AS avg_images
    FROM scraped_products
    GROUP BY source_site
    ORDER BY total DESC;
  `;

  console.log('\n✅ Ingestion Complete!');
  console.log(`   • Live JOE Store products table count (untouched): ${liveProductsCount}`);
  console.log(`   • Scraped rows processed: ${inserted} (auto-matched to existing store: ${matched})`);
  console.table(siteBreakdown);
}

main().catch(err => {
  console.error('❌ Ingestion failed:', err);
  process.exit(1);
});
