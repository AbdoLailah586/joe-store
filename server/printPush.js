/**
 * Real-time Print Queue Push Notifications (Zero-Polling Trigger)
 *
 * Uses Upstash Redis REST Pub/Sub (`PUBLISH` + Server-Sent Events `/subscribe`)
 * and/or an optional HTTP webhook so branch print stations wake up immediately
 * when an order becomes printable without waking Neon Postgres on idle polls.
 */

export const PRINT_PUSH_CHANNEL = 'joe:print_orders';
export const PRINT_DIRTY_KEY = 'joe:print_dirty';

function readUpstashConfig(env = process.env) {
  const url = String(env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || '').trim().replace(/\/+$/, '');
  const token = String(env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || '').trim();
  const readonlyToken = String(
    env.UPSTASH_REDIS_REST_READONLY_TOKEN || env.KV_REST_API_READ_ONLY_TOKEN || ''
  ).trim();
  return { url, token, readonlyToken };
}

function withTimeout(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  timer.unref?.();
  return controller.signal;
}

/**
 * Publishes an immediate push trigger when an order is created, paid, or requeued.
 * Safe no-op if Upstash/Webhook env vars are not configured; never throws.
 */
export async function notifyPrintQueueChanged(payload = {}, env = process.env, fetchImpl = fetch) {
  const ts = Date.now();
  const eventPayload = JSON.stringify({
    event: String(payload.event || 'print_ready'),
    orderId: payload.orderId || undefined,
    orderNumber: payload.orderNumber || undefined,
    ts
  });

  const tasks = [];
  const { url, token } = readUpstashConfig(env);
  if (url && token) {
    tasks.push(
      fetchImpl(`${url}/pipeline`, {
        method: 'POST',
        signal: withTimeout(2500),
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify([
          ['SET', PRINT_DIRTY_KEY, String(ts), 'EX', '86400'],
          ['PUBLISH', PRINT_PUSH_CHANNEL, eventPayload]
        ])
      }).catch(() => {})
    );
  }

  const webhookUrl = String(env.PRINT_PUSH_WEBHOOK_URL || '').trim();
  if (webhookUrl) {
    const headers = { 'Content-Type': 'application/json' };
    const secret = String(env.PRINT_PUSH_WEBHOOK_SECRET || '').trim();
    if (secret) headers['x-print-webhook-secret'] = secret;
    tasks.push(
      fetchImpl(webhookUrl, {
        method: 'POST',
        signal: withTimeout(2500),
        headers,
        body: eventPayload
      }).catch(() => {})
    );
  }

  if (tasks.length) {
    await Promise.allSettled(tasks);
  }
}

/**
 * Clears the pending dirty marker in Redis once Neon confirms zero pending print orders.
 */
export async function clearPrintDirtySignal(env = process.env, fetchImpl = fetch) {
  const { url, token } = readUpstashConfig(env);
  if (!url || !token) return;
  try {
    await fetchImpl(`${url}/del/${encodeURIComponent(PRINT_DIRTY_KEY)}`, {
      method: 'POST',
      signal: withTimeout(2000),
      headers: { Authorization: `Bearer ${token}` }
    }).catch(() => {});
  } catch {}
}

/**
 * Exposes read-only SSE subscription config ONLY to authenticated branch print stations.
 */
export function getPrintPushClientConfig(env = process.env) {
  const { url, readonlyToken } = readUpstashConfig(env);
  if (url && readonlyToken) {
    return {
      mode: 'upstash_sse',
      url,
      token: readonlyToken,
      channel: PRINT_PUSH_CHANNEL,
      dirtyKey: PRINT_DIRTY_KEY
    };
  }
  const customStreamUrl = String(env.PRINT_PUSH_SSE_URL || '').trim();
  if (customStreamUrl) {
    return {
      mode: 'sse',
      url: customStreamUrl
    };
  }
  return null;
}
