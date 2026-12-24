import { randomBytes } from 'node:crypto';
import { dispatchWhatsAppViaCrm, resolveCrmConfig } from './whatsappCrm.js';

export type AlertSeverity = 'info' | 'warn' | 'error' | 'critical';

/**
 * Wraps fetch with an AbortController timeout so slow third-party gateways never hang serverless invocations.
 */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 10000,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  if (init.signal) {
    return fetchImpl(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`External request timed out after ${timeoutMs}ms`)), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Emits a structured JSON log without exposing sensitive credentials.
 */
export function logStructured(level: AlertSeverity, event: string, details: Record<string, any> = {}): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...details
  };
  const line = JSON.stringify(payload);
  if (level === 'critical' || level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}

const alertCooldownCache = new Map<string, number>();
const MAX_COOLDOWN_ENTRIES = 500;
let lastWorkflowDispatchAt = 0;

export function clearAlertCooldownCache(): void {
  alertCooldownCache.clear();
  lastWorkflowDispatchAt = 0;
}

function claimCooldownSlot(key: string, windowSeconds: number): boolean {
  if (!key || windowSeconds <= 0) return true;
  const now = Date.now();
  const expiresAt = alertCooldownCache.get(key) || 0;
  if (expiresAt > now) return false;
  if (alertCooldownCache.size >= MAX_COOLDOWN_ENTRIES) {
    for (const [k, exp] of alertCooldownCache.entries()) {
      if (exp <= now) alertCooldownCache.delete(k);
    }
    if (alertCooldownCache.size >= MAX_COOLDOWN_ENTRIES) {
      const oldestKey = alertCooldownCache.keys().next().value;
      if (oldestKey) alertCooldownCache.delete(oldestKey);
    }
  }
  alertCooldownCache.set(key, now + windowSeconds * 1000);
  return true;
}

/**
 * Optionally wakes up the emergency GitHub Actions watchdog workflow for critical incidents.
 * Guarded by a 15-minute cooldown so alert bursts never exhaust Actions minutes.
 */
export async function triggerInstantAiWorkflow(params: {
  severity: AlertSeverity;
  source: string;
  message: string;
  alertId?: string;
}): Promise<{ triggered: boolean; skipped?: string }> {
  if (params.severity !== 'critical') return { triggered: false, skipped: 'non_critical' };
  const token = String(process.env.GITHUB_WATCHDOG_TOKEN || process.env.GH_WATCHDOG_TOKEN || '').trim();
  if (!token) return { triggered: false, skipped: 'token_not_configured' };
  const repo = String(process.env.GITHUB_WATCHDOG_REPO || 'AbdoLailah586/joe-store').trim();
  const workflowFile = String(process.env.GITHUB_WATCHDOG_WORKFLOW || 'watchdog-dispatch.yml').trim();
  const ref = String(process.env.GITHUB_WATCHDOG_REF || 'main').trim();
  const cooldownMs = Math.max(60_000, Number(process.env.WATCHDOG_DISPATCH_COOLDOWN_MS || 15 * 60_000));
  const now = Date.now();
  if (lastWorkflowDispatchAt && now - lastWorkflowDispatchAt < cooldownMs) {
    return { triggered: false, skipped: 'cooldown' };
  }
  lastWorkflowDispatchAt = now;
  try {
    const res = await fetchWithTimeout(
      `https://api.github.com/repos/${repo}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'joe-store-watchdog'
        },
        body: JSON.stringify({
          ref,
          inputs: {
            source: String(params.source).slice(0, 80),
            severity: params.severity,
            summary: String(params.message).slice(0, 240),
            alert_id: String(params.alertId || '').slice(0, 100)
          }
        })
      },
      5000
    );
    return { triggered: res.status === 204 || res.ok, ...(res.ok || res.status === 204 ? {} : { skipped: `http_${res.status}` }) };
  } catch (err: any) {
    return { triggered: false, skipped: String(err?.message || 'dispatch_error').slice(0, 80) };
  }
}

export async function ensureSystemAlertsTable(sql: any): Promise<void> {
  if (!sql?.query) return;
  await sql.query(`
    CREATE TABLE IF NOT EXISTS system_alerts (
      id VARCHAR(120) PRIMARY KEY,
      severity VARCHAR(20) NOT NULL DEFAULT 'error',
      source VARCHAR(100) NOT NULL,
      message TEXT NOT NULL,
      order_number VARCHAR(120),
      gateway_txn_id VARCHAR(160),
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      resolved BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}

/**
 * Records an operational alert in structured logs and DB, and optionally notifies admins via WhatsApp.
 * Supports L1 memory + DB deduplication via `dedupeKey` and `dedupeWindowSeconds`.
 */
export async function recordOperationalAlert(
  sql: any,
  params: {
    severity: AlertSeverity;
    source: string;
    message: string;
    orderNumber?: string;
    gatewayTxnId?: string;
    metadata?: Record<string, any>;
    settings?: any;
    notifyAdmin?: boolean;
    dedupeKey?: string;
    dedupeWindowSeconds?: number;
    dispatchWorkflow?: boolean;
  }
): Promise<void> {
  const dedupeWindowSec = Math.max(0, Number(params.dedupeWindowSeconds || 0));
  const dedupeKey = params.dedupeKey
    ? String(params.dedupeKey).slice(0, 180)
    : dedupeWindowSec > 0
      ? `${params.source}:${params.severity}`
      : '';

  if (dedupeWindowSec > 0 && dedupeKey && !claimCooldownSlot(dedupeKey, dedupeWindowSec)) {
    return;
  }

  logStructured(params.severity, params.source, {
    message: params.message,
    orderNumber: params.orderNumber,
    gatewayTxnId: params.gatewayTxnId,
    metadata: params.metadata
  });

  const enrichedMeta = dedupeKey
    ? { ...(params.metadata || {}), dedupeKey }
    : (params.metadata || {});
  const id = `alt-${Date.now()}-${randomBytes(4).toString('hex')}`;

  try {
    if (typeof sql === 'function') {
      await ensureSystemAlertsTable(sql).catch(() => {});
      if (dedupeWindowSec > 0 && dedupeKey) {
        const recentRows = await sql`
          SELECT id FROM system_alerts
          WHERE resolved = false
            AND source = ${String(params.source).slice(0, 100)}
            AND metadata->>'dedupeKey' = ${dedupeKey}
            AND created_at >= NOW() - (${String(dedupeWindowSec)} || ' seconds')::interval
          LIMIT 1;
        `.catch(() => []);
        if (Array.isArray(recentRows) && recentRows.length > 0) {
          return;
        }
      }
      await sql`
        INSERT INTO system_alerts (id, severity, source, message, order_number, gateway_txn_id, metadata)
        VALUES (
          ${id},
          ${params.severity},
          ${String(params.source).slice(0, 100)},
          ${String(params.message).slice(0, 2000)},
          ${params.orderNumber ? String(params.orderNumber).slice(0, 120) : null},
          ${params.gatewayTxnId ? String(params.gatewayTxnId).slice(0, 160) : null},
          ${JSON.stringify(enrichedMeta)}::jsonb
        );
      `.catch(() => {});
    }
  } catch {}

const HUMAN_ALERT_LABELS: Record<string, { badge: string; title: string; hint: string }> = {
  'sahl.orderSyncFailed': { badge: '🔴 مهم', title: 'طلب ما اتسجلش في برنامج سهل', hint: 'افتح برنامج سهل أو راجع الطلب من لوحة التحكم.' },
  'sahl.commandFailed': { badge: '🟡 تنبيه بسيط', title: 'أمر ما اتنفذش على جهاز سهل', hint: 'تأكد إن جهاز سهل شغّال والبرنامج مفتوح.' },
  'sahl.reconcileIssues': { badge: '🟡 متابعة', title: 'في طلبات نشطة متأخرة مع برنامج سهل', hint: 'راجع الطلبات المعلّقة في قسم سهل.' },
  'client.react_crash': { badge: '🔴 مهم', title: 'صفحة قفلت بخطأ عند عميل', hint: 'المراقب الساعي هيراجعها ويبعتلك لو محتاجة تعديل.' },
  'client.js_error': { badge: '🟡 تنبيه بسيط', title: 'خطأ صغير ظهر في متصفح عميل', hint: 'لو اتكرر هنبعتلك ملخص بالحل.' },
  'client.unhandled_rejection': { badge: '🟡 تنبيه بسيط', title: 'عملية اتعطلت عند عميل', hint: 'مش مؤثرة على كل المتجر غالباً.' },
  'client.slow_page': { badge: '🟡 تنبيه بسيط', title: 'صفحة فتحت ببطء', hint: 'تابع لو اتكررت تاني.' },
  'perf.slowApi': { badge: '🟡 تنبيه بسيط', title: 'استجابة المتجر كانت بطيئة لحظياً', hint: 'غالباً ضغط أو استيقاظ السيرفر.' },
  'auth.bruteForceBlocked': { badge: '🔴 أمان', title: 'محاولة دخول فاشلة متكررة اتوقفت', hint: 'الحساب اتقفل مؤقتاً تلقائياً للحماية.' },
  'security.agentAuthFailed': { badge: '🔴 أمان', title: 'محاولة دخول غير مصرح بها على رابط سهل/الطباعة', hint: 'الطلب اترفض تلقائياً والحماية شغالة.' },
  'security.csrfBlocked': { badge: '🟡 أمان', title: 'طلب خارجي غريب اترفض تلقائياً', hint: 'الحماية شغالة ومفيش حاجة اتنفذت.' },
  'security.botBlocked': { badge: '🟢 حماية', title: 'بوت أو برنامج سحب بيانات اتمنع', hint: 'حاجة روتينية — مفيش خطر.' },
  'legal.dataBreachReport': { badge: '🚨 عاجل', title: 'وصل بلاغ خصوصية أو أمان جديد', hint: 'محتاج مراجعتك خلال 48 ساعة.' },
  'api.unhandledError': { badge: '🚨 عاجل', title: 'خطأ مفاجئ في الموقع', hint: 'المراقب الساعي هيتابع ويبلغك بالنتيجة.' },
};

function formatHumanWhatsAppAlert(params: {
  severity: AlertSeverity;
  source: string;
  message: string;
  orderNumber?: string;
  gatewayTxnId?: string;
  metadata?: Record<string, any>;
}): string {
  const mapped = HUMAN_ALERT_LABELS[params.source];
  const fallbackBadge = params.severity === 'critical'
    ? '🚨 عاجل'
    : params.severity === 'error'
      ? '🔴 مهم'
      : params.severity === 'warn'
        ? '🟡 تنبيه بسيط'
        : '🟢 معلومة';
  const badge = mapped?.badge || fallbackBadge;
  const title = mapped?.title || 'تنبيه من متجر JOE Store';
  const pagePath = params.metadata?.path ? `الصفحة: ${String(params.metadata.path).slice(0, 120)}` : '';
  const sourceNote = params.metadata?.ip ? `المصدر: ${String(params.metadata.ip).slice(0, 64)}` : '';
  return [
    `${badge} — *${title}*`,
    params.orderNumber ? `رقم الطلب: #${params.orderNumber}` : '',
    params.gatewayTxnId ? `مرجع الدفع: ${params.gatewayTxnId}` : '',
    pagePath,
    sourceNote,
    `التفاصيل: ${String(params.message || '').slice(0, 320)}`,
    mapped?.hint ? `المطلوب: ${mapped.hint}` : ''
  ].filter(Boolean).join('\n');
}

  if (params.notifyAdmin) {
    try {
      const crm = resolveCrmConfig(params.settings);
      if (crm.configured && crm.adminAlertRecipients.length > 0) {
        const alertText = formatHumanWhatsAppAlert(params);

        await Promise.allSettled(
          crm.adminAlertRecipients.map((recipient: string) =>
            dispatchWhatsAppViaCrm(sql, {
              recipient,
              text: alertText,
              type: 'custom',
              orderNumber: params.orderNumber,
              settings: params.settings
            })
          )
        );
      }
    } catch {}
  }

  if (params.dispatchWorkflow !== false && params.severity === 'critical') {
    await triggerInstantAiWorkflow({
      severity: params.severity,
      source: params.source,
      message: params.message,
      alertId: id
    }).catch(() => {});
  }
}
