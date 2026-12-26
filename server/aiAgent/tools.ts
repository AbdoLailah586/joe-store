import { randomBytes } from 'node:crypto';
import type { AiAgentConfig } from './config.js';
import { normalizeDigitsPhone } from './config.js';
import { isWebSearchQueryAllowed } from './guardrails.js';
import { getCrmJwt, resolveAgentCrm, sendCrmTextWithCache } from './engine.js';
import { calculateServerShippingFee, matchEgyptianGovernorate, resolveDepositSettings, validateAndComputeCouponDiscount } from '../pricing.js';
import { fetchWithTimeout, recordOperationalAlert } from '../monitoring.js';
import { getJoeStoreSearchEngine } from '../../src/utils/nlpSearch/index.js';
import { egyptianGovernorates, findAddressGovernorate } from '../../src/data/governorates.js';
import { normalizePhone } from '../../src/utils/deliveryAddress.js';

export interface ToolExecutionContext {
  sql: any;
  settings: any;
  cfg: AiAgentConfig;
  conversationId: string;
  channel: 'whatsapp' | 'simulator';
  contactJid: string;
  phone: string;
  customerName: string;
  groundedPrices: Set<number>;
  allowCustomerLookup?: boolean;
  webSearchCalls?: number;
  onHandoff?: (reason: string, summary: string) => void;
  onCartCreated?: (token: string, url: string) => void;
  onGovernorateDetected?: (gov: string) => void;
}

export const AI_TOOL_DEFINITIONS = [
  {
    type: 'function',
    function: {
      name: 'search_products',
      description: 'ابحث في قاعدة البيانات الحية لمتجر جو ستور عن المنتجات (بيدعم عربي، عامي مصري، فرانكو، إنجليزي، ماركات، وأخطاء إملائية) مع فلاتر السعر والتوفر والترتيب.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'اسم المنتج أو النوع أو الماركة (مثل: سماعة بلوتوث، oraimo، ساعة ذكية، شاحن anker، كفر ايفون 15).' },
          category: { type: 'string', description: 'تصنيف اختياري مثل headsets (إيربودز/لاسلكية), headphones (سماعات رأس), wired_earphones (سلكية), smartwatches, chargers, cables, powerbanks, cases_protection, speakers. مهم جداً: لو العميل سأل بشكل عام عن "سماعة" أو "سماعات" بدون تحديد نوع، اترك category فارغاً تماماً!' },
          min_price: { type: 'number', description: 'أقل سعر بالجنيه المصري' },
          max_price: { type: 'number', description: 'أعلى سعر بالجنيه المصري' },
          in_stock_only: { type: 'boolean', description: 'اعرض المتاح فقط (الافتراضي false عشان تعرف لو الصنف خلصان)' },
          sort: { type: 'string', enum: ['relevance', 'cheapest', 'highest', 'best_value'], description: 'ترتيب النتائج' },
          limit: { type: 'number', description: 'عدد النتائج من 1 إلى 8 (الافتراضي 5)' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_product_details',
      description: 'اجلب كل تفاصيل منتج معين من قاعدة البيانات الحية: السعر الحالي، السعر القديم، المخزون، الألوان، المساحات، الضمان، الوصف، والمواصفات.',
      parameters: {
        type: 'object',
        properties: {
          product_id: { type: 'string', description: 'معرف المنتج ID' },
        },
        required: ['product_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'find_alternatives_and_complements',
      description: 'اقترح منتجات بديلة (أرخص / أغلى / مشابهة في نفس الفئة) أو منتجات مكملة (Cross-sell) لمنتج معين من قاعدة البيانات.',
      parameters: {
        type: 'object',
        properties: {
          product_id: { type: 'string', description: 'معرف المنتج المرجعي' },
          relation: { type: 'string', enum: ['cheaper', 'better', 'similar', 'complements', 'all'], description: 'نوع الاقتراح المطلوب' },
        },
        required: ['product_id'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_shipping_info',
      description: 'احسب سعر الشحن الحقيقي من قاعدة البيانات لأي محافظة أو مدينة في مصر وحد الشحن المجاني.',
      parameters: {
        type: 'object',
        properties: {
          governorate: { type: 'string', description: 'اسم المحافظة بالعربي أو الإنجليزي (مثل أسيوط، القاهرة، الإسكندرية)' },
          city: { type: 'string', description: 'المدينة أو الحي (اختياري)' },
          subtotal: { type: 'number', description: 'إجمالي الطلب بالجنيه لحساب لو الشحن مجاني' },
        },
        required: ['governorate'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_store_policies_and_payment',
      description: 'احصل على طرق الدفع الحقيقية، قواعد العربون، الكوبونات المسموح بيها، عنوان المحل، ساعات العمل، وسياسات الضمان/الاسترجاع.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_customer_context_and_orders',
      description: 'احصل على بيانات العميل الحالية (اسمه، نقاط الولاء، السلة النشطة، وآخر طلباته وحالة الشحن) بشرط تطابق رقم الواتساب.',
      parameters: {
        type: 'object',
        properties: {},
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'create_cart_link',
      description: 'أنشئ رابط سلة جاهز ومباشر على موقع جو ستور يحتوي على المنتجات اللي العميل أكد عاوز يشتريها (الأسعار والشحن والخصم تتحسب من السيرفر 100%).',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                product_id: { type: 'string' },
                quantity: { type: 'number' },
                color: { type: 'string' },
                storage: { type: 'string' },
              },
              required: ['product_id', 'quantity'],
            },
          },
          governorate: { type: 'string', description: 'المحافظة لحساب الشحن التقريبي' },
          coupon_code: { type: 'string', description: 'كوبون مسموح به فقط (اختياري)' },
        },
        required: ['items'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'record_stock_request',
      description: 'سجل فوراً طلب العميل على أي منتج خلصان (stock=0) أو غير موجود في الكتالوج، وابعت رسالة تنبيه حقيقية على واتساب للإدارة وصاحب المحل إن المنتج ناقص وحد سأل عليه.',
      parameters: {
        type: 'object',
        properties: {
          product_id: { type: 'string', description: 'معرف المنتج إن كان موجوداً وخلصان' },
          requested_query: { type: 'string', description: 'اسم المنتج أو الوصف اللي العميل سأل عليه' },
          status_type: { type: 'string', enum: ['out_of_stock', 'not_in_catalog'], description: 'هل المنتج موجود لكن خلصان أم غير موجود أصلاً في الكتالوج' },
        },
        required: ['requested_query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'request_human_handoff',
      description: 'حوّل المحادثة فوراً لفريق خدمة العملاء البشري وأوقف الإجنت عن الرد على الشات ده (للشكاوى، إيصالات التحويل، المرتجعات، طلب بني آدم، أو التفاوض خارج الصلاحية).',
      parameters: {
        type: 'object',
        properties: {
          reason: { type: 'string', description: 'سبب التحويل باختصار' },
          summary: { type: 'string', description: 'ملخص المحادثة للموظف البشري' },
          receipt_details: { type: 'string', description: 'تفاصيل إيصال التحويل إن وجدت' },
        },
        required: ['reason', 'summary'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_search_product_specs',
      description: 'ابحث على الإنترنت فقط عن المواصفات التقنية لمنتج غير موجودة في قاعدة البيانات (مثل: هل الساعة موديل كذا وتر بروف؟ إيه نوع البطارية؟). ممنوع نهائياً استخدامه للسعر أو الضمان أو الشحن أو التوفر!',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'استعلام مواصفات تقنية باللغة الإنجليزية أو العربية بدون ذكر سعر/شحن/ضمان/متجر' },
        },
        required: ['query'],
      },
    },
  },
];

function recordPrices(ctx: ToolExecutionContext, values: Array<number | null | undefined>) {
  for (const v of values) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) ctx.groundedPrices.add(Math.round(n));
  }
}

function buildProductUrl(cfg: AiAgentConfig, id: string): string {
  return `${cfg.store_public_url}/product/${encodeURIComponent(id)}`;
}

function compactProductRow(row: any, cfg: AiAgentConfig, ctx: ToolExecutionContext) {
  const price = Math.round(Number(row.price || 0));
  const oldPrice = row.old_price ? Math.round(Number(row.old_price)) : null;
  const stock = Number(row.stock_quantity || 0);
  recordPrices(ctx, [price, oldPrice]);
  const colors = Array.isArray(row.colors)
    ? row.colors.map((c: any) => (typeof c === 'string' ? c : c?.name_ar || c?.name_en || '')).filter(Boolean)
    : [];
  const storages = Array.isArray(row.storage_options) ? row.storage_options.filter(Boolean) : [];
  return {
    id: row.id,
    name_ar: row.name_ar,
    name_en: row.name_en,
    brand: row.brand,
    category: row.category,
    price_egp: price,
    old_price_egp: oldPrice,
    in_stock: stock > 0,
    stock_quantity: stock,
    warranty: row.warranty || 'حسب سياسة المتجر',
    condition: row.is_preowned ? 'مستعمل/فرز أول' : 'جديد',
    colors,
    storage_options: storages,
    url: buildProductUrl(cfg, row.id),
  };
}

// Bounded TTL caches so serverless warm isolates reuse catalog & Tavily results cleanly
const CATALOG_CACHE_TTL_MS = 5 * 60_000;
let catalogCache: { rows: any[]; mapped: any[]; expiresAt: number } | null = null;
const TAVILY_CACHE_TTL_MS = 30 * 60_000;
const TAVILY_CACHE_MAX = 100;
const tavilyCache = new Map<string, { value: Record<string, any>; expiresAt: number }>();

function mapRowToSearchProduct(row: any): any {
  const descAr = typeof row?.desc_ar_json === 'string'
    ? row.desc_ar_json
    : (typeof row?.specs?.__product_data?.description_ar === 'string' ? row.specs.__product_data.description_ar : '');
  return {
    id: row.id,
    name_ar: row.name_ar || '',
    name_en: row.name_en || '',
    category: row.category || 'accessories',
    brand: row.brand || '',
    price: Number(row.price || 0),
    original_price: row.old_price ? Number(row.old_price) : undefined,
    stock: Number(row.stock_quantity || 0),
    in_stock: Number(row.stock_quantity || 0) > 0,
    warranty: row.warranty || '',
    is_featured: Boolean(row.is_featured),
    condition: row.is_preowned ? 'used' : 'new',
    description_ar: descAr,
    description_en: '',
    specs: {},
    specs_en: {},
    images: [],
    storage: Array.isArray(row.storage_options) && row.storage_options[0] ? String(row.storage_options[0]) : '',
  };
}

async function fetchActiveCatalogCached(sql: any): Promise<{ rows: any[]; mapped: any[] }> {
  const now = Date.now();
  if (catalogCache && catalogCache.expiresAt > now) {
    return catalogCache;
  }
  const rows = await sql`
    SELECT
      id, name_ar, name_en, category, brand,
      price, old_price, stock_quantity, is_active, is_featured, is_preowned,
      warranty, colors, storage_options,
      (specs->'__product_data'->'description_ar') AS desc_ar_json
    FROM products
    WHERE is_active = true
    ORDER BY is_featured DESC, stock_quantity DESC, price ASC
  `;
  const mapped = rows.map(mapRowToSearchProduct);
  catalogCache = { rows, mapped, expiresAt: now + CATALOG_CACHE_TTL_MS };
  return catalogCache;
}

function sanitizeAlertText(raw: string, maxLen = 200): string {
  return String(raw || '')
    .replace(/https?:\/\/\S+/gi, '[link]')
    .replace(/www\.\S+/gi, '[link]')
    .replace(/[*_~`#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function optionMatches(options: any, candidate: string): string | null {
  if (!Array.isArray(options) || !options.length) return candidate.slice(0, 60);
  const norm = candidate.trim().toLowerCase();
  for (const opt of options) {
    const label = typeof opt === 'string'
      ? opt.trim()
      : String(opt?.name_ar || opt?.name_en || opt?.label || opt?.value || '').trim();
    if (!label) continue;
    if (
      label.toLowerCase() === norm ||
      (typeof opt === 'object' && opt?.name_en && String(opt.name_en).trim().toLowerCase() === norm) ||
      (typeof opt === 'object' && opt?.name_ar && String(opt.name_ar).trim().toLowerCase() === norm)
    ) {
      return label.slice(0, 60);
    }
  }
  return null;
}

const COMPLEMENT_MAP: Record<string, string[]> = {
  headsets: ['cables', 'cases_protection', 'powerbanks'],
  headphones: ['cables', 'adapters', 'cases_protection'],
  smartwatches: ['straps_bands', 'chargers', 'screen_protectors'],
  cases_protection: ['screen_protectors', 'chargers', 'cables', 'holders_stands'],
  chargers: ['cables', 'powerbanks', 'car_chargers'],
  cables: ['chargers', 'powerbanks', 'adapters'],
  powerbanks: ['cables', 'chargers'],
  photography_mics: ['holders_stands', 'fans_lighting', 'adapters'],
  feature_phones: ['chargers', 'wired_earphones', 'memory_storage'],
  speakers: ['cables', 'chargers'],
};

export async function executeAgentTool(
  name: string,
  rawArgs: any,
  ctx: ToolExecutionContext
): Promise<Record<string, any>> {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  if (name === 'search_products') {
    const query = String(args.query || '')
      .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
      .trim()
      .slice(0, 200);
    const categoryFilter = String(args.category || '').trim().toLowerCase();
    const rawMin = args.min_price;
    const rawMax = args.max_price;
    const minPrice = rawMin !== null && rawMin !== undefined && String(rawMin).trim() !== '' && Number.isFinite(Number(rawMin))
      ? Number(rawMin)
      : null;
    const maxPrice = rawMax !== null && rawMax !== undefined && String(rawMax).trim() !== '' && Number.isFinite(Number(rawMax))
      ? Number(rawMax)
      : null;
    const inStockOnly = Boolean(args.in_stock_only);
    const sort = String(args.sort || 'relevance');
    const limit = Math.min(8, Math.max(1, Math.round(Number(args.limit) || 5)));

    const { rows, mapped } = await fetchActiveCatalogCached(ctx.sql);

    // 1. Pre-filter structured constraints across ALL active rows BEFORE topK ranking
    let poolRows: any[] = rows;
    if (categoryFilter && categoryFilter !== 'all') {
      poolRows = poolRows.filter((r: any) => String(r.category || '').toLowerCase() === categoryFilter);
    }
    if (minPrice !== null) {
      poolRows = poolRows.filter((r: any) => Number(r.price) >= minPrice);
    }
    if (maxPrice !== null) {
      poolRows = poolRows.filter((r: any) => Number(r.price) <= maxPrice);
    }
    if (inStockOnly) {
      poolRows = poolRows.filter((r: any) => Number(r.stock_quantity || 0) > 0);
    }
    const allowedIds = new Set(poolRows.map((r: any) => r.id));
    let candidateRows: any[] = poolRows;

    // Extract an explicit exact price embedded in query (e.g. "سماعة 1290") as fallback helper
    const embeddedPriceMatch = query.match(/\b(\d{2,6})\b/);
    const embeddedPrice = embeddedPriceMatch ? Math.round(Number(embeddedPriceMatch[1])) : null;
    const queryWithoutPrice = embeddedPrice
      ? query.replace(/\b\d{2,6}\b/g, ' ').replace(/\s+/g, ' ').trim()
      : query;

    if (query) {
      // Reuse the cached NLP engine backed by the stable `mapped` array ref (hits WeakMap cache!)
      const engine = getJoeStoreSearchEngine(mapped);
      const runNlp = (q: string) => {
        const res = engine.search(q, { topK: Math.max(mapped.length, 100) });
        const scoreById = new Map<string, number>();
        res.results.forEach((item: any, idx: number) => {
          const id = item.product?.id || item.id;
          if (allowedIds.has(id)) scoreById.set(id, 10000 - idx);
        });
        return scoreById;
      };
      try {
        let scoreById = runNlp(query);
        if (scoreById.size === 0 && queryWithoutPrice && queryWithoutPrice !== query) {
          scoreById = runNlp(queryWithoutPrice);
        }
        if (scoreById.size > 0) {
          candidateRows = poolRows
            .filter((r: any) => scoreById.has(r.id))
            .sort((a: any, b: any) => (scoreById.get(b.id) || 0) - (scoreById.get(a.id) || 0));
          // If customer included an exact price in the text query (e.g., "سماعة 1290"), prioritize exact price hits
          if (embeddedPrice && minPrice === null && maxPrice === null) {
            const exactHits = candidateRows.filter((r: any) => Math.abs(Math.round(Number(r.price)) - embeddedPrice) <= 2);
            if (exactHits.length > 0) candidateRows = exactHits;
          }
        } else if (embeddedPrice && minPrice === null && maxPrice === null) {
          candidateRows = poolRows.filter((r: any) => Math.abs(Math.round(Number(r.price)) - embeddedPrice) <= 2);
        } else {
          const tokens = (queryWithoutPrice || query).toLowerCase().split(/\s+/).filter(t => t.length >= 2);
          candidateRows = poolRows.filter((r: any) => {
            const hay = `${r.name_ar} ${r.name_en} ${r.brand} ${r.category} ${r.id}`.toLowerCase();
            return tokens.every(t => hay.includes(t));
          });
        }
      } catch {
        const qLower = (queryWithoutPrice || query).toLowerCase();
        candidateRows = poolRows.filter((r: any) =>
          `${r.name_ar} ${r.name_en} ${r.brand} ${r.category}`.toLowerCase().includes(qLower)
        );
      }
    }

    // 2. For broad "سماعات / سماعة" queries, always return combined price stats across ALL 3 audio categories
    // (headsets + headphones + wired_earphones) so even if caller passed a narrow category, full store range is visible!
    let priceRangeStats: Record<string, any> | undefined;
    const isBroadAudioQuery = /^(?:سماعه|سماعة|سماعات|سماعات بلوتوث|earbuds?|headphones?|headsets?)$/i.test(queryWithoutPrice || query);
    const statsRows = isBroadAudioQuery
      ? rows.filter((r: any) =>
          ['headsets', 'headphones', 'wired_earphones'].includes(String(r.category || '').toLowerCase())
          && (minPrice === null || Number(r.price) >= minPrice)
          && (maxPrice === null || Number(r.price) <= maxPrice)
          && (!inStockOnly || Number(r.stock_quantity || 0) > 0)
        )
      : candidateRows;

    if (statsRows.length > 0) {
      const sortedByPrice = [...statsRows].sort((a: any, b: any) => Number(a.price) - Number(b.price));
      const cheapest = sortedByPrice[0];
      const priciest = sortedByPrice[sortedByPrice.length - 1];
      const inStockCount = statsRows.filter((r: any) => Number(r.stock_quantity || 0) > 0).length;
      recordPrices(ctx, [Math.round(Number(cheapest.price)), Math.round(Number(priciest.price))]);
      const byCategory: Record<string, { count: number; min_egp: number; max_egp: number }> = {};
      for (const r of statsRows) {
        const c = String(r.category || 'other');
        const p = Math.round(Number(r.price || 0));
        if (!byCategory[c]) {
          byCategory[c] = { count: 0, min_egp: p, max_egp: p };
        }
        byCategory[c].count++;
        if (p < byCategory[c].min_egp) byCategory[c].min_egp = p;
        if (p > byCategory[c].max_egp) byCategory[c].max_egp = p;
        recordPrices(ctx, [byCategory[c].min_egp, byCategory[c].max_egp]);
      }
      priceRangeStats = {
        total_in_range: statsRows.length,
        in_stock_count: inStockCount,
        min_price_egp: Math.round(Number(cheapest.price)),
        max_price_egp: Math.round(Number(priciest.price)),
        cheapest_product: { id: cheapest.id, name_ar: cheapest.name_ar, price_egp: Math.round(Number(cheapest.price)) },
        most_expensive_product: { id: priciest.id, name_ar: priciest.name_ar, price_egp: Math.round(Number(priciest.price)) },
        by_category: byCategory,
      };
    }

    if (sort === 'cheapest') {
      candidateRows = [...candidateRows].sort((a: any, b: any) => Number(a.price) - Number(b.price));
    } else if (sort === 'highest') {
      candidateRows = [...candidateRows].sort((a: any, b: any) => Number(b.price) - Number(a.price));
    } else if (sort === 'best_value') {
      candidateRows = [...candidateRows].sort((a: any, b: any) => {
        const aDisc = a.old_price && Number(a.old_price) > Number(a.price) ? (Number(a.old_price) - Number(a.price)) / Number(a.old_price) : 0;
        const bDisc = b.old_price && Number(b.old_price) > Number(b.price) ? (Number(b.old_price) - Number(b.price)) / Number(b.old_price) : 0;
        return (bDisc * 2 + (b.is_featured ? 1 : 0)) - (aDisc * 2 + (a.is_featured ? 1 : 0)) || Number(a.price) - Number(b.price);
      });
    }

    const totalMatched = candidateRows.length;
    const picked = candidateRows.slice(0, limit).map((r: any) => compactProductRow(r, ctx.cfg, ctx));
    return {
      query,
      total_matched: totalMatched,
      price_range_egp: priceRangeStats,
      results: picked,
      note: totalMatched === 0 ? 'مفيش منتجات مطابقة في قاعدة البيانات. لازم تنادي أداة record_stock_request فوراً لإبلاغ صاحب المحل والإدارة إن العميل سأل على منتج غير متوفر، وبلّغ العميل إنك بعتت لهم بدون تحديد أي موعد للتوفر!' : undefined,
    };
  }

  if (name === 'get_product_details') {
    const productId = String(args.product_id || '').trim();
    if (!productId) return { error: 'product_id مطلوب' };
    const rows = await ctx.sql`
      SELECT
        id, name_ar, name_en, category, brand,
        price, old_price, stock_quantity, is_active, is_featured, is_preowned,
        battery_health, warranty, colors, storage_options,
        (specs->'__product_data'->'description_ar') AS description_ar,
        (specs->'__product_data'->'description_en') AS description_en,
        (specs->'__product_data'->'highlights_ar') AS highlights_ar,
        (specs->'__product_data'->'specs') AS pd_specs
      FROM products
      WHERE id = ${productId}
      LIMIT 1
    `;
    if (!rows.length || !rows[0].is_active) {
      return { found: false, message: 'المنتج غير موجود أو غير متاح حالياً.' };
    }
    const r = rows[0];
    const base = compactProductRow(r, ctx.cfg, ctx);
    return {
      found: true,
      ...base,
      battery_health: r.battery_health || null,
      description_ar: typeof r.description_ar === 'string' ? r.description_ar : '',
      description_en: typeof r.description_en === 'string' ? r.description_en : '',
      highlights_ar: Array.isArray(r.highlights_ar) ? r.highlights_ar.slice(0, 6) : [],
      specs: r.pd_specs && typeof r.pd_specs === 'object' ? r.pd_specs : {},
    };
  }

  if (name === 'find_alternatives_and_complements') {
    const productId = String(args.product_id || '').trim();
    const relation = String(args.relation || 'all');
    const refRows = await ctx.sql`
      SELECT id, category, brand, price, name_ar FROM products WHERE id = ${productId} LIMIT 1
    `;
    if (!refRows.length) return { found: false, message: 'المنتج المرجعي غير موجود.' };
    const ref = refRows[0];
    const refPrice = Number(ref.price || 0);
    recordPrices(ctx, [refPrice]);
    const compCats = COMPLEMENT_MAP[String(ref.category)] || ['cables', 'chargers'];

    const [cheaper, better, similar, complements] = await Promise.all([
      relation === 'cheaper' || relation === 'all'
        ? ctx.sql`
            SELECT id, name_ar, name_en, category, brand, price, old_price, stock_quantity, warranty, colors, storage_options, is_preowned
            FROM products
            WHERE is_active = true AND stock_quantity > 0 AND category = ${ref.category} AND id <> ${ref.id} AND price < ${refPrice}
            ORDER BY price DESC
            LIMIT 3
          `
        : Promise.resolve(null),
      relation === 'better' || relation === 'all'
        ? ctx.sql`
            SELECT id, name_ar, name_en, category, brand, price, old_price, stock_quantity, warranty, colors, storage_options, is_preowned
            FROM products
            WHERE is_active = true AND stock_quantity > 0 AND category = ${ref.category} AND id <> ${ref.id} AND price > ${refPrice}
            ORDER BY price ASC
            LIMIT 3
          `
        : Promise.resolve(null),
      relation === 'similar' || relation === 'all'
        ? ctx.sql`
            SELECT id, name_ar, name_en, category, brand, price, old_price, stock_quantity, warranty, colors, storage_options, is_preowned
            FROM products
            WHERE is_active = true AND stock_quantity > 0 AND category = ${ref.category} AND id <> ${ref.id}
            ORDER BY ABS(price - ${refPrice}) ASC
            LIMIT 3
          `
        : Promise.resolve(null),
      relation === 'complements' || relation === 'all'
        ? ctx.sql`
            SELECT id, name_ar, name_en, category, brand, price, old_price, stock_quantity, warranty, colors, storage_options, is_preowned
            FROM products
            WHERE is_active = true AND stock_quantity > 0 AND category = ANY(${compCats})
            ORDER BY is_featured DESC, stock_quantity DESC
            LIMIT 3
          `
        : Promise.resolve(null),
    ]);

    const out: Record<string, any> = { reference: { id: ref.id, name_ar: ref.name_ar, price_egp: Math.round(refPrice) } };
    if (cheaper) out.cheaper_alternatives = cheaper.map((r: any) => compactProductRow(r, ctx.cfg, ctx));
    if (better) out.better_upgrades = better.map((r: any) => compactProductRow(r, ctx.cfg, ctx));
    if (similar) out.similar_items = similar.map((r: any) => compactProductRow(r, ctx.cfg, ctx));
    if (complements) out.complements = complements.map((r: any) => compactProductRow(r, ctx.cfg, ctx));
    return out;
  }

  if (name === 'get_shipping_info') {
    const govInput = String(args.governorate || '').trim();
    const cityInput = String(args.city || '').trim();
    const subtotal = Number(args.subtotal || 0);
    const matched = matchEgyptianGovernorate(govInput, cityInput);
    if (!matched) {
      return {
        governorate: govInput || cityInput,
        matched: false,
        shipping_fee_egp: null,
        standard_fee_egp: null,
        message: 'لم أتعرف على اسم المحافظة بدقة. اسأل العميل عن المحافظة المصرية بوضوح (مثل القاهرة، الجيزة، الإسكندرية، أسيوط، الدقهلية) ولا تخمّن سعر شحن.',
      };
    }

    const fee = calculateServerShippingFee({
      subtotal: Number.isFinite(subtotal) ? subtotal : 0,
      governorate: matched.name_ar,
      city: cityInput,
      settings: ctx.settings,
    });
    const baseFeeWithoutFree = calculateServerShippingFee({
      subtotal: 0,
      governorate: matched.name_ar,
      city: cityInput,
      settings: ctx.settings,
    });
    const freeEnabled = ctx.settings?.free_shipping_enabled !== false;
    const threshold = Number.isFinite(Number(ctx.settings?.free_shipping_threshold))
      ? Number(ctx.settings.free_shipping_threshold)
      : 2500;
    recordPrices(ctx, freeEnabled ? [fee, baseFeeWithoutFree, threshold] : [fee, baseFeeWithoutFree]);
    ctx.onGovernorateDetected?.(matched.name_ar);
    return {
      governorate: matched.name_ar,
      matched: true,
      shipping_fee_egp: Math.round(fee),
      standard_fee_egp: Math.round(baseFeeWithoutFree),
      free_shipping_enabled: freeEnabled,
      free_shipping_threshold_egp: freeEnabled ? Math.round(threshold) : null,
      free_shipping_note_ar: freeEnabled
        ? `الشحن المجاني مفعّل حالياً للطلبات بقيمة ${Math.round(threshold)} جنيه فأكثر.`
        : 'الشحن المجاني غير مفعّل (معطّل) حالياً على المتجر — تُحتسب مصاريف الشحن دائماً حسب المحافظة مهما كانت قيمة الطلب! تجاهل أي رسائل قديمة تذكر شحن مجاني عند 2500 جنيه.',
      delivery_note: matched.delivery_time_ar || 'موعد التوصيل يؤكد عند تجهيز الطلب',
    };
  }

  if (name === 'get_store_policies_and_payment') {
    const s = ctx.settings || {};
    const deposit = resolveDepositSettings(s);
    const freeThreshold = Number.isFinite(Number(s.free_shipping_threshold)) ? Number(s.free_shipping_threshold) : 2500;
    recordPrices(ctx, [deposit.fixedAmount, deposit.minAmount, freeThreshold]);

    const allowedCodes = new Set(ctx.cfg.allowed_coupon_codes.map(c => c.toUpperCase()));
    const cleanPhone = normalizePhone(ctx.phone);
    const nowMs = Date.now();
    const activeCoupons = (Array.isArray(s.coupons) ? s.coupons : [])
      .filter((c: any) => {
        if (c?.is_active === false) return false;
        if (!allowedCodes.has(String(c?.code || '').toUpperCase())) return false;
        if (c?.expires_at) {
          const expMs = Date.parse(c.expires_at);
          if (Number.isFinite(expMs) && nowMs > expMs) return false;
        }
        if (cleanPhone && Array.isArray(c?.used_by) && c.used_by.some((e: any) => String(e || '').trim() === cleanPhone)) {
          return false;
        }
        return true;
      })
      .map((c: any) => {
        if (c.discount_type !== 'percentage') recordPrices(ctx, [Number(c.discount_value || 0)]);
        if (c.min_order_amount) recordPrices(ctx, [Number(c.min_order_amount)]);
        return {
          code: c.code,
          type: c.discount_type,
          value: c.discount_value,
          min_order_egp: c.min_order_amount || 0,
        };
      });

    const methods = [
      { id: 'cod_no_deposit', label: 'الدفع عند الاستلام بالكامل بدون عربون', available: deposit.allowCod === true },
      { id: 'card', label: 'بطاقة بنكية أونلاين (فيزا / ماستركارد)', available: Boolean(s.payment_gateway_enable_card) },
      { id: 'e_wallet', label: 'محفظة إلكترونية (فودافون كاش / المحافظ الذكية)', available: Boolean(s.payment_gateway_enable_wallet) },
      { id: 'instapay', label: 'إنستاباي (InstaPay)', available: Boolean(s.payment_gateway_enable_instapay) },
    ];

    const availableMethodLabels = methods.filter(m => m.available).map(m => m.label);
    const unavailableMethodLabels = methods.filter(m => !m.available).map(m => m.label);

    const depositSummaryAr = deposit.allowCod === true
      ? 'الدفع عند الاستلام بدون عربون متاح حالياً.'
      : deposit.mode === 'shipping_fee'
        ? 'لا يوجد دفع عند الاستلام بدون عربون. لتأكيد أي طلب: لازم العميل يدفع عربون أونلاين أولاً يساوي قيمة الشحن فقط، ويدفع باقي ثمن المنتجات كاش عند الاستلام (أو يقدر يدفع كامل المبلغ أونلاين).'
        : deposit.mode === 'percentage'
          ? `لا يوجد دفع عند الاستلام بدون عربون. لتأكيد أي طلب: دفع عربون أونلاين بنسبة ${deposit.percentage}% (بحد أدنى ${deposit.minAmount} جنيه) والباقي عند الاستلام، أو الدفع الكامل أونلاين.`
          : `لا يوجد دفع عند الاستلام بدون عربون. لتأكيد أي طلب: دفع عربون أونلاين بمبلغ ${deposit.fixedAmount} جنيه والباقي عند الاستلام، أو الدفع الكامل أونلاين.`;

    return {
      store_name: s.store_name_ar || 'جو ستور (JOE Store)',
      address: s.store_address_ar || '',
      working_hours: s.working_hours_ar || '',
      store_phone: s.store_phone || '',
      maps_url: s.store_maps_url || '',
      payment_methods: methods,
      available_payment_methods_ar: availableMethodLabels,
      unavailable_payment_methods_ar: unavailableMethodLabels,
      payment_explanation_ar: `${depositSummaryAr} طرق الدفع المفعلة حالياً على الموقع فقط: ${availableMethodLabels.join('، ') || 'غير محددة'}. الطرق غير المتاحة حالياً (ممنوع تقول إنها متاحة!): ${unavailableMethodLabels.join('، ') || 'لا يوجد'}.`,
      deposit_policy: {
        mode: deposit.mode,
        fixed_amount_egp: deposit.fixedAmount,
        percentage: deposit.percentage,
        min_amount_egp: deposit.minAmount,
        allow_cod_without_deposit: deposit.allowCod,
      },
      free_shipping_threshold_egp: s.free_shipping_enabled !== false ? freeThreshold : null,
      allowed_coupons: activeCoupons,
      note: 'التزم حرفياً بـ payment_explanation_ar — ممنوع تذكر أي طريقة دفع حالتها available:false (زي الدفع عند الاستلام بدون عربون أو إنستاباي لو غير مفعّل). ممنوع تأكيد دفع أي إيصال تلقائياً، والدفع يتم على الموقع الرسمي فقط.',
    };
  }

  if (name === 'get_customer_context_and_orders') {
    if (ctx.allowCustomerLookup === false) {
      return {
        verified: false,
        orders: [],
        loyalty_points: 0,
        privacy_note: 'حسابك الحالي في المحاكي لا يملك صلاحية عرض بيانات العملاء أو الطلبات.',
      };
    }
    // STRICT ISOLATION: Always scoped ONLY to the verified WhatsApp sender phone (`ctx.phone`).
    const cleanLocal = normalizePhone(ctx.phone);
    const intl = normalizeDigitsPhone(ctx.phone);
    const isVerifiedRealPhone = /^01[0125][0-9]{8}$/.test(cleanLocal) || /^201[0125][0-9]{8}$/.test(intl);
    if (!isVerifiedRealPhone) {
      return {
        verified: false,
        orders: [],
        loyalty_points: 0,
        privacy_note: 'رقم الواتساب غير متوثق كرقم مصري مطابق — لا يمكن عرض أي بيانات طلبات أو حسابات. اطلب من العميل استخدام صفحة تتبع الطلب.',
        tracking_url: `${ctx.cfg.store_public_url}/track-order`,
      };
    }

    const [users, orders] = await Promise.all([
      ctx.sql`
        SELECT id, name, phone, email, created_at
        FROM users
        WHERE phone = ${cleanLocal} OR phone = ${intl} OR phone = ${`+${intl}`}
        LIMIT 1
      `,
      ctx.sql`
        SELECT order_number, status, payment_method, payment_status, subtotal, shipping_fee, discount, total, governorate, courier_name, items, created_at
        FROM orders
        WHERE customer_phone = ${cleanLocal} OR customer_phone = ${intl}
        ORDER BY created_at DESC
        LIMIT 5
      `,
    ]);
    const user = users[0] || null;
    let points = 0;
    if (user?.id) {
      const ptsRows = await ctx.sql`
        SELECT COALESCE(SUM(remaining_points), 0)::int AS pts
        FROM loyalty_points_ledger
        WHERE user_id = ${user.id} AND (expires_at IS NULL OR expires_at > NOW())
      `.catch(() => [{ pts: 0 }]);
      points = Number(ptsRows[0]?.pts || 0);
    }

    orders.forEach((o: any) => recordPrices(ctx, [o.total, o.subtotal, o.shipping_fee, o.discount]));

    return {
      verified: true,
      customer_name: user?.name || ctx.customerName || '',
      is_returning_customer: Boolean(user || orders.length > 0),
      loyalty_points_balance: points,
      recent_orders: orders.map((o: any) => ({
        order_number: o.order_number,
        status: o.status,
        payment_method: o.payment_method,
        payment_status: o.payment_status,
        total_egp: Math.round(Number(o.total || 0)),
        governorate: o.governorate,
        courier_name: o.courier_name || null,
        items_count: Array.isArray(o.items) ? o.items.length : 0,
        created_at: o.created_at,
      })),
      tracking_url: `${ctx.cfg.store_public_url}/track-order`,
    };
  }

  if (name === 'create_cart_link') {
    const requestedItems = Array.isArray(args.items) ? args.items.slice(0, 20) : [];
    if (!requestedItems.length) return { success: false, error: 'السلة فاضية، لازم تبعت منتج واحد على الأقل.' };

    const ids = Array.from(new Set(requestedItems.map((i: any) => String(i?.product_id || '').trim()).filter(Boolean)));
    const dbRows = await ctx.sql`
      SELECT id, name_ar, price, stock_quantity, is_active, colors, storage_options
      FROM products
      WHERE id = ANY(${ids})
    `;
    const byId = new Map<string, any>(dbRows.map((r: any) => [r.id, r]));

    // Aggregate duplicate product_id rows so total requested qty is clamped against real stock
    const warnings: string[] = [];
    const remainingByPid = new Map<string, number>();
    const aggregated = new Map<string, { product_id: string; name_ar: string; quantity: number; unit_price: number; color?: string; storage?: string }>();

    for (const reqItem of requestedItems) {
      const pid = String(reqItem?.product_id || '').trim();
      const row = byId.get(pid);
      if (!row || !row.is_active) {
        warnings.push(`المنتج ${pid} غير متاح وتم تخطيه.`);
        continue;
      }
      const stock = Number(row.stock_quantity || 0);
      if (stock <= 0) {
        warnings.push(`المنتج "${row.name_ar}" خلصان حالياً وتم تخطيه.`);
        continue;
      }
      if (!remainingByPid.has(pid)) remainingByPid.set(pid, stock);
      const avail = remainingByPid.get(pid) || 0;
      if (avail <= 0) {
        warnings.push(`الكمية المتاحة من "${row.name_ar}" (${stock}) تم الوصول إليها بالكامل.`);
        continue;
      }
      const rawQty = Math.max(1, Math.round(Number(reqItem?.quantity) || 1));
      const qty = Math.min(avail, rawQty);
      if (qty < rawQty) {
        warnings.push(`تم ضبط كمية "${row.name_ar}" إلى ${qty} المتاح فقط بالمخزون.`);
      }
      remainingByPid.set(pid, avail - qty);

      let color: string | undefined;
      if (reqItem?.color) {
        const matchedColor = optionMatches(row.colors, String(reqItem.color));
        if (matchedColor) color = matchedColor;
        else warnings.push(`اللون "${String(reqItem.color).slice(0, 40)}" غير مدرج للمنتج "${row.name_ar}" وتم تجاهله.`);
      }
      let storage: string | undefined;
      if (reqItem?.storage) {
        const matchedStorage = optionMatches(row.storage_options, String(reqItem.storage));
        if (matchedStorage) storage = matchedStorage;
        else warnings.push(`المساحة "${String(reqItem.storage).slice(0, 40)}" غير مدرجة للمنتج "${row.name_ar}" وتم تجاهلها.`);
      }

      const key = `${row.id}|${color || ''}|${storage || ''}`;
      const existing = aggregated.get(key);
      if (existing) {
        existing.quantity += qty;
      } else {
        aggregated.set(key, {
          product_id: row.id,
          name_ar: row.name_ar,
          quantity: qty,
          unit_price: Math.round(Number(row.price || 0)),
          ...(color ? { color } : {}),
          ...(storage ? { storage } : {}),
        });
      }
    }

    const validatedItems = Array.from(aggregated.values());
    if (!validatedItems.length) {
      return { success: false, error: warnings.join(' ') || 'مفيش منتجات متاحة حالياً لإنشاء السلة.' };
    }

    const subtotal = validatedItems.reduce((sum, i) => sum + i.unit_price * i.quantity, 0);
    const rawGov = String(args.governorate || '').trim();
    const matchedGov = rawGov ? matchEgyptianGovernorate(rawGov) : null;
    const gov = matchedGov ? matchedGov.name_ar : undefined;
    if (rawGov && !matchedGov) {
      warnings.push(`لم أتعرف على المحافظة "${rawGov.slice(0, 40)}" بدقة، ولم يُحتسب الشحن — اسأل العميل عن المحافظة الصحيحة.`);
    }

    let couponCode: string | undefined;
    let discount = 0;
    if (args.coupon_code) {
      const upper = String(args.coupon_code).trim().toUpperCase();
      if (ctx.cfg.allowed_coupon_codes.includes(upper)) {
        const res = validateAndComputeCouponDiscount({
          subtotal,
          couponCode: upper,
          settings: ctx.settings,
          phone: ctx.phone,
        });
        if (!res.error) {
          discount = res.discount;
          couponCode = res.couponCode;
        } else {
          warnings.push(res.error);
        }
      }
    }

    const shippingFee = gov
      ? calculateServerShippingFee({ subtotal: subtotal - discount, governorate: gov, settings: ctx.settings })
      : null;
    const total = shippingFee !== null ? Math.max(0, subtotal - discount + shippingFee) : Math.max(0, subtotal - discount);

    recordPrices(ctx, [
      ...validatedItems.map(i => i.unit_price),
      subtotal,
      discount,
      shippingFee,
      total,
    ]);

    const token = randomBytes(12).toString('base64url');
    await ctx.sql`
      INSERT INTO ai_agent_cart_links (token, conversation_id, customer_phone, items, coupon_code, governorate, status)
      VALUES (${token}, ${ctx.conversationId}, ${normalizeDigitsPhone(ctx.phone) || null}, ${JSON.stringify(validatedItems.map(i => ({ product_id: i.product_id, quantity: i.quantity, color: i.color, storage: i.storage })))}::jsonb, ${couponCode || null}, ${gov || null}, 'active')
    `;

    const url = `${ctx.cfg.store_public_url}/cart?c=${encodeURIComponent(token)}`;
    ctx.onCartCreated?.(token, url);
    if (gov) ctx.onGovernorateDetected?.(gov);

    return {
      success: true,
      token,
      cart_url: url,
      items: validatedItems,
      subtotal_egp: Math.round(subtotal),
      discount_egp: Math.round(discount),
      coupon_code: couponCode || null,
      shipping_fee_egp: shippingFee !== null ? Math.round(shippingFee) : null,
      total_egp: Math.round(total),
      warnings,
      instruction: 'ابعت للعميل رابط السلة cart_url واطلب منه يفتحه ويراجع السلة ويأكد الطلب ويدفع من الموقع نفسه.',
    };
  }

  if (name === 'record_stock_request') {
    const query = sanitizeAlertText(args.requested_query, 240);
    if (!query) return { ok: false, error: 'requested_query مطلوب' };
    const normQuery = query.toLowerCase().replace(/[\s،,.;!?؟-]+/g, ' ').trim();
    const productId = args.product_id ? String(args.product_id).trim().slice(0, 120) : null;

    // Run independent DB checks in parallel
    const [pRows, recent, convAlertCount] = await Promise.all([
      productId
        ? ctx.sql`SELECT name_ar, stock_quantity, is_active FROM products WHERE id = ${productId} LIMIT 1`.catch(() => [])
        : Promise.resolve([]),
      ctx.sql`
        SELECT id FROM ai_agent_stock_requests
        WHERE conversation_id = ${ctx.conversationId}
          AND (
            (${productId}::text IS NOT NULL AND product_id = ${productId})
            OR REGEXP_REPLACE(LOWER(requested_query), '\s+', ' ', 'g') = ${normQuery}
          )
          AND created_at >= NOW() - INTERVAL '1 hour'
        LIMIT 1
      `.catch(() => []),
      ctx.sql`
        SELECT COUNT(*)::int AS cnt FROM ai_agent_stock_requests
        WHERE conversation_id = ${ctx.conversationId}
          AND created_at >= NOW() - INTERVAL '1 hour'
      `.catch(() => [{ cnt: 0 }]),
    ]);

    const pRow = pRows[0];
    if (pRow && pRow.is_active && Number(pRow.stock_quantity || 0) > 0) {
      return {
        ok: false,
        in_stock: true,
        stock_quantity: Number(pRow.stock_quantity),
        product_name: pRow.name_ar,
        message: 'المنتج متاح فعلياً في المخزون — لا تسجل طلب نقص، اعرضه للعميل مباشرة!',
      };
    }

    const isOutOfStock = args.status_type === 'out_of_stock' || Boolean(productId);
    const productName = sanitizeAlertText(pRow?.name_ar || '', 160);

    if (recent.length > 0) {
      return {
        ok: true,
        id: recent[0].id,
        already_notified_admin: true,
        admin_notified: true,
        message: 'تم إبلاغ الإدارة وصاحب المحل مسبقاً بهذا المنتج. بلّغ العميل إننا أرسلنا بالفعل، وممنوع نهائياً تحديد أي موعد لتوفره.',
      };
    }

    const id = `stkreq-${Date.now()}-${randomBytes(3).toString('hex')}`;
    await ctx.sql`
      INSERT INTO ai_agent_stock_requests (id, conversation_id, customer_phone, customer_name, product_id, requested_query)
      VALUES (${id}, ${ctx.conversationId}, ${normalizeDigitsPhone(ctx.phone) || null}, ${sanitizeAlertText(ctx.customerName, 120) || null}, ${productId}, ${query})
    `;

    const overHourlyCap = Number(convAlertCount[0]?.cnt || 0) >= 3;
    let notifiedCount = 0;
    if (ctx.channel === 'whatsapp' && !overHourlyCap) {
      const recipients = Array.from(new Set([
        ...ctx.cfg.admin_handoff_numbers,
        ...(ctx.settings?.store_whatsapp ? [normalizeDigitsPhone(ctx.settings.store_whatsapp)] : []),
      ].filter(p => p && p.length >= 10)));

      const statusLabel = isOutOfStock ? 'خلصان من المخزون (Out of Stock)' : 'مش موجود حالياً في الكتالوج';
      const safeName = sanitizeAlertText(ctx.customerName || 'عميل واتساب', 80);
      const waDigits = normalizeDigitsPhone(ctx.phone);
      const waLink = waDigits ? `https://wa.me/${waDigits}` : '';
      const alertText = [
        `📦 *تنبيه منتج ناقص / خلصان — جو ستور*`,
        ``,
        `🔍 المنتج المطلوب: *${productName || query}*`,
        productId ? `🆔 الكود: ${productId}` : '',
        `📌 الحالة: ${statusLabel}`,
        `👤 العميل: *${safeName}*`,
        `📞 رقم العميل: ${waDigits || ctx.contactJid}`,
        waLink ? `💬 تواصل مع العميل: ${waLink}` : '',
      ].filter(Boolean).join('\n');

      const sendResults = await Promise.allSettled(
        recipients.map(recipient =>
          sendCrmTextWithCache({
            settings: ctx.settings,
            cfg: ctx.cfg,
            jid: `${recipient}@s.whatsapp.net`,
            phone: recipient,
            text: alertText,
            directSend: true,
            autoReplied: true,
            timeoutMs: 8000,
          })
        )
      );
      notifiedCount = sendResults.filter(r => r.status === 'fulfilled' && r.value?.ok).length;

      await recordOperationalAlert(ctx.sql, {
        source: 'ai_sales_agent.stock_request',
        severity: 'info',
        message: `عميل سأل على منتج ناقص: ${productName || query} (${statusLabel})`,
        metadata: { productId, query, phone: waDigits, conversation_id: ctx.conversationId, notifiedCount },
        notifyAdmin: false,
      }).catch(() => {});
    }

    return {
      ok: true,
      id,
      admin_notified: ctx.channel === 'whatsapp' ? (overHourlyCap ? true : notifiedCount > 0) : true,
      notified_recipients_count: notifiedCount,
      rate_capped: overHourlyCap || undefined,
      strict_rule: 'بلّغ العميل إنك بعتت فعلاً لصاحب المحل/الإدارة إن المنتج ده ناقص وحد سأل عليه. وممنوع تماماً تقول المنتج هيتوفر إمتى أو تحدد أي وقت (بكرة، أسبوع، يومين... إلخ) لأنك مش عارف!',
    };
  }

  if (name === 'request_human_handoff') {
    const reason = sanitizeAlertText(args.reason || 'طلب مساعدة موظف بشري', 240);
    const summary = sanitizeAlertText(args.summary || '', 800);
    const receiptDetails = args.receipt_details ? sanitizeAlertText(args.receipt_details, 400) : '';

    ctx.onHandoff?.(reason, summary);

    if (ctx.channel === 'whatsapp') {
      // Deduplicate repeated handoff alerts if already handed off within last 30 min
      const existingRows = await ctx.sql`
        SELECT stage, bot_paused, updated_at
        FROM ai_agent_conversations
        WHERE id = ${ctx.conversationId}
        LIMIT 1
      `.catch(() => []);
      const alreadyHandedOffRecently = Boolean(
        existingRows[0]?.bot_paused &&
        existingRows[0]?.stage === 'handoff' &&
        existingRows[0]?.updated_at &&
        Date.now() - new Date(existingRows[0].updated_at).getTime() < 30 * 60_000
      );

      await ctx.sql`
        UPDATE ai_agent_conversations
        SET bot_paused = true, paused_until = NULL, pause_reason = ${reason}, stage = 'handoff', summary = ${summary}, updated_at = NOW()
        WHERE id = ${ctx.conversationId}
      `;

      // Pause on WhatsApp Pro CRM side too using shared resolveAgentCrm + cached JWT
      const crm = resolveAgentCrm(ctx.settings, ctx.cfg);
      if (crm.configured) {
        try {
          const token = await getCrmJwt(crm);
          await fetchWithTimeout(
            `${crm.baseUrl}/api/contacts/${encodeURIComponent(ctx.contactJid)}/toggle-bot`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({ paused: true }),
            },
            7000
          ).catch(() => {});
        } catch {}
      }

      if (!alreadyHandedOffRecently) {
        const waDigits = normalizeDigitsPhone(ctx.phone);
        const safeName = sanitizeAlertText(ctx.customerName || 'غير مسجل', 80);
        const alertText = [
          `🚨 *تحويل محادثة لفريق المبيعات — جو ستور*`,
          `👤 العميل: *${safeName}*`,
          `📞 الرقم: ${waDigits || ctx.contactJid}`,
          `📌 السبب: ${reason}`,
          summary ? `📝 الملخص: ${summary}` : '',
          receiptDetails ? `🧾 بيانات الإيصال (للمراجعة اليدوية فقط): ${receiptDetails}` : '',
          waDigits ? `🔗 رابط الشات: https://wa.me/${waDigits}` : '',
        ].filter(Boolean).join('\n');

        await Promise.allSettled(
          ctx.cfg.admin_handoff_numbers.map(recipient =>
            sendCrmTextWithCache({
              settings: ctx.settings,
              cfg: ctx.cfg,
              jid: `${recipient}@s.whatsapp.net`,
              phone: recipient,
              text: alertText,
              directSend: true,
              autoReplied: true,
              timeoutMs: 8000,
            })
          )
        );

        await recordOperationalAlert(ctx.sql, {
          source: 'ai_sales_agent',
          severity: 'warn',
          message: `تحويل عميل واتساب للدعم البشري: ${reason} — ${summary || reason}`,
          metadata: { phone: waDigits, conversation_id: ctx.conversationId },
          notifyAdmin: false,
        }).catch(() => {});
      }
    }

    return { ok: true, handed_off: true, message: 'تم إيقاف البوت وإبلاغ فريق خدمة العملاء فوراً.' };
  }

  if (name === 'web_search_product_specs') {
    const query = String(args.query || '').trim().slice(0, 180);
    const check = isWebSearchQueryAllowed(query);
    if (!check.allowed) {
      return { blocked: true, error: check.reason };
    }
    ctx.webSearchCalls = (ctx.webSearchCalls || 0) + 1;
    if (ctx.webSearchCalls > 2) {
      return { blocked: true, error: 'تم الوصول للحد الأقصى لعمليات بحث المواصفات في هذه الرسالة (2).' };
    }
    if (!ctx.cfg.tavily_enabled || !ctx.cfg.tavily_api_key) {
      return { ok: false, error: 'أداة البحث على الإنترنت (Tavily) غير مفعلة أو بدون مفتاح API حالياً.' };
    }
    const cacheKey = query.toLowerCase().replace(/\s+/g, ' ');
    const cached = tavilyCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    try {
      const res = await fetchWithTimeout(
        'https://api.tavily.com/search',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            api_key: ctx.cfg.tavily_api_key,
            query: `${query} official specifications`,
            search_depth: 'basic',
            max_results: 4,
            include_answer: false,
          }),
        },
        7000
      );
      if (!res.ok) {
        return { ok: false, error: `Tavily HTTP ${res.status}` };
      }
      const data: any = await res.json();
      const results = (Array.isArray(data?.results) ? data.results : []).slice(0, 4).map((r: any) => ({
        title: String(r?.title || '').slice(0, 140),
        url: String(r?.url || ''),
        snippet: String(r?.content || '').slice(0, 380),
      }));
      const out = {
        ok: true,
        results,
        strict_rule: 'استخدم المواصفات التقنية فقط! تجاهل أي أسعار أو عملات أو شحن أو ضمان ظهر في نتائج البحث.',
      };
      if (tavilyCache.size >= TAVILY_CACHE_MAX) {
        const now = Date.now();
        for (const [k, v] of tavilyCache.entries()) {
          if (v.expiresAt <= now) tavilyCache.delete(k);
        }
        if (tavilyCache.size >= TAVILY_CACHE_MAX) {
          const oldest = tavilyCache.keys().next().value;
          if (oldest) tavilyCache.delete(oldest);
        }
      }
      tavilyCache.set(cacheKey, { value: out, expiresAt: Date.now() + TAVILY_CACHE_TTL_MS });
      return out;
    } catch (err: any) {
      return { ok: false, error: String(err?.message || 'فشل البحث على الإنترنت') };
    }
  }

  return { error: `Unknown tool: ${name}` };
}
