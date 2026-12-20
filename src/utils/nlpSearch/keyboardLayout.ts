/** Bidirectional Arabic <-> English physical keyboard layout recovery (Standard PC Arabic 101/102). */

import { CONVERSATIONAL_STOPWORDS, RE_ARABIC, RE_LATIN, normalizeText } from './preprocessing.js';
import type { LayoutCorrection } from './schema.js';

export const EN_TO_AR_KEY_MAP: Record<string, string> = {
  '`': 'ذ',
  q: 'ض',
  w: 'ص',
  e: 'ث',
  r: 'ق',
  t: 'ف',
  y: 'غ',
  u: 'ع',
  i: 'ه',
  o: 'خ',
  p: 'ح',
  '[': 'ج',
  ']': 'د',
  a: 'ش',
  s: 'س',
  d: 'ي',
  f: 'ب',
  g: 'ل',
  h: 'ا',
  j: 'ت',
  k: 'ن',
  l: 'م',
  ';': 'ك',
  "'": 'ط',
  z: 'ئ',
  x: 'ء',
  c: 'ؤ',
  v: 'ر',
  b: 'لا',
  n: 'ى',
  m: 'ة',
  ',': 'و',
  '.': 'ز',
  '/': 'ظ',
};

const SHIFTED_AR_TO_EN_KEY_MAP: Record<string, string> = {
  '~': 'z',
  'َ': 'q',
  'ً': 'w',
  'ُ': 'e',
  'ٌ': 'r',
  'إ': 'y',
  '‘': 'u',
  '÷': 'i',
  '×': 'o',
  '؛': 'p',
  'ِ': 'a',
  'ٍ': 's',
  'أ': 'h',
  'ـ': 'j',
  '،': 'k',
  'آ': 'n',
  '’': 'm',
  '؟': '/',
};

const AR_LIGATURES_TO_EN: Array<[string, string]> = [
  ['لأ', 'g'],
  ['لإ', 't'],
  ['لآ', 'b'],
  ['لا', 'b'],
];

export const AR_TO_EN_KEY_MAP: Record<string, string> = {};
for (const [enKey, arVal] of Object.entries(EN_TO_AR_KEY_MAP)) {
  if (arVal.length === 1) {
    AR_TO_EN_KEY_MAP[arVal] = enKey;
  }
}
Object.assign(AR_TO_EN_KEY_MAP, SHIFTED_AR_TO_EN_KEY_MAP);

const LATIN_LAYOUT_TOKEN_RE = /^[A-Za-z0-9\[\];',./`\-+]+$/;
const HAS_ARABIC_LAYOUT_CHAR_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF÷×‘’]/;
const EDGE_NOISE_RE = /^[\s"“”(){}!؟?:*#]+|[\s"“”(){}!؟?:*#]+$/g;
const PURE_NUM_RE = /^\d+(?:\.\d+)?$/;
const LAYOUT_PUNCT_RE = /[\[\];',./`]/;

export function convertArToEnLayout(text: string, lamAlefAsB = true): string {
  if (!text) return '';
  let out = '';
  let i = 0;
  const n = text.length;
  while (i < n) {
    if (lamAlefAsB && i + 1 < n) {
      const pair = text.slice(i, i + 2);
      let matched = false;
      for (const [lig, enEq] of AR_LIGATURES_TO_EN) {
        if (pair === lig) {
          out += enEq;
          i += 2;
          matched = true;
          break;
        }
      }
      if (matched) continue;
    }
    const ch = text[i];
    out += AR_TO_EN_KEY_MAP[ch] ?? ch.toLowerCase();
    i++;
  }
  return out;
}

export function convertEnToArLayout(text: string): string {
  if (!text) return '';
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const low = text[i].toLowerCase();
    out += EN_TO_AR_KEY_MAP[low] ?? text[i];
  }
  return out;
}

export function buildPrefixIndex(vocabWords: Iterable<string>, prefixLen = 3): Map<string, string[]> {
  const buckets = new Map<string, Set<string>>();
  for (const w of vocabWords) {
    if (!w || w.length < prefixLen || PURE_NUM_RE.test(w)) continue;
    const pref = w.slice(0, prefixLen);
    let s = buckets.get(pref);
    if (!s) {
      s = new Set<string>();
      buckets.set(pref, s);
    }
    s.add(w);
  }
  const out = new Map<string, string[]>();
  for (const [k, s] of buckets.entries()) {
    out.set(k, Array.from(s).sort());
  }
  return out;
}

function getPrefixHits(token: string, prefixIndex?: Map<string, string[]>): string[] {
  if (!prefixIndex || token.length < 3) return [];
  const bucket = prefixIndex.get(token.slice(0, 3));
  if (!bucket) return [];
  return bucket.filter((w) => w.startsWith(token));
}

function generateLayoutCandidates(rawTok: string): Array<[string, 'ar_to_en' | 'en_to_ar']> {
  const cands: Array<[string, 'ar_to_en' | 'en_to_ar']> = [];
  const seen = new Set<string>();
  const hasAr = HAS_ARABIC_LAYOUT_CHAR_RE.test(rawTok);
  const hasLat = RE_LATIN.test(rawTok);

  if (hasAr) {
    const enB = convertArToEnLayout(rawTok, true);
    if (enB && enB !== rawTok && !seen.has(enB)) {
      seen.add(enB);
      cands.push([enB, 'ar_to_en']);
    }
    if (rawTok.includes('لا')) {
      const enGh = convertArToEnLayout(rawTok, false);
      if (enGh && enGh !== rawTok && !seen.has(enGh)) {
        seen.add(enGh);
        cands.push([enGh, 'ar_to_en']);
      }
    }
  }

  if (hasLat && !hasAr && LATIN_LAYOUT_TOKEN_RE.test(rawTok)) {
    const arConv = convertEnToArLayout(rawTok);
    if (arConv && arConv !== rawTok && !seen.has(arConv)) {
      seen.add(arConv);
      cands.push([arConv, 'en_to_ar']);
    }
  }

  return cands;
}

export interface KeyboardRecoveryContext {
  vocabCounts: Map<string, number>;
  titleCatVocab: Set<string>;
  codeSet?: Set<string>;
  protectedLexiconWords?: Set<string>;
  catalogTypoFixes?: Map<string, string>;
  intentWords?: Set<string>;
  prefixIndex?: Map<string, string[]>;
  spellCorrectFn?: (token: string) => { corrected: string; similarity: number; editDistance: number } | null;
}

export function recoverKeyboardLayoutQuery(
  rawQuery: string,
  ctx: KeyboardRecoveryContext,
): { query: string; corrections: LayoutCorrection[] } {
  if (!rawQuery || !rawQuery.trim()) return { query: rawQuery || '', corrections: [] };

  const codeSet = ctx.codeSet ?? new Set<string>();
  const protectedWords = ctx.protectedLexiconWords ?? new Set<string>();
  const typoFixes = ctx.catalogTypoFixes ?? new Map<string, string>();
  const intents = ctx.intentWords ?? new Set<string>();

  const knownExactScore = (tokNorm: string): number => {
    if (!tokNorm) return 0;
    if (codeSet.has(tokNorm)) return 130;
    if (protectedWords.has(tokNorm) || CONVERSATIONAL_STOPWORDS.has(tokNorm) || intents.has(tokNorm)) return 115;
    if (ctx.titleCatVocab.has(tokNorm)) return 100 + Math.min(ctx.vocabCounts.get(tokNorm) || 1, 50);
    const vf = ctx.vocabCounts.get(tokNorm) || 0;
    if (vf > 0) return 85 + Math.min(vf, 40);
    if (typoFixes.has(tokNorm)) return 90;
    return 0;
  };

  const isRawRecognized = (rawTok: string, rawNorm: string): boolean => {
    if (!rawNorm || PURE_NUM_RE.test(rawNorm)) return true;
    if (RE_LATIN.test(rawTok) && LAYOUT_PUNCT_RE.test(rawTok)) {
      if (/^\d+(?:\.\d+)+$/.test(rawTok) || codeSet.has(rawTok.toLowerCase())) return true;
      return false;
    }
    if (knownExactScore(rawNorm) > 0) return true;
    if (rawNorm.length >= 3 && getPrefixHits(rawNorm, ctx.prefixIndex).length > 0) return true;
    return false;
  };

  const rawParts = rawQuery.trim().split(/\s+/);
  const outParts: string[] = [];
  const corrections: LayoutCorrection[] = [];

  for (const part of rawParts) {
    const stripped = part.replace(EDGE_NOISE_RE, '');
    if (!stripped) {
      outParts.push(part);
      continue;
    }

    const rawNorm = normalizeText(stripped, true);
    if (isRawRecognized(stripped, rawNorm)) {
      outParts.push(part);
      continue;
    }

    const candidates = generateLayoutCandidates(stripped);
    if (candidates.length === 0) {
      outParts.push(part);
      continue;
    }

    let bestScore = -Infinity;
    let bestTarget = '';
    let bestCorrection: LayoutCorrection | null = null;

    for (const [candRaw, direction] of candidates) {
      const candNorm = normalizeText(candRaw, true);
      if (!candNorm) continue;
      if (direction === 'ar_to_en' && RE_ARABIC.test(candNorm)) continue;
      if (direction === 'en_to_ar' && !RE_ARABIC.test(candNorm)) continue;

      const exactSc = knownExactScore(candNorm);
      if (exactSc > 0) {
        let target = candNorm;
        let matchType: LayoutCorrection['match_type'] = 'exact_vocab';
        const fixed = typoFixes.get(candNorm);
        if (fixed) {
          target = fixed;
          matchType = 'catalog_typo';
        } else if (protectedWords.has(candNorm) || CONVERSATIONAL_STOPWORDS.has(candNorm) || intents.has(candNorm)) {
          matchType = 'lexicon_intent';
        }
        if (candNorm.length === 2 && matchType !== 'lexicon_intent' && matchType !== 'exact_vocab') {
          continue;
        }
        const score = exactSc;
        if (score > bestScore) {
          bestScore = score;
          bestTarget = target;
          bestCorrection = {
            original: stripped,
            converted: target,
            direction,
            match_type: matchType,
            confidence: Math.min(0.99, Math.round((0.8 + exactSc / 700) * 1000) / 1000),
          };
        }
        continue;
      }

      if (candNorm.length >= 3) {
        const prefHits = getPrefixHits(candNorm, ctx.prefixIndex);
        if (prefHits.length > 0) {
          const score = 70 + Math.min(prefHits.length, 25);
          if (score > bestScore) {
            bestScore = score;
            bestTarget = candNorm;
            bestCorrection = {
              original: stripped,
              converted: candNorm,
              direction,
              match_type: 'prefix_vocab',
              confidence: Math.min(0.93, Math.round((0.75 + Math.min(prefHits.length, 15) * 0.01) * 1000) / 1000),
            };
          }
          continue;
        }
      }

      if (candNorm.length >= 4 && ctx.spellCorrectFn) {
        const sp = ctx.spellCorrectFn(candNorm);
        if (sp) {
          const candFreq = ctx.vocabCounts.get(sp.corrected) || 0;
          if (sp.similarity >= 0.72 && candFreq >= 2) {
            const score = 50 + sp.similarity * 20 + Math.min(candFreq, 10) * 0.5;
            if (score > bestScore) {
              bestScore = score;
              bestTarget = sp.corrected;
              bestCorrection = {
                original: stripped,
                converted: sp.corrected,
                direction,
                match_type: 'spell_dp',
                confidence: Math.min(0.9, Math.round(sp.similarity * 0.92 * 1000) / 1000),
              };
            }
          }
        }
      }
    }

    if (bestCorrection) {
      outParts.push(bestTarget);
      corrections.push(bestCorrection);
    } else {
      outParts.push(part);
    }
  }

  return { query: outParts.join(' '), corrections };
}
