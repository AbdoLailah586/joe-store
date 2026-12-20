/**
 * Sparse Inverted-Index Multi-Field Hybrid NLP Search Engine (Lectures 1-8).
 *
 * Executes ALL stages purely in TypeScript (browser & Node.js serverless, zero external DB/server):
 *   0. Bidirectional Arabic <-> English Physical Keyboard Layout Recovery
 *   1. Regex Intent & Constraint Extraction (price caps, offers, cheapest, expensive, in-stock)
 *   2. Arabic/English Normalization, Conversational Stopword Filtering, Stemming & Subwords
 *   3. DP Minimum Edit Distance + Phonetic Skeleton Spell Correction
 *   4. Layer 1 Bilingual Alignment, Synonym Bridge & 3-char Prefix Recovery
 *   5. Word-Context Co-occurrence Matrix (+-4 window) Cosine Neighbor Expansion
 *   6. Classic ML Category Prediction (Multinomial NB + Rocchio Centroids)
 *   7. Multi-Field Sublinear Log TF-IDF (Word 1-2 grams + Char 3-5 grams) + SKU/Model/Numeric Bonus
 *   8. OOD Rejection Gate & Intentional Ranking (with optional admin exact-substring safety net)
 */

import { BilingualLexicon } from './bilingualLexicon.js';
import { StoreCategoryClassifier } from './classifier.js';
import { CooccurrenceIndex, computeCorpusHeapsStats } from './cooccurrenceLsa.js';
import { VocabularySpellCorrector } from './editDistance.js';
import { INTENT_TRIGGER_WORDS, parseQueryIntent } from './intentParser.js';
import { buildPrefixIndex, recoverKeyboardLayoutQuery } from './keyboardLayout.js';
import { Layer1BilingualEnricher, type EnrichedCatalogProduct } from './layer1Bilingual.js';
import {
  normalizeText,
  tokenizeCharNgrams,
  tokenizeWords,
  uniquePreserveOrder,
} from './preprocessing.js';
import type {
  CatalogProduct,
  CategoryMetadata,
  LayoutCorrection,
  ParsedIntent,
  PredictedCategory,
  SearchHit,
  SearchResponse,
  SortIntent,
  SpellCorrection,
} from './schema.js';

/** Lightweight Sparse Sublinear Log TF-IDF Inverted Index (Lecture 7 & 8). */
class SparseTfidfField {
  public idf = new Map<string, number>();
  private postings = new Map<string, Array<[number, number]>>();
  private nDocs = 0;

  public fit(docs: string[][]): this {
    this.nDocs = docs.length;
    this.idf.clear();
    this.postings.clear();
    if (this.nDocs === 0) return this;

    const df = new Map<string, number>();
    const docTfs: Array<Map<string, number>> = new Array(this.nDocs);

    for (let d = 0; d < this.nDocs; d++) {
      const tf = new Map<string, number>();
      const terms = docs[d];
      for (let i = 0; i < terms.length; i++) {
        const t = terms[i];
        if (!t) continue;
        tf.set(t, (tf.get(t) || 0) + 1);
      }
      docTfs[d] = tf;
      for (const term of tf.keys()) {
        df.set(term, (df.get(term) || 0) + 1);
      }
    }

    for (const [term, count] of df.entries()) {
      this.idf.set(term, Math.log((1 + this.nDocs) / (1 + count)) + 1);
    }

    for (let d = 0; d < this.nDocs; d++) {
      const tf = docTfs[d];
      let sqSum = 0;
      const weighted: Array<[string, number]> = [];
      for (const [term, count] of tf.entries()) {
        const w = (1 + Math.log(count)) * (this.idf.get(term) || 1);
        weighted.push([term, w]);
        sqSum += w * w;
      }
      const norm = Math.sqrt(sqSum) || 1;
      for (const [term, w] of weighted) {
        let arr = this.postings.get(term);
        if (!arr) {
          arr = [];
          this.postings.set(term, arr);
        }
        arr.push([d, w / norm]);
      }
    }
    return this;
  }

  public similarities(queryTerms: string[]): Float32Array {
    const scores = new Float32Array(this.nDocs);
    if (queryTerms.length === 0 || this.nDocs === 0) return scores;

    const qTf = new Map<string, number>();
    for (const t of queryTerms) {
      if (this.idf.has(t)) qTf.set(t, (qTf.get(t) || 0) + 1);
    }
    if (qTf.size === 0) return scores;

    let qSq = 0;
    const qVec: Array<[string, number]> = [];
    for (const [t, c] of qTf.entries()) {
      const w = (1 + Math.log(c)) * (this.idf.get(t) || 1);
      qVec.push([t, w]);
      qSq += w * w;
    }
    const qNorm = Math.sqrt(qSq) || 1;

    for (const [t, w] of qVec) {
      const qw = w / qNorm;
      const post = this.postings.get(t);
      if (!post) continue;
      for (let i = 0; i < post.length; i++) {
        scores[post[i][0]] += qw * post[i][1];
      }
    }
    return scores;
  }

  public get vocabSize(): number {
    return this.idf.size;
  }
}

function buildWordNgrams(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    out.push(tokens[i]);
    if (i + 1 < tokens.length) out.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface SearchOptions {
  topK?: number;
  categoryFilter?: string | null;
  includeXray?: boolean;
  sortOverride?: SortIntent | 'default' | null;
  offersOverride?: boolean | null;
  minPriceOverride?: number | null;
  maxPriceOverride?: number | null;
  /** Set true for admin/ERP tables so exact substrings & codes always remain discoverable. */
  adminMode?: boolean;
  /** Skip regex intent price/offer hard filters (useful in ERP/admin search when searching item names containing numbers/words). */
  disableIntentFilters?: boolean;
}

export interface TrainedStoreBundle<T = CatalogProduct> {
  storeId: string;
  originalItems: T[];
  products: EnrichedCatalogProduct[];
  categories: CategoryMetadata[];
  titleWordIndex: SparseTfidfField;
  titleCharIndex: SparseTfidfField;
  catIndex: SparseTfidfField;
  detailIndex: SparseTfidfField | null;
  coocIndex: CooccurrenceIndex;
  categoryClf: StoreCategoryClassifier;
  spellCorrector: VocabularySpellCorrector;
  productTokenSets: Array<Set<string>>;
  productTitleTexts: string[];
  productRawSearchBlobs: string[];
  productCodes: Array<Set<string>>;
  allCodeSet: Set<string>;
  titleCatVocab: Set<string>;
  prefixIndex: Map<string, string[]>;
  protectedLexiconWords: Set<string>;
  heapsStats: ReturnType<typeof computeCorpusHeapsStats>;
}

export class StoreSearchTrainer {
  public readonly lexicon: BilingualLexicon;
  public readonly layer1: Layer1BilingualEnricher;

  constructor(lexicon?: BilingualLexicon) {
    this.lexicon = lexicon ?? new BilingualLexicon();
    this.layer1 = new Layer1BilingualEnricher(this.lexicon);
  }

  public train<T>(
    storeId: string,
    rawItems: T[],
    toCatalogProduct: (item: T) => CatalogProduct,
    rawCategories: CategoryMetadata[] = [],
  ): TrainedStoreBundle<T> {
    const rawProducts = rawItems.map(toCatalogProduct);
    const { products, categories } = this.layer1.enrichCatalog(rawProducts, rawCategories);

    const n = products.length;
    const titleWordDocs: string[][] = new Array(n);
    const titleCharDocs: string[][] = new Array(n);
    const catDocs: string[][] = new Array(n);
    const detailDocs: string[][] = new Array(n);
    const coocDocs: string[][] = new Array(n);
    const clfTexts: string[] = new Array(n);
    const productTokenSets: Array<Set<string>> = new Array(n);
    const productTitleTexts: string[] = new Array(n);
    const productRawSearchBlobs: string[] = new Array(n);
    const productCodes: Array<Set<string>> = new Array(n);
    const allCodeSet = new Set<string>();
    const titleCatVocab = new Set<string>();
    const extraVocab = new Map<string, number>();

    let hasAnyDetail = false;

    for (let i = 0; i < n; i++) {
      const p = products[i];
      const titleBlob = `${p.name_ar} ${p.name_en} ${p.name_raw} ${p.bilingual_aliases.join(' ')}`;
      const catBlob = `${p.category_id} ${p.category_ar} ${p.category_en} ${p.brand} ${(p.tags || []).join(' ')}`;

      const attrParts: string[] = [];
      if (p.attributes) {
        for (const [k, v] of Object.entries(p.attributes)) {
          if (Array.isArray(v)) {
            for (const x of v) if (x !== null && x !== undefined) attrParts.push(String(x));
          } else if (v && typeof v === 'object') {
            for (const [dk, dv] of Object.entries(v as Record<string, unknown>)) {
              if (dv !== null && dv !== undefined) attrParts.push(`${dk} ${String(dv)}`);
            }
          } else if (v !== null && v !== undefined && v !== '') {
            attrParts.push(String(v));
          }
        }
      }
      const detailBlob = `${p.description_ar} ${p.description_en} ${attrParts.join(' ')} ${p.offer_label || ''}`;

      const tToks = tokenizeWords(titleBlob, true, true, true).tokens;
      const cToks = tokenizeWords(catBlob, true, true, true).tokens;
      const dToks = tokenizeWords(detailBlob, true, true, true).tokens;

      if (dToks.length > 0) hasAnyDetail = true;

      const tStr = tToks.length > 0 ? tToks.join(' ') : p.id.toLowerCase();
      const titleRawNorm = normalizeText(`${p.name_ar} ${p.name_en} ${p.bilingual_aliases.join(' ')}`);
      const titleCharNorm = normalizeText(`${p.name_ar} ${p.name_en}`);

      titleWordDocs[i] = buildWordNgrams(tToks.length > 0 ? tToks : [p.id.toLowerCase()]);
      titleCharDocs[i] = tokenizeCharNgrams(titleCharNorm, 3, 5);
      catDocs[i] = buildWordNgrams(cToks.length > 0 ? cToks : ['general']);
      detailDocs[i] = buildWordNgrams(dToks.slice(0, 80));
      clfTexts[i] = `${tStr} ${dToks.slice(0, 30).join(' ')}`.trim();

      const merged = tToks.concat(cToks, dToks);
      coocDocs[i] = merged;
      productTokenSets[i] = new Set(merged);
      productTitleTexts[i] = titleRawNorm;

      for (const w of titleRawNorm.split(/\s+/)) {
        if (w) {
          titleCatVocab.add(w);
          if (w.length >= 3 && !/^\d+$/.test(w)) {
            extraVocab.set(w, (extraVocab.get(w) || 0) + 3);
          }
        }
      }
      for (const t of tToks) titleCatVocab.add(t);
      for (const c of cToks) titleCatVocab.add(c);

      const codes = new Set<string>();
      const addCode = (val: unknown) => {
        if (val === null || val === undefined) return;
        if (Array.isArray(val)) {
          for (const x of val) addCode(x);
          return;
        }
        const s = String(val).trim().toLowerCase();
        if (s) {
          codes.add(s);
          allCodeSet.add(s);
        }
      };
      addCode(p.id);
      if (p.codes) addCode(p.codes);
      if (p.attributes) {
        for (const key of ['sku', 'code', 'barcode', 'item_number', 'model_name', 'source_item_code', 'codes', 'variant_codes']) {
          addCode(p.attributes[key]);
        }
      }
      productCodes[i] = codes;
      productRawSearchBlobs[i] = normalizeText(
        `${p.name_ar} ${p.name_en} ${p.name_raw} ${p.brand} ${p.category_ar} ${p.category_en} ${Array.from(codes).join(' ')}`,
      );
    }

    for (const cm of categories) {
      for (const w of normalizeText(`${cm.name_ar || ''} ${cm.name_en || ''} ${cm.id}`).split(/\s+/)) {
        if (w && w.length >= 3) {
          titleCatVocab.add(w);
          extraVocab.set(w, (extraVocab.get(w) || 0) + 2);
        }
      }
    }

    const titleWordIndex = new SparseTfidfField().fit(titleWordDocs);
    const titleCharIndex = new SparseTfidfField().fit(titleCharDocs);
    const catIndex = new SparseTfidfField().fit(catDocs);
    const detailIndex = hasAnyDetail ? new SparseTfidfField().fit(detailDocs) : null;

    const coocIndex = new CooccurrenceIndex(4, 2500).fit(coocDocs);
    const categoryClf = new StoreCategoryClassifier().fit(products, clfTexts, categories);
    const spellCorrector = new VocabularySpellCorrector().fit(coocDocs, extraVocab);

    const protectedLexiconWords = new Set<string>(this.lexicon.tokenToGroup.keys());
    const prefixVocab = new Set<string>(titleCatVocab);
    for (const w of protectedLexiconWords) prefixVocab.add(w);
    for (const w of this.lexicon.catalogTypoFixes.keys()) prefixVocab.add(w);
    for (const w of allCodeSet) {
      if (w.length >= 3) prefixVocab.add(w);
    }
    const prefixIndex = buildPrefixIndex(prefixVocab, 3);

    return {
      storeId,
      originalItems: rawItems,
      products,
      categories,
      titleWordIndex,
      titleCharIndex,
      catIndex,
      detailIndex,
      coocIndex,
      categoryClf,
      spellCorrector,
      productTokenSets,
      productTitleTexts,
      productRawSearchBlobs,
      productCodes,
      allCodeSet,
      titleCatVocab,
      prefixIndex,
      protectedLexiconWords,
      heapsStats: computeCorpusHeapsStats(coocDocs),
    };
  }
}

export class StoreSearchEngine<T = CatalogProduct> {
  public readonly bundle: TrainedStoreBundle<T>;
  public readonly lexicon: BilingualLexicon;
  private readonly nDocs: number;
  private readonly prices: Float64Array;
  private readonly discounts: Float64Array;
  private readonly offers: Uint8Array;
  private readonly inStock: Uint8Array;
  private readonly ratings: Float64Array;
  private readonly featured: Uint8Array;
  private readonly categories: string[];

  constructor(bundle: TrainedStoreBundle<T>, lexicon?: BilingualLexicon) {
    this.bundle = bundle;
    this.lexicon = lexicon ?? new BilingualLexicon();
    this.nDocs = bundle.products.length;

    this.prices = new Float64Array(this.nDocs);
    this.discounts = new Float64Array(this.nDocs);
    this.offers = new Uint8Array(this.nDocs);
    this.inStock = new Uint8Array(this.nDocs);
    this.ratings = new Float64Array(this.nDocs);
    this.featured = new Uint8Array(this.nDocs);
    this.categories = new Array<string>(this.nDocs);

    for (let i = 0; i < this.nDocs; i++) {
      const p = bundle.products[i];
      this.prices[i] = Number(p.price || 0);
      this.discounts[i] = Number(p.discount_percent || 0);
      this.offers[i] = p.is_on_offer ? 1 : 0;
      this.inStock[i] = p.in_stock !== false && (p.stock === null || p.stock === undefined || p.stock > 0) ? 1 : 0;
      this.ratings[i] = Number(p.rating || 0);
      this.featured[i] = p.is_featured || p.is_best_seller ? 1 : 0;
      this.categories[i] = p.category_id || 'general';
    }
  }

  private expandBilingualSynonyms(tokens: string[], rawPhrase: string): string[] {
    const expanded: string[] = [];
    const phraseNorm = normalizeText(rawPhrase);
    const exactGrp = this.lexicon.phraseToGroup.get(phraseNorm);
    if (exactGrp) expanded.push(...exactGrp);

    for (let i = 0; i < tokens.length - 1; i++) {
      const bg = `${tokens[i]} ${tokens[i + 1]}`;
      const g = this.lexicon.phraseToGroup.get(bg);
      if (g) expanded.push(...g);
    }

    for (const tok of tokens) {
      const g = this.lexicon.tokenToGroup.get(tok);
      if (g) expanded.push(...g);
    }
    return uniquePreserveOrder(expanded);
  }

  public search(query: string, opts: SearchOptions = {}): SearchResponse<T> {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const rawQuery = (query || '').trim();
    const topK = opts.topK ?? this.nDocs;
    const includeXray = opts.includeXray ?? false;
    const adminMode = Boolean(opts.adminMode);
    const disableIntentFilters = Boolean(opts.disableIntentFilters);

    // 0. Bidirectional Arabic <-> English Keyboard Layout Recovery (runs BEFORE normalization!)
    const { query: layoutQuery, corrections: layoutCorrections } = recoverKeyboardLayoutQuery(rawQuery, {
      vocabCounts: this.bundle.spellCorrector.vocabCounts,
      titleCatVocab: this.bundle.titleCatVocab,
      codeSet: this.bundle.allCodeSet,
      protectedLexiconWords: this.bundle.protectedLexiconWords,
      catalogTypoFixes: this.lexicon.catalogTypoFixes,
      intentWords: INTENT_TRIGGER_WORDS,
      prefixIndex: this.bundle.prefixIndex,
      spellCorrectFn: (tok) => {
        const sc = this.bundle.spellCorrector.correctToken(tok, this.bundle.protectedLexiconWords);
        return sc ? { corrected: sc.corrected, similarity: sc.similarity, editDistance: sc.edit_distance } : null;
      },
    });

    // 1. Regex Intent & Constraint Extraction (Lecture 5)
    const intent: ParsedIntent = disableIntentFilters
      ? {
          raw_query: rawQuery,
          cleaned_query: normalizeText(layoutQuery),
          content_query: normalizeText(layoutQuery),
          want_offers: false,
          sort_by: 'relevance',
          min_price: null,
          max_price: null,
          in_stock_only: false,
          duration_hints: [],
          spec_tokens: [],
          numeric_tokens: normalizeText(layoutQuery).match(/\b\d+(?:\.\d+)?\b/g) || [],
          intent_triggers: [],
          removed_stopwords: [],
        }
      : parseQueryIntent(layoutQuery);

    if (opts.offersOverride !== undefined && opts.offersOverride !== null) {
      intent.want_offers = opts.offersOverride;
      if (opts.offersOverride && intent.sort_by === 'relevance') {
        intent.sort_by = 'discount_desc';
      }
    }
    if (opts.sortOverride && opts.sortOverride !== 'default') {
      intent.sort_by = opts.sortOverride;
    }
    if (opts.maxPriceOverride !== undefined && opts.maxPriceOverride !== null) {
      intent.max_price = opts.maxPriceOverride;
    }
    if (opts.minPriceOverride !== undefined && opts.minPriceOverride !== null) {
      intent.min_price = opts.minPriceOverride;
    }

    // 2. Preprocessing & Tokenization
    const contentQ = intent.content_query;
    const { removed: extraStops } = tokenizeWords(contentQ, !disableIntentFilters, true, true);
    const { tokens: baseSurfaceTokens } = tokenizeWords(contentQ, !disableIntentFilters, false, false);
    const allRemovedStops = uniquePreserveOrder([...intent.removed_stopwords, ...extraStops]);

    // 3. Minimum Edit Distance Spell Correction
    let titleCatHits = 0;
    for (const tok of baseSurfaceTokens) {
      if (
        this.bundle.protectedLexiconWords.has(tok) ||
        this.bundle.titleCatVocab.has(tok) ||
        this.bundle.allCodeSet.has(tok)
      ) {
        titleCatHits++;
      }
    }

    const corrections: SpellCorrection[] = [];
    const correctedSurface: string[] = [];
    for (const tok of baseSurfaceTokens) {
      if (this.bundle.protectedLexiconWords.has(tok)) {
        correctedSurface.push(tok);
        continue;
      }
      const corr = this.bundle.spellCorrector.correctToken(tok, this.bundle.protectedLexiconWords);
      if (corr) {
        const candFreq = this.bundle.spellCorrector.vocabCounts.get(corr.corrected) || 0;
        if (titleCatHits === 0 && baseSurfaceTokens.length >= 2 && !(corr.method === 'phonetic+med_dp' && candFreq >= 15)) {
          correctedSurface.push(tok);
          continue;
        }
        corrections.push(corr);
        correctedSurface.push(corr.corrected);
      } else {
        correctedSurface.push(tok);
      }
    }

    // Prefix expansion (handles 'ora' -> 'oraimo', 'خقش' -> 'ora' -> 'oraimo', partial typing in admin/POS/navbar)
    const prefixExpansions: string[] = [];
    let titleCatOrPrefixHits = 0;
    for (const tok of correctedSurface) {
      const exactKnown =
        this.bundle.protectedLexiconWords.has(tok) ||
        this.bundle.titleCatVocab.has(tok) ||
        this.bundle.allCodeSet.has(tok);
      const bucket = tok.length >= 3 ? this.bundle.prefixIndex.get(tok.slice(0, 3)) : undefined;
      const prefHits = bucket ? bucket.filter((w) => w.startsWith(tok)) : [];
      if (exactKnown || prefHits.length > 0) titleCatOrPrefixHits++;
      if (!exactKnown && prefHits.length > 0) {
        prefHits.sort(
          (a, b) => (this.bundle.spellCorrector.vocabCounts.get(b) || 0) - (this.bundle.spellCorrector.vocabCounts.get(a) || 0),
        );
        prefixExpansions.push(...prefHits.slice(0, 5));
      }
    }

    const queryTermCoverage =
      (Math.max(titleCatHits, titleCatOrPrefixHits) + corrections.length) / Math.max(baseSurfaceTokens.length, 1);

    const correctedQueryStr = correctedSurface.join(' ').trim();
    const expandedSurface = uniquePreserveOrder([...correctedSurface, ...prefixExpansions]);
    const correctedTokens = tokenizeWords(expandedSurface.join(' '), !disableIntentFilters, true, true).tokens;

    // 4. Bilingual Synonym & Word-Context Co-occurrence Expansion
    const synonymTerms = this.expandBilingualSynonyms([...correctedSurface, ...correctedTokens], correctedQueryStr);
    const synonymTokens = tokenizeWords(synonymTerms.join(' '), true, true, true).tokens;

    const coocNeighbors: Array<{ word: string; cosine: number }> = [];
    const correctedTokenSet = new Set(correctedTokens);
    for (const tok of correctedSurface) {
      coocNeighbors.push(...this.bundle.coocIndex.relatedWords(tok, 2, 0.52));
    }
    const coocTokens = uniquePreserveOrder(
      coocNeighbors.map((n) => n.word).filter((w) => !correctedTokenSet.has(w)),
    );

    const primaryTerms = uniquePreserveOrder([...correctedSurface, ...correctedTokens]);
    const expandedTerms = uniquePreserveOrder([...correctedTokens, ...synonymTokens, ...coocTokens]);
    const primaryQStr = primaryTerms.join(' ').trim();
    const expandedQStr = expandedTerms.join(' ').trim();

    // 5. Classic ML Category Prediction (Multinomial NB + Rocchio Centroids)
    // Guard: never run ML category guessing on completely out-of-domain queries with zero known/corrected tokens
    const hasVocabAnchor = titleCatOrPrefixHits > 0 || corrections.length > 0;
    const predCats: PredictedCategory[] = primaryQStr && hasVocabAnchor
      ? this.bundle.categoryClf.predictQueryCategories(`${primaryQStr} ${synonymTokens.slice(0, 6).join(' ')}`.trim(), 3)
      : [];
    const catBoostMap = new Map(predCats.map((c) => [c.category_id, c.confidence]));

    // 6. Compute Multi-Signal Relevance Scores across all N items
    const n = this.nDocs;
    const hasContent = primaryQStr.length > 0;

    let titleWordSim: Float32Array<ArrayBufferLike> = new Float32Array(n);
    let titleCharSim: Float32Array<ArrayBufferLike> = new Float32Array(n);
    let catTfidfSim: Float32Array<ArrayBufferLike> = new Float32Array(n);
    let detailSim: Float32Array<ArrayBufferLike> = new Float32Array(n);
    let coocDocSim: Float32Array<ArrayBufferLike> = new Float32Array(n);
    const catMlBoost = new Float32Array(n);
    const exactBonus = new Float32Array(n);
    const rawSubMatch = new Uint8Array(n);
    const relevance = new Float64Array(n);

    if (hasContent) {
      const pWordGrams = buildWordNgrams(primaryTerms);
      const eWordGrams = buildWordNgrams(expandedTerms);

      const simTwPrim = this.bundle.titleWordIndex.similarities(pWordGrams);
      if (expandedQStr && expandedQStr !== primaryQStr) {
        const simTwExp = this.bundle.titleWordIndex.similarities(eWordGrams);
        for (let i = 0; i < n; i++) titleWordSim[i] = 0.72 * simTwPrim[i] + 0.28 * simTwExp[i];
      } else {
        titleWordSim = simTwPrim;
      }

      titleCharSim = this.bundle.titleCharIndex.similarities(tokenizeCharNgrams(expandedSurface.join(' ') || primaryQStr, 3, 5));
      catTfidfSim = this.bundle.catIndex.similarities(eWordGrams.length > 0 ? eWordGrams : pWordGrams);

      if (this.bundle.detailIndex) {
        const simDetPrim = this.bundle.detailIndex.similarities(pWordGrams);
        if (expandedQStr && expandedQStr !== primaryQStr) {
          const simDetExp = this.bundle.detailIndex.similarities(eWordGrams);
          for (let i = 0; i < n; i++) detailSim[i] = 0.7 * simDetPrim[i] + 0.3 * simDetExp[i];
        } else {
          detailSim = simDetPrim;
        }
      }

      // Distributional Co-occurrence Semantic Similarity (Lecture 6 & 8)
      if (coocTokens.length > 0) {
        coocDocSim = this.bundle.titleWordIndex.similarities(buildWordNgrams(coocTokens));
      }

      for (let i = 0; i < n; i++) {
        catMlBoost[i] = catBoostMap.get(this.categories[i]) || 0;
      }

      const qPhrase = normalizeText(correctedQueryStr);
      const rawPhraseNorm = normalizeText(layoutQuery);
      const qPhraseRx = qPhrase && qPhrase.length >= 2 ? new RegExp(`(?:^|\\s)${escapeRegExp(qPhrase)}(?:\\s|$)`) : null;
      const qNums = intent.numeric_tokens;
      const userCoreTokens = correctedSurface.filter((t) => t.length >= 2 && !/^\d+$/.test(t));

      for (let i = 0; i < n; i++) {
        let bonus = 0;
        const codes = this.bundle.productCodes[i];
        if (
          (qPhrase && codes.has(qPhrase)) ||
          (rawPhraseNorm && codes.has(rawPhraseNorm)) ||
          baseSurfaceTokens.some((t) => t.length >= 3 && codes.has(t))
        ) {
          bonus += 0.95;
          rawSubMatch[i] = 1;
        } else if (rawPhraseNorm && rawPhraseNorm.length >= 2) {
          for (const code of codes) {
            if (code.includes(rawPhraseNorm)) {
              bonus += 0.65;
              rawSubMatch[i] = 1;
              break;
            }
          }
        }

        const titleNorm = this.bundle.productTitleTexts[i];
        if (qPhraseRx && qPhraseRx.test(titleNorm)) {
          bonus += 0.38;
          rawSubMatch[i] = 1;
        } else if (adminMode && rawPhraseNorm && rawPhraseNorm.length >= 2 && this.bundle.productRawSearchBlobs[i].includes(rawPhraseNorm)) {
          bonus += 0.42;
          rawSubMatch[i] = 1;
        } else if (qPhrase && qPhrase.length >= 3 && this.bundle.productRawSearchBlobs[i].includes(qPhrase)) {
          bonus += 0.25;
          rawSubMatch[i] = 1;
        }

        const tokSet = this.bundle.productTokenSets[i];
        if (userCoreTokens.length > 0) {
          let hits = 0;
          for (const t of userCoreTokens) {
            if (tokSet.has(t)) hits++;
          }
          if (hits > 0) bonus += 0.14 * (hits / userCoreTokens.length);
        }

        if (prefixExpansions.length > 0) {
          for (const pw of prefixExpansions) {
            if (tokSet.has(pw)) {
              bonus += 0.18;
              break;
            }
          }
        }

        if (qNums.length > 0) {
          let numHits = 0;
          for (const num of qNums) {
            if (tokSet.has(num) || this.bundle.productRawSearchBlobs[i].includes(num)) numHits++;
          }
          if (numHits === qNums.length) bonus += 0.45;
          else if (numHits > 0) bonus += 0.15 * (numHits / qNums.length);
          else if (!rawSubMatch[i]) bonus -= 0.28;
        }

        exactBonus[i] = bonus;

        let rel =
          1.4 * titleWordSim[i] +
          0.7 * titleCharSim[i] +
          0.9 * catTfidfSim[i] +
          0.55 * detailSim[i] +
          0.35 * coocDocSim[i] +
          0.65 * catMlBoost[i] +
          bonus;

        if (!adminMode && baseSurfaceTokens.length >= 2 && queryTermCoverage < 0.5 && !rawSubMatch[i]) {
          rel *= Math.max(0.15, queryTermCoverage);
        }
        relevance[i] = rel > 0 ? rel : 0;
      }
    } else {
      for (let i = 0; i < n; i++) {
        relevance[i] = this.offers[i] ? 0.75 + Math.min(0.25, this.discounts[i] / 100) : 0.3;
      }
    }

    // 7. Apply Hard Filters
    let eligible: number[] = [];
    const catFilter = opts.categoryFilter && opts.categoryFilter !== 'all' ? opts.categoryFilter : null;
    for (let i = 0; i < n; i++) {
      if (catFilter && this.categories[i] !== catFilter) continue;
      if (intent.in_stock_only && !this.inStock[i]) continue;
      if (intent.min_price !== null && !(this.prices[i] >= intent.min_price && this.prices[i] > 0)) continue;
      if (intent.max_price !== null && !(this.prices[i] <= intent.max_price && this.prices[i] > 0)) continue;
      eligible.push(i);
    }

    let fallbackNote: string | null = null;
    if (intent.want_offers && !disableIntentFilters) {
      const offerOnly = eligible.filter((i) => this.offers[i] === 1);
      if (offerOnly.length > 0) {
        eligible = offerOnly;
      } else {
        fallbackNote = 'no_explicit_discounts_in_catalog_showing_featured_or_matching';
        if (!hasContent) {
          const featOnly = eligible.filter((i) => this.featured[i] === 1);
          if (featOnly.length > 0) eligible = featOnly;
        }
      }
    }

    // 8. Relevance Cutoff / Out-Of-Domain Rejection Gate
    if (eligible.length > 0 && hasContent) {
      let topRel = 0;
      for (const i of eligible) {
        if (relevance[i] > topRel) topRel = relevance[i];
      }
      const minGate = adminMode ? 0.16 : intent.sort_by === 'relevance' ? 0.2 : 0.22;
      const anyRawSub = eligible.some((i) => rawSubMatch[i] === 1);
      const oodSingleWordFail =
        !adminMode &&
        !anyRawSub &&
        !hasVocabAnchor &&
        baseSurfaceTokens.length >= 1;
      const oodMultiwordFail =
        !adminMode &&
        !anyRawSub &&
        baseSurfaceTokens.length >= 2 &&
        titleCatOrPrefixHits === 0 &&
        queryTermCoverage < 0.75;

      if ((topRel < minGate && !anyRawSub) || oodSingleWordFail || oodMultiwordFail) {
        eligible = [];
      } else if (intent.sort_by === 'price_asc' || intent.sort_by === 'price_desc') {
        const topCatIds = new Set(predCats.filter((c) => c.confidence >= 0.35).map((c) => c.category_id));
        const sameCatFloor = Math.max(minGate, Math.min(topRel * 0.2, 0.34));
        const otherCatFloor = topCatIds.size > 0 ? Math.max(0.45, topRel * 0.55) : sameCatFloor;
        eligible = eligible.filter((i) => {
          if (rawSubMatch[i] === 1) return true;
          const floor = topCatIds.has(this.categories[i]) ? sameCatFloor : otherCatFloor;
          if (relevance[i] < floor) return false;
          return (
            titleWordSim[i] >= 0.1 ||
            catTfidfSim[i] >= 0.18 ||
            catMlBoost[i] >= 0.22 ||
            detailSim[i] >= 0.22 ||
            exactBonus[i] >= 0.2
          );
        });
      } else {
        const relFloor = adminMode ? Math.max(minGate, topRel * 0.18) : Math.max(minGate, topRel * 0.22);
        eligible = eligible.filter((i) => rawSubMatch[i] === 1 || relevance[i] >= relFloor);
      }
    }

    if ((intent.sort_by === 'price_asc' || intent.sort_by === 'price_desc') && eligible.length > 0) {
      const priced = eligible.filter((i) => this.prices[i] > 0);
      if (priced.length > 0) eligible = priced;
    }

    // 9. Intentional Final Ranking
    eligible.sort((a, b) => {
      const ra = relevance[a];
      const rb = relevance[b];
      const pa = this.prices[a];
      const pb = this.prices[b];
      const sa = this.inStock[a];
      const sb = this.inStock[b];
      const fa = this.featured[a];
      const fb = this.featured[b];

      if (intent.sort_by === 'price_asc') {
        if (sb !== sa) return sb - sa;
        if (pa !== pb) return pa - pb;
        return rb - ra;
      }
      if (intent.sort_by === 'price_desc') {
        if (sb !== sa) return sb - sa;
        if (pb !== pa) return pb - pa;
        return rb - ra;
      }
      if (intent.sort_by === 'discount_desc') {
        if (this.offers[b] !== this.offers[a]) return this.offers[b] - this.offers[a];
        if (this.discounts[b] !== this.discounts[a]) return this.discounts[b] - this.discounts[a];
        if (rb !== ra) return rb - ra;
        return (pa > 0 ? pa : 1e9) - (pb > 0 ? pb : 1e9);
      }
      if (intent.sort_by === 'rating_desc') {
        if (sb !== sa) return sb - sa;
        if (this.ratings[b] !== this.ratings[a]) return this.ratings[b] - this.ratings[a];
        if (rb !== ra) return rb - ra;
        return fb - fa;
      }

      const ha = ra + 0.09 * sa + 0.06 * (pa > 0 ? 1 : 0) + 0.02 * fa;
      const hb = rb + 0.09 * sb + 0.06 * (pb > 0 ? 1 : 0) + 0.02 * fb;
      if (hb !== ha) return hb - ha;
      if (sb !== sa) return sb - sa;
      return (pa > 0 ? pa : 1e9) - (pb > 0 ? pb : 1e9);
    });

    const totalHits = eligible.length;
    const limit = Math.max(0, Math.min(topK, totalHits));
    const results: Array<SearchHit<T>> = new Array(limit);

    for (let k = 0; k < limit; k++) {
      const idx = eligible[k];
      const p = this.bundle.products[idx];
      const signals: string[] = [];
      if (exactBonus[idx] >= 0.85) signals.push('تطابق كود/SKU');
      else if (exactBonus[idx] >= 0.3 || titleWordSim[idx] >= 0.25) signals.push('تطابق في العنوان');
      if (catMlBoost[idx] >= 0.25 || catTfidfSim[idx] >= 0.25) {
        signals.push(`تصنيف: ${p.category_ar || p.category_en || p.category_id}`);
      }
      if (coocDocSim[idx] >= 0.2) signals.push('تشابه دلالي (Co-occurrence)');
      if (detailSim[idx] >= 0.2) signals.push('تطابق في المواصفات/الوصف');
      if (corrections.length > 0) signals.push(`تصحيح: ${corrections[0].original} ← ${corrections[0].corrected}`);
      if (layoutCorrections.length > 0) {
        signals.push(`تصحيح لوحة المفاتيح: ${layoutCorrections[0].original} ← ${layoutCorrections[0].converted}`);
      }
      if (intent.want_offers && p.is_on_offer) {
        signals.push(p.discount_percent && p.discount_percent > 0 ? `عرض خاص (${Math.round(p.discount_percent)}% خصم)` : 'باقة/عرض توفير');
      }
      if (intent.sort_by === 'price_asc') signals.push('مرتب للأرخص');

      results[k] = {
        item: this.bundle.originalItems[idx],
        id: p.id,
        score: Math.round(relevance[idx] * 10000) / 10000,
        score_breakdown: {
          title_tfidf: Math.round(titleWordSim[idx] * 1000) / 1000,
          char_ngram: Math.round(titleCharSim[idx] * 1000) / 1000,
          category_brand: Math.round(catTfidfSim[idx] * 1000) / 1000,
          ml_category: Math.round(catMlBoost[idx] * 1000) / 1000,
          details_tfidf: Math.round(detailSim[idx] * 1000) / 1000,
          cooc_semantic: Math.round(coocDocSim[idx] * 1000) / 1000,
          exact_spec_bonus: Math.round(exactBonus[idx] * 1000) / 1000,
        },
        matched_signals: uniquePreserveOrder(signals),
      };
    }

    const latencyMs = Math.round(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 100) / 100;

    return {
      store_id: this.bundle.storeId,
      query: rawQuery,
      corrected_query: correctedQueryStr || intent.content_query,
      did_you_mean: corrections,
      layout_corrections: layoutCorrections,
      intent,
      predicted_categories: predCats,
      total_hits: totalHits,
      results,
      fallback_note: fallbackNote,
      xray: includeXray
        ? {
            step0_keyboard_layout_recovery: layoutCorrections,
            step1_raw_query: rawQuery,
            step2_regex_intent_triggers: intent.intent_triggers,
            step3_content_query: intent.content_query,
            step4_removed_stopwords: allRemovedStops,
            step5_med_spell_corrections: corrections,
            step6_bilingual_synonym_expansion: synonymTokens.slice(0, 16),
            step7_cooccurrence_neighbors: coocNeighbors.slice(0, 8).map((n) => ({
              word: n.word,
              cosine: Math.round(n.cosine * 1000) / 1000,
            })),
            step8_ml_predicted_categories: predCats,
            final_primary_query: primaryQStr,
            final_expanded_query: expandedQStr,
          }
        : null,
      latency_ms: latencyMs,
    };
  }

  public suggest(prefixQuery: string, limit = 8): {
    query: string;
    did_you_mean: SpellCorrection[];
    layout_corrections: LayoutCorrection[];
    categories: PredictedCategory[];
    suggestions: Array<SearchHit<T>>;
  } {
    const q = (prefixQuery || '').trim();
    if (!q) return { query: q, did_you_mean: [], layout_corrections: [], categories: [], suggestions: [] };
    const res = this.search(q, { topK: limit, includeXray: false });
    return {
      query: q,
      did_you_mean: res.did_you_mean,
      layout_corrections: res.layout_corrections,
      categories: res.predicted_categories,
      suggestions: res.results,
    };
  }
}

/** Fast cached engine builder keyed by array reference + lightweight catalog signature. */
const _engineCache = new WeakMap<object, { sig: string; engine: StoreSearchEngine<any> }>();

export function getOrBuildSearchEngine<T>(
  storeId: string,
  items: T[],
  signature: string,
  toCatalogProduct: (item: T) => CatalogProduct,
  categories: CategoryMetadata[] = [],
): StoreSearchEngine<T> {
  const cached = _engineCache.get(items as object);
  if (cached && cached.sig === signature) {
    return cached.engine as StoreSearchEngine<T>;
  }
  const trainer = new StoreSearchTrainer();
  const bundle = trainer.train(storeId, items, toCatalogProduct, categories);
  const engine = new StoreSearchEngine(bundle, trainer.lexicon);
  _engineCache.set(items as object, { sig: signature, engine });
  return engine;
}
