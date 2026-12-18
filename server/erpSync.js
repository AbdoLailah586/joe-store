import { createHmac } from 'node:crypto';

function withTimeout(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  timer.unref?.();
  return controller.signal;
}

export function resolveErpSyncConfig(env = process.env) {
  const webhookUrl = String(env.JOE_SAHL_ERP_WEBHOOK_URL || env.ERP_SYNC_WEBHOOK_URL || '').trim();
  const secret = String(env.SYNC_WEBHOOK_SECRET || env.JOE_SAHL_SYNC_SECRET || '').trim();
  return {
    configured: Boolean(webhookUrl && secret),
    webhookUrl,
    secret,
  };
}

export function signErpWebhook(rawBody, secret) {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

export function mapDbProductToErpSync(row) {
  if (!row) return null;
  const specs = row.specs && typeof row.specs === 'object' ? row.specs : {};
  const pData = specs.__product_data && typeof specs.__product_data === 'object' ? specs.__product_data : {};
  const barcode = String(specs['الباركود الدولي'] || pData.sku || pData.source_item_code || '').slice(0, 75);
  const code = String(pData.source_item_code || pData.sku || '').slice(0, 75);
  const imgs = Array.isArray(row.images) ? row.images : [];
  return {
    id: String(row.id),
    nameAr: String(row.name_ar || row.name_en || row.id),
    nameEn: String(row.name_en || ''),
    category: String(row.category || 'accessories'),
    brand: String(row.brand || ''),
    price: Number(row.price || 0),
    costPrice: row.cost_price != null ? Number(row.cost_price) : pData.cost_price != null ? Number(pData.cost_price) : undefined,
    stockQuantity: Math.max(0, Number(row.stock_quantity ?? 0)),
    isActive: Boolean(row.is_active ?? true),
    barcode: barcode || undefined,
    code: code || undefined,
    imageUrl: typeof imgs[0] === 'string' ? imgs[0] : '',
  };
}

export async function sendErpWebhookDirect(payload, env = process.env, fetchImpl = fetch) {
  const cfg = resolveErpSyncConfig(env);
  if (!cfg.configured) {
    return { ok: false, skipped: true, error: 'ERP sync env not configured' };
  }
  const rawBody = JSON.stringify(payload);
  const sig = signErpWebhook(rawBody, cfg.secret);
  try {
    const res = await fetchImpl(cfg.webhookUrl, {
      method: 'POST',
      signal: withTimeout(2800),
      headers: {
        'Content-Type': 'application/json',
        'x-joe-sync-signature': sig,
      },
      body: rawBody,
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, status: res.status, error: `HTTP ${res.status}: ${text.slice(0, 200)}` };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function notifySahlErp(sql, payload, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const enqueueJob = options.enqueueJob;
  const res = await sendErpWebhookDirect(payload, env, fetchImpl);
  if (!res.ok && !res.skipped && typeof enqueueJob === 'function' && typeof sql === 'function') {
    await enqueueJob(sql, 'erp_sync_webhook', payload).catch(() => {});
  }
  return res;
}
