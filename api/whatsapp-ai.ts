import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { database, currentUser, applyCors, sameOrigin } from '../lib/session.js';
import { canAccessSection, isFullAdmin } from '../lib/access.js';
import { fetchWithTimeout } from '../server/monitoring.js';
import { checkRateLimit, extractClientIp } from '../server/rateLimit.js';
import { normalizeCrmBaseUrl, resolveCrmConfig } from '../server/whatsappCrm.js';
import {
  assertSafePublicHostname,
  isSafeExternalHttpsUrl,
  maskAiAgentConfigForAdmin,
  mergeAiAgentConfigUpdate,
  resolveAiAgentConfig,
} from '../server/aiAgent/config.js';
import {
  ensureAiAgentSchema,
  getAiAgentAnalytics,
} from '../server/aiAgent/schema.js';
import {
  embedTextWithGemini,
  ensureAiRagSchema,
  getRagStats,
  resolveGeminiEmbeddingKey,
  syncFullRagIndex,
} from '../server/aiAgent/rag.js';
import {
  handleWhatsAppWebhookEvent,
  runAbandonedCartFollowups,
  runAgentBatch,
} from '../server/aiAgent/engine.js';
import { testLangSmithConnection } from '../server/aiAgent/langsmith.js';
import {
  analyzeCustomerImage,
  resolveGovernorateFromLocation,
  testGroqConnection,
  testLlmProviderEntry,
  testOpenRouterConnection,
  testTavilyConnection,
} from '../server/aiAgent/media.js';
import { calculateServerShippingFee, validateAndComputeCouponDiscount } from '../server/pricing.js';

export const config = {
  api: {
    bodyParser: false,
  },
};

const MAX_WEBHOOK_BODY_BYTES = 4_500_000;
const MAX_ADMIN_BODY_BYTES = 4_500_000;
const MAX_SIM_IMAGE_BASE64_CHARS = 4_000_000;

function makeHttpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function verifyHmacSignature(rawBody: string, headerValue: string, secret: string): boolean {
  if (!secret || !headerValue) return false;
  const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(String(headerValue).trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

async function readRawBody(
  req: any,
  maxBytes = MAX_ADMIN_BODY_BYTES,
  opts?: { requireRawForHmac?: boolean }
): Promise<{ raw: string; parsed: any }> {
  const contentLength = Number(req?.headers?.['content-length'] || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw makeHttpError(413, 'Payload Too Large');
  }
  if (Buffer.isBuffer(req?.rawBody)) {
    if (req.rawBody.length > maxBytes) throw makeHttpError(413, 'Payload Too Large');
    const raw = req.rawBody.toString('utf8');
    let parsed: any = {};
    try { parsed = raw ? JSON.parse(raw) : {}; } catch {}
    return { raw, parsed };
  }
  if (typeof req?.rawBody === 'string') {
    if (Buffer.byteLength(req.rawBody, 'utf8') > maxBytes) throw makeHttpError(413, 'Payload Too Large');
    let parsed: any = {};
    try { parsed = req.rawBody ? JSON.parse(req.rawBody) : {}; } catch {}
    return { raw: req.rawBody, parsed };
  }
  if (typeof req?.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > maxBytes) throw makeHttpError(413, 'Payload Too Large');
    let parsed: any = {};
    try { parsed = req.body ? JSON.parse(req.body) : {}; } catch {}
    return { raw: req.body, parsed };
  }
  if (Buffer.isBuffer(req?.body)) {
    if (req.body.length > maxBytes) throw makeHttpError(413, 'Payload Too Large');
    const raw = req.body.toString('utf8');
    let parsed: any = {};
    try { parsed = raw ? JSON.parse(raw) : {}; } catch {}
    return { raw, parsed };
  }
  if (req?.body && typeof req.body === 'object') {
    if (opts?.requireRawForHmac) {
      throw makeHttpError(400, 'Raw request body is required for HMAC verification.');
    }
    const raw = JSON.stringify(req.body);
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) throw makeHttpError(413, 'Payload Too Large');
    return { raw, parsed: req.body };
  }
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    totalBytes += buf.length;
    if (totalBytes > maxBytes) {
      throw makeHttpError(413, 'Payload Too Large');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  let parsed: any = {};
  try { parsed = raw ? JSON.parse(raw) : {}; } catch {}
  return { raw, parsed };
}

async function loadStoreSettings(sql: any): Promise<any> {
  const rows = await sql`SELECT settings FROM store_settings WHERE id = 'main' LIMIT 1`;
  return rows[0]?.settings && typeof rows[0].settings === 'object' ? rows[0].settings : {};
}

async function saveAiAgentSettings(sql: any, nextAiConfig: Record<string, any>): Promise<any> {
  const updated = await sql`
    UPDATE store_settings
    SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{ai_agent_config}', ${JSON.stringify(nextAiConfig)}::jsonb, true),
        updated_at = NOW()
    WHERE id = 'main'
    RETURNING settings
  `;
  return updated[0]?.settings || {};
}

function mapDbRowToCartProduct(row: any) {
  const pd = row?.specs?.__product_data || {};
  return {
    id: row.id,
    name_ar: row.name_ar || '',
    name_en: row.name_en || '',
    category: row.category || 'accessories',
    brand: row.brand || '',
    price: Number(row.price || 0),
    original_price: row.old_price ? Number(row.old_price) : undefined,
    stock: Number(row.stock_quantity || 0),
    in_stock: Number(row.stock_quantity || 0) > 0,
    is_active: Boolean(row.is_active),
    is_featured: Boolean(row.is_featured),
    condition: row.is_preowned ? 'used' : 'new',
    warranty: row.warranty || '',
    images: Array.isArray(row.images) ? row.images : [],
    available_colors: Array.isArray(row.colors) ? row.colors : [],
    available_storages: Array.isArray(row.storage_options) ? row.storage_options : [],
    description_ar: row.description_ar || pd.description_ar || '',
    description_en: row.description_en || pd.description_en || '',
  };
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'no-store, private');
  applyCors(req, res, 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.status(200).end();

  const url = new URL(req.url || '/', `http://${req.headers?.host || 'localhost'}`);
  const action = String(req.query?.action || url.searchParams.get('action') || '').trim();
  const sql = database();

  try {
    // 1. Public server-authoritative cart link resolver (NO client-trusted prices)
    if (action === 'resolve-cart' && req.method === 'GET') {
      const ip = extractClientIp(req);
      if (ip && ip !== 'unknown') {
        const rl = await checkRateLimit(sql, { key: `resolve-cart:${ip}`, maxHits: 30, windowSeconds: 60, blockSeconds: 120 });
        if (!rl.allowed) {
          res.setHeader('Retry-After', String(rl.retryAfterSeconds || 60));
          return res.status(429).json({ ok: false, error: 'طلبات كثيرة. انتظر قليلاً ثم أعد المحاولة.' });
        }
      }
      await ensureAiAgentSchema(sql);
      const token = String(req.query?.token || url.searchParams.get('token') || '').trim();
      if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) {
        return res.status(400).json({ ok: false, error: 'رابط السلة غير صالح.' });
      }
      const rows = await sql`
        SELECT token, items, coupon_code, governorate, status, expires_at
        FROM ai_agent_cart_links
        WHERE token = ${token}
        LIMIT 1
      `;
      if (!rows.length) return res.status(404).json({ ok: false, error: 'رابط السلة غير موجود.' });
      const cartLink = rows[0];
      if (new Date(cartLink.expires_at).getTime() <= Date.now()) {
        return res.status(410).json({ ok: false, error: 'انتهت صلاحية رابط السلة.' });
      }
      if (cartLink.status !== 'active' && cartLink.status !== 'opened') {
        return res.status(410).json({ ok: false, error: 'تم استخدام رابط السلة أو إلغاؤه مسبقاً.' });
      }

      const rawItems: any[] = Array.isArray(cartLink.items) ? cartLink.items : [];
      const ids = Array.from(new Set(rawItems.map(i => String(i?.product_id || '')).filter(Boolean)));
      const dbProducts = ids.length
        ? await sql`
            SELECT id, name_ar, name_en, category, brand, price, old_price, stock_quantity, is_active, is_featured, is_preowned, warranty, colors, storage_options, images,
              specs->'__product_data'->>'description_ar' AS description_ar,
              specs->'__product_data'->>'description_en' AS description_en
            FROM products
            WHERE id = ANY(${ids}) AND is_active = true
          `
        : [];
      const byId = new Map<string, any>(dbProducts.map((p: any) => [p.id, p]));
      const items = rawItems
        .map(ri => {
          const row = byId.get(String(ri?.product_id || ''));
          if (!row || Number(row.stock_quantity || 0) <= 0) return null;
          const qty = Math.min(Number(row.stock_quantity), Math.max(1, Math.round(Number(ri.quantity) || 1)));
          return {
            product: mapDbRowToCartProduct(row),
            quantity: qty,
            selected_color: ri.color || undefined,
            selected_storage: ri.storage || undefined,
          };
        })
        .filter(Boolean) as any[];

      if (!items.length) {
        return res.status(404).json({ ok: false, error: 'المنتجات في هذا الرابط غير متاحة حالياً.' });
      }

      if (cartLink.status === 'active') {
        await sql`
          UPDATE ai_agent_cart_links
          SET opened_at = COALESCE(opened_at, NOW()),
              status = 'opened'
          WHERE token = ${token} AND (opened_at IS NULL OR status = 'active')
        `.catch(() => {});
      }

      const settings = await loadStoreSettings(sql);
      const cfg = resolveAiAgentConfig(settings);
      const rawCoupon = String(cartLink.coupon_code || '').trim().toUpperCase();
      const couponAllowed = rawCoupon && (
        !Array.isArray(cfg.allowed_coupon_codes) ||
        cfg.allowed_coupon_codes.length === 0 ||
        cfg.allowed_coupon_codes.map(c => String(c || '').trim().toUpperCase()).includes(rawCoupon)
      );
      const subtotal = items.reduce((sum, i) => sum + i.product.price * i.quantity, 0);
      const couponCheck = couponAllowed
        ? validateAndComputeCouponDiscount({ subtotal, couponCode: rawCoupon, settings })
        : { discount: 0 };
      const shippingFee = cartLink.governorate
        ? calculateServerShippingFee({ subtotal: subtotal - (couponCheck.discount || 0), governorate: cartLink.governorate, settings })
        : null;

      return res.status(200).json({
        ok: true,
        token,
        items,
        governorate: cartLink.governorate || null,
        coupon_code: couponCheck.couponCode || null,
        subtotal: Math.round(subtotal),
        discount: Math.round(couponCheck.discount || 0),
        shipping_fee: shippingFee !== null ? Math.round(shippingFee) : null,
      });
    }

    // 2. Inbound webhook from WhatsApp Pro CRM (HMAC-SHA256 verified)
    if (action === 'webhook' && req.method === 'POST') {
      const ip = extractClientIp(req);
      if (ip && ip !== 'unknown') {
        const rl = await checkRateLimit(sql, { key: `wa-ai-webhook:${ip}`, maxHits: 120, windowSeconds: 60, blockSeconds: 60 });
        if (!rl.allowed) {
          res.setHeader('Retry-After', String(rl.retryAfterSeconds || 60));
          return res.status(429).json({ ok: false, error: 'Too Many Requests' });
        }
      }
      const { raw, parsed } = await readRawBody(req, MAX_WEBHOOK_BODY_BYTES, { requireRawForHmac: true });
      const settings = await loadStoreSettings(sql);
      const cfg = resolveAiAgentConfig(settings);

      if (!cfg.webhook_secret) {
        return res.status(403).json({ ok: false, error: 'webhook_secret is not configured.' });
      }
      const sigHeader = String(req.headers?.['x-wapro-signature'] || '');
      if (!verifyHmacSignature(raw, sigHeader, cfg.webhook_secret)) {
        return res.status(401).json({ ok: false, error: 'Invalid webhook signature.' });
      }

      const event = String(parsed?.event || req.headers?.['x-wapro-event'] || 'message_received');
      const result = await handleWhatsAppWebhookEvent({
        sql,
        settings,
        event,
        message: parsed?.message || {},
        contact: parsed?.contact || {},
      });
      return res.status(200).json(result);
    }

    // 3. Abandoned cart follow-up cron
    if (action === 'followup-cron') {
      const cronSecret = String(process.env.CRON_SECRET || '').trim();
      const authHeader = String(req.headers?.authorization || '');
      const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const a = Buffer.from(bearerToken);
      const b = Buffer.from(cronSecret);
      if (!cronSecret || a.length === 0 || a.length !== b.length || !timingSafeEqual(a, b)) {
        return res.status(401).json({ ok: false, error: 'Unauthorized cron call.' });
      }
      const settings = await loadStoreSettings(sql);
      const out = await runAbandonedCartFollowups(sql, settings);
      return res.status(200).json({ ok: true, ...out });
    }

    // 4. All remaining actions require authenticated admin with `ai_agent` permission
    const user = await currentUser(req, sql);
    if (!user) return res.status(401).json({ ok: false, error: 'يرجى تسجيل الدخول بحساب الإدارة.' });
    if (!canAccessSection(user, 'ai_agent')) {
      return res.status(403).json({ ok: false, error: 'هذا القسم غير متاح ضمن صلاحيات حسابك.' });
    }
    if (req.method === 'POST' && !sameOrigin(req)) {
      return res.status(403).json({ ok: false, error: 'مصدر الطلب غير مسموح.' });
    }

    await ensureAiAgentSchema(sql);
    const { parsed: body } = req.method === 'POST' ? await readRawBody(req) : { parsed: {} };
    const settings = await loadStoreSettings(sql);
    const cfg = resolveAiAgentConfig(settings);

    if (action === 'getConfig') {
      return res.status(200).json({
        ok: true,
        config: maskAiAgentConfigForAdmin(cfg),
        webhook_url: `${cfg.store_public_url}/api/whatsapp-ai?action=webhook`,
        crm_configured: resolveCrmConfig(settings).configured,
      });
    }

    if (action === 'saveConfig' && req.method === 'POST') {
      const merged = mergeAiAgentConfigUpdate(settings.ai_agent_config, body?.config || body || {});
      try {
        if (merged.override_crm_url) {
          merged.override_crm_url = await assertSafePublicHostname(normalizeCrmBaseUrl(merged.override_crm_url));
        }
        if (merged.store_public_url) {
          merged.store_public_url = await assertSafePublicHostname(String(merged.store_public_url));
        }
        if (Array.isArray(merged.llm_providers)) {
          for (const prov of merged.llm_providers) {
            if (prov?.provider === 'custom' && prov.enabled !== false && prov.base_url) {
              prov.base_url = await assertSafePublicHostname(String(prov.base_url));
            }
          }
        }
      } catch (urlErr: any) {
        return res.status(400).json({ ok: false, error: urlErr?.message || 'أحد الروابط المدخلة غير آمن أو غير صالح.' });
      }
      if (!merged.webhook_secret) {
        merged.webhook_secret = randomBytes(24).toString('hex');
      }
      const nextSettings = await saveAiAgentSettings(sql, merged);
      const resolved = resolveAiAgentConfig(nextSettings);
      return res.status(200).json({
        ok: true,
        config: maskAiAgentConfigForAdmin(resolved),
        webhook_url: `${resolved.store_public_url}/api/whatsapp-ai?action=webhook`,
      });
    }

    if (action === 'syncWebhookToCrm' && req.method === 'POST') {
      const currentRaw = settings.ai_agent_config && typeof settings.ai_agent_config === 'object' ? { ...settings.ai_agent_config } : {};
      let webhookSecret = cfg.webhook_secret;
      if (!webhookSecret) {
        webhookSecret = randomBytes(24).toString('hex');
        currentRaw.webhook_secret = webhookSecret;
        await saveAiAgentSettings(sql, currentRaw);
      }

      const crm = cfg.override_crm_url && cfg.override_crm_email && cfg.override_crm_password
        ? {
            baseUrl: normalizeCrmBaseUrl(cfg.override_crm_url),
            email: cfg.override_crm_email,
            password: cfg.override_crm_password,
            configured: true,
          }
        : resolveCrmConfig(settings);

      if (!crm.configured) {
        return res.status(400).json({ ok: false, error: 'بيانات اتصال WhatsApp Pro CRM غير مضبوطة بعد.' });
      }

      let safeCrmBaseUrl = '';
      try {
        safeCrmBaseUrl = await assertSafePublicHostname(crm.baseUrl);
        await assertSafePublicHostname(cfg.store_public_url);
      } catch (urlErr: any) {
        return res.status(400).json({ ok: false, error: urlErr?.message || 'رابط خادم CRM أو المتجر غير آمن.' });
      }

      const loginRes = await fetchWithTimeout(
        `${safeCrmBaseUrl}/api/auth/login`,
        {
          method: 'POST',
          redirect: 'manual',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: crm.email, password: crm.password }),
        },
        8000
      );
      if (!loginRes.ok) return res.status(502).json({ ok: false, error: `تعذر تسجيل الدخول إلى CRM (HTTP ${loginRes.status})` });
      const loginData: any = await loginRes.json().catch(() => null);
      if (!loginData?.token) return res.status(502).json({ ok: false, error: 'لم يتم استلام JWT من CRM' });

      const webhookUrl = `${cfg.store_public_url}/api/whatsapp-ai?action=webhook`;
      const saveRes = await fetchWithTimeout(
        `${safeCrmBaseUrl}/api/settings`,
        {
          method: 'POST',
          redirect: 'manual',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${loginData.token}`,
          },
          body: JSON.stringify({
            externalWebhookUrl: webhookUrl,
            externalWebhookSecret: webhookSecret,
            externalWebhookEnabled: true,
            externalWebhookSkipLegacyAutoReply: true,
            botEnabled: false,
          }),
        },
        9000
      );
      if (!saveRes.ok) {
        return res.status(502).json({ ok: false, error: `تعذر تحديث إعدادات Webhook في CRM (HTTP ${saveRes.status})` });
      }
      return res.status(200).json({
        ok: true,
        webhook_url: webhookUrl,
        message: 'تم ربط WhatsApp Pro CRM بالإجنت وتفعيل الـ Webhook المشفر بنجاح ✅',
      });
    }

    if (action === 'testConnections' && req.method === 'POST') {
      const enabledPool = (cfg.llm_providers || []).filter(p => p.enabled !== false);
      const [openrouter, langsmith, tavily, groq, poolResults] = await Promise.all([
        testOpenRouterConnection(cfg),
        testLangSmithConnection(cfg),
        testTavilyConnection(cfg),
        testGroqConnection(cfg),
        Promise.all(
          enabledPool.map(async p => {
            if (p.provider === 'custom') {
              try {
                if (!p.base_url || !isSafeExternalHttpsUrl(p.base_url)) {
                  return { id: p.id, label: p.label, provider: p.provider, model: p.model, ok: false, message: 'رابط Base URL غير آمن.' };
                }
                await assertSafePublicHostname(p.base_url);
              } catch {
                return { id: p.id, label: p.label, provider: p.provider, model: p.model, ok: false, message: 'تم رفض الرابط (SSRF guard).' };
              }
            }
            const resEntry = await testLlmProviderEntry(p, cfg.store_public_url);
            return resEntry.ok
              ? resEntry
              : { ...resEntry, message: String(resEntry.message || '').replace(/HTTP (\d+):.*$/s, 'HTTP $1') };
          })
        ),
      ]);
      return res.status(200).json({ ok: true, results: { openrouter, langsmith, tavily, groq, llm_pool: poolResults } });
    }

    if (action === 'listConversations') {
      const limit = Math.min(100, Math.max(10, Number(req.query?.limit || url.searchParams.get('limit') || 50)));
      const stage = String(req.query?.stage || url.searchParams.get('stage') || '').trim();
      const rows = stage && stage !== 'all'
        ? await sql`
            SELECT id, channel, contact_jid, phone, customer_name, stage, bot_paused, paused_until, pause_reason, last_customer_msg_at, last_bot_msg_at, last_cart_token, message_count, summary, preferred_governorate, updated_at
            FROM ai_agent_conversations
            WHERE stage = ${stage}
            ORDER BY updated_at DESC
            LIMIT ${limit}
          `
        : await sql`
            SELECT id, channel, contact_jid, phone, customer_name, stage, bot_paused, paused_until, pause_reason, last_customer_msg_at, last_bot_msg_at, last_cart_token, message_count, summary, preferred_governorate, updated_at
            FROM ai_agent_conversations
            ORDER BY updated_at DESC
            LIMIT ${limit}
          `;
      return res.status(200).json({ ok: true, conversations: rows });
    }

    if (action === 'getConversation') {
      const id = String(req.query?.id || url.searchParams.get('id') || '').trim();
      if (!id) return res.status(400).json({ ok: false, error: 'id مطلوب' });
      const [convRows, msgRows, runRows] = await Promise.all([
        sql`SELECT * FROM ai_agent_conversations WHERE id = ${id} LIMIT 1`,
        sql`SELECT * FROM ai_agent_messages WHERE conversation_id = ${id} ORDER BY created_at ASC LIMIT 200`,
        sql`SELECT id, model_used, tools_called, guardrail_flags, total_tokens, estimated_cost_usd, latency_ms, status, langsmith_trace_url, error_message, created_at FROM ai_agent_runs WHERE conversation_id = ${id} ORDER BY created_at DESC LIMIT 20`,
      ]);
      if (!convRows.length) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });
      return res.status(200).json({ ok: true, conversation: convRows[0], messages: msgRows, runs: runRows });
    }

    if (action === 'toggleConversationPause' && req.method === 'POST') {
      const id = String(body?.id || '').trim();
      const paused = Boolean(body?.paused);
      if (!id) return res.status(400).json({ ok: false, error: 'id مطلوب' });
      await sql`
        UPDATE ai_agent_conversations
        SET bot_paused = ${paused},
            paused_until = NULL,
            pause_reason = ${paused ? 'تم الإيقاف يدوياً من لوحة الإدارة' : null},
            updated_at = NOW()
        WHERE id = ${id}
      `;
      return res.status(200).json({ ok: true, id, paused });
    }

    if (action === 'sendManualReply' && req.method === 'POST') {
      const id = String(body?.id || '').trim();
      const text = String(body?.text || '').trim().slice(0, 4000);
      if (!id || !text) return res.status(400).json({ ok: false, error: 'id و text مطلوبين.' });
      const convRows = await sql`SELECT id, channel, contact_jid FROM ai_agent_conversations WHERE id = ${id} LIMIT 1`;
      if (!convRows.length) return res.status(404).json({ ok: false, error: 'المحادثة غير موجودة.' });
      const conv = convRows[0];
      const msgId = `manual-${Date.now()}-${randomBytes(3).toString('hex')}`;
      if (conv.channel === 'whatsapp') {
        const crm = cfg.override_crm_url && cfg.override_crm_email && cfg.override_crm_password
          ? {
              baseUrl: normalizeCrmBaseUrl(cfg.override_crm_url),
              email: cfg.override_crm_email,
              password: cfg.override_crm_password,
              configured: true,
            }
          : resolveCrmConfig(settings);
        if (!crm.configured) return res.status(400).json({ ok: false, error: 'CRM غير مضبوط.' });
        let safeCrmBaseUrl = '';
        try {
          safeCrmBaseUrl = await assertSafePublicHostname(crm.baseUrl);
        } catch {
          return res.status(400).json({ ok: false, error: 'رابط CRM غير آمن.' });
        }
        const loginRes = await fetchWithTimeout(`${safeCrmBaseUrl}/api/auth/login`, {
          method: 'POST',
          redirect: 'manual',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: crm.email, password: crm.password }),
        }, 8000);
        const loginData: any = loginRes.ok ? await loginRes.json().catch(() => null) : null;
        if (!loginRes.ok || !loginData?.token) {
          await sql`
            INSERT INTO ai_agent_messages (id, conversation_id, direction, sender_role, text, media_type, processed_by_ai, sent_status, error_message)
            VALUES (${msgId}, ${id}, 'outbound', 'human_agent', ${text}, 'text', true, 'failed', ${`CRM login HTTP ${loginRes.status}`})
          `.catch(() => {});
          return res.status(502).json({ ok: false, error: `تعذر تسجيل الدخول إلى CRM (HTTP ${loginRes.status})` });
        }
        const sendRes = await fetchWithTimeout(`${safeCrmBaseUrl}/api/contacts/${encodeURIComponent(conv.contact_jid)}/send`, {
          method: 'POST',
          redirect: 'manual',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${loginData.token}` },
          body: JSON.stringify({ text, autoReplied: false, autoPauseBot: true }),
        }, 12000);
        if (!sendRes.ok) {
          await sql`
            INSERT INTO ai_agent_messages (id, conversation_id, direction, sender_role, text, media_type, processed_by_ai, sent_status, error_message)
            VALUES (${msgId}, ${id}, 'outbound', 'human_agent', ${text}, 'text', true, 'failed', ${`CRM send HTTP ${sendRes.status}`})
          `.catch(() => {});
          return res.status(502).json({ ok: false, error: `تعذر إرسال الرسالة عبر CRM (HTTP ${sendRes.status})` });
        }
      }
      await sql`
        INSERT INTO ai_agent_messages (id, conversation_id, direction, sender_role, text, media_type, processed_by_ai, sent_status)
        VALUES (${msgId}, ${id}, 'outbound', 'human_agent', ${text}, 'text', true, 'sent')
      `;
      await sql`
        UPDATE ai_agent_conversations
        SET bot_paused = true, paused_until = NULL, pause_reason = 'رد موظف من لوحة الإدارة', last_human_msg_at = NOW(), updated_at = NOW()
        WHERE id = ${id}
      `;
      return res.status(200).json({ ok: true, id: msgId });
    }

    if (action === 'listRuns') {
      const limit = Math.min(100, Math.max(10, Number(req.query?.limit || url.searchParams.get('limit') || 40)));
      const rows = await sql`
        SELECT id, conversation_id, channel, langsmith_trace_url, model_used, tools_called, guardrail_flags, total_tokens, estimated_cost_usd, latency_ms, status, error_message, created_at
        FROM ai_agent_runs
        ORDER BY created_at DESC
        LIMIT ${limit}
      `;
      return res.status(200).json({ ok: true, runs: rows });
    }

    if (action === 'getAnalytics') {
      const analytics = await getAiAgentAnalytics(sql);
      return res.status(200).json({ ok: true, analytics });
    }

    if (action === 'listStockRequests') {
      const rows = await sql`
        SELECT * FROM ai_agent_stock_requests ORDER BY created_at DESC LIMIT 100
      `;
      return res.status(200).json({ ok: true, requests: rows });
    }

    if (action === 'updateStockRequest' && req.method === 'POST') {
      const id = String(body?.id || '').trim();
      const status = ['open', 'notified', 'closed'].includes(body?.status) ? body.status : 'closed';
      await sql`UPDATE ai_agent_stock_requests SET status = ${status} WHERE id = ${id}`;
      return res.status(200).json({ ok: true, id, status });
    }

    // RAG Knowledge Base endpoints
    if (action === 'getRagStats') {
      const stats = await getRagStats(sql);
      const chunks = await sql`
        SELECT id, collection, title, source_book, tags, (embedding IS NOT NULL) AS has_embedding, updated_at
        FROM ai_rag_chunks
        WHERE active = true AND collection IN ('sales_playbook', 'custom_knowledge', 'store_policies')
        ORDER BY collection, updated_at DESC
        LIMIT 100
      `;
      return res.status(200).json({ ok: true, stats, chunks, embeddings_key_ready: Boolean(resolveGeminiEmbeddingKey(cfg)) });
    }

    if (action === 'syncRag' && req.method === 'POST') {
      const maxEmbeds = Math.min(250, Math.max(0, Number(body?.maxEmbeds ?? 120)));
      const result = await syncFullRagIndex(sql, settings, cfg, { maxEmbedsPerRun: maxEmbeds });
      const stats = await getRagStats(sql);
      return res.status(200).json({ ok: true, result, stats });
    }

    if (action === 'saveRagCustom' && req.method === 'POST') {
      await ensureAiRagSchema(sql);
      const title = String(body?.title || '').trim().slice(0, 260);
      const content = String(body?.content || '').trim().slice(0, 6000);
      const sourceBook = String(body?.source_book || 'إدارة جو ستور').trim().slice(0, 180);
      const collection = body?.collection === 'sales_playbook' ? 'sales_playbook' : 'custom_knowledge';
      const tags = Array.isArray(body?.tags)
        ? body.tags.map((t: any) => String(t || '').trim()).filter(Boolean)
        : String(body?.tags || '').split(/[,،\n]+/).map(s => s.trim()).filter(Boolean);
      if (!title || !content) return res.status(400).json({ ok: false, error: 'العنوان والمحتوى مطلوبين.' });

      const id = body?.id ? String(body.id).replace(/[^a-zA-Z0-9:_-]/g, '').slice(0, 160) : `${collection === 'sales_playbook' ? 'pb' : 'custom'}-${Date.now()}`;
      const hash = (await import('node:crypto')).createHash('sha256').update(`${title}\n${content}\n${tags.join(',')}`).digest('hex');
      const embKey = resolveGeminiEmbeddingKey(cfg);
      const vec = embKey ? await embedTextWithGemini({ text: `${title}\n${content}`, taskType: 'RETRIEVAL_DOCUMENT', apiKey: embKey, title }) : null;
      if (vec) {
        const vecLit = `[${vec.map(n => Number(n.toFixed(6))).join(',')}]`;
        await sql.query(
          `INSERT INTO ai_rag_chunks (id, collection, title, source_book, content, content_hash, tags, embedding, embedding_model, active, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::text[], $8::vector, 'gemini-embedding-001', true, NOW())
           ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, source_book = EXCLUDED.source_book, content = EXCLUDED.content, content_hash = EXCLUDED.content_hash, tags = EXCLUDED.tags, embedding = EXCLUDED.embedding, embedding_model = EXCLUDED.embedding_model, active = true, updated_at = NOW()`,
          [id, collection, title, sourceBook, content, hash, tags, vecLit]
        );
      } else {
        await sql.query(
          `INSERT INTO ai_rag_chunks (id, collection, title, source_book, content, content_hash, tags, active, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7::text[], true, NOW())
           ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, source_book = EXCLUDED.source_book, content = EXCLUDED.content, content_hash = EXCLUDED.content_hash, tags = EXCLUDED.tags, active = true, updated_at = NOW()`,
          [id, collection, title, sourceBook, content, hash, tags]
        );
      }
      return res.status(200).json({ ok: true, id, embedded: Boolean(vec) });
    }

    if (action === 'deleteRagCustom' && req.method === 'POST') {
      const id = String(body?.id || '').trim();
      if (!id) return res.status(400).json({ ok: false, error: 'id مطلوب' });
      await sql`DELETE FROM ai_rag_chunks WHERE id = ${id}`;
      return res.status(200).json({ ok: true, id });
    }

    if (action === 'simulateChat' && req.method === 'POST') {
      const simRl = await checkRateLimit(sql, { key: `wa-sim:${user.id}`, maxHits: 15, windowSeconds: 60, blockSeconds: 120 });
      if (!simRl.allowed) {
        res.setHeader('Retry-After', String(simRl.retryAfterSeconds || 60));
        return res.status(429).json({ ok: false, error: 'محاولات اختبار متكررة. انتظر قليلاً.' });
      }
      const sessionId = String(body?.sessionId || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60) || 'default';
      const convId = `sim:${sessionId}`;
      const reset = Boolean(body?.reset);
      if (reset) {
        await sql`DELETE FROM ai_agent_conversations WHERE id = ${convId}`;
        return res.status(200).json({ ok: true, reset: true });
      }

      const simMessages: any[] = Array.isArray(body?.messages) && body.messages.length
        ? body.messages
        : body?.text || body?.imageBase64
          ? [{
              text: String(body?.text || ''),
              quotedText: body?.quotedText ? String(body.quotedText) : undefined,
              quotedMessageId: body?.quotedMessageId ? String(body.quotedMessageId) : undefined,
              locationText: body?.locationText ? String(body.locationText) : undefined,
              imageBase64: body?.imageBase64 || undefined,
              mimeType: body?.mimeType || undefined,
            }]
          : [];
      if (!simMessages.length) {
        return res.status(400).json({ ok: false, error: 'اكتب رسالة واحدة على الأقل للتجربة.' });
      }
      for (const sm of simMessages.slice(0, 6)) {
        if (sm?.imageBase64 && String(sm.imageBase64).length > MAX_SIM_IMAGE_BASE64_CHARS) {
          return res.status(413).json({ ok: false, error: 'حجم الصورة أكبر من الحد المسموح للاختبار.' });
        }
      }

      await sql`
        INSERT INTO ai_agent_conversations (id, channel, contact_jid, phone, customer_name, stage, updated_at)
        VALUES (${convId}, 'simulator', ${convId}, ${String(body?.phone || '201554826209')}, ${String(body?.customerName || 'عميل اختبار')}, 'new', NOW())
        ON CONFLICT (id) DO NOTHING
      `;
      const convRows = await sql`SELECT * FROM ai_agent_conversations WHERE id = ${convId} LIMIT 1`;

      const batchRows: any[] = [];
      for (const sm of simMessages.slice(0, 6)) {
        const msgId = `sim-msg-${Date.now()}-${randomBytes(3).toString('hex')}`;
        const meta: Record<string, any> = {};
        let mediaType = 'text';
        if (sm.quotedText) {
          meta.quotedMessageId = sm.quotedMessageId || `q-${randomBytes(2).toString('hex')}`;
          meta.quotedText = String(sm.quotedText);
          meta.quotedFromMe = Boolean(sm.quotedFromMe);
        }
        if (sm.locationText) {
          mediaType = 'location';
          const locRes = resolveGovernorateFromLocation({ address: String(sm.locationText), name: String(sm.locationText) });
          meta.locationHint = locRes.hintText;
        }
        if (sm.imageBase64) {
          mediaType = 'image';
          const vis = await analyzeCustomerImage({
            cfg,
            base64: String(sm.imageBase64),
            mimeType: sm.mimeType || 'image/jpeg',
            caption: sm.text,
          });
          if (vis.ok) {
            meta.visionSummary = vis.summary;
            meta.isReceipt = vis.isReceipt;
            if (vis.productQuery) meta.productQuery = vis.productQuery;
            if (vis.receiptData) meta.receiptData = vis.receiptData;
          }
        }
        await sql`
          INSERT INTO ai_agent_messages (id, conversation_id, direction, sender_role, text, media_type, media_meta, processed_by_ai, sent_status)
          VALUES (${msgId}, ${convId}, 'inbound', 'customer', ${String(sm.text || '')}, ${mediaType}, ${JSON.stringify(meta)}::jsonb, true, 'received')
        `;
        batchRows.push({ id: msgId, text: String(sm.text || ''), media_type: mediaType, media_meta: meta });
      }

      const allowCustomerLookup = Boolean(
        isFullAdmin(user) || canAccessSection(user, 'orders') || canAccessSection(user, 'users')
      );
      const result = await runAgentBatch({
        sql,
        settings,
        cfg,
        conversationId: convId,
        channel: 'simulator',
        contactJid: convId,
        phone: String(body?.phone || '201554826209'),
        customerName: String(body?.customerName || 'عميل اختبار'),
        batchMessages: batchRows,
        existingConv: convRows[0],
        allowCustomerLookup,
      });
      return res.status(200).json({ ok: true, result });
    }

    return res.status(400).json({ ok: false, error: `Unknown action: ${action}` });
  } catch (err: any) {
    console.error('[api/whatsapp-ai] error:', err?.message || err);
    if (err?.status && err.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ ok: false, error: String(err.message || 'Bad Request') });
    }
    return res.status(500).json({ ok: false, error: 'حدث خطأ داخلي في الخادم.' });
  }
}
