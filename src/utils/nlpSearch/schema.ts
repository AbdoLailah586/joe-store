/** Canonical TypeScript schemas for the Bilingual NLP E-Commerce & ERP Search Engine. */

export interface CatalogProduct {
  id: string;
  item_type?: string;
  name_raw?: string;
  name_ar: string;
  name_en: string;
  category_id: string;
  category_ar?: string;
  category_en?: string;
  brand?: string;
  description_ar?: string;
  description_en?: string;
  tags?: string[];
  attributes?: Record<string, unknown>;
  codes?: string[];
  price: number;
  original_price?: number | null;
  is_on_offer?: boolean;
  offer_label?: string;
  discount_percent?: number;
  in_stock?: boolean;
  stock?: number | null;
  rating?: number;
  reviews_count?: number;
  is_featured?: boolean;
  is_best_seller?: boolean;
  image_url?: string;
  bilingual_aliases?: string[];
}

export interface CategoryMetadata {
  id: string;
  name_ar?: string;
  name_en?: string;
  description?: string;
}

export type SortIntent = 'relevance' | 'price_asc' | 'price_desc' | 'discount_desc' | 'rating_desc';

export interface ParsedIntent {
  raw_query: string;
  cleaned_query: string;
  content_query: string;
  want_offers: boolean;
  sort_by: SortIntent;
  min_price: number | null;
  max_price: number | null;
  in_stock_only: boolean;
  duration_hints: string[];
  spec_tokens: string[];
  numeric_tokens: string[];
  intent_triggers: string[];
  removed_stopwords: string[];
}

export interface SpellCorrection {
  original: string;
  corrected: string;
  edit_distance: number;
  similarity: number;
  backtrace_ops: string[];
  method: string;
}

export interface LayoutCorrection {
  original: string;
  converted: string;
  direction: 'ar_to_en' | 'en_to_ar';
  match_type: 'exact_vocab' | 'lexicon_intent' | 'catalog_typo' | 'prefix_vocab' | 'spell_dp';
  confidence: number;
}

export interface PredictedCategory {
  category_id: string;
  name_ar: string;
  name_en: string;
  confidence: number;
  nb_prob: number;
  centroid_sim: number;
}

export interface ScoreBreakdown {
  title_tfidf: number;
  char_ngram: number;
  category_brand: number;
  ml_category: number;
  details_tfidf: number;
  cooc_semantic: number;
  exact_spec_bonus: number;
}

export interface SearchHit<T = CatalogProduct> {
  item: T;
  id: string;
  score: number;
  score_breakdown: ScoreBreakdown;
  matched_signals: string[];
}

export interface SearchXRay {
  step0_keyboard_layout_recovery: LayoutCorrection[];
  step1_raw_query: string;
  step2_regex_intent_triggers: string[];
  step3_content_query: string;
  step4_removed_stopwords: string[];
  step5_med_spell_corrections: SpellCorrection[];
  step6_bilingual_synonym_expansion: string[];
  step7_cooccurrence_neighbors: Array<{ word: string; cosine: number }>;
  step8_ml_predicted_categories: PredictedCategory[];
  final_primary_query: string;
  final_expanded_query: string;
}

export interface SearchResponse<T = CatalogProduct> {
  store_id: string;
  query: string;
  corrected_query: string;
  did_you_mean: SpellCorrection[];
  layout_corrections: LayoutCorrection[];
  intent: ParsedIntent;
  predicted_categories: PredictedCategory[];
  total_hits: number;
  results: Array<SearchHit<T>>;
  fallback_note: string | null;
  xray: SearchXRay | null;
  latency_ms: number;
}
