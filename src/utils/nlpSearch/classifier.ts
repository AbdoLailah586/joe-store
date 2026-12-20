/**
 * Store-Specific Classic ML Category Classifier (Lecture 2: Multinomial Naïve Bayes + Rocchio Centroids).
 * Runs in milliseconds in both browser and Node.js serverless runtimes with zero dependencies.
 */

import { tokenizeCharNgrams } from './preprocessing.js';
import type { CatalogProduct, CategoryMetadata, PredictedCategory } from './schema.js';

function wordBigrams(text: string): string[] {
  const words = (text || '').split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    out.push(`w:${words[i]}`);
    if (i + 1 < words.length) out.push(`w2:${words[i]}_${words[i + 1]}`);
  }
  return out;
}

export class StoreCategoryClassifier {
  public classes: string[] = [];
  private catLabels = new Map<string, { ar: string; en: string }>();
  private idf = new Map<string, number>();
  private classPriors: number[] = [];
  private nbTotals: number[] = [];
  private nbFeatureCounts: Array<Map<string, number>> = [];
  private nbVocabSize = 1;
  private centroidPostings = new Map<string, Array<[number, number]>>();

  public fit(
    products: CatalogProduct[],
    productTexts: string[],
    categories: CategoryMetadata[] = [],
  ): this {
    this.catLabels.clear();
    for (const c of categories) {
      this.catLabels.set(c.id, { ar: c.name_ar || c.id, en: c.name_en || c.id });
    }

    const trainFeatures: string[][] = [];
    const trainLabels: string[] = [];
    const classCounts = new Map<string, number>();

    const addRow = (cid: string, text: string) => {
      const wFeats = wordBigrams(text).slice(0, 48);
      const cFeats = tokenizeCharNgrams(text, 3, 4).slice(0, 32).map((g) => `c:${g}`);
      const feats = wFeats.concat(cFeats);
      if (feats.length === 0) return;
      trainFeatures.push(feats);
      trainLabels.push(cid);
      classCounts.set(cid, (classCounts.get(cid) || 0) + 1);
    };

    for (let i = 0; i < products.length; i++) {
      const p = products[i];
      const cid = p.category_id || 'general';
      if (!this.catLabels.has(cid)) {
        this.catLabels.set(cid, { ar: p.category_ar || cid, en: p.category_en || cid });
      }
      addRow(cid, productTexts[i] || '');
    }

    // Category anchor augmentation (Lecture 2) so 1-item categories remain balanced
    for (const c of categories) {
      const meta = `${c.id} ${c.name_ar || ''} ${c.name_en || ''} ${c.description || ''}`.trim();
      if (meta) {
        addRow(c.id, meta);
        addRow(c.id, meta);
      }
    }

    this.classes = Array.from(classCounts.keys()).sort();
    if (this.classes.length < 2 || trainFeatures.length === 0) {
      return this;
    }

    const classIdxMap = new Map(this.classes.map((c, idx) => [c, idx]));
    const nDocs = trainFeatures.length;

    // Document frequencies for TF-IDF + Multinomial NB feature counts
    const df = new Map<string, number>();
    this.nbFeatureCounts = this.classes.map(() => new Map<string, number>());
    this.nbTotals = new Array<number>(this.classes.length).fill(0);

    for (let i = 0; i < nDocs; i++) {
      const ci = classIdxMap.get(trainLabels[i])!;
      const feats = trainFeatures[i];
      const seenDoc = new Set<string>();
      const nbMap = this.nbFeatureCounts[ci];

      for (const f of feats) {
        seenDoc.add(f);
        const w = f.startsWith('c:') ? 0.35 : 1.0;
        nbMap.set(f, (nbMap.get(f) || 0) + w);
        this.nbTotals[ci] += w;
      }
      for (const f of seenDoc) {
        df.set(f, (df.get(f) || 0) + 1);
      }
    }

    this.nbVocabSize = Math.max(df.size, 1);
    this.idf.clear();
    for (const [f, count] of df.entries()) {
      this.idf.set(f, Math.log((1 + nDocs) / (1 + count)) + 1);
    }

    // Balanced smoothed priors so dominant categories do not drown smaller ones
    this.classPriors = this.classes.map((c) => {
      const cnt = classCounts.get(c) || 1;
      // dampened prior (sqrt scaling acts similarly to class_weight='balanced')
      return Math.log(Math.sqrt(cnt) / nDocs);
    });

    // Build L2-normalized Rocchio category centroids & inverted postings
    const rawCentroids: Array<Map<string, number>> = this.classes.map(() => new Map<string, number>());
    for (let i = 0; i < nDocs; i++) {
      const ci = classIdxMap.get(trainLabels[i])!;
      const cMap = rawCentroids[ci];
      const tf = new Map<string, number>();
      for (const f of trainFeatures[i]) tf.set(f, (tf.get(f) || 0) + 1);

      let sq = 0;
      const weighted: Array<[string, number]> = [];
      for (const [f, count] of tf.entries()) {
        const wScale = f.startsWith('c:') ? 0.25 : 0.75;
        const val = (1 + Math.log(count)) * (this.idf.get(f) || 1) * wScale;
        weighted.push([f, val]);
        sq += val * val;
      }
      const dNorm = Math.sqrt(sq) || 1;
      for (const [f, val] of weighted) {
        cMap.set(f, (cMap.get(f) || 0) + val / dNorm);
      }
    }

    this.centroidPostings.clear();
    for (let ci = 0; ci < this.classes.length; ci++) {
      const cMap = rawCentroids[ci];
      let sq = 0;
      for (const v of cMap.values()) sq += v * v;
      const cNorm = Math.sqrt(sq) || 1;
      for (const [f, v] of cMap.entries()) {
        let post = this.centroidPostings.get(f);
        if (!post) {
          post = [];
          this.centroidPostings.set(f, post);
        }
        post.push([ci, v / cNorm]);
      }
    }

    return this;
  }

  public predictQueryCategories(queryText: string, topK = 3): PredictedCategory[] {
    if (this.classes.length < 2 || !queryText || !queryText.trim()) return [];
    const wFeats = wordBigrams(queryText);
    const cFeats = tokenizeCharNgrams(queryText, 3, 4).slice(0, 32).map((g) => `c:${g}`);
    const feats = wFeats.concat(cFeats);
    const tf = new Map<string, number>();
    let knownWordCount = 0;
    let knownCharCount = 0;
    for (const f of feats) {
      if (this.idf.has(f)) {
        if (f.startsWith('c:')) knownCharCount++;
        else knownWordCount++;
      }
      tf.set(f, (tf.get(f) || 0) + 1);
    }
    if (knownWordCount === 0 && (cFeats.length === 0 || knownCharCount / cFeats.length < 0.55)) {
      return [];
    }

    // 1. Multinomial Naive Bayes log-posterior with Laplace smoothing (alpha=0.5)
    const alpha = 0.5;
    const logProbs = new Float64Array(this.classes.length);
    for (let ci = 0; ci < this.classes.length; ci++) {
      let lp = this.classPriors[ci];
      const denom = this.nbTotals[ci] + alpha * this.nbVocabSize;
      const nbMap = this.nbFeatureCounts[ci];
      for (const [f, count] of tf.entries()) {
        if (!this.idf.has(f)) continue;
        const w = f.startsWith('c:') ? 0.35 : 1.0;
        lp += (1 + Math.log(count)) * Math.log(((nbMap.get(f) || 0) + alpha) / denom) * w;
      }
      logProbs[ci] = lp;
    }

    let maxLp = -Infinity;
    for (let ci = 0; ci < logProbs.length; ci++) {
      if (logProbs[ci] > maxLp) maxLp = logProbs[ci];
    }
    let expSum = 0;
    const nbProbs = new Float64Array(this.classes.length);
    for (let ci = 0; ci < logProbs.length; ci++) {
      const e = Math.exp(Math.max(-40, logProbs[ci] - maxLp));
      nbProbs[ci] = e;
      expSum += e;
    }
    for (let ci = 0; ci < nbProbs.length; ci++) {
      nbProbs[ci] /= expSum || 1;
    }

    // 2. Rocchio Category Centroid Cosine Similarity
    const qWeights: Array<[string, number]> = [];
    let qSq = 0;
    for (const [f, count] of tf.entries()) {
      const idfVal = this.idf.get(f);
      if (!idfVal) continue;
      const wScale = f.startsWith('c:') ? 0.25 : 0.75;
      const val = (1 + Math.log(count)) * idfVal * wScale;
      qWeights.push([f, val]);
      qSq += val * val;
    }
    const qNorm = Math.sqrt(qSq) || 1;
    const centroidSims = new Float64Array(this.classes.length);
    for (const [f, val] of qWeights) {
      const post = this.centroidPostings.get(f);
      if (!post) continue;
      const qv = val / qNorm;
      for (const [ci, cv] of post) {
        centroidSims[ci] += qv * cv;
      }
    }

    const uniform = 1 / this.classes.length;
    const scored: Array<{ ci: number; score: number; prob: number; csim: number }> = [];
    for (let ci = 0; ci < this.classes.length; ci++) {
      const csim = Math.max(0, Math.min(1, centroidSims[ci]));
      const prob = nbProbs[ci];
      const blended = 0.6 * prob + 0.4 * csim;
      if (blended > Math.max(uniform * 1.35, 0.18) || csim >= 0.26) {
        scored.push({ ci, score: blended, prob, csim });
      }
    }
    scored.sort((a, b) => b.score - a.score);

    return scored.slice(0, topK).map(({ ci, score, prob, csim }) => {
      const cid = this.classes[ci];
      const meta = this.catLabels.get(cid) || { ar: cid, en: cid };
      return {
        category_id: cid,
        name_ar: meta.ar,
        name_en: meta.en,
        confidence: Math.round(score * 1000) / 1000,
        nb_prob: Math.round(prob * 1000) / 1000,
        centroid_sim: Math.round(csim * 1000) / 1000,
      };
    });
  }
}
