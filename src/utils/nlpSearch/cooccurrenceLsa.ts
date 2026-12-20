/** Word-Context Co-occurrence Matrix (+-window), PPMI/Log-Cosine Neighbors, and Heaps' Law Analytics (Lectures 3, 6, 8). */

export class CooccurrenceIndex {
  public readonly windowSize: number;
  public readonly maxVocab: number;
  private wordVectors: Map<string, Map<string, number>> = new Map();
  private invertedContexts: Map<string, Array<[string, number]>> = new Map();

  constructor(windowSize = 4, maxVocab = 2500) {
    this.windowSize = windowSize;
    this.maxVocab = maxVocab;
  }

  public fit(docTokenLists: string[][]): this {
    const wordFreq = new Map<string, number>();
    for (const tokens of docTokenLists) {
      const cap = Math.min(tokens.length, 45);
      for (let i = 0; i < cap; i++) {
        const t = tokens[i];
        if (t && t.length >= 2) {
          wordFreq.set(t, (wordFreq.get(t) || 0) + 1);
        }
      }
    }

    const topWords = new Set(
      Array.from(wordFreq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, this.maxVocab)
        .map(([w]) => w),
    );

    const coocRaw = new Map<string, Map<string, number>>();
    for (const tokens of docTokenLists) {
      const clean: string[] = [];
      const seen = new Set<string>();
      const cap = Math.min(tokens.length, 45);
      for (let i = 0; i < cap; i++) {
        const t = tokens[i];
        if (t && t.length >= 2 && topWords.has(t) && !seen.has(t)) {
          seen.add(t);
          clean.push(t);
        }
      }
      const n = clean.length;
      for (let idx = 0; idx < n; idx++) {
        const target = clean[idx];
        let row = coocRaw.get(target);
        if (!row) {
          row = new Map<string, number>();
          coocRaw.set(target, row);
        }
        const lo = Math.max(0, idx - this.windowSize);
        const hi = Math.min(n, idx + this.windowSize + 1);
        for (let j = lo; j < hi; j++) {
          if (j !== idx) {
            const ctx = clean[j];
            row.set(ctx, (row.get(ctx) || 0) + 1);
          }
        }
      }
    }

    // Build log(1 + count) L2-normalized row vectors and inverted context postings (fast sparse cosine)
    this.wordVectors.clear();
    this.invertedContexts.clear();

    for (const [w, rawRow] of coocRaw.entries()) {
      let sqSum = 0;
      const weighted: Array<[string, number]> = [];
      // Keep top 48 contexts per word for fast browser/serverless memory & cosine lookup
      const topCtx = Array.from(rawRow.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 48);

      for (const [ctx, cnt] of topCtx) {
        const val = Math.log1p(cnt);
        weighted.push([ctx, val]);
        sqSum += val * val;
      }
      const norm = Math.sqrt(sqSum);
      if (norm === 0) continue;

      const vec = new Map<string, number>();
      for (const [ctx, val] of weighted) {
        const nv = val / norm;
        vec.set(ctx, nv);
        let inv = this.invertedContexts.get(ctx);
        if (!inv) {
          inv = [];
          this.invertedContexts.set(ctx, inv);
        }
        inv.push([w, nv]);
      }
      this.wordVectors.set(w, vec);
    }

    return this;
  }

  public relatedWords(word: string, topK = 5, minSim = 0.45): Array<{ word: string; cosine: number }> {
    const vec = this.wordVectors.get(word);
    if (!vec) return [];
    const scores = new Map<string, number>();

    for (const [ctx, wVal] of vec.entries()) {
      const postings = this.invertedContexts.get(ctx);
      if (!postings) continue;
      for (const [other, oVal] of postings) {
        if (other === word) continue;
        scores.set(other, (scores.get(other) || 0) + wVal * oVal);
      }
    }

    const out: Array<{ word: string; cosine: number }> = [];
    for (const [other, sim] of scores.entries()) {
      if (sim >= minSim) out.push({ word: other, cosine: sim });
    }
    out.sort((a, b) => b.cosine - a.cosine);
    return out.slice(0, topK);
  }

  public get vocabSize(): number {
    return this.wordVectors.size;
  }
}

export function computeCorpusHeapsStats(docTokenLists: string[][]): {
  total_documents: number;
  total_tokens_N: number;
  vocabulary_size_V: number;
  type_token_ratio: number;
  heaps_k: number;
  heaps_beta: number;
} {
  const seen = new Set<string>();
  let totalTokens = 0;
  const checkpoints: Array<[number, number]> = [];
  const step = Math.max(1, Math.floor(docTokenLists.length / 10));

  for (let i = 0; i < docTokenLists.length; i++) {
    for (const tok of docTokenLists[i]) {
      if (tok) {
        totalTokens++;
        seen.add(tok);
      }
    }
    if ((i + 1) % step === 0 || i === docTokenLists.length - 1) {
      checkpoints.push([totalTokens, seen.size]);
    }
  }

  const vocabSize = seen.size;
  const pts = checkpoints.filter(([n, v]) => n > 1 && v > 1).map(([n, v]) => [Math.log(n), Math.log(v)]);
  let beta = 0;
  let kVal = 0;
  if (pts.length >= 2) {
    const meanX = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const meanY = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    let num = 0;
    let den = 0;
    for (const [x, y] of pts) {
      num += (x - meanX) * (y - meanY);
      den += (x - meanX) * (x - meanX);
    }
    if (den > 0) {
      const slope = num / den;
      const intercept = meanY - slope * meanX;
      beta = Math.round(slope * 10000) / 10000;
      kVal = Math.round(Math.exp(intercept) * 1000) / 1000;
    }
  }

  return {
    total_documents: docTokenLists.length,
    total_tokens_N: totalTokens,
    vocabulary_size_V: vocabSize,
    type_token_ratio: Math.round((vocabSize / Math.max(totalTokens, 1)) * 10000) / 10000,
    heaps_k: kVal,
    heaps_beta: beta,
  };
}
