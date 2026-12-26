import { createHash } from 'node:crypto';
import type { AiAgentConfig } from './config.js';
import { SALES_PLAYBOOK_SEED } from './salesPlaybookSeed.js';
import { fetchWithTimeout } from '../monitoring.js';
import { resolveDepositSettings } from '../pricing.js';

const EMBED_MODEL = 'gemini-embedding-001';
const EMBED_DIM = 768;

export interface RagRetrievedChunk {
  id: string;
  collection: string;
  title: string;
  source_book: string | null;
  product_id: string | null;
  content: string;
  score: number;
  live_product?: {
    id: string;
    name_ar: string;
    price_egp: number;
    old_price_egp: number | null;
    stock_quantity: number;
    in_stock: boolean;
    warranty: string;
    url: string;
  };
}

let ragSchemaReadyPromise: Promise<void> | null = null;
let geminiEmbedCooldownUntil = 0;

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function l2Normalize(vec: number[]): number[] {
  const norm = Math.sqrt(vec.reduce((s, x) => s + x * x, 0));
  if (!norm || !Number.isFinite(norm)) return vec;
  return vec.map(x => x / norm);
}

function toVectorLiteral(vec: number[]): string {
  return `[${vec.map(n => Number(n.toFixed(6))).join(',')}]`;
}

export function resolveGeminiEmbeddingKey(cfg: AiAgentConfig): string {
  const poolMatch = (cfg.llm_providers || []).find(
    p => p.enabled !== false && p.provider === 'gemini' && p.api_key
  );
  if (poolMatch?.api_key) return poolMatch.api_key.trim();
  return String(process.env.GEMINI_API_KEY || '').trim();
}

export async function embedTextWithGemini(params: {
  text: string;
  taskType: 'RETRIEVAL_DOCUMENT' | 'RETRIEVAL_QUERY';
  apiKey: string;
  title?: string;
}): Promise<number[] | null> {
  const { text, taskType, apiKey, title } = params;
  if (!apiKey || !text.trim()) return null;
  if (Date.now() < geminiEmbedCooldownUntil) return null;
  try {
    const body: Record<string, any> = {
      model: `models/${EMBED_MODEL}`,
      content: { parts: [{ text: text.slice(0, 6000) }] },
      taskType,
      outputDimensionality: EMBED_DIM,
    };
    if (taskType === 'RETRIEVAL_DOCUMENT' && title) {
      body.title = title.slice(0, 200);
    }
    const res = await fetchWithTimeout(
      `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(body),
      },
      9000
    );
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      if (res.status === 429 || res.status === 401 || res.status === 403) {
        geminiEmbedCooldownUntil = Date.now() + 60_000;
      }
      console.warn(`[RAG] Gemini embed HTTP ${res.status}:`, errBody.slice(0, 160));
      return null;
    }
    const data: any = await res.json();
    const values = data?.embedding?.values;
    if (!Array.isArray(values) || values.length !== EMBED_DIM) return null;
    return l2Normalize(values.map(Number));
  } catch (err: any) {
    console.warn('[RAG] Gemini embed failed:', err?.message || err);
    return null;
  }
}

export async function ensureAiRagSchema(sql: any): Promise<void> {
  if (!ragSchemaReadyPromise) {
    ragSchemaReadyPromise = (async () => {
      await sql.query(`CREATE EXTENSION IF NOT EXISTS vector;`).catch(() => {});
      await sql.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`).catch(() => {});
      await sql.query(`
        CREATE TABLE IF NOT EXISTS ai_rag_chunks (
          id VARCHAR(180) PRIMARY KEY,
          collection VARCHAR(40) NOT NULL,
          title VARCHAR(300) NOT NULL,
          source_book VARCHAR(200),
          product_id VARCHAR(140),
          content TEXT NOT NULL,
          content_hash VARCHAR(64) NOT NULL,
          tags TEXT[] NOT NULL DEFAULT '{}',
          embedding vector(768),
          embedding_model VARCHAR(80),
          active BOOLEAN NOT NULL DEFAULT true,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_rag_collection ON ai_rag_chunks(collection) WHERE active = true;`).catch(() => {});
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_rag_product ON ai_rag_chunks(product_id) WHERE product_id IS NOT NULL;`).catch(() => {});
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_rag_content_trgm ON ai_rag_chunks USING gin (content gin_trgm_ops);`).catch(() => {});
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_rag_title_trgm ON ai_rag_chunks USING gin (title gin_trgm_ops);`).catch(() => {});
      await sql.query(`CREATE INDEX IF NOT EXISTS idx_ai_rag_embedding_hnsw ON ai_rag_chunks USING hnsw (embedding vector_cosine_ops);`).catch(() => {});
    })().catch(err => {
      ragSchemaReadyPromise = null;
      throw err;
    });
  }
  await ragSchemaReadyPromise;
}

function buildProductChunkText(row: any): { title: string; content: string; tags: string[] } {
  const pd = row?.specs?.__product_data || {};
  const desc = String(pd.description_ar || pd.description_en || '').replace(/\s+/g, ' ').trim().slice(0, 600);
  const colors = Array.isArray(row.colors)
    ? row.colors.map((c: any) => (typeof c === 'string' ? c : c?.name_ar || c?.name_en || '')).filter(Boolean).join('، ')
    : '';
  const storages = Array.isArray(row.storage_options) ? row.storage_options.filter(Boolean).join('، ') : '';
  const title = `${row.name_ar || row.name_en || row.id}`;
  // NOTE: Price & stock are intentionally NOT frozen as authoritative truth here — they are joined LIVE from `products` at retrieval time!
  const content = [
    `المنتج: ${row.name_ar || ''}`,
    row.name_en ? `الاسم بالإنجليزي: ${row.name_en}` : '',
    `الماركة: ${row.brand || 'عام'} | القسم: ${row.category || ''}`,
    row.is_preowned ? 'الحالة: مستعمل/فرز أول' : 'الحالة: جديد',
    row.warranty ? `الضمان: ${row.warranty}` : '',
    colors ? `الألوان: ${colors}` : '',
    storages ? `المساحات: ${storages}` : '',
    desc ? `الوصف والمميزات: ${desc}` : '',
  ].filter(Boolean).join('\n');
  const tags = [String(row.category || ''), String(row.brand || '')].filter(Boolean);
  return { title, content, tags };
}

function buildPolicyChunks(settings: any): Array<{ id: string; title: string; content: string; tags: string[] }> {
  const s = settings || {};
  const deposit = resolveDepositSettings(s);
  const freeEnabled = s.free_shipping_enabled !== false;
  const threshold = Number.isFinite(Number(s.free_shipping_threshold)) ? Number(s.free_shipping_threshold) : 2500;
  return [
    {
      id: 'policy:store-identity',
      title: 'هوية متجر جو ستور والعنوان ومواعيد العمل',
      tags: ['عنوان', 'فرع', 'مواعيد', 'مكان', 'فون', 'تواصل', 'address', 'hours'],
      content: [
        `المتجر: ${s.store_name_ar || 'جو ستور (JOE Store)'}`,
        s.store_address_ar ? `العنوان: ${s.store_address_ar}` : '',
        s.working_hours_ar ? `مواعيد العمل: ${s.working_hours_ar}` : '',
        s.store_phone ? `هاتف المتجر: ${s.store_phone}` : '',
        s.store_maps_url ? `اللوكيشن على الخريطة: ${s.store_maps_url}` : '',
      ].filter(Boolean).join('\n'),
    },
    {
      id: 'policy:shipping-overview',
      title: 'سياسة الشحن والتوصيل في جو ستور',
      tags: ['شحن', 'توصيل', 'محافظة', 'مجاني', 'أسيوط', 'القاهرة', 'shipping'],
      content: `التوصيل متاح لجميع محافظات مصر. سعر الشحن الفعلي لكل محافظة بيتحسب بدقة من أداة get_shipping_info (ممنوع تخمين السعر). ${freeEnabled ? `الشحن المجاني مفعّل حالياً للطلبات بقيمة ${threshold} ج.م. فأكثر.` : 'الشحن المجاني غير مفعّل (معطّل) حالياً على المتجر — تُحتسب مصاريف الشحن دائماً حسب المحافظة مهما كانت قيمة الطلب! (تجاهل أي كلام سابق عن شحن مجاني).'}`,
    },
    {
      id: 'policy:payment-deposit',
      title: 'طرق الدفع وقواعد العربون وتأكيد التحويل',
      tags: ['دفع', 'كاش', 'استلام', 'انستاباي', 'فودافون كاش', 'محفظة', 'فيزا', 'عربون', 'إيصال', 'payment'],
      content: (() => {
        const enabled: string[] = [];
        const disabled: string[] = [];
        if (s.payment_gateway_enable_card) enabled.push('البطاقة البنكية أونلاين (فيزا / ماستركارد)');
        else disabled.push('البطاقة البنكية أونلاين');
        if (s.payment_gateway_enable_wallet) enabled.push('المحافظ الإلكترونية (فودافون كاش / المحافظ الذكية)');
        else disabled.push('المحافظ الإلكترونية');
        if (s.payment_gateway_enable_instapay) enabled.push('إنستاباي (InstaPay)');
        else disabled.push('إنستاباي (InstaPay)');
        if (deposit.allowCod) enabled.push('الدفع عند الاستلام بالكامل بدون عربون');
        else disabled.push('الدفع عند الاستلام بالكامل بدون عربون');

        const depRule = deposit.allowCod
          ? 'الدفع عند الاستلام بدون عربون متاح حالياً.'
          : deposit.mode === 'shipping_fee'
            ? 'لا يوجد دفع عند الاستلام بدون عربون — يجب دفع عربون أونلاين أولاً يساوي قيمة الشحن فقط، ويدفع العميل باقي ثمن المنتجات وقت الاستلام (أو الدفع الكامل أونلاين).'
            : `لا يوجد دفع عند الاستلام بدون عربون — راجع قيمة العربون الدقيقة من أداة get_store_policies_and_payment.`;

        return `سياسة الدفع والعربون الحية: ${depRule}\nالطرق المفعّلة على الموقع فقط: ${enabled.join('، ') || 'غير محددة'}.\nالطرق غير المتاحة حالياً (ممنوع تقول إنها متاحة!): ${disabled.join('، ') || 'لا يوجد'}.\nأي صورة إيصال تحويل تُحوَّل فوراً للمراجعة البشرية ولا يتم تأكيدها آلياً.`;
      })(),
    },
  ];
}

async function upsertRagChunk(
  sql: any,
  chunk: {
    id: string;
    collection: string;
    title: string;
    source_book?: string | null;
    product_id?: string | null;
    content: string;
    tags?: string[];
  },
  embedApiKey: string,
  opts?: { forceEmbed?: boolean; preloaded?: { hash: string; hasEmb: boolean } | null }
): Promise<'inserted' | 'updated' | 'embedded' | 'unchanged'> {
  const hash = sha256(`${chunk.title}\n${chunk.content}\n${(chunk.tags || []).join(',')}`);
  const row = opts && 'preloaded' in opts
    ? (opts.preloaded ? { content_hash: opts.preloaded.hash, has_emb: opts.preloaded.hasEmb } : null)
    : ((await sql`
        SELECT content_hash, (embedding IS NOT NULL) AS has_emb
        FROM ai_rag_chunks
        WHERE id = ${chunk.id}
        LIMIT 1
      `.catch(() => []))[0] || null);

  const needsTextUpdate = !row || row.content_hash !== hash;
  const needsEmbed = Boolean(embedApiKey && (opts?.forceEmbed || needsTextUpdate || !row?.has_emb));

  if (!needsTextUpdate && !needsEmbed) {
    return 'unchanged';
  }

  let vecLiteral: string | null = null;
  let embModel: string | null = null;
  if (needsEmbed) {
    const vec = await embedTextWithGemini({
      text: `${chunk.title}\n${chunk.content}`,
      taskType: 'RETRIEVAL_DOCUMENT',
      apiKey: embedApiKey,
      title: chunk.title,
    });
    if (vec) {
      vecLiteral = toVectorLiteral(vec);
      embModel = EMBED_MODEL;
    }
  }

  if (vecLiteral) {
    await sql.query(
      `INSERT INTO ai_rag_chunks (id, collection, title, source_book, product_id, content, content_hash, tags, embedding, embedding_model, active, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9::vector, $10, true, NOW())
       ON CONFLICT (id) DO UPDATE SET
         collection = EXCLUDED.collection,
         title = EXCLUDED.title,
         source_book = EXCLUDED.source_book,
         product_id = EXCLUDED.product_id,
         content = EXCLUDED.content,
         content_hash = EXCLUDED.content_hash,
         tags = EXCLUDED.tags,
         embedding = EXCLUDED.embedding,
         embedding_model = EXCLUDED.embedding_model,
         active = true,
         updated_at = NOW()`,
      [chunk.id, chunk.collection, chunk.title.slice(0, 300), chunk.source_book || null, chunk.product_id || null, chunk.content, hash, chunk.tags || [], vecLiteral, embModel]
    );
    return !row ? 'inserted' : (needsTextUpdate ? 'updated' : 'embedded');
  }

  await sql.query(
    `INSERT INTO ai_rag_chunks (id, collection, title, source_book, product_id, content, content_hash, tags, embedding, embedding_model, active, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], NULL, NULL, true, NOW())
     ON CONFLICT (id) DO UPDATE SET
       collection = EXCLUDED.collection,
       title = EXCLUDED.title,
       source_book = EXCLUDED.source_book,
       product_id = EXCLUDED.product_id,
       content = EXCLUDED.content,
       content_hash = EXCLUDED.content_hash,
       tags = EXCLUDED.tags,
       embedding = CASE WHEN ai_rag_chunks.content_hash <> EXCLUDED.content_hash THEN NULL ELSE ai_rag_chunks.embedding END,
       embedding_model = CASE WHEN ai_rag_chunks.content_hash <> EXCLUDED.content_hash THEN NULL ELSE ai_rag_chunks.embedding_model END,
       active = true,
       updated_at = NOW()`,
    [chunk.id, chunk.collection, chunk.title.slice(0, 300), chunk.source_book || null, chunk.product_id || null, chunk.content, hash, chunk.tags || []]
  );
  return !row ? 'inserted' : 'updated';
}

async function runWithConcurrency<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>): Promise<void> {
  const limit = Math.max(1, concurrency);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await fn(current);
    }
  });
  await Promise.all(workers);
}

/**
 * Seeds all 18 world-class sales-book playbooks into Neon RAG.
 */
export async function seedSalesPlaybookRag(sql: any, cfg: AiAgentConfig): Promise<{ seeded: number; embedded: number }> {
  await ensureAiRagSchema(sql);
  const apiKey = resolveGeminiEmbeddingKey(cfg);
  const existingRows = await sql`
    SELECT id, content_hash, (embedding IS NOT NULL) AS has_emb
    FROM ai_rag_chunks
    WHERE collection = 'sales_playbook'
  `.catch(() => []);
  const existingMap = new Map<string, { hash: string; hasEmb: boolean }>(
    existingRows.map((r: any) => [r.id, { hash: r.content_hash, hasEmb: Boolean(r.has_emb) }])
  );
  let seeded = 0;
  let embedded = 0;
  await runWithConcurrency(SALES_PLAYBOOK_SEED, 5, async pb => {
    const status = await upsertRagChunk(sql, pb, apiKey, { preloaded: existingMap.get(pb.id) || null });
    if (status === 'inserted' || status === 'updated' || status === 'embedded') seeded++;
    if (apiKey && (status === 'inserted' || status === 'updated' || status === 'embedded')) embedded++;
  });
  return { seeded, embedded };
}

/**
 * Incrementally syncs ALL active products (only changed rows get updated/re-embedded!),
 * removes deactivated products, and refreshes store policies + sales playbooks.
 */
export async function syncFullRagIndex(
  sql: any,
  settings: any,
  cfg: AiAgentConfig,
  opts?: { maxEmbedsPerRun?: number; includePlaybook?: boolean }
): Promise<{
  playbooks_synced: number;
  policies_synced: number;
  products_total: number;
  products_changed: number;
  products_removed: number;
  embeddings_ready: boolean;
}> {
  await ensureAiRagSchema(sql);
  const apiKey = resolveGeminiEmbeddingKey(cfg);
  const maxEmbeds = opts?.maxEmbedsPerRun ?? 120;
  let embedsUsed = 0;

  let playbooksSynced = 0;
  if (opts?.includePlaybook !== false) {
    const pbRes = await seedSalesPlaybookRag(sql, cfg);
    playbooksSynced = pbRes.seeded;
  }

  let policiesSynced = 0;
  const existingPolRows = await sql`
    SELECT id, content_hash, (embedding IS NOT NULL) AS has_emb
    FROM ai_rag_chunks
    WHERE collection = 'store_policies'
  `.catch(() => []);
  const existingPolMap = new Map<string, { hash: string; hasEmb: boolean }>(
    existingPolRows.map((r: any) => [r.id, { hash: r.content_hash, hasEmb: Boolean(r.has_emb) }])
  );
  await Promise.all(
    buildPolicyChunks(settings).map(async pol => {
      const st = await upsertRagChunk(
        sql,
        { ...pol, collection: 'store_policies', source_book: 'JOE Store Live Settings' },
        apiKey,
        { preloaded: existingPolMap.get(pol.id) || null }
      );
      if (st !== 'unchanged') policiesSynced++;
    })
  );

  // Sync products incrementally using SHA-256 content hashes (zero per-row SELECTs!)
  const [products, existingRows] = await Promise.all([
    sql`
      SELECT id, name_ar, name_en, category, brand, is_preowned, warranty, colors, storage_options,
             (CASE WHEN specs IS NULL THEN '{}'::jsonb WHEN jsonb_typeof(specs->'__product_data') = 'object' THEN jsonb_build_object('__product_data', jsonb_build_object('description_ar', specs->'__product_data'->'description_ar', 'description_en', specs->'__product_data'->'description_en')) ELSE '{}'::jsonb END) AS specs
      FROM products
      WHERE is_active = true
    `,
    sql`
      SELECT id, content_hash, (embedding IS NOT NULL) AS has_emb
      FROM ai_rag_chunks
      WHERE collection = 'products_catalog'
    `,
  ]);
  const existingMap = new Map<string, { hash: string; hasEmb: boolean }>(
    existingRows.map((r: any) => [r.id, { hash: r.content_hash, hasEmb: Boolean(r.has_emb) }])
  );

  const activeIds = new Set<string>();
  const toUpsert: Array<{
    chunkId: string;
    productId: string;
    title: string;
    content: string;
    tags: string[];
    preloaded: { hash: string; hasEmb: boolean } | null;
    useKey: string;
  }> = [];

  for (const p of products) {
    const chunkId = `product:${p.id}`;
    activeIds.add(chunkId);
    const { title, content, tags } = buildProductChunkText(p);
    const hash = sha256(`${title}\n${content}\n${tags.join(',')}`);
    const prev = existingMap.get(chunkId) || null;
    const needsText = !prev || prev.hash !== hash;
    const needsEmbed = Boolean(apiKey && embedsUsed < maxEmbeds && (needsText || !prev?.hasEmb));
    if (!needsText && !needsEmbed) continue;
    if (needsEmbed) embedsUsed++;
    toUpsert.push({
      chunkId,
      productId: p.id,
      title,
      content,
      tags,
      preloaded: prev,
      useKey: needsEmbed ? apiKey : '',
    });
  }

  let productsChanged = 0;
  await runWithConcurrency(toUpsert, 5, async item => {
    await upsertRagChunk(
      sql,
      {
        id: item.chunkId,
        collection: 'products_catalog',
        title: item.title,
        source_book: 'JOE Store Live Catalog',
        product_id: item.productId,
        content: item.content,
        tags: item.tags,
      },
      item.useKey,
      { preloaded: item.preloaded }
    );
    productsChanged++;
  });

  // Deactivate removed/hidden products from RAG immediately
  const staleIds = Array.from(existingMap.keys()).filter(id => !activeIds.has(id));
  if (staleIds.length > 0) {
    await sql.query(`UPDATE ai_rag_chunks SET active = false, updated_at = NOW() WHERE id = ANY($1::text[])`, [staleIds]);
  }

  return {
    playbooks_synced: playbooksSynced,
    policies_synced: policiesSynced,
    products_total: products.length,
    products_changed: productsChanged,
    products_removed: staleIds.length,
    embeddings_ready: Boolean(apiKey),
  };
}

/**
 * Lightweight hook called right after any product create/update/delete in Admin so RAG stays live!
 */
export async function syncSingleProductToRag(sql: any, productId: string, cfg?: AiAgentConfig): Promise<void> {
  if (!productId) return;
  try {
    await ensureAiRagSchema(sql);
    const rows = await sql`
      SELECT id, name_ar, name_en, category, brand, is_active, is_preowned, warranty, colors, storage_options,
             (CASE WHEN specs IS NULL THEN '{}'::jsonb WHEN jsonb_typeof(specs->'__product_data') = 'object' THEN jsonb_build_object('__product_data', jsonb_build_object('description_ar', specs->'__product_data'->'description_ar', 'description_en', specs->'__product_data'->'description_en')) ELSE '{}'::jsonb END) AS specs
      FROM products
      WHERE id = ${productId}
      LIMIT 1
    `;
    if (!rows.length || !rows[0].is_active) {
      await sql`UPDATE ai_rag_chunks SET active = false, updated_at = NOW() WHERE id = ${`product:${productId}`}`;
      return;
    }
    const { title, content, tags } = buildProductChunkText(rows[0]);
    const apiKey = cfg ? resolveGeminiEmbeddingKey(cfg) : String(process.env.GEMINI_API_KEY || '').trim();
    await upsertRagChunk(
      sql,
      {
        id: `product:${rows[0].id}`,
        collection: 'products_catalog',
        title,
        source_book: 'JOE Store Live Catalog',
        product_id: rows[0].id,
        content,
        tags,
      },
      apiKey
    );
  } catch (err: any) {
    console.warn('[RAG] single product sync skipped:', err?.message || err);
  }
}

/**
 * Hybrid RAG Retriever (pgvector HNSW cosine + Postgres pg_trgm lexical fusion via RRF).
 * Live-joins `products` for any `products_catalog` hit so price & stock are NEVER stale!
 */
export async function retrieveRagContext(params: {
  sql: any;
  cfg: AiAgentConfig;
  query: string;
  intentHint?: string;
  settings?: any;
}): Promise<{
  playbooks: RagRetrievedChunk[];
  policies: RagRetrievedChunk[];
  products: RagRetrievedChunk[];
  custom: RagRetrievedChunk[];
  mode: 'hybrid_vector_trgm' | 'lexical_trgm';
}> {
  const { sql, cfg, query, intentHint, settings } = params;
  const cleanQuery = String(query || '').trim().slice(0, 1000);
  if (!cleanQuery) {
    return { playbooks: [], policies: [], products: [], custom: [], mode: 'lexical_trgm' };
  }

  const isTinyChitChat = (() => {
    if (cleanQuery.length > 36) return false;
    const chitChatWords = new Set([
      'وعليكم', 'اهلا', 'أهلا', 'مرحبا', 'ازيك', 'صباح', 'مساء',
      'الو', 'الوو', 'شكرا', 'شكراً', 'تمام', 'خلاص', 'حاضر', 'اوك',
      'ok', 'hi', 'hello', 'thanks', 'thx', 'bye',
    ]);
    const normalized = cleanQuery
      .toLowerCase()
      .replace(/[.؟?\s]+/g, ' ')
      .trim()
      .replace(/السلام عليكم|السلامعليكم/g, 'وعليكم');
    if (!normalized) return true;
    return normalized.split(' ').every(tok => chitChatWords.has(tok));
  })();

  await ensureAiRagSchema(sql);
  const apiKey = resolveGeminiEmbeddingKey(cfg);
  // Skip Gemini embedding entirely for tiny chit-chat turns!
  const queryVec = !isTinyChitChat && apiKey
    ? await embedTextWithGemini({ text: `${cleanQuery} ${intentHint || ''}`.trim(), taskType: 'RETRIEVAL_QUERY', apiKey })
    : null;

  const qLower = cleanQuery.toLowerCase();
  const qTokens = qLower.split(/[\s،,.;!?؟]+/).filter(t => t.length >= 2).slice(0, 12);
  const escapedLike = cleanQuery.replace(/[\\%_]/g, '\\$&');
  const vecLit = queryVec ? toVectorLiteral(queryVec) : null;

  // Separate index-friendly vector top-K (HNSW) and trigram/ILIKE top-K (GIN) fused via RRF
  const RRF_K = 60;
  const runCollectionSearch = async (collection: string, limit: number): Promise<RagRetrievedChunk[]> => {
    const candidateK = Math.max(limit * 2, 6);
    const [vecRows, trgmRows] = await Promise.all([
      vecLit
        ? sql.query(
            `SELECT c.id, c.collection, c.title, c.source_book, c.product_id, c.content, c.tags,
                    (1 - (c.embedding <=> $1::vector)) AS vec_score
             FROM ai_rag_chunks c
             WHERE c.active = true AND c.collection = $2 AND c.embedding IS NOT NULL
             ORDER BY c.embedding <=> $1::vector ASC
             LIMIT $3`,
            [vecLit, collection, candidateK]
          ).catch(() => [])
        : Promise.resolve([]),
      sql.query(
        `SELECT c.id, c.collection, c.title, c.source_book, c.product_id, c.content, c.tags,
                GREATEST(similarity(c.title, $1), similarity(c.content, $1)) AS trgm_score
         FROM ai_rag_chunks c
         WHERE c.active = true AND c.collection = $2
           AND (c.title % $1 OR c.content % $1 OR c.title ILIKE $3 ESCAPE '\\' OR c.content ILIKE $3 ESCAPE '\\')
         ORDER BY trgm_score DESC, c.updated_at DESC
         LIMIT $4`,
        [cleanQuery, collection, `%${escapedLike}%`, candidateK]
      ).catch(() => []),
    ]);

    const merged = new Map<string, { row: any; rrf: number; vecScore: number; trgmScore: number }>();
    (vecRows || []).forEach((r: any, idx: number) => {
      const prev = merged.get(r.id);
      const contrib = 1 / (RRF_K + idx + 1);
      merged.set(r.id, {
        row: r,
        rrf: (prev?.rrf || 0) + contrib * 1.2,
        vecScore: Number(r.vec_score || 0),
        trgmScore: prev?.trgmScore || 0,
      });
    });
    (trgmRows || []).forEach((r: any, idx: number) => {
      const prev = merged.get(r.id);
      const contrib = 1 / (RRF_K + idx + 1);
      merged.set(r.id, {
        row: prev?.row || r,
        rrf: (prev?.rrf || 0) + contrib,
        vecScore: prev?.vecScore || 0,
        trgmScore: Number(r.trgm_score || 0),
      });
    });

    // If neither index hit on sales_playbook (short generic query), pull top updated active rows
    if (merged.size === 0 && collection === 'sales_playbook') {
      const fallbackRows = await sql.query(
        `SELECT c.id, c.collection, c.title, c.source_book, c.product_id, c.content, c.tags, 0::float AS trgm_score
         FROM ai_rag_chunks c
         WHERE c.active = true AND c.collection = $1
         ORDER BY c.updated_at DESC
         LIMIT $2`,
        [collection, limit]
      ).catch(() => []);
      (fallbackRows || []).forEach((r: any, idx: number) => {
        merged.set(r.id, { row: r, rrf: 1 / (RRF_K + idx + 1), vecScore: 0, trgmScore: 0 });
      });
    }

    const scored: RagRetrievedChunk[] = Array.from(merged.values()).map(({ row: r, rrf, vecScore, trgmScore }) => {
      const hay = `${r.title} ${r.content} ${(Array.isArray(r.tags) ? r.tags.join(' ') : '')}`.toLowerCase();
      let tagHits = 0;
      for (const tok of qTokens) {
        if (hay.includes(tok)) tagHits++;
      }
      if (Array.isArray(r.tags)) {
        for (const tg of r.tags) {
          if (tg && qLower.includes(String(tg).toLowerCase())) tagHits += 2;
        }
      }
      const totalScore = rrf * 10 + vecScore * 0.5 + trgmScore * 0.4 + tagHits * 0.12;
      return {
        id: r.id,
        collection: r.collection,
        title: r.title,
        source_book: r.source_book,
        product_id: r.product_id,
        content: r.content,
        score: Number(totalScore.toFixed(4)),
      };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.filter(c => c.score > 0.05 || collection === 'sales_playbook').slice(0, limit);
  };

  const [playbooks, dbPolicies, productHits, custom] = await Promise.all([
    runCollectionSearch('sales_playbook', isTinyChitChat ? 1 : 2),
    isTinyChitChat || settings ? Promise.resolve([] as RagRetrievedChunk[]) : runCollectionSearch('store_policies', 1),
    isTinyChitChat ? Promise.resolve([] as RagRetrievedChunk[]) : runCollectionSearch('products_catalog', 3),
    isTinyChitChat ? Promise.resolve([] as RagRetrievedChunk[]) : runCollectionSearch('custom_knowledge', 2),
  ]);

  // ALWAYS compute store_policies dynamically from live `settings` so Admin Dashboard changes
  // (free shipping toggle, deposit rules, payment methods, hours) take effect instantly on the next message!
  let policies: RagRetrievedChunk[] = dbPolicies;
  if (!isTinyChitChat && settings && typeof settings === 'object') {
    const livePols = buildPolicyChunks(settings);
    policies = livePols
      .filter(p => p.id !== 'policy:store-identity' || /(?:عنوان|فرع|مواعيد|مكان|فون|تواصل|address|hours|فين|ساكن|لوكيشن|خريطة)/.test(qLower))
      .map(p => ({
        id: p.id,
        collection: 'store_policies',
        title: p.title,
        source_book: 'Live Store Settings',
        product_id: null,
        content: p.content,
        score: 1,
      }));
  }

  // LIVE JOIN `products` table so RAG product hits ALWAYS show real-time price & stock!
  const prodIds = productHits.map(p => p.product_id).filter(Boolean) as string[];
  if (prodIds.length > 0) {
    const liveRows = await sql`
      SELECT id, name_ar, price, old_price, stock_quantity, is_active, warranty
      FROM products
      WHERE id = ANY(${prodIds}) AND is_active = true
    `.catch(() => []);
    const liveMap = new Map<string, any>(liveRows.map((r: any) => [r.id, r]));
    for (const p of productHits) {
      const live = p.product_id ? liveMap.get(p.product_id) : null;
      if (live) {
        p.live_product = {
          id: live.id,
          name_ar: live.name_ar,
          price_egp: Math.round(Number(live.price || 0)),
          old_price_egp: live.old_price ? Math.round(Number(live.old_price)) : null,
          stock_quantity: Number(live.stock_quantity || 0),
          in_stock: Number(live.stock_quantity || 0) > 0,
          warranty: live.warranty || 'حسب سياسة المتجر',
          url: `${cfg.store_public_url}/product/${encodeURIComponent(live.id)}`,
        };
      }
    }
  }

  return {
    playbooks,
    policies,
    products: productHits.filter(p => Boolean(p.live_product)),
    custom,
    mode: queryVec ? 'hybrid_vector_trgm' : 'lexical_trgm',
  };
}

export async function getRagStats(sql: any) {
  await ensureAiRagSchema(sql);
  const rows = await sql`
    SELECT
      collection,
      COUNT(*)::int AS total_chunks,
      COUNT(*) FILTER (WHERE active = true)::int AS active_chunks,
      COUNT(*) FILTER (WHERE active = true AND embedding IS NOT NULL)::int AS embedded_chunks,
      MAX(updated_at) AS last_updated_at
    FROM ai_rag_chunks
    GROUP BY collection
    ORDER BY collection
  `;
  return rows;
}
