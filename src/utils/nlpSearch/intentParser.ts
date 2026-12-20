/** Regex-based query intent, price constraint, and attribute extraction (Lectures 1, 5). */

import { CONVERSATIONAL_STOPWORDS, normalizeArabic, stripNoiseRegex } from './preprocessing.js';
import type { ParsedIntent, SortIntent } from './schema.js';

const NUM = '(\\d+(?:\\.\\d+)?)';
const CURRENCY = '(?:\\s*(?:جنيه(?:ا|اً|ات)?|ج\\.?م\\.?|جم|ج|ريال|دولار|egp|usd|sar|le))?';

const RE_PRICE_BETWEEN = new RegExp(
  `(?:^|\\s)(?:من|سعر\\s+من|between|from)\\s+${NUM}\\s*(?:لـ?|لحد|الي|إلى|حتى|to|\\-)\\s*${NUM}${CURRENCY}(?=\\s|$)`,
  'gi',
);
const RE_PRICE_MAX = new RegExp(
  `(?:^|\\s)(?:اقل\\s+من|تحت|تحت\\s+ال|بحد\\s+اقصي|في\\s+حدود|ما\\s+يزيدش\\s+عن|لا\\s+يتجاوز|لحد|under|below|less\\s+than|max|up\\s+to|<)\\s*${NUM}${CURRENCY}(?=\\s|$)`,
  'gi',
);
const RE_PRICE_MIN = new RegExp(
  `(?:^|\\s)(?:اكتر\\s+من|اكثر\\s+من|فوق|اعلي\\s+من|من\\s+اول|above|over|more\\s+than|min|starting\\s+from|>)\\s*${NUM}${CURRENCY}(?=\\s|$)`,
  'gi',
);

const RE_OFFERS = /(?:^|\s)(عروض|عرض|الباقات|باقات\s+توفير|خصم|خصومات|تخفيض|تخفيضات|توفير|اوفر|اوفرز|سيل|flash\s*sale|offers?|deals?|discounts?|promos?|sale)(?=\s|$)/gi;
const RE_CHEAPEST = /(?:^|\s)(ارخص|الأرخص|الارخص|رخيص|رخيصه|اقتصادي|اقتصاديه|موفر|موفره|اقل\s+سعر|ببلاش|cheapest|cheap|budget|lowest\s+price|affordable)(?=\s|$)/gi;
const RE_EXPENSIVE = /(?:^|\s)(اغلي|الاغلي|أغلى|اعلي\s+سعر|غالي|فخم|فلاجشيب|expensive|highest\s+price|priciest|flagship)(?=\s|$)/gi;
const RE_BEST_RATED = /(?:^|\s)(افضل|احسن|اعلي\s+تقييم|ممتاز|الاكثر\s+مبيعا|الاكثر\s+طلبا|مشهور|شائع|best\s*rated|top\s*rated|highest\s*rated|best\s*seller|most\s*popular|best)(?=\s|$)/gi;
const RE_IN_STOCK = /(?:^|\s)(متاح|متوفر|موجود|جاهز|فوري|in\s*stock|available)(?=\s|$)/gi;

const RE_DURATION = /(\d+\s*(?:شهور|شهر|سنين|سنه|سنتين|ايام|يوم|months?|years?|yrs?|mos?)|شهرين|شهر\s+واحد|سنتين|سنه\s+كامله|مدي\s+الحياه|lifetime)/gi;
const RE_SPEC = /\b(\d+(?:\.\d+)?\s*(?:gb|tb|mb|mah|w|hz|mm|cm|m|fps|db|x)|(?:type[\s\-]?c|usb[\s\-]?c|5g|4k|8k|hd|fhd|amoled|anc|pd|qc\s*3\.?0?))\b/gi;

export const INTENT_TRIGGER_WORDS: Set<string> = new Set([
  'عروض', 'عرض', 'خصم', 'خصومات', 'تخفيض', 'تخفيضات', 'توفير', 'اوفر', 'اوفرز', 'سيل',
  'offer', 'offers', 'deal', 'deals', 'discount', 'discounts', 'promo', 'promos', 'sale',
  'ارخص', 'رخيص', 'رخيصه', 'اقتصادي', 'اقتصاديه', 'موفر', 'موفره', 'cheapest', 'cheap', 'budget', 'affordable',
  'اغلي', 'غالي', 'expensive', 'flagship',
  'افضل', 'احسن', 'best', 'متاح', 'متوفر', 'موجود', 'available',
]);

export function parseQueryIntent(rawQuery: string): ParsedIntent {
  const cleaned = stripNoiseRegex(rawQuery || '');
  const norm = normalizeArabic(cleaned).toLowerCase().replace(/\s+/g, ' ').trim();

  let work = ` ${norm} `;
  let wantOffers = false;
  let sortBy: SortIntent = 'relevance';
  let minPrice: number | null = null;
  let maxPrice: number | null = null;
  let inStockOnly = false;
  const triggers: string[] = [];

  const consume = (pattern: RegExp, label: string): RegExpExecArray[] => {
    const matches: RegExpExecArray[] = [];
    pattern.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(work)) !== null) {
      matches.push(m);
      triggers.push(`${label}:${m[0].trim()}`);
      if (m[0].length === 0) break;
    }
    if (matches.length > 0) {
      pattern.lastIndex = 0;
      work = work.replace(pattern, ' ');
    }
    return matches;
  };

  for (const m of consume(RE_PRICE_BETWEEN, 'price_range')) {
    let lo = Number(m[1]);
    let hi = Number(m[2]);
    if (lo > hi) [lo, hi] = [hi, lo];
    minPrice = minPrice === null ? lo : Math.max(minPrice, lo);
    maxPrice = maxPrice === null ? hi : Math.min(maxPrice, hi);
  }

  for (const m of consume(RE_PRICE_MAX, 'max_price')) {
    const val = Number(m[1]);
    maxPrice = maxPrice === null ? val : Math.min(maxPrice, val);
  }

  for (const m of consume(RE_PRICE_MIN, 'min_price')) {
    const val = Number(m[1]);
    minPrice = minPrice === null ? val : Math.max(minPrice, val);
  }

  if (consume(RE_OFFERS, 'offer_intent').length > 0) {
    wantOffers = true;
    sortBy = 'discount_desc';
  }

  if (consume(RE_CHEAPEST, 'sort_cheapest').length > 0) {
    sortBy = 'price_asc';
  } else if (consume(RE_EXPENSIVE, 'sort_expensive').length > 0) {
    sortBy = 'price_desc';
  } else if (consume(RE_BEST_RATED, 'sort_rating').length > 0) {
    if (sortBy === 'relevance') sortBy = 'rating_desc';
  }

  if (consume(RE_IN_STOCK, 'in_stock').length > 0) {
    inStockOnly = true;
  }

  const durations = Array.from(norm.matchAll(RE_DURATION), (m) => m[0].trim());
  const specs = Array.from(norm.matchAll(RE_SPEC), (m) => m[0].toLowerCase().replace(/\s+/g, ''));
  const numericTokens = work.match(/\b\d+(?:\.\d+)?\b/g) || [];

  const contentTokens: string[] = [];
  const removedStopwords: string[] = [];
  for (const tok of work.split(/\s+/)) {
    if (!tok) continue;
    if (CONVERSATIONAL_STOPWORDS.has(tok) || INTENT_TRIGGER_WORDS.has(tok)) {
      removedStopwords.push(tok);
    } else {
      contentTokens.push(tok);
    }
  }

  return {
    raw_query: rawQuery || '',
    cleaned_query: norm,
    content_query: contentTokens.join(' ').trim(),
    want_offers: wantOffers,
    sort_by: sortBy,
    min_price: minPrice,
    max_price: maxPrice,
    in_stock_only: inStockOnly,
    duration_hints: durations,
    spec_tokens: specs,
    numeric_tokens: numericTokens,
    intent_triggers: triggers,
    removed_stopwords: removedStopwords,
  };
}
