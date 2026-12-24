/** Text cleaning, Arabic/English normalization, stopwords, stemming, and tokenization (Lectures 3, 4, 5). */

export const RE_ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
export const RE_ARABIC_GLOBAL = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g;
export const RE_LATIN = /[A-Za-z]/;
export const RE_LATIN_GLOBAL = /[A-Za-z]/g;
export const RE_ARABIC_SPAN = /[\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+)*/g;
export const RE_LATIN_SPAN = /[A-Za-z0-9][A-Za-z0-9+\-._]*(?:\s+[A-Za-z0-9+\-._]+)*/g;

const RE_ARABIC_DIACRITICS = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const RE_TATWEEL = /\u0640+/g;
const RE_HTML_TAGS = /<[^>]+>/g;
const RE_URLS = /https?:\/\/\S+|www\.\S+/gi;
const RE_MULTI_SPACE = /\s+/g;
const RE_ELONGATION = /([A-Za-z\u0600-\u06FF])\1{2,}/g;
const RE_PUNCT_NOISE = /[^\p{L}\p{N}\s\u0600-\u06FF+\-]/gu;
const RE_CAMEL_SPLIT = /(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])/g;
const RE_ALPHA_DIGIT = /(?<=[A-Za-z\u0600-\u06FF])(?=\d)|(?<=\d)(?=[A-Za-z\u0600-\u06FF])/g;

const ARABIC_DIGIT_MAP: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

const ARABIC_CHAR_MAP: Record<string, string> = {
  'أ': 'ا',
  'إ': 'ا',
  'آ': 'ا',
  'ٱ': 'ا',
  'ة': 'ه',
  'ى': 'ي',
  'ؤ': 'و',
  'ئ': 'ي',
  'گ': 'ج',
  'پ': 'ب',
  'چ': 'ج',
  'ڤ': 'ف',
};

export const CONVERSATIONAL_STOPWORDS: Set<string> = new Set([
  // Egyptian / Arabic conversational filler
  'عاوز', 'عايز', 'عاوزه', 'عايزه', 'محتاج', 'محتاجه', 'ابغي', 'ابغى', 'اريد',
  'لو', 'سمحت', 'سمحتم', 'ممكن', 'ممكنش', 'عندكم', 'عندك', 'في', 'فيه', 'هل',
  'يوجد', 'موجوده', 'بكام', 'بكم', 'سعر', 'تمن', 'ثمن', 'تكلفه', 'اشتري',
  'شراء', 'اجيب', 'هات', 'اديني', 'ابحث', 'بدور', 'دور', 'واحد', 'واحده',
  'حاجه', 'حاجة', 'شويه', 'شوية', 'بتاع', 'بتاعه', 'بتوع', 'الي', 'اللي',
  'اللى', 'ده', 'دي', 'دول', 'هنا', 'هناك', 'كده', 'بس', 'يعني', 'يا',
  'من', 'إلى', 'علي', 'على', 'عن', 'مع', 'او', 'أو', 'و', 'ثم',
  'ل', 'ال', 'كل', 'اي', 'أي', 'جدا', 'قوي', 'خالص', 'زي', 'مثل', 'نوع',
  // English conversational filler & standard stopwords
  'i', 'me', 'my', 'we', 'you', 'want', 'need', 'looking', 'search', 'find',
  'get', 'buy', 'purchase', 'show', 'give', 'please', 'pls', 'have', 'do',
  'does', 'is', 'are', 'was', 'were', 'be', 'the', 'a', 'an', 'of', 'in',
  'on', 'at', 'to', 'for', 'with', 'and', 'or', 'by', 'from', 'this', 'that',
  'these', 'those', 'any', 'some', 'item', 'product', 'products', 'thing',
  'something', 'how', 'much', 'cost', 'costs',
]);

const ARABIC_PREFIXES = ['وال', 'بال', 'كال', 'فال', 'ولل', 'لل', 'ال'];
const ARABIC_SUFFIXES = ['ات', 'ون', 'ين', 'ان', 'ها', 'هم', 'ه', 'ي'];
const ENGLISH_SINGULAR_EXCEPTIONS = new Set([
  'plus', 'express', 'ios', 'macos', 'windows', 'series', 'business',
  'wireless', 'lens', 'glass', 'pro', 'ai', 'usb', 'led', 'lcd', 'anc',
  'fps', 'pcs', 'gps', 'nfc', 'sms', 'ads', 'tws',
]);

export function detectScripts(text: string): {
  has_arabic: boolean;
  has_latin: boolean;
  arabic_chars: number;
  latin_chars: number;
  arabic_ratio: number;
  latin_ratio: number;
} {
  const s = text || '';
  const arCount = (s.match(RE_ARABIC_GLOBAL) || []).length;
  const enCount = (s.match(RE_LATIN_GLOBAL) || []).length;
  const totalAlpha = Math.max(arCount + enCount, 1);
  return {
    has_arabic: arCount > 0,
    has_latin: enCount > 0,
    arabic_chars: arCount,
    latin_chars: enCount,
    arabic_ratio: Math.round((arCount / totalAlpha) * 1000) / 1000,
    latin_ratio: Math.round((enCount / totalAlpha) * 1000) / 1000,
  };
}

const HTML_ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

function unescapeHtmlEntities(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|#39|nbsp);/gi, (entity) => HTML_ENTITY_MAP[entity.toLowerCase()] ?? entity);
}

export function stripNoiseRegex(text: string): string {
  if (!text) return '';
  let cleaned = unescapeHtmlEntities(String(text));
  cleaned = cleaned.normalize('NFKC');
  cleaned = cleaned.replace(RE_URLS, ' ');
  cleaned = cleaned.replace(RE_HTML_TAGS, ' ');
  cleaned = cleaned.replace(RE_PUNCT_NOISE, ' ');
  cleaned = cleaned.replace(RE_MULTI_SPACE, ' ').trim();
  return cleaned;
}

export function normalizeArabic(text: string, collapseElongation = true): string {
  if (!text) return '';
  let out = text.replace(RE_ARABIC_DIACRITICS, '').replace(RE_TATWEEL, '');
  let mapped = '';
  for (let i = 0; i < out.length; i++) {
    const ch = out[i];
    mapped += ARABIC_DIGIT_MAP[ch] ?? ARABIC_CHAR_MAP[ch] ?? ch;
  }
  out = mapped;
  if (collapseElongation) {
    out = out.replace(RE_ELONGATION, '$1');
  }
  return out;
}

export function normalizeText(text: string, stripNoise = true): string {
  if (!text) return '';
  let out = stripNoise ? stripNoiseRegex(text) : String(text).normalize('NFKC');
  out = normalizeArabic(out);
  out = out.toLowerCase();
  out = out.replace(RE_MULTI_SPACE, ' ').trim();
  return out;
}

export function lightStemArabic(token: string): string {
  if (!token || !RE_ARABIC.test(token)) return token;
  let stem = normalizeArabic(token);
  for (const pref of ARABIC_PREFIXES) {
    if (stem.startsWith(pref) && stem.length - pref.length >= 3) {
      stem = stem.slice(pref.length);
      break;
    }
  }
  for (const suff of ARABIC_SUFFIXES) {
    if (stem.endsWith(suff) && stem.length - suff.length >= 3) {
      stem = stem.slice(0, stem.length - suff.length);
      break;
    }
  }
  return stem;
}

export function lightStemEnglish(token: string): string {
  if (!token || !RE_LATIN.test(token)) return token;
  const w = token.toLowerCase();
  if (ENGLISH_SINGULAR_EXCEPTIONS.has(w) || w.length <= 3) return w;
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (w.endsWith('es') && w.length > 4 && 'sxzh'.includes(w[w.length - 3])) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

export function splitSubwords(token: string): string[] {
  if (!token) return [];
  const parts: string[] = [token.toLowerCase()];
  const seen = new Set<string>(parts);
  for (const chunk of token.split(/[\-+_./]+/)) {
    if (!chunk) continue;
    const camelSplit = chunk.replace(RE_CAMEL_SPLIT, ' ');
    for (const sub of camelSplit.split(/\s+/)) {
      if (!sub) continue;
      const subNorm = normalizeText(sub, false);
      if (subNorm && !seen.has(subNorm)) {
        seen.add(subNorm);
        parts.push(subNorm);
      }
      const alphaNum = subNorm.replace(RE_ALPHA_DIGIT, ' ');
      for (const p of alphaNum.split(/\s+/)) {
        if (p && !seen.has(p)) {
          seen.add(p);
          parts.push(p);
        }
      }
    }
  }
  return parts;
}

export function tokenizeWords(
  text: string,
  removeStopwords = true,
  includeStems = true,
  includeSubwords = true,
): { tokens: string[]; removed: string[] } {
  if (!text) return { tokens: [], removed: [] };
  const rawCleaned = stripNoiseRegex(text);
  const rawWords = rawCleaned ? rawCleaned.split(' ') : [];

  const tokens: string[] = [];
  const removed: string[] = [];
  const seen = new Set<string>();

  const emit = (t: string) => {
    if (t && !seen.has(t)) {
      seen.add(t);
      tokens.push(t);
    }
  };

  for (const rawW of rawWords) {
    const normW = normalizeText(rawW, false);
    if (!normW) continue;

    const normBase = normW.replace(/^[\-+]+|[\-+]+$/g, '');
    if (!normBase) continue;

    if (removeStopwords && CONVERSATIONAL_STOPWORDS.has(normBase)) {
      removed.push(normBase);
      continue;
    }

    emit(normBase);

    if (includeSubwords) {
      for (const sw of splitSubwords(rawW)) {
        const swClean = sw.replace(/^[\-+]+|[\-+]+$/g, '');
        if (swClean && swClean.length >= 2) {
          if (removeStopwords && CONVERSATIONAL_STOPWORDS.has(swClean)) continue;
          emit(swClean);
        }
      }
    }

    if (includeStems) {
      const stem = RE_ARABIC.test(normBase) ? lightStemArabic(normBase) : lightStemEnglish(normBase);
      if (stem && stem !== normBase && stem.length >= 2) {
        if (!(removeStopwords && CONVERSATIONAL_STOPWORDS.has(stem))) {
          emit(stem);
        }
      }
    }
  }

  return { tokens, removed };
}

export function tokenizeCharNgrams(text: string, nMin = 3, nMax = 5): string[] {
  const norm = normalizeText(text);
  if (!norm) return [];
  const grams: string[] = [];
  for (const word of norm.split(' ')) {
    if (!word) continue;
    const padded = `<${word}>`;
    for (let n = nMin; n <= nMax; n++) {
      if (padded.length >= n) {
        for (let i = 0; i <= padded.length - n; i++) {
          grams.push(padded.slice(i, i + n));
        }
      }
    }
  }
  return grams;
}

export function uniquePreserveOrder(items: Iterable<string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const x of items) {
    if (x && !seen.has(x)) {
      seen.add(x);
      out.push(x);
    }
  }
  return out;
}
