import { getJoeStoreSearchEngine } from '../src/utils/nlpSearch/index.js';
import { cancelOrder as cancelStoredOrder } from './orderWrites.js';
/// <reference types="vite/client" />
import { neon } from '@neondatabase/serverless';
import { decodeDeliveryNotes, encodeDeliveryNotes, formatDeliveryAddress } from '../src/utils/deliveryAddress.js';
import type { Product, Order, CategoryKey, OrderStatus, PaymentMethod, PaymentStatus, ScrapedProduct, ScrapedCatalogResponse } from '../src/types/index.js';
import {
    DEFAULT_WHATSAPP_TEMPLATES,
    buildServerOrderWhatsAppMessage,
    dispatchWhatsAppViaCrm,
    ensureWhatsAppNotificationsTable,
    resolveCrmConfig,
    resolveWhatsAppAutoTriggers,
    testWhatsAppCrmConnection
} from './whatsappCrm.js';
import { toAdminPaymentGatewayState, resolvePaymentGatewayConfig } from './paymentGateway.js';
import { fetchWithTimeout } from './monitoring.js';

// Read connection string strictly from environment variables
// Dev configuration loads .env after imports. Resolve the server connection when
// a query runs, so localhost and deployed functions use the same private setting.
const queryClient = () => neon(process.env.DATABASE_URL || process.env.VITE_DATABASE_URL || '');
const sql: any = Object.assign((strings: any, ...values: any[]) => queryClient()(strings, ...values), {
    query: (...args: any[]) => (queryClient().query as any)(...args)
});

const PRODUCT_BASE_COLUMNS = `id, name_ar, name_en, category, brand, price, old_price, cost_price, stock_quantity, is_active, is_featured, is_preowned, battery_health, warranty, colors, storage_options, images`;
const PRODUCT_CLEAN_SPECS_SQL = `(CASE WHEN specs IS NULL THEN '{}'::jsonb WHEN jsonb_typeof(specs->'__product_data') = 'object' THEN jsonb_set(specs - '__catalog_import', '{__product_data}', ((specs->'__product_data') - 'recorded_images' - 'images'), true) ELSE specs - '__catalog_import' END) AS specs`;
const PRODUCT_SUMMARY_SPECS_SQL = `(CASE WHEN specs IS NULL THEN '{}'::jsonb WHEN jsonb_typeof(specs->'__product_data') = 'object' THEN jsonb_set(specs - '__catalog_import', '{__product_data}', ((specs->'__product_data') - 'recorded_images' - 'images' - 'feature_banners' - 'customer_reviews' - 'data_sources' - 'about_item' - 'about_item_ar' - 'about_item_en'), true) ELSE specs - '__catalog_import' END) AS specs`;
const PRODUCT_SELECT_COLUMNS = `${PRODUCT_BASE_COLUMNS}, ${PRODUCT_CLEAN_SPECS_SQL}, created_at, updated_at`;
const PRODUCT_SUMMARY_SELECT_COLUMNS = `${PRODUCT_BASE_COLUMNS}, ${PRODUCT_SUMMARY_SPECS_SQL}, created_at, updated_at`;
const SCRAPED_PRODUCT_SELECT_COLUMNS = `id, source_site, source_domain, source_url, source_product_id, sku, model_name, name_ar, name_en, brand, source_category, source_categories, suggested_category, source_price, source_currency, source_in_stock, images, description_ar, description_en, features, specs, variants, extra_data, status, matched_product_id, approved_product_id, approved_at, approved_by, scraped_at, updated_at`;
const ORDER_SELECT_COLUMNS = `id, order_number, customer_id, customer_name, customer_phone, customer_email, governorate, address, notes, items, subtotal, shipping_fee, discount, coupon_code, payment_receipt_url, idempotency_key, invoice_number, print_status, printed_at, total, payment_method, payment_status, payment_reference, status, courier_name, packed_at, packed_by, cancellation_reason, cancelled_by, cancelled_at, created_at, updated_at`;

let printQueueSchemaReady: Promise<void> | null = null;
export async function ensurePrintQueueColumns(): Promise<void> {
    if (!printQueueSchemaReady) {
        printQueueSchemaReady = (async () => {
            await sql.query(`
              DO $$
              BEGIN
                IF EXISTS (
                  SELECT 1 FROM information_schema.tables WHERE table_name = 'orders'
                ) AND NOT EXISTS (
                  SELECT 1 FROM information_schema.columns
                  WHERE table_name = 'orders' AND column_name = 'print_status'
                ) THEN
                  ALTER TABLE orders ADD COLUMN print_status VARCHAR(24);
                  UPDATE orders SET print_status = 'skipped' WHERE print_status IS NULL;
                  ALTER TABLE orders ALTER COLUMN print_status SET DEFAULT 'pending';
                  ALTER TABLE orders ALTER COLUMN print_status SET NOT NULL;
                END IF;
              END $$;
            `);
            await sql.query(`ALTER TABLE IF EXISTS orders ADD COLUMN IF NOT EXISTS printed_at TIMESTAMPTZ;`);
            await sql.query(`
              CREATE INDEX IF NOT EXISTS idx_orders_print_pending
                ON orders(created_at ASC)
                WHERE print_status = 'pending' AND status <> 'cancelled';
            `);
        })().catch(err => {
            printQueueSchemaReady = null;
            throw err;
        });
    }
    return printQueueSchemaReady;
}

let crmSchemaReady: Promise<void> | null = null;
export async function ensureUserCrmColumns(): Promise<void> {
    if (!crmSchemaReady) {
        crmSchemaReady = (async () => {
            await sql.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;`);
            await sql.query(`
              ALTER TABLE active_carts
                ADD COLUMN IF NOT EXISTS source_channel VARCHAR(80),
                ADD COLUMN IF NOT EXISTS source_label VARCHAR(160),
                ADD COLUMN IF NOT EXISTS referrer TEXT,
                ADD COLUMN IF NOT EXISTS landing_path TEXT,
                ADD COLUMN IF NOT EXISTS utm_source VARCHAR(120),
                ADD COLUMN IF NOT EXISTS utm_medium VARCHAR(120),
                ADD COLUMN IF NOT EXISTS utm_campaign VARCHAR(160),
                ADD COLUMN IF NOT EXISTS utm_content VARCHAR(160),
                ADD COLUMN IF NOT EXISTS utm_term VARCHAR(160),
                ADD COLUMN IF NOT EXISTS click_id VARCHAR(200),
                ADD COLUMN IF NOT EXISTS device_type VARCHAR(40);
            `);
            await sql.query(`
              CREATE TABLE IF NOT EXISTS visitor_sessions (
                session_id TEXT PRIMARY KEY,
                customer_id TEXT,
                customer_name TEXT,
                customer_phone TEXT,
                customer_email TEXT,
                source_channel TEXT,
                source_label TEXT,
                referrer TEXT,
                landing_path TEXT,
                last_path TEXT,
                utm_source TEXT,
                utm_medium TEXT,
                utm_campaign TEXT,
                utm_content TEXT,
                utm_term TEXT,
                click_id TEXT,
                device_type TEXT,
                user_agent TEXT,
                metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
                first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                visit_count INTEGER NOT NULL DEFAULT 1
              );
            `);
            await sql.query(`
              ALTER TABLE visitor_sessions
                ADD COLUMN IF NOT EXISTS customer_email TEXT,
                ADD COLUMN IF NOT EXISTS utm_content TEXT,
                ADD COLUMN IF NOT EXISTS utm_term TEXT,
                ADD COLUMN IF NOT EXISTS click_id TEXT,
                ADD COLUMN IF NOT EXISTS user_agent TEXT,
                ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
                ADD COLUMN IF NOT EXISTS visit_count INTEGER NOT NULL DEFAULT 1;
            `);
        })().catch(err => {
            crmSchemaReady = null;
            throw err;
        });
    }
    return crmSchemaReady;
}

let scrapedCatalogSchemaReady: Promise<void> | null = null;
export async function ensureScrapedCatalogSchema(): Promise<void> {
    if (!scrapedCatalogSchemaReady) {
        scrapedCatalogSchemaReady = (async () => {
            await sql.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`).catch(() => {});
            await sql.query(`
              CREATE TABLE IF NOT EXISTS scraped_products (
                id VARCHAR(140) PRIMARY KEY,
                source_site VARCHAR(60) NOT NULL,
                source_domain VARCHAR(160) NOT NULL,
                source_url TEXT NOT NULL UNIQUE,
                source_product_id VARCHAR(160),
                sku VARCHAR(140),
                model_name VARCHAR(200),
                name_ar VARCHAR(350) NOT NULL,
                name_en VARCHAR(350) NOT NULL,
                brand VARCHAR(140) NOT NULL,
                source_category TEXT NOT NULL DEFAULT '',
                source_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
                suggested_category VARCHAR(80) NOT NULL DEFAULT 'accessories',
                source_price NUMERIC(12, 2),
                source_currency VARCHAR(16) NOT NULL DEFAULT 'EGP',
                source_in_stock BOOLEAN NOT NULL DEFAULT true,
                images JSONB NOT NULL DEFAULT '[]'::jsonb,
                description_ar TEXT NOT NULL DEFAULT '',
                description_en TEXT NOT NULL DEFAULT '',
                features JSONB NOT NULL DEFAULT '[]'::jsonb,
                specs JSONB NOT NULL DEFAULT '{}'::jsonb,
                variants JSONB NOT NULL DEFAULT '[]'::jsonb,
                extra_data JSONB NOT NULL DEFAULT '{}'::jsonb,
                status VARCHAR(32) NOT NULL DEFAULT 'pending',
                matched_product_id VARCHAR(100),
                approved_product_id VARCHAR(100),
                approved_at TIMESTAMPTZ,
                approved_by VARCHAR(100),
                scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
              );
            `);
            await sql.query(`CREATE INDEX IF NOT EXISTS idx_scraped_products_site ON scraped_products(source_site);`);
            await sql.query(`CREATE INDEX IF NOT EXISTS idx_scraped_products_status ON scraped_products(status);`);
            await sql.query(`CREATE INDEX IF NOT EXISTS idx_scraped_products_brand ON scraped_products(brand);`);
            await sql.query(`CREATE INDEX IF NOT EXISTS idx_scraped_products_category ON scraped_products(suggested_category);`);
            await sql.query(`CREATE INDEX IF NOT EXISTS idx_scraped_products_matched ON scraped_products(matched_product_id) WHERE matched_product_id IS NOT NULL;`);
        })().catch(err => {
            scrapedCatalogSchemaReady = null;
            throw err;
        });
    }
    return scrapedCatalogSchemaReady;
}

function sanitizeCatalogImageUrl(raw: unknown): string | undefined {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim().replace(/\0/g, '');
    if (!trimmed) return undefined;
    if (trimmed.startsWith('/product-images/') && !trimmed.includes('..') && trimmed.length <= 500) {
        return trimmed;
    }
    if (trimmed.startsWith('data:')) {
        const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
        if (!match) return undefined;
        const approxBytes = Math.floor((match[2].replace(/\s+/g, '').length * 3) / 4);
        if (approxBytes <= 0 || approxBytes > 1_500_000) return undefined;
        return trimmed;
    }
    try {
        const parsed = new URL(trimmed);
        if ((parsed.protocol === 'https:' || parsed.protocol === 'http:') && trimmed.length <= 1500) {
            return parsed.toString();
        }
    } catch {}
    return undefined;
}

function sanitizeCatalogImages(list: unknown): string[] {
    if (!Array.isArray(list)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of list) {
        const clean = sanitizeCatalogImageUrl(item);
        if (!clean || seen.has(clean)) continue;
        seen.add(clean);
        out.push(clean);
        if (out.length >= 60) break;
    }
    return out;
}

function cleanScrapedString(value: unknown, maxLen = 4000): string {
    return String(value ?? '').replace(/\0/g, '').trim().slice(0, maxLen);
}

const MATCH_STOP_WORDS = new Set([
    'original', 'brand', 'new', 'with', 'and', 'for', 'the', 'edition', 'pro', 'plus', 'max', 'mini',
    'wireless', 'bluetooth', 'smart', 'watch', 'smartwatch', 'earbuds', 'headphones', 'headset',
    'charger', 'cable', 'power', 'bank', 'powerbank', 'speaker', 'usb', 'type', 'black', 'white',
    'اصلي', 'أصلي', 'جديد', 'ساعة', 'ذكية', 'سماعة', 'شاحن', 'كابل', 'باور', 'بانك', 'سبيكر', 'مكبر', 'صوت', 'بلوتوث', 'مع', 'لون', 'اسود', 'أبيض'
]);

function normalizeMatchText(raw: unknown): string {
    return String(raw ?? '')
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ')
        .trim();
}

const SPEC_UNIT_CODE_RE = /^(?:\d+(?:mah|wh|hz|khz|ghz|gb|tb|mb|mm|cm|ft|db|mp|hr|hrs|days?|w|a|v|k|g|m|s|p)|usb\d*|typec|pd\d*|qc\d*|qi\d*|ipx?\d+|bt\d*|gen\d+|pro\d*|max\d*|ultra\d*|mini\d*|air\d*|lite\d*|plus\d*|5g|4g|3d|4k|8k|hd)$/i;

function extractDistinctiveCodes(raw: unknown): string[] {
    const cleaned = String(raw ?? '').toLowerCase();
    const tokens = cleaned.match(/[a-z0-9]+(?:[-_][a-z0-9]+)*/g) || [];
    const codes = new Set<string>();
    for (const t of tokens) {
        const compact = t.replace(/[-_]/g, '');
        if (compact.length >= 3 && /[a-z]/.test(compact) && /\d/.test(compact) && !SPEC_UNIT_CODE_RE.test(compact)) {
            codes.add(compact);
        }
    }
    return [...codes];
}

function extractMatchTokens(raw: unknown): string[] {
    return normalizeMatchText(raw)
        .split(/\s+/)
        .filter(t => t.length >= 2 && !MATCH_STOP_WORDS.has(t));
}

interface StoreMatchCandidate {
    id: string;
    name_ar: string;
    name_en: string;
    brandNorm: string;
    skuNorm: string;
    modelNorm: string;
    titleArNorm: string;
    titleEnNorm: string;
    codes: Set<string>;
    tokens: Set<string>;
}

function buildStoreMatchIndex(storeRows: any[]): StoreMatchCandidate[] {
    return storeRows.map(r => {
        let details: any = {};
        try {
            const raw = r.specs?.__product_data;
            details = typeof raw === 'string' ? JSON.parse(raw) : (raw || {});
        } catch {}
        const combined = `${r.name_en || ''} ${r.name_ar || ''} ${details?.sku || ''} ${details?.model_name || ''}`;
        return {
            id: String(r.id),
            name_ar: String(r.name_ar || ''),
            name_en: String(r.name_en || ''),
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

const BRAND_GROUPS: Record<string, string> = { soundcore: 'anker', anker: 'anker', redmi: 'xiaomi', xiaomi: 'xiaomi' };
function brandsCompatible(a: string, b: string): boolean {
    if (!a || !b) return false;
    const ga = BRAND_GROUPS[a] || a;
    const gb = BRAND_GROUPS[b] || b;
    return ga === gb || ga.includes(gb) || gb.includes(ga);
}
function findBestStoreMatch(item: { sku?: string; model_name?: string; name_ar?: string; name_en?: string; brand?: string }, candidates: StoreMatchCandidate[]): string | null {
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
        if (skuNorm && skuNorm.length >= 5 && /[a-z]/.test(skuNorm) && /\d/.test(skuNorm) && (skuNorm === c.skuNorm || skuNorm === c.modelNorm)) {
            return c.id;
        }
        if (modelNorm && modelNorm.length >= 5 && /[a-z]/.test(modelNorm) && /\d/.test(modelNorm) && (modelNorm === c.modelNorm || modelNorm === c.skuNorm)) {
            return c.id;
        }
    }

    let bestId: string | null = null;
    let bestScore = 0;
    for (const c of candidates) {
        const sameBrand = brandsCompatible(brandNorm, c.brandNorm);
        const sharedCodes = itemCodes.filter(code => c.codes.has(code));
        if (sharedCodes.length > 0 && sameBrand) {
            const score = 100 + sharedCodes.length * 10;
            if (score > bestScore) {
                bestScore = score;
                bestId = c.id;
            }
            continue;
        }
        if (sameBrand && itemTokens.length >= 3 && c.tokens.size >= 3) {
            const overlap = itemTokens.filter(t => c.tokens.has(t)).length;
            const ratio = overlap / Math.max(itemTokens.length, c.tokens.size);
            if (overlap >= 3 && ratio >= 0.78) {
                const score = Math.round(ratio * 90);
                if (score > bestScore) {
                    bestScore = score;
                    bestId = c.id;
                }
            }
        }
    }
    return bestId;
}

function mapRowToScrapedProduct(row: any, matchedMap?: Map<string, { id: string; name_ar: string; price: number; images_count: number; is_active?: boolean }>): ScrapedProduct {
    const matchedId = row.approved_product_id || row.matched_product_id || null;
    const summary = matchedId && matchedMap ? matchedMap.get(String(matchedId)) || null : null;
    const rawSpecs = row.specs && typeof row.specs === 'object' && !Array.isArray(row.specs) ? row.specs : {};
    const specs: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawSpecs)) {
        if (k && v !== null && v !== undefined && String(v).trim()) {
            specs[String(k)] = String(v).trim();
        }
    }
    return {
        id: String(row.id),
        source_site: String(row.source_site || ''),
        source_domain: String(row.source_domain || ''),
        source_url: String(row.source_url || ''),
        source_product_id: row.source_product_id || undefined,
        sku: row.sku || undefined,
        model_name: row.model_name || undefined,
        name_ar: String(row.name_ar || row.name_en || ''),
        name_en: String(row.name_en || row.name_ar || ''),
        brand: String(row.brand || 'Generic'),
        source_category: String(row.source_category || ''),
        source_categories: Array.isArray(row.source_categories) ? row.source_categories.map(String) : [],
        suggested_category: (row.suggested_category || 'accessories') as CategoryKey,
        source_price: row.source_price != null ? Number(row.source_price) : null,
        source_currency: String(row.source_currency || 'EGP'),
        source_in_stock: row.source_in_stock !== false,
        images: Array.isArray(row.images) ? row.images.filter((u: any) => typeof u === 'string' && u.trim()) : [],
        description_ar: String(row.description_ar || ''),
        description_en: String(row.description_en || ''),
        features: Array.isArray(row.features) ? row.features.map(String).filter(Boolean) : [],
        specs,
        variants: Array.isArray(row.variants) ? row.variants : [],
        extra_data: row.extra_data && typeof row.extra_data === 'object' ? row.extra_data : {},
        status: (row.status || 'pending') as ScrapedProduct['status'],
        matched_product_id: row.matched_product_id || null,
        matched_product_summary: summary,
        approved_product_id: row.approved_product_id || null,
        approved_at: row.approved_at ? new Date(row.approved_at).toISOString() : null,
        approved_by: row.approved_by || null,
        scraped_at: row.scraped_at ? new Date(row.scraped_at).toISOString() : new Date().toISOString(),
        updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString()
    };
}

export interface ActiveCartRecord {
    session_id: string;
    customer_name?: string;
    customer_phone?: string;
    items: any[];
    subtotal: number;
    is_abandoned: boolean;
    recovered: boolean;
    last_updated_at: string;
}
export interface CustomerActivityRecord {
    id: number;
    session_id: string;
    customer_id?: string;
    action_type: 'search' | 'view_product' | 'view_category' | 'add_to_cart';
    target_id?: string;
    metadata: Record<string, any>;
    created_at: string;
}
function sanitizeRowSocialLinks(raw: any): Product['social_links'] {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const out: NonNullable<Product['social_links']> = {};
    for (const k of ['facebook', 'tiktok', 'instagram'] as const) {
        const v = typeof raw[k] === 'string' ? raw[k].trim() : '';
        if (!v) continue;
        try {
            const u = new URL(v);
            if (u.protocol === 'http:' || u.protocol === 'https:') out[k] = u.toString();
        } catch {}
    }
    return Object.keys(out).length ? out : undefined;
}
function mergeAvailableColors(rowColors: any, detailColors: any) {
    const rList = Array.isArray(rowColors) ? rowColors : [];
    const dList = Array.isArray(detailColors) ? detailColors : [];
    if (dList.length === 0) return rList;
    const hasObjectEntries = dList.some((c: any) => c && typeof c === 'object' && (c.name_ar || c.name_en || c.hex));
    if (!hasObjectEntries) return rList.length > 0 ? rList : dList;
    return dList.map((c: any, idx: number) => {
        if (!c || typeof c !== 'object') return rList[idx] || c;
        const match = rList.find((r: any) =>
            r && typeof r === 'object' && (
                (c.name_ar && r.name_ar === c.name_ar) ||
                (c.hex && r.hex === c.hex)
            )
        );
        return {
            name_ar: c.name_ar || match?.name_ar || '',
            name_en: c.name_en || match?.name_en || '',
            hex: c.hex || match?.hex || '#64748b'
        };
    });
}
// Convert PostgreSQL DB row to frontend Product type
function mapRowToProduct(row: any): Product {
    const isPreowned = Boolean(row.is_preowned);
    let details: Partial<Product> = {};
    try {
        const saved = row.specs?.__product_data;
        details = typeof saved === 'string' ? JSON.parse(saved) : (saved || {});
        if (!details || typeof details !== 'object' || Array.isArray(details))
            details = {};
    }
    catch {
        details = {};
    }
    const publicSpecs = Object.fromEntries(Object.entries(row.specs || {})
        .filter(([key, value]) => !key.startsWith('__') && !key.startsWith('description_') && typeof value === 'string'));
    const imported = row.id?.startsWith('prod-pos-');
    return {
        id: row.id,
        sku: details.sku || row.id.toUpperCase(),
        model_name: details.model_name,
        catalog_status: details.catalog_status,
        image_is_illustrative: details.image_is_illustrative,
        data_sources: details.data_sources,
        social_links: sanitizeRowSocialLinks(details.social_links),
        source_row: details.source_row,
        source_item_code: details.source_item_code,
        source_name: details.source_name,
        raw_source_stock: details.raw_source_stock,
        name_ar: row.name_ar,
        name_en: row.name_en,
        category: row.category as CategoryKey,
        brand: row.brand,
        condition: details.condition !== undefined ? details.condition : (isPreowned ? 'mint' : imported ? 'unknown' : 'brand_new'),
        battery_health: details.battery_health !== undefined ? details.battery_health : (row.battery_health ? parseInt(String(row.battery_health).replace('%', '')) : undefined),
        storage: details.storage || (Array.isArray(row.storage_options) && row.storage_options.length > 0 ? row.storage_options[0] : undefined),
        available_storages: details.available_storages || (Array.isArray(row.storage_options) ? row.storage_options : []),
        color_ar: details.color_ar || (Array.isArray(row.colors) && row.colors.length > 0 ? row.colors[0]?.name_ar : undefined),
        color_en: details.color_en || (Array.isArray(row.colors) && row.colors.length > 0 ? row.colors[0]?.name_en : undefined),
        color_hex: details.color_hex || (Array.isArray(row.colors) && row.colors.length > 0 ? row.colors[0]?.hex : undefined),
        available_colors: mergeAvailableColors(row.colors, details.available_colors),
        price: Number(row.price),
        original_price: row.old_price ? Number(row.old_price) : undefined,
        cost_price: details.cost_price != null ? Number(details.cost_price)
            : row.cost_price != null ? Number(row.cost_price) : undefined,
        discount_percentage: row.old_price && Number(row.old_price) > Number(row.price)
            ? Math.round(((Number(row.old_price) - Number(row.price)) / Number(row.old_price)) * 100)
            : undefined,
        stock: Math.max(0, row.stock_quantity ?? 0),
        recorded_stock: row.stock_quantity == null ? undefined : Number(row.stock_quantity),
        recorded_images: Array.isArray(row.images) ? row.images.filter(url => typeof url === 'string' && url.trim()) : [],
        in_stock: (row.stock_quantity ?? 0) > 0 && Number(row.price) > 0 && (row.is_active ?? true),
        is_active: row.is_active ?? true,
        images: Array.isArray(row.images) && row.images.length > 0 ? row.images : ['/product-placeholder.svg'],
        description_ar: details.description_ar !== undefined ? details.description_ar : (row.specs?.description_ar || row.name_ar),
        description_en: details.description_en !== undefined ? details.description_en : (row.specs?.description_en || row.name_en),
        specs: publicSpecs as Record<string, string>,
        specs_ar: (details.specs_ar && typeof details.specs_ar === 'object' ? details.specs_ar : undefined) as Record<string, string> | undefined,
        specs_en: (details.specs_en && typeof details.specs_en === 'object' ? details.specs_en : undefined) as Record<string, string> | undefined,
        warranty: details.warranty || row.warranty || undefined,
        warranty_en: details.warranty_en || undefined,
        warranty_months: details.warranty_months ?? (Number.parseInt(row.warranty, 10) || 0),
        rating: details.rating ?? 0,
        reviews_count: details.reviews_count ?? 0,
        about_item: details.about_item,
        about_item_ar: Array.isArray(details.about_item_ar) ? details.about_item_ar : details.about_item,
        about_item_en: Array.isArray(details.about_item_en) ? details.about_item_en : undefined,
        quick_specs: details.quick_specs,
        quick_specs_ar: (details.quick_specs_ar && typeof details.quick_specs_ar === 'object' ? details.quick_specs_ar : details.quick_specs) as Record<string, string> | undefined,
        quick_specs_en: (details.quick_specs_en && typeof details.quick_specs_en === 'object' ? details.quick_specs_en : undefined) as Record<string, string> | undefined,
        feature_banners: details.feature_banners,
        customer_reviews: details.customer_reviews,
        rating_breakdown: details.rating_breakdown,
        is_featured: Boolean(row.is_featured),
        is_best_seller: Boolean(row.is_featured),
        is_flash_sale: Boolean(row.old_price && Number(row.old_price) > Number(row.price)),
        created_at: row.created_at ? new Date(row.created_at).toISOString().split('T')[0] : '2026-03-01'
    };
}
// Convert PostgreSQL DB row to frontend Order type
export function mapRowToOrder(r: any): Order {
    const delivery = decodeDeliveryNotes(r.notes);
    return {
        ...delivery,
        id: r.id,
        order_number: r.order_number || r.id,
        customer_name: r.customer_name || 'عميل جو ستور',
        customer_phone: r.customer_phone || '01554826209',
        customer_whatsapp: delivery.customer_whatsapp || r.customer_phone || '',
        customer_email: r.customer_email || undefined,
        governorate: r.governorate || 'الدقهلية - المنصورة',
        city: delivery.city || r.city || '',
        address_details: delivery.address_details || r.address || '',
        notes: delivery.notes,
        items: Array.isArray(r.items) ? r.items : [],
        subtotal: Number(r.subtotal || 0),
        shipping_fee: Number(r.shipping_fee || 0),
        discount: Number(r.discount || 0),
        coupon_code: r.coupon_code || undefined,
        payment_receipt_url: r.payment_receipt_url || undefined,
        idempotency_key: r.idempotency_key || undefined,
        invoice_number: r.invoice_number || (r.order_number ? `INV-${r.order_number}` : undefined),
        print_status: (r.print_status === 'printed' || r.print_status === 'skipped' || r.print_status === 'pending' ? r.print_status : undefined),
        printed_at: r.printed_at ? new Date(r.printed_at).toISOString() : undefined,
        total: Number(r.total || 0),
        payment_method: (r.payment_method || 'cod') as PaymentMethod,
        payment_status: (r.payment_status || 'unpaid') as PaymentStatus,
        payment_reference: r.payment_reference || undefined,
        order_status: (r.status || 'pending') as OrderStatus,
        tracking_number: r.order_number || r.id,
        courier_name: r.courier_name || undefined,
        packed_at: r.packed_at || undefined, packed_by: r.packed_by || undefined,
        whatsapp_notification_sent: true,
        cancellation_reason: r.cancellation_reason || undefined,
        cancelled_by: r.cancelled_by || undefined,
        cancelled_at: r.cancelled_at ? new Date(r.cancelled_at).toISOString() : undefined,
        created_at: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        updated_at: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString()
    };
}
export async function logAudit(entry: {
  actorId?: string; actorName?: string; action: string; entity: string; entityId?: string;
  before?: any; after?: any; reason?: string;
}): Promise<void> {
  try {
    await sql`
      INSERT INTO audit_log (id, actor_id, actor_name, action, entity, entity_id, before_data, after_data, reason)
      VALUES (
        ${`audit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`},
        ${entry.actorId || null},
        ${entry.actorName || null},
        ${entry.action},
        ${entry.entity},
        ${entry.entityId || null},
        ${entry.before !== undefined ? JSON.stringify(entry.before) : null}::jsonb,
        ${entry.after !== undefined ? JSON.stringify(entry.after) : null}::jsonb,
        ${entry.reason || null}
      );
    `;
  } catch (error) {
    console.warn('⚠️ Could not write audit log entry:', error);
  }
}
const _serverCatalogCache: {
    all?: { ts: number; products: Product[] };
    active?: { ts: number; products: Product[] };
} = {};

function invalidateServerCatalogCache(): void {
    _serverCatalogCache.all = undefined;
    _serverCatalogCache.active = undefined;
}

export const neonDb = {
    async getAllProducts(params?: {
        includeHidden?: boolean;
    }): Promise<Product[]> {
        const pageSize = 300;
        const first = await this.getProducts({ limit: pageSize, includeHidden: params?.includeHidden });
        if (first.total <= pageSize)
            return first.products;
        const remaining = await Promise.all(Array.from({ length: Math.ceil(first.total / pageSize) - 1 }, (_, index) => this.getProducts({ limit: pageSize, offset: (index + 1) * pageSize,
            includeHidden: params?.includeHidden })));
        const products = [...first.products, ...remaining.flatMap(page => page.products)];
        if (new Set(products.map(product => product.id)).size !== first.total) {
            throw new Error('The catalog could not be loaded completely; retaining the previous catalog.');
        }
        return products;
    },
    /**
     * 1. Get products for client catalog with pagination and search
     * Scalable for 12,000+ items using SQL indexes and LIMIT/OFFSET
     */
    async getProducts(params?: {
        category?: string;
        search?: string;
        limit?: number;
        offset?: number;
        includeHidden?: boolean;
        summary?: boolean;
    }): Promise<{
        products: Product[];
        total: number;
    }> {
        try {
            const limit = params?.limit || 50;
            const offset = params?.offset || 0;
            const category = params?.category;
            const search = params?.search?.trim();
            const includeHidden = params?.includeHidden ?? false;
            const selectCols = params?.summary && !includeHidden ? PRODUCT_SUMMARY_SELECT_COLUMNS : PRODUCT_SELECT_COLUMNS;
            let queryStr = `SELECT ${selectCols} FROM products WHERE 1=1`;
            let countStr = `SELECT COUNT(*) as total FROM products WHERE 1=1`;
            const queryParams: any[] = [];
            let paramIndex = 1;
            if (!includeHidden) {
                queryStr += ` AND is_active = true`;
                countStr += ` AND is_active = true`;
            }
            if (category && category !== 'all') {
                queryStr += ` AND category = $${paramIndex}`;
                countStr += ` AND category = $${paramIndex}`;
                queryParams.push(category);
                paramIndex++;
            }
            if (search) {
                const cacheKey = includeHidden ? 'all' : 'active';
                const nowMs = Date.now();
                if (!_serverCatalogCache[cacheKey] || nowMs - _serverCatalogCache[cacheKey]!.ts > 60_000) {
                    const allBaseSql = includeHidden
                        ? `SELECT ${selectCols} FROM products ORDER BY is_featured DESC, created_at DESC, id ASC`
                        : `SELECT ${selectCols} FROM products WHERE is_active = true ORDER BY is_featured DESC, created_at DESC, id ASC`;
                    const allRows = await sql.query(allBaseSql, []);
                    _serverCatalogCache[cacheKey] = {
                        ts: nowMs,
                        products: (allRows as any[]).map(mapRowToProduct),
                    };
                }
                const cachedProducts = _serverCatalogCache[cacheKey]!.products;
                const nlpRes = getJoeStoreSearchEngine(cachedProducts).search(search, {
                    categoryFilter: category || 'all',
                    adminMode: includeHidden,
                    disableIntentFilters: includeHidden,
                    topK: cachedProducts.length,
                });
                const total = nlpRes.total_hits;
                const products = nlpRes.results.slice(offset, offset + limit).map(h => h.item);
                return { products, total };
            }
            queryStr += ` ORDER BY is_featured DESC, created_at DESC, id ASC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
            const finalParams = [...queryParams, limit, offset];
            const [rows, countRows] = await Promise.all([
                sql.query(queryStr, finalParams),
                sql.query(countStr, queryParams)
            ]);
            const total = Number(countRows[0]?.total || 0);
            const products = (rows as any[]).map(mapRowToProduct);
            return { products, total };
        }
        catch (error) {
            console.error('❌ neonDb.getProducts error:', error);
            return { products: [], total: 0 };
        }
    },
    async getProductById(productId: string, includeHidden = false): Promise<Product | null> {
        const cleanId = String(productId || '').trim();
        if (!cleanId) return null;
        try {
            const queryStr = includeHidden
                ? `SELECT ${PRODUCT_SELECT_COLUMNS} FROM products WHERE id = $1 LIMIT 1`
                : `SELECT ${PRODUCT_SELECT_COLUMNS} FROM products WHERE id = $1 AND is_active = true LIMIT 1`;
            const rows = await sql.query(queryStr, [cleanId]);
            return rows[0] ? mapRowToProduct(rows[0]) : null;
        } catch (error) {
            console.error('❌ neonDb.getProductById error:', error);
            return null;
        }
    },
    /**
     * 2. Toggle Product Visibility (Show / Hide in catalog)
     */
    async toggleProductVisibility(productId: string, isActive: boolean): Promise<boolean> {
        try {
            await sql `
        UPDATE products
        SET is_active = ${isActive}, updated_at = NOW()
        WHERE id = ${productId};
      `;
            invalidateServerCatalogCache();
            return true;
        }
        catch (error) {
            console.error('❌ neonDb.toggleProductVisibility error:', error);
            return false;
        }
    },
    /**
     * 2b. Permanently Delete Product from Storefront & Catalog
     */
    async deleteProduct(productId: string, actor?: { id: string; name: string }): Promise<boolean> {
        try {
            const cleanId = String(productId || '').trim();
            if (!cleanId) return false;
            const before = await sql `SELECT id, name_ar, name_en, brand, category, price FROM products WHERE id = ${cleanId} LIMIT 1;`;
            await sql `DELETE FROM products WHERE id = ${cleanId};`;
            invalidateServerCatalogCache();
            try {
                await ensureScrapedCatalogSchema();
                await sql `
                  UPDATE scraped_products
                  SET
                    matched_product_id = CASE WHEN matched_product_id = ${cleanId} THEN NULL ELSE matched_product_id END,
                    approved_product_id = CASE WHEN approved_product_id = ${cleanId} THEN NULL ELSE approved_product_id END,
                    status = CASE
                      WHEN status IN ('approved', 'already_in_store') AND (approved_product_id = ${cleanId} OR matched_product_id = ${cleanId}) THEN 'pending'
                      ELSE status
                    END,
                    updated_at = NOW()
                  WHERE matched_product_id = ${cleanId} OR approved_product_id = ${cleanId};
                `;
            } catch {
                // Ignore if scraped_products table is absent in isolated unit-test environments
            }
            if (before.length > 0) {
                await logAudit({
                    actorId: actor?.id,
                    actorName: actor?.name,
                    action: 'PRODUCT_DELETED',
                    entity: 'product',
                    entityId: cleanId,
                    before: before[0]
                });
            }
            return true;
        }
        catch (error) {
            console.error('❌ neonDb.deleteProduct error:', error);
            return false;
        }
    },
    /**
     * 3. Update Product Stock and Price
     */
    async updateProduct(productId: string, updates: Partial<{
    price: number;
    old_price: number;
    stock_quantity: number;
    is_active: boolean;
    is_featured: boolean;
    product: Partial<Product>;
  }>, actor?: { id: string; name: string }): Promise<boolean> {
    try {
      const priceChanging = updates.price !== undefined || updates.product?.cost_price !== undefined;
      const before = priceChanging
        ? (await sql`SELECT price, cost_price FROM products WHERE id = ${productId};`)[0]
        : null;
      const setParts: string[] = ['updated_at = NOW()'];
      const params: any[] = [productId];
      let pIdx = 2;

      if (updates.price !== undefined) {
        setParts.push(`price = $${pIdx}`);
        params.push(Number(updates.price));
        pIdx++;
      }
      if (updates.old_price !== undefined) {
        setParts.push(`old_price = $${pIdx}`);
        params.push(Number(updates.old_price));
        pIdx++;
      }
      if (updates.stock_quantity !== undefined) {
        setParts.push(`stock_quantity = $${pIdx}`);
        params.push(Number(updates.stock_quantity));
        pIdx++;
      }
      if (updates.is_active !== undefined) {
        setParts.push(`is_active = $${pIdx}`);
        params.push(Boolean(updates.is_active));
        pIdx++;
      }
      if (updates.is_featured !== undefined) {
        setParts.push(`is_featured = $${pIdx}`);
        params.push(Boolean(updates.is_featured));
        pIdx++;
      }

      if (updates.product) {
        const product = updates.product;
        for (const key of ['name_ar', 'name_en', 'brand', 'category', 'cost_price'] as const) {
          if (product[key] !== undefined) {
            setParts.push(`${key} = $${pIdx++}`);
            params.push(product[key]);
          }
        }
        if (product.battery_health !== undefined) {
          setParts.push(`battery_health = $${pIdx++}`);
          params.push(product.battery_health != null && Number(product.battery_health) > 0 ? `${Math.round(Number(product.battery_health))}%` : null);
        }
        if (product.warranty_months !== undefined) {
          const wMonths = Math.max(0, Math.floor(Number(product.warranty_months) || 0));
          setParts.push(`warranty = $${pIdx++}`);
          params.push(wMonths > 0 ? `${wMonths} شهور` : null);
        }
        if (product.condition !== undefined) {
          setParts.push(`is_preowned = $${pIdx++}`);
          params.push(product.condition === 'mint' || product.condition === 'used_good');
        }
        if (Array.isArray(product.available_colors)) {
          setParts.push(`colors = $${pIdx++}::jsonb`);
          params.push(JSON.stringify(product.available_colors));
        }
        if (product.images) {
          const sanitizedImages = (Array.isArray(product.images) ? product.images : [])
            .filter((url: any) => typeof url === 'string' && url.trim())
            .map((url: string) => {
              let u = url.trim().replace(/\/+$/, '');
              if (!/^(https?:|data:|blob:)/i.test(u) && !u.startsWith('/')) {
                u = '/' + u;
              }
              return u;
            });
          setParts.push(`images = $${pIdx++}::jsonb`);
          params.push(JSON.stringify(sanitizedImages));
        }
        const details = Object.fromEntries(Object.entries(product).filter(([key]) =>
          !['id', 'price', 'stock', 'specs', 'images', 'recorded_images'].includes(key)));
        const existingSpecs = product.specs === undefined ? "COALESCE(specs, '{}'::jsonb)"
          : "COALESCE((SELECT jsonb_object_agg(key,value) FROM jsonb_each(COALESCE(specs, '{}'::jsonb)) WHERE left(key,2) = '__'), '{}'::jsonb)";
        setParts.push(`specs = jsonb_set(${existingSpecs} || $${pIdx + 1}::jsonb,
          '{__product_data}',
          ((CASE WHEN jsonb_typeof(specs->'__product_data') = 'object'
            THEN specs->'__product_data' ELSE '{}'::jsonb END) - 'recorded_images' - 'images') || $${pIdx}::jsonb, true)`);
        params.push(JSON.stringify(details), JSON.stringify(product.specs || {}));
        pIdx += 2;
      }

      const q = `UPDATE products SET ${setParts.join(', ')} WHERE id = $1;`;
      await sql.query(q, params);
      invalidateServerCatalogCache();
      if (priceChanging && before) {
        await logAudit({
          actorId: actor?.id, actorName: actor?.name, action: 'PRODUCT_PRICE_CHANGED', entity: 'product', entityId: productId,
          before: { price: before.price, cost_price: before.cost_price },
          after: { price: updates.price ?? before.price, cost_price: updates.product?.cost_price ?? before.cost_price }
        });
      }
      return true;
    } catch (error) {
      console.error('❌ neonDb.updateProduct error:', error);
      return false;
    }
  },
    /**
     * 3b. Bulk Update Selected Products (Single-statement jsonb_to_recordset batch update)
     */
    async bulkUpdateProducts(
      productIds: string[],
      rawPatch: any,
      actor?: { id: string; name: string }
    ): Promise<{ success: boolean; updatedCount: number; error?: string }> {
      const ids = Array.from(
        new Set((Array.isArray(productIds) ? productIds : []).map(id => String(id || '').trim()).filter(Boolean))
      ).slice(0, 2500);
      if (ids.length === 0) {
        return { success: false, updatedCount: 0, error: 'اختر منتجًا واحدًا على الأقل.' };
      }
      if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) {
        return { success: false, updatedCount: 0, error: 'بيانات التعديل الجماعي غير صالحة.' };
      }

      const field = String(rawPatch.field || '');
      const roundPrice = (v: number) => (Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0);

      // Validate patch parameters strictly on the server
      if (field === 'price') {
        const val = Number(rawPatch.value);
        if (!['set', 'percent', 'delta'].includes(rawPatch.mode) || !Number.isFinite(val)) {
          return { success: false, updatedCount: 0, error: 'بيانات تعديل السعر غير صالحة.' };
        }
        if (rawPatch.mode === 'set' && val < 0) return { success: false, updatedCount: 0, error: 'السعر لا يقل عن 0.' };
        if (rawPatch.mode === 'percent' && (val <= -100 || val > 1000)) {
          return { success: false, updatedCount: 0, error: 'النسبة المئوية غير صالحة.' };
        }
      } else if (field === 'warranty_months') {
        const m = Number(rawPatch.warranty_months);
        if (!Number.isFinite(m) || m < 0 || m > 120) {
          return { success: false, updatedCount: 0, error: 'فترة الضمان يجب أن تكون بين 0 و 120 شهرًا.' };
        }
      } else if (field === 'original_price') {
        if (rawPatch.mode !== 'clear' && (rawPatch.mode !== 'set' || !Number.isFinite(Number(rawPatch.value)) || Number(rawPatch.value) < 0)) {
          return { success: false, updatedCount: 0, error: 'قيمة السعر قبل الخصم غير صالحة.' };
        }
      } else if (field === 'stock') {
        const val = Number(rawPatch.value);
        if (!['set', 'delta'].includes(rawPatch.mode) || !Number.isFinite(val) || (rawPatch.mode === 'set' && val < 0)) {
          return { success: false, updatedCount: 0, error: 'بيانات تعديل المخزون غير صالحة.' };
        }
      } else if (field === 'category') {
        const cat = String(rawPatch.category || '').trim();
        if (!cat || cat.length > 50) return { success: false, updatedCount: 0, error: 'القسم غير صالح.' };
      } else if (field === 'brand') {
        if (String(rawPatch.brand ?? '').trim().length > 100) return { success: false, updatedCount: 0, error: 'اسم الماركة طويل جدًا.' };
      } else if (field === 'condition') {
        if (!['', 'brand_new', 'mint', 'used_good', 'unknown'].includes(String(rawPatch.condition ?? '').trim())) {
          return { success: false, updatedCount: 0, error: 'حالة الجهاز غير صالحة.' };
        }
      } else if (field === 'is_active' || field === 'is_featured') {
        if (typeof rawPatch[field] !== 'boolean') {
          return { success: false, updatedCount: 0, error: 'القيمة المنطقية غير صالحة.' };
        }
      } else {
        return { success: false, updatedCount: 0, error: 'خاصية التعديل الجماعي غير مدعومة.' };
      }

      try {
        const rows: any[] = await sql.query(
          `SELECT id, price, old_price, stock_quantity, is_active, is_featured, is_preowned, brand, category, warranty, specs
           FROM products WHERE id = ANY($1::text[]);`,
          [ids]
        );
        if (!Array.isArray(rows) || rows.length === 0) {
          return { success: false, updatedCount: 0, error: 'لم يتم العثور على المنتجات المحددة في قاعدة البيانات.' };
        }

        const updatesPayload = rows.map(row => {
          const specsObj = row.specs && typeof row.specs === 'object' && !Array.isArray(row.specs) ? { ...row.specs } : {};
          let details: Record<string, any> = {};
          try {
            const saved = specsObj.__product_data;
            details = typeof saved === 'string'
              ? JSON.parse(saved)
              : (saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {});
          } catch {
            details = {};
          }

          let price = Number(row.price || 0);
          let old_price = row.old_price != null && Number(row.old_price) > 0 ? Number(row.old_price) : null;
          let stock_quantity = Math.max(0, Number(row.stock_quantity ?? 0) || 0);
          let is_active = row.is_active !== false;
          let is_featured = Boolean(row.is_featured);
          let is_preowned = Boolean(row.is_preowned);
          let brand = String(row.brand ?? '');
          let category = String(row.category ?? 'accessories');
          let warranty = row.warranty ?? null;

          if (field === 'price') {
            const val = Number(rawPatch.value);
            price = rawPatch.mode === 'set'
              ? roundPrice(val)
              : rawPatch.mode === 'percent'
                ? roundPrice(price * (1 + val / 100))
                : roundPrice(price + val);
            if (old_price && old_price > price && price > 0) {
              details.discount_percentage = Math.round(((old_price - price) / old_price) * 100);
            } else {
              delete details.discount_percentage;
            }
          } else if (field === 'warranty_months') {
            const months = Math.max(0, Math.floor(Number(rawPatch.warranty_months)));
            warranty = months > 0 ? `${months} شهور` : null;
            details.warranty_months = months;
            if (months <= 0) {
              delete specsObj['الضمان'];
              delete specsObj['warranty'];
              if (details.quick_specs && typeof details.quick_specs === 'object') {
                const qCopy = { ...details.quick_specs };
                delete qCopy['الضمان'];
                delete qCopy['warranty'];
                details.quick_specs = qCopy;
              }
            } else {
              if ('الضمان' in specsObj) specsObj['الضمان'] = `${months} شهور`;
              if ('warranty' in specsObj) specsObj['warranty'] = `${months} months`;
              if (details.quick_specs && typeof details.quick_specs === 'object') {
                const qCopy = { ...details.quick_specs };
                if ('الضمان' in qCopy) qCopy['الضمان'] = `${months} شهور`;
                if ('warranty' in qCopy) qCopy['warranty'] = `${months} months`;
                details.quick_specs = qCopy;
              }
            }
          } else if (field === 'original_price') {
            if (rawPatch.mode === 'clear' || !rawPatch.value || Number(rawPatch.value) <= 0) {
              old_price = null;
              delete details.original_price;
              delete details.discount_percentage;
            } else {
              old_price = roundPrice(Number(rawPatch.value));
              details.original_price = old_price;
              if (old_price > price && price > 0) {
                details.discount_percentage = Math.round(((old_price - price) / old_price) * 100);
              } else {
                delete details.discount_percentage;
              }
            }
          } else if (field === 'stock') {
            const val = Math.trunc(Number(rawPatch.value));
            stock_quantity = rawPatch.mode === 'set' ? Math.max(0, val) : Math.max(0, stock_quantity + val);
            details.recorded_stock = stock_quantity;
          } else if (field === 'category') {
            category = String(rawPatch.category).trim();
            details.category = category;
          } else if (field === 'brand') {
            brand = String(rawPatch.brand ?? '').trim();
            details.brand = brand;
          } else if (field === 'condition') {
            const cond = String(rawPatch.condition ?? '').trim();
            details.condition = cond;
            is_preowned = cond === 'mint' || cond === 'used_good';
          } else if (field === 'is_active') {
            is_active = Boolean(rawPatch.is_active);
            details.is_active = is_active;
          } else if (field === 'is_featured') {
            is_featured = Boolean(rawPatch.is_featured);
            details.is_featured = is_featured;
            details.is_best_seller = is_featured;
          }

          delete details.recorded_images;
          delete details.images;
          specsObj.__product_data = details;

          return {
            id: row.id,
            price,
            old_price,
            stock_quantity,
            is_active,
            is_featured,
            is_preowned,
            brand,
            category,
            warranty,
            specs: specsObj
          };
        });

        const chunkSize = 200;
        let updatedCount = 0;
        for (let i = 0; i < updatesPayload.length; i += chunkSize) {
          const chunk = updatesPayload.slice(i, i + chunkSize);
          await sql.query(
            `UPDATE products AS p
             SET
               price = r.price,
               old_price = r.old_price,
               stock_quantity = r.stock_quantity,
               is_active = r.is_active,
               is_featured = r.is_featured,
               is_preowned = r.is_preowned,
               brand = r.brand,
               category = r.category,
               warranty = r.warranty,
               specs = r.specs,
               updated_at = NOW()
             FROM jsonb_to_recordset($1::jsonb) AS r(
               id VARCHAR(100),
               price NUMERIC(12,2),
               old_price NUMERIC(12,2),
               stock_quantity INT,
               is_active BOOLEAN,
               is_featured BOOLEAN,
               is_preowned BOOLEAN,
               brand VARCHAR(100),
               category VARCHAR(50),
               warranty VARCHAR(100),
               specs JSONB
             )
             WHERE p.id = r.id;`,
            [JSON.stringify(chunk)]
          );
          updatedCount += chunk.length;
        }

        await logAudit({
          actorId: actor?.id,
          actorName: actor?.name,
          action: 'PRODUCTS_BULK_UPDATED',
          entity: 'product',
          entityId: ids.slice(0, 5).join(','),
          after: { count: updatedCount, patch: rawPatch }
        });

        invalidateServerCatalogCache();
        return { success: true, updatedCount };
      } catch (error) {
        console.error('❌ neonDb.bulkUpdateProducts error:', error);
        return { success: false, updatedCount: 0, error: 'حدث خطأ أثناء تنفيذ التعديل الجماعي في قاعدة البيانات.' };
      }
    },
    /**
     * 4. Bulk Insert Products from Excel (Single batch upsert per 100-item chunk; eliminates N+1 roundtrips)
     */
    async bulkInsertProducts(products: Product[]): Promise<{
        inserted: number;
        errors: number;
    }> {
        let inserted = 0;
        let errors = 0;
        const chunkSize = 100;
        for (let i = 0; i < products.length; i += chunkSize) {
            const chunk = products.slice(i, i + chunkSize);
            const payload = chunk.map(p => {
                const isPre = p.condition === 'mint' || p.condition === 'used_good';
                return {
                    id: p.id,
                    name_ar: p.name_ar,
                    name_en: p.name_en || p.name_ar,
                    category: p.category,
                    brand: p.brand || '',
                    price: Number(p.price || 0),
                    old_price: p.original_price || null,
                    cost_price: p.cost_price ?? 0,
                    stock_quantity: p.stock ?? 0,
                    is_active: p.is_active !== false,
                    is_featured: Boolean(p.is_featured),
                    is_preowned: isPre,
                    battery_health: p.battery_health ? `${p.battery_health}%` : null,
                    warranty: p.warranty_months > 0 ? `${p.warranty_months} شهور` : null,
                    colors: p.available_colors || [],
                    storage_options: p.available_storages || [],
                    images: p.images || [],
                    specs: { ...p.specs, __product_data: { ...p, cost_price: undefined, specs: undefined, images: undefined, recorded_images: undefined } }
                };
            });
            try {
                await sql.query(
                    `INSERT INTO products (
                      id, name_ar, name_en, category, brand, price, old_price, cost_price,
                      stock_quantity, is_active, is_featured, is_preowned, battery_health,
                      warranty, colors, storage_options, images, specs
                    )
                    SELECT
                      r.id, r.name_ar, r.name_en, r.category, r.brand, r.price, r.old_price, r.cost_price,
                      r.stock_quantity, r.is_active, r.is_featured, r.is_preowned, r.battery_health,
                      r.warranty, r.colors, r.storage_options, r.images, r.specs
                    FROM jsonb_to_recordset($1::jsonb) AS r(
                      id VARCHAR(100), name_ar VARCHAR(255), name_en VARCHAR(255), category VARCHAR(50), brand VARCHAR(100),
                      price NUMERIC(12,2), old_price NUMERIC(12,2), cost_price NUMERIC(12,2),
                      stock_quantity INT, is_active BOOLEAN, is_featured BOOLEAN, is_preowned BOOLEAN,
                      battery_health VARCHAR(50), warranty VARCHAR(100),
                      colors JSONB, storage_options JSONB, images JSONB, specs JSONB
                    )
                    ON CONFLICT (id) DO UPDATE SET
                      name_ar = EXCLUDED.name_ar,
                      name_en = EXCLUDED.name_en,
                      category = EXCLUDED.category,
                      brand = EXCLUDED.brand,
                      price = EXCLUDED.price,
                      old_price = EXCLUDED.old_price,
                      stock_quantity = EXCLUDED.stock_quantity,
                      is_active = EXCLUDED.is_active,
                      is_featured = EXCLUDED.is_featured,
                      is_preowned = EXCLUDED.is_preowned,
                      battery_health = EXCLUDED.battery_health,
                      warranty = EXCLUDED.warranty,
                      colors = EXCLUDED.colors,
                      storage_options = EXCLUDED.storage_options,
                      images = EXCLUDED.images,
                      specs = EXCLUDED.specs,
                      updated_at = NOW();`,
                    [JSON.stringify(payload)]
                );
                inserted += chunk.length;
            }
            catch (err) {
                console.error('❌ Chunk insertion error:', err);
                errors += chunk.length;
            }
        }
        if (inserted > 0) invalidateServerCatalogCache();
        return { inserted, errors };
    },
    /**
     * 5. Record Customer Activity (Behavioral Signals for Personalization Engine)
     */
    async trackActivity(activity: {
        sessionId: string;
        customerId?: string;
        actionType: 'search' | 'view_product' | 'view_category' | 'add_to_cart' | 'visit' | 'wishlist';
        targetId?: string;
        metadata?: Record<string, any>;
    }): Promise<void> {
        try {
            await ensureUserCrmColumns().catch(() => {});
            const meta = activity.metadata && typeof activity.metadata === 'object' ? activity.metadata : {};
            const sessionId = String(activity.sessionId || '').trim();
            const sessionMeta: Record<string, any> = {};
            for (const key of [
                'ip_address', 'geo_country', 'geo_region', 'geo_city',
                'screen_size', 'viewport', 'browser_lang', 'timezone',
                'cookie_consent', 'app_language', 'governorate', 'city'
            ]) {
                if (meta[key] !== undefined && meta[key] !== null && meta[key] !== '') {
                    sessionMeta[key] = String(meta[key]).slice(0, 200);
                }
            }
            if (sessionId) {
                await sql`
                  INSERT INTO visitor_sessions (
                    session_id, customer_id, source_channel, source_label, referrer,
                    landing_path, last_path, utm_source, utm_medium, utm_campaign,
                    utm_content, utm_term, click_id, device_type, user_agent, metadata,
                    first_seen_at, last_seen_at, visit_count
                  )
                  VALUES (
                    ${sessionId},
                    ${activity.customerId || null},
                    ${meta.source_channel || null},
                    ${meta.source_label || null},
                    ${meta.referrer || null},
                    ${meta.landing_path || meta.path || null},
                    ${meta.path || meta.landing_path || null},
                    ${meta.utm_source || null},
                    ${meta.utm_medium || null},
                    ${meta.utm_campaign || null},
                    ${meta.utm_content || null},
                    ${meta.utm_term || null},
                    ${meta.click_id || null},
                    ${meta.device_type || null},
                    ${meta.user_agent || meta.server_user_agent || null},
                    ${JSON.stringify(sessionMeta)}::jsonb,
                    NOW(), NOW(), 1
                  )
                  ON CONFLICT (session_id) DO UPDATE SET
                    customer_id = COALESCE(EXCLUDED.customer_id, visitor_sessions.customer_id),
                    source_channel = COALESCE(visitor_sessions.source_channel, EXCLUDED.source_channel),
                    source_label = COALESCE(visitor_sessions.source_label, EXCLUDED.source_label),
                    referrer = COALESCE(visitor_sessions.referrer, EXCLUDED.referrer),
                    landing_path = COALESCE(visitor_sessions.landing_path, EXCLUDED.landing_path),
                    last_path = COALESCE(EXCLUDED.last_path, visitor_sessions.last_path),
                    utm_source = COALESCE(visitor_sessions.utm_source, EXCLUDED.utm_source),
                    utm_medium = COALESCE(visitor_sessions.utm_medium, EXCLUDED.utm_medium),
                    utm_campaign = COALESCE(visitor_sessions.utm_campaign, EXCLUDED.utm_campaign),
                    utm_content = COALESCE(visitor_sessions.utm_content, EXCLUDED.utm_content),
                    utm_term = COALESCE(visitor_sessions.utm_term, EXCLUDED.utm_term),
                    click_id = COALESCE(visitor_sessions.click_id, EXCLUDED.click_id),
                    device_type = COALESCE(EXCLUDED.device_type, visitor_sessions.device_type),
                    user_agent = COALESCE(EXCLUDED.user_agent, visitor_sessions.user_agent),
                    metadata = COALESCE(visitor_sessions.metadata, '{}'::jsonb) || EXCLUDED.metadata,
                    last_seen_at = NOW(),
                    visit_count = visitor_sessions.visit_count + CASE WHEN ${activity.actionType} = 'visit' THEN 1 ELSE 0 END;
                `.catch(() => {});
            }
            if (activity.customerId) {
                await sql`UPDATE users SET last_seen_at = NOW() WHERE id = ${activity.customerId}`.catch(() => {});
            }
            if (activity.actionType !== 'visit') {
                await sql`
                  INSERT INTO customer_activity (session_id, customer_id, action_type, target_id, metadata)
                  VALUES (
                    ${sessionId},
                    ${activity.customerId || null},
                    ${activity.actionType},
                    ${activity.targetId || null},
                    ${JSON.stringify(meta)}::jsonb
                  );
                `;
            }
        }
        catch (error) {
            console.warn('⚠️ Could not log customer activity:', error);
        }
    },
    /**
     * 6. Sync Active Cart & Detect Abandoned Carts in Real-Time
     */
    async syncActiveCart(cart: {
        sessionId: string;
        customerId?: string;
        customerName?: string;
        customerPhone?: string;
        customerEmail?: string;
        items: any[];
        subtotal: number;
        attribution?: Record<string, any>;
    }): Promise<void> {
        try {
            await ensureUserCrmColumns().catch(() => {});
            const attr = cart.attribution && typeof cart.attribution === 'object' ? cart.attribution : {};
            const cleanName = cart.customerName?.trim() || null;
            const cleanPhone = cart.customerPhone?.trim() || null;
            const cleanEmail = cart.customerEmail?.trim().toLowerCase() || null;
            const sessionMeta: Record<string, any> = {};
            for (const key of ['ip_address', 'geo_country', 'geo_region', 'geo_city', 'governorate', 'city']) {
                if (attr[key] !== undefined && attr[key] !== null && attr[key] !== '') {
                    sessionMeta[key] = String(attr[key]).slice(0, 200);
                }
            }
            if (cart.sessionId && (cleanName || cleanPhone || cleanEmail || cart.customerId || attr.source_channel || attr.landing_path)) {
                await sql`
                  INSERT INTO visitor_sessions (
                    session_id, customer_id, customer_name, customer_phone, customer_email,
                    source_channel, source_label, referrer, landing_path, last_path,
                    utm_source, utm_medium, utm_campaign, utm_content, utm_term, click_id, device_type, user_agent, metadata,
                    first_seen_at, last_seen_at, visit_count
                  )
                  VALUES (
                    ${cart.sessionId}, ${cart.customerId || null}, ${cleanName}, ${cleanPhone}, ${cleanEmail},
                    ${attr.source_channel || null}, ${attr.source_label || null}, ${attr.referrer || null},
                    ${attr.landing_path || null}, ${attr.last_path || attr.landing_path || null},
                    ${attr.utm_source || null}, ${attr.utm_medium || null}, ${attr.utm_campaign || null},
                    ${attr.utm_content || null}, ${attr.utm_term || null}, ${attr.click_id || null},
                    ${attr.device_type || null}, ${attr.server_user_agent || null}, ${JSON.stringify(sessionMeta)}::jsonb,
                    NOW(), NOW(), 1
                  )
                  ON CONFLICT (session_id) DO UPDATE SET
                    customer_id = COALESCE(EXCLUDED.customer_id, visitor_sessions.customer_id),
                    customer_name = COALESCE(EXCLUDED.customer_name, visitor_sessions.customer_name),
                    customer_phone = COALESCE(EXCLUDED.customer_phone, visitor_sessions.customer_phone),
                    customer_email = COALESCE(EXCLUDED.customer_email, visitor_sessions.customer_email),
                    source_channel = COALESCE(visitor_sessions.source_channel, EXCLUDED.source_channel),
                    source_label = COALESCE(visitor_sessions.source_label, EXCLUDED.source_label),
                    referrer = COALESCE(visitor_sessions.referrer, EXCLUDED.referrer),
                    landing_path = COALESCE(visitor_sessions.landing_path, EXCLUDED.landing_path),
                    last_path = COALESCE(EXCLUDED.last_path, visitor_sessions.last_path),
                    utm_source = COALESCE(visitor_sessions.utm_source, EXCLUDED.utm_source),
                    utm_medium = COALESCE(visitor_sessions.utm_medium, EXCLUDED.utm_medium),
                    utm_campaign = COALESCE(visitor_sessions.utm_campaign, EXCLUDED.utm_campaign),
                    utm_content = COALESCE(visitor_sessions.utm_content, EXCLUDED.utm_content),
                    utm_term = COALESCE(visitor_sessions.utm_term, EXCLUDED.utm_term),
                    click_id = COALESCE(visitor_sessions.click_id, EXCLUDED.click_id),
                    device_type = COALESCE(EXCLUDED.device_type, visitor_sessions.device_type),
                    user_agent = COALESCE(visitor_sessions.user_agent, EXCLUDED.user_agent),
                    metadata = COALESCE(visitor_sessions.metadata, '{}'::jsonb) || EXCLUDED.metadata,
                    last_seen_at = NOW();
                `.catch(() => {});
            }
            if (!cart.items || cart.items.length === 0) {
                await sql`DELETE FROM active_carts WHERE session_id = ${cart.sessionId};`;
                return;
            }
            await sql`
        INSERT INTO active_carts (
          session_id, customer_name, customer_phone, items, subtotal, is_abandoned, last_updated_at,
          source_channel, source_label, referrer, landing_path, utm_source, utm_medium, utm_campaign, utm_content, utm_term, click_id, device_type
        )
        VALUES (
          ${cart.sessionId},
          ${cleanName},
          ${cleanPhone},
          ${JSON.stringify(cart.items)}::jsonb,
          ${cart.subtotal},
          false,
          NOW(),
          ${attr.source_channel || null}, ${attr.source_label || null}, ${attr.referrer || null},
          ${attr.landing_path || null}, ${attr.utm_source || null}, ${attr.utm_medium || null},
          ${attr.utm_campaign || null}, ${attr.utm_content || null}, ${attr.utm_term || null},
          ${attr.click_id || null}, ${attr.device_type || null}
        )
        ON CONFLICT (session_id) DO UPDATE SET
          customer_name = COALESCE(EXCLUDED.customer_name, active_carts.customer_name),
          customer_phone = COALESCE(EXCLUDED.customer_phone, active_carts.customer_phone),
          items = EXCLUDED.items,
          subtotal = EXCLUDED.subtotal,
          is_abandoned = false,
          last_updated_at = NOW(),
          source_channel = COALESCE(active_carts.source_channel, EXCLUDED.source_channel),
          source_label = COALESCE(active_carts.source_label, EXCLUDED.source_label),
          referrer = COALESCE(active_carts.referrer, EXCLUDED.referrer),
          landing_path = COALESCE(active_carts.landing_path, EXCLUDED.landing_path),
          utm_source = COALESCE(active_carts.utm_source, EXCLUDED.utm_source),
          utm_medium = COALESCE(active_carts.utm_medium, EXCLUDED.utm_medium),
          utm_campaign = COALESCE(active_carts.utm_campaign, EXCLUDED.utm_campaign),
          utm_content = COALESCE(active_carts.utm_content, EXCLUDED.utm_content),
          utm_term = COALESCE(active_carts.utm_term, EXCLUDED.utm_term),
          click_id = COALESCE(active_carts.click_id, EXCLUDED.click_id),
          device_type = COALESCE(EXCLUDED.device_type, active_carts.device_type);
      `;
        }
        catch (error) {
            console.warn('⚠️ Could not sync active cart:', error);
        }
    },
    /**
     * 7. Get Active and Abandoned Carts for Admin CRM
     */
    async getActiveCarts(): Promise<ActiveCartRecord[]> {
        try {
            await sql `
        UPDATE active_carts
        SET is_abandoned = true
        WHERE last_updated_at < NOW() - INTERVAL '15 minutes' AND is_abandoned = false;
      `;
            const rows = await sql `
        SELECT * FROM active_carts
        ORDER BY last_updated_at DESC
        LIMIT 50;
      `;
            return rows as ActiveCartRecord[];
        }
        catch (error) {
            console.error('❌ neonDb.getActiveCarts error:', error);
            return [];
        }
    },
    /**
     * 10. Get orders for Admin (supports server-side pagination + filtered search across 15,000+ orders)
     */
    async getOrders(): Promise<Order[]> {
        try {
            await ensurePrintQueueColumns().catch(() => {});
            const rows = await sql.query(`SELECT ${ORDER_SELECT_COLUMNS} FROM orders ORDER BY created_at DESC LIMIT 200;`);
            return (rows as any[]).map(mapRowToOrder);
        }
        catch (error) {
            console.error('❌ neonDb.getOrders error:', error);
            return [];
        }
    },
    async getOrdersPaginated(params?: {
        page?: number;
        limit?: number;
        status?: string;
        search?: string;
    }): Promise<{ orders: Order[]; total: number; page: number; limit: number; pages: number }> {
        const limit = Math.max(10, Math.min(100, Number(params?.limit) || 50));
        const page = Math.max(1, Number(params?.page) || 1);
        const offset = (page - 1) * limit;
        const status = params?.status && params.status !== 'all' ? String(params.status).trim() : '';
        const search = String(params?.search || '').trim();
        try {
            await ensurePrintQueueColumns().catch(() => {});
            const whereParts: string[] = ['1=1'];
            const queryParams: any[] = [];
            let idx = 1;
            if (status) {
                whereParts.push(`status = $${idx}`);
                queryParams.push(status);
                idx++;
            }
            if (search) {
                whereParts.push(`(order_number ILIKE $${idx} OR customer_name ILIKE $${idx} OR customer_phone ILIKE $${idx} OR customer_email ILIKE $${idx})`);
                queryParams.push(`%${search}%`);
                idx++;
            }
            const whereClause = whereParts.join(' AND ');
            const listSql = `SELECT ${ORDER_SELECT_COLUMNS} FROM orders WHERE ${whereClause} ORDER BY created_at DESC LIMIT $${idx} OFFSET $${idx + 1}`;
            const countSql = `SELECT COUNT(*)::int AS total FROM orders WHERE ${whereClause}`;
            const [rows, countRows] = await Promise.all([
                sql.query(listSql, [...queryParams, limit, offset]),
                sql.query(countSql, queryParams)
            ]);
            const total = Number(countRows?.[0]?.total || 0);
            return {
                orders: (rows as any[]).map(mapRowToOrder),
                total,
                page,
                limit,
                pages: Math.max(1, Math.ceil(total / limit))
            };
        } catch (error) {
            console.error('❌ neonDb.getOrdersPaginated error:', error);
            return { orders: [], total: 0, page: 1, limit, pages: 1 };
        }
    },
    async getPendingPrintOrders(limit = 20): Promise<Order[]> {
        const safeLimit = Math.max(1, Math.min(50, Number(limit) || 20));
        try {
            await ensurePrintQueueColumns().catch(() => {});
            const rows = await sql.query(
                `SELECT ${ORDER_SELECT_COLUMNS}
                 FROM orders
                 WHERE COALESCE(print_status, 'pending') = 'pending'
                   AND status <> 'cancelled'
                   AND (
                     payment_method IN ('cod', 'instapay', 'vodafone_cash')
                     OR payment_status IN ('paid', 'verified', 'deposit_paid')
                     OR status IN ('confirmed', 'processing', 'shipped')
                   )
                   AND created_at >= NOW() - INTERVAL '30 days'
                 ORDER BY created_at ASC
                 LIMIT $1;`,
                [safeLimit]
            );
            return (rows as any[]).map(mapRowToOrder);
        } catch (error) {
            console.error('❌ neonDb.getPendingPrintOrders error:', error);
            return [];
        }
    },
    async markOrderPrinted(orderId: string, status: 'printed' | 'skipped' = 'printed'): Promise<{ success: boolean }> {
        const cleanId = String(orderId || '').trim();
        if (!cleanId) return { success: false };
        const cleanStatus = status === 'skipped' ? 'skipped' : 'printed';
        try {
            await ensurePrintQueueColumns().catch(() => {});
            await sql`
              UPDATE orders
              SET print_status = ${cleanStatus},
                  printed_at = CASE WHEN ${cleanStatus} = 'printed' THEN NOW() ELSE printed_at END,
                  updated_at = NOW()
              WHERE id = ${cleanId} OR order_number = ${cleanId};
            `;
            return { success: true };
        } catch (error) {
            console.error('❌ neonDb.markOrderPrinted error:', error);
            return { success: false };
        }
    },
    async requeueOrderPrint(orderId: string): Promise<{ success: boolean }> {
        const cleanId = String(orderId || '').trim();
        if (!cleanId) return { success: false };
        try {
            await ensurePrintQueueColumns().catch(() => {});
            await sql`
              UPDATE orders
              SET print_status = 'pending',
                  updated_at = NOW()
              WHERE id = ${cleanId} OR order_number = ${cleanId};
            `;
            return { success: true };
        } catch (error) {
            console.error('❌ neonDb.requeueOrderPrint error:', error);
            return { success: false };
        }
    },
    /**
     * 11. Intelligent Personalization Engine: Get tailored recommendations based on visitor signals
     */
    async getPersonalizedRecommendations(sessionId: string): Promise<{
        hasHistory: boolean;
        recommendedProducts: Product[];
        searchTags: string[];
        topCategory?: string;
    }> {
        try {
            const activities = await sql `
        SELECT action_type, target_id, metadata, created_at 
        FROM customer_activity 
        WHERE session_id = ${sessionId} 
        ORDER BY created_at DESC 
        LIMIT 25;
      `;
            if (!activities || activities.length === 0) {
                const trending = await sql.query(
                    `SELECT ${PRODUCT_SUMMARY_SELECT_COLUMNS} FROM products WHERE is_active = true ORDER BY is_featured DESC, price DESC LIMIT 4;`
                );
                return {
                    hasHistory: false,
                    recommendedProducts: (trending as any[]).map(mapRowToProduct),
                    searchTags: []
                };
            }
            const searchTags: string[] = [];
            const categoryCounts: Record<string, number> = {};
            for (const act of (activities as any[])) {
                if (act.action_type === 'search' && act.metadata?.query) {
                    const q = String(act.metadata.query).trim();
                    if (q.length > 2 && !searchTags.includes(q)) {
                        searchTags.push(q);
                    }
                }
                if (act.action_type === 'view_category' && act.target_id) {
                    categoryCounts[act.target_id] = (categoryCounts[act.target_id] || 0) + 1;
                }
                if (act.metadata?.category) {
                    categoryCounts[act.metadata.category] = (categoryCounts[act.metadata.category] || 0) + 1;
                }
            }
            let topCategory: string | undefined;
            let maxCount = 0;
            for (const [cat, cnt] of Object.entries(categoryCounts)) {
                if (cnt > maxCount) {
                    maxCount = cnt;
                    topCategory = cat;
                }
            }
            let recQuery = `SELECT ${PRODUCT_SUMMARY_SELECT_COLUMNS} FROM products WHERE is_active = true`;
            const clauses: string[] = [];
            const params: any[] = [];
            let pIdx = 1;
            if (searchTags.length > 0) {
                const tagConditions: string[] = [];
                for (const tag of searchTags.slice(0, 3)) {
                    tagConditions.push(`(name_ar ILIKE $${pIdx} OR name_en ILIKE $${pIdx} OR brand ILIKE $${pIdx})`);
                    params.push(`%${tag}%`);
                    pIdx++;
                }
                clauses.push(`(${tagConditions.join(' OR ')})`);
            }
            if (topCategory) {
                clauses.push(`category = $${pIdx}`);
                params.push(topCategory);
                pIdx++;
            }
            if (clauses.length > 0) {
                recQuery += ` AND (${clauses.join(' OR ')})`;
            }
            recQuery += ` ORDER BY (CASE WHEN COALESCE(stock_quantity, 0) > 0 THEN 1 ELSE 0 END) DESC, is_featured DESC, created_at DESC LIMIT 6;`;
            let recommendedRows = await sql.query(recQuery, params);
            if (!recommendedRows || recommendedRows.length < 4) {
                const fillRows = await sql.query(
                    `SELECT ${PRODUCT_SUMMARY_SELECT_COLUMNS} FROM products WHERE is_active = true ORDER BY (CASE WHEN COALESCE(stock_quantity, 0) > 0 THEN 1 ELSE 0 END) DESC, is_featured DESC, created_at DESC LIMIT 6;`
                );
                recommendedRows = fillRows;
            }
            return {
                hasHistory: searchTags.length > 0 || Boolean(topCategory),
                recommendedProducts: (recommendedRows as any[]).map(mapRowToProduct),
                searchTags,
                topCategory
            };
        }
        catch (error) {
            console.error('❌ neonDb.getPersonalizedRecommendations error:', error);
            return {
                hasHistory: false,
                recommendedProducts: [],
                searchTags: []
            };
        }
    },
    async getAllUsers(): Promise<any[]> {
        try {
            await ensureUserCrmColumns().catch(() => {});
            const rows = await sql`
        SELECT
          u.id, u.name, u.email, u.phone, u.avatar, u.role, u.provider,
          u.email_verified, u.addresses, u.created_at, u.last_seen_at, u.admin_permissions,
          COALESCE(ord.orders_count, 0)::int AS orders_count,
          COALESCE(ord.completed_orders_count, 0)::int AS completed_orders_count,
          COALESCE(ord.total_spent, 0)::numeric AS total_spent,
          COALESCE(act.views_count, 0)::int AS views_count,
          COALESCE(act.searches_count, 0)::int AS searches_count,
          GREATEST(u.last_seen_at, vs.last_seen_at, act.last_activity_at, ord.last_order_at) AS last_activity_at,
          vs.source_channel, vs.source_label, vs.utm_source, vs.utm_medium, vs.utm_campaign,
          vs.landing_path, vs.last_path, vs.device_type,
          COALESCE(cart.cart_items_count, 0)::int AS cart_items_count,
          COALESCE(cart.cart_subtotal, 0)::numeric AS cart_subtotal
        FROM users u
        LEFT JOIN LATERAL (
          SELECT
            COUNT(*)::int AS orders_count,
            COUNT(*) FILTER (WHERE o.status != 'cancelled')::int AS completed_orders_count,
            COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total ELSE 0 END), 0) AS total_spent,
            MAX(o.created_at) AS last_order_at
          FROM orders o
          WHERE (u.email IS NOT NULL AND LOWER(COALESCE(o.customer_email, '')) = LOWER(u.email))
             OR (NULLIF(REGEXP_REPLACE(COALESCE(u.phone, ''), '\\D', '', 'g'), '') IS NOT NULL
                 AND REGEXP_REPLACE(COALESCE(o.customer_phone, ''), '\\D', '', 'g') = REGEXP_REPLACE(COALESCE(u.phone, ''), '\\D', '', 'g'))
        ) ord ON true
        LEFT JOIN LATERAL (
          SELECT source_channel, source_label, utm_source, utm_medium, utm_campaign, landing_path, last_path, device_type, last_seen_at, session_id
          FROM visitor_sessions vs0
          WHERE vs0.customer_id = u.id
             OR (NULLIF(REGEXP_REPLACE(COALESCE(u.phone, ''), '\\D', '', 'g'), '') IS NOT NULL
                 AND REGEXP_REPLACE(COALESCE(vs0.customer_phone, ''), '\\D', '', 'g') = REGEXP_REPLACE(COALESCE(u.phone, ''), '\\D', '', 'g'))
          ORDER BY vs0.last_seen_at DESC
          LIMIT 1
        ) vs ON true
        LEFT JOIN LATERAL (
          SELECT
            COUNT(*) FILTER (WHERE ca.action_type = 'view_product')::int AS views_count,
            COUNT(*) FILTER (WHERE ca.action_type = 'search')::int AS searches_count,
            MAX(ca.created_at) AS last_activity_at
          FROM customer_activity ca
          WHERE ca.customer_id = u.id OR (vs.session_id IS NOT NULL AND ca.session_id = vs.session_id)
        ) act ON true
        LEFT JOIN LATERAL (
          SELECT
            COALESCE(SUM(COALESCE((elem->>'quantity')::int, 1)), 0)::int AS cart_items_count,
            MAX(ac.subtotal) AS cart_subtotal
          FROM active_carts ac
          CROSS JOIN LATERAL jsonb_array_elements(COALESCE(ac.items, '[]'::jsonb)) elem
          WHERE (vs.session_id IS NOT NULL AND ac.session_id = vs.session_id)
             OR (NULLIF(REGEXP_REPLACE(COALESCE(u.phone, ''), '\\D', '', 'g'), '') IS NOT NULL
                 AND REGEXP_REPLACE(COALESCE(ac.customer_phone, ''), '\\D', '', 'g') = REGEXP_REPLACE(COALESCE(u.phone, ''), '\\D', '', 'g'))
        ) cart ON true
        ORDER BY u.created_at DESC
        LIMIT 500;
      `;
            return rows || [];
        }
        catch (err) {
            console.error('❌ neonDb.getAllUsers error:', err);
            try {
                const fallback = await sql`
                  SELECT id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, admin_permissions
                  FROM users ORDER BY created_at DESC;
                `;
                return fallback || [];
            } catch {
                return [];
            }
        }
    },
    async getUserInsights(userId: string): Promise<any> {
        try {
            await ensureUserCrmColumns().catch(() => {});
            const uRows = await sql`
              SELECT id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, last_seen_at
              FROM users WHERE id = ${userId} LIMIT 1;
            `;
            const userRow = uRows[0];
            if (!userRow) return null;

            const normPhone = String(userRow.phone || '').replace(/\D/g, '');
            const sessionRows = await sql`
              SELECT session_id, source_channel, source_label, referrer, landing_path, last_path,
                     utm_source, utm_medium, utm_campaign, device_type, first_seen_at, last_seen_at, visit_count
              FROM visitor_sessions
              WHERE customer_id = ${userId}
                 OR (${normPhone || null}::text IS NOT NULL AND REGEXP_REPLACE(COALESCE(customer_phone, ''), '\\D', '', 'g') = ${normPhone || null})
              ORDER BY last_seen_at DESC
              LIMIT 10;
            `;
            const sessionIds = sessionRows.map((s: any) => s.session_id).filter(Boolean);

            const viewedRows = await sql`
              SELECT DISTINCT ON (ca.target_id)
                ca.target_id AS product_id,
                ca.created_at AS viewed_at,
                p.name_ar, p.name_en, p.brand, p.category, p.price, p.images
              FROM customer_activity ca
              LEFT JOIN products p ON p.id = ca.target_id
              WHERE ca.action_type = 'view_product'
                AND ca.target_id IS NOT NULL
                AND (ca.customer_id = ${userId} OR ca.session_id = ANY(${sessionIds}::text[]))
              ORDER BY ca.target_id, ca.created_at DESC
              LIMIT 50;
            `.catch(() => []);
            const recentViews = [...viewedRows]
              .sort((a: any, b: any) => new Date(b.viewed_at).getTime() - new Date(a.viewed_at).getTime())
              .slice(0, 15);

            const cartRows = await sql`
              SELECT session_id, items, subtotal, is_abandoned, last_updated_at
              FROM active_carts
              WHERE session_id = ANY(${sessionIds}::text[])
                 OR (${normPhone || null}::text IS NOT NULL AND REGEXP_REPLACE(COALESCE(customer_phone, ''), '\\D', '', 'g') = ${normPhone || null})
              ORDER BY last_updated_at DESC
              LIMIT 1;
            `.catch(() => []);

            const orderRows = await sql`
              SELECT * FROM orders
              WHERE (LOWER(COALESCE(customer_email, '')) = LOWER(${userRow.email || ''}) AND ${userRow.email || null} IS NOT NULL)
                 OR (${normPhone || null}::text IS NOT NULL AND REGEXP_REPLACE(COALESCE(customer_phone, ''), '\\D', '', 'g') = ${normPhone || null})
              ORDER BY created_at DESC
              LIMIT 100;
            `.catch(() => []);
            const orders = (orderRows || []).map(mapRowToOrder);
            const activeOrders = orders.filter((o: any) => o.order_status !== 'cancelled');
            const totalSpent = activeOrders.reduce((s: number, o: any) => s + Number(o.total || 0), 0);

            const searches = await sql`
              SELECT COALESCE(NULLIF(target_id, ''), metadata->>'query') AS query,
                     metadata->>'category' AS category,
                     created_at
              FROM customer_activity
              WHERE action_type = 'search'
                AND COALESCE(NULLIF(target_id, ''), metadata->>'query') IS NOT NULL
                AND (customer_id = ${userId} OR session_id = ANY(${sessionIds}::text[]))
              ORDER BY created_at DESC
              LIMIT 20;
            `.catch(() => []);

            return {
                user: userRow,
                sessions: sessionRows || [],
                recent_views: recentViews,
                searches: searches || [],
                active_cart: cartRows[0] || null,
                orders,
                stats: {
                    total_orders: orders.length,
                    completed_orders: activeOrders.length,
                    cancelled_orders: orders.length - activeOrders.length,
                    total_spent: totalSpent,
                    distinct_products_viewed: recentViews.length,
                    searches_count: (searches || []).length
                }
            };
        } catch (err) {
            console.error('❌ neonDb.getUserInsights error:', err);
            return null;
        }
    },
    async getGuestVisitors(limit = 300): Promise<any[]> {
        try {
            await ensureUserCrmColumns().catch(() => {});
            const rows = await sql`
              SELECT
                vs.session_id,
                vs.customer_id,
                COALESCE(vs.customer_name, ac.customer_name) AS customer_name,
                COALESCE(vs.customer_phone, ac.customer_phone) AS customer_phone,
                vs.customer_email,
                vs.source_channel, vs.source_label, vs.referrer, vs.landing_path, vs.last_path,
                vs.utm_source, vs.utm_medium, vs.utm_campaign, vs.utm_content, vs.utm_term, vs.click_id,
                vs.device_type, vs.user_agent, vs.metadata,
                vs.first_seen_at, vs.last_seen_at, COALESCE(vs.visit_count, 1)::int AS visit_count,
                ac.items AS cart_items,
                COALESCE(
                  (SELECT SUM(COALESCE((elem->>'quantity')::int, 1))
                   FROM jsonb_array_elements(COALESCE(ac.items, '[]'::jsonb)) elem),
                  0
                )::int AS cart_items_count,
                COALESCE(ac.subtotal, 0)::numeric AS cart_subtotal,
                COALESCE(ac.is_abandoned, false) AS cart_abandoned,
                ac.last_updated_at AS cart_updated_at,
                COALESCE(act.views_count, 0)::int AS views_count,
                COALESCE(act.searches_count, 0)::int AS searches_count,
                COALESCE(act.add_to_cart_count, 0)::int AS add_to_cart_count,
                COALESCE(act.category_views_count, 0)::int AS category_views_count,
                COALESCE(act.wishlist_count, 0)::int AS wishlist_count,
                COALESCE(act.total_events_count, 0)::int AS total_events_count,
                act.last_search_query,
                act.last_viewed_product_name,
                COALESCE(ord.orders_count, 0)::int AS orders_count,
                COALESCE(ord.completed_orders_count, 0)::int AS completed_orders_count,
                COALESCE(ord.total_spent, 0)::numeric AS total_spent,
                COALESCE(rev.reviews_count, 0)::int AS reviews_count,
                COALESCE(tkt.tickets_count, 0)::int AS tickets_count,
                (vs.customer_id IS NOT NULL) AS has_account
              FROM visitor_sessions vs
              LEFT JOIN active_carts ac ON ac.session_id = vs.session_id
              LEFT JOIN LATERAL (
                SELECT
                  COUNT(*) FILTER (WHERE ca.action_type = 'view_product')::int AS views_count,
                  COUNT(*) FILTER (WHERE ca.action_type = 'search')::int AS searches_count,
                  COUNT(*) FILTER (WHERE ca.action_type = 'add_to_cart')::int AS add_to_cart_count,
                  COUNT(*) FILTER (WHERE ca.action_type = 'view_category')::int AS category_views_count,
                  COUNT(*) FILTER (WHERE ca.action_type = 'wishlist')::int AS wishlist_count,
                  COUNT(*)::int AS total_events_count,
                  (SELECT COALESCE(NULLIF(ca2.target_id, ''), ca2.metadata->>'query')
                   FROM customer_activity ca2
                   WHERE ca2.session_id = vs.session_id
                     AND ca2.action_type = 'search'
                     AND COALESCE(NULLIF(ca2.target_id, ''), ca2.metadata->>'query') IS NOT NULL
                   ORDER BY ca2.created_at DESC
                   LIMIT 1) AS last_search_query,
                  (SELECT COALESCE(p2.name_ar, ca3.metadata->>'product_name', ca3.target_id)
                   FROM customer_activity ca3
                   LEFT JOIN products p2 ON p2.id = ca3.target_id
                   WHERE ca3.session_id = vs.session_id
                     AND ca3.action_type = 'view_product'
                   ORDER BY ca3.created_at DESC
                   LIMIT 1) AS last_viewed_product_name
                FROM customer_activity ca
                WHERE ca.session_id = vs.session_id
              ) act ON true
              LEFT JOIN LATERAL (
                SELECT
                  COUNT(*)::int AS orders_count,
                  COUNT(*) FILTER (WHERE o.status != 'cancelled')::int AS completed_orders_count,
                  COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total ELSE 0 END), 0) AS total_spent
                FROM orders o
                WHERE (
                  NULLIF(REGEXP_REPLACE(COALESCE(vs.customer_phone, ac.customer_phone, ''), '\\D', '', 'g'), '') IS NOT NULL
                  AND REGEXP_REPLACE(COALESCE(o.customer_phone, ''), '\\D', '', 'g') = REGEXP_REPLACE(COALESCE(vs.customer_phone, ac.customer_phone, ''), '\\D', '', 'g')
                ) OR (
                  vs.customer_email IS NOT NULL AND vs.customer_email <> ''
                  AND LOWER(COALESCE(o.customer_email, '')) = LOWER(vs.customer_email)
                )
              ) ord ON true
              LEFT JOIN LATERAL (
                SELECT COUNT(*)::int AS reviews_count
                FROM product_reviews pr
                WHERE pr.session_id = vs.session_id
              ) rev ON true
              LEFT JOIN LATERAL (
                SELECT COUNT(*)::int AS tickets_count
                FROM support_tickets st
                WHERE NULLIF(REGEXP_REPLACE(COALESCE(vs.customer_phone, ac.customer_phone, ''), '\\D', '', 'g'), '') IS NOT NULL
                  AND REGEXP_REPLACE(COALESCE(st.customer_phone, ''), '\\D', '', 'g') = REGEXP_REPLACE(COALESCE(vs.customer_phone, ac.customer_phone, ''), '\\D', '', 'g')
              ) tkt ON true
              WHERE vs.customer_id IS NULL
              ORDER BY vs.last_seen_at DESC
              LIMIT ${Math.min(500, Math.max(10, Number(limit) || 300))};
            `;
            return rows || [];
        } catch (err) {
            console.error('❌ neonDb.getGuestVisitors error:', err);
            return [];
        }
    },
    async getGuestInsights(sessionId: string): Promise<any> {
        try {
            await ensureUserCrmColumns().catch(() => {});
            const sRows = await sql`SELECT * FROM visitor_sessions WHERE session_id = ${sessionId} LIMIT 1;`;
            const session = sRows[0];
            if (!session) return null;

            const viewedRows = await sql`
              SELECT DISTINCT ON (ca.target_id)
                ca.target_id AS product_id, ca.created_at AS viewed_at,
                COALESCE(p.name_ar, ca.metadata->>'product_name') AS name_ar,
                p.name_en,
                COALESCE(p.brand, ca.metadata->>'brand') AS brand,
                COALESCE(p.category, ca.metadata->>'category') AS category,
                p.price, p.images
              FROM customer_activity ca
              LEFT JOIN products p ON p.id = ca.target_id
              WHERE ca.session_id = ${sessionId} AND ca.action_type = 'view_product' AND ca.target_id IS NOT NULL
              ORDER BY ca.target_id, ca.created_at DESC
              LIMIT 60;
            `.catch(() => []);
            const recentViews = [...viewedRows]
              .sort((a: any, b: any) => new Date(b.viewed_at).getTime() - new Date(a.viewed_at).getTime())
              .slice(0, 30);

            const searches = await sql`
              SELECT COALESCE(NULLIF(target_id, ''), metadata->>'query') AS query,
                     metadata->>'category' AS category,
                     created_at
              FROM customer_activity
              WHERE session_id = ${sessionId}
                AND action_type = 'search'
                AND COALESCE(NULLIF(target_id, ''), metadata->>'query') IS NOT NULL
              ORDER BY created_at DESC LIMIT 30;
            `.catch(() => []);

            const categoryViews = await sql`
              SELECT COALESCE(NULLIF(target_id, ''), metadata->>'category') AS category,
                     COUNT(*)::int AS count,
                     MAX(created_at) AS last_viewed_at
              FROM customer_activity
              WHERE session_id = ${sessionId}
                AND action_type = 'view_category'
                AND COALESCE(NULLIF(target_id, ''), metadata->>'category') IS NOT NULL
              GROUP BY 1
              ORDER BY last_viewed_at DESC LIMIT 20;
            `.catch(() => []);

            const cartEvents = await sql`
              SELECT ca.target_id AS product_id,
                     COALESCE(p.name_ar, ca.metadata->>'product_name', ca.target_id) AS name_ar,
                     p.price, p.brand,
                     COALESCE((ca.metadata->>'quantity')::int, 1) AS quantity,
                     ca.created_at
              FROM customer_activity ca
              LEFT JOIN products p ON p.id = ca.target_id
              WHERE ca.session_id = ${sessionId} AND ca.action_type = 'add_to_cart'
              ORDER BY ca.created_at DESC LIMIT 30;
            `.catch(() => []);

            const wishlistEvents = await sql`
              SELECT DISTINCT ON (ca.target_id)
                ca.target_id AS product_id,
                COALESCE(p.name_ar, ca.metadata->>'product_name', ca.target_id) AS name_ar,
                p.price, p.brand, p.images,
                ca.created_at
              FROM customer_activity ca
              LEFT JOIN products p ON p.id = ca.target_id
              WHERE ca.session_id = ${sessionId} AND ca.action_type = 'wishlist' AND ca.target_id IS NOT NULL
              ORDER BY ca.target_id, ca.created_at DESC LIMIT 30;
            `.catch(() => []);

            const timeline = await sql`
              SELECT ca.id, ca.action_type, ca.target_id, ca.metadata, ca.created_at,
                     p.name_ar AS product_name_ar, p.price AS product_price
              FROM customer_activity ca
              LEFT JOIN products p ON p.id = ca.target_id AND ca.action_type IN ('view_product', 'add_to_cart', 'wishlist')
              WHERE ca.session_id = ${sessionId}
              ORDER BY ca.created_at DESC
              LIMIT 60;
            `.catch(() => []);

            const cartRows = await sql`SELECT * FROM active_carts WHERE session_id = ${sessionId} LIMIT 1;`.catch(() => []);
            const normPhone = String(session.customer_phone || cartRows[0]?.customer_phone || '').replace(/\D/g, '');
            const cleanEmail = String(session.customer_email || '').trim().toLowerCase();
            const orderRows = (normPhone || cleanEmail)
              ? await sql`
                  SELECT * FROM orders
                  WHERE (${normPhone || null}::text IS NOT NULL AND REGEXP_REPLACE(COALESCE(customer_phone, ''), '\\D', '', 'g') = ${normPhone || null})
                     OR (${cleanEmail || null}::text IS NOT NULL AND LOWER(COALESCE(customer_email, '')) = ${cleanEmail || null})
                  ORDER BY created_at DESC LIMIT 30;
                `.catch(() => [])
              : [];

            const reviewRows = await sql`
              SELECT id, product_id, product_name_ar, author_name, author_phone, rating, comment, status, created_at
              FROM product_reviews
              WHERE session_id = ${sessionId}
              ORDER BY created_at DESC LIMIT 20;
            `.catch(() => []);

            const ticketRows = normPhone
              ? await sql`
                  SELECT id, customer_phone, customer_name, subject, status, order_id, created_at, updated_at
                  FROM support_tickets
                  WHERE REGEXP_REPLACE(COALESCE(customer_phone, ''), '\\D', '', 'g') = ${normPhone}
                  ORDER BY updated_at DESC LIMIT 20;
                `.catch(() => [])
              : [];

            const mappedOrders = (orderRows || []).map(mapRowToOrder);
            const activeOrders = mappedOrders.filter((o: any) => o.order_status !== 'cancelled');
            const totalSpent = activeOrders.reduce((s: number, o: any) => s + Number(o.total || 0), 0);

            return {
                visitor: session,
                recent_views: recentViews,
                searches: searches || [],
                category_views: categoryViews || [],
                cart_events: cartEvents || [],
                wishlist_events: wishlistEvents || [],
                timeline: timeline || [],
                active_cart: cartRows[0] || null,
                orders: mappedOrders,
                reviews: reviewRows || [],
                support_tickets: ticketRows || [],
                stats: {
                    views_count: recentViews.length,
                    searches_count: (searches || []).length,
                    categories_count: (categoryViews || []).length,
                    add_to_cart_count: (cartEvents || []).length,
                    wishlist_count: (wishlistEvents || []).length,
                    total_orders: mappedOrders.length,
                    completed_orders: activeOrders.length,
                    total_spent: totalSpent,
                    reviews_count: (reviewRows || []).length,
                    tickets_count: (ticketRows || []).length
                }
            };
        } catch (err) {
            console.error('❌ neonDb.getGuestInsights error:', err);
            return null;
        }
    },
    async deleteGuestVisitor(sessionId: string): Promise<{ success: boolean }> {
        try {
            await ensureUserCrmColumns().catch(() => {});
            await sql`DELETE FROM active_carts WHERE session_id = ${sessionId};`.catch(() => {});
            await sql`DELETE FROM customer_activity WHERE session_id = ${sessionId};`.catch(() => {});
            await sql`DELETE FROM visitor_sessions WHERE session_id = ${sessionId};`;
            return { success: true };
        } catch {
            return { success: false };
        }
    },
    async getRecentlyViewedProductIds(sessionId: string, customerId?: string | null, limit = 12): Promise<string[]> {
        try {
            const sid = String(sessionId || '').trim();
            const uid = customerId ? String(customerId).trim() : null;
            if (!sid && !uid) return [];
            const rows = await sql`
              SELECT target_id, MAX(created_at) AS last_viewed
              FROM customer_activity
              WHERE action_type = 'view_product'
                AND target_id IS NOT NULL
                AND ((${sid || null}::text IS NOT NULL AND session_id = ${sid || null})
                  OR (${uid}::text IS NOT NULL AND customer_id = ${uid}))
              GROUP BY target_id
              ORDER BY last_viewed DESC
              LIMIT ${Math.min(24, Math.max(1, Number(limit) || 12))};
            `;
            return (rows || []).map((r: any) => String(r.target_id)).filter(Boolean);
        } catch {
            return [];
        }
    },
    async updateUserProfile(userId: string, data: {
        name?: string;
        phone?: string;
        email?: string;
        avatar?: string;
        addresses?: any[];
    }): Promise<{
        success: boolean;
        user?: any;
        error?: string;
    }> {
        try {
            const rows = await sql `
        UPDATE users
        SET 
          name = COALESCE(${data.name || null}, name),
          phone = COALESCE(${data.phone || null}, phone),
          email = COALESCE(${data.email || null}, email),
          avatar = COALESCE(${data.avatar || null}, avatar),
          addresses = COALESCE(${data.addresses ? JSON.stringify(data.addresses) : null}::jsonb, addresses),
          updated_at = NOW()
        WHERE id = ${userId}
        RETURNING id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at;
      `;
            if (rows && rows.length > 0) {
                return { success: true, user: rows[0] };
            }
            return { success: false, error: 'لم يتم العثور على المستخدم.' };
        }
        catch (err: any) {
            console.error('❌ neonDb.updateUserProfile error:', err);
            return { success: false, error: err.message };
        }
    },
async getAuditLog(limit = 100): Promise<any[]> {
    try {
      const rows = await sql`SELECT * FROM audit_log ORDER BY created_at DESC LIMIT ${limit};`;
      return rows || [];
    } catch (err) {
      console.error('❌ neonDb.getAuditLog error:', err);
      return [];
    }
  },
async getPickingList(): Promise<Order[]> {
    try {
      const rows = await sql`
        SELECT * FROM orders WHERE status IN ('confirmed', 'processing') AND packed_at IS NULL
        ORDER BY created_at ASC LIMIT 100;
      `;
      return (rows as any[]).map(mapRowToOrder);
    } catch (error) {
      console.error('❌ neonDb.getPickingList error:', error);
      return [];
    }
  },
async updateOrderStatus(
    orderId: string,
    status: OrderStatus,
    options?: { courierName?: string; packedBy?: string; override?: boolean; overrideReason?: string; actor?: { id: string; name: string } }
  ): Promise<{ success: boolean; error?: string; code?: string }> {
    try {
      if (status === 'shipped') {
        const rows = await sql`SELECT payment_method, payment_status FROM orders WHERE id = ${orderId} OR order_number = ${orderId};`;
        const order = rows[0];
        if (order && order.payment_method !== 'cod' && !['paid', 'verified', 'deposit_paid'].includes(order.payment_status)) {
          if (!options?.override || !options?.overrideReason?.trim()) {
            return {
              success: false,
              code: 'PAYMENT_HOLD',
              error: 'هذا الطلب يتطلب دفعًا مسبقًا (بطاقة أو تحويل) ولم يُعتمد ماليًا بالكامل بعد.'
            };
          }
          await logAudit({
            actorId: options.actor?.id, actorName: options.actor?.name, action: 'PAYMENT_HOLD_OVERRIDDEN',
            entity: 'order', entityId: orderId, reason: options.overrideReason
          });
        }
      }

      await sql`
        UPDATE orders SET
          status = ${status},
          courier_name = COALESCE(${options?.courierName || null}, courier_name),
          packed_at = CASE WHEN ${options?.packedBy ? true : false} THEN NOW() ELSE packed_at END,
          packed_by = COALESCE(${options?.packedBy || null}, packed_by),
          updated_at = NOW()
        WHERE id = ${orderId} OR order_number = ${orderId};
      `;
      try {
        const settings = await this.getStoreSettings();
        const crm = resolveCrmConfig(settings);
        const triggerKey = status === 'confirmed' ? 'order_confirmed' : status;
        if (crm.shouldAutoSend(triggerKey as any) && ['confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'].includes(status)) {
          const orderRows = await sql`SELECT * FROM orders WHERE id = ${orderId} OR order_number = ${orderId} LIMIT 1;`;
          if (orderRows[0]) {
            const mappedOrder = mapRowToOrder(orderRows[0]);
            const recipient = mappedOrder.customer_whatsapp || mappedOrder.customer_phone;
            const msgType = status === 'confirmed' ? 'order_confirmed' : status;
            const msgText = buildServerOrderWhatsAppMessage(msgType as any, mappedOrder, settings);
            await dispatchWhatsAppViaCrm(sql, {
              recipient,
              text: msgText,
              type: msgType as any,
              orderId: mappedOrder.id,
              orderNumber: mappedOrder.order_number,
              settings
            });
          }
        }
      } catch (waErr) {
        console.warn('⚠️ WhatsApp status dispatch skipped:', waErr);
      }
      return { success: true };
    } catch (err: any) {
      console.error('❌ neonDb.updateOrderStatus error:', err);
      return { success: false, error: err.message || 'تعذر حفظ حالة الطلب.' };
    }
  },
async confirmPacking(
    orderId: string,
    scannedCodes: string[],
    options?: { courierName?: string; override?: boolean; reason?: string; actor?: { id: string; name: string } }
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const rows = await sql`SELECT items, status FROM orders WHERE id = ${orderId} OR order_number = ${orderId};`;
      if (!rows.length) return { success: false, error: 'الطلب غير موجود.' };
      const items = Array.isArray(rows[0].items) ? rows[0].items : [];
      const expected = items.map((item: any) => String(item.product?.sku || item.product?.id || '').toUpperCase()).filter(Boolean).sort();
      const scanned = [...new Set(scannedCodes.map(code => code.trim().toUpperCase()))].sort();
      const matches = expected.length === scanned.length && expected.every((value, index) => value === scanned[index]);
      if (!matches && !(options?.override && options?.reason?.trim())) {
        return { success: false, error: 'الأصناف الممسوحة لا تطابق بنود الطلب. أعيدي المسح أو استخدمي تجاوز المدير مع ذكر السبب.' };
      }
      if (!matches) {
        await logAudit({
          actorId: options?.actor?.id, actorName: options?.actor?.name, action: 'PACKING_OVERRIDDEN',
          entity: 'order', entityId: orderId, reason: options?.reason
        });
      }
      const nextStatus = rows[0].status === 'confirmed' ? 'processing' : rows[0].status;
      await this.updateOrderStatus(orderId, nextStatus, {
        courierName: options?.courierName,
        packedBy: options?.actor?.name || options?.actor?.id || 'admin',
        actor: options?.actor
      });
      return { success: true };
    } catch (err: any) {
      console.error('❌ neonDb.confirmPacking error:', err);
      return { success: false, error: err.message || 'تعذر تأكيد التعبئة.' };
    }
  },
async getDeliveryBoard(): Promise<Order[]> {
    try {
      const rows = await sql`
        SELECT * FROM orders WHERE status IN ('processing', 'shipped', 'out_for_delivery')
        ORDER BY courier_name NULLS FIRST, packed_at ASC NULLS LAST LIMIT 200;
      `;
      return (rows as any[]).map(mapRowToOrder);
    } catch (error) {
      console.error('❌ neonDb.getDeliveryBoard error:', error);
      return [];
    }
  },
async recordDeliveryRefusal(
    orderId: string,
    reason: string,
    courierName: string | undefined,
    actor?: { id: string; name: string }
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const rows = await sql`SELECT customer_phone FROM orders WHERE id = ${orderId} OR order_number = ${orderId};`;
      if (!rows.length) return { success: false, error: 'الطلب غير موجود.' };
      await sql`
        INSERT INTO delivery_refusals (id, order_id, customer_phone, reason, courier_name, created_by)
        VALUES (${`refusal-${Date.now()}`}, ${orderId}, ${rows[0].customer_phone}, ${reason}, ${courierName || null}, ${actor?.id || null});
      `;
      await logAudit({ actorId: actor?.id, actorName: actor?.name, action: 'DELIVERY_REFUSED', entity: 'order', entityId: orderId, reason });
      const ordRows = await sql`SELECT id, order_number, customer_name, customer_phone, items FROM orders WHERE id = ${orderId} OR order_number = ${orderId} LIMIT 1`;
      const ordRow = ordRows[0];
      const cancelledOk = await cancelStoredOrder(sql, orderId, `رفض استلام: ${reason}`, 'admin');
      if (cancelledOk && ordRow) {
        const { notifySahlErp } = await import('./erpSync.js');
        const { enqueueBackgroundJob } = await import('./jobs.js');
        const { enqueueCancelToSahlDesktop } = await import('./sahlDesktop.js');
        const itemsList = (Array.isArray(ordRow.items) ? ordRow.items : []).map((it: any) => ({
          productId: it?.product?.id || it?.product_id || '',
          quantity: Number(it?.quantity || 0),
          price: Number(it?.product?.price || it?.price || 0),
        })).filter((it: any) => it.productId && it.quantity > 0);
        if (itemsList.length > 0) {
          await notifySahlErp(sql, {
            event: 'order_cancelled',
            orderId: ordRow.id,
            orderNumber: ordRow.order_number || orderId,
            items: itemsList,
          }, { enqueueJob: enqueueBackgroundJob }).catch(() => {});
        }
        await enqueueCancelToSahlDesktop(sql, {
          orderId: String(ordRow.id || orderId),
          orderNumber: String(ordRow.order_number || orderId),
          customerName: String(ordRow.customer_name || ''),
          customerPhone: String(ordRow.customer_phone || ''),
          items: Array.isArray(ordRow.items) ? ordRow.items : [],
          reason: `رفض استلام: ${reason}`,
          source: 'delivery_refusal',
        }).catch(() => {});
      }
      return { success: true };
    } catch (err: any) {
      console.error('❌ neonDb.recordDeliveryRefusal error:', err);
      return { success: false, error: err.message || 'تعذر تسجيل الرفض.' };
    }
  },
async getRefusalHistory(phone: string): Promise<any[]> {
    try {
      const rows = await sql`
        SELECT * FROM delivery_refusals WHERE customer_phone = ${phone} AND created_at > NOW() - INTERVAL '90 days'
        ORDER BY created_at DESC;
      `;
      return rows || [];
    } catch (error) {
      console.error('❌ neonDb.getRefusalHistory error:', error);
      return [];
    }
  },
async getAllRefusals(limit = 100): Promise<any[]> {
    try {
      const rows = await sql`SELECT * FROM delivery_refusals ORDER BY created_at DESC LIMIT ${limit};`;
      return rows || [];
    } catch (error) {
      console.error('❌ neonDb.getAllRefusals error:', error);
      return [];
    }
  },
async addSupplierQuote(productId: string, supplierName: string, price: number, actor?: { id: string }): Promise<boolean> {
    try {
      await sql`
        INSERT INTO supplier_quotes (id, product_id, supplier_name, quoted_price, created_by)
        VALUES (${`quote-${Date.now()}`}, ${productId}, ${supplierName}, ${price}, ${actor?.id || null});
      `;
      return true;
    } catch (error) {
      console.error('❌ neonDb.addSupplierQuote error:', error);
      return false;
    }
  },
async getSupplierQuotes(productId: string): Promise<any[]> {
    try {
      const rows = await sql`SELECT * FROM supplier_quotes WHERE product_id = ${productId} ORDER BY quoted_price ASC;`;
      return rows || [];
    } catch (error) {
      console.error('❌ neonDb.getSupplierQuotes error:', error);
      return [];
    }
  },
async addCoverEntry(
    data: { brand: string; model: string; style?: string; color?: string; location?: string; notes?: string },
    actor?: { id: string }
  ): Promise<{ success: boolean; entry?: any; error?: string }> {
    try {
      const id = `cover-new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const rows = await sql`
        INSERT INTO cover_catalog_additions (id, brand, model, style, color, location, notes, created_by)
        VALUES (${id}, ${data.brand}, ${data.model}, ${data.style || ''}, ${data.color || ''}, ${data.location || ''}, ${data.notes || ''}, ${actor?.id || null})
        RETURNING *;
      `;
      return { success: true, entry: rows[0] };
    } catch (error) {
      console.error('❌ neonDb.addCoverEntry error:', error);
      return { success: false, error: 'تعذر حفظ الكفر الجديد. حاول مرة أخرى.' };
    }
  },
async getCoverAdditions(): Promise<any[]> {
    try {
      const rows = await sql`SELECT * FROM cover_catalog_additions ORDER BY created_at DESC;`;
      return rows || [];
    } catch (error) {
      console.error('❌ neonDb.getCoverAdditions error:', error);
      return [];
    }
  },
async addScreenEntry(
    data: { boxCode: string; screenTitle: string; category?: string; shelfLocation?: string; notes?: string; models: { brand: string; brandAr?: string; name: string }[] },
    actor?: { id: string }
  ): Promise<{ success: boolean; entry?: any; error?: string }> {
    try {
      const id = `screen-new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      const rows = await sql`
        INSERT INTO screen_catalog_additions (id, box_code, screen_title, category, shelf_location, notes, models, created_by)
        VALUES (${id}, ${data.boxCode}, ${data.screenTitle}, ${data.category || 'og_clear'}, ${data.shelfLocation || ''}, ${data.notes || ''}, ${JSON.stringify(data.models)}::jsonb, ${actor?.id || null})
        RETURNING *;
      `;
      return { success: true, entry: rows[0] };
    } catch (error) {
      console.error('❌ neonDb.addScreenEntry error:', error);
      return { success: false, error: 'تعذر حفظ الباكتة الجديدة. حاول مرة أخرى.' };
    }
  },
async getScreenAdditions(): Promise<any[]> {
    try {
      const rows = await sql`SELECT * FROM screen_catalog_additions ORDER BY created_at DESC;`;
      return rows || [];
    } catch (error) {
      console.error('❌ neonDb.getScreenAdditions error:', error);
      return [];
    }
  },
async findOrCreateSupportTicket(phone: string, name?: string, subject?: string, orderId?: string): Promise<any> {
    const existing = await sql`
      SELECT * FROM support_tickets WHERE customer_phone = ${phone} AND status IN ('open', 'pending', 'escalated')
      ORDER BY created_at DESC LIMIT 1;
    `;
    if (existing.length) return existing[0];
    const id = `ticket-${Date.now()}`;
    const rows = await sql`
      INSERT INTO support_tickets (id, customer_phone, customer_name, order_id, subject)
      VALUES (${id}, ${phone}, ${name || null}, ${orderId || null}, ${subject || 'استفسار عميل'})
      RETURNING *;
    `;
    return rows[0];
  },
async createSupportTicket(phone: string, message: string, name?: string, subject?: string, orderId?: string): Promise<{ success: boolean; ticket?: any; error?: string }> {
    try {
      const ticket = await this.findOrCreateSupportTicket(phone, name, subject, orderId);
      if (message.trim()) {
        await sql`INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, body) VALUES (${`msg-${Date.now()}`}, ${ticket.id}, 'customer', null, ${message.trim()});`;
        await sql`UPDATE support_tickets SET status = CASE WHEN status = 'escalated' THEN status ELSE 'pending' END, updated_at = NOW() WHERE id = ${ticket.id};`;
      }
      return { success: true, ticket };
    } catch (err: any) {
      console.error('❌ neonDb.createSupportTicket error:', err);
      return { success: false, error: err.message || 'تعذر فتح المحادثة.' };
    }
  },
async listSupportTickets(status?: string): Promise<any[]> {
    try {
      const rows = status
        ? await sql`SELECT * FROM support_tickets WHERE status = ${status} ORDER BY updated_at DESC LIMIT 100;`
        : await sql`SELECT * FROM support_tickets ORDER BY updated_at DESC LIMIT 100;`;
      return rows || [];
    } catch (error) {
      console.error('❌ neonDb.listSupportTickets error:', error);
      return [];
    }
  },
async getSupportTicket(ticketId: string): Promise<{ ticket: any; messages: any[] } | null> {
    try {
      const tickets = await sql`SELECT * FROM support_tickets WHERE id = ${ticketId};`;
      if (!tickets.length) return null;
      const messages = await sql`SELECT * FROM support_messages WHERE ticket_id = ${ticketId} ORDER BY created_at;`;
      return { ticket: tickets[0], messages };
    } catch (error) {
      console.error('❌ neonDb.getSupportTicket error:', error);
      return null;
    }
  },
async replySupportTicket(ticketId: string, senderType: 'staff' | 'customer', body: string, actor?: { id: string; name: string }): Promise<{ success: boolean; error?: string }> {
    try {
      if (!body.trim()) return { success: false, error: 'نص الرسالة مطلوب.' };
      await sql`INSERT INTO support_messages (id, ticket_id, sender_type, sender_id, body) VALUES (${`msg-${Date.now()}`}, ${ticketId}, ${senderType}, ${actor?.id || null}, ${body.trim()});`;
      if (senderType === 'staff') {
        const current = (await sql`SELECT assigned_to FROM support_tickets WHERE id = ${ticketId};`)[0];
        await sql`
          UPDATE support_tickets SET assigned_to = COALESCE(assigned_to, ${actor?.name || actor?.id || null}),
            status = CASE WHEN status = 'pending' THEN 'open' ELSE status END, updated_at = NOW()
          WHERE id = ${ticketId};
        `;
        if (!current?.assigned_to) await logAudit({ actorId: actor?.id, actorName: actor?.name, action: 'TICKET_CLAIMED', entity: 'support_ticket', entityId: ticketId });
      } else {
        await sql`UPDATE support_tickets SET status = 'pending', updated_at = NOW() WHERE id = ${ticketId};`;
      }
      return { success: true };
    } catch (err: any) {
      console.error('❌ neonDb.replySupportTicket error:', err);
      return { success: false, error: err.message || 'تعذر إرسال الرد.' };
    }
  },
async escalateSupportTicket(ticketId: string, reason: string, actor?: { id: string; name: string }): Promise<{ success: boolean; error?: string }> {
    if (!reason.trim()) return { success: false, error: 'سبب التصعيد مطلوب.' };
    try {
      await sql`UPDATE support_tickets SET status = 'escalated', escalation_reason = ${reason}, updated_at = NOW() WHERE id = ${ticketId};`;
      await logAudit({ actorId: actor?.id, actorName: actor?.name, action: 'TICKET_ESCALATED', entity: 'support_ticket', entityId: ticketId, reason });
      return { success: true };
    } catch (err: any) {
      console.error('❌ neonDb.escalateSupportTicket error:', err);
      return { success: false, error: err.message };
    }
  },
async closeSupportTicket(ticketId: string, actor?: { id: string; name: string }): Promise<{ success: boolean; error?: string }> {
    try {
      await sql`UPDATE support_tickets SET status = 'closed', closed_at = NOW(), updated_at = NOW() WHERE id = ${ticketId};`;
      await logAudit({ actorId: actor?.id, actorName: actor?.name, action: 'TICKET_CLOSED', entity: 'support_ticket', entityId: ticketId });
      return { success: true };
    } catch (err: any) {
      console.error('❌ neonDb.closeSupportTicket error:', err);
      return { success: false, error: err.message };
    }
  },
async rateSupportTicket(ticketId: string, rating: number, comment?: string): Promise<{ success: boolean; error?: string }> {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { success: false, error: 'التقييم يجب أن يكون من 1 إلى 5.' };
    try {
      const rows = await sql`
        UPDATE support_tickets SET csat_rating = ${rating}, csat_comment = ${comment || null}
        WHERE id = ${ticketId} AND status = 'closed' AND csat_rating IS NULL RETURNING id;
      `;
      if (!rows.length) return { success: false, error: 'لا يمكن تقييم هذه المحادثة الآن.' };
      return { success: true };
    } catch (err: any) {
      console.error('❌ neonDb.rateSupportTicket error:', err);
      return { success: false, error: err.message };
    }
  },
async logWishlistEvent(customerId: string, productId: string): Promise<void> {
    try {
      await sql`INSERT INTO wishlist_events (id, customer_id, product_id) VALUES (${`wish-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`}, ${customerId}, ${productId});`;
    } catch (error) {
      console.warn('⚠️ Could not log wishlist event:', error);
    }
  },
async getWishlistGap(limit = 5): Promise<{ product_id: string; name_ar: string; interest_count: number }[]> {
    try {
      const rows = await sql`
        SELECT w.product_id, p.name_ar, COUNT(*)::int AS interest_count
        FROM wishlist_events w JOIN products p ON p.id = w.product_id
        WHERE p.stock_quantity <= 0 AND w.created_at > NOW() - INTERVAL '60 days'
        GROUP BY w.product_id, p.name_ar
        ORDER BY interest_count DESC LIMIT ${limit};
      `;
      return rows as any[];
    } catch (error) {
      console.error('❌ neonDb.getWishlistGap error:', error);
      return [];
    }
  },
  async getStoreSettings(): Promise<any> {
    try {
      const rows = await sql`SELECT settings FROM store_settings WHERE id = 'main' LIMIT 1;`;
      return rows[0]?.settings || null;
    } catch (error) {
      console.warn('⚠️ Could not load store_settings:', error);
      return null;
    }
  },
  async getPrintStationSettings(): Promise<any> {
    try {
      const rows = await sql`
        SELECT
          settings->'print_settings' AS print_settings,
          settings->>'store_name' AS store_name,
          settings->>'store_phone' AS store_phone,
          settings->>'store_whatsapp' AS store_whatsapp,
          settings->>'store_address_ar' AS store_address_ar,
          settings->'vat_rate' AS vat_rate
        FROM store_settings
        WHERE id = 'main'
        LIMIT 1;
      `;
      const row = rows[0];
      if (!row) return null;
      return {
        ...(row.print_settings ? { print_settings: row.print_settings } : {}),
        ...(row.store_name ? { store_name: row.store_name } : {}),
        ...(row.store_phone ? { store_phone: row.store_phone } : {}),
        ...(row.store_whatsapp ? { store_whatsapp: row.store_whatsapp } : {}),
        ...(row.store_address_ar ? { store_address_ar: row.store_address_ar } : {}),
        ...(row.vat_rate !== undefined && row.vat_rate !== null ? { vat_rate: row.vat_rate } : {}),
      };
    } catch (error) {
      console.warn('⚠️ Could not load print_settings:', error);
      return null;
    }
  },
  async updateStoreSettings(newSettings: any): Promise<{ success: boolean; error?: string }> {
    try {
      if (!newSettings || typeof newSettings !== 'object') return { success: false, error: 'بيانات غير صالحة' };
      await sql`
        INSERT INTO store_settings (id, settings, updated_at)
        VALUES ('main', ${JSON.stringify(newSettings)}::jsonb, NOW())
        ON CONFLICT (id) DO UPDATE SET
          settings = EXCLUDED.settings,
          updated_at = NOW();
      `;
      return { success: true };
    } catch (error: any) {
      console.error('❌ neonDb.updateStoreSettings error:', error);
      return { success: false, error: error.message };
    }
  },
  async submitProductReview(review: {
    product_id: string;
    product_name_ar?: string;
    author_name: string;
    author_phone?: string;
    user_id?: string;
    session_id?: string;
    rating: number;
    comment: string;
    images?: string[];
  }): Promise<{ success: boolean; review?: any; error?: string }> {
    try {
      if (!review.product_id) return { success: false, error: 'معرف المنتج مطلوب.' };
      const author = String(review.author_name || '').trim();
      if (!author) return { success: false, error: 'اسم كاتب التقييم مطلوب.' };
      const rating = Math.max(1, Math.min(5, Math.round(Number(review.rating) || 5)));
      const comment = String(review.comment || '').trim();
      if (!comment) return { success: false, error: 'نص التقييم مطلوب.' };
      if (comment.length > 600) return { success: false, error: 'الحد الأقصى للتعليق هو 600 حرف.' };

      const images = Array.isArray(review.images)
        ? review.images.filter(img => typeof img === 'string' && img.trim()).slice(0, 3)
        : [];

      const id = `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const rows = await sql`
        INSERT INTO product_reviews (
          id, product_id, product_name_ar, author_name, author_phone,
          user_id, session_id, rating, comment, images, status, created_at, updated_at
        ) VALUES (
          ${id},
          ${review.product_id},
          ${review.product_name_ar || null},
          ${author.slice(0, 100)},
          ${review.author_phone ? String(review.author_phone).trim().slice(0, 30) : null},
          ${review.user_id || null},
          ${review.session_id || null},
          ${rating},
          ${comment},
          ${JSON.stringify(images)}::jsonb,
          'pending',
          NOW(),
          NOW()
        )
        RETURNING *;
      `;
      const created = rows[0] ? { ...rows[0], images: Array.isArray(rows[0].images) ? rows[0].images : [] } : undefined;
      if (review.session_id) {
        await ensureUserCrmColumns().catch(() => {});
        await sql`
          UPDATE visitor_sessions
          SET customer_name = COALESCE(${author.slice(0, 100)}, customer_name),
              customer_phone = COALESCE(${review.author_phone ? String(review.author_phone).trim().slice(0, 30) : null}, customer_phone),
              last_seen_at = NOW()
          WHERE session_id = ${review.session_id};
        `.catch(() => {});
      }
      return { success: true, review: created };
    } catch (error: any) {
      console.error('❌ neonDb.submitProductReview error:', error);
      return { success: false, error: error.message || 'تعذر إرسال التقييم' };
    }
  },

  async getProductReviews(productId: string, sessionId?: string, userId?: string): Promise<any[]> {
    try {
      if (!productId) return [];
      let rows;
      if (sessionId || userId) {
        rows = await sql`
          SELECT * FROM product_reviews
          WHERE product_id = ${productId}
            AND (
              status = 'approved'
              OR (status = 'pending' AND (
                (${sessionId || null}::text IS NOT NULL AND session_id = ${sessionId || null})
                OR (${userId || null}::text IS NOT NULL AND user_id = ${userId || null})
              ))
            )
          ORDER BY created_at DESC;
        `;
      } else {
        rows = await sql`
          SELECT * FROM product_reviews
          WHERE product_id = ${productId} AND status = 'approved'
          ORDER BY created_at DESC;
        `;
      }
      return rows.map((r: any) => ({
        ...r,
        images: Array.isArray(r.images) ? r.images : []
      }));
    } catch (error) {
      console.error('❌ neonDb.getProductReviews error:', error);
      return [];
    }
  },

  async getAllProductReviews(params?: { status?: string; productId?: string; limit?: number }): Promise<{
    reviews: any[];
    counts: { pending: number; approved: number; rejected: number; all: number };
  }> {
    try {
      const limit = Math.min(300, Math.max(1, Number(params?.limit) || 100));
      const status = params?.status && ['pending', 'approved', 'rejected'].includes(params.status) ? params.status : null;
      const productId = params?.productId ? String(params.productId).trim() : null;

      let reviews;
      if (status && productId) {
        reviews = await sql`
          SELECT * FROM product_reviews
          WHERE status = ${status} AND product_id = ${productId}
          ORDER BY created_at DESC
          LIMIT ${limit};
        `;
      } else if (status) {
        reviews = await sql`
          SELECT * FROM product_reviews
          WHERE status = ${status}
          ORDER BY created_at DESC
          LIMIT ${limit};
        `;
      } else if (productId) {
        reviews = await sql`
          SELECT * FROM product_reviews
          WHERE product_id = ${productId}
          ORDER BY created_at DESC
          LIMIT ${limit};
        `;
      } else {
        reviews = await sql`
          SELECT * FROM product_reviews
          ORDER BY created_at DESC
          LIMIT ${limit};
        `;
      }

      const countsRows = await sql`
        SELECT
          COUNT(*)::int AS all,
          COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
          COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
          COUNT(*) FILTER (WHERE status = 'rejected')::int AS rejected
        FROM product_reviews;
      `;

      const counts = countsRows[0] || { pending: 0, approved: 0, rejected: 0, all: 0 };
      return {
        reviews: reviews.map((r: any) => ({
          ...r,
          images: Array.isArray(r.images) ? r.images : []
        })),
        counts
      };
    } catch (error) {
      console.error('❌ neonDb.getAllProductReviews error:', error);
      return { reviews: [], counts: { pending: 0, approved: 0, rejected: 0, all: 0 } };
    }
  },

  async updateProductReviewStatus(reviewId: string, status: 'approved' | 'rejected', actor?: { id: string; name: string }): Promise<{ success: boolean; error?: string }> {
    try {
      if (!['approved', 'rejected'].includes(status)) {
        return { success: false, error: 'حالة المراجعة غير صالحة.' };
      }
      const rows = await sql`
        UPDATE product_reviews
        SET status = ${status}, updated_at = NOW()
        WHERE id = ${reviewId}
        RETURNING *;
      `;
      if (!rows.length) return { success: false, error: 'المراجعة غير موجودة.' };
      if (actor) {
        await logAudit({
          actorId: actor.id,
          actorName: actor.name,
          action: status === 'approved' ? 'REVIEW_APPROVED' : 'REVIEW_REJECTED',
          entity: 'product_review',
          entityId: reviewId,
          after: { status }
        });
      }
      return { success: true };
    } catch (error: any) {
      console.error('❌ neonDb.updateProductReviewStatus error:', error);
      return { success: false, error: error.message };
    }
  },

  async deleteProductReview(reviewId: string, actor?: { id: string; name: string }): Promise<{ success: boolean; error?: string }> {
    try {
      const rows = await sql`
        DELETE FROM product_reviews
        WHERE id = ${reviewId}
        RETURNING id;
      `;
      if (!rows.length) return { success: false, error: 'المراجعة غير موجودة.' };
      if (actor) {
        await logAudit({
          actorId: actor.id,
          actorName: actor.name,
          action: 'REVIEW_DELETED',
          entity: 'product_review',
          entityId: reviewId
        });
      }
      return { success: true };
    } catch (error: any) {
      console.error('❌ neonDb.deleteProductReview error:', error);
      return { success: false, error: error.message };
    }
  },

  async getWhatsAppAdminConfig(): Promise<any> {
    const settings = (await this.getStoreSettings()) || {};
    const crm = resolveCrmConfig(settings);
    return {
      whatsapp_automation_url: settings.whatsapp_automation_url || '',
      whatsapp_automation_email: settings.whatsapp_automation_email || '',
      has_password: Boolean(settings.whatsapp_automation_pass || process.env.WHATSAPP_CRM_PASSWORD),
      env_configured: Boolean(process.env.WHATSAPP_CRM_URL && process.env.WHATSAPP_CRM_EMAIL && process.env.WHATSAPP_CRM_PASSWORD),
      configured: crm.configured,
      auto_send_on_order: crm.autoSendOnOrder,
      auto_send_on_status_change: crm.autoSendOnStatusChange,
      auto_alert_admin_on_order: crm.autoAlertAdminOnOrder,
      whatsapp_auto_triggers: crm.triggers,
      admin_alert_whatsapp_number: settings.admin_alert_whatsapp_number || '',
      admin_alert_recipients: crm.adminAlertRecipients,
      whatsapp_templates: {
        ...DEFAULT_WHATSAPP_TEMPLATES,
        ...(settings.whatsapp_templates || {})
      }
    };
  },

  async saveWhatsAppAdminConfig(config: any): Promise<{ success: boolean; error?: string }> {
    try {
      const current = (await this.getStoreSettings()) || {};
      const next: any = { ...current };
      if (config.whatsapp_automation_url !== undefined) {
        next.whatsapp_automation_url = String(config.whatsapp_automation_url || '').trim().replace(/\/+$/, '');
      }
      if (config.whatsapp_automation_email !== undefined) {
        next.whatsapp_automation_email = String(config.whatsapp_automation_email || '').trim();
      }
      if (typeof config.whatsapp_automation_pass === 'string' && config.whatsapp_automation_pass.trim()) {
        next.whatsapp_automation_pass = config.whatsapp_automation_pass;
      }
      if (config.whatsapp_auto_triggers && typeof config.whatsapp_auto_triggers === 'object') {
        const sanitizedTriggers = resolveWhatsAppAutoTriggers({
          whatsapp_auto_triggers: {
            ...resolveWhatsAppAutoTriggers(current),
            ...config.whatsapp_auto_triggers
          }
        });
        next.whatsapp_auto_triggers = sanitizedTriggers;
        next.auto_alert_admin_on_order = sanitizedTriggers.admin_new_order;
        next.auto_send_on_order = sanitizedTriggers.order_confirmed;
        next.auto_send_on_status_change = Boolean(
          sanitizedTriggers.payment_verified ||
          sanitizedTriggers.processing ||
          sanitizedTriggers.shipped ||
          sanitizedTriggers.out_for_delivery ||
          sanitizedTriggers.delivered ||
          sanitizedTriggers.cancelled
        );
      } else {
        if (config.auto_send_on_order !== undefined) {
          next.auto_send_on_order = Boolean(config.auto_send_on_order);
        }
        if (config.auto_send_on_status_change !== undefined) {
          next.auto_send_on_status_change = Boolean(config.auto_send_on_status_change);
        }
        if (config.auto_alert_admin_on_order !== undefined) {
          next.auto_alert_admin_on_order = Boolean(config.auto_alert_admin_on_order);
        }
      }
      if (config.admin_alert_whatsapp_number !== undefined) {
        next.admin_alert_whatsapp_number = String(config.admin_alert_whatsapp_number || '').trim();
      }
      if (config.whatsapp_templates && typeof config.whatsapp_templates === 'object') {
        next.whatsapp_templates = {
          ...(current.whatsapp_templates || {}),
          ...config.whatsapp_templates
        };
      }
      return this.updateStoreSettings(next);
    } catch (err: any) {
      return { success: false, error: err?.message || 'تعذر حفظ إعدادات واتساب' };
    }
  },

  async testWhatsAppConnection(): Promise<any> {
    const settings = (await this.getStoreSettings()) || {};
    return testWhatsAppCrmConnection(settings);
  },

  async getWhatsAppNotifications(limit = 60): Promise<any[]> {
    try {
      await ensureWhatsAppNotificationsTable(sql);
      const rows = await sql`
        SELECT id, order_id, order_number, phone, notification_type, message_text, status, error_message, created_at
        FROM whatsapp_notifications
        ORDER BY created_at DESC
        LIMIT ${Math.min(200, Math.max(10, Number(limit) || 60))};
      `;
      return rows || [];
    } catch {
      return [];
    }
  },

  async sendOrderWhatsApp(params: {
    orderId: string;
    type?: string;
    customText?: string;
    recipient?: string;
  }): Promise<any> {
    const settings = (await this.getStoreSettings()) || {};
    const rows = await sql`SELECT * FROM orders WHERE id = ${params.orderId} OR order_number = ${params.orderId} LIMIT 1;`;
    if (!rows[0]) return { success: false, status: 'failed', error: 'الطلب غير موجود.' };
    const order = mapRowToOrder(rows[0]);
    const notifType = (params.type || 'order_confirmed') as any;
    const text = buildServerOrderWhatsAppMessage(notifType, order, settings, params.customText);
    const recipient = params.recipient || order.customer_whatsapp || order.customer_phone;
    return dispatchWhatsAppViaCrm(sql, {
      recipient,
      text,
      type: notifType,
      orderId: order.id,
      orderNumber: order.order_number,
      settings
    });
  },

  async sendTestWhatsApp(params: { phone: string; text: string }): Promise<any> {
    const settings = (await this.getStoreSettings()) || {};
    return dispatchWhatsAppViaCrm(sql, {
      recipient: params.phone,
      text: params.text || 'رسالة تجربة من متجر جو ستور (JOE Store) عبر WhatsApp Pro CRM ✅',
      type: 'custom',
      settings
    });
  },

  async getPaymentGatewayAdminConfig(): Promise<any> {
    const settings = (await this.getStoreSettings()) || {};
    return toAdminPaymentGatewayState(settings);
  },

  async savePaymentGatewayConfig(config: any, actor?: { id?: string; name?: string }): Promise<{ success: boolean; error?: string; state?: any }> {
    try {
      const current = (await this.getStoreSettings()) || {};
      const next: any = { ...current };
      const cleanStr = (v: any, max = 300) => String(v ?? '').trim().slice(0, max);
      const pick = (...keys: string[]) => {
        for (const k of keys) {
          if (config && config[k] !== undefined) return config[k];
        }
        return undefined;
      };

      const rawProvider = pick('provider', 'payment_gateway_provider');
      if (rawProvider !== undefined) {
        const p = cleanStr(rawProvider, 40).toLowerCase();
        next.payment_gateway_provider = p === 'kashier' || p === 'paymob' ? p : 'none';
      }
      const rawMode = pick('mode', 'payment_gateway_mode');
      if (rawMode !== undefined) {
        next.payment_gateway_mode = cleanStr(rawMode, 20).toLowerCase() === 'live' ? 'live' : 'test';
      }
      const rawMerchantId = pick('merchant_id', 'payment_gateway_merchant_id');
      if (rawMerchantId !== undefined) {
        next.payment_gateway_merchant_id = cleanStr(rawMerchantId, 160);
      }
      const rawPublicKey = pick('public_key', 'payment_gateway_public_key');
      if (rawPublicKey !== undefined) {
        next.payment_gateway_public_key = cleanStr(rawPublicKey, 400);
      }
      const rawApiKey = pick('api_key', 'payment_gateway_api_key');
      if (typeof rawApiKey === 'string' && rawApiKey.trim()) {
        next.payment_gateway_api_key = rawApiKey.trim();
      }
      const rawSecretKey = pick('secret_key', 'payment_gateway_secret_key');
      if (typeof rawSecretKey === 'string' && rawSecretKey.trim()) {
        next.payment_gateway_secret_key = rawSecretKey.trim();
      }
      const rawHmacSecret = pick('hmac_secret', 'payment_gateway_hmac_secret');
      if (typeof rawHmacSecret === 'string' && rawHmacSecret.trim()) {
        next.payment_gateway_hmac_secret = rawHmacSecret.trim();
      }
      const rawCardId = pick('card_integration_id', 'payment_gateway_card_integration_id');
      if (rawCardId !== undefined) {
        const v = cleanStr(rawCardId, 120);
        if (v && !/^\d+$/.test(v)) return { success: false, error: 'Card Integration ID يجب أن يحتوي على أرقام فقط.' };
        next.payment_gateway_card_integration_id = v;
      }
      const rawWalletId = pick('wallet_integration_id', 'payment_gateway_wallet_integration_id');
      if (rawWalletId !== undefined) {
        const v = cleanStr(rawWalletId, 120);
        if (v && !/^\d+$/.test(v)) return { success: false, error: 'Wallet Integration ID يجب أن يحتوي على أرقام فقط.' };
        next.payment_gateway_wallet_integration_id = v;
      }
      const rawInstapayId = pick('instapay_integration_id', 'payment_gateway_instapay_integration_id');
      if (rawInstapayId !== undefined) {
        next.payment_gateway_instapay_integration_id = next.payment_gateway_provider === 'paymob' ? '' : cleanStr(rawInstapayId, 120);
      }
      const rawEnableCard = pick('enable_card', 'payment_gateway_enable_card');
      if (rawEnableCard !== undefined) {
        next.payment_gateway_enable_card = Boolean(rawEnableCard);
      }
      const rawEnableWallet = pick('enable_wallet', 'payment_gateway_enable_wallet');
      if (rawEnableWallet !== undefined) {
        next.payment_gateway_enable_wallet = Boolean(rawEnableWallet);
      }
      const rawEnableInstapay = pick('enable_instapay', 'payment_gateway_enable_instapay');
      if (next.payment_gateway_provider === 'paymob') {
        next.payment_gateway_enable_instapay = false;
        next.payment_gateway_instapay_integration_id = '';
      } else if (rawEnableInstapay !== undefined) {
        next.payment_gateway_enable_instapay = Boolean(rawEnableInstapay);
      }

      if (next.payment_gateway_provider === 'paymob') {
        const effMode = next.payment_gateway_mode || 'test';
        const effPk = String(next.payment_gateway_public_key || '');
        const effSk = String(next.payment_gateway_secret_key || '');
        if (
          (effMode === 'live' && (effPk.startsWith('egy_pk_test_') || effSk.startsWith('egy_sk_test_'))) ||
          (effMode === 'test' && (effPk.startsWith('egy_pk_live_') || effSk.startsWith('egy_sk_live_')))
        ) {
          return {
            success: false,
            error: effMode === 'live'
              ? 'مفاتيح Paymob المدخلة هي مفاتيح اختبار (Test) بينما بيئة التشغيل Live. يرجى إدخال مفاتيح Live.'
              : 'مفاتيح Paymob المدخلة هي مفاتيح فعلية (Live) بينما بيئة التشغيل Test.'
          };
        }
      }

      const saved = await this.updateStoreSettings(next);
      if (!saved.success) return saved;
      if (actor) {
        await logAudit({
          actorId: actor.id,
          actorName: actor.name,
          action: 'PAYMENT_GATEWAY_CONFIG_UPDATED',
          entity: 'store_settings',
          entityId: 'main',
          after: {
            provider: next.payment_gateway_provider,
            mode: next.payment_gateway_mode,
            merchant_id: next.payment_gateway_merchant_id,
            card_integration_id: next.payment_gateway_card_integration_id,
            wallet_integration_id: next.payment_gateway_wallet_integration_id,
            enable_card: next.payment_gateway_enable_card,
            enable_wallet: next.payment_gateway_enable_wallet,
            enable_instapay: next.payment_gateway_enable_instapay
          }
        });
      }
      return { success: true, state: toAdminPaymentGatewayState(next) };
    } catch (err: any) {
      return { success: false, error: err?.message || 'تعذر حفظ إعدادات بوابة الدفع.' };
    }
  },

  async testPaymentGatewayConfig(): Promise<{ success: boolean; message?: string; error?: string; state?: any }> {
    const settings = (await this.getStoreSettings()) || {};
    const cfg = resolvePaymentGatewayConfig(settings);
    const state = toAdminPaymentGatewayState(settings);
    if (cfg.provider === 'none') {
      return { success: false, error: 'اختر مزود الدفع (Kashier أو Paymob) أولاً.', state };
    }
    if (cfg.provider === 'paymob') {
      const missing: string[] = [];
      if (!cfg.publicKey) missing.push('Public Key (egy_pk_...)');
      if (!cfg.secretKey) missing.push('Secret Key (egy_sk_...)');
      if (!cfg.hmacSecret) missing.push('HMAC Secret');
      if (!/^\d+$/.test(cfg.cardIntegrationId) && !/^\d+$/.test(cfg.walletIntegrationId)) {
        missing.push('Card أو Wallet Integration ID');
      }
      if (missing.length > 0) {
        return {
          success: false,
          error: `بيانات Paymob غير مكتملة: ينقص (${missing.join('، ')}).`,
          state
        };
      }
      if (
        (cfg.mode === 'live' && (cfg.publicKey.startsWith('egy_pk_test_') || cfg.secretKey.startsWith('egy_sk_test_'))) ||
        (cfg.mode === 'test' && (cfg.publicKey.startsWith('egy_pk_live_') || cfg.secretKey.startsWith('egy_sk_live_')))
      ) {
        return {
          success: false,
          error: `عدم تطابق بين بيئة التشغيل (${cfg.mode.toUpperCase()}) ونوع مفاتيح Paymob.`,
          state
        };
      }
      if (cfg.apiKey) {
        try {
          const probeRes = await fetchWithTimeout('https://accept.paymob.com/api/auth/tokens', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ api_key: cfg.apiKey })
          }, 8000);
          if (!probeRes.ok) {
            return { success: false, error: `تعذر التحقق من API Key لدى Paymob (HTTP ${probeRes.status}).`, state };
          }
        } catch {
          return { success: false, error: 'تعذر الوصول إلى خادم Paymob أثناء الاختبار. تأكد من الاتصال ثم أعد المحاولة.', state };
        }
      }
    } else if (!cfg.configured) {
      return {
        success: false,
        error: 'أكمل إدخال Merchant ID و API Key الخاصين بـ Kashier.',
        state
      };
    }
    return {
      success: true,
      message: `تم التحقق من جاهزية ربط ${cfg.provider === 'kashier' ? 'Kashier' : 'Paymob'} (${cfg.mode === 'live' ? 'تشغيل فعلي Live' : 'وضع تجريبي Test'}) — البطاقات: ${cfg.methods.card ? 'مفعّلة' : 'موقوفة'} | المحافظ: ${cfg.methods.wallet ? 'مفعّلة' : 'موقوفة'}.`,
      state
    };
  },

  async getSystemAlerts(limit = 50): Promise<any[]> {
    try {
      await sql.query(`
        CREATE TABLE IF NOT EXISTS system_alerts (
          id VARCHAR(120) PRIMARY KEY,
          severity VARCHAR(20) NOT NULL DEFAULT 'error',
          source VARCHAR(100) NOT NULL,
          message TEXT NOT NULL,
          order_number VARCHAR(120),
          gateway_txn_id VARCHAR(160),
          metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
          resolved BOOLEAN NOT NULL DEFAULT false,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      const cap = Math.max(1, Math.min(200, Number(limit) || 50));
      return await sql`
        SELECT id, severity, source, message, order_number, gateway_txn_id, resolved, created_at
        FROM system_alerts
        ORDER BY resolved ASC, created_at DESC
        LIMIT ${cap};
      `;
    } catch {
      return [];
    }
  },

  async resolveSystemAlert(alertId: string, actor?: { id?: string; name?: string }): Promise<boolean> {
    try {
      const cleanId = String(alertId || '').trim();
      if (!cleanId) return false;
      await sql`UPDATE system_alerts SET resolved = true WHERE id = ${cleanId};`;
      if (actor) {
        await logAudit({
          actorId: actor.id,
          actorName: actor.name,
          action: 'SYSTEM_ALERT_RESOLVED',
          entity: 'system_alert',
          entityId: cleanId
        });
      }
      return true;
    } catch {
      return false;
    }
  },

  async getScrapedProducts(params?: {
    sourceSite?: string;
    status?: string;
    brand?: string;
    category?: string;
    search?: string;
    minImages?: number;
    limit?: number;
    offset?: number;
  }): Promise<ScrapedCatalogResponse> {
    try {
      await ensureScrapedCatalogSchema();
      const limit = Math.max(1, Math.min(60, Number(params?.limit) || 36));
      const offset = Math.max(0, Number(params?.offset) || 0);
      const sourceSite = params?.sourceSite?.trim();
      const status = params?.status?.trim();
      const brand = params?.brand?.trim();
      const category = params?.category?.trim();
      const search = params?.search?.trim();
      const minImages = Math.max(0, Number(params?.minImages) || 0);

      let whereSql = 'WHERE 1=1';
      const qParams: any[] = [];
      let idx = 1;
      if (sourceSite && sourceSite !== 'all') {
        whereSql += ` AND source_site = $${idx++}`;
        qParams.push(sourceSite);
      }
      if (status && status !== 'all') {
        whereSql += ` AND status = $${idx++}`;
        qParams.push(status);
      }
      if (brand && brand !== 'all') {
        whereSql += ` AND LOWER(brand) = LOWER($${idx++})`;
        qParams.push(brand);
      }
      if (category && category !== 'all') {
        whereSql += ` AND suggested_category = $${idx++}`;
        qParams.push(category);
      }
      if (minImages > 0) {
        whereSql += ` AND jsonb_array_length(images) >= $${idx++}`;
        qParams.push(minImages);
      }
      if (search) {
        whereSql += ` AND (name_ar ILIKE $${idx} OR name_en ILIKE $${idx} OR brand ILIKE $${idx} OR COALESCE(sku, '') ILIKE $${idx} OR COALESCE(model_name, '') ILIKE $${idx} OR source_category ILIKE $${idx})`;
        qParams.push(`%${search}%`);
        idx++;
      }

      const dataSql = `SELECT ${SCRAPED_PRODUCT_SELECT_COLUMNS} FROM scraped_products ${whereSql} ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'already_in_store' THEN 1 WHEN 'approved' THEN 2 ELSE 3 END, jsonb_array_length(images) DESC, updated_at DESC, id ASC LIMIT $${idx} OFFSET $${idx + 1}`;
      const countSql = `SELECT COUNT(*)::int AS total FROM scraped_products ${whereSql}`;

      const [rows, countRows, siteRows, statusRows, brandRows, categoryRows] = await Promise.all([
        sql.query(dataSql, [...qParams, limit, offset]),
        sql.query(countSql, qParams),
        sql.query(`
          SELECT
            source_site,
            COUNT(*)::int AS count,
            COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
            COUNT(*) FILTER (WHERE status = 'approved')::int AS approved,
            COUNT(*) FILTER (WHERE status = 'already_in_store')::int AS matched
          FROM scraped_products
          GROUP BY source_site
          ORDER BY count DESC;
        `),
        sql.query(`SELECT status, COUNT(*)::int AS count FROM scraped_products GROUP BY status;`),
        sql.query(`SELECT brand, COUNT(*)::int AS count FROM scraped_products GROUP BY brand ORDER BY count DESC, brand ASC LIMIT 60;`),
        sql.query(`SELECT suggested_category AS category, COUNT(*)::int AS count FROM scraped_products GROUP BY suggested_category ORDER BY count DESC;`)
      ]);

      const linkedIds = Array.from(new Set(
        (rows as any[])
          .map(r => r.approved_product_id || r.matched_product_id)
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      ));
      const matchedMap = new Map<string, { id: string; name_ar: string; price: number; images_count: number; is_active?: boolean }>();
      if (linkedIds.length > 0) {
        const matchedRows = await sql`
          SELECT id, name_ar, price, is_active, COALESCE(jsonb_array_length(images), 0)::int AS images_count
          FROM products
          WHERE id = ANY(${linkedIds});
        `.catch(() => []);
        for (const m of matchedRows as any[]) {
          matchedMap.set(String(m.id), {
            id: String(m.id),
            name_ar: String(m.name_ar || ''),
            price: Number(m.price || 0),
            images_count: Number(m.images_count || 0),
            is_active: m.is_active !== false
          });
        }
      }

      const byStatus: Record<string, number> = {};
      let grandTotal = 0;
      for (const s of statusRows as any[]) {
        byStatus[String(s.status)] = Number(s.count || 0);
        grandTotal += Number(s.count || 0);
      }

      return {
        items: (rows as any[]).map(r => mapRowToScrapedProduct(r, matchedMap)),
        total: Number(countRows[0]?.total || 0),
        summary: {
          total: grandTotal,
          by_site: (siteRows as any[]).map(r => ({
            source_site: String(r.source_site),
            count: Number(r.count || 0),
            pending: Number(r.pending || 0),
            approved: Number(r.approved || 0),
            matched: Number(r.matched || 0)
          })),
          by_status: byStatus,
          brands: (brandRows as any[]).map(r => ({ brand: String(r.brand), count: Number(r.count || 0) })),
          categories: (categoryRows as any[]).map(r => ({ category: String(r.category), count: Number(r.count || 0) }))
        }
      };
    } catch (error) {
      console.error('❌ neonDb.getScrapedProducts error:', error);
      return { items: [], total: 0, summary: { total: 0, by_site: [], by_status: {}, brands: [], categories: [] } };
    }
  },

  async bulkUpsertScrapedProducts(items: any[]): Promise<{ inserted: number; matched: number; errors: number }> {
    await ensureScrapedCatalogSchema();
    const storeRows = await sql`SELECT id, name_ar, name_en, brand, specs FROM products;`.catch(() => []);
    const candidates = buildStoreMatchIndex(storeRows as any[]);
    let inserted = 0;
    let matched = 0;
    let errors = 0;
    const chunkSize = 100;

    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      const payload = chunk.map(item => {
        const images = sanitizeCatalogImages(item.images);
        const matchId = findBestStoreMatch(item, candidates);
        if (matchId) matched++;
        const cleanFeatures = Array.isArray(item.features)
          ? item.features.map((f: any) => cleanScrapedString(f, 800)).filter(Boolean).slice(0, 40)
          : [];
        const rawSpecs = item.specs && typeof item.specs === 'object' && !Array.isArray(item.specs) ? item.specs : {};
        const cleanSpecs: Record<string, string> = {};
        for (const [k, v] of Object.entries(rawSpecs)) {
          const ck = cleanScrapedString(k, 160);
          const cv = cleanScrapedString(v, 500);
          if (ck && cv && !ck.startsWith('__')) cleanSpecs[ck] = cv;
        }
        return {
          id: cleanScrapedString(item.id, 140),
          source_site: cleanScrapedString(item.source_site, 60),
          source_domain: cleanScrapedString(item.source_domain, 160),
          source_url: cleanScrapedString(item.source_url, 1500),
          source_product_id: item.source_product_id ? cleanScrapedString(item.source_product_id, 160) : null,
          sku: item.sku ? cleanScrapedString(item.sku, 140) : null,
          model_name: item.model_name ? cleanScrapedString(item.model_name, 200) : null,
          name_ar: cleanScrapedString(item.name_ar || item.name_en, 350) || 'منتج مسحوب',
          name_en: cleanScrapedString(item.name_en || item.name_ar, 350) || 'Scraped Product',
          brand: cleanScrapedString(item.brand, 140) || 'Generic',
          source_category: cleanScrapedString(item.source_category, 500),
          source_categories: Array.isArray(item.source_categories) ? item.source_categories.map((c: any) => cleanScrapedString(c, 160)).filter(Boolean).slice(0, 20) : [],
          suggested_category: cleanScrapedString(item.suggested_category, 80) || 'accessories',
          source_price: item.source_price != null && Number.isFinite(Number(item.source_price)) ? Number(item.source_price) : null,
          source_currency: cleanScrapedString(item.source_currency, 16) || 'EGP',
          source_in_stock: item.source_in_stock !== false,
          images,
          description_ar: cleanScrapedString(item.description_ar, 8000),
          description_en: cleanScrapedString(item.description_en, 8000),
          features: cleanFeatures,
          specs: cleanSpecs,
          variants: Array.isArray(item.variants) ? item.variants.slice(0, 40) : [],
          extra_data: item.extra_data && typeof item.extra_data === 'object' ? item.extra_data : {},
          status: matchId ? 'already_in_store' : 'pending',
          matched_product_id: matchId
        };
      }).filter(r => r.id && r.source_url && r.source_site);

      if (!payload.length) continue;
      try {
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
          [JSON.stringify(payload)]
        );
        inserted += payload.length;
      } catch (err) {
        console.error('❌ bulkUpsertScrapedProducts chunk error:', err);
        errors += payload.length;
      }
    }
    return { inserted, matched, errors };
  },

  async refreshScrapedStoreMatches(): Promise<{ checked: number; matched: number }> {
    await ensureScrapedCatalogSchema();
    const [storeRows, scrapedRows] = await Promise.all([
      sql`SELECT id, name_ar, name_en, brand, specs FROM products;`,
      sql`SELECT id, sku, model_name, name_ar, name_en, brand, status FROM scraped_products WHERE status IN ('pending', 'already_in_store');`
    ]);
    const candidates = buildStoreMatchIndex(storeRows as any[]);
    const updates: { id: string; matched_product_id: string | null; status: string }[] = [];
    let matchedCount = 0;
    for (const row of scrapedRows as any[]) {
      const mId = findBestStoreMatch(row, candidates);
      if (mId) matchedCount++;
      updates.push({
        id: String(row.id),
        matched_product_id: mId,
        status: mId ? 'already_in_store' : 'pending'
      });
    }
    const chunkSize = 200;
    for (let i = 0; i < updates.length; i += chunkSize) {
      const chunk = updates.slice(i, i + chunkSize);
      await sql.query(
        `UPDATE scraped_products sp
         SET matched_product_id = r.matched_product_id,
             status = r.status,
             updated_at = NOW()
         FROM jsonb_to_recordset($1::jsonb) AS r(id VARCHAR(140), matched_product_id VARCHAR(100), status VARCHAR(32))
         WHERE sp.id = r.id;`,
        [JSON.stringify(chunk)]
      );
    }
    return { checked: updates.length, matched: matchedCount };
  },

  async approveScrapedProduct(
    scrapedId: string,
    payload: {
      name_ar?: string;
      name_en?: string;
      brand?: string;
      category?: string;
      price: number;
      original_price?: number | null;
      cost_price?: number | null;
      stock?: number;
      warranty_months?: number;
      condition?: string;
      is_active?: boolean;
      is_featured?: boolean;
      images?: string[];
      description_ar?: string;
      description_en?: string;
      features?: string[];
      specs?: Record<string, string>;
    },
    actor?: { id?: string; name?: string }
  ): Promise<{ success: boolean; product?: Product; error?: string }> {
    try {
      await ensureScrapedCatalogSchema();
      const rows = await sql.query(
        `SELECT ${SCRAPED_PRODUCT_SELECT_COLUMNS} FROM scraped_products WHERE id = $1 LIMIT 1;`,
        [cleanScrapedString(scrapedId, 140)]
      );
      const row = (rows as any[])[0];
      if (!row) return { success: false, error: 'المنتج المسحوب غير موجود.' };

      const scraped = mapRowToScrapedProduct(row);
      const price = Number(payload?.price);
      const isActive = payload?.is_active !== false;
      if (!Number.isFinite(price) || price < 0 || (isActive && price <= 0)) {
        return { success: false, error: 'حدد سعر بيع صحيحًا أكبر من صفر لتفعيل المنتج في المتجر.' };
      }

      const nameAr = cleanScrapedString(payload?.name_ar || scraped.name_ar || scraped.name_en, 255);
      const nameEn = cleanScrapedString(payload?.name_en || scraped.name_en || nameAr, 255);
      const brand = cleanScrapedString(payload?.brand || scraped.brand || 'Generic', 100);
      const category = cleanScrapedString(payload?.category || scraped.suggested_category || 'accessories', 50);
      if (!nameAr) return { success: false, error: 'اسم المنتج مطلوب.' };

      const stockQty = Math.max(0, Math.floor(Number(payload?.stock ?? 5) || 0));
      const warrantyMonths = Math.max(0, Math.floor(Number(payload?.warranty_months ?? 12) || 0));
      const oldPriceRaw = payload?.original_price != null && Number(payload.original_price) > price ? Number(payload.original_price) : null;
      const costPriceRaw = payload?.cost_price != null && Number.isFinite(Number(payload.cost_price)) && Number(payload.cost_price) >= 0 ? Number(payload.cost_price) : 0;
      const condition = (['brand_new', 'mint', 'used_good', 'unknown'].includes(String(payload?.condition || ''))
        ? payload.condition
        : 'brand_new') as Product['condition'];

      const selectedImages = sanitizeCatalogImages(Array.isArray(payload?.images) && payload.images.length > 0 ? payload.images : scraped.images);
      const finalImages = selectedImages.length > 0 ? selectedImages : ['/product-placeholder.svg'];

      const cleanFeatures = Array.isArray(payload?.features)
        ? payload.features.map(f => cleanScrapedString(f, 800)).filter(Boolean)
        : scraped.features;
      const inputSpecs = payload?.specs && typeof payload.specs === 'object' && !Array.isArray(payload.specs) ? payload.specs : scraped.specs;
      const publicSpecs: Record<string, string> = {};
      for (const [k, v] of Object.entries(inputSpecs || {})) {
        const ck = cleanScrapedString(k, 160);
        const cv = cleanScrapedString(v, 500);
        if (ck && cv && !ck.startsWith('__')) publicSpecs[ck] = cv;
      }

      const colors = (scraped.variants || [])
        .map(v => v?.color || v?.title)
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .slice(0, 12)
        .map(c => ({ name_ar: c.trim(), name_en: c.trim(), hex: '#334155' }));

      const productId = `prod-scr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      const descriptionAr = cleanScrapedString(payload?.description_ar ?? scraped.description_ar, 6000);
      const descriptionEn = cleanScrapedString(payload?.description_en ?? scraped.description_en, 6000);

      const newProduct: Product = {
        id: productId,
        sku: scraped.sku || productId.toUpperCase(),
        model_name: scraped.model_name || scraped.sku,
        catalog_status: 'verified',
        image_is_illustrative: false,
        data_sources: [{ url: scraped.source_url, title: scraped.source_domain }],
        name_ar: nameAr,
        name_en: nameEn,
        brand,
        category: category as CategoryKey,
        condition,
        available_colors: colors,
        price,
        original_price: oldPriceRaw || undefined,
        cost_price: costPriceRaw,
        stock: stockQty,
        recorded_stock: stockQty,
        recorded_images: finalImages,
        in_stock: isActive && stockQty > 0 && price > 0,
        is_active: isActive,
        is_featured: Boolean(payload?.is_featured),
        images: finalImages,
        description_ar: descriptionAr || nameAr,
        description_en: descriptionEn || nameEn,
        specs: publicSpecs,
        quick_specs: publicSpecs,
        about_item: cleanFeatures,
        feature_banners: Array.isArray(scraped.extra_data?.feature_banners) ? scraped.extra_data.feature_banners : undefined,
        warranty_months: warrantyMonths,
        rating: 0,
        reviews_count: 0,
        created_at: new Date().toISOString().split('T')[0]
      };

      const productDataBlob = {
        ...newProduct,
        cost_price: undefined,
        specs: undefined,
        images: undefined
      };
      const specsColumn = {
        ...publicSpecs,
        __product_data: productDataBlob
      };

      await sql`
        INSERT INTO products (
          id, name_ar, name_en, category, brand, price, old_price, cost_price,
          stock_quantity, is_active, is_featured, is_preowned, battery_health,
          warranty, colors, storage_options, images, specs
        )
        VALUES (
          ${productId},
          ${nameAr},
          ${nameEn},
          ${category},
          ${brand},
          ${price},
          ${oldPriceRaw},
          ${costPriceRaw},
          ${stockQty},
          ${isActive},
          ${Boolean(payload?.is_featured)},
          ${condition === 'mint' || condition === 'used_good'},
          ${null},
          ${warrantyMonths > 0 ? `${warrantyMonths} شهور` : null},
          ${JSON.stringify(colors)}::jsonb,
          ${'[]'}::jsonb,
          ${JSON.stringify(finalImages)}::jsonb,
          ${JSON.stringify(specsColumn)}::jsonb
        );
      `;
      invalidateServerCatalogCache();

      await sql`
        UPDATE scraped_products
        SET status = 'approved',
            approved_product_id = ${productId},
            matched_product_id = ${productId},
            approved_at = NOW(),
            approved_by = ${actor?.id || null},
            updated_at = NOW()
        WHERE id = ${scraped.id};
      `;

      await logAudit({
        actorId: actor?.id,
        actorName: actor?.name,
        action: 'SCRAPED_PRODUCT_APPROVED',
        entity: 'product',
        entityId: productId,
        after: {
          scrapedId: scraped.id,
          source_site: scraped.source_site,
          source_url: scraped.source_url,
          price,
          images_count: finalImages.length
        }
      });

      return { success: true, product: newProduct };
    } catch (error: any) {
      console.error('❌ approveScrapedProduct error:', error);
      return { success: false, error: error?.message || 'تعذر اعتماد المنتج وإضافته للمتجر.' };
    }
  },

  async syncScrapedToExistingProduct(
    scrapedId: string,
    targetProductId: string,
    options?: { mode?: 'replace_images' | 'merge_images'; syncSpecs?: boolean; syncFeatures?: boolean; syncDescription?: boolean },
    actor?: { id?: string; name?: string }
  ): Promise<{ success: boolean; imagesCount?: number; error?: string }> {
    try {
      await ensureScrapedCatalogSchema();
      const [sRows, pRows] = await Promise.all([
        sql.query(`SELECT ${SCRAPED_PRODUCT_SELECT_COLUMNS} FROM scraped_products WHERE id = $1 LIMIT 1;`, [cleanScrapedString(scrapedId, 140)]),
        sql.query(`SELECT ${PRODUCT_SELECT_COLUMNS} FROM products WHERE id = $1 LIMIT 1;`, [cleanScrapedString(targetProductId, 100)])
      ]);
      const sRow = (sRows as any[])[0];
      const pRow = (pRows as any[])[0];
      if (!sRow) return { success: false, error: 'المنتج المسحوب غير موجود.' };
      if (!pRow) return { success: false, error: 'المنتج المستهدف غير موجود في متجر جو ستور.' };

      const scraped = mapRowToScrapedProduct(sRow);
      const existing = mapRowToProduct(pRow);
      const mode = options?.mode || 'merge_images';

      let nextImages: string[] = [];
      if (mode === 'replace_images') {
        nextImages = sanitizeCatalogImages(scraped.images);
      } else {
        const currentValid = (existing.recorded_images || existing.images || []).filter(u => u && u !== '/product-placeholder.svg');
        nextImages = sanitizeCatalogImages([...currentValid, ...scraped.images]);
      }
      if (!nextImages.length) nextImages = existing.images;

      const nextSpecs = options?.syncSpecs !== false
        ? { ...scraped.specs, ...existing.specs }
        : { ...existing.specs };
      const existingData = pRow.specs?.__product_data && typeof pRow.specs.__product_data === 'object' ? pRow.specs.__product_data : {};
      const nextFeatures = options?.syncFeatures !== false && scraped.features.length
        ? (existing.about_item?.length ? Array.from(new Set([...existing.about_item, ...scraped.features])) : scraped.features)
        : existing.about_item;
      const nextSources = Array.isArray(existing.data_sources) ? [...existing.data_sources] : [];
      if (!nextSources.some(src => src.url === scraped.source_url)) {
        nextSources.push({ url: scraped.source_url, title: scraped.source_domain });
      }

      const nextProductData = {
        ...existingData,
        recorded_images: nextImages,
        about_item: nextFeatures,
        quick_specs: Object.keys(nextSpecs).length ? nextSpecs : existingData.quick_specs,
        data_sources: nextSources,
        ...(options?.syncDescription && scraped.description_ar ? { description_ar: scraped.description_ar } : {}),
        ...(options?.syncDescription && scraped.description_en ? { description_en: scraped.description_en } : {})
      };
      const specsPayload = { ...nextSpecs, __product_data: nextProductData };

      await sql`
        UPDATE products
        SET images = ${JSON.stringify(nextImages)}::jsonb,
            specs = ${JSON.stringify(specsPayload)}::jsonb,
            updated_at = NOW()
        WHERE id = ${existing.id};
      `;
      invalidateServerCatalogCache();

      await sql`
        UPDATE scraped_products
        SET matched_product_id = ${existing.id},
            status = CASE WHEN status = 'approved' THEN 'approved' ELSE 'already_in_store' END,
            updated_at = NOW()
        WHERE id = ${scraped.id};
      `;

      await logAudit({
        actorId: actor?.id,
        actorName: actor?.name,
        action: 'SCRAPED_DATA_SYNCED_TO_PRODUCT',
        entity: 'product',
        entityId: existing.id,
        after: { scrapedId: scraped.id, mode, images_count: nextImages.length }
      });

      return { success: true, imagesCount: nextImages.length };
    } catch (error: any) {
      console.error('❌ syncScrapedToExistingProduct error:', error);
      return { success: false, error: error?.message || 'تعذر مزامنة الصور والتفاصيل مع المنتج.' };
    }
  },

  async updateScrapedProductStatus(
    scrapedId: string,
    status: 'pending' | 'ignored' | 'already_in_store',
    actor?: { id?: string; name?: string }
  ): Promise<{ success: boolean; error?: string }> {
    try {
      await ensureScrapedCatalogSchema();
      if (!['pending', 'ignored', 'already_in_store'].includes(status)) {
        return { success: false, error: 'حالة غير صالحة.' };
      }
      const cleanId = cleanScrapedString(scrapedId, 140);
      await sql`
        UPDATE scraped_products
        SET status = ${status}, updated_at = NOW()
        WHERE id = ${cleanId};
      `;
      if (actor) {
        await logAudit({
          actorId: actor.id,
          actorName: actor.name,
          action: 'SCRAPED_STATUS_CHANGED',
          entity: 'scraped_product',
          entityId: cleanId,
          after: { status }
        });
      }
      return { success: true };
    } catch (error: any) {
      return { success: false, error: error?.message || 'تعذر تحديث الحالة.' };
    }
  }
};
