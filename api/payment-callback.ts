import { database } from '../lib/session.js';
import { neonDb } from '../server/store.js';
import { processPaymentGatewayCallback } from '../server/paymentGateway.js';
import { notifyPrintQueueChanged } from '../server/printPush.js';
import { ensureSahlDesktopTables, resolveSahlSyncSettings, enqueueSplitOrderToSahlDesktop } from '../server/sahlDesktop.js';
import { checkRateLimit, extractClientIp } from '../server/rateLimit.js';
import { notifySahlErp } from '../server/erpSync.js';
import { enqueueBackgroundJob } from '../server/jobs.js';
import { recordOperationalAlert } from '../server/monitoring.js';

export default async function handler(req: any, res: any, deps?: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  const sql = deps?.sql || database();
  const store = deps?.store || neonDb;

  // Guard callback endpoint against webhook flooding / alert-spam DoS while allowing legitimate Paymob retries.
  if (!deps) {
    const ip = extractClientIp(req);
    if (ip && ip !== 'unknown') {
      const rl = await checkRateLimit(sql, {
        key: `pay-cb:${ip}`,
        maxHits: 60,
        windowSeconds: 60,
        blockSeconds: 120
      }).catch(() => ({ allowed: true, retryAfterSeconds: 0 }));
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds || 60));
        return res.status(429).json({ received: false, error: 'Too Many Requests' });
      }
    }
  }

  if (req.method === 'POST') {
    const rawStr = typeof req.body === 'string' ? req.body : JSON.stringify(req.body || {});
    if (rawStr.length > 131_072) {
      return res.status(413).json({ received: false, error: 'Payload Too Large' });
    }
  }

  const reqUrl = new URL(req.url || '/api/payment-callback', 'http://localhost');
  const query: Record<string, any> = { ...Object.fromEntries(reqUrl.searchParams.entries()), ...(req.query || {}) };
  const body = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : (req.body || {});
  const provider = String(query.provider || body?.provider || '').trim().toLowerCase();

  let settings: any = {};
  try {
    settings = (await store.getStoreSettings()) || {};
  } catch {
    settings = {};
  }

  const configuredProvider = String(settings?.payment_gateway_provider || '').trim().toLowerCase();
  const effectiveProvider = configuredProvider && configuredProvider !== 'none' ? (provider || configuredProvider) : provider;

  const result = await processPaymentGatewayCallback({
    sql,
    provider: effectiveProvider,
    method: req.method,
    query,
    body,
    headers: req.headers || {},
    settings,
    dispatchWhatsApp: deps?.dispatchWhatsApp
  });

  if (result.ignored && req.method === 'POST') {
    return res.status(200).json({ received: true, ignored: true });
  }

  // On deferred GET redirects, skip slow external notifications so the customer sees Order Success immediately;
  // Paymob's POST S2S webhook claims `notifications_sent = true` and runs them all cleanly off the browser path.
  const shouldTriggerSideEffects =
    Boolean(result.shouldNotifyPostPayment) ||
    Boolean(result.verified && result.paid && !result.alreadyPaid && !result.deferredFromGet);

  const pushNotify = deps?.notifyPrintQueueChanged || (!deps ? notifyPrintQueueChanged : null);
  const sideEffects: Promise<any>[] = [];
  if (pushNotify && shouldTriggerSideEffects) {
    sideEffects.push(
      Promise.resolve(
        pushNotify({
          event: 'payment_paid',
          orderNumber: result.orderNumber
        })
      ).catch(err => console.warn('[payment-callback] printPush error:', err?.message || err))
    );
  }
  if (!deps && shouldTriggerSideEffects && result.orderNumber) {
    const snap = result.pendingSnapshot || result.materializedOrder;
    const paidAmt = Number(result.paidAmount || 0);
    if (result.shouldNotifyPostPayment && snap) {
      const items = Array.isArray(snap.items) ? snap.items : [];
      const itemsSum = items.reduce((s: number, it: any) => s + Number(it?.quantity || 0) * Number(it?.product?.price || 0), 0);
      sideEffects.push(
        notifySahlErp(
          sql,
          {
            event: 'order_created',
            orderId: String(snap.id || result.materializedOrder?.id || ''),
            orderNumber: String(result.orderNumber),
            createdAt: new Date().toISOString(),
            customerName: String(snap.customer_name || ''),
            customerPhone: String(snap.customer_phone || ''),
            items: items.map((it: any) => ({
              productId: it?.product?.id || it?.product_id || '',
              quantity: Number(it?.quantity || 0),
              price: Number(it?.product?.price || 0)
            }))
          },
          { enqueueJob: enqueueBackgroundJob }
        ).catch(err => console.warn('[payment-callback] erpSync error:', err?.message || err))
      );
      const sahlCfg = resolveSahlSyncSettings(settings);
      sideEffects.push(
        enqueueSplitOrderToSahlDesktop(sql, {
          orderId: String(snap.id || result.materializedOrder?.id || ''),
          orderNumber: String(result.orderNumber),
          source: 'joe_store_gateway',
          customerName: String(snap.customer_name || ''),
          customerPhone: String(snap.customer_phone || ''),
          customerAddress: [snap.governorate, snap.city, snap.address_details].filter(Boolean).join(' - '),
          paymentMethod: effectiveProvider || 'paymob',
          totalAmount: itemsSum,
          paidAmount: Number.isFinite(paidAmt) && paidAmt > 0 ? Math.min(itemsSum || paidAmt, paidAmt) : itemsSum,
          remainingAmount: Number.isFinite(paidAmt) && paidAmt > 0 ? Math.max(0, (itemsSum || paidAmt) - paidAmt) : 0,
          notes: 'تم تأكيد الدفع الإلكتروني Paymob',
          items
        }, sahlCfg).catch(err => console.warn('[payment-callback] sahl enqueue error:', err?.message || err))
      );
    }
    if (sideEffects.length) await Promise.allSettled(sideEffects);
    try {
      await ensureSahlDesktopTables(sql);
      const pendingJobs = await sql.query(
        `SELECT id, branch_id, total_amount::float8 AS total_amount
         FROM sahl_desktop_orders
         WHERE order_number = $1 AND COALESCE(action_type, 'sale') = 'sale' AND status IN ('pending', 'failed')
         ORDER BY (CASE WHEN COALESCE(branch_id, 'retail_main') = 'retail_main' THEN 0 ELSE 1 END), created_at ASC`,
        [String(result.orderNumber)]
      );
      if (Array.isArray(pendingJobs) && pendingJobs.length > 0) {
        const sumAll = pendingJobs.reduce((s: number, j: any) => s + Number(j.total_amount || 0), 0);
        let leftToPay = Number.isFinite(paidAmt) && paidAmt > 0 ? Math.min(sumAll || paidAmt, paidAmt) : sumAll;
        const updates = pendingJobs.map((pj: any) => {
          const jt = Number(pj.total_amount || 0);
          const pPaid = Math.round(Math.min(Math.max(0, leftToPay), jt) * 100) / 100;
          leftToPay = Math.round(Math.max(0, leftToPay - pPaid) * 100) / 100;
          const pRem = Math.round(Math.max(0, jt - pPaid) * 100) / 100;
          return { id: String(pj.id), paid_amount: pPaid, remaining_amount: pRem };
        });
        await sql.query(
          `UPDATE sahl_desktop_orders AS s
           SET paid_amount = u.paid_amount,
               remaining_amount = u.remaining_amount,
               payment_method = $2,
               notes = CONCAT(s.notes, ' | تم تأكيد الدفع الإلكتروني'),
               updated_at = NOW()
           FROM jsonb_to_recordset($1::jsonb) AS u(id text, paid_amount numeric, remaining_amount numeric)
           WHERE s.id = u.id`,
          [JSON.stringify(updates), configuredProvider || 'paymob']
        );
      }
    } catch (syncErr: any) {
      console.error('[payment-callback] sahl_desktop_orders update failed:', syncErr?.message || syncErr);
      await recordOperationalAlert(sql, {
        severity: 'error',
        source: 'paymentCallback.sahlPaidSync',
        message: `تعذر تحديث حالة الدفع الإلكتروني في sahl_desktop_orders للطلب #${result.orderNumber}: ${String(syncErr?.message || syncErr).slice(0, 200)}`,
        orderNumber: String(result.orderNumber),
        settings,
        notifyAdmin: true
      }).catch(() => {});
    }
  } else if (sideEffects.length) {
    await Promise.allSettled(sideEffects);
  }

  if (req.method === 'POST') {
    return res.status(result.verified ? 200 : 400).json({
      received: true,
      verified: result.verified,
      paid: result.paid,
      already_paid: Boolean(result.alreadyPaid),
      order_number: result.orderNumber
    });
  }

  const state = !result.verified
    ? 'unverified'
    : result.paid
      ? 'paid'
      : result.pending
        ? 'pending'
        : 'failed';
  const sp = new URLSearchParams();
  if (result.orderNumber) sp.set('order', result.orderNumber);
  sp.set('payment', state);
  res.setHeader('Location', `/order-success?${sp.toString()}`);
  return res.status(302).end();
}
