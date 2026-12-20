/** Universal Bilingual NLP Search Engine (Lectures 1-8 + Bidirectional Keyboard Layout Recovery). */

export * from './schema.js';
export * from './preprocessing.js';
export * from './bilingualLexicon.js';
export * from './keyboardLayout.js';
export * from './editDistance.js';
export * from './intentParser.js';
export * from './layer1Bilingual.js';
export * from './cooccurrenceLsa.js';
export * from './classifier.js';
export * from './engine.js';

import type { Product } from '../../types/index.js';
import { getOrBuildSearchEngine, type SearchOptions, type StoreSearchEngine } from './engine.js';
import { recoverKeyboardLayoutQuery } from './keyboardLayout.js';
import { normalizeText } from './preprocessing.js';
import type { CatalogProduct, SearchResponse } from './schema.js';

export function joeStoreProductToCatalog(p: Product): CatalogProduct {
  const oldPrice = Number(p.original_price || 0);
  const price = Number(p.price || 0);
  const isOnOffer = Boolean(p.is_flash_sale || (price > 0 && oldPrice > price));
  const discountPct = price > 0 && oldPrice > price ? Math.round(((oldPrice - price) / oldPrice) * 1000) / 10 : 0;
  const codes: string[] = [p.id];
  if (p.sku) codes.push(p.sku);
  if (p.asin) codes.push(p.asin);
  if (p.source_item_code) codes.push(p.source_item_code);
  if (p.model_name) codes.push(p.model_name);
  const tags: string[] = [];
  if (p.storage) tags.push(p.storage);
  if (p.available_storages?.length) tags.push(...p.available_storages);
  if (p.model_variants?.length) {
    for (const mv of p.model_variants) {
      if (mv?.name) tags.push(mv.name);
      if (mv?.id) codes.push(mv.id);
    }
  }
  return {
    id: p.id,
    item_type: 'product',
    name_raw: p.name_ar || p.name_en || p.id,
    name_ar: p.name_ar || '',
    name_en: p.name_en || '',
    category_id: p.category || 'general',
    brand: p.brand || '',
    description_ar: p.description_ar || '',
    description_en: p.description_en || '',
    tags,
    codes,
    attributes: {
      ...(p.specs || {}),
      ...(p.specs_en || {}),
      sku: p.sku || '',
      model_name: p.model_name || '',
      compatible_model: p.specs?.['الموديل المتوافق'] || p.specs_en?.['Compatible Model'] || '',
      storage: p.storage || '',
      warranty: p.warranty || '',
      condition: p.condition || '',
    },
    price,
    original_price: oldPrice > 0 ? oldPrice : null,
    is_on_offer: isOnOffer,
    discount_percent: discountPct,
    in_stock: p.in_stock !== false && (p.stock ?? 0) > 0,
    stock: p.stock ?? 0,
    rating: Number(p.rating || 0),
    reviews_count: Number(p.reviews_count || 0),
    is_featured: Boolean(p.is_featured),
    is_best_seller: Boolean(p.is_best_seller),
    image_url: p.images?.[0] || '',
  };
}

function buildProductSignature(products: Product[]): string {
  const len = products.length;
  if (len === 0) return '0';
  const first = products[0];
  const mid = products[Math.floor(len / 2)];
  const last = products[len - 1];
  return `${len}:${first?.id}:${first?.name_ar}:${first?.price}:${mid?.id}:${mid?.stock}:${last?.id}:${last?.name_ar}:${last?.price}`;
}

export function getJoeStoreSearchEngine(products: Product[]): StoreSearchEngine<Product> {
  return getOrBuildSearchEngine<Product>(
    'joe-store',
    products,
    buildProductSignature(products),
    joeStoreProductToCatalog,
  );
}

export function searchJoeStoreProducts(
  products: Product[],
  query: string,
  options: SearchOptions = {},
): SearchResponse<Product> {
  const engine = getJoeStoreSearchEngine(products);
  return engine.search(query, options);
}

/** Smart fuzzy + keyboard-layout-aware matcher for short admin lists (models, categories, orders, users). */
export function smartTextMatches(query: string, text: string, extraVocab?: string[]): boolean {
  const rawQ = (query || '').trim();
  if (!rawQ) return true;
  const hayNorm = normalizeText(text);
  const qNorm = normalizeText(rawQ);
  if (qNorm && hayNorm.includes(qNorm)) return true;

  const words = hayNorm.split(/\s+/).filter(Boolean);
  const vocabCounts = new Map<string, number>();
  const titleCatVocab = new Set<string>();
  for (const w of words) {
    vocabCounts.set(w, (vocabCounts.get(w) || 0) + 1);
    titleCatVocab.add(w);
  }
  if (extraVocab) {
    for (const v of extraVocab) {
      for (const w of normalizeText(v).split(/\s+/).filter(Boolean)) {
        vocabCounts.set(w, (vocabCounts.get(w) || 0) + 1);
        titleCatVocab.add(w);
      }
    }
  }
  const { query: recovered } = recoverKeyboardLayoutQuery(rawQ, { vocabCounts, titleCatVocab });
  const recNorm = normalizeText(recovered);
  if (recNorm && hayNorm.includes(recNorm)) return true;
  const recTokens = recNorm.split(/\s+/).filter(Boolean);
  return recTokens.length > 0 && recTokens.every((t) => hayNorm.includes(t));
}
