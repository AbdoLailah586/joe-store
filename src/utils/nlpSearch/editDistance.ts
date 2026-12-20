/** Minimum Edit Distance (DP + Backtrace) and Phonetic Spell Corrector (Lecture 4). */

import { RE_ARABIC, normalizeArabic, normalizeText } from './preprocessing.js';
import type { SpellCorrection } from './schema.js';

export function minEditDistance(
  source: string,
  target: string,
  insCost = 1,
  delCost = 1,
  subCost = 2,
  withBacktrace = false,
): { distance: number; ops: string[] } {
  const n = source.length;
  const m = target.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));

  for (let i = 1; i <= n; i++) dp[i][0] = i * delCost;
  for (let j = 1; j <= m; j++) dp[0][j] = j * insCost;

  for (let i = 1; i <= n; i++) {
    const sCh = source[i - 1];
    for (let j = 1; j <= m; j++) {
      const tCh = target[j - 1];
      const costSub = sCh === tCh ? 0 : subCost;
      dp[i][j] = Math.min(
        dp[i - 1][j] + delCost,
        dp[i][j - 1] + insCost,
        dp[i - 1][j - 1] + costSub,
      );
    }
  }

  const distance = dp[n][m];
  if (!withBacktrace) return { distance, ops: [] };

  const ops: string[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const sCh = source[i - 1];
      const tCh = target[j - 1];
      const costSub = sCh === tCh ? 0 : subCost;
      if (dp[i][j] === dp[i - 1][j - 1] + costSub) {
        ops.push(sCh === tCh ? `KEEP('${sCh}')` : `SUB('${sCh}'->'${tCh}')`);
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && dp[i][j] === dp[i - 1][j] + delCost) {
      ops.push(`DEL('${source[i - 1]}')`);
      i--;
    } else {
      ops.push(`INS('${target[j - 1]}')`);
      j--;
    }
  }
  ops.reverse();
  return { distance, ops };
}

export function damerauLevenshteinDistance(source: string, target: string): number {
  const n = source.length;
  const m = target.length;
  if (n === 0) return m;
  if (m === 0) return n;

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const cost = source[i - 1] === target[j - 1] ? 0 : 1;
      let best = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && source[i - 1] === target[j - 2] && source[i - 2] === target[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = best;
    }
  }
  return dp[n][m];
}

export function phoneticSkeleton(token: string): string {
  let t = normalizeText(token, false);
  if (t.length <= 3) return t;

  if (RE_ARABIC.test(t)) {
    t = normalizeArabic(t);
    const first = t[0];
    const rest = t.slice(1).replace(/[اوي]/g, '');
    return (first + rest).replace(/(.)\1+/g, '$1');
  }

  t = t.replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/qu/g, 'kw');
  const first = t[0];
  const rest = t.slice(1).replace(/[aeiouyh]/g, '');
  return (first + rest).replace(/(.)\1+/g, '$1');
}

function charBigrams(word: string): string[] {
  const padded = `<${word}>`;
  const set = new Set<string>();
  for (let i = 0; i < padded.length - 1; i++) {
    set.add(padded.slice(i, i + 2));
  }
  return Array.from(set);
}

const PURE_DIGITS = /^\d+$/;

export class VocabularySpellCorrector {
  public vocabCounts: Map<string, number> = new Map();
  private bigramIndex: Map<string, string[]> = new Map();
  private phoneticIndex: Map<string, string[]> = new Map();

  public fit(corpusTokens: string[][], extraVocab?: Map<string, number>): this {
    const counts = new Map<string, number>();
    for (const docTokens of corpusTokens) {
      for (const tok of docTokens) {
        if (tok && !PURE_DIGITS.test(tok)) {
          counts.set(tok, (counts.get(tok) || 0) + 1);
        }
      }
    }
    if (extraVocab) {
      for (const [w, c] of extraVocab.entries()) {
        if (w && !PURE_DIGITS.test(w)) {
          counts.set(w, (counts.get(w) || 0) + c);
        }
      }
    }
    this.vocabCounts = counts;
    this.buildIndex();
    return this;
  }

  private buildIndex(): void {
    this.bigramIndex.clear();
    this.phoneticIndex.clear();
    for (const word of this.vocabCounts.keys()) {
      if (!word || PURE_DIGITS.test(word) || word.length < 3) continue;
      for (const bg of charBigrams(word)) {
        let arr = this.bigramIndex.get(bg);
        if (!arr) {
          arr = [];
          this.bigramIndex.set(bg, arr);
        }
        arr.push(word);
      }
      const skel = phoneticSkeleton(word);
      if (skel.length >= 3) {
        let arr = this.phoneticIndex.get(skel);
        if (!arr) {
          arr = [];
          this.phoneticIndex.set(skel, arr);
        }
        arr.push(word);
      }
    }
  }

  public correctToken(token: string, protectedWords?: Set<string>): SpellCorrection | null {
    const norm = normalizeText(token, false);
    if (!norm || PURE_DIGITS.test(norm) || norm.length < 4) return null;
    if (protectedWords && protectedWords.has(norm)) return null;
    if ((this.vocabCounts.get(norm) || 0) >= 1) return null;

    const maxLenDiff = norm.length <= 7 ? 2 : 3;
    const bgHits = new Map<string, number>();
    for (const bg of charBigrams(norm)) {
      const words = this.bigramIndex.get(bg);
      if (!words) continue;
      for (const w of words) {
        if (Math.abs(w.length - norm.length) <= maxLenDiff) {
          bgHits.set(w, (bgHits.get(w) || 0) + 1);
        }
      }
    }

    const candidates = new Set<string>();
    const topBg = Array.from(bgHits.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 90);
    for (const [w] of topBg) candidates.add(w);

    const skel = phoneticSkeleton(norm);
    const phonHits = this.phoneticIndex.get(skel);
    if (phonHits) {
      for (const w of phonHits) candidates.add(w);
    }

    const isAr = RE_ARABIC.test(norm);
    const sameScript: string[] = [];
    for (const w of candidates) {
      if (RE_ARABIC.test(w) === isAr) sameScript.push(w);
    }
    const pool = sameScript.length > 0 ? sameScript : Array.from(candidates);
    if (pool.length === 0) return null;

    const maxTypoDist = norm.length <= 6 ? 1 : norm.length <= 9 ? 2 : 3;
    let bestWord: string | null = null;
    let bestRankScore = Infinity;
    let bestNegFreq = Infinity;
    let bestSim = 0;

    for (const cand of pool) {
      const td = damerauLevenshteinDistance(norm, cand);
      const sameFirst = norm[0] === cand[0];
      const freq = this.vocabCounts.get(cand) || 0;
      const skelMatch =
        phoneticSkeleton(cand) === skel &&
        (skel.length >= 4 || (skel.length >= 3 && norm.length >= 5 && cand.length >= 5 && sameFirst));

      let allowed = maxTypoDist;
      if (skelMatch) {
        allowed = Math.min(3, maxTypoDist + 1);
      } else if (norm.length >= 6 && sameFirst && freq >= 5 && cand.length >= 6) {
        allowed = Math.max(allowed, 2);
      }
      if (td > allowed) continue;
      if (norm.length <= 6 && !sameFirst && !(skelMatch && freq >= 4)) continue;

      const maxLen = Math.max(norm.length, cand.length);
      const sim = 1 - td / maxLen;
      const minSim = skelMatch ? 0.55 : 0.70;
      if (sim < minSim) continue;
      if (norm.length <= 6 && freq < 2 && !skelMatch) continue;

      const firstPen = sameFirst ? 0 : 0.35;
      const skelBonus = skelMatch ? -0.65 : 0;
      const rankScore = td + firstPen + skelBonus;
      const negFreq = -freq;

      if (rankScore < bestRankScore || (rankScore === bestRankScore && negFreq < bestNegFreq)) {
        bestRankScore = rankScore;
        bestNegFreq = negFreq;
        bestSim = sim;
        bestWord = cand;
      }
    }

    if (!bestWord) return null;

    const { distance, ops } = minEditDistance(norm, bestWord, 1, 1, 2, true);
    return {
      original: token,
      corrected: bestWord,
      edit_distance: distance,
      similarity: Math.round(bestSim * 1000) / 1000,
      backtrace_ops: ops,
      method: phoneticSkeleton(bestWord) === skel ? 'phonetic+med_dp' : 'med_dp',
    };
  }
}
