/** Layer 1: Domain-Agnostic Bilingual Product Data Preparation & Enrichment Pipeline. */

import { BilingualLexicon } from './bilingualLexicon.js';
import {
  RE_ARABIC,
  RE_ARABIC_SPAN,
  RE_LATIN,
  RE_LATIN_SPAN,
  normalizeArabic,
  normalizeText,
  uniquePreserveOrder,
} from './preprocessing.js';
import type { CatalogProduct, CategoryMetadata } from './schema.js';

const EN_DIGRAPH_TO_AR: Array<[string, string]> = [
  ['chatgpt', 'شات جي بي تي'], ['gpt', 'جي بي تي'], ['magsafe', 'ماج سيف'],
  ['bluetooth', 'بلوتوث'], ['wireless', 'وايرلس'], ['whatsapp', 'واتساب'],
  ['youtube', 'يوتيوب'], ['linkedin', 'لينكد ان'], ['facebook', 'فيسبوك'],
  ['instagram', 'انستجرام'], ['tiktok', 'تيك توك'], ['android', 'اندرويد'],
  ['iphone', 'ايفون'], ['ipad', 'ايباد'], ['macbook', 'ماك بوك'],
  ['airpods', 'ايربودز'], ['netflix', 'نتفليكس'], ['claude', 'كلود'],
  ['gemini', 'جيميناي'], ['grok', 'جروك'], ['canva', 'كانفا'],
  ['figma', 'فيجما'], ['adobe', 'ادوبي'], ['capcut', 'كاب كات'],
  ['office', 'اوفيس'], ['microsoft', 'مايكروسوفت'], ['google', 'جوجل'],
  ['apple', 'ابل'], ['samsung', 'سامسونج'], ['xiaomi', 'شاومي'],
  ['huawei', 'هواوي'], ['nokia', 'نوكيا'], ['realme', 'ريلمي'],
  ['infinix', 'انفنكس'], ['oraimo', 'اورايمو'], ['joyroom', 'جوي روم'],
  ['anker', 'انكر'],
  ['tion', 'شن'], ['sion', 'جن'], ['ight', 'ايت'], ['eigh', 'اي'], ['ough', 'وف'],
  ['tch', 'تش'], ['ch', 'تش'], ['sh', 'ش'], ['th', 'ث'], ['ph', 'ف'],
  ['kh', 'خ'], ['gh', 'غ'], ['qu', 'كو'], ['ck', 'ك'],
  ['oo', 'و'], ['ee', 'ي'], ['ea', 'ي'], ['ou', 'او'], ['ai', 'اي'], ['au', 'او'],
];

const EN_CHAR_TO_AR: Record<string, string> = {
  a: 'ا', b: 'ب', c: 'ك', d: 'د', e: 'ي', f: 'ف', g: 'ج', h: 'ه', i: 'ي',
  j: 'ج', k: 'ك', l: 'ل', m: 'م', n: 'ن', o: 'و', p: 'ب', q: 'ق', r: 'ر',
  s: 'س', t: 'ت', u: 'و', v: 'ف', w: 'و', x: 'كس', y: 'ي', z: 'ز',
};

const AR_CHAR_TO_EN: Record<string, string> = {
  'ا': 'a', 'أ': 'a', 'إ': 'e', 'آ': 'a', 'ب': 'b', 'ت': 't', 'ث': 'th',
  'ج': 'g', 'ح': 'h', 'خ': 'kh', 'د': 'd', 'ذ': 'z', 'ر': 'r', 'ز': 'z',
  'س': 's', 'ش': 'sh', 'ص': 's', 'ض': 'd', 'ط': 't', 'ظ': 'z', 'ع': 'a',
  'غ': 'gh', 'ف': 'f', 'ق': 'q', 'ك': 'k', 'ل': 'l', 'م': 'm', 'ن': 'n',
  'ه': 'h', 'ة': 'a', 'و': 'o', 'ي': 'i', 'ى': 'a', 'ؤ': 'o', 'ئ': 'i',
  'ء': '', 'پ': 'p', 'چ': 'ch', 'ڤ': 'v', 'گ': 'g',
};

const GENERIC_BRANDS = new Set(['غير محدد', 'unknown', 'generic', 'none', '-']);
const AR_PREFIX_RE = /^([\u0600-\u06FF]+(?:\s+[\u0600-\u06FF]+){0,3})/;
const EN_PREFIX_RE = /^([A-Za-z]+(?:\s+[A-Za-z]+){0,3})/;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function transliterateEnTokenToAr(token: string): string {
  const raw = (token || '').replace(/[^A-Za-z0-9]/g, '');
  if (!raw) return '';
  if (/^\d+$/.test(raw)) return raw;

  const low = raw.toLowerCase();
  if (low === 'ai') return 'اي اي';
  if (low === 'pdf') return 'بي دي اف';
  if (low === 'xai') return 'اكس اي اي';

  const work = low.length > 3 && low.endsWith('e') && !low.endsWith('ee') && !low.endsWith('le')
    ? low.slice(0, -1)
    : low;

  let res = '';
  let i = 0;
  while (i < work.length) {
    let matched = false;
    for (const [dg, arEq] of EN_DIGRAPH_TO_AR) {
      if (work.startsWith(dg, i)) {
        res += arEq;
        i += dg.length;
        matched = true;
        break;
      }
    }
    if (matched) continue;

    const ch = work[i];
    if (/\d/.test(ch)) {
      res += ch;
    } else if (ch === 'c' && i + 1 < work.length && 'eiy'.includes(work[i + 1])) {
      res += 'س';
    } else if ((ch === 'e' || ch === 'i' || ch === 'u' || ch === 'o') && i === 0) {
      res += 'ا';
    } else if (ch === 'a' && i > 0 && i === work.length - 1) {
      res += 'ا';
    } else if (ch === 'e' && i > 0 && i + 1 < work.length) {
      if (!'aeiou'.includes(work[i - 1])) res += 'ي';
    } else {
      res += EN_CHAR_TO_AR[ch] || '';
    }
    i++;
  }
  return res.replace(/\s+/g, ' ').trim();
}

export function transliterateArTokenToEn(token: string): string {
  const clean = (token || '').replace(/[^\u0600-\u06FF0-9]/g, '');
  if (!clean) return '';
  if (/^\d+$/.test(clean)) return clean;
  const startIdx = clean.startsWith('ال') && clean.length > 3 ? 2 : 0;
  let body = '';
  for (let i = startIdx; i < clean.length; i++) {
    body += AR_CHAR_TO_EN[clean[i]] || '';
  }
  return startIdx === 2 ? `al-${body}` : body;
}

export function learnStoreBilingualAlignments(products: CatalogProduct[]): {
  learnedArEn: Map<string, string>;
  learnedEnAr: Map<string, string>;
} {
  const arEnCooc = new Map<string, Map<string, number>>();
  const enArCooc = new Map<string, Map<string, number>>();

  const inc = (outer: Map<string, Map<string, number>>, k1: string, k2: string) => {
    let m = outer.get(k1);
    if (!m) {
      m = new Map<string, number>();
      outer.set(k1, m);
    }
    m.set(k2, (m.get(k2) || 0) + 1);
  };

  for (const p of products) {
    const ar = normalizeArabic(p.name_ar || '').trim();
    const en = (p.name_en || '').trim();
    if (!ar || !en) continue;
    if (!RE_ARABIC.test(ar) || !RE_LATIN.test(en)) continue;
    if (normalizeText(ar) === normalizeText(en)) continue;

    const arM = ar.match(AR_PREFIX_RE);
    const enM = en.match(EN_PREFIX_RE);
    if (arM && enM) {
      const ap = normalizeArabic(arM[1]).trim();
      const ep = enM[1].toLowerCase().trim();
      if (ap.length >= 3 && ep.length >= 3) {
        inc(arEnCooc, ap, ep);
        inc(enArCooc, ep, ap);
      }
    }
  }

  const pickBest = (outer: Map<string, Map<string, number>>): Map<string, string> => {
    const out = new Map<string, string>();
    for (const [k, counts] of outer.entries()) {
      let bestKey = '';
      let bestVal = 0;
      for (const [target, cnt] of counts.entries()) {
        if (cnt > bestVal) {
          bestVal = cnt;
          bestKey = target;
        }
      }
      if (bestVal >= 2 && bestKey) out.set(k, bestKey);
    }
    return out;
  };

  return {
    learnedArEn: pickBest(arEnCooc),
    learnedEnAr: pickBest(enArCooc),
  };
}

export interface EnrichedCatalogProduct extends CatalogProduct {
  name_raw: string;
  category_ar: string;
  category_en: string;
  brand: string;
  description_ar: string;
  description_en: string;
  bilingual_aliases: string[];
}

export class Layer1BilingualEnricher {
  public readonly lexicon: BilingualLexicon;

  constructor(lexicon?: BilingualLexicon) {
    this.lexicon = lexicon ?? new BilingualLexicon();
  }

  private translateArFragmentToEn(textAr: string, combinedPhrases: Map<string, string>): string {
    const norm = normalizeArabic(textAr).trim();
    if (!norm) return '';
    const exact = combinedPhrases.get(norm);
    if (exact) return exact;

    const words = norm.split(/\s+/);
    const out: string[] = [];
    let i = 0;
    while (i < words.length) {
      let matched = false;
      for (const span of [3, 2, 1]) {
        if (i + span <= words.length) {
          const phrase = words.slice(i, i + span).join(' ');
          const alt = span === 1 && phrase.startsWith('ال') && phrase.length > 4 ? phrase.slice(2) : null;
          const hit = combinedPhrases.get(phrase) ?? (alt ? combinedPhrases.get(alt) : undefined);
          if (hit) {
            out.push(hit);
            i += span;
            matched = true;
            break;
          }
        }
      }
      if (!matched) {
        out.push(transliterateArTokenToEn(words[i]));
        i++;
      }
    }
    return out.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }

  private translateEnFragmentToAr(textEn: string, combined: Map<string, string>): string {
    const words = (textEn || '').match(/[A-Za-z0-9+\-]+/g);
    if (!words || words.length === 0) return '';
    const lowFull = words.map((w) => w.toLowerCase()).join(' ');
    const exact = combined.get(lowFull);
    if (exact) return exact;

    const out: string[] = [];
    let i = 0;
    while (i < words.length) {
      let matched = false;
      for (const span of [2, 1]) {
        if (i + span <= words.length) {
          const phrase = words.slice(i, i + span).map((w) => w.toLowerCase()).join(' ');
          const hit = combined.get(phrase);
          if (hit) {
            out.push(hit);
            i += span;
            matched = true;
            break;
          }
        }
      }
      if (!matched) {
        const tok = words[i];
        const lowT = tok.toLowerCase();
        if (/^\d+[a-z]*$/.test(lowT)) {
          out.push(tok);
        } else {
          out.push(transliterateEnTokenToAr(tok));
        }
        i++;
      }
    }
    return out.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  }

  private ensureEnglishClean(text: string, combinedArEn: Map<string, string>): string {
    if (!text) return '';
    if (!RE_ARABIC.test(text)) return text.trim();
    const converted = text.replace(RE_ARABIC_SPAN, (m) => {
      const tr = this.translateArFragmentToEn(m, combinedArEn);
      return tr ? tr.replace(/\b\w/g, (c) => c.toUpperCase()) : m;
    });
    return converted.replace(/[()\[\]{}]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  private buildArabicFromMixedOrEn(text: string, combinedEnAr: Map<string, string>): string {
    if (!text) return '';
    const res = text.replace(RE_LATIN_SPAN, (m) => this.translateEnFragmentToAr(m, combinedEnAr) || m);
    return res.replace(/\s+/g, ' ').replace(/^[\s\-/|—]+|[\s\-/|—]+$/g, '');
  }

  public enrichCatalog(
    products: CatalogProduct[],
    categories: CategoryMetadata[] = [],
  ): {
    products: EnrichedCatalogProduct[];
    categories: CategoryMetadata[];
    learnedAlignments: number;
  } {
    const { learnedArEn, learnedEnAr } = learnStoreBilingualAlignments(products);

    const combinedArEn = new Map<string, string>(this.lexicon.phraseArToEn);
    for (const [k, v] of learnedArEn.entries()) combinedArEn.set(k, v);

    const combinedEnAr = new Map<string, string>(this.lexicon.enToArMap);
    for (const [k, v] of learnedEnAr.entries()) combinedEnAr.set(k, v);

    // Build fast brand lookup without running regexes unnecessarily
    const knownBrands = new Map<string, string>();
    for (const p of products) {
      const b = (p.brand || '').trim();
      if (b && b.length >= 3 && !GENERIC_BRANDS.has(normalizeArabic(b).toLowerCase())) {
        knownBrands.set(b.toLowerCase(), b);
      }
    }
    const brandEntries = Array.from(knownBrands.entries());

    const typoEntries = Array.from(this.lexicon.catalogTypoFixes.entries()).map(
      ([bad, good]) => [bad, good, new RegExp(`\\b${escapeRegExp(bad)}\\b`, 'gi')] as const,
    );

    const catList = categories.map((c) => {
      let nameAr = c.name_ar || '';
      let nameEn = c.name_en || '';
      if (!RE_ARABIC.test(nameAr) && RE_LATIN.test(nameEn || nameAr)) {
        nameAr = this.buildArabicFromMixedOrEn(nameEn || nameAr, combinedEnAr);
      }
      if (!RE_LATIN.test(nameEn) && RE_ARABIC.test(nameAr || nameEn)) {
        nameEn = this.translateArFragmentToEn(nameAr || nameEn, combinedArEn);
      }
      return { id: c.id, name_ar: nameAr, name_en: nameEn, description: c.description || '' };
    });

    const catLookup = new Map(catList.map((c) => [c.id, c]));

    const enriched: EnrichedCatalogProduct[] = products.map((p) => {
      const rawArOrig = (p.name_ar || p.name_raw || '').trim();
      const rawEnOrig = (p.name_en || '').trim();
      const nameRaw = p.name_raw || rawArOrig || rawEnOrig;
      const aliases: string[] = [...(p.bilingual_aliases || [])];
      if (rawArOrig) aliases.push(rawArOrig);
      if (rawEnOrig && rawEnOrig !== rawArOrig) aliases.push(rawEnOrig);

      let catAr = p.category_ar || '';
      let catEn = p.category_en || '';
      const cm = catLookup.get(p.category_id);
      if (cm) {
        if (!catAr) catAr = cm.name_ar;
        if (!catEn) catEn = cm.name_en;
      } else {
        if (!catAr && catEn) catAr = this.buildArabicFromMixedOrEn(catEn, combinedEnAr);
        if (!catEn && catAr) catEn = this.translateArFragmentToEn(catAr, combinedArEn);
      }

      let brand = (p.brand || '').trim();
      if ((!brand || GENERIC_BRANDS.has(normalizeArabic(brand).toLowerCase())) && brandEntries.length > 0) {
        const titleWords = new Set(
          `${rawArOrig} ${rawEnOrig}`.toLowerCase().split(/[^a-z0-9\u0600-\u06FF]+/).filter(Boolean),
        );
        for (const [bLow, bOrig] of brandEntries) {
          if (titleWords.has(bLow)) {
            brand = bOrig;
            break;
          }
        }
      }

      let enClean = this.ensureEnglishClean(rawEnOrig || rawArOrig, combinedArEn);
      if (!RE_LATIN.test(enClean)) {
        enClean = this.translateArFragmentToEn(rawArOrig || rawEnOrig, combinedArEn);
      }

      const arCandidate = rawArOrig || rawEnOrig;
      let arClean = arCandidate;
      if (RE_ARABIC.test(arCandidate)) {
        if (RE_LATIN.test(arCandidate)) {
          const pureAr = this.buildArabicFromMixedOrEn(arCandidate, combinedEnAr);
          if (pureAr) aliases.push(pureAr);
        }
      } else {
        const arBuilt = this.buildArabicFromMixedOrEn(arCandidate, combinedEnAr);
        arClean = arBuilt && rawArOrig ? `${arBuilt} (${rawArOrig})` : arBuilt || arCandidate;
        if (arBuilt) aliases.push(arBuilt);
      }

      // Repair common catalog typos (additive aliases + clean EN)
      const blobLow = `${arClean} ${enClean} ${p.description_ar || ''} ${p.description_en || ''}`.toLowerCase();
      for (const [bad, good, rx] of typoEntries) {
        if (blobLow.includes(bad)) {
          rx.lastIndex = 0;
          if (rx.test(blobLow)) {
            aliases.push(good);
            rx.lastIndex = 0;
            enClean = enClean.replace(rx, good);
          }
        }
      }

      const descAr = p.description_ar || (p.description_en ? this.buildArabicFromMixedOrEn(p.description_en.slice(0, 200), combinedEnAr) : '');
      const descEn = p.description_en || (p.description_ar ? this.ensureEnglishClean(p.description_ar.slice(0, 200), combinedArEn) : '');

      return {
        ...p,
        name_raw: nameRaw,
        name_ar: arClean,
        name_en: enClean || p.id,
        category_ar: catAr,
        category_en: catEn,
        brand,
        description_ar: descAr,
        description_en: descEn,
        bilingual_aliases: uniquePreserveOrder(aliases.map((a) => a.trim()).filter(Boolean)),
      };
    });

    return {
      products: enriched,
      categories: catList,
      learnedAlignments: learnedArEn.size,
    };
  }
}
